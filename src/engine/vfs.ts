import type { CampaignSeedFile } from '../types/campaign';
import type { VfsDirNode, VfsFileNode, VfsMap, VfsNode } from '../types/vfs';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: false });

export function utf8ToBytes(str: string): Uint8Array {
  return textEncoder.encode(str);
}

export function bytesToUtf8(bytes: Uint8Array): string {
  return textDecoder.decode(bytes);
}

export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '');
  const binary = atob(clean);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0').toUpperCase();
  }
  return hex;
}

export function hydrateVfs(seed: Record<string, CampaignSeedFile>): VfsMap {
  const vfs: VfsMap = {};
  for (const [path, entry] of Object.entries(seed)) {
    if (entry.type === 'dir') {
      const dirNode: VfsDirNode = {
        type: 'dir',
        perms: entry.perms || '0755',
        owner: entry.owner || 'root',
      };
      vfs[path] = dirNode;
    } else {
      const data =
        entry.encoding === 'base64'
          ? base64ToBytes(entry.content || '')
          : utf8ToBytes(entry.content || '');
      const fileNode: VfsFileNode = {
        type: 'file',
        perms: entry.perms || '0644',
        owner: entry.owner || 'maren',
        immutable: Boolean(entry.immutable),
        allowChmod: entry.allowChmod,
        data,
        modifiedAt: entry.modifiedAt || '2026-11-15T03:00:00Z',
      };
      vfs[path] = fileNode;
    }
  }
  return vfs;
}

export function normalizePath(cwd: string, target: string): string {
  if (!target || target === '.') return cwd || '/';
  let expanded = target;
  if (expanded === '~' || expanded.startsWith('~/')) {
    expanded = '/home/maren' + expanded.slice(1);
  }
  const combined = expanded.startsWith('/')
    ? expanded
    : (cwd === '/' ? '' : cwd) + '/' + expanded;

  const parts = combined.split('/');
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      stack.pop();
    } else {
      stack.push(part);
    }
  }
  return '/' + stack.join('/');
}

export function parentDir(path: string): string {
  if (path === '/') return '/';
  const idx = path.lastIndexOf('/');
  return idx <= 0 ? '/' : path.slice(0, idx);
}

export function baseName(path: string): string {
  if (path === '/') return '/';
  const idx = path.lastIndexOf('/');
  return path.slice(idx + 1);
}

export function isReadable(node: VfsNode): boolean {
  const octal = parseInt(node.perms, 8);
  if (Number.isNaN(octal)) return true;
  // Owner read (0400), group read (0040), other read (0004)
  return (octal & 0o444) !== 0;
}

export function formatPerms(node: VfsNode): string {
  const prefix = node.type === 'dir' ? 'd' : '-';
  const octal = parseInt(node.perms, 8) || 0;
  const triad = (shift: number) => {
    const bits = (octal >> shift) & 7;
    return (
      (bits & 4 ? 'r' : '-') +
      (bits & 2 ? 'w' : '-') +
      (bits & 1 ? 'x' : '-')
    );
  };
  return prefix + triad(6) + triad(3) + triad(0);
}

export function listDirEntries(
  vfs: VfsMap,
  dirPath: string
): Array<{ name: string; path: string; node: VfsNode }> {
  const normalized = dirPath === '/' ? '/' : dirPath.replace(/\/+$/, '');
  const prefix = normalized === '/' ? '/' : normalized + '/';
  const results: Array<{ name: string; path: string; node: VfsNode }> = [];

  for (const [p, node] of Object.entries(vfs)) {
    if (p === normalized) continue;
    if (!p.startsWith(prefix)) continue;
    const rest = p.slice(prefix.length);
    if (!rest.includes('/')) {
      results.push({ name: rest, path: p, node });
    }
  }
  return results.sort((a, b) => a.name.localeCompare(b.name));
}

export function applyChmod(
  vfs: VfsMap,
  path: string,
  modeSpec: string
): { ok: boolean; vfs?: VfsMap; error?: string } {
  const node = vfs[path];
  if (!node) {
    return { ok: false, error: `chmod: cannot access '${path}': No such file or directory` };
  }
  if (node.type === 'file' && node.immutable && !node.allowChmod) {
    return { ok: false, error: `chmod: changing permissions of '${path}': Operation not permitted (evidence locked)` };
  }

  let current = parseInt(node.perms, 8) || 0;
  if (/^[0-7]{3,4}$/.test(modeSpec)) {
    current = parseInt(modeSpec, 8);
  } else {
    const match = modeSpec.match(/^([ugoa]*)([+-=])([rwx]+)$/);
    if (!match) {
      return { ok: false, error: `chmod: invalid mode: '${modeSpec}'` };
    }
    const who = match[1] || 'a';
    const op = match[2];
    const permsStr = match[3];
    let mask = 0;
    if (permsStr.includes('r')) mask |= 4;
    if (permsStr.includes('w')) mask |= 2;
    if (permsStr.includes('x')) mask |= 1;

    let fullMask = 0;
    if (who.includes('u') || who.includes('a')) fullMask |= mask << 6;
    if (who.includes('g') || who.includes('a')) fullMask |= mask << 3;
    if (who.includes('o') || who.includes('a')) fullMask |= mask;

    if (op === '+') current |= fullMask;
    else if (op === '-') current &= ~fullMask;
    else current = fullMask;
  }

  const nextPerms = current.toString(8).padStart(4, '0');
  return {
    ok: true,
    vfs: {
      ...vfs,
      [path]: { ...node, perms: nextPerms },
    },
  };
}

export function writeFileBytes(
  vfs: VfsMap,
  path: string,
  data: Uint8Array,
  options?: { append?: boolean; allowPatchImmutable?: boolean }
): { ok: boolean; vfs?: VfsMap; error?: string } {
  const dir = parentDir(path);
  const dirNode = vfs[dir];
  if (!dirNode || dirNode.type !== 'dir') {
    return { ok: false, error: `Cannot write '${path}': No such directory '${dir}'` };
  }
  const existing = vfs[path];
  if (existing) {
    if (existing.type === 'dir') {
      return { ok: false, error: `Cannot write '${path}': Is a directory` };
    }
    if (existing.immutable && !options?.allowPatchImmutable) {
      return { ok: false, error: `Permission denied: '${path}' is protected evidence` };
    }
  }

  let finalData = data;
  if (options?.append && existing && existing.type === 'file') {
    const merged = new Uint8Array(existing.data.length + data.length);
    merged.set(existing.data, 0);
    merged.set(data, existing.data.length);
    finalData = merged;
  }

  const nextNode: VfsFileNode = {
    type: 'file',
    perms: existing && existing.type === 'file' ? existing.perms : '0644',
    owner: existing && existing.type === 'file' ? existing.owner : 'maren',
    immutable: existing && existing.type === 'file' ? existing.immutable : false,
    allowChmod: existing && existing.type === 'file' ? existing.allowChmod : undefined,
    data: finalData,
    modifiedAt: new Date().toISOString(),
  };

  return {
    ok: true,
    vfs: {
      ...vfs,
      [path]: nextNode,
    },
  };
}

// Synchronous pure-TS SHA-256 for sha256sum in TermSH
export function sha256Hex(data: Uint8Array): string {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const l = data.length;
  const bitLen = l * 8;
  const paddedLen = Math.ceil((l + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[l] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return Array.from(H).map((x) => x.toString(16).padStart(8, '0')).join('');
}
