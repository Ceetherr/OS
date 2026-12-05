import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronRight,
  Copy,
  FolderLock,
  GitBranch,
  HelpCircle,
  Lock,
  Mail,
  Radio,
  RotateCcw,
  Send,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import { CASE01_ENDINGS } from '../content/case01Endings';
import { ALL_APP_IDS } from '../engine/events';
import { useTraceOS } from '../engine/store';
import type { PuzzleDef } from '../types/campaign';

const CHAPTER_LABELS_C1: Record<number, string> = {
  1: 'Ch 1 · TermSH',
  2: 'Ch 2 · HexPeek',
  3: 'Ch 3 · QueryBench',
  4: 'Ch 4 · NetOps',
};

const CHAPTER_LABELS_C2: Record<number, string> = {
  1: 'Ch 1 · CLI & Binary',
  2: 'Ch 2 · SQL & Containment',
};

const CHAPTER_DISPATCHES_C1: Record<number, { from: string; subject: string; body: string }> = {
  1: {
    from: 'DISPATCH · A. MORALES (COMPLIANCE)',
    subject: 'ThinkPad Image Mounted — Immediate Triage',
    body: 'Maren vanished after triggering an emergency quarantine at 03:00 UTC. Sweep her home directory, logs, and git history before the board locks the cluster.',
  },
  2: {
    from: 'DISPATCH · FORENSIC LAB',
    subject: 'Raw Memory & Badge Artifacts Recovered',
    body: 'Several salvaged files fail standard text inspection or carry damaged headers. Inspect magic bytes, endianness, and trailing EOF payloads in HexPeek.',
  },
  3: {
    from: 'DISPATCH · HELIOS AUDIT OPS',
    subject: 'SQLite Snapshot `/opt/helios/audit.db` Unsealed',
    body: 'Query the access, badge, deploy, and network transfer tables directly. Watch out for SQL NULL traps on un-ticketed production pushes.',
  },
  4: {
    from: 'DISPATCH · INCIDENT RESPONSE',
    subject: 'Live Vault Route Broken — Final Exfil Verification',
    body: 'A misrouted vault enclave is blocking Maren’s whistleblower bundle. Repair DNS, routes, firewall rules, and loopback bindings, then deliver the signed JWT.',
  },
};

const CHAPTER_DISPATCHES_C2: Record<number, { from: string; subject: string; body: string }> = {
  1: {
    from: 'DISPATCH · NETSEC WATCH (CASE 02)',
    subject: 'Edge Cache Cluster Drift Detected',
    body: '48 hours after Incident #7741, an unauthorized Redis `replicaof` push disabled `protected-mode` on `edge-cache-02`. Audit git, JSONL logs, and the captured beacon stub.',
  },
  2: {
    from: 'DISPATCH · A. MORALES (CONTAINMENT)',
    subject: 'Offsite RDB Stream Active — Sever C2 & Seal Node',
    body: 'Identify the exfiltrated shard token in `cache_audit.db`, verify the port `6389` stream in NetOps PCAP, block the rogue drop on `gw-edge`, and seal `/seal`.',
  },
};

interface EvidenceArtifact {
  id: string;
  requiredPuzzleId: string;
  label: string;
  value: string;
  note: string;
  actionLabel?: string;
  onAction?: () => void;
}

const HEX_QUICK_FILE: Record<string, string> = {
  '2.1': '/home/maren/evidence/memory_chunk.bin',
  '2.2': '/home/maren/notes/budget_2026.txt',
  '2.3': '/home/maren/badge_photo.png',
  '2.4': '/home/maren/evidence/event.hdr',
  '2.5': '/home/maren/evidence/logo.png',
  'c2.3': '/home/maren/captures/beacon_stub.bin',
};

const SVC_AUDIT_JWT =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJzdmNfYXVkaXQiLCJyb2xlIjoiYWRtaW4iLCJleHAiOjE4OTM0NTYwMDB9.helios_valid_sig_9941';

const SVC_CACHE_OPS_JWT =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJzdmNfY2FjaGVfb3BzIiwicm9sZSI6ImFkbWluIiwiZXhwIjoxODkzNDU2MDAwfQ.helios_c2_seal_4410';

function renderPromptText(text: string): React.ReactNode {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((p, idx) =>
    p.startsWith('`') && p.endsWith('`') ? (
      <code
        key={idx}
        className="px-1.5 py-0.5 t-text-mono"
        style={{
          backgroundColor: 'var(--t-code-bg)',
          color: 'var(--t-code-text)',
        }}
      >
        {p.slice(1, -1)}
      </code>
    ) : (
      <React.Fragment key={idx}>{p}</React.Fragment>
    )
  );
}

export function CaseTracker() {
  const {
    campaign,
    activeCampaignId,
    solvedIds,
    hintsRevealed,
    activePuzzleId,
    setActivePuzzleId,
    isPuzzleUnlocked,
    submitFlag,
    revealNextHint,
    openApp,
    pushToast,
    resetPuzzleData,
    resetCampaign,
    commsLog,
    unlockedApps,
    isAppUnlocked,
    onboardingSkipped,
    skipOnboarding,
    case01EndingChoice,
    setShowFinaleModal,
  } = useTraceOS();

  const chapters = useMemo(
    () => Array.from(new Set(campaign.puzzles.map((p) => p.chapter))).sort((a, b) => a - b),
    [campaign.puzzles]
  );

  const activePuzzle: PuzzleDef = useMemo(
    () =>
      campaign.puzzles.find((p) => p.id === activePuzzleId) ||
      campaign.puzzles[0],
    [campaign.puzzles, activePuzzleId]
  );

  const [viewMode, setViewMode] = useState<'objectives' | 'evidence' | 'comms'>('objectives');
  const [selectedChapter, setSelectedChapter] = useState<number>(activePuzzle.chapter);
  const [flagInput, setFlagInput] = useState('');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmCampaignReset, setConfirmCampaignReset] = useState(false);

  useEffect(() => {
    setSelectedChapter(activePuzzle.chapter);
  }, [activePuzzle.chapter, activeCampaignId]);

  const chapterPuzzles = useMemo(
    () => campaign.puzzles.filter((p) => p.chapter === selectedChapter),
    [campaign.puzzles, selectedChapter]
  );

  const unlockedEvidence = useMemo(() => {
    const isCase02 = activeCampaignId === 'campaign-02';
    const catalog: EvidenceArtifact[] = isCase02
      ? [
          {
            id: 'ev-c2.1',
            requiredPuzzleId: 'c2.1',
            label: 'Unauthorized Replica Drop IP',
            value: '198.51.100.77',
            note: 'Added via silent `replicaof` commit in `/srv/cache-ops` git history.',
          },
          {
            id: 'ev-c2.2',
            requiredPuzzleId: 'c2.2',
            label: 'Internal Pivot Client IP',
            value: '10.88.4.19',
            note: 'Triggered live `CONFIG SET` and `BGSAVE` commands in `/var/log/redis-audit.jsonl`.',
          },
          {
            id: 'ev-c2.3',
            requiredPuzzleId: 'c2.3',
            label: 'XOR Beacon Session Key',
            value: 'CACHE_KEY_8842',
            note: 'Decoded from `/home/maren/captures/beacon_stub.bin` (`0x08..EOF`, XOR `0x55`).',
          },
          {
            id: 'ev-c2.4',
            requiredPuzzleId: 'c2.4',
            label: 'svc_cache_ops Bearer JWT',
            value: SVC_CACHE_OPS_JWT,
            note: 'Admin token bound to `shard_eu_manifests` — use in TermSH `curl` to seal `http://cache-health.helios.internal:8080/seal`.',
            actionLabel: 'Inspect JWT in NetOps',
            onAction: () => openApp('net', { tab: 'jwt' }),
          },
          {
            id: 'ev-c2.6',
            requiredPuzzleId: 'c2.6',
            label: 'Containment Verification Seal',
            value: 'HELIOS_CASE02_CONTAINMENT_SEALED',
            note: 'Written to `/home/maren/c2_containment.log` after blocking port `6389` and rebinding `8080`.',
          },
        ]
      : [
          {
            id: 'ev-1.1',
            requiredPuzzleId: '1.1',
            label: 'Incident Ticket ID',
            value: '7741',
            note: 'Recovered from Maren’s hidden `.incident_checklist` briefing.',
          },
          {
            id: 'ev-1.2',
            requiredPuzzleId: '1.2',
            label: 'Compromised Runner Account',
            value: 'svc_ci_runner',
            note: 'High-frequency auth failure origin in `/var/log/syslog`.',
          },
          {
            id: 'ev-1.4',
            requiredPuzzleId: '1.4',
            label: 'External Attacker IP',
            value: '192.168.14.99',
            note: 'Extracted via `jq` triage on `/var/log/gateway.jsonl` and saved to `/tmp/attacker.txt`.',
          },
          {
            id: 'ev-1.5',
            requiredPuzzleId: '1.5',
            label: 'Exfiltration Access Code',
            value: 'helios_0247',
            note: 'Restored from purged commit in `/opt/helios/repo` git history.',
          },
          {
            id: 'ev-2.1',
            requiredPuzzleId: '2.1',
            label: 'Staging Pivot Hostname',
            value: 'staging-db-04.internal',
            note: 'ASCII string carved out of `/home/maren/evidence/memory_chunk.bin`.',
          },
          {
            id: 'ev-2.2',
            requiredPuzzleId: '2.2',
            label: 'Masqueraded Audit Database',
            value: '/opt/helios/audit.db (SQLite 3)',
            note: 'Signature `53 51 4C 69 74 65` hidden behind `.txt` extension.',
            actionLabel: 'Open QueryBench',
            onAction: () => openApp('sql'),
          },
          {
            id: 'ev-2.3',
            requiredPuzzleId: '2.3',
            label: 'Recovered Forged Badge',
            value: 'E-409 · Marcus Hale (Sponsor: V. Krell)',
            note: 'PNG header `89 50 4E 47 0D 0A 1A 0A` reconstructed on `badge_photo.png`.',
            actionLabel: 'Inspect Badge',
            onAction: () => openApp('hex', { filePath: '/home/maren/badge_photo.png' }),
          },
          {
            id: 'ev-2.4',
            requiredPuzzleId: '2.4',
            label: 'Packet Header Epoch',
            value: '1772256424',
            note: 'Decoded little-endian `uint32` timestamp from `event.hdr`.',
          },
          {
            id: 'ev-2.5',
            requiredPuzzleId: '2.5',
            label: 'EOF Smuggled Key & Table',
            value: 'HELIOS_AUDIT_OK · DB_TABLE=service_accounts',
            note: 'XOR `0x2A` payload appended past `IEND` in `logo.png`.',
          },
          {
            id: 'ev-3.4',
            requiredPuzzleId: '3.4',
            label: 'Vault Target & svc_audit Bearer JWT',
            value: SVC_AUDIT_JWT,
            note: 'Un-ticketed deploy target `10.42.9.50:8443` — pass this token via `curl -H "Authorization: Bearer ..."` in Chapter 4.',
            actionLabel: 'Open NetOps',
            onAction: () => openApp('net'),
          },
          {
            id: 'ev-4.5',
            requiredPuzzleId: '4.5',
            label: 'Whistleblower Verification Token',
            value: 'HELIOS_WHISTLEBLOWER_BUNDLE_2026_VERIFIED',
            note: 'Signed receipt returned from `vault.helios.internal:8443/final_trace.log` and logged to `/home/maren/final_trace.log`.',
          },
        ];
    return catalog.filter((item) => solvedIds.includes(item.requiredPuzzleId));
  }, [activeCampaignId, solvedIds, openApp]);

  const copyEvidenceValue = (item: EvidenceArtifact) => {
    navigator.clipboard?.writeText(item.value);
    pushToast({
      title: 'Evidence Copied',
      detail: `${item.label} copied to clipboard.`,
      tone: 'info',
    });
  };

  const isSolved = solvedIds.includes(activePuzzle.id);
  const isUnlocked = isPuzzleUnlocked(activePuzzle);
  const revealedCount = hintsRevealed[activePuzzle.id] || 0;
  const isCase02 = activeCampaignId === 'campaign-02';
  const branchEnding = case01EndingChoice ? CASE01_ENDINGS[case01EndingChoice] : null;
  const dispatch = isCase02
    ? (branchEnding?.case02TrackerDispatches[selectedChapter] ??
        CHAPTER_DISPATCHES_C2[selectedChapter])
    : CHAPTER_DISPATCHES_C1[selectedChapter];
  const chapterLabel = isCase02
    ? CHAPTER_LABELS_C2[activePuzzle.chapter] || `Ch ${activePuzzle.chapter}`
    : CHAPTER_LABELS_C1[activePuzzle.chapter] || `Ch ${activePuzzle.chapter}`;
  const allSolved = solvedIds.length === campaign.puzzles.length;

  const handleSelectPuzzle = (p: PuzzleDef) => {
    setActivePuzzleId(p.id);
    setSelectedChapter(p.chapter);
    setFlagInput('');
    setFeedback(null);
  };

  const handleFlagSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!flagInput.trim()) return;
    const res = submitFlag(activePuzzle.id, flagInput);
    setFeedback({ ok: res.ok, text: res.message });
    if (res.ok) setFlagInput('');
  };

  const handleLaunchTool = () => {
    if (activePuzzle.app === 'hex') {
      openApp('hex', { filePath: HEX_QUICK_FILE[activePuzzle.id] });
    } else if (activePuzzle.id === 'c2.5') {
      openApp('net', { tab: 'pcap' });
    } else {
      openApp(activePuzzle.app);
    }
  };

  return (
    <div
      className="flex flex-col h-full t-case-surface t-case-file"
      style={{ backgroundColor: 'var(--t-case-bg)', color: 'var(--t-case-text)' }}
    >
      {/* Segmented View Switch: Tasks | Evidence | Comms | Board */}
      <div
        className="shrink-0 px-2 pt-2 pb-2 border-b-2 flex flex-wrap items-center gap-1"
        style={{
          backgroundColor: 'var(--t-case-surface)',
          borderColor: 'var(--t-case-border)',
        }}
      >
        <button
          type="button"
          onClick={() => setViewMode('objectives')}
          className={`flex-1 px-2 py-1 t-text-xs font-bold whitespace-nowrap ${
            viewMode === 'objectives' ? 't-btn-primary' : 't-btn'
          }`}
        >
          Tasks ({solvedIds.length}/{campaign.puzzles.length})
        </button>
        <button
          type="button"
          onClick={() => setViewMode('evidence')}
          className={`flex-1 px-2 py-1 t-text-xs font-bold flex items-center justify-center gap-1 whitespace-nowrap ${
            viewMode === 'evidence' ? 't-btn-primary' : 't-btn'
          }`}
        >
          <FolderLock className="w-3.5 h-3.5 shrink-0" />
          <span>Evidence ({unlockedEvidence.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setViewMode('comms')}
          className={`px-2 py-1 t-text-xs font-bold flex items-center justify-center gap-1 whitespace-nowrap shrink-0 ${
            viewMode === 'comms' ? 't-btn-primary' : 't-btn'
          }`}
        >
          <Radio className="w-3.5 h-3.5 shrink-0" />
          <span>Comms ({commsLog.length})</span>
        </button>
        <button
          type="button"
          onClick={() => openApp('board')}
          title={isAppUnlocked('board') ? 'Open Incident Timeline Board' : 'CaseBoard locked during triage'}
          className="px-2 py-1 t-btn t-text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0"
          style={{
            color: isAppUnlocked('board') ? 'var(--t-accent-text)' : 'var(--t-case-muted)',
          }}
        >
          {isAppUnlocked('board') ? (
            <GitBranch className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <Lock className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>Board</span>
        </button>
      </div>

      {/* Non-intrusive Guided Onboarding Strip */}
      {!onboardingSkipped && unlockedApps.length < ALL_APP_IDS.length && (
        <div
          className="shrink-0 px-3 py-1.5 border-b-2 flex items-center justify-between gap-2 t-text-xs"
          style={{
            backgroundColor: 'var(--t-warning-bg)',
            borderColor: 'var(--t-case-border)',
            color: 'var(--t-text)',
          }}
        >
          <span className="font-semibold">
            Triage Suite:{' '}
            <strong style={{ color: 'var(--t-accent-text)' }}>
              {unlockedApps.length}/{ALL_APP_IDS.length}
            </strong>{' '}
            unlocked
          </span>
          <button
            type="button"
            onClick={skipOnboarding}
            className="px-2.5 py-0.5 t-btn-accent t-text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Unlock className="w-3.5 h-3.5" />
            <span>Skip Onboarding</span>
          </button>
        </div>
      )}

      {viewMode === 'comms' ? (
        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5">
          {commsLog.length === 0 ? (
            <div
              className="p-4 t-bevel-inset t-text-xs leading-relaxed"
              style={{ backgroundColor: 'var(--t-case-card)', color: 'var(--t-case-muted)' }}
            >
              No incoming dispatches yet. Compliance updates and live host alerts appear here as the investigation unfolds.
            </div>
          ) : (
            [...commsLog].reverse().map((msg) => (
              <div
                key={msg.id}
                className="p-3 border-2 space-y-1.5"
                style={{
                  backgroundColor:
                    msg.tone === 'intruder'
                      ? 'var(--t-alert-bg)'
                      : msg.tone === 'system'
                      ? 'var(--t-warning-bg)'
                      : 'var(--t-case-card)',
                  borderColor:
                    msg.tone === 'intruder'
                      ? 'var(--t-alert)'
                      : msg.tone === 'system'
                      ? 'var(--t-warning)'
                      : 'var(--t-case-border)',
                }}
              >
                <div className="flex items-center justify-between gap-2 t-text-xs font-bold">
                  <span
                    className="flex items-center gap-1.5 truncate"
                    style={{
                      color:
                        msg.tone === 'intruder'
                          ? 'var(--t-alert)'
                          : msg.tone === 'system'
                          ? 'var(--t-warning)'
                          : 'var(--t-info)',
                    }}
                  >
                    {msg.tone === 'intruder' ? (
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Mail className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>
                      {msg.sender} · {msg.role}
                    </span>
                  </span>
                  {msg.timestampLabel && (
                    <span className="t-text-mono shrink-0" style={{ color: 'var(--t-case-muted)' }}>
                      {msg.timestampLabel}
                    </span>
                  )}
                </div>
                <div className="t-text-sm font-bold" style={{ color: 'var(--t-case-text)' }}>
                  {msg.title}
                </div>
                <p className="t-text-xs leading-relaxed" style={{ color: 'var(--t-case-text)' }}>
                  {renderPromptText(msg.message)}
                </p>
                {msg.actionLabel && msg.actionApp && (
                  <div className="pt-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => openApp(msg.actionApp!, msg.actionPayload)}
                      className={`px-3 py-1 t-text-xs font-bold whitespace-nowrap ${
                        msg.tone === 'intruder' ? 't-btn-alert' : 't-btn-primary'
                      }`}
                    >
                      {msg.actionLabel}
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      ) : viewMode === 'evidence' ? (
        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5">
          {unlockedEvidence.length === 0 ? (
            <div
              className="p-4 t-bevel-inset t-text-xs leading-relaxed"
              style={{ backgroundColor: 'var(--t-case-card)', color: 'var(--t-case-muted)' }}
            >
              No pinned forensic artifacts yet. Verified flags, decoded secrets, forged badges, and JWT credentials automatically lock into this dossier as you solve objectives.
            </div>
          ) : (
            unlockedEvidence.map((item) => (
              <div
                key={item.id}
                className="p-2.5 border-2 space-y-1.5"
                style={{
                  backgroundColor: 'var(--t-case-card)',
                  borderColor: 'var(--t-case-border)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="t-text-xs font-bold mr-1.5" style={{ color: 'var(--t-success)' }}>
                      [{item.requiredPuzzleId}]
                    </span>
                    <span className="t-text-xs font-bold" style={{ color: 'var(--t-case-text)' }}>
                      {item.label}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyEvidenceValue(item)}
                    className="px-2.5 py-0.5 t-btn t-text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Copy</span>
                  </button>
                </div>
                <div
                  className="px-2.5 py-1.5 border t-text-mono break-all select-all"
                  style={{
                    backgroundColor: 'var(--t-code-bg)',
                    borderColor: 'var(--t-code-border)',
                    color: 'var(--t-code-text)',
                  }}
                >
                  {item.value}
                </div>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p className="t-text-xs leading-snug" style={{ color: 'var(--t-case-muted)' }}>
                    {item.note}
                  </p>
                  {item.onAction && item.actionLabel && (
                    <button
                      type="button"
                      onClick={item.onAction}
                      className="px-2.5 py-0.5 t-btn-primary t-text-xs font-bold whitespace-nowrap shrink-0"
                    >
                      {item.actionLabel}
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <>
          {/* Chapter Selector Tabs */}
          <div
            className="shrink-0 px-2.5 pt-2 pb-2 border-b-2"
            style={{
              backgroundColor: 'var(--t-case-surface)',
              borderColor: 'var(--t-case-border)',
            }}
          >
            <div
              className={`grid gap-1.5 ${
                chapters.length <= 2 ? 'grid-cols-2' : 'grid-cols-4'
              }`}
            >
              {chapters.map((ch) => {
                const chPuzzles = campaign.puzzles.filter((p) => p.chapter === ch);
                const chSolved = chPuzzles.filter((p) => solvedIds.includes(p.id)).length;
                const active = selectedChapter === ch;
                return (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => {
                      setSelectedChapter(ch);
                      const first = chPuzzles.find((p) => !solvedIds.includes(p.id)) || chPuzzles[0];
                      if (first) {
                        setActivePuzzleId(first.id);
                        setFeedback(null);
                      }
                    }}
                    className={`px-2 py-1.5 t-text-xs text-center whitespace-nowrap ${
                      active ? 't-btn-primary font-bold' : 't-btn font-semibold'
                    }`}
                  >
                    <div>Ch {ch}</div>
                    <div
                      className="t-text-xs font-bold"
                      style={{
                        color: active ? 'var(--t-accent)' : 'var(--t-case-muted)',
                      }}
                    >
                      {chSolved}/{chPuzzles.length}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Puzzle Checklist for Selected Chapter */}
          <div
            className="shrink-0 max-h-44 overflow-y-auto border-b-2 divide-y"
            style={{
              backgroundColor: 'var(--t-case-card)',
              borderColor: 'var(--t-case-border)',
            }}
          >
            {chapterPuzzles.map((p) => {
              const solved = solvedIds.includes(p.id);
              const unlocked = isPuzzleUnlocked(p);
              const selected = p.id === activePuzzle.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSelectPuzzle(p)}
                  className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors"
                  style={{
                    backgroundColor: selected ? 'var(--t-title-active-bg)' : 'transparent',
                    color: selected ? 'var(--t-title-active-text)' : 'var(--t-case-text)',
                    borderColor: 'var(--t-border-subtle)',
                  }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="shrink-0">
                      {solved ? (
                        <Check
                          className="w-3.5 h-3.5"
                          style={{ color: selected ? 'var(--t-accent)' : 'var(--t-success)' }}
                        />
                      ) : unlocked ? (
                        <ChevronRight
                          className="w-3.5 h-3.5"
                          style={{ color: selected ? 'var(--t-accent)' : 'var(--t-info)' }}
                        />
                      ) : (
                        <Lock
                          className="w-3.5 h-3.5"
                          style={{ color: selected ? 'var(--t-title-inactive-accent)' : 'var(--t-text-dim)' }}
                        />
                      )}
                    </span>
                    <span
                      className={`t-text-xs leading-snug ${selected ? 'font-bold' : 'font-medium'}`}
                      style={{
                        color: selected
                          ? 'var(--t-title-active-text)'
                          : unlocked
                          ? 'var(--t-case-text)'
                          : 'var(--t-text-dim)',
                      }}
                    >
                      {p.id} · {p.title}
                    </span>
                  </div>
                  <span
                    className="t-text-xs font-bold shrink-0 px-1.5 py-0.5"
                    style={{
                      backgroundColor: selected
                        ? 'var(--t-accent)'
                        : solved
                        ? 'var(--t-success-bg)'
                        : unlocked
                        ? 'var(--t-warning-bg)'
                        : 'var(--t-surface-3)',
                      color: selected
                        ? 'var(--t-accent-ink)'
                        : solved
                        ? 'var(--t-success)'
                        : unlocked
                        ? 'var(--t-warning)'
                        : 'var(--t-text-dim)',
                    }}
                  >
                    {solved ? 'SOLVED' : unlocked ? 'ACTIVE' : 'LOCKED'}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Active Puzzle Detail + Incoming Dispatch */}
          <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3.5">
            {isCase02 && branchEnding && (
              <div
                className="p-2.5 border-2 space-y-1"
                style={{
                  backgroundColor: 'var(--t-info-bg)',
                  borderColor: 'var(--t-info)',
                }}
              >
                <div
                  className="flex items-center gap-1.5 t-text-xs font-bold uppercase tracking-wider"
                  style={{ color: 'var(--t-info)' }}
                >
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>{branchEnding.case02DispositionTag}</span>
                </div>
                <p className="t-text-xs leading-snug" style={{ color: 'var(--t-case-text)' }}>
                  {renderPromptText(branchEnding.case02DispositionNote)}
                </p>
              </div>
            )}

            {!isCase02 && allSolved && (
              <div
                className="p-3 border-2 space-y-2"
                style={{
                  backgroundColor: branchEnding ? 'var(--t-success-bg)' : 'var(--t-warning-bg)',
                  borderColor: branchEnding ? 'var(--t-success)' : 'var(--t-warning)',
                }}
              >
                <div className="t-text-sm font-bold" style={{ color: 'var(--t-case-text)' }}>
                  {branchEnding
                    ? `Dispatched to ${branchEnding.recipientTitle}`
                    : 'Evidence Bundle Verified — Recipient Needed'}
                </div>
                <p className="t-text-xs leading-snug" style={{ color: 'var(--t-case-muted)' }}>
                  {branchEnding
                    ? branchEnding.case02FallbackPreview
                    : 'All 20 objectives are solved. Choose whether to send Maren’s bundle to the Helios CEO, Federal Police, or an investigative journalist.'}
                </p>
                <button
                  type="button"
                  onClick={() => setShowFinaleModal(true)}
                  className={`px-3 py-1 t-text-xs font-bold flex items-center gap-1.5 whitespace-nowrap ${
                    branchEnding ? 't-btn-primary' : 't-btn-accent'
                  }`}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{branchEnding ? 'View Closing Dossier' : 'Choose Evidence Recipient'}</span>
                </button>
              </div>
            )}

            {dispatch && (
              <div
                className="p-2.5 t-bevel-inset space-y-1"
                style={{ backgroundColor: 'var(--t-case-card)' }}
              >
                <div
                  className="flex items-center gap-1.5 t-text-xs font-bold"
                  style={{ color: 'var(--t-info)' }}
                >
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  <span>{dispatch.from}</span>
                </div>
                <div className="t-text-sm font-bold" style={{ color: 'var(--t-case-text)' }}>
                  {dispatch.subject}
                </div>
                <p className="t-text-xs leading-snug" style={{ color: 'var(--t-case-muted)' }}>
                  {renderPromptText(dispatch.body)}
                </p>
              </div>
            )}

            <div data-objective-region="true">
              <div
                className="flex items-center justify-between gap-2 t-text-xs font-semibold mb-1"
                style={{ color: 'var(--t-case-muted)' }}
              >
                <span>{chapterLabel}</span>
                <span>Objective {activePuzzle.id}</span>
              </div>
              <h2 className="t-heading font-bold" style={{ color: 'var(--t-case-text)' }}>
                {activePuzzle.title}
              </h2>
              <p className="t-text-sm leading-relaxed mt-1.5" style={{ color: 'var(--t-case-text)' }}>
                {renderPromptText(activePuzzle.prompt)}
              </p>
            </div>

            {/* Open Relevant App Button */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleLaunchTool}
                className="px-3 py-1.5 t-btn-primary t-text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {!isAppUnlocked(activePuzzle.app) && (
                  <Lock className="w-3.5 h-3.5" style={{ color: 'var(--t-accent)' }} />
                )}
                <span>
                  Open {activePuzzle.app === 'term' ? 'TermSH' : activePuzzle.app === 'hex' ? 'HexPeek' : activePuzzle.app === 'sql' ? 'QueryBench' : 'NetOps'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => resetPuzzleData(activePuzzle.id)}
                className="px-3 py-1.5 t-btn t-text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Level</span>
              </button>
            </div>

            {/* Submission / Auto-Validation Status */}
            {!isUnlocked ? (
              <div
                className="p-3 t-bevel-inset t-text-xs"
                style={{ backgroundColor: 'var(--t-case-card)', color: 'var(--t-case-muted)' }}
              >
                Locked: complete prerequisite objective(s) {activePuzzle.requires.join(', ')} first.
              </div>
            ) : activePuzzle.validation.type === 'flag' ? (
              <form onSubmit={handleFlagSubmit} className="space-y-2">
                <label className="block t-text-xs font-bold" style={{ color: 'var(--t-case-text)' }}>
                  Submit Extracted Value
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={flagInput}
                    onChange={(e) => setFlagInput(e.target.value)}
                    disabled={isSolved}
                    placeholder={isSolved ? 'Objective verified' : 'Enter exact value...'}
                    className="flex-1 min-w-0 t-input px-2.5 py-1.5 t-text-mono outline-none disabled:opacity-60"
                  />
                  <button
                    type="submit"
                    disabled={isSolved}
                    className="px-3.5 py-1.5 t-btn-primary t-text-xs font-bold disabled:opacity-45 whitespace-nowrap shrink-0"
                  >
                    {isSolved ? 'Solved' : 'Verify'}
                  </button>
                </div>
                {feedback && (
                  <div
                    className="t-text-xs font-bold px-2.5 py-1.5 border"
                    style={{
                      backgroundColor: feedback.ok ? 'var(--t-success-bg)' : 'var(--t-alert-bg)',
                      borderColor: feedback.ok ? 'var(--t-success)' : 'var(--t-alert)',
                      color: feedback.ok ? 'var(--t-success)' : 'var(--t-alert)',
                    }}
                  >
                    {feedback.text}
                  </div>
                )}
              </form>
            ) : (
              <div
                className="p-2.5 border-2 t-text-xs font-semibold"
                style={{
                  backgroundColor: isSolved ? 'var(--t-success-bg)' : 'var(--t-case-card)',
                  borderColor: isSolved ? 'var(--t-success)' : 'var(--t-case-border)',
                  color: isSolved ? 'var(--t-success)' : 'var(--t-case-text)',
                }}
              >
                {isSolved
                  ? 'Verified automatically from live system state.'
                  : 'Automatic verification active — complete this task directly inside the target tool.'}
              </div>
            )}

            {/* 3-Tier Progressive Hint Drawer */}
            <div className="pt-2.5 border-t-2" style={{ borderColor: 'var(--t-case-border)' }}>
              <div className="flex items-center justify-between mb-2 gap-2">
                <span
                  className="t-text-xs font-bold flex items-center gap-1.5"
                  style={{ color: 'var(--t-case-text)' }}
                >
                  <HelpCircle className="w-4 h-4 shrink-0" style={{ color: 'var(--t-warning)' }} />
                  <span>Hints ({revealedCount}/3)</span>
                </span>
                {revealedCount < 3 && (
                  <button
                    type="button"
                    onClick={() => revealNextHint(activePuzzle.id)}
                    className="px-2.5 py-0.5 t-btn-accent t-text-xs font-bold whitespace-nowrap shrink-0"
                  >
                    Reveal Hint {revealedCount + 1}
                  </button>
                )}
              </div>

              {revealedCount > 0 ? (
                <div className="space-y-2">
                  {activePuzzle.hints.slice(0, revealedCount).map((hint, idx) => (
                    <div
                      key={idx}
                      className="p-2.5 t-bevel-inset t-text-xs leading-relaxed"
                      style={{ backgroundColor: 'var(--t-case-card)', color: 'var(--t-case-text)' }}
                    >
                      <span className="font-bold mr-1.5" style={{ color: 'var(--t-warning)' }}>
                        {idx === 0 ? 'Nudge:' : idx === 1 ? 'Concept:' : 'Solution:'}
                      </span>
                      {renderPromptText(hint)}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="t-text-xs" style={{ color: 'var(--t-case-muted)' }}>
                  Stuck? Reveal progressive hints from gentle nudge to full solution.
                </p>
              )}
            </div>
          </div>
        </>
      )}

      {/* Footer Campaign Reset */}
      <div
        className="shrink-0 px-3.5 py-2 border-t-2 flex items-center justify-between gap-2"
        style={{
          backgroundColor: 'var(--t-case-surface)',
          borderColor: 'var(--t-case-border)',
        }}
      >
        {!confirmCampaignReset ? (
          <button
            type="button"
            onClick={() => setConfirmCampaignReset(true)}
            className="t-text-xs font-semibold hover:underline"
            style={{ color: 'var(--t-alert)' }}
          >
            Reset Entire Campaign
          </button>
        ) : (
          <div className="flex items-center gap-2 t-text-xs">
            <span className="font-bold" style={{ color: 'var(--t-alert)' }}>
              Wipe all progress?
            </span>
            <button
              type="button"
              onClick={() => {
                setConfirmCampaignReset(false);
                void resetCampaign();
              }}
              className="px-2.5 py-0.5 t-btn-alert t-text-xs font-bold"
            >
              Confirm
            </button>
            <button
              type="button"
              onClick={() => setConfirmCampaignReset(false)}
              className="px-2 py-0.5 t-btn t-text-xs font-semibold"
            >
              Cancel
            </button>
          </div>
        )}
        <span className="t-text-xs font-bold" style={{ color: 'var(--t-case-muted)' }}>
          {solvedIds.length}/{campaign.puzzles.length} Verified
        </span>
      </div>
    </div>
  );
}
