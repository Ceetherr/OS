export interface ParsedCommand {
  argv: string[];
}

export interface ParsedPipeline {
  stages: ParsedCommand[];
  redirect?: {
    mode: 'overwrite' | 'append';
    path: string;
  };
}

export interface ParsedLine {
  chains: Array<{
    operator: 'init' | 'and' | 'seq';
    pipeline: ParsedPipeline;
  }>;
  error?: string;
}

type Token =
  | { type: 'word'; value: string }
  | { type: 'pipe' }
  | { type: 'redir_out' }
  | { type: 'redir_append' }
  | { type: 'and' }
  | { type: 'semi' };

function tokenize(input: string): { tokens: Token[]; error?: string } {
  const tokens: Token[] = [];
  let i = 0;
  const len = input.length;

  while (i < len) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '|') {
      tokens.push({ type: 'pipe' });
      i++;
      continue;
    }
    if (ch === ';') {
      tokens.push({ type: 'semi' });
      i++;
      continue;
    }
    if (ch === '&' && input[i + 1] === '&') {
      tokens.push({ type: 'and' });
      i += 2;
      continue;
    }
    if (ch === '>') {
      if (input[i + 1] === '>') {
        tokens.push({ type: 'redir_append' });
        i += 2;
      } else {
        tokens.push({ type: 'redir_out' });
        i++;
      }
      continue;
    }

    // Parse word (supports single quotes, double quotes, and backslash escapes)
    let buf = '';
    while (i < len) {
      const c = input[i];
      if (/\s/.test(c) || c === '|' || c === '>' || c === ';' || (c === '&' && input[i + 1] === '&')) {
        break;
      }
      if (c === "'") {
        i++;
        let closed = false;
        while (i < len) {
          if (input[i] === "'") {
            closed = true;
            i++;
            break;
          }
          buf += input[i++];
        }
        if (!closed) {
          return { tokens: [], error: 'Syntax error: unterminated single quote' };
        }
      } else if (c === '"') {
        i++;
        let closed = false;
        while (i < len) {
          if (input[i] === '\\' && i + 1 < len) {
            const next = input[i + 1];
            if (next === '"' || next === '\\' || next === '$') {
              buf += next;
              i += 2;
              continue;
            }
          }
          if (input[i] === '"') {
            closed = true;
            i++;
            break;
          }
          buf += input[i++];
        }
        if (!closed) {
          return { tokens: [], error: 'Syntax error: unterminated double quote' };
        }
      } else if (c === '\\' && i + 1 < len) {
        buf += input[i + 1];
        i += 2;
      } else {
        buf += c;
        i++;
      }
    }
    tokens.push({ type: 'word', value: buf });
  }

  return { tokens };
}

export function parseShellLine(input: string): ParsedLine {
  const trimmed = input.trim();
  if (!trimmed) {
    return { chains: [] };
  }
  const { tokens, error } = tokenize(trimmed);
  if (error) {
    return { chains: [], error };
  }

  const chains: ParsedLine['chains'] = [];
  let currentOp: 'init' | 'and' | 'seq' = 'init';
  let currentStages: ParsedCommand[] = [];
  let currentArgv: string[] = [];
  let currentRedirect: ParsedPipeline['redirect'] | undefined;

  const flushPipeline = (): string | null => {
    if (currentArgv.length === 0) {
      if (currentStages.length > 0 || currentRedirect) {
        return 'Syntax error: unexpected empty command in pipeline';
      }
      return null;
    }
    currentStages.push({ argv: currentArgv });
    chains.push({
      operator: currentOp,
      pipeline: {
        stages: currentStages,
        redirect: currentRedirect,
      },
    });
    currentStages = [];
    currentArgv = [];
    currentRedirect = undefined;
    return null;
  };

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.type === 'word') {
      currentArgv.push(tok.value);
    } else if (tok.type === 'pipe') {
      if (currentArgv.length === 0) {
        return { chains: [], error: "Syntax error near unexpected token '|'" };
      }
      currentStages.push({ argv: currentArgv });
      currentArgv = [];
    } else if (tok.type === 'redir_out' || tok.type === 'redir_append') {
      const next = tokens[i + 1];
      if (!next || next.type !== 'word') {
        return { chains: [], error: 'Syntax error: expected target file after redirection' };
      }
      currentRedirect = {
        mode: tok.type === 'redir_append' ? 'append' : 'overwrite',
        path: next.value,
      };
      i++;
    } else if (tok.type === 'and' || tok.type === 'semi') {
      const err = flushPipeline();
      if (err) return { chains: [], error: err };
      currentOp = tok.type === 'and' ? 'and' : 'seq';
    }
  }

  const endErr = flushPipeline();
  if (endErr) return { chains: [], error: endErr };

  return { chains };
}
