import type { VfsMap } from '../../types/vfs';
import { listDirEntries, normalizePath } from '../vfs';

export const COMMON_LINUX_COMMANDS: readonly string[] = [
  'ls',
  'll',
  'cd',
  'pwd',
  'cat',
  'head',
  'tail',
  'grep',
  'find',
  'chmod',
  'echo',
  'base64',
  'sha256sum',
  'sort',
  'uniq',
  'wc',
  'jq',
  'git',
  'ss',
  'ip',
  'ping',
  'dig',
  'traceroute',
  'probe',
  'curl',
  'whoami',
  'hostname',
  'ps',
  'who',
  'w',
  'last',
  'kill',
  'hexpeek',
  'man',
  'clear',
  'help',
];

const GIT_SUBCOMMANDS = ['status', 'log', 'log -p', 'show'];
const MAN_TOPICS = ['cli', 'grep', 'jq', 'git', 'hex', 'sql', 'net', 'curl', 'jwt'];

export interface CompletionCandidate {
  label: string;
  insertValue: string;
  kind: 'command' | 'subcommand' | 'dir' | 'file';
}

export interface CompletionResult {
  mode: 'command' | 'subcommand' | 'path';
  fragment: string;
  prefixStart: number;
  completedInput: string;
  applied: boolean;
  exactMatch: boolean;
  commonPrefix: string;
  candidates: CompletionCandidate[];
}

interface ActiveSegmentInfo {
  segmentText: string;
  segmentStart: number;
}

function getActiveSegment(input: string): ActiveSegmentInfo {
  let inSingle = false;
  let inDouble = false;
  let lastBreak = 0;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
    } else if (!inSingle && !inDouble) {
      if (ch === '|' || ch === ';') {
        lastBreak = i + 1;
      } else if (ch === '&' && input[i + 1] === '&') {
        lastBreak = i + 2;
        i++;
      }
    }
  }

  return {
    segmentText: input.slice(lastBreak),
    segmentStart: lastBreak,
  };
}

interface ParsedSegmentTokens {
  tokens: Array<{ value: string; start: number; end: number }>;
  trailingSpace: boolean;
  redirectFollows: boolean;
}

function tokenizeSegment(segment: string, offset: number): ParsedSegmentTokens {
  const tokens: Array<{ value: string; start: number; end: number }> = [];
  let inSingle = false;
  let inDouble = false;
  let cur = '';
  let curStart = -1;

  const flush = (endIdx: number) => {
    if (curStart !== -1) {
      tokens.push({ value: cur, start: offset + curStart, end: offset + endIdx });
      cur = '';
      curStart = -1;
    }
  };

  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i];
    if (ch === "'" && !inDouble) {
      if (curStart === -1) curStart = i;
      inSingle = !inSingle;
      continue;
    }
    if (ch === '"' && !inSingle) {
      if (curStart === -1) curStart = i;
      inDouble = !inDouble;
      continue;
    }
    if (!inSingle && !inDouble) {
      if (/\s/.test(ch)) {
        flush(i);
        continue;
      }
      if (ch === '>') {
        flush(i);
        if (segment[i + 1] === '>') {
          tokens.push({ value: '>>', start: offset + i, end: offset + i + 2 });
          i++;
        } else {
          tokens.push({ value: '>', start: offset + i, end: offset + i + 1 });
        }
        continue;
      }
    }
    if (curStart === -1) curStart = i;
    cur += ch;
  }

  flush(segment.length);

  const trailingSpace = segment.length === 0 ? false : /\s$/.test(segment) && !inSingle && !inDouble;
  const lastTok = tokens[tokens.length - 1]?.value;
  const prevTok = tokens[tokens.length - 2]?.value;
  const redirectFollows =
    (trailingSpace && (lastTok === '>' || lastTok === '>>')) ||
    (!trailingSpace && (prevTok === '>' || prevTok === '>>'));

  return { tokens, trailingSpace, redirectFollows };
}

export function longestCommonPrefix(strings: string[]): string {
  if (strings.length === 0) return '';
  let prefix = strings[0];
  for (let i = 1; i < strings.length; i++) {
    const s = strings[i];
    let j = 0;
    while (j < prefix.length && j < s.length && prefix[j] === s[j]) {
      j++;
    }
    prefix = prefix.slice(0, j);
    if (!prefix) break;
  }
  return prefix;
}

export function completeShellInput(
  input: string,
  cwd: string,
  vfs: VfsMap,
  commands: readonly string[] = COMMON_LINUX_COMMANDS
): CompletionResult {
  const { segmentText, segmentStart } = getActiveSegment(input);
  const { tokens, trailingSpace, redirectFollows } = tokenizeSegment(segmentText, segmentStart);

  const currentTok = trailingSpace ? null : tokens[tokens.length - 1] || null;
  const fragment = currentTok ? currentTok.value : '';
  const prefixStart = currentTok ? currentTok.start : input.length;

  const isCommandPosition =
    !redirectFollows &&
    ((tokens.length === 0 && !trailingSpace) ||
      (tokens.length === 0 && trailingSpace) ||
      (tokens.length === 1 && !trailingSpace));

  // 1. Command-name completion
  if (isCommandPosition) {
    const candidates: CompletionCandidate[] = commands
      .filter((cmd) => cmd.startsWith(fragment))
      .sort((a, b) => a.localeCompare(b))
      .map((cmd) => ({
        label: cmd,
        insertValue: cmd,
        kind: 'command',
      }));

    return finalizeCompletion(input, 'command', fragment, prefixStart, candidates, true);
  }

  const cmdName = tokens[0]?.value || '';

  // 2. Context-aware subcommand completion for `git` / `man`
  const isSecondArg =
    !redirectFollows &&
    ((tokens.length === 1 && trailingSpace) || (tokens.length === 2 && !trailingSpace));

  if (isSecondArg && cmdName === 'git' && !fragment.includes('/')) {
    const candidates: CompletionCandidate[] = GIT_SUBCOMMANDS.filter((sub) =>
      sub.startsWith(fragment)
    ).map((sub) => ({
      label: sub,
      insertValue: sub,
      kind: 'subcommand',
    }));
    if (candidates.length > 0) {
      return finalizeCompletion(input, 'subcommand', fragment, prefixStart, candidates, true);
    }
  }

  if (isSecondArg && cmdName === 'man' && !fragment.includes('/')) {
    const candidates: CompletionCandidate[] = MAN_TOPICS.filter((topic) =>
      topic.startsWith(fragment)
    ).map((topic) => ({
      label: topic,
      insertValue: topic,
      kind: 'subcommand',
    }));
    if (candidates.length > 0) {
      return finalizeCompletion(input, 'subcommand', fragment, prefixStart, candidates, true);
    }
  }

  // 3. Virtual Filesystem path completion
  const lastSlash = fragment.lastIndexOf('/');
  const typedDirPrefix = lastSlash >= 0 ? fragment.slice(0, lastSlash + 1) : '';
  const rawDirArg = lastSlash >= 0 ? fragment.slice(0, lastSlash) || '/' : '.';
  const namePrefix = lastSlash >= 0 ? fragment.slice(lastSlash + 1) : fragment;

  const dirLookupArg =
    lastSlash >= 0 && fragment.startsWith('~/') && lastSlash === 1 ? '~' : rawDirArg;
  const resolvedDir = normalizePath(cwd, dirLookupArg);

  const showHidden = namePrefix.startsWith('.');
  const entries = listDirEntries(vfs, resolvedDir).filter((entry) => {
    if (!showHidden && entry.name.startsWith('.')) return false;
    if (!entry.name.startsWith(namePrefix)) return false;
    if (cmdName === 'cd' && !redirectFollows) {
      return entry.node.type === 'dir';
    }
    return true;
  });

  // Sort directories before files cleanly, then lexicographically
  entries.sort((a, b) => {
    if (a.node.type !== b.node.type) {
      return a.node.type === 'dir' ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });

  const candidates: CompletionCandidate[] = entries.map((entry) => {
    const isDir = entry.node.type === 'dir';
    return {
      label: isDir ? `${entry.name}/` : entry.name,
      insertValue: `${typedDirPrefix}${entry.name}${isDir ? '/' : ''}`,
      kind: isDir ? 'dir' : 'file',
    };
  });

  return finalizeCompletion(input, 'path', fragment, prefixStart, candidates, false);
}

function finalizeCompletion(
  input: string,
  mode: CompletionResult['mode'],
  fragment: string,
  prefixStart: number,
  candidates: CompletionCandidate[],
  appendSpaceOnSingle: boolean
): CompletionResult {
  if (candidates.length === 0) {
    return {
      mode,
      fragment,
      prefixStart,
      completedInput: input,
      applied: false,
      exactMatch: false,
      commonPrefix: fragment,
      candidates: [],
    };
  }

  const head = input.slice(0, prefixStart);

  if (candidates.length === 1) {
    const only = candidates[0];
    const suffix = only.kind === 'dir' ? '' : appendSpaceOnSingle || only.kind === 'file' ? ' ' : '';
    const completedInput = head + only.insertValue + suffix;
    return {
      mode,
      fragment,
      prefixStart,
      completedInput,
      applied: completedInput !== input,
      exactMatch: true,
      commonPrefix: only.insertValue,
      candidates,
    };
  }

  const lcp = longestCommonPrefix(candidates.map((c) => c.insertValue));
  if (lcp.length > fragment.length) {
    const completedInput = head + lcp;
    return {
      mode,
      fragment,
      prefixStart,
      completedInput,
      applied: true,
      exactMatch: false,
      commonPrefix: lcp,
      candidates,
    };
  }

  return {
    mode,
    fragment,
    prefixStart,
    completedInput: input,
    applied: false,
    exactMatch: false,
    commonPrefix: lcp,
    candidates,
  };
}
