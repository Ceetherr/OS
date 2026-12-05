import type { GitCommit, NetworkTopology, SimProcess } from '../../types/campaign';
import type { VfsMap } from '../../types/vfs';
import {
  applyChmod,
  base64ToBytes,
  bytesToBase64,
  bytesToUtf8,
  formatPerms,
  isReadable,
  listDirEntries,
  normalizePath,
  sha256Hex,
  utf8ToBytes,
  writeFileBytes,
} from '../vfs';
import { resolveHost, simulateHttpRequest, tracePacket } from '../network/simulator';
import { parseShellLine, type ParsedPipeline } from './parser';

export interface ShellContext {
  cwd: string;
  vfs: VfsMap;
  gitRepos: Record<string, GitCommit[]>;
  network: NetworkTopology;
  processes?: SimProcess[];
}

export interface ShellExecResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  cwd: string;
  vfs: VfsMap;
  cleared?: boolean;
  killedPids?: number[];
}

interface StageResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  cwd: string;
  vfs: VfsMap;
  cleared?: boolean;
  killedPids?: number[];
}

function decodeBase64UrlForgiving(input: string): string {
  const clean = input.trim().replace(/-/g, '+').replace(/_/g, '/');
  const pad = clean.length % 4 === 0 ? '' : '='.repeat(4 - (clean.length % 4));
  const bytes = base64ToBytes(clean + pad);
  return bytesToUtf8(bytes);
}

function evalJqExpr(obj: unknown, expr: string): { matched: boolean; value: unknown } {
  const parts = expr.split('|').map((s) => s.trim()).filter(Boolean);
  let cur: unknown = obj;

  for (const part of parts) {
    if (part === '.') continue;
    const selMatch = part.match(/^select\((.+)\)$/);
    if (selMatch) {
      const cond = selMatch[1].trim();
      const cmp = cond.match(/^\.([a-zA-Z0-9_]+)\s*(==|!=|>=|<=|>|<)\s*(.+)$/);
      if (!cmp || typeof cur !== 'object' || cur === null) {
        return { matched: false, value: null };
      }
      const field = cmp[1];
      const op = cmp[2];
      let rawVal = cmp[3].trim();
      if ((rawVal.startsWith('"') && rawVal.endsWith('"')) || (rawVal.startsWith("'") && rawVal.endsWith("'"))) {
        rawVal = rawVal.slice(1, -1);
      }
      const left = (cur as Record<string, unknown>)[field];
      const rightNum = Number(rawVal);
      const right: unknown = rawVal === 'true' ? true : rawVal === 'false' ? false : rawVal === 'null' ? null : !Number.isNaN(rightNum) && rawVal !== '' ? rightNum : rawVal;

      let pass = false;
      if (op === '==') pass = left === right;
      else if (op === '!=') pass = left !== right;
      else if (typeof left === 'number' && typeof right === 'number') {
        if (op === '>') pass = left > right;
        else if (op === '<') pass = left < right;
        else if (op === '>=') pass = left >= right;
        else if (op === '<=') pass = left <= right;
      }
      if (!pass) return { matched: false, value: null };
      continue;
    }

    if (part.startsWith('.')) {
      const keys = part.slice(1).split('.').filter(Boolean);
      for (const k of keys) {
        if (typeof cur === 'object' && cur !== null && k in (cur as Record<string, unknown>)) {
          cur = (cur as Record<string, unknown>)[k];
        } else {
          cur = null;
          break;
        }
      }
    }
  }
  return { matched: true, value: cur };
}

function findGitRepoRoot(cwd: string, gitRepos: Record<string, GitCommit[]>): string | null {
  let probe = cwd;
  while (true) {
    if (gitRepos[probe]) return probe;
    if (probe === '/') break;
    const idx = probe.lastIndexOf('/');
    probe = idx <= 0 ? '/' : probe.slice(0, idx);
  }
  return null;
}

function readVfsTextForCmd(
  vfs: VfsMap,
  cwd: string,
  targetPath: string
): { text?: string; error?: string } {
  const full = normalizePath(cwd, targetPath);
  const node = vfs[full];
  if (!node) return { error: `${targetPath}: No such file or directory` };
  if (node.type === 'dir') return { error: `${targetPath}: Is a directory` };
  if (!isReadable(node)) return { error: `${targetPath}: Permission denied` };
  return { text: bytesToUtf8(node.data) };
}

function runSingleCommand(
  argv: string[],
  stdin: string,
  ctx: ShellContext
): StageResult {
  const cmd = argv[0];
  const args = argv.slice(1);
  let vfs = ctx.vfs;
  let cwd = ctx.cwd;

  const ok = (stdout: string, stderr = ''): StageResult => ({
    stdout,
    stderr,
    exitCode: stderr && !stdout ? 1 : 0,
    cwd,
    vfs,
  });

  const fail = (stderr: string, exitCode = 1): StageResult => ({
    stdout: '',
    stderr,
    exitCode,
    cwd,
    vfs,
  });

  if (cmd === 'clear') {
    return { stdout: '', stderr: '', exitCode: 0, cwd, vfs, cleared: true };
  }

  if (cmd === 'help') {
    return ok(
      [
        'TraceOS TermSH Built-in Commands:',
        '  Navigation & Files : ls [-la], ll, cd, pwd, cat, head [-n], tail [-n], find, chmod',
        '  Search & Data      : grep [-n|-i|-E|-r], jq, sort [-r|-n], uniq [-c], wc [-l], base64 [-d], sha256sum, echo',
        '  Sessions & Procs   : ps [aux], who, w, last, kill [-9] <pid>',
        '  Git Forensics      : git status | log [-p] | show <hash>',
        '  Networking         : ping, dig [@dns], traceroute, probe <host> <port>, ss [-tlnp], ip [route|addr], curl [-i] [-H]',
        '  Operators          : | (pipe), > (write), >> (append), && (chain), clear',
      ].join('\n')
    );
  }

  if (cmd === 'whoami') return ok('analyst');
  if (cmd === 'hostname') return ok('maren-x1');
  if (cmd === 'pwd') return ok(cwd);

  if (cmd === 'ps') {
    const procs = ctx.processes || [];
    if (procs.length === 0) {
      return ok('  PID USER           TTY      %CPU  %MEM STAT START COMMAND');
    }
    const header = '  PID USER           TTY      %CPU  %MEM STAT START COMMAND';
    const lines = procs.map((p) => {
      const stat = p.suspicious ? 'R+' : 'Ss';
      return `${String(p.pid).padStart(5)} ${p.user.padEnd(14)} ${p.tty.padEnd(7)} ${p.cpu.toFixed(1).padStart(5)} ${p.mem.toFixed(1).padStart(5)} ${stat.padEnd(4)} ${p.startedAt.padEnd(5)} ${p.command}`;
    });
    return ok([header, ...lines].join('\n'));
  }

  if (cmd === 'who' || cmd === 'w') {
    const procs = ctx.processes || [];
    const remoteProcs = procs.filter((p) => p.tty.startsWith('pts/') && p.user !== 'analyst');
    const lines: string[] = [];
    if (cmd === 'w') {
      lines.push('USER           TTY      FROM             LOGIN@   WHAT');
      lines.push(`analyst        pts/0    :0               03:00    termsh`);
      for (const p of remoteProcs) {
        const origin = p.note?.match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/)?.[0] || '192.168.14.99';
        lines.push(`${p.user.padEnd(14)} ${p.tty.padEnd(8)} ${origin.padEnd(16)} ${p.startedAt.padEnd(8)} ${p.command}`);
      }
    } else {
      lines.push('analyst  pts/0        2026-11-15 03:00 (:0)');
      for (const p of remoteProcs) {
        const origin = p.note?.match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/)?.[0] || '192.168.14.99';
        lines.push(`${p.user.padEnd(8)} ${p.tty.padEnd(12)} 2026-11-15 ${p.startedAt} (${origin})`);
      }
    }
    return ok(lines.join('\n'));
  }

  if (cmd === 'last') {
    const procs = ctx.processes || [];
    const hasRemoteActive = procs.some((p) => p.tty === 'pts/2');
    const hasAuthLog = Boolean(vfs['/var/log/auth.log']);
    const lines: string[] = [];
    if (hasRemoteActive) {
      lines.push('svc_ci_runner pts/2        192.168.14.99    Fri Nov 15 03:01   still logged in');
    } else if (hasAuthLog) {
      lines.push('svc_ci_runner pts/2        192.168.14.99    Fri Nov 15 03:01 - 03:04  (terminated)');
    }
    lines.push('analyst  pts/0        :0               Fri Nov 15 03:00   still logged in');
    lines.push('maren    tty1         console          Fri Nov 15 00:00 - 02:56  (02:56)');
    return ok(lines.join('\n'));
  }

  if (cmd === 'kill') {
    const pidTokens = args.filter((a) => !a.startsWith('-'));
    if (pidTokens.length === 0) {
      return fail('kill: usage: kill [-9|-TERM] <pid>');
    }
    const procs = ctx.processes || [];
    const killedPids: number[] = [];
    const outs: string[] = [];
    const errs: string[] = [];

    for (const rawPid of pidTokens) {
      if (!/^\d+$/.test(rawPid)) {
        errs.push(`kill: failed to parse argument: '${rawPid}'`);
        continue;
      }
      const pid = Number(rawPid);
      const target = procs.find((p) => p.pid === pid);
      if (!target) {
        errs.push(`kill: (${pid}) - No such process`);
        continue;
      }
      if (!target.killable) {
        errs.push(`kill: (${pid}) - Operation not permitted (protected system process)`);
        continue;
      }
      killedPids.push(pid);
      outs.push(`Sent signal to PID ${pid} (${target.command})`);
    }

    return {
      stdout: outs.join('\n'),
      stderr: errs.join('\n'),
      exitCode: errs.length > 0 && killedPids.length === 0 ? 1 : 0,
      cwd,
      vfs,
      killedPids: killedPids.length > 0 ? killedPids : undefined,
    };
  }

  if (cmd === 'cd') {
    const dest = args[0] || '/home/maren';
    const next = normalizePath(cwd, dest);
    const node = vfs[next];
    if (!node) return fail(`cd: ${dest}: No such file or directory`);
    if (node.type !== 'dir') return fail(`cd: ${dest}: Not a directory`);
    cwd = next;
    return ok('');
  }

  if (cmd === 'ls' || cmd === 'll') {
    let showAll = cmd === 'll';
    let longFmt = cmd === 'll';
    const targets: string[] = [];

    for (const a of args) {
      if (a.startsWith('-') && a.length > 1) {
        if (a.includes('a')) showAll = true;
        if (a.includes('l')) longFmt = true;
      } else {
        targets.push(a);
      }
    }

    const targetPath = normalizePath(cwd, targets[0] || '.');
    const targetNode = vfs[targetPath];
    if (!targetNode) return fail(`ls: cannot access '${targets[0] || '.'}': No such file or directory`);

    if (targetNode.type === 'file') {
      if (longFmt) {
        return ok(`${formatPerms(targetNode)} 1 ${targetNode.owner.padEnd(6)} ${String(targetNode.data.length).padStart(7)} ${targets[0] || targetPath}`);
      }
      return ok(targets[0] || targetPath);
    }

    const entries = listDirEntries(vfs, targetPath).filter((e) => showAll || !e.name.startsWith('.'));
    if (entries.length === 0) return ok('');

    if (longFmt) {
      const lines = entries.map((e) => {
        const size = e.node.type === 'file' ? e.node.data.length : 4096;
        const suffix = e.node.type === 'dir' ? '/' : '';
        return `${formatPerms(e.node)} 1 ${e.node.owner.padEnd(6)} ${String(size).padStart(7)} ${e.name}${suffix}`;
      });
      return ok(lines.join('\n'));
    }

    return ok(entries.map((e) => (e.node.type === 'dir' ? `${e.name}/` : e.name)).join('  '));
  }

  if (cmd === 'cat') {
    if (args.length === 0) return ok(stdin);
    const outs: string[] = [];
    const errs: string[] = [];
    for (const a of args) {
      const r = readVfsTextForCmd(vfs, cwd, a);
      if (r.error) errs.push(`cat: ${r.error}`);
      else outs.push(r.text || '');
    }
    return {
      stdout: outs.join('\n'),
      stderr: errs.join('\n'),
      exitCode: errs.length > 0 ? 1 : 0,
      cwd,
      vfs,
    };
  }

  if (cmd === 'head' || cmd === 'tail') {
    let count = 10;
    const files: string[] = [];
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '-n' && args[i + 1]) {
        count = Math.max(1, parseInt(args[++i], 10) || 10);
      } else if (/^-\d+$/.test(args[i])) {
        count = Math.max(1, parseInt(args[i].slice(1), 10) || 10);
      } else {
        files.push(args[i]);
      }
    }
    let content = stdin;
    if (files.length > 0) {
      const r = readVfsTextForCmd(vfs, cwd, files[0]);
      if (r.error) return fail(`${cmd}: ${r.error}`);
      content = r.text || '';
    }
    const lines = content.split('\n');
    const sliced = cmd === 'head' ? lines.slice(0, count) : lines.slice(-count);
    return ok(sliced.join('\n'));
  }

  if (cmd === 'echo') {
    return ok(args.join(' '));
  }

  if (cmd === 'chmod') {
    if (args.length < 2) return fail('chmod: missing operand');
    const mode = args[0];
    const target = normalizePath(cwd, args[1]);
    const res = applyChmod(vfs, target, mode);
    if (!res.ok || !res.vfs) return fail(res.error || 'chmod failed');
    vfs = res.vfs;
    return ok('');
  }

  if (cmd === 'find') {
    const rootArg = args[0] && !args[0].startsWith('-') ? args[0] : '.';
    const root = normalizePath(cwd, rootArg);
    let namePat: RegExp | null = null;
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '-name' && args[i + 1]) {
        const glob = args[++i].replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
        namePat = new RegExp(`^${glob}$`);
      }
    }
    const prefix = root === '/' ? '/' : root + '/';
    const hits = Object.keys(vfs)
      .filter((p) => p === root || p.startsWith(prefix))
      .filter((p) => {
        if (!namePat) return true;
        const name = p.slice(p.lastIndexOf('/') + 1);
        return namePat.test(name);
      })
      .sort();
    return ok(hits.join('\n'));
  }

  if (cmd === 'grep') {
    let showLine = false;
    let ignoreCase = false;
    let extended = false;
    let recursive = false;
    let invert = false;
    const positional: string[] = [];

    for (const a of args) {
      if (a.startsWith('-') && a.length > 1) {
        if (a.includes('n')) showLine = true;
        if (a.includes('i')) ignoreCase = true;
        if (a.includes('E')) extended = true;
        if (a.includes('r') || a.includes('R')) recursive = true;
        if (a.includes('v')) invert = true;
      } else {
        positional.push(a);
      }
    }

    if (positional.length === 0) return fail('Usage: grep [OPTIONS] PATTERN [FILE...]');
    const patternRaw = positional[0];
    const files = positional.slice(1);
    let regex: RegExp;
    try {
      const source = extended
        ? patternRaw
        : patternRaw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      regex = new RegExp(source, ignoreCase ? 'i' : '');
    } catch (e) {
      return fail(`grep: invalid pattern: ${e instanceof Error ? e.message : String(e)}`);
    }

    const searchContent = (label: string | null, text: string): string[] => {
      const lines = text.split('\n');
      const matched: string[] = [];
      for (let idx = 0; idx < lines.length; idx++) {
        const line = lines[idx];
        const hit = regex.test(line);
        if (invert ? !hit : hit) {
          const prefixParts: string[] = [];
          if (label) prefixParts.push(label);
          if (showLine) prefixParts.push(String(idx + 1));
          matched.push(prefixParts.length > 0 ? `${prefixParts.join(':')}:${line}` : line);
        }
      }
      return matched;
    };

    if (files.length === 0) {
      const hits = searchContent(null, stdin);
      return { stdout: hits.join('\n'), stderr: '', exitCode: hits.length > 0 ? 0 : 1, cwd, vfs };
    }

    const targetList: string[] = [];
    for (const f of files) {
      const full = normalizePath(cwd, f);
      const node = vfs[full];
      if (!node) return fail(`grep: ${f}: No such file or directory`);
      if (node.type === 'dir') {
        if (!recursive) return fail(`grep: ${f}: Is a directory`);
        const pref = full === '/' ? '/' : full + '/';
        for (const [p, n] of Object.entries(vfs)) {
          if (n.type === 'file' && p.startsWith(pref)) targetList.push(p);
        }
      } else {
        targetList.push(full);
      }
    }

    const allHits: string[] = [];
    const showPrefix = targetList.length > 1 || recursive;
    for (const p of targetList) {
      const node = vfs[p];
      if (node.type === 'file') {
        if (!isReadable(node)) {
          return fail(`grep: ${p}: Permission denied`);
        }
        allHits.push(...searchContent(showPrefix ? p : null, bytesToUtf8(node.data)));
      }
    }
    return { stdout: allHits.join('\n'), stderr: '', exitCode: allHits.length > 0 ? 0 : 1, cwd, vfs };
  }

  if (cmd === 'sort') {
    let reverse = false;
    let numeric = false;
    const files: string[] = [];
    for (const a of args) {
      if (a.startsWith('-') && a.length > 1) {
        if (a.includes('r')) reverse = true;
        if (a.includes('n')) numeric = true;
      } else {
        files.push(a);
      }
    }
    let text = stdin;
    if (files.length > 0) {
      const r = readVfsTextForCmd(vfs, cwd, files[0]);
      if (r.error) return fail(`sort: ${r.error}`);
      text = r.text || '';
    }
    const lines = text.split('\n').filter((l) => l.length > 0);
    lines.sort((a, b) => {
      const cmp = numeric ? (parseFloat(a) || 0) - (parseFloat(b) || 0) : a.localeCompare(b);
      return reverse ? -cmp : cmp;
    });
    return ok(lines.join('\n'));
  }

  if (cmd === 'uniq') {
    const countMode = args.includes('-c');
    const lines = stdin.split('\n').filter((l) => l.length > 0);
    const out: string[] = [];
    let prev: string | null = null;
    let count = 0;

    const flush = () => {
      if (prev === null) return;
      out.push(countMode ? `${String(count).padStart(7)} ${prev}` : prev);
    };

    for (const line of lines) {
      if (line === prev) {
        count++;
      } else {
        flush();
        prev = line;
        count = 1;
      }
    }
    flush();
    return ok(out.join('\n'));
  }

  if (cmd === 'wc') {
    const linesOnly = args.includes('-l');
    const files = args.filter((a) => !a.startsWith('-'));
    let text = stdin;
    if (files.length > 0) {
      const r = readVfsTextForCmd(vfs, cwd, files[0]);
      if (r.error) return fail(`wc: ${r.error}`);
      text = r.text || '';
    }
    const lineCount = text ? text.split('\n').length : 0;
    const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;
    const byteCount = utf8ToBytes(text).length;
    if (linesOnly) return ok(String(lineCount));
    return ok(`${lineCount} ${wordCount} ${byteCount}${files[0] ? ' ' + files[0] : ''}`);
  }

  if (cmd === 'base64') {
    const decode = args.includes('-d') || args.includes('--decode');
    const files = args.filter((a) => !a.startsWith('-'));
    let text = stdin;
    if (files.length > 0) {
      const r = readVfsTextForCmd(vfs, cwd, files[0]);
      if (r.error) return fail(`base64: ${r.error}`);
      text = r.text || '';
    }
    try {
      if (decode) {
        return ok(decodeBase64UrlForgiving(text));
      }
      return ok(bytesToBase64(utf8ToBytes(text)));
    } catch {
      return fail('base64: invalid input');
    }
  }

  if (cmd === 'sha256sum') {
    const files = args.filter((a) => !a.startsWith('-'));
    if (files.length === 0) {
      return ok(`${sha256Hex(utf8ToBytes(stdin))}  -`);
    }
    const full = normalizePath(cwd, files[0]);
    const node = vfs[full];
    if (!node || node.type !== 'file') return fail(`sha256sum: ${files[0]}: No such file`);
    if (!isReadable(node)) return fail(`sha256sum: ${files[0]}: Permission denied`);
    return ok(`${sha256Hex(node.data)}  ${files[0]}`);
  }

  if (cmd === 'jq') {
    const rawOut = args.includes('-r');
    const nonFlags = args.filter((a) => !a.startsWith('-'));
    const expr = nonFlags[0] || '.';
    const fileArg = nonFlags[1];
    let text = stdin;
    if (fileArg) {
      const r = readVfsTextForCmd(vfs, cwd, fileArg);
      if (r.error) return fail(`jq: ${r.error}`);
      text = r.text || '';
    }
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    const out: string[] = [];
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line);
        const res = evalJqExpr(parsed, expr);
        if (res.matched) {
          if (typeof res.value === 'string') {
            out.push(rawOut ? res.value : JSON.stringify(res.value));
          } else {
            out.push(JSON.stringify(res.value));
          }
        }
      } catch {
        return fail('jq: parse error: Invalid JSON input');
      }
    }
    return ok(out.join('\n'));
  }

  if (cmd === 'git') {
    const repoRoot = findGitRepoRoot(cwd, ctx.gitRepos);
    if (!repoRoot) return fail('fatal: not a git repository (or any of the parent directories)');
    const commits = ctx.gitRepos[repoRoot];
    const sub = args[0] || 'status';

    if (sub === 'status') {
      return ok('On branch main\nnothing to commit, working tree clean');
    }
    if (sub === 'log') {
      const showPatch = args.includes('-p') || args.includes('--patch');
      const out = commits.map((c) => {
        const head = [
          `commit ${c.hash}`,
          `Author: ${c.author}`,
          `Date:   ${c.date}`,
          '',
          `    ${c.message}`,
        ];
        if (showPatch) {
          head.push('', c.diff);
        }
        return head.join('\n');
      });
      return ok(out.join('\n\n'));
    }
    if (sub === 'show') {
      const targetHash = args[1];
      const commit = targetHash ? commits.find((c) => c.hash.startsWith(targetHash)) : commits[0];
      if (!commit) return fail(`fatal: bad object ${targetHash || ''}`);
      return ok(
        [
          `commit ${commit.hash}`,
          `Author: ${commit.author}`,
          `Date:   ${commit.date}`,
          '',
          `    ${commit.message}`,
          '',
          commit.diff,
        ].join('\n')
      );
    }
    return fail(`git: '${sub}' is not a supported forensic subcommand (use status, log, log -p, show)`);
  }

  if (cmd === 'ss') {
    const rows: string[] = ['Netid  State   Local Address:Port   Process'];
    for (const node of ctx.network.nodes) {
      if (!node.services) continue;
      for (const svc of node.services) {
        rows.push(`tcp    LISTEN  ${svc.bindAddress}:${svc.port}  users:(("${svc.name}",host="${node.id}"))`);
      }
    }
    return ok(rows.join('\n'));
  }

  if (cmd === 'ip') {
    const sub = args[0] || 'route';
    const ws = ctx.network.nodes.find((n) => n.id === 'ws');
    if (!ws) return fail('ip: interface ws not found');
    if (sub === 'route' || sub === 'r') {
      const routes = (ws.routes || []).map((r) => `${r.cidr} via ${r.via} dev eth0`);
      return ok(routes.join('\n'));
    }
    if (sub === 'addr' || sub === 'a') {
      return ok(`2: eth0: <BROADCAST,MULTICAST,UP>\n    inet ${ws.ip}/${ws.mask} scope global eth0`);
    }
    return fail(`ip: unsupported object '${sub}' (try 'ip route' or 'ip addr')`);
  }

  if (cmd === 'dig') {
    let host = '';
    let dnsServer: string | undefined;
    for (const a of args) {
      if (a.startsWith('@')) dnsServer = a.slice(1);
      else host = a;
    }
    if (!host) return fail('Usage: dig <hostname> [@dns_server]');
    const res = resolveHost(ctx.network, 'ws', host, dnsServer || ctx.network.dnsServerIp);
    if (!res.ip) {
      return fail(`; <<>> DiG <<>> ${host}${dnsServer ? ' @' + dnsServer : ''}\n;; status: NXDOMAIN (or unreachable DNS server)`);
    }
    return ok(
      [
        `; <<>> DiG <<>> ${host} @${dnsServer || ctx.network.dnsServerIp}`,
        ';; ANSWER SECTION:',
        `${host}.        300     IN      A       ${res.ip}`,
      ].join('\n')
    );
  }

  if (cmd === 'ping') {
    const host = args.find((a) => !a.startsWith('-'));
    if (!host) return fail('Usage: ping <host_or_ip>');
    const res = tracePacket(ctx.network, 'ws', host, 'ICMP');
    if (!res.resolvedIp) return fail(`ping: ${host}: Name or service not known`);
    if (!res.reachable && res.resolvedIp !== '127.0.0.1') {
      return fail(`PING ${host} (${res.resolvedIp}): 56 data bytes\n--- ${host} ping statistics ---\n3 packets transmitted, 0 received, 100% packet loss (${res.summary})`);
    }
    return ok(
      [
        `PING ${host} (${res.resolvedIp}) 56(84) bytes of data.`,
        `64 bytes from ${res.resolvedIp}: icmp_seq=1 ttl=63 time=${res.rttMs.toFixed(1)} ms`,
        `64 bytes from ${res.resolvedIp}: icmp_seq=2 ttl=63 time=${(res.rttMs + 0.1).toFixed(1)} ms`,
        `--- ${host} ping statistics ---`,
        `2 packets transmitted, 2 received, 0% packet loss (${res.dnsSource === 'hosts' ? 'resolved via /etc/hosts' : res.summary})`,
      ].join('\n')
    );
  }

  if (cmd === 'traceroute') {
    const host = args.find((a) => !a.startsWith('-'));
    if (!host) return fail('Usage: traceroute <host_or_ip>');
    const res = tracePacket(ctx.network, 'ws', host, 'ICMP');
    const lines = [`traceroute to ${host} (${res.resolvedIp || '?'}), 30 hops max`];
    res.hops.forEach((h, i) => {
      lines.push(` ${i + 1}  ${h.nodeLabel} (${h.ip})  ${h.action === 'DROP' ? '* * * [' + h.detail + ']' : `${(i + 1) * 0.9} ms`}`);
    });
    return {
      stdout: lines.join('\n'),
      stderr: '',
      exitCode: res.reachable ? 0 : 1,
      cwd,
      vfs,
    };
  }

  if (cmd === 'probe') {
    if (args.length < 2) return fail('Usage: probe <host_or_ip> <tcp_port>');
    const host = args[0];
    const port = Number(args[1]);
    if (Number.isNaN(port)) return fail(`probe: invalid port '${args[1]}'`);
    const res = tracePacket(ctx.network, 'ws', host, 'TCP', port);
    const hopLog = res.hops.map((h, i) => `  [hop ${i + 1}] ${h.nodeId} (${h.ip}) -> ${h.action}: ${h.detail}`).join('\n');
    if (!res.connected) {
      return fail(`${hopLog}\nResult: ${res.summary}`);
    }
    return ok(`${hopLog}\nResult: ${res.summary}`);
  }

  if (cmd === 'curl') {
    let includeHeaders = false;
    const headers: Record<string, string> = {};
    let url = '';
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '-i' || a === '--include') {
        includeHeaders = true;
      } else if (a === '-s' || a === '--silent') {
        // silent flag accepted
      } else if ((a === '-H' || a === '--header') && args[i + 1]) {
        const raw = args[++i];
        const colon = raw.indexOf(':');
        if (colon > 0) {
          headers[raw.slice(0, colon).trim()] = raw.slice(colon + 1).trim();
        }
      } else if (!a.startsWith('-')) {
        url = a;
      }
    }
    if (!url) return fail('Usage: curl [-i] [-H "Header: Value"] <url>');
    const resp = simulateHttpRequest(ctx.network, 'ws', url, headers);
    if (resp.error) return fail(resp.error);

    const headerLines = [
      `HTTP/1.1 ${resp.status} ${resp.statusText}`,
      ...Object.entries(resp.headers).map(([k, v]) => `${k}: ${v}`),
      '',
    ].join('\n');
    const output = includeHeaders ? `${headerLines}${resp.body}` : resp.body;
    return {
      stdout: output,
      stderr: '',
      exitCode: resp.ok ? 0 : 22,
      cwd,
      vfs,
    };
  }

  return fail(`${cmd}: command not found (run 'help' to see available commands)`, 127);
}

function executePipeline(pipeline: ParsedPipeline, ctx: ShellContext): StageResult {
  let stdin = '';
  let currentVfs = ctx.vfs;
  let currentCwd = ctx.cwd;
  let currentProcesses = ctx.processes;
  const stderrParts: string[] = [];
  const killedPids: number[] = [];
  let lastExit = 0;
  let cleared = false;

  for (const stage of pipeline.stages) {
    const res = runSingleCommand(stage.argv, stdin, {
      ...ctx,
      cwd: currentCwd,
      vfs: currentVfs,
      processes: currentProcesses,
    });
    currentVfs = res.vfs;
    currentCwd = res.cwd;
    if (res.killedPids && res.killedPids.length > 0) {
      killedPids.push(...res.killedPids);
      if (currentProcesses) {
        currentProcesses = currentProcesses.filter((p) => !res.killedPids!.includes(p.pid));
      }
    }
    stdin = res.stdout;
    lastExit = res.exitCode;
    if (res.cleared) cleared = true;
    if (res.stderr) stderrParts.push(res.stderr);
  }

  if (pipeline.redirect) {
    const targetPath = normalizePath(currentCwd, pipeline.redirect.path);
    const content = stdin.endsWith('\n') || stdin === '' ? stdin : stdin + '\n';
    const writeRes = writeFileBytes(currentVfs, targetPath, utf8ToBytes(content), {
      append: pipeline.redirect.mode === 'append',
    });
    if (!writeRes.ok || !writeRes.vfs) {
      stderrParts.push(writeRes.error || 'Redirection failed');
      lastExit = 1;
    } else {
      currentVfs = writeRes.vfs;
      stdin = '';
    }
  }

  return {
    stdout: stdin,
    stderr: stderrParts.join('\n'),
    exitCode: lastExit,
    cwd: currentCwd,
    vfs: currentVfs,
    cleared,
    killedPids: killedPids.length > 0 ? killedPids : undefined,
  };
}

export function executeShellCommand(input: string, ctx: ShellContext): ShellExecResult {
  const parsed = parseShellLine(input);
  if (parsed.error) {
    return {
      stdout: '',
      stderr: parsed.error,
      exitCode: 2,
      cwd: ctx.cwd,
      vfs: ctx.vfs,
    };
  }
  if (parsed.chains.length === 0) {
    return { stdout: '', stderr: '', exitCode: 0, cwd: ctx.cwd, vfs: ctx.vfs };
  }

  let curCtx = { ...ctx };
  const stdoutChunks: string[] = [];
  const stderrChunks: string[] = [];
  const allKilledPids: number[] = [];
  let lastExit = 0;
  let cleared = false;

  for (const item of parsed.chains) {
    if (item.operator === 'and' && lastExit !== 0) {
      break;
    }
    const res = executePipeline(item.pipeline, curCtx);
    const nextProcs =
      res.killedPids && curCtx.processes
        ? curCtx.processes.filter((p) => !res.killedPids!.includes(p.pid))
        : curCtx.processes;
    curCtx = { ...curCtx, cwd: res.cwd, vfs: res.vfs, processes: nextProcs };
    if (res.killedPids) {
      allKilledPids.push(...res.killedPids);
    }
    lastExit = res.exitCode;
    if (res.cleared) {
      cleared = true;
      stdoutChunks.length = 0;
      stderrChunks.length = 0;
    }
    if (res.stdout) stdoutChunks.push(res.stdout);
    if (res.stderr) stderrChunks.push(res.stderr);
  }

  return {
    stdout: stdoutChunks.join('\n'),
    stderr: stderrChunks.join('\n'),
    exitCode: lastExit,
    cwd: curCtx.cwd,
    vfs: curCtx.vfs,
    cleared,
    killedPids: allKilledPids.length > 0 ? allKilledPids : undefined,
  };
}
