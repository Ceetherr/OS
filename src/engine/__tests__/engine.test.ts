import { describe, expect, it } from 'vitest';
import { CAMPAIGN_01 } from '../../content/campaigns';
import campaignRaw from '../../content/campaign-01.json';
import campaign02Raw from '../../content/campaign-02.json';
import type { CampaignData } from '../../types/campaign';
import {
  ALL_APP_IDS,
  applyScriptedEvent,
  getEffectiveUnlockedApps,
  resolveMatchingEvents,
} from '../events';
import { parseShellLine } from '../shell/parser';
import { executeShellCommand } from '../shell/commands';
import { bytesToUtf8, hydrateVfs } from '../vfs';
import { resolveHost, simulateHttpRequest, tracePacket } from '../network/simulator';
import { validateWorldRuleSync } from '../validator';
import { completeShellInput } from '../shell/completion';

const campaign = campaignRaw as unknown as CampaignData;
const campaign02 = campaign02Raw as unknown as CampaignData;

describe('Shell Parser (parser.ts)', () => {
  it('parses simple command', () => {
    const res = parseShellLine('ls -la /home/maren');
    expect(res.error).toBeUndefined();
    expect(res.chains).toHaveLength(1);
    expect(res.chains[0].pipeline.stages[0].argv).toEqual(['ls', '-la', '/home/maren']);
  });

  it('handles single and double quotes with spaces and operators inside', () => {
    const res = parseShellLine(`jq 'select(.status == 403) | .src_ip' /var/log/gateway.jsonl`);
    expect(res.error).toBeUndefined();
    expect(res.chains[0].pipeline.stages[0].argv).toEqual([
      'jq',
      'select(.status == 403) | .src_ip',
      '/var/log/gateway.jsonl',
    ]);
  });

  it('parses multi-stage pipes and output redirection', () => {
    const res = parseShellLine(`cat /var/log/gateway.jsonl | jq 'select(.status == 403) | .src_ip' | sort | uniq -c > /tmp/out.txt`);
    expect(res.error).toBeUndefined();
    const pipe = res.chains[0].pipeline;
    expect(pipe.stages).toHaveLength(4);
    expect(pipe.redirect).toEqual({ mode: 'overwrite', path: '/tmp/out.txt' });
  });

  it('parses append redirection and && chaining', () => {
    const res = parseShellLine('cd /home/maren && echo "hello world" >> /tmp/log.txt');
    expect(res.error).toBeUndefined();
    expect(res.chains).toHaveLength(2);
    expect(res.chains[1].operator).toBe('and');
    expect(res.chains[1].pipeline.redirect).toEqual({ mode: 'append', path: '/tmp/log.txt' });
  });

  it('detects unterminated quotes and trailing pipes', () => {
    expect(parseShellLine('echo "unterminated').error).toBeDefined();
    expect(parseShellLine("echo 'unterminated").error).toBeDefined();
    expect(parseShellLine('ls | ').error).toBeDefined();
    expect(parseShellLine('echo hi >').error).toBeDefined();
  });
});

describe('TermSH Command Execution & Chapter 1 Workflow', () => {
  it('solves 1.1 through 1.5 cleanly via shell commands', () => {
    let vfs = hydrateVfs(campaign.vfsSeed);
    let cwd = '/home/maren';
    const run = (cmd: string) => {
      const r = executeShellCommand(cmd, {
        cwd,
        vfs,
        gitRepos: campaign.gitRepos,
        network: campaign.network,
      });
      vfs = r.vfs;
      cwd = r.cwd;
      return r;
    };

    // 1.1 Hidden dotfile
    expect(run('ls -la').stdout).toContain('.incident_checklist');
    expect(run('cat .incident_checklist').stdout).toContain('7741');

    // 1.2 Syslog regex
    const grepRes = run('grep -nE "02:[0-9]{2}:[0-9]{2}.*(scp|rsync)" /var/log/syslog');
    expect(grepRes.stdout).toContain('svc_ci_runner');

    // 1.3 Quarantine chmod +r
    expect(run('cat /var/spool/quarantine/nightly.sh').exitCode).toBe(1);
    expect(run('chmod +r /var/spool/quarantine/nightly.sh && cat /var/spool/quarantine/nightly.sh').stdout).toContain('/var/log/gateway.jsonl');

    // 1.4 jq + sort + uniq -c + >
    const jqRes = run(`cat /var/log/gateway.jsonl | jq 'select(.status == 403) | .src_ip' | sort | uniq -c`);
    expect(jqRes.stdout).toContain('18 "192.168.14.99"');
    run('echo "192.168.14.99" > /tmp/attacker.txt');
    expect(run('cat /tmp/attacker.txt').stdout.trim()).toBe('192.168.14.99');

    // 1.5 Git forensics + base64 -d
    const gitRes = run('cd /opt/helios/repo && git log -p');
    expect(gitRes.stdout).toContain('aGVsaW9zXzAyNDc=');
    expect(run('echo "aGVsaW9zXzAyNDc=" | base64 -d').stdout.trim()).toBe('helios_0247');
  });
});

describe('Network Simulator (simulator.ts) & Chapter 4 Fixes', () => {
  it('models all 5 Chapter 4 failure modes and fixes sequentially', () => {
    const net = structuredClone(campaign.network);
    const ws = net.nodes.find((n) => n.id === 'ws')!;
    const gw = net.nodes.find((n) => n.id === 'gw-1')!;
    const vault = net.nodes.find((n) => n.id === 'vault')!;

    // 4.1: Poisoned /etc/hosts overrides vault.helios.internal -> 127.0.0.1
    expect(resolveHost(net, 'ws', 'vault.helios.internal')).toEqual({ ip: '127.0.0.1', source: 'hosts' });
    expect(resolveHost(net, 'ws', 'vault.helios.internal', '10.42.0.2')).toEqual({ ip: '10.42.9.50', source: 'dns' });
    delete ws.hostsFile!['vault.helios.internal'];
    expect(resolveHost(net, 'ws', 'vault.helios.internal')).toEqual({ ip: '10.42.9.50', source: 'dns' });

    // 4.2: Dead route 10.42.9.0/24 via 10.42.1.99 blocks ICMP
    expect(tracePacket(net, 'ws', '10.42.9.50', 'ICMP').reachable).toBe(false);
    ws.routes![0].via = '10.42.1.1';
    expect(tracePacket(net, 'ws', '10.42.9.50', 'ICMP').reachable).toBe(true);

    // 4.3: /26 mask blocks local relay 10.42.1.200
    expect(tracePacket(net, 'ws', '10.42.1.200', 'ICMP').reachable).toBe(false);
    ws.mask = 24;
    expect(tracePacket(net, 'ws', '10.42.1.200', 'ICMP').reachable).toBe(true);

    // 4.4: gw-1 firewall DENY shadows ALLOW on port 8443
    expect(tracePacket(net, 'ws', '10.42.9.50', 'TCP', 8443).reachable).toBe(false);
    const allowRule = gw.firewall!.splice(2, 1)[0];
    gw.firewall!.unshift(allowRule);
    const postFw = tracePacket(net, 'ws', '10.42.9.50', 'TCP', 8443);
    expect(postFw.reachable).toBe(true);
    expect(postFw.connected).toBe(false); // still bound to 127.0.0.1

    // 4.5: Rebind vault-api to 0.0.0.0 + JWT auth
    vault.services![0].bindAddress = '0.0.0.0';
    expect(tracePacket(net, 'ws', '10.42.9.50', 'TCP', 8443).connected).toBe(true);

    const unauth = simulateHttpRequest(net, 'ws', 'http://vault.helios.internal:8443/final_trace.log', {});
    expect(unauth.status).toBe(401);

    const validToken =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJzdmNfYXVkaXQiLCJyb2xlIjoiYWRtaW4iLCJleHAiOjE4OTM0NTYwMDB9.helios_valid_sig_9941';
    const authed = simulateHttpRequest(net, 'ws', 'http://vault.helios.internal:8443/final_trace.log', {
      Authorization: `Bearer ${validToken}`,
    });
    expect(authed.status).toBe(200);
    expect(authed.body).toContain('HELIOS_WHISTLEBLOWER_BUNDLE_2026_VERIFIED');
  });
});

describe('Case 02: Ghost in the Cache (campaign-02.json)', () => {
  it('solves git drift, jq triage, XOR beacon decode, firewall net_blocked, and seal curl', () => {
    let vfs = hydrateVfs(campaign02.vfsSeed);
    let cwd = '/home/maren';
    const net = structuredClone(campaign02.network);

    const run = (cmd: string) => {
      const r = executeShellCommand(cmd, {
        cwd,
        vfs,
        gitRepos: campaign02.gitRepos,
        network: net,
      });
      vfs = r.vfs;
      cwd = r.cwd;
      return r;
    };

    // c2.1 Git forensics on /srv/cache-ops
    const gitRes = run('cd /srv/cache-ops && git log -p');
    expect(gitRes.stdout).toContain('198.51.100.77');

    // c2.2 jq audit triage -> /tmp/c2_intruder.txt
    const jqRes = run(`cat /var/log/redis-audit.jsonl | jq -r 'select(.status == "MUTATED") | .client_ip' | sort | uniq`);
    expect(jqRes.stdout.trim()).toBe('10.88.4.19');
    run('echo "10.88.4.19" > /tmp/c2_intruder.txt');
    const c22 = campaign02.puzzles.find((p) => p.id === 'c2.2')!;
    expect(validateWorldRuleSync(c22, vfs, net)).toBe(true);

    // c2.3 Verify beacon_stub.bin XOR 0x55 bytes at offset 0x08..EOF decode to CACHE_KEY_8842
    const beaconNode = vfs['/home/maren/captures/beacon_stub.bin'];
    expect(beaconNode.type).toBe('file');
    if (beaconNode.type === 'file') {
      const decoded = Array.from(beaconNode.data.slice(8))
        .map((b) => String.fromCharCode(b ^ 0x55))
        .join('');
      expect(decoded).toBe('CACHE_KEY_8842');
    }

    // c2.5 Initially 198.51.100.77:6389 is reachable; disabling fw-c2-allow-sync blocks it
    const c25 = campaign02.puzzles.find((p) => p.id === 'c2.5')!;
    expect(validateWorldRuleSync(c25, vfs, net)).toBe(false);
    const gwEdge = net.nodes.find((n) => n.id === 'gw-edge')!;
    gwEdge.firewall![0].enabled = false;
    expect(validateWorldRuleSync(c25, vfs, net)).toBe(true);

    // c2.6 Rebind cache-health to 0.0.0.0 and curl /seal with svc_cache_ops JWT
    const edgeCache = net.nodes.find((n) => n.id === 'edge-cache')!;
    edgeCache.services![0].bindAddress = '0.0.0.0';
    const c2Token =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJzdmNfY2FjaGVfb3BzIiwicm9sZSI6ImFkbWluIiwiZXhwIjoxODkzNDU2MDAwfQ.helios_c2_seal_4410';
    const sealCmd = run(
      `curl -H "Authorization: Bearer ${c2Token}" http://cache-health.helios.internal:8080/seal > /home/maren/c2_containment.log`
    );
    expect(sealCmd.exitCode).toBe(0);
    const c26 = campaign02.puzzles.find((p) => p.id === 'c2.6')!;
    expect(validateWorldRuleSync(c26, vfs, net)).toBe(true);
  });
});

describe('TermSH Tab-Completion Service (completion.ts)', () => {
  it('completes common Linux commands, pipeline stages, git subcommands, and VFS paths', () => {
    const vfs = hydrateVfs(campaign.vfsSeed);

    // Unique command completion
    const cmdUnique = completeShellInput('sha2', '/home/maren', vfs);
    expect(cmdUnique.mode).toBe('command');
    expect(cmdUnique.applied).toBe(true);
    expect(cmdUnique.completedInput).toBe('sha256sum ');

    // Ambiguous command completion returns candidates
    const cmdMulti = completeShellInput('gr', '/home/maren', vfs);
    expect(cmdMulti.candidates.map((c) => c.label)).toEqual(['grep']);

    // Pipeline second-stage command completion
    const pipeCmd = completeShellInput('cat /var/log/gateway.jsonl | j', '/home/maren', vfs);
    expect(pipeCmd.mode).toBe('command');
    expect(pipeCmd.completedInput).toBe('cat /var/log/gateway.jsonl | jq ');

    // Subcommand completion for git
    const gitSub = completeShellInput('git lo', '/opt/helios/repo', vfs);
    expect(gitSub.mode).toBe('subcommand');
    expect(gitSub.candidates.map((c) => c.label)).toEqual(['log', 'log -p']);

    // VFS directory & file completion with ~/ expansion
    const tildeDir = completeShellInput('cat ~/ev', '/var/log', vfs);
    expect(tildeDir.mode).toBe('path');
    expect(tildeDir.completedInput).toBe('cat ~/evidence/');

    // Redirect target path completion
    const redir = completeShellInput('echo test > /var/lo', '/home/maren', vfs);
    expect(redir.mode).toBe('path');
    expect(redir.completedInput).toBe('echo test > /var/log/');

    // Dotfiles hidden unless prefix starts with '.'
    const normalLs = completeShellInput('cat ', '/home/maren', vfs);
    expect(normalLs.candidates.some((c) => c.label === '.incident_checklist')).toBe(false);
    const dotLs = completeShellInput('cat .inc', '/home/maren', vfs);
    expect(dotLs.completedInput).toBe('cat .incident_checklist ');

    // cd restricts to directories
    const cdOnly = completeShellInput('cd ', '/home/maren', vfs);
    expect(cdOnly.candidates.every((c) => c.kind === 'dir')).toBe(true);
  });
});

describe('Case 01 Onboarding, Maren Humanization & Scripted Events', () => {
  it('includes Maren personal files, shell typos, unsent email, and earlier emotional git commits', () => {
    const vfs = hydrateVfs(CAMPAIGN_01.vfsSeed);
    const readText = (path: string) => {
      const node = vfs[path];
      expect(node?.type).toBe('file');
      return node && node.type === 'file' ? bytesToUtf8(node.data) : '';
    };

    expect(readText('/home/maren/.bash_history')).toContain('sl -la');
    expect(readText('/home/maren/.bash_history')).toContain('git stauts');
    expect(readText('/home/maren/.journal_draft.txt')).toContain('V. Krell');
    expect(readText('/home/maren/notes/unsent_to_tomasz.eml')).toContain('DRAFT INTERRUPTED');
    expect(readText('/home/maren/notes/shift_coffee_postit.txt')).toContain('Soren');
    expect(readText('/home/maren/notes/nightshift_playlist.m3u')).toContain('Nils Frahm');
    expect(readText('/home/maren/evidence/handoff_note.txt')).toContain('logo.png');
    expect(vfs['/home/maren/sync_buffer.tmp']?.type).toBe('file');

    const commits = CAMPAIGN_01.gitRepos['/opt/helios/repo'];
    expect(commits.length).toBeGreaterThanOrEqual(6);
    expect(commits[0].hash).toBe('e410b8d');
    expect(commits.some((c) => c.message.includes('I need sleep'))).toBe(true);
  });

  it('starts Case 01 with 3 unlocked apps, unlocks sequentially, supports skip, and never repeats events', () => {
    expect(CAMPAIGN_01.onboarding?.initialUnlockedApps).toEqual(['term', 'tracker', 'manual']);
    expect(getEffectiveUnlockedApps(CAMPAIGN_01, undefined, false, [])).toEqual([
      'term',
      'manual',
      'tracker',
    ]);
    expect(getEffectiveUnlockedApps(CAMPAIGN_01, undefined, true, [])).toEqual([...ALL_APP_IDS]);

    let vfs = hydrateVfs(CAMPAIGN_01.vfsSeed);
    let unlockedApps = getEffectiveUnlockedApps(CAMPAIGN_01, undefined, false, []);
    let processes = structuredClone(CAMPAIGN_01.initialProcesses || []);
    const triggered: string[] = [];

    // 1.1 solved -> remote login + PID 4821
    const on11 = resolveMatchingEvents(
      CAMPAIGN_01.events,
      { type: 'puzzle_solved', puzzleId: '1.1' },
      triggered
    );
    expect(on11).toHaveLength(1);
    const out11 = applyScriptedEvent(CAMPAIGN_01, { vfs, unlockedApps, processes }, on11[0]);
    triggered.push(on11[0].id);
    vfs = out11.vfs;
    processes = out11.processes;
    expect(vfs['/var/log/auth.log']).toBeDefined();
    expect(processes.some((p) => p.pid === 4821 && p.suspicious && p.killable)).toBe(true);

    // Never repeat already triggered event
    expect(
      resolveMatchingEvents(
        CAMPAIGN_01.events,
        { type: 'puzzle_solved', puzzleId: '1.1' },
        triggered
      )
    ).toHaveLength(0);

    // 1.2 solved -> sync_buffer.tmp deleted live + CaseBoard unlocked
    const on12 = resolveMatchingEvents(
      CAMPAIGN_01.events,
      { type: 'puzzle_solved', puzzleId: '1.2' },
      triggered
    );
    const out12 = applyScriptedEvent(CAMPAIGN_01, { vfs, unlockedApps, processes }, on12[0]);
    vfs = out12.vfs;
    unlockedApps = out12.unlockedApps;
    expect(vfs['/home/maren/sync_buffer.tmp']).toBeUndefined();
    expect(unlockedApps).toContain('board');

    // Protected puzzle files cannot be deleted by a delete_file action
    const dangerousOut = applyScriptedEvent(
      CAMPAIGN_01,
      { vfs, unlockedApps, processes },
      {
        id: 'test-protected',
        trigger: { type: 'campaign_start' },
        actions: [{ type: 'delete_file', path: '/var/spool/quarantine/nightly.sh' }],
      }
    );
    expect(dangerousOut.vfs['/var/spool/quarantine/nightly.sh']).toBeDefined();
  });

  it('supports ps, who, last, and kill against live suspicious process PID 4821', () => {
    const vfs = hydrateVfs(CAMPAIGN_01.vfsSeed);
    const initialProcs = structuredClone(CAMPAIGN_01.initialProcesses || []);
    const ev11 = resolveMatchingEvents(
      CAMPAIGN_01.events,
      { type: 'puzzle_solved', puzzleId: '1.1' },
      []
    )[0];
    const afterLogin = applyScriptedEvent(
      CAMPAIGN_01,
      {
        vfs,
        unlockedApps: ['term', 'manual', 'tracker'],
        processes: initialProcs,
      },
      ev11
    );

    const psRes = executeShellCommand('ps aux', {
      cwd: '/home/maren',
      vfs: afterLogin.vfs,
      gitRepos: CAMPAIGN_01.gitRepos,
      network: CAMPAIGN_01.network,
      processes: afterLogin.processes,
    });
    expect(psRes.stdout).toContain('4821');
    expect(psRes.stdout).toContain('.krell_sync_agent.py');

    const whoRes = executeShellCommand('who', {
      cwd: '/home/maren',
      vfs: afterLogin.vfs,
      gitRepos: CAMPAIGN_01.gitRepos,
      network: CAMPAIGN_01.network,
      processes: afterLogin.processes,
    });
    expect(whoRes.stdout).toContain('pts/2');
    expect(whoRes.stdout).toContain('192.168.14.99');

    const lastRes = executeShellCommand('last', {
      cwd: '/home/maren',
      vfs: afterLogin.vfs,
      gitRepos: CAMPAIGN_01.gitRepos,
      network: CAMPAIGN_01.network,
      processes: afterLogin.processes,
    });
    expect(lastRes.stdout).toContain('svc_ci_runner');

    // Protected OS PID 1 cannot be killed
    const failKill = executeShellCommand('kill 1', {
      cwd: '/home/maren',
      vfs: afterLogin.vfs,
      gitRepos: CAMPAIGN_01.gitRepos,
      network: CAMPAIGN_01.network,
      processes: afterLogin.processes,
    });
    expect(failKill.exitCode).toBe(1);
    expect(failKill.stderr).toContain('Operation not permitted');

    // Suspicious PID 4821 can be killed and reports killedPids
    const okKill = executeShellCommand('kill 4821', {
      cwd: '/home/maren',
      vfs: afterLogin.vfs,
      gitRepos: CAMPAIGN_01.gitRepos,
      network: CAMPAIGN_01.network,
      processes: afterLogin.processes,
    });
    expect(okKill.exitCode).toBe(0);
    expect(okKill.killedPids).toEqual([4821]);
  });
});
