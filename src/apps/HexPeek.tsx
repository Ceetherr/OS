import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  Eye,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  UserCheck,
  Wand2,
} from 'lucide-react';
import { playAlertThud, playUiBlip } from '../engine/audio';
import { useTraceOS } from '../engine/store';
import { base64ToBytes, bytesToBase64, bytesToHex, bytesToUtf8, writeFileBytes } from '../engine/vfs';

const FEATURED_FILES = [
  '/home/maren/evidence/memory_chunk.bin',
  '/home/maren/notes/budget_2026.txt',
  '/home/maren/badge_photo.png',
  '/home/maren/evidence/event.hdr',
  '/home/maren/evidence/logo.png',
  '/home/maren/captures/beacon_stub.bin',
];

const BADGE_PORTRAIT_URL = '/src/assets/images/marcus_badge_portrait_1796308633343.jpg';
const PNG_MAGIC = '89504E470D0A1A0A';
const IEND_SEQ = [0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];

function findSequence(bytes: Uint8Array, seq: number[]): number {
  for (let i = 0; i <= bytes.length - seq.length; i++) {
    let ok = true;
    for (let j = 0; j < seq.length; j++) {
      if (bytes[i + j] !== seq[j]) {
        ok = false;
        break;
      }
    }
    if (ok) return i;
  }
  return -1;
}

export function HexPeek({ initialFile }: { initialFile?: string }) {
  const { vfs, updateVfs, pushToast, openApp } = useTraceOS();

  const fileList = useMemo(() => {
    const allFiles = Object.keys(vfs)
      .filter((p) => vfs[p].type === 'file')
      .sort();
    const rest = allFiles.filter((f) => !FEATURED_FILES.includes(f));
    return [...FEATURED_FILES.filter((f) => vfs[f]?.type === 'file'), ...rest];
  }, [vfs]);

  const [selectedPath, setSelectedPath] = useState<string>(
    initialFile && vfs[initialFile] ? initialFile : fileList[0] || FEATURED_FILES[0]
  );
  const [workingBytes, setWorkingBytes] = useState<Uint8Array>(new Uint8Array(0));
  const [dirty, setDirty] = useState(false);
  const [selStart, setSelStart] = useState<number>(0);
  const [selEnd, setSelEnd] = useState<number>(3);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchMode, setSearchMode] = useState<'ascii' | 'hex'>('ascii');
  const [byteEditHex, setByteEditHex] = useState('00');
  const [xorKeyHex, setXorKeyHex] = useState('2A');
  const [scratchTab, setScratchTab] = useState<'xor' | 'base64' | 'custom'>('xor');
  const [customInput, setCustomInput] = useState('');
  const [viewMode, setViewMode] = useState<'hex' | 'preview'>('hex');
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    if (!vfs[selectedPath] && fileList.length > 0) {
      setSelectedPath(fileList[0]);
    }
  }, [vfs, selectedPath, fileList]);

  useEffect(() => {
    const node = vfs[selectedPath];
    if (node && node.type === 'file') {
      setWorkingBytes(new Uint8Array(node.data));
      setDirty(false);
      setSelStart(0);
      setSelEnd(Math.min(3, Math.max(0, node.data.length - 1)));
      setViewMode('hex');
      setImgFailed(false);
    }
  }, [selectedPath, vfs]);

  useEffect(() => {
    if (initialFile && vfs[initialFile]) {
      setSelectedPath(initialFile);
    }
  }, [initialFile, vfs]);

  const minSel = Math.min(selStart, selEnd);
  const maxSel = Math.max(selStart, selEnd);

  useEffect(() => {
    if (workingBytes.length > 0 && minSel < workingBytes.length) {
      setByteEditHex(workingBytes[minSel].toString(16).padStart(2, '0').toUpperCase());
    }
  }, [minSel, workingBytes]);

  const pngAnalysis = useMemo(() => {
    if (!selectedPath.endsWith('.png') || workingBytes.length < 8) return null;
    const headerHex = bytesToHex(workingBytes.slice(0, 8));
    const validMagic = headerHex === PNG_MAGIC;
    const iendOffset = findSequence(workingBytes, IEND_SEQ);
    const trailingStart = iendOffset >= 0 ? iendOffset + IEND_SEQ.length : -1;
    const trailingBytes = trailingStart >= 0 ? workingBytes.length - trailingStart : 0;
    return { headerHex, validMagic, iendOffset, trailingStart, trailingBytes };
  }, [selectedPath, workingBytes]);

  const rows = useMemo(() => {
    const out: Array<{ offset: number; bytes: number[] }> = [];
    for (let i = 0; i < workingBytes.length; i += 16) {
      out.push({
        offset: i,
        bytes: Array.from(workingBytes.slice(i, i + 16)),
      });
    }
    return out;
  }, [workingBytes]);

  const inspectorValues = useMemo(() => {
    if (workingBytes.length === 0 || minSel >= workingBytes.length) return null;
    const rem = workingBytes.length - minSel;
    const u8 = workingBytes[minSel];
    const view = new DataView(workingBytes.buffer, workingBytes.byteOffset + minSel, rem);
    const u16LE = rem >= 2 ? view.getUint16(0, true) : null;
    const u16BE = rem >= 2 ? view.getUint16(0, false) : null;
    const u32LE = rem >= 4 ? view.getUint32(0, true) : null;
    const u32BE = rem >= 4 ? view.getUint32(0, false) : null;
    return { u8, u16LE, u16BE, u32LE, u32BE };
  }, [workingBytes, minSel]);

  const selectedSlice = useMemo(() => {
    if (workingBytes.length === 0) return new Uint8Array(0);
    return workingBytes.slice(minSel, maxSel + 1);
  }, [workingBytes, minSel, maxSel]);

  const xorDecodedText = useMemo(() => {
    const key = parseInt(xorKeyHex.replace(/^0x/i, ''), 16);
    if (Number.isNaN(key) || selectedSlice.length === 0) return '';
    const out = new Uint8Array(selectedSlice.length);
    for (let i = 0; i < selectedSlice.length; i++) {
      out[i] = selectedSlice[i] ^ (key & 0xff);
    }
    return bytesToUtf8(out);
  }, [selectedSlice, xorKeyHex]);

  const b64Preview = useMemo(() => {
    if (selectedSlice.length === 0) return '';
    return bytesToBase64(selectedSlice);
  }, [selectedSlice]);

  const b64DecodedPreview = useMemo(() => {
    if (selectedSlice.length === 0) return '';
    try {
      const ascii = bytesToUtf8(selectedSlice).trim().replace(/-/g, '+').replace(/_/g, '/');
      if (!ascii || !/^[A-Za-z0-9+/=]+$/.test(ascii)) return '(selection is not Base64 ASCII)';
      const pad = ascii.length % 4 === 0 ? '' : '='.repeat(4 - (ascii.length % 4));
      return bytesToUtf8(base64ToBytes(ascii + pad));
    } catch {
      return '(unable to Base64-decode selection)';
    }
  }, [selectedSlice]);

  const customDecodedOutput = useMemo(() => {
    const raw = customInput.trim();
    if (!raw) return '';
    const hexClean = raw.replace(/\s+/g, '');
    if (/^[0-9a-fA-F]{4,}$/.test(hexClean) && hexClean.length % 2 === 0) {
      const arr = new Uint8Array(hexClean.length / 2);
      for (let i = 0; i < hexClean.length; i += 2) {
        arr[i / 2] = parseInt(hexClean.slice(i, i + 2), 16);
      }
      return `Hex -> UTF-8:\n${bytesToUtf8(arr)}`;
    }
    try {
      const b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
      const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
      return `Base64 -> UTF-8:\n${bytesToUtf8(base64ToBytes(b64 + pad))}`;
    } catch {
      return 'Enter valid Base64 / Base64URL or even-length Hex bytes.';
    }
  }, [customInput]);

  const handleAutoDetectXor = () => {
    if (selectedSlice.length === 0) return;
    let bestKey = 0;
    let bestScore = -1;
    for (let k = 1; k <= 0xff; k++) {
      let score = 0;
      for (let i = 0; i < selectedSlice.length; i++) {
        const ch = selectedSlice[i] ^ k;
        if ((ch >= 0x41 && ch <= 0x5a) || (ch >= 0x61 && ch <= 0x7a) || (ch >= 0x30 && ch <= 0x39)) {
          score += 3;
        } else if (ch === 0x5f || ch === 0x3d || ch === 0x20 || ch === 0x2e || ch === 0x2d) {
          score += 2;
        } else if (ch >= 0x20 && ch <= 0x7e) {
          score += 1;
        } else if (ch === 0x0a || ch === 0x0d) {
          score += 1;
        } else {
          score -= 4;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestKey = k;
      }
    }
    const hex = bestKey.toString(16).padStart(2, '0').toUpperCase();
    setXorKeyHex(hex);
    playUiBlip();
    pushToast({
      title: `XOR Key Detected: 0x${hex}`,
      detail: `Highest printable-ASCII match across ${selectedSlice.length} selected bytes.`,
      tone: 'info',
    });
  };

  const handleCellClick = (idx: number, e: React.MouseEvent) => {
    if (e.shiftKey) {
      setSelEnd(idx);
    } else {
      setSelStart(idx);
      setSelEnd(idx);
    }
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchTerm.trim();
    if (!q || workingBytes.length === 0) return;

    let needle: number[] = [];
    if (searchMode === 'ascii') {
      needle = Array.from(new TextEncoder().encode(q));
    } else {
      const hexClean = q.replace(/[^0-9a-fA-F]/g, '');
      if (hexClean.length < 2 || hexClean.length % 2 !== 0) {
        playAlertThud();
        pushToast({
          title: 'Invalid Hex Pattern',
          detail: 'Enter pairs of hex digits (e.g. 49 45 4E 44).',
          tone: 'error',
        });
        return;
      }
      for (let i = 0; i < hexClean.length; i += 2) {
        needle.push(parseInt(hexClean.slice(i, i + 2), 16));
      }
    }

    const startFrom = minSel + 1 < workingBytes.length ? minSel + 1 : 0;
    const findFrom = (offset: number) => {
      for (let i = offset; i <= workingBytes.length - needle.length; i++) {
        let match = true;
        for (let j = 0; j < needle.length; j++) {
          if (workingBytes[i + j] !== needle[j]) {
            match = false;
            break;
          }
        }
        if (match) return i;
      }
      return -1;
    };

    let hit = findFrom(startFrom);
    if (hit === -1 && startFrom > 0) hit = findFrom(0);

    if (hit >= 0) {
      playUiBlip();
      setViewMode('hex');
      setSelStart(hit);
      setSelEnd(hit + needle.length - 1);
      setTimeout(() => {
        const rowEl = document.getElementById(`hex-row-${Math.floor(hit / 16) * 16}`);
        rowEl?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }, 30);
    } else {
      playAlertThud();
      pushToast({ title: 'Not Found', detail: `Pattern "${q}" not present in ${selectedPath}`, tone: 'info' });
    }
  };

  const handlePatchByte = (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseInt(byteEditHex.trim(), 16);
    if (Number.isNaN(val) || val < 0 || val > 255) {
      playAlertThud();
      pushToast({ title: 'Invalid Byte', detail: 'Enter a hex byte from 00 to FF.', tone: 'error' });
      return;
    }
    const next = new Uint8Array(workingBytes);
    next[minSel] = val;
    setWorkingBytes(next);
    setDirty(true);
    if (minSel + 1 < next.length) {
      setSelStart(minSel + 1);
      setSelEnd(minSel + 1);
    }
  };

  const handleSaveFile = () => {
    const res = writeFileBytes(vfs, selectedPath, workingBytes);
    if (!res.ok || !res.vfs) {
      playAlertThud();
      pushToast({ title: 'Save Blocked', detail: res.error || 'File is protected evidence.', tone: 'error' });
      return;
    }
    updateVfs(res.vfs);
    setDirty(false);
    pushToast({ title: 'Saved File', detail: `Wrote ${workingBytes.length} bytes to ${selectedPath}`, tone: 'success' });
  };

  const handleRevert = () => {
    const node = vfs[selectedPath];
    if (node && node.type === 'file') {
      setWorkingBytes(new Uint8Array(node.data));
      setDirty(false);
    }
  };

  const handleSelectTrailer = () => {
    if (!pngAnalysis || pngAnalysis.trailingStart < 0 || pngAnalysis.trailingBytes <= 0) return;
    setViewMode('hex');
    setSelStart(pngAnalysis.trailingStart);
    setSelEnd(workingBytes.length - 1);
    setTimeout(() => {
      const rowEl = document.getElementById(
        `hex-row-${Math.floor(pngAnalysis.trailingStart / 16) * 16}`
      );
      rowEl?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 30);
  };

  const selectedNode = vfs[selectedPath];
  const isImmutable = selectedNode?.type === 'file' && selectedNode.immutable;

  return (
    <div
      className="flex flex-col h-full"
      style={{ backgroundColor: 'var(--t-surface)', color: 'var(--t-text)' }}
    >
      {/* Top Control Bar */}
      <div
        className="shrink-0 p-2 border-b-2 flex flex-wrap items-center justify-between gap-2"
        style={{
          backgroundColor: 'var(--t-surface-2)',
          borderColor: 'var(--t-border)',
        }}
      >
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <select
            value={selectedPath}
            onChange={(e) => setSelectedPath(e.target.value)}
            aria-label="Select file to inspect"
            className="t-input px-2.5 py-1 t-text-mono max-w-[280px] truncate"
          >
            {fileList.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>

          <span
            className="t-text-mono font-semibold whitespace-nowrap shrink-0"
            style={{ color: 'var(--t-text-muted)' }}
          >
            {workingBytes.length} bytes
          </span>

          {pngAnalysis && (
            <button
              type="button"
              onClick={() => setViewMode(viewMode === 'hex' ? 'preview' : 'hex')}
              className={`px-2.5 py-1 t-text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                viewMode === 'preview'
                  ? 't-btn-primary'
                  : pngAnalysis.validMagic
                  ? 't-btn-accent'
                  : 't-btn-alert'
              }`}
            >
              <Eye className="w-3.5 h-3.5 shrink-0" />
              <span>
                {viewMode === 'preview'
                  ? 'Hex Grid'
                  : pngAnalysis.validMagic
                  ? 'Render PNG'
                  : 'Inspect PNG Error'}
              </span>
            </button>
          )}
        </div>

        <form onSubmit={handleSearch} className="flex items-center gap-1.5 flex-wrap">
          <select
            value={searchMode}
            onChange={(e) => setSearchMode(e.target.value as 'ascii' | 'hex')}
            aria-label="Search mode"
            className="t-input px-2 py-1 t-text-xs font-semibold"
          >
            <option value="ascii">ASCII</option>
            <option value="hex">Hex</option>
          </select>
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={searchMode === 'ascii' ? 'Search ASCII...' : '49 45 4E 44'}
            className="w-36 t-input px-2.5 py-1 t-text-mono"
          />
          <button
            type="submit"
            className="px-2.5 py-1 t-btn t-text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Search className="w-3.5 h-3.5 shrink-0" />
            <span>Find</span>
          </button>
        </form>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => openApp('manual', { manualPageId: 'hex-magic' })}
            className="px-2.5 py-1 t-btn t-text-xs font-bold whitespace-nowrap shrink-0"
          >
            Magic Bytes
          </button>
          {dirty && (
            <button
              type="button"
              onClick={handleRevert}
              className="px-2.5 py-1 t-btn t-text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>Revert</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleSaveFile}
            disabled={!dirty || isImmutable}
            className={`px-3 py-1 t-text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              dirty && !isImmutable ? 't-btn-primary' : 't-btn opacity-50 cursor-not-allowed'
            }`}
          >
            <Save className="w-3.5 h-3.5 shrink-0" />
            <span>Save</span>
          </button>
        </div>
      </div>

      {/* Main Split: Hex/Preview Pane | Byte Inspector & Transform */}
      <div className="flex-1 min-h-0 flex">
        {viewMode === 'preview' && pngAnalysis ? (
          <div
            className="flex-1 min-w-0 overflow-auto p-5"
            style={{ backgroundColor: 'var(--t-code-bg)', color: 'var(--t-code-body)' }}
          >
            {!pngAnalysis.validMagic ? (
              <div
                className="max-w-lg mx-auto border-2 p-5 space-y-3"
                style={{
                  backgroundColor: 'var(--t-code-surface)',
                  borderColor: 'var(--t-code-error)',
                }}
              >
                <div className="flex items-center gap-2" style={{ color: 'var(--t-code-error)' }}>
                  <ShieldAlert className="w-5 h-5 shrink-0" />
                  <h3 className="t-heading-sm font-bold">
                    PNG Decoder Failed — Corrupted Header
                  </h3>
                </div>
                <p className="t-text-sm leading-relaxed" style={{ color: 'var(--t-code-body)' }}>
                  Image parser aborted at offset{' '}
                  <code className="t-text-mono px-1" style={{ color: 'var(--t-code-text)' }}>
                    0x00
                  </code>
                  . Expected standard PNG magic signature{' '}
                  <code className="t-text-mono px-1" style={{ color: 'var(--t-code-success)' }}>
                    89 50 4E 47 0D 0A 1A 0A
                  </code>
                  , but found{' '}
                  <code className="t-text-mono px-1" style={{ color: 'var(--t-code-error)' }}>
                    {pngAnalysis.headerHex.match(/.{2}/g)?.join(' ')}
                  </code>
                  .
                </p>
                <button
                  type="button"
                  onClick={() => setViewMode('hex')}
                  className="px-3 py-1.5 t-btn-primary t-text-xs font-bold"
                >
                  Return to Hex Editor
                </button>
              </div>
            ) : selectedPath === '/home/maren/badge_photo.png' ? (
              <div
                className="max-w-xl mx-auto border-2 overflow-hidden"
                style={{
                  backgroundColor: 'var(--t-code-surface)',
                  borderColor: 'var(--t-code-success)',
                }}
              >
                <div
                  className="px-4 py-2.5 border-b flex items-center justify-between gap-2"
                  style={{
                    backgroundColor: 'var(--t-term-surface-2)',
                    borderColor: 'var(--t-code-border)',
                  }}
                >
                  <div
                    className="flex items-center gap-2 t-text-xs font-bold"
                    style={{ color: 'var(--t-code-success)' }}
                  >
                    <UserCheck className="w-4 h-4 shrink-0" />
                    <span>Recovered Image Artifact — badge_photo.png</span>
                  </div>
                  <span className="t-text-mono shrink-0" style={{ color: 'var(--t-code-muted)' }}>
                    IHDR 256×256 RGBA · Valid PNG
                  </span>
                </div>

                <div className="p-4 flex flex-col sm:flex-row gap-4 items-start">
                  <div
                    className="w-44 h-44 shrink-0 border-2 overflow-hidden relative"
                    style={{
                      backgroundColor: 'var(--t-code-bg)',
                      borderColor: 'var(--t-code-border)',
                    }}
                  >
                    {!imgFailed ? (
                      <img
                        src={BADGE_PORTRAIT_URL}
                        alt="Recovered security badge headshot for Marcus Hale (Badge E-409)"
                        referrerPolicy="no-referrer"
                        onError={() => setImgFailed(true)}
                        className="w-full h-full object-cover contrast-110"
                      />
                    ) : (
                      <div
                        className="w-full h-full flex flex-col items-center justify-center t-text-mono p-2 text-center"
                        style={{ color: 'var(--t-code-muted)' }}
                      >
                        <span>BADGE ID</span>
                        <span
                          className="text-lg font-bold mt-1"
                          style={{ color: 'var(--t-code-body)' }}
                        >
                          E-409
                        </span>
                      </div>
                    )}
                    <div
                      className="absolute bottom-0 inset-x-0 px-2 py-0.5 t-text-mono border-t"
                      style={{
                        backgroundColor: 'rgba(20, 18, 28, 0.88)',
                        color: 'var(--t-code-text)',
                        borderColor: 'var(--t-code-border)',
                      }}
                    >
                      CAM-04 · 2026-11-15
                    </div>
                  </div>

                  <div className="flex-1 min-w-0 space-y-2.5 t-text-xs">
                    <div className="border-b pb-2" style={{ borderColor: 'var(--t-code-border)' }}>
                      <div className="t-text-xs font-semibold" style={{ color: 'var(--t-code-muted)' }}>
                        HELIOS SECURITY ACCESS PASS
                      </div>
                      <div
                        className="t-heading-sm font-bold mt-0.5"
                        style={{ color: 'var(--t-code-body)' }}
                      >
                        MARCUS HALE
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-y-1.5 t-text-mono">
                      <span style={{ color: 'var(--t-code-muted)' }}>Badge ID:</span>
                      <span className="font-bold" style={{ color: 'var(--t-code-text)' }}>
                        E-409
                      </span>
                      <span style={{ color: 'var(--t-code-muted)' }}>Clearance:</span>
                      <span style={{ color: 'var(--t-code-body)' }}>TEMP CONTRACTOR</span>
                      <span style={{ color: 'var(--t-code-muted)' }}>Zone Access:</span>
                      <span style={{ color: 'var(--t-code-error)' }}>SERVER_ROOM_B</span>
                      <span style={{ color: 'var(--t-code-muted)' }}>Sponsor:</span>
                      <span style={{ color: 'var(--t-code-info)' }}>V. KRELL (VP ENG)</span>
                    </div>
                    {dirty && (
                      <div
                        className="p-2 border t-text-xs font-semibold"
                        style={{
                          backgroundColor: 'var(--t-term-surface)',
                          borderColor: 'var(--t-code-text)',
                          color: 'var(--t-code-text)',
                        }}
                      >
                        Unsaved changes in memory — click <strong>Save</strong> in the toolbar to commit header repair to disk.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div
                className="max-w-xl mx-auto border-2 overflow-hidden"
                style={{
                  backgroundColor: 'var(--t-code-surface)',
                  borderColor: 'var(--t-code-border)',
                }}
              >
                <div
                  className="px-4 py-2.5 border-b flex items-center justify-between gap-2"
                  style={{
                    backgroundColor: 'var(--t-term-surface-2)',
                    borderColor: 'var(--t-code-border)',
                  }}
                >
                  <span className="t-text-xs font-bold" style={{ color: 'var(--t-code-body)' }}>
                    Decoded PNG Asset — {selectedPath}
                  </span>
                  <span className="t-text-mono shrink-0" style={{ color: 'var(--t-code-success)' }}>
                    Valid PNG Header
                  </span>
                </div>
                <div className="p-5 flex items-center gap-5">
                  <div
                    className="w-32 h-32 shrink-0 border-2 flex items-center justify-center"
                    style={{
                      backgroundColor: 'var(--t-code-bg)',
                      borderColor: 'var(--t-code-border)',
                    }}
                  >
                    <svg viewBox="0 0 80 80" className="w-20 h-20">
                      <polygon
                        points="40,6 72,24 72,56 40,74 8,56 8,24"
                        fill="none"
                        stroke="var(--t-code-info)"
                        strokeWidth="2.5"
                      />
                      <polygon
                        points="40,18 60,29 60,51 40,62 20,51 20,29"
                        fill="var(--t-term-select-bg)"
                        stroke="var(--t-code-info)"
                        strokeWidth="1.5"
                      />
                      <circle cx="40" cy="40" r="6" fill="var(--t-code-text)" />
                    </svg>
                  </div>
                  <div className="space-y-2 t-text-xs">
                    <div className="t-text-sm font-bold" style={{ color: 'var(--t-code-body)' }}>
                      Helios Cloud Logistics Emblem
                    </div>
                    <div className="t-text-mono" style={{ color: 'var(--t-code-muted)' }}>
                      IEND chunk at offset 0x{pngAnalysis.iendOffset.toString(16).toUpperCase()}
                    </div>
                    {pngAnalysis.trailingBytes > 0 && (
                      <div
                        className="p-2.5 border space-y-2"
                        style={{
                          backgroundColor: 'var(--t-term-surface)',
                          borderColor: 'var(--t-code-text)',
                          color: 'var(--t-code-text)',
                        }}
                      >
                        <div className="flex items-center gap-1.5 font-bold">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          <span>
                            Anomaly: +{pngAnalysis.trailingBytes} unparsed bytes detected past IEND!
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={handleSelectTrailer}
                          className="px-2.5 py-1 t-btn-accent t-text-xs font-bold"
                        >
                          Jump &amp; Select Trailing Bytes in Hex Grid
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          /* Hex + ASCII Grid */
          <div
            className="flex-1 min-w-0 overflow-auto p-3 t-text-mono select-none"
            style={{ backgroundColor: 'var(--t-code-bg)', color: 'var(--t-code-body)' }}
          >
            <div className="min-w-[780px]">
              <div
                className="flex items-center t-text-xs font-bold pb-1.5 mb-1.5 border-b"
                style={{ color: 'var(--t-code-muted)', borderColor: 'var(--t-code-border)' }}
              >
                <span className="w-24 shrink-0">Offset</span>
                <div className="flex-1 flex items-center">
                  {Array.from({ length: 16 }).map((_, col) => (
                    <React.Fragment key={col}>
                      {col === 8 && <span className="w-3 shrink-0" />}
                      <span className="w-[27px] text-center">
                        {col.toString(16).padStart(2, '0').toUpperCase()}
                      </span>
                    </React.Fragment>
                  ))}
                </div>
                <span className="w-56 shrink-0 pl-2 ml-1.5">ASCII</span>
              </div>

              {rows.map((row) => (
                <div
                  key={row.offset}
                  id={`hex-row-${row.offset}`}
                  className="flex items-center py-0.5 hover:bg-white/5"
                >
                  <span className="w-24 shrink-0" style={{ color: 'var(--t-code-muted)' }}>
                    {row.offset.toString(16).padStart(8, '0').toUpperCase()}
                  </span>

                  <div className="flex-1 flex items-center">
                    {Array.from({ length: 16 }).map((_, col) => {
                      const idx = row.offset + col;
                      const val = row.bytes[col];
                      const selected = val !== undefined && idx >= minSel && idx <= maxSel;
                      const isPrimary = idx === minSel;
                      const isTrailer =
                        pngAnalysis &&
                        pngAnalysis.trailingStart >= 0 &&
                        idx >= pngAnalysis.trailingStart;
                      return (
                        <React.Fragment key={col}>
                          {col === 8 && <span className="w-3 shrink-0" />}
                          {val !== undefined ? (
                            <button
                              type="button"
                              onClick={(e) => handleCellClick(idx, e)}
                              className="w-[27px] text-center transition-colors"
                              style={{
                                backgroundColor: isPrimary
                                  ? 'var(--t-accent)'
                                  : selected
                                  ? 'var(--t-term-select-bg)'
                                  : 'transparent',
                                color: isPrimary
                                  ? 'var(--t-accent-ink)'
                                  : selected
                                  ? 'var(--t-term-select-text)'
                                  : isTrailer
                                  ? 'var(--t-code-text)'
                                  : val === 0
                                  ? 'var(--t-code-muted)'
                                  : 'var(--t-code-body)',
                                fontWeight: isPrimary ? 700 : 400,
                              }}
                            >
                              {val.toString(16).padStart(2, '0').toUpperCase()}
                            </button>
                          ) : (
                            <span className="w-[27px]" />
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>

                  <div
                    className="w-56 shrink-0 pl-2 flex items-center border-l ml-1.5"
                    style={{ borderColor: 'var(--t-code-border)' }}
                  >
                    {row.bytes.map((val, col) => {
                      const idx = row.offset + col;
                      const ch = val >= 0x20 && val <= 0x7e ? String.fromCharCode(val) : '.';
                      const selected = idx >= minSel && idx <= maxSel;
                      return (
                        <span
                          key={col}
                          onClick={(e) => handleCellClick(idx, e)}
                          className="w-[13px] text-center cursor-pointer"
                          style={{
                            backgroundColor: selected ? 'var(--t-term-select-bg)' : 'transparent',
                            color: selected
                              ? 'var(--t-term-select-text)'
                              : ch === '.'
                              ? 'var(--t-code-muted)'
                              : 'var(--t-code-success)',
                            fontWeight: selected ? 700 : 400,
                          }}
                        >
                          {ch}
                        </span>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Right Side: Byte Inspector & Transform Panel */}
        <aside
          className="w-80 shrink-0 border-l-2 p-3 overflow-y-auto flex flex-col gap-3.5"
          style={{
            backgroundColor: 'var(--t-surface)',
            borderColor: 'var(--t-border)',
          }}
        >
          {/* Selection & Patch */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <h3 className="t-text-xs font-bold">Selection &amp; Patch</h3>
              <span className="t-text-mono font-bold" style={{ color: 'var(--t-accent-text)' }}>
                0x{minSel.toString(16).toUpperCase()}–0x{maxSel.toString(16).toUpperCase()}
              </span>
            </div>

            <div className="flex items-center gap-1.5 mb-2.5 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setSelStart(minSel);
                  setSelEnd(Math.max(minSel, workingBytes.length - 1));
                }}
                className="px-2.5 py-1 t-btn t-text-xs font-bold whitespace-nowrap shrink-0"
              >
                Select to EOF
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelStart(minSel);
                  setSelEnd(Math.min(workingBytes.length - 1, minSel + 3));
                }}
                className="px-2.5 py-1 t-btn t-text-xs font-bold whitespace-nowrap shrink-0"
              >
                Select 4B
              </button>
            </div>

            <form onSubmit={handlePatchByte} className="flex items-center gap-1.5">
              <input
                type="text"
                maxLength={2}
                value={byteEditHex}
                onChange={(e) => setByteEditHex(e.target.value.toUpperCase())}
                disabled={isImmutable}
                aria-label="Hex byte value"
                className="w-16 t-input px-2 py-1 t-text-mono font-bold disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={isImmutable}
                className="flex-1 px-2.5 py-1 t-btn-primary t-text-xs font-bold disabled:opacity-45 whitespace-nowrap"
              >
                {isImmutable ? 'Read-Only' : 'Overwrite Byte'}
              </button>
            </form>
            <p className="t-text-xs mt-1.5" style={{ color: 'var(--t-text-muted)' }}>
              Tip: Hold Shift and click another byte to select a range.
            </p>
          </div>

          <div className="h-[2px]" style={{ backgroundColor: 'var(--t-border-subtle)' }} />

          {/* Live Endianness Byte Inspector */}
          <div>
            <h3 className="t-text-xs font-bold mb-2">Byte Inspector</h3>
            {inspectorValues ? (
              <div
                className="p-2 t-bevel-inset space-y-1 t-text-mono"
                style={{ backgroundColor: 'var(--t-surface-inset)' }}
              >
                <div
                  className="flex justify-between py-0.5 border-b"
                  style={{ borderColor: 'var(--t-border-subtle)' }}
                >
                  <span style={{ color: 'var(--t-text-muted)' }}>uint8</span>
                  <span className="font-bold">{inspectorValues.u8}</span>
                </div>
                <div
                  className="flex justify-between py-0.5 border-b"
                  style={{ borderColor: 'var(--t-border-subtle)' }}
                >
                  <span style={{ color: 'var(--t-text-muted)' }}>uint16 (LE)</span>
                  <span>{inspectorValues.u16LE ?? '—'}</span>
                </div>
                <div
                  className="flex justify-between py-0.5 border-b"
                  style={{ borderColor: 'var(--t-border-subtle)' }}
                >
                  <span style={{ color: 'var(--t-text-muted)' }}>uint16 (BE)</span>
                  <span>{inspectorValues.u16BE ?? '—'}</span>
                </div>
                <div
                  className="flex justify-between py-0.5 border-b"
                  style={{ borderColor: 'var(--t-border-subtle)' }}
                >
                  <span className="font-bold" style={{ color: 'var(--t-accent-text)' }}>
                    uint32 (LE)
                  </span>
                  <span className="font-bold" style={{ color: 'var(--t-accent-text)' }}>
                    {inspectorValues.u32LE ?? '—'}
                  </span>
                </div>
                <div className="flex justify-between py-0.5">
                  <span style={{ color: 'var(--t-text-muted)' }}>uint32 (BE)</span>
                  <span>{inspectorValues.u32BE ?? '—'}</span>
                </div>
              </div>
            ) : (
              <p className="t-text-xs" style={{ color: 'var(--t-text-muted)' }}>
                Select a byte to inspect values.
              </p>
            )}
          </div>

          <div className="h-[2px]" style={{ backgroundColor: 'var(--t-border-subtle)' }} />

          {/* XOR / Base64 / Custom Scratchpad */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="t-text-xs font-bold">Decode Scratchpad</h3>
              <span className="t-text-mono font-bold" style={{ color: 'var(--t-text-muted)' }}>
                {selectedSlice.length}B sel
              </span>
            </div>

            <div
              className="grid grid-cols-3 gap-1 p-1 t-bevel-inset mb-2.5"
              style={{ backgroundColor: 'var(--t-surface-3)' }}
            >
              {(
                [
                  ['xor', 'XOR'],
                  ['base64', 'Base64'],
                  ['custom', 'Paste'],
                ] as const
              ).map(([tabId, label]) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setScratchTab(tabId)}
                  className={`py-1 t-text-xs font-bold whitespace-nowrap ${
                    scratchTab === tabId ? 't-btn-primary' : 't-btn'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {scratchTab === 'xor' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1">
                    <span className="t-text-xs font-semibold" style={{ color: 'var(--t-text-muted)' }}>
                      Key 0x
                    </span>
                    <input
                      type="text"
                      maxLength={2}
                      value={xorKeyHex}
                      onChange={(e) => setXorKeyHex(e.target.value.toUpperCase())}
                      aria-label="XOR hex key"
                      className="w-12 t-input px-1.5 py-0.5 t-text-mono font-bold"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleAutoDetectXor}
                    title="Scan 0x01–0xFF for highest printable ASCII match"
                    className="px-2.5 py-1 t-btn-accent t-text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <Wand2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Auto Key</span>
                  </button>
                </div>
                <div
                  className="border-2 p-2 t-text-mono break-all max-h-28 overflow-y-auto select-all"
                  style={{
                    backgroundColor: 'var(--t-code-bg)',
                    borderColor: 'var(--t-code-border)',
                    color: 'var(--t-code-success)',
                  }}
                >
                  {xorDecodedText || '(empty selection)'}
                </div>
                {xorDecodedText && (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(xorDecodedText);
                      pushToast({
                        title: 'Copied XOR Output',
                        detail: 'Decoded text copied to clipboard.',
                        tone: 'info',
                      });
                    }}
                    className="w-full py-1 t-btn t-text-xs font-bold flex items-center justify-center gap-1"
                  >
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                    <span>Copy Decoded Text</span>
                  </button>
                )}
              </div>
            )}

            {scratchTab === 'base64' && (
              <div className="space-y-2">
                <div>
                  <span className="t-text-xs font-semibold block mb-1" style={{ color: 'var(--t-text-muted)' }}>
                    Encode Selection -&gt; Base64
                  </span>
                  <div
                    className="border-2 p-2 t-text-mono break-all max-h-20 overflow-y-auto select-all"
                    style={{
                      backgroundColor: 'var(--t-code-bg)',
                      borderColor: 'var(--t-code-border)',
                      color: 'var(--t-code-body)',
                    }}
                  >
                    {b64Preview}
                  </div>
                </div>
                <div>
                  <span className="t-text-xs font-semibold block mb-1" style={{ color: 'var(--t-text-muted)' }}>
                    Decode ASCII Base64 -&gt; UTF-8
                  </span>
                  <div
                    className="border-2 p-2 t-text-mono break-all max-h-20 overflow-y-auto select-all"
                    style={{
                      backgroundColor: 'var(--t-code-bg)',
                      borderColor: 'var(--t-code-border)',
                      color: 'var(--t-code-success)',
                    }}
                  >
                    {b64DecodedPreview}
                  </div>
                </div>
              </div>
            )}

            {scratchTab === 'custom' && (
              <div className="space-y-2">
                <textarea
                  value={customInput}
                  onChange={(e) => setCustomInput(e.target.value)}
                  rows={3}
                  placeholder="Paste Base64 or Hex bytes..."
                  aria-label="Custom Base64 or Hex input"
                  className="w-full t-input p-2 t-text-mono resize-none"
                />
                <div
                  className="border-2 p-2 t-text-mono whitespace-pre-wrap break-all max-h-24 overflow-y-auto select-all"
                  style={{
                    backgroundColor: 'var(--t-code-bg)',
                    borderColor: 'var(--t-code-border)',
                    color: 'var(--t-code-success)',
                  }}
                >
                  {customDecodedOutput || 'Decoded output will appear here.'}
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
