import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Binary, Volume2, VolumeX } from 'lucide-react';
import { CASE01_ENDINGS } from '../content/case01Endings';
import {
  playErrorThud,
  playMechanicalKeyClick,
  playTabCompleteTick,
  playTerminalStartupChime,
} from '../engine/audio';
import { executeShellCommand } from '../engine/shell/commands';
import { completeShellInput } from '../engine/shell/completion';
import { useTraceOS } from '../engine/store';
import { normalizePath } from '../engine/vfs';

interface OutputBlock {
  id: string;
  cwd: string;
  command?: string;
  stdout?: string;
  stderr?: string;
  hexFilePath?: string;
  broadcastTone?: 'info' | 'warn' | 'alert';
}

const MANUAL_ALIAS: Record<string, string> = {
  cli: 'cli-nav',
  nav: 'cli-nav',
  grep: 'cli-search-jq-git',
  jq: 'cli-search-jq-git',
  git: 'cli-search-jq-git',
  hex: 'hex-magic',
  hexpeek: 'hex-magic',
  sql: 'sql-ref',
  sqlite: 'sql-ref',
  net: 'net-ref',
  netops: 'net-ref',
  curl: 'net-ref',
  jwt: 'net-ref',
};

function getInitialBootBanner(campaignTitle?: string, bootMotd?: string): OutputBlock {
  const defaultLines = [
    `TraceOS Recovery Shell (TermSH) — ${campaignTitle || 'Snapshot 2026-11-15 03:00 UTC'}`,
    'Logged in as analyst@maren-x1. Type `help`, `man <topic>`, or `ps`.',
    'Hint: Inspect `/home/maren/README_IF_MISSING.txt` to begin the investigation.',
  ].join('\n');

  return {
    id: 'boot-banner',
    cwd: '/home/maren',
    stdout: bootMotd || defaultLines,
  };
}

function ShellPromptHeader({ cwd }: { cwd: string }) {
  return (
    <div className="leading-tight select-text">
      <span style={{ color: 'var(--t-term-prompt)' }}>┌──(</span>
      <span className="font-semibold" style={{ color: 'var(--t-term-user)' }}>
        analyst@maren-x1
      </span>
      <span style={{ color: 'var(--t-term-prompt)' }}>)-[</span>
      <span className="font-semibold" style={{ color: 'var(--t-term-path)' }}>
        {cwd}
      </span>
      <span style={{ color: 'var(--t-term-prompt)' }}>]</span>
    </div>
  );
}

export function TermSH() {
  const {
    campaign,
    vfs,
    network,
    processes,
    killProcess,
    terminalBroadcasts,
    campaignResetNonce,
    isAppUnlocked,
    updateVfs,
    openApp,
    soundEnabled,
    setSoundEnabled,
    soundVolume,
    setSoundVolume,
    case01EndingChoice,
  } = useTraceOS();
  const effectiveBootMotd =
    campaign.campaignId === 'campaign-02' && case01EndingChoice
      ? CASE01_ENDINGS[case01EndingChoice].case02BootMotd
      : campaign.onboarding?.bootMotd;

  const [cwd, setCwd] = useState('/home/maren');
  const [input, setInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState<number>(-1);
  const [blocks, setBlocks] = useState<OutputBlock[]>(() => [
    getInitialBootBanner(campaign.title, effectiveBootMotd),
  ]);

  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastCampaignRef = useRef<string>(campaign.campaignId);
  const lastResetNonceRef = useRef<number>(campaignResetNonce);
  const chimePendingRef = useRef<boolean>(false);
  const renderedBroadcastIdsRef = useRef<Set<string>>(
    new Set(terminalBroadcasts.map((b) => b.id))
  );

  useEffect(() => {
    if (typeof window !== 'undefined' && navigator.userActivation && !navigator.userActivation.hasBeenActive) {
      chimePendingRef.current = true;
    } else {
      playTerminalStartupChime();
    }
  }, []);

  const flushPendingStartupChime = () => {
    if (chimePendingRef.current) {
      chimePendingRef.current = false;
      playTerminalStartupChime();
    }
  };

  useEffect(() => {
    if (
      lastCampaignRef.current !== campaign.campaignId ||
      lastResetNonceRef.current !== campaignResetNonce
    ) {
      lastCampaignRef.current = campaign.campaignId;
      lastResetNonceRef.current = campaignResetNonce;
      renderedBroadcastIdsRef.current = new Set(terminalBroadcasts.map((b) => b.id));
      setCwd('/home/maren');
      setHistory([]);
      setHistoryIdx(-1);
      setBlocks([
        {
          id: `switch-${campaign.campaignId}-${campaignResetNonce}`,
          cwd: '/home/maren',
          stdout:
            effectiveBootMotd ||
            [
              `TraceOS Recovery Shell (TermSH) — Mounted ${campaign.title || campaign.campaignId}`,
              campaign.subtitle || 'Workstation snapshot active.',
              'Inspect `/home/maren/README_IF_MISSING.txt` to begin.',
            ].join('\n'),
        },
      ]);
      playTerminalStartupChime();
    }
  }, [
    campaign.campaignId,
    campaign.title,
    campaign.subtitle,
    effectiveBootMotd,
    campaignResetNonce,
    terminalBroadcasts,
  ]);

  useEffect(() => {
    const activeIds = new Set(terminalBroadcasts.map((b) => b.id));
    for (const id of Array.from(renderedBroadcastIdsRef.current)) {
      if (!activeIds.has(id)) {
        renderedBroadcastIdsRef.current.delete(id);
      }
    }

    const fresh = terminalBroadcasts.filter((b) => !renderedBroadcastIdsRef.current.has(b.id));
    if (fresh.length === 0) return;

    for (const b of fresh) {
      renderedBroadcastIdsRef.current.add(b.id);
    }

    setBlocks((prev) => [
      ...prev,
      ...fresh.map((b) => ({
        id: b.id,
        cwd,
        stdout: b.text,
        broadcastTone: b.tone,
      })),
    ]);
  }, [terminalBroadcasts, cwd]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
    if (
      typeof window !== 'undefined' &&
      typeof CustomEvent === 'function' &&
      typeof window.dispatchEvent === 'function'
    ) {
      window.dispatchEvent(new CustomEvent('traceos-layout-shift'));
    }
  }, [blocks]);

  const completionPreview = useMemo(() => {
    if (!input.trim()) return null;
    const res = completeShellInput(input, cwd, vfs);
    return res.candidates.length > 0 ? res : null;
  }, [input, cwd, vfs]);

  const detectBinaryCatTarget = (trimmedCmd: string, stdout?: string): string | undefined => {
    const m = trimmedCmd.match(/^cat\s+([^\s|>]+)$/);
    if (!m) return undefined;
    const targetPath = normalizePath(cwd, m[1]);
    const node = vfs[targetPath];
    if (!node || node.type !== 'file') return undefined;

    const looksBinaryExt =
      /\.(bin|hdr|png|db|sqlite)$/i.test(targetPath) || targetPath.endsWith('budget_2026.txt');
    const hasBinaryBytes = Boolean(
      stdout && (stdout.includes('\uFFFD') || /[\x00-\x08\x0E-\x1F]/.test(stdout))
    );
    if (looksBinaryExt || hasBinaryBytes) {
      return targetPath;
    }
    return undefined;
  };

  const runCommand = (raw: string) => {
    flushPendingStartupChime();
    const trimmed = raw.trim();
    const blockId = `blk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    if (!trimmed) {
      setBlocks((prev) => [...prev, { id: blockId, cwd, command: '' }]);
      return;
    }

    setHistory((prev) => [trimmed, ...prev.slice(0, 99)]);
    setHistoryIdx(-1);

    const hexMatch = trimmed.match(/^hexpeek(?:\s+([^\s]+))?$/);
    if (hexMatch) {
      if (!isAppUnlocked('hex')) {
        openApp('hex');
        setBlocks((prev) => [
          ...prev,
          {
            id: blockId,
            cwd,
            command: trimmed,
            stderr:
              campaign.onboarding?.appUnlockHints?.hex ||
              'HexPeek is locked during initial triage (unlocks after Objective 1.5 or Skip Onboarding).',
          },
        ]);
        return;
      }
      const targetArg = hexMatch[1];
      if (!targetArg) {
        openApp('hex');
        setBlocks((prev) => [
          ...prev,
          { id: blockId, cwd, command: trimmed, stdout: 'Opened HexPeek inspector.' },
        ]);
        return;
      }
      const targetPath = normalizePath(cwd, targetArg);
      const node = vfs[targetPath];
      if (!node || node.type !== 'file') {
        playErrorThud();
        setBlocks((prev) => [
          ...prev,
          { id: blockId, cwd, command: trimmed, stderr: `hexpeek: '${targetArg}': No such file` },
        ]);
        return;
      }
      openApp('hex', { filePath: targetPath });
      setBlocks((prev) => [
        ...prev,
        { id: blockId, cwd, command: trimmed, stdout: `Mounted ${targetPath} in HexPeek.` },
      ]);
      return;
    }

    const manMatch = trimmed.match(/^man(?:\s+([^\s]+))?$/);
    if (manMatch) {
      const topic = (manMatch[1] || 'cli').toLowerCase();
      const pageId = MANUAL_ALIAS[topic] || 'cli-nav';
      openApp('manual', { manualPageId: pageId });
      setBlocks((prev) => [
        ...prev,
        { id: blockId, cwd, command: trimmed, stdout: `Opened FieldManual (${pageId}).` },
      ]);
      return;
    }

    const res = executeShellCommand(trimmed, {
      cwd,
      vfs,
      gitRepos: campaign.gitRepos,
      network,
      processes,
    });

    if (res.vfs !== vfs) {
      updateVfs(res.vfs);
    }
    if (res.cwd !== cwd) {
      setCwd(res.cwd);
    }
    if (res.killedPids && res.killedPids.length > 0) {
      for (const pid of res.killedPids) {
        killProcess(pid);
      }
    }

    if (res.exitCode !== 0 || Boolean(res.stderr)) {
      playErrorThud();
    }

    if (res.cleared) {
      setBlocks([]);
    } else {
      const hexFilePath = detectBinaryCatTarget(trimmed, res.stdout);
      setBlocks((prev) => [
        ...prev,
        {
          id: blockId,
          cwd,
          command: trimmed,
          stdout: res.stdout,
          stderr: res.stderr,
          hexFilePath,
        },
      ]);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = input;
    setInput('');
    runCommand(cmd);
  };

  const applyCandidateClick = (
    insertValue: string,
    kind: 'command' | 'subcommand' | 'dir' | 'file',
    prefixStart: number
  ) => {
    flushPendingStartupChime();
    const head = input.slice(0, prefixStart);
    const suffix = kind === 'dir' ? '' : ' ';
    setInput(head + insertValue + suffix);
    playTabCompleteTick();
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    flushPendingStartupChime();

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      setBlocks([]);
      return;
    }
    if (e.ctrlKey && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      const aborted = input;
      setInput('');
      setHistoryIdx(-1);
      playErrorThud();
      setBlocks((prev) => [
        ...prev,
        { id: `int-${Date.now()}`, cwd, command: `${aborted}^C` },
      ]);
      return;
    }

    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.key === ' ') {
        playMechanicalKeyClick('space');
      } else if (e.key === 'Enter') {
        playMechanicalKeyClick('enter');
      } else if (e.key === 'Backspace') {
        playMechanicalKeyClick('backspace');
      } else if (e.key.length === 1) {
        playMechanicalKeyClick('char');
      }
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (history.length === 0) return;
      const nextIdx = Math.min(history.length - 1, historyIdx + 1);
      setHistoryIdx(nextIdx);
      setInput(history[nextIdx]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyIdx <= 0) {
        setHistoryIdx(-1);
        setInput('');
      } else {
        const nextIdx = historyIdx - 1;
        setHistoryIdx(nextIdx);
        setInput(history[nextIdx]);
      }
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const completion = completeShellInput(input, cwd, vfs);
      if (completion.applied) {
        setInput(completion.completedInput);
        playTabCompleteTick();
      } else if (completion.candidates.length > 1) {
        playTabCompleteTick();
        setBlocks((prev) => [
          ...prev,
          {
            id: `tab-${Date.now()}`,
            cwd,
            command: input,
            stdout: completion.candidates.map((c) => c.label).join('  '),
          },
        ]);
      } else if (completion.candidates.length === 0 && input.trim().length > 0) {
        playErrorThud();
      }
    }
  };

  return (
    <div
      className="flex flex-col h-full"
      style={{ backgroundColor: 'var(--t-term-bg)', color: 'var(--t-term-text)' }}
    >
      {/* Toolbar */}
      <div
        className="min-h-[42px] shrink-0 px-3 py-1 border-b-2 flex flex-wrap items-center justify-between gap-2"
        style={{
          backgroundColor: 'var(--t-surface)',
          color: 'var(--t-text)',
          borderColor: 'var(--t-border-active)',
        }}
      >
        <div className="flex items-center gap-2 t-text-xs min-w-0 truncate">
          <span className="font-semibold" style={{ color: 'var(--t-text-muted)' }}>
            cwd:
          </span>
          <span className="t-text-mono font-bold truncate" style={{ color: 'var(--t-accent-text)' }}>
            {cwd}
          </span>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
          <div className="flex items-center gap-1.5 t-btn px-2 py-0.5">
            <button
              type="button"
              onClick={() => setSoundEnabled(!soundEnabled)}
              title={soundEnabled ? 'Mute terminal audio' : 'Unmute terminal audio'}
              className="flex items-center gap-1 t-text-xs font-semibold whitespace-nowrap shrink-0"
            >
              {soundEnabled && soundVolume > 0 ? (
                <Volume2 className="w-3.5 h-3.5" style={{ color: 'var(--t-accent-text)' }} />
              ) : (
                <VolumeX className="w-3.5 h-3.5" style={{ color: 'var(--t-text-muted)' }} />
              )}
              <span className="t-text-xs font-bold">
                {soundEnabled ? `${Math.round(soundVolume * 100)}%` : 'MUTE'}
              </span>
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={soundEnabled ? Math.round(soundVolume * 100) : 0}
              onChange={(e) => {
                const pct = Number(e.target.value);
                if (pct === 0) {
                  setSoundEnabled(false);
                } else {
                  if (!soundEnabled) setSoundEnabled(true);
                  setSoundVolume(pct / 100);
                }
              }}
              aria-label="Terminal audio volume"
              className="w-12 h-1.5 cursor-pointer"
              style={{ accentColor: 'var(--t-primary-bg)' }}
            />
          </div>

          <button
            type="button"
            onClick={() => runCommand('cat /home/maren/README_IF_MISSING.txt')}
            className="px-2.5 py-1 t-btn t-text-xs font-semibold whitespace-nowrap shrink-0"
          >
            Read Note
          </button>
          <button
            type="button"
            onClick={() => openApp('manual', { manualPageId: 'cli-nav' })}
            className="px-2.5 py-1 t-btn t-text-xs font-semibold whitespace-nowrap shrink-0"
          >
            CLI Docs
          </button>
          <button
            type="button"
            onClick={() => setBlocks([])}
            className="px-2.5 py-1 t-btn t-text-xs font-semibold whitespace-nowrap shrink-0"
          >
            Clear
          </button>
        </div>
      </div>

      {/* Scrollback + Two-Line Prompt */}
      <div
        ref={scrollRef}
        onClick={() => {
          flushPendingStartupChime();
          const sel = window.getSelection()?.toString();
          if (!sel) inputRef.current?.focus();
        }}
        className="flex-1 min-h-0 overflow-y-auto p-3.5 t-term-font cursor-text select-text"
        style={{ backgroundColor: 'var(--t-term-bg)', color: 'var(--t-term-text)' }}
      >
        {blocks.map((b) => (
          <div key={b.id} className="mb-3">
            {b.command !== undefined && (
              <div>
                <ShellPromptHeader cwd={b.cwd} />
                <div className="flex items-baseline gap-1.5 leading-tight">
                  <span style={{ color: 'var(--t-term-prompt)' }}>└─$</span>
                  <span className="break-all" style={{ color: 'var(--t-term-path)' }}>
                    {b.command}
                  </span>
                </div>
              </div>
            )}
            {b.stdout && (
              <pre
                className="whitespace-pre-wrap break-words mt-1 t-term-font leading-snug"
                style={
                  b.broadcastTone === 'alert'
                    ? {
                        padding: '8px 10px',
                        backgroundColor: 'rgba(155, 35, 53, 0.28)',
                        border: '1px solid var(--t-term-error)',
                        color: 'var(--t-term-error)',
                      }
                    : b.broadcastTone === 'warn'
                    ? {
                        padding: '8px 10px',
                        backgroundColor: 'rgba(242, 193, 78, 0.14)',
                        border: '1px solid var(--t-term-prompt)',
                        color: 'var(--t-term-prompt)',
                      }
                    : b.broadcastTone === 'info'
                    ? {
                        padding: '8px 10px',
                        backgroundColor: 'rgba(121, 238, 176, 0.14)',
                        border: '1px solid var(--t-term-success)',
                        color: 'var(--t-term-success)',
                      }
                    : { color: 'var(--t-term-text)' }
                }
              >
                {b.stdout}
              </pre>
            )}
            {b.stderr && (
              <pre
                className="whitespace-pre-wrap break-words mt-1 t-term-font leading-snug"
                style={{ color: 'var(--t-term-error)' }}
              >
                {b.stderr}
              </pre>
            )}
            {b.hexFilePath && (
              <div className="mt-2">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openApp('hex', { filePath: b.hexFilePath });
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 t-btn-accent t-font-sans t-text-xs font-bold whitespace-nowrap shrink-0"
                >
                  <Binary className="w-3.5 h-3.5" />
                  <span>Binary output detected — Open {b.hexFilePath.split('/').pop()} in HexPeek</span>
                </button>
              </div>
            )}
          </div>
        ))}

        <form onSubmit={handleSubmit} data-terminal-prompt="true" className="mt-1">
          <ShellPromptHeader cwd={cwd} />
          <div className="flex items-center gap-1.5 leading-tight mt-0.5">
            <span className="shrink-0" style={{ color: 'var(--t-term-prompt)' }}>
              └─$
            </span>
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              autoFocus
              spellCheck={false}
              autoComplete="off"
              aria-label="Terminal command input"
              className="flex-1 min-w-0 bg-transparent outline-none border-none t-term-font"
              style={{
                color: 'var(--t-term-path)',
                caretColor: 'var(--t-term-prompt)',
              }}
            />
          </div>
        </form>
      </div>

      {/* Tab-Completion Suggestion Bar */}
      {completionPreview && (
        <div
          className="shrink-0 h-8 px-3 border-t flex items-center gap-2 overflow-x-auto"
          style={{
            backgroundColor: 'var(--t-term-surface)',
            borderColor: 'var(--t-term-border)',
          }}
        >
          <span
            className="t-font-sans t-text-xs font-semibold uppercase tracking-wider shrink-0"
            style={{ color: 'var(--t-term-muted)' }}
          >
            Tab ({completionPreview.mode})
          </span>
          <div className="flex items-center gap-1.5 min-w-0">
            {completionPreview.candidates.slice(0, 7).map((c) => (
              <button
                key={`${c.kind}-${c.label}`}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  applyCandidateClick(c.insertValue, c.kind, completionPreview.prefixStart);
                }}
                className="px-2 py-0.5 t-text-mono border whitespace-nowrap shrink-0"
                style={{
                  backgroundColor: 'var(--t-term-surface-2)',
                  borderColor: 'var(--t-term-border)',
                  color:
                    c.kind === 'dir'
                      ? 'var(--t-term-user)'
                      : c.kind === 'command' || c.kind === 'subcommand'
                      ? 'var(--t-term-success)'
                      : 'var(--t-term-text)',
                }}
              >
                {c.label}
              </button>
            ))}
            {completionPreview.candidates.length > 7 && (
              <span className="t-text-xs shrink-0" style={{ color: 'var(--t-term-muted)' }}>
                +{completionPreview.candidates.length - 7} more
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
