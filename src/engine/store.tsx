import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { CAMPAIGNS, getCampaignById } from '../content/campaigns';
import type {
  CampaignData,
  CommsAlertDef,
  NetworkTopology,
  PuzzleDef,
  ScriptedEventDef,
  ScriptedEventTrigger,
  SimProcess,
} from '../types/campaign';
import type { VfsMap } from '../types/vfs';
import type { AppId, WindowState } from '../types/window';
import { applyCase01ChoiceToCampaignSeed, CASE01_ENDINGS } from '../content/case01Endings';
import {
  ALL_APP_IDS,
  applyScriptedEvent,
  getEffectiveUnlockedApps,
  getMissedEventTriggers,
  resolveMatchingEvents,
  type TerminalBroadcast,
} from './events';
import { base64ToBytes, bytesToBase64, hydrateVfs, utf8ToBytes } from './vfs';
import { resetDatabase } from './sql/client';
import { validateFlag, validateSqlPuzzle, validateWorldRuleSync } from './validator';
import {
  playAlertThud,
  playRadioChirp,
  playUiBlip,
  playVerifiedChime,
  setGlobalSoundEnabled,
  setGlobalSoundVolume,
} from './audio';
import {
  type AuthUser,
  deleteAccountComplete,
  getSessionAndToken,
  isCloudAuthConfigured,
  requestPasswordResetEmail,
  resetPasswordWithToken,
  signInWithEmail,
  signOutAuth,
  signUpWithEmail,
  updateAuthDisplayName,
} from './auth';
import {
  type CloudProfile,
  type CloudSaveRecord,
  type SaveConflictEntry,
  checkDisplayNameAvailability,
  claimDisplayName,
  clearCloudSyncMeta,
  deleteCloudAccountData,
  fetchCloudSaves,
  fetchMyProfile,
  pushBatchSaves,
  pushCampaignSave,
  readCloudSyncMeta,
  writeCloudSyncMeta,
} from './cloudSync';
import {
  type Case01EndingChoice,
  type PersistedSave,
  type WallpaperId,
  areSavesEquivalent,
  getCampaignSaveKey,
  hasMeaningfulProgress,
  readStoredCase01Ending,
  readStoredSave,
  removeStoredSave,
  writeStoredCase01Ending,
  writeStoredSave,
} from './saveTypes';
import {
  applyThemeToDocument,
  getThemeDefinition,
  readStoredThemeId,
  writeStoredThemeId,
  type ThemeId,
} from './themes';

export type { Case01EndingChoice, PersistedSave, ThemeId, WallpaperId };

export type SyncStatus =
  | 'guest'
  | 'synced'
  | 'syncing'
  | 'pending'
  | 'offline'
  | 'conflict'
  | 'error';

export interface GuestUploadOffer {
  campaigns: Array<{
    campaignId: string;
    campaignTitle: string;
    save: PersistedSave;
  }>;
}

const ACTIVE_CAMPAIGN_KEY = 'traceos_active_campaign';

function getSaveKey(campaignId: string): string {
  return getCampaignSaveKey(campaignId);
}

export interface ToastItem {
  id: string;
  title: string;
  detail: string;
  tone: 'success' | 'info' | 'error';
}

export interface WallpaperOption {
  id: WallpaperId;
  label: string;
  desc: string;
  className: string;
  swatchColor: string;
}

export const WALLPAPERS: WallpaperOption[] = [
  {
    id: 'kali-grid',
    label: 'Kali Tactical Grid',
    desc: 'Cobalt vector shards on dark blueprint mesh',
    className: 'traceos-grid-bg',
    swatchColor: '#2B7FFF',
  },
  {
    id: 'hex-matrix',
    label: 'Hex Blueprint',
    desc: 'Cyan forensic sub-grid with dual-axis crosshairs',
    className: 'traceos-bg-hex',
    swatchColor: '#38BDF8',
  },
  {
    id: 'phosphor-amber',
    label: 'Amber Oscilloscope',
    desc: 'Warm low-glare diagnostic scope lattice',
    className: 'traceos-bg-amber',
    swatchColor: '#F59E0B',
  },
  {
    id: 'emerald-netops',
    label: 'NetOps Trace',
    desc: 'Emerald packet-routing grid on deep slate',
    className: 'traceos-bg-emerald',
    swatchColor: '#10B981',
  },
  {
    id: 'obsidian-stealth',
    label: 'Stealth Matte',
    desc: 'Zero-distraction obsidian workstation surface',
    className: 'traceos-bg-stealth',
    swatchColor: '#64748B',
  },
];

const TOP_PANEL_H = 0;
const BOTTOM_BAR_H = 44;
const LEFT_RAIL_W = 132;

function clampWindowRect(win: WindowState, vw: number, vh: number): WindowState {
  const maxW = Math.max(360, vw - 16);
  const maxH = Math.max(260, vh - TOP_PANEL_H - BOTTOM_BAR_H - 16);
  const w = Math.min(win.w, maxW);
  const h = Math.min(win.h, maxH);
  const x = Math.max(0, Math.min(vw - Math.min(w, 120), win.x));
  const y = Math.max(TOP_PANEL_H + 8, Math.min(vh - BOTTOM_BAR_H - 44, win.y));
  return { ...win, x, y, w, h };
}

function getDefaultWindows(campaign: CampaignData): WindowState[] {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
  const availH = Math.max(320, vh - TOP_PANEL_H - BOTTOM_BAR_H - 24);
  const trackerW = Math.min(510, Math.max(430, Math.floor(vw * 0.35)));
  const maxTermW = Math.max(380, vw - LEFT_RAIL_W - trackerW - 28);
  const termW = Math.min(760, maxTermW);

  return [
    {
      id: 'win-term-1',
      appId: 'term',
      title: 'TermSH — analyst@maren-x1',
      x: LEFT_RAIL_W,
      y: TOP_PANEL_H + 12,
      w: termW,
      h: Math.min(600, availH),
      zIndex: 10,
      minimized: false,
      maximized: false,
    },
    {
      id: 'win-tracker-1',
      appId: 'tracker',
      title: `CaseTracker — ${campaign.title || 'Incident #7741'}`,
      x: Math.max(LEFT_RAIL_W + 20, vw - trackerW - 14),
      y: TOP_PANEL_H + 12,
      w: trackerW,
      h: Math.min(690, availH),
      zIndex: 11,
      minimized: false,
      maximized: false,
    },
  ];
}

function deriveLegacyTriggeredIds(
  campaign: CampaignData,
  solvedIds: string[],
  hasSavedProcesses: boolean
): string[] {
  if (solvedIds.length === 0) return [];
  const ids: string[] = [];
  for (const ev of campaign.events || []) {
    if (ev.trigger.type === 'campaign_start') {
      ids.push(ev.id);
    } else if (ev.trigger.type === 'puzzle_solved' && solvedIds.includes(ev.trigger.puzzleId)) {
      ids.push(ev.id);
    }
  }
  if (!hasSavedProcesses) {
    for (const ev of campaign.events || []) {
      if (ev.trigger.type === 'process_killed') {
        const pid = ev.trigger.pid;
        const spawner = (campaign.events || []).find((cand) =>
          cand.actions.some((a) => a.type === 'spawn_process' && a.process.pid === pid)
        );
        if (!spawner || ids.includes(spawner.id)) {
          ids.push(ev.id);
        }
      }
    }
  }
  return ids;
}

function hydrateStateFromPersisted(
  campaign: CampaignData,
  parsed: PersistedSave | null,
  c1Choice: Case01EndingChoice | null = null
): {
  vfs: VfsMap;
  network: NetworkTopology;
  solvedIds: string[];
  hintsRevealed: Record<string, number>;
  seenAlertIds: string[];
  windows: WindowState[];
  activePuzzleId: string;
  soundEnabled: boolean;
  soundVolume: number;
  crtEnabled: boolean;
  wallpaperId: WallpaperId;
  unlockedApps: AppId[];
  onboardingSkipped: boolean;
  triggeredEventIds: string[];
  commsLog: CommsAlertDef[];
  processes: SimProcess[];
  terminalBroadcasts: TerminalBroadcast[];
} {
  const effectiveChoice =
    campaign.campaignId === 'campaign-02' ? (c1Choice ?? readStoredCase01Ending()) : null;
  const baseVfs = hydrateVfs(applyCase01ChoiceToCampaignSeed(campaign, effectiveChoice));
  const baseNetwork: NetworkTopology = structuredClone(campaign.network);
  const baseProcesses: SimProcess[] = structuredClone(campaign.initialProcesses || []);
  const defaultWindows = getDefaultWindows(campaign);
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
  const firstPuzzleId = campaign.puzzles[0]?.id || '1.1';
  const defaultUnlocked = getEffectiveUnlockedApps(campaign, undefined, false, []);

  try {
    if (!parsed || parsed.version !== 1) {
      return {
        vfs: baseVfs,
        network: baseNetwork,
        solvedIds: [],
        hintsRevealed: {},
        seenAlertIds: [],
        windows: defaultWindows,
        activePuzzleId: firstPuzzleId,
        soundEnabled: true,
        soundVolume: 0.7,
        crtEnabled: false,
        wallpaperId: 'kali-grid',
        unlockedApps: defaultUnlocked,
        onboardingSkipped: false,
        triggeredEventIds: [],
        commsLog: [],
        processes: baseProcesses,
        terminalBroadcasts: [],
      };
    }

    const vfs = { ...baseVfs };
    if (Array.isArray(parsed.deletedBasePaths)) {
      for (const removed of parsed.deletedBasePaths) {
        delete vfs[removed];
      }
    }
    if (parsed.vfsDeltas) {
      for (const [path, delta] of Object.entries(parsed.vfsDeltas)) {
        const prev = vfs[path];
        vfs[path] = {
          type: 'file',
          perms: delta.perms,
          owner: prev && prev.type === 'file' ? prev.owner : 'maren',
          immutable: prev && prev.type === 'file' ? prev.immutable : false,
          allowChmod: prev && prev.type === 'file' ? prev.allowChmod : undefined,
          data: base64ToBytes(delta.dataBase64),
          modifiedAt: delta.modifiedAt,
        };
      }
    }

    const network = parsed.networkNodes
      ? { ...baseNetwork, nodes: parsed.networkNodes }
      : baseNetwork;

    const solvedIds = Array.isArray(parsed.solvedIds) ? parsed.solvedIds : [];
    const nextUnsolved =
      campaign.puzzles.find((p) => !solvedIds.includes(p.id))?.id ||
      campaign.puzzles[campaign.puzzles.length - 1]?.id ||
      firstPuzzleId;

    const onboardingSkipped = Boolean(parsed.onboardingSkipped);
    const unlockedApps = getEffectiveUnlockedApps(
      campaign,
      parsed.unlockedApps,
      onboardingSkipped,
      solvedIds
    );
    const triggeredEventIds = Array.isArray(parsed.triggeredEventIds)
      ? parsed.triggeredEventIds
      : deriveLegacyTriggeredIds(campaign, solvedIds, Array.isArray(parsed.processes));

    const restoredWindows =
      parsed.windows && parsed.windows.length > 0
        ? parsed.windows
            .filter((w) => unlockedApps.includes(w.appId))
            .map((w) => clampWindowRect(w, vw, vh))
        : defaultWindows;

    return {
      vfs,
      network,
      solvedIds,
      hintsRevealed: parsed.hintsRevealed || {},
      seenAlertIds: Array.isArray(parsed.seenAlertIds) ? parsed.seenAlertIds : [],
      windows: restoredWindows.length > 0 ? restoredWindows : defaultWindows,
      activePuzzleId: parsed.activePuzzleId || nextUnsolved,
      soundEnabled: parsed.soundEnabled ?? true,
      soundVolume: typeof parsed.soundVolume === 'number' ? parsed.soundVolume : 0.7,
      crtEnabled: parsed.crtEnabled ?? false,
      wallpaperId: parsed.wallpaperId || 'kali-grid',
      unlockedApps,
      onboardingSkipped,
      triggeredEventIds,
      commsLog: Array.isArray(parsed.commsLog) ? parsed.commsLog : [],
      processes: Array.isArray(parsed.processes) ? parsed.processes : baseProcesses,
      terminalBroadcasts: Array.isArray(parsed.terminalBroadcasts)
        ? parsed.terminalBroadcasts
        : [],
    };
  } catch {
    return {
      vfs: baseVfs,
      network: baseNetwork,
      solvedIds: [],
      hintsRevealed: {},
      seenAlertIds: [],
      windows: defaultWindows,
      activePuzzleId: firstPuzzleId,
      soundEnabled: true,
      soundVolume: 0.7,
      crtEnabled: false,
      wallpaperId: 'kali-grid',
      unlockedApps: defaultUnlocked,
      onboardingSkipped: false,
      triggeredEventIds: [],
      commsLog: [],
      processes: baseProcesses,
      terminalBroadcasts: [],
    };
  }
}

function loadCampaignState(
  campaign: CampaignData,
  c1Choice: Case01EndingChoice | null = null
) {
  return hydrateStateFromPersisted(campaign, readStoredSave(campaign.campaignId), c1Choice);
}

function computeVfsDeltas(
  campaign: CampaignData,
  vfs: VfsMap,
  c1Choice: Case01EndingChoice | null = null
): { deltas: PersistedSave['vfsDeltas']; deletedBasePaths: string[] } {
  const effectiveChoice =
    campaign.campaignId === 'campaign-02' ? (c1Choice ?? readStoredCase01Ending()) : null;
  const baseVfs = hydrateVfs(applyCase01ChoiceToCampaignSeed(campaign, effectiveChoice));
  const deltas: PersistedSave['vfsDeltas'] = {};
  const deletedBasePaths: string[] = [];

  for (const [path, baseNode] of Object.entries(baseVfs)) {
    if (baseNode.type === 'file' && !vfs[path]) {
      deletedBasePaths.push(path);
    }
  }

  for (const [path, node] of Object.entries(vfs)) {
    if (node.type !== 'file') continue;
    const base = baseVfs[path];
    const encoded = bytesToBase64(node.data);
    if (
      !base ||
      base.type !== 'file' ||
      base.perms !== node.perms ||
      bytesToBase64(base.data) !== encoded
    ) {
      deltas[path] = {
        perms: node.perms,
        dataBase64: encoded,
        modifiedAt: node.modifiedAt,
      };
    }
  }
  return { deltas, deletedBasePaths };
}

export interface TraceOSContextValue {
  campaigns: CampaignData[];
  campaign: CampaignData;
  activeCampaignId: string;
  switchCampaign: (campaignId: string) => void;
  vfs: VfsMap;
  network: NetworkTopology;
  solvedIds: string[];
  hintsRevealed: Record<string, number>;
  seenAlertIds: string[];
  activeCommsAlert: CommsAlertDef | null;
  commsLog: CommsAlertDef[];
  dismissCommsAlert: () => void;
  unlockedApps: AppId[];
  isAppUnlocked: (appId: AppId) => boolean;
  onboardingSkipped: boolean;
  skipOnboarding: () => void;
  processes: SimProcess[];
  killProcess: (pid: number) => boolean;
  terminalBroadcasts: TerminalBroadcast[];
  campaignResetNonce: number;
  windows: WindowState[];
  activeWindowId: string | null;
  activePuzzleId: string;
  toasts: ToastItem[];
  showFinaleModal: boolean;
  soundEnabled: boolean;
  soundVolume: number;
  crtEnabled: boolean;
  wallpaperId: WallpaperId;
  themeId: ThemeId;
  setSoundEnabled: (v: boolean) => void;
  setSoundVolume: (v: number) => void;
  setCrtEnabled: (v: boolean) => void;
  setWallpaperId: (id: WallpaperId) => void;
  setThemeId: (id: ThemeId) => void;
  cycleWallpaper: () => void;
  setShowFinaleModal: (v: boolean) => void;
  setActivePuzzleId: (id: string) => void;
  isPuzzleUnlocked: (puzzle: PuzzleDef) => boolean;
  openApp: (appId: AppId, payload?: WindowState['payload']) => void;
  focusWindow: (id: string) => void;
  closeWindow: (id: string) => void;
  minimizeWindow: (id: string) => void;
  maximizeWindow: (id: string) => void;
  snapWindow: (id: string, side: 'left' | 'right') => void;
  updateWindowRect: (id: string, rect: Partial<Pick<WindowState, 'x' | 'y' | 'w' | 'h'>>) => void;
  updateVfs: (nextVfs: VfsMap) => void;
  updateNetwork: (updater: (prev: NetworkTopology) => NetworkTopology) => void;
  submitFlag: (puzzleId: string, flagInput: string) => { ok: boolean; message: string };
  evaluateSqlSubmission: (userSql: string) => Promise<string[]>;
  revealNextHint: (puzzleId: string) => void;
  dismissToast: (id: string) => void;
  pushToast: (toast: Omit<ToastItem, 'id'>) => void;
  resetPuzzleData: (puzzleId: string) => Promise<void>;
  resetCampaign: () => Promise<void>;
  case01EndingChoice: Case01EndingChoice | null;
  chooseCase01Ending: (choice: Case01EndingChoice) => void;
  authConfigured: boolean;
  authUser: AuthUser | null;
  profile: CloudProfile | null;
  needsDisplayName: boolean;
  syncStatus: SyncStatus;
  syncMessage: string | null;
  lastSyncedAt: string | null;
  accountModalOpen: boolean;
  setAccountModalOpen: (v: boolean) => void;
  passwordResetToken: string | null;
  clearPasswordResetToken: () => void;
  guestUploadOffer: GuestUploadOffer | null;
  saveConflicts: SaveConflictEntry[];
  signInAccount: (email: string, password: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  signUpAccount: (
    email: string,
    password: string,
    displayName: string
  ) => Promise<{ ok: true; needsDisplayName?: boolean } | { ok: false; error: string }>;
  signOutAccount: () => Promise<void>;
  saveDisplayName: (displayName: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  sendPasswordReset: (email: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  confirmPasswordReset: (
    newPassword: string,
    token: string
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  deleteMyAccount: (password: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  respondGuestUploadOffer: (uploadGuest: boolean) => Promise<void>;
  resolveSaveConflict: (campaignId: string, choice: 'local' | 'cloud') => Promise<void>;
  resolveAllSaveConflicts: (choice: 'local' | 'cloud') => Promise<void>;
  syncNow: () => Promise<void>;
}

const TraceOSContext = createContext<TraceOSContextValue | null>(null);

const APP_TITLES: Record<AppId, string> = {
  term: 'TermSH — analyst@maren-x1',
  hex: 'HexPeek — Binary & Header Inspector',
  sql: 'QueryBench — SQLite Workbench',
  net: 'NetOps — Network & PCAP Diagnostics',
  board: 'CaseBoard — Incident Timeline',
  manual: 'FieldManual — Engineering Reference',
  tracker: 'CaseTracker — Case Dossier',
};

const APP_SHORT_NAMES: Record<AppId, string> = {
  term: 'TermSH',
  hex: 'HexPeek',
  sql: 'QueryBench',
  net: 'NetOps',
  board: 'CaseBoard',
  manual: 'FieldManual',
  tracker: 'CaseTracker',
};

const APP_DEFAULT_SIZES: Record<AppId, { w: number; h: number }> = {
  term: { w: 760, h: 580 },
  hex: { w: 1080, h: 640 },
  sql: { w: 980, h: 620 },
  net: { w: 1080, h: 660 },
  board: { w: 1050, h: 680 },
  manual: { w: 860, h: 600 },
  tracker: { w: 510, h: 690 },
};

function readInitialCampaignId(): string {
  try {
    const raw = localStorage.getItem(ACTIVE_CAMPAIGN_KEY) || 'campaign-01';
    return getCampaignById(raw).campaignId;
  } catch {
    return getCampaignById('campaign-01').campaignId;
  }
}

function readInitialResetToken(): string | null {
  try {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const token = params.get('token');
    return token && token.trim().length > 0 ? token.trim() : null;
  } catch {
    return null;
  }
}

export function TraceOSProvider({ children }: { children: React.ReactNode }) {
  const [activeCampaignId, setActiveCampaignId] = useState<string>(readInitialCampaignId);
  const campaign = useMemo(() => getCampaignById(activeCampaignId), [activeCampaignId]);

  const initial = useMemo(() => loadCampaignState(campaign), [campaign.campaignId]);
  const [vfs, setVfs] = useState<VfsMap>(initial.vfs);
  const [network, setNetwork] = useState<NetworkTopology>(initial.network);
  const [solvedIds, setSolvedIds] = useState<string[]>(initial.solvedIds);
  const [hintsRevealed, setHintsRevealed] = useState<Record<string, number>>(initial.hintsRevealed);
  const [seenAlertIds, setSeenAlertIds] = useState<string[]>(initial.seenAlertIds);
  const [activeCommsAlert, setActiveCommsAlert] = useState<CommsAlertDef | null>(null);
  const [commsLog, setCommsLog] = useState<CommsAlertDef[]>(initial.commsLog);
  const [unlockedApps, setUnlockedApps] = useState<AppId[]>(initial.unlockedApps);
  const [onboardingSkipped, setOnboardingSkipped] = useState<boolean>(initial.onboardingSkipped);
  const [triggeredEventIds, setTriggeredEventIds] = useState<string[]>(initial.triggeredEventIds);
  const [processes, setProcesses] = useState<SimProcess[]>(initial.processes);
  const [terminalBroadcasts, setTerminalBroadcasts] = useState<TerminalBroadcast[]>(
    initial.terminalBroadcasts
  );
  const [campaignResetNonce, setCampaignResetNonce] = useState<number>(0);
  const [windows, setWindows] = useState<WindowState[]>(initial.windows);
  const [activeWindowId, setActiveWindowId] = useState<string | null>(
    initial.windows[initial.windows.length - 1]?.id || null
  );
  const [activePuzzleId, setActivePuzzleId] = useState<string>(initial.activePuzzleId);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [showFinaleModal, setShowFinaleModal] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(initial.soundEnabled);
  const [soundVolume, setSoundVolume] = useState<number>(initial.soundVolume);
  const [crtEnabled, setCrtEnabled] = useState<boolean>(initial.crtEnabled);
  const [wallpaperId, setWallpaperId] = useState<WallpaperId>(initial.wallpaperId);
  const [themeId, setThemeIdState] = useState<ThemeId>(readStoredThemeId);
  const [case01EndingChoice, setCase01EndingChoice] = useState<Case01EndingChoice | null>(
    readStoredCase01Ending
  );

  // Optional Neon Better Auth + cloud sync state (Guest Mode is default)
  const authConfigured = isCloudAuthConfigured();
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<CloudProfile | null>(null);
  const [needsDisplayName, setNeedsDisplayName] = useState<boolean>(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('guest');
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(
    () => readCloudSyncMeta().lastSyncedAt || null
  );
  const [passwordResetToken, setPasswordResetToken] = useState<string | null>(readInitialResetToken);
  const [accountModalOpen, setAccountModalOpen] = useState<boolean>(() =>
    Boolean(readInitialResetToken())
  );
  const [guestUploadOffer, setGuestUploadOffer] = useState<GuestUploadOffer | null>(null);
  const [saveConflicts, setSaveConflicts] = useState<SaveConflictEntry[]>([]);

  // Refs prevent stale closures inside async delayed scripted events
  const campaignRef = useRef(campaign);
  campaignRef.current = campaign;
  const vfsRef = useRef(vfs);
  vfsRef.current = vfs;
  const networkRef = useRef(network);
  networkRef.current = network;
  const solvedIdsRef = useRef(solvedIds);
  solvedIdsRef.current = solvedIds;
  const hintsRevealedRef = useRef(hintsRevealed);
  hintsRevealedRef.current = hintsRevealed;
  const seenAlertIdsRef = useRef(seenAlertIds);
  seenAlertIdsRef.current = seenAlertIds;
  const windowsRef = useRef(windows);
  windowsRef.current = windows;
  const activePuzzleIdRef = useRef(activePuzzleId);
  activePuzzleIdRef.current = activePuzzleId;
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const soundVolumeRef = useRef(soundVolume);
  soundVolumeRef.current = soundVolume;
  const crtEnabledRef = useRef(crtEnabled);
  crtEnabledRef.current = crtEnabled;
  const wallpaperIdRef = useRef(wallpaperId);
  wallpaperIdRef.current = wallpaperId;
  const case01EndingChoiceRef = useRef(case01EndingChoice);
  case01EndingChoiceRef.current = case01EndingChoice;
  const unlockedAppsRef = useRef(unlockedApps);
  unlockedAppsRef.current = unlockedApps;
  const onboardingSkippedRef = useRef(onboardingSkipped);
  onboardingSkippedRef.current = onboardingSkipped;
  const processesRef = useRef(processes);
  processesRef.current = processes;
  const triggeredEventIdsRef = useRef(triggeredEventIds);
  triggeredEventIdsRef.current = triggeredEventIds;
  const commsLogRef = useRef(commsLog);
  commsLogRef.current = commsLog;
  const terminalBroadcastsRef = useRef(terminalBroadcasts);
  terminalBroadcastsRef.current = terminalBroadcasts;
  const pendingEventIdsRef = useRef<Set<string>>(new Set());
  const eventTimersRef = useRef<number[]>([]);

  const authUserRef = useRef(authUser);
  authUserRef.current = authUser;
  const needsDisplayNameRef = useRef(needsDisplayName);
  needsDisplayNameRef.current = needsDisplayName;
  const guestUploadOfferRef = useRef(guestUploadOffer);
  guestUploadOfferRef.current = guestUploadOffer;
  const saveConflictsRef = useRef(saveConflicts);
  saveConflictsRef.current = saveConflicts;
  const suppressNextAutoSyncRef = useRef<boolean>(false);
  const syncCooldownUntilRef = useRef<number>(0);
  const hasMountedPersistRef = useRef<boolean>(false);

  const clearPasswordResetToken = useCallback(() => {
    setPasswordResetToken(null);
    try {
      if (typeof window !== 'undefined' && window.location.search.includes('token=')) {
        const url = new URL(window.location.href);
        url.searchParams.delete('token');
        url.searchParams.delete('mode');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      }
    } catch {
      // ignore URL cleanup errors
    }
  }, []);

  const clearEventTimers = useCallback(() => {
    for (const id of eventTimersRef.current) {
      window.clearTimeout(id);
    }
    eventTimersRef.current = [];
    pendingEventIdsRef.current.clear();
  }, []);

  useEffect(() => {
    return () => clearEventTimers();
  }, [clearEventTimers]);

  const cycleWallpaper = useCallback(() => {
    playUiBlip();
    setWallpaperId((prev) => {
      const idx = WALLPAPERS.findIndex((w) => w.id === prev);
      const next = WALLPAPERS[(idx + 1) % WALLPAPERS.length];
      return next.id;
    });
  }, []);

  const setThemeId = useCallback((nextId: ThemeId) => {
    const def = getThemeDefinition(nextId);
    if (!def.implemented) return;
    playUiBlip();
    setThemeIdState(def.id);
    writeStoredThemeId(def.id);
    applyThemeToDocument(def.id);
  }, []);

  useEffect(() => {
    applyThemeToDocument(themeId);
    writeStoredThemeId(themeId);
  }, [themeId]);

  useEffect(() => {
    setGlobalSoundEnabled(soundEnabled);
  }, [soundEnabled]);

  useEffect(() => {
    setGlobalSoundVolume(soundVolume);
  }, [soundVolume]);

  useEffect(() => {
    const onResize = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setWindows((prev) => prev.map((w) => clampWindowRect(w, vw, vh)));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const pushToast = useCallback((toast: Omit<ToastItem, 'id'>) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const dismissCommsAlert = useCallback(() => {
    setActiveCommsAlert(null);
  }, []);

  const commitSingleEvent = useCallback(
    (ev: ScriptedEventDef) => {
      pendingEventIdsRef.current.delete(ev.id);
      if (triggeredEventIdsRef.current.includes(ev.id)) return;

      const curCampaign = campaignRef.current;
      const out = applyScriptedEvent(
        curCampaign,
        {
          vfs: vfsRef.current,
          unlockedApps: unlockedAppsRef.current,
          processes: processesRef.current,
        },
        ev
      );

      const nextTriggered = [...triggeredEventIdsRef.current, ev.id];
      triggeredEventIdsRef.current = nextTriggered;
      setTriggeredEventIds(nextTriggered);

      if (out.vfs !== vfsRef.current) {
        vfsRef.current = out.vfs;
        setVfs(out.vfs);
      }

      if (onboardingSkippedRef.current) {
        unlockedAppsRef.current = [...ALL_APP_IDS];
        setUnlockedApps([...ALL_APP_IDS]);
      } else {
        unlockedAppsRef.current = out.unlockedApps;
        setUnlockedApps(out.unlockedApps);
      }

      processesRef.current = out.processes;
      setProcesses(out.processes);

      if (out.terminalBroadcasts.length > 0) {
        const nextBroadcasts = [...terminalBroadcastsRef.current, ...out.terminalBroadcasts];
        terminalBroadcastsRef.current = nextBroadcasts;
        setTerminalBroadcasts(nextBroadcasts);
      }

      for (const t of out.toasts) {
        pushToast(t);
        if (t.tone === 'error') playAlertThud();
      }

      if (out.commsMessages.length > 0) {
        const merged = [...commsLogRef.current];
        for (const msg of out.commsMessages) {
          if (!merged.some((m) => m.id === msg.id)) {
            merged.push(msg);
          }
        }
        commsLogRef.current = merged;
        setCommsLog(merged);
        const latest = out.commsMessages[out.commsMessages.length - 1];
        setActiveCommsAlert(latest);
        window.setTimeout(() => playRadioChirp(), 160);
      }
    },
    [pushToast]
  );

  const dispatchScriptedTrigger = useCallback(
    (trigger: ScriptedEventTrigger) => {
      const curCampaign = campaignRef.current;
      const excluded = [
        ...triggeredEventIdsRef.current,
        ...Array.from(pendingEventIdsRef.current),
      ];
      const matches = resolveMatchingEvents(curCampaign.events, trigger, excluded);
      for (const ev of matches) {
        pendingEventIdsRef.current.add(ev.id);
        const delay = ev.delayMs ?? 0;
        if (delay <= 0) {
          commitSingleEvent(ev);
        } else {
          const timerId = window.setTimeout(() => {
            eventTimersRef.current = eventTimersRef.current.filter((t) => t !== timerId);
            commitSingleEvent(ev);
          }, delay);
          eventTimersRef.current.push(timerId);
        }
      }
    },
    [commitSingleEvent]
  );

  // Trigger campaign_start, recover interrupted delayed events, and dispatch Case 02 branch comms
  useEffect(() => {
    dispatchScriptedTrigger({ type: 'campaign_start' });
    const missed = getMissedEventTriggers(
      campaign,
      solvedIdsRef.current,
      triggeredEventIdsRef.current,
      processesRef.current
    );
    for (const trigger of missed) {
      dispatchScriptedTrigger(trigger);
    }

    const activeC1Choice = case01EndingChoiceRef.current;
    if (campaign.campaignId === 'campaign-02' && activeC1Choice) {
      const branchAlert = CASE01_ENDINGS[activeC1Choice].case02OpeningCommsAlert;
      if (
        !seenAlertIdsRef.current.includes(branchAlert.id) &&
        !commsLogRef.current.some((m) => m.id === branchAlert.id)
      ) {
        const timerId = window.setTimeout(() => {
          eventTimersRef.current = eventTimersRef.current.filter((t) => t !== timerId);
          if (campaignRef.current.campaignId !== 'campaign-02') return;
          if (
            seenAlertIdsRef.current.includes(branchAlert.id) ||
            commsLogRef.current.some((m) => m.id === branchAlert.id)
          ) {
            return;
          }
          const nextSeen = [...seenAlertIdsRef.current, branchAlert.id];
          seenAlertIdsRef.current = nextSeen;
          setSeenAlertIds(nextSeen);
          const nextLog = [...commsLogRef.current, branchAlert];
          commsLogRef.current = nextLog;
          setCommsLog(nextLog);
          setActiveCommsAlert(branchAlert);
          playRadioChirp();
        }, 220);
        eventTimersRef.current.push(timerId);
      }
    }

    return () => clearEventTimers();
  }, [campaign, dispatchScriptedTrigger, clearEventTimers]);

  const switchCampaign = useCallback(
    (nextCampaignId: string) => {
      const target = getCampaignById(nextCampaignId);
      if (target.campaignId === activeCampaignId) return;
      clearEventTimers();
      try {
        // Synchronously flush outgoing campaign state before overwriting refs/state
        const prevCampaign = campaignRef.current;
        const activeC1Choice = case01EndingChoiceRef.current;
        const { deltas, deletedBasePaths } = computeVfsDeltas(
          prevCampaign,
          vfsRef.current,
          activeC1Choice
        );
        const outgoingPayload: PersistedSave = {
          version: 1,
          solvedIds: solvedIdsRef.current,
          hintsRevealed: hintsRevealedRef.current,
          seenAlertIds: seenAlertIdsRef.current,
          vfsDeltas: deltas,
          deletedBasePaths: deletedBasePaths.length > 0 ? deletedBasePaths : undefined,
          networkNodes: networkRef.current.nodes,
          windows: windowsRef.current,
          activePuzzleId: activePuzzleIdRef.current,
          soundEnabled: soundEnabledRef.current,
          soundVolume: soundVolumeRef.current,
          crtEnabled: crtEnabledRef.current,
          wallpaperId: wallpaperIdRef.current,
          unlockedApps: unlockedAppsRef.current,
          onboardingSkipped: onboardingSkippedRef.current,
          triggeredEventIds: triggeredEventIdsRef.current,
          commsLog: commsLogRef.current,
          processes: processesRef.current,
          terminalBroadcasts: terminalBroadcastsRef.current,
          case01EndingChoice:
            prevCampaign.campaignId === 'helios-01'
              ? (activeC1Choice ?? undefined)
              : undefined,
        };
        localStorage.setItem(getSaveKey(prevCampaign.campaignId), JSON.stringify(outgoingPayload));
        localStorage.setItem(ACTIVE_CAMPAIGN_KEY, target.campaignId);
      } catch {
        // ignore
      }
      const loaded = loadCampaignState(target, case01EndingChoiceRef.current);
      campaignRef.current = target;
      vfsRef.current = loaded.vfs;
      networkRef.current = loaded.network;
      solvedIdsRef.current = loaded.solvedIds;
      seenAlertIdsRef.current = loaded.seenAlertIds;
      unlockedAppsRef.current = loaded.unlockedApps;
      onboardingSkippedRef.current = loaded.onboardingSkipped;
      processesRef.current = loaded.processes;
      triggeredEventIdsRef.current = loaded.triggeredEventIds;
      commsLogRef.current = loaded.commsLog;
      terminalBroadcastsRef.current = loaded.terminalBroadcasts;
      hintsRevealedRef.current = loaded.hintsRevealed;
      activePuzzleIdRef.current = loaded.activePuzzleId;
      windowsRef.current = loaded.windows;

      setActiveCampaignId(target.campaignId);
      setVfs(loaded.vfs);
      setNetwork(loaded.network);
      setSolvedIds(loaded.solvedIds);
      setHintsRevealed(loaded.hintsRevealed);
      setSeenAlertIds(loaded.seenAlertIds);
      setActiveCommsAlert(null);
      setCommsLog(loaded.commsLog);
      setUnlockedApps(loaded.unlockedApps);
      setOnboardingSkipped(loaded.onboardingSkipped);
      setTriggeredEventIds(loaded.triggeredEventIds);
      setProcesses(loaded.processes);
      setTerminalBroadcasts(loaded.terminalBroadcasts);
      setWindows(loaded.windows);
      setActiveWindowId(loaded.windows[loaded.windows.length - 1]?.id || null);
      setActivePuzzleId(loaded.activePuzzleId);
      setShowFinaleModal(false);
      playUiBlip();
      pushToast({
        title: `Switched to ${target.title || target.campaignId}`,
        detail: target.subtitle || 'Case workspace mounted.',
        tone: 'info',
      });
    },
    [activeCampaignId, clearEventTimers, pushToast]
  );

  const buildCurrentSaveFromRefs = useCallback((): PersistedSave => {
    const curCampaign = campaignRef.current;
    const activeC1Choice = case01EndingChoiceRef.current;
    const { deltas, deletedBasePaths } = computeVfsDeltas(
      curCampaign,
      vfsRef.current,
      activeC1Choice
    );
    return {
      version: 1,
      solvedIds: solvedIdsRef.current,
      hintsRevealed: hintsRevealedRef.current,
      seenAlertIds: seenAlertIdsRef.current,
      vfsDeltas: deltas,
      deletedBasePaths: deletedBasePaths.length > 0 ? deletedBasePaths : undefined,
      networkNodes: networkRef.current.nodes,
      windows: windowsRef.current,
      activePuzzleId: activePuzzleIdRef.current,
      soundEnabled: soundEnabledRef.current,
      soundVolume: soundVolumeRef.current,
      crtEnabled: crtEnabledRef.current,
      wallpaperId: wallpaperIdRef.current,
      unlockedApps: unlockedAppsRef.current,
      onboardingSkipped: onboardingSkippedRef.current,
      triggeredEventIds: triggeredEventIdsRef.current,
      commsLog: commsLogRef.current,
      processes: processesRef.current,
      terminalBroadcasts: terminalBroadcastsRef.current,
      case01EndingChoice:
        curCampaign.campaignId === 'helios-01'
          ? (activeC1Choice ?? undefined)
          : undefined,
    };
  }, []);

  const applyPersistedSaveLive = useCallback(
    (targetCampaignId: string, save: PersistedSave) => {
      writeStoredSave(targetCampaignId, save);
      if (targetCampaignId === 'helios-01') {
        const syncedChoice = save.case01EndingChoice ?? null;
        case01EndingChoiceRef.current = syncedChoice;
        setCase01EndingChoice(syncedChoice);
        writeStoredCase01Ending(syncedChoice);
      }
      if (targetCampaignId !== campaignRef.current.campaignId) {
        if (targetCampaignId === 'helios-01' && campaignRef.current.campaignId === 'campaign-02') {
          const updatedSeed = applyCase01ChoiceToCampaignSeed(
            campaignRef.current,
            save.case01EndingChoice ?? null
          );
          const refreshed = hydrateVfs(updatedSeed);
          const nextVfs = { ...vfsRef.current };
          for (const key of ['/home/maren/README_IF_MISSING.txt', '/home/maren/case01_outcome.txt']) {
            if (refreshed[key]) {
              nextVfs[key] = refreshed[key];
            } else {
              delete nextVfs[key];
            }
          }
          vfsRef.current = nextVfs;
          setVfs(nextVfs);
        }
        return;
      }

      clearEventTimers();
      suppressNextAutoSyncRef.current = true;
      const hydrated = hydrateStateFromPersisted(
        campaignRef.current,
        save,
        targetCampaignId === 'helios-01'
          ? (save.case01EndingChoice ?? null)
          : case01EndingChoiceRef.current
      );

      vfsRef.current = hydrated.vfs;
      networkRef.current = hydrated.network;
      solvedIdsRef.current = hydrated.solvedIds;
      seenAlertIdsRef.current = hydrated.seenAlertIds;
      unlockedAppsRef.current = hydrated.unlockedApps;
      onboardingSkippedRef.current = hydrated.onboardingSkipped;
      processesRef.current = hydrated.processes;
      triggeredEventIdsRef.current = hydrated.triggeredEventIds;
      commsLogRef.current = hydrated.commsLog;
      terminalBroadcastsRef.current = hydrated.terminalBroadcasts;
      hintsRevealedRef.current = hydrated.hintsRevealed;
      activePuzzleIdRef.current = hydrated.activePuzzleId;
      windowsRef.current = hydrated.windows;

      setVfs(hydrated.vfs);
      setNetwork(hydrated.network);
      setSolvedIds(hydrated.solvedIds);
      setHintsRevealed(hydrated.hintsRevealed);
      setSeenAlertIds(hydrated.seenAlertIds);
      setActiveCommsAlert(null);
      setCommsLog(hydrated.commsLog);
      setUnlockedApps(hydrated.unlockedApps);
      setOnboardingSkipped(hydrated.onboardingSkipped);
      setTriggeredEventIds(hydrated.triggeredEventIds);
      setProcesses(hydrated.processes);
      setTerminalBroadcasts(hydrated.terminalBroadcasts);
      setWindows(hydrated.windows);
      setActiveWindowId(hydrated.windows[hydrated.windows.length - 1]?.id || null);
      setActivePuzzleId(hydrated.activePuzzleId);
      setSoundEnabled(hydrated.soundEnabled);
      setSoundVolume(hydrated.soundVolume);
      setCrtEnabled(hydrated.crtEnabled);
      setWallpaperId(hydrated.wallpaperId);
    },
    [clearEventTimers]
  );

  const enqueuePendingCampaign = useCallback((campaignId: string) => {
    const meta = readCloudSyncMeta();
    if (!meta.pendingCampaignIds.includes(campaignId)) {
      meta.pendingCampaignIds.push(campaignId);
      writeCloudSyncMeta(meta);
    }
  }, []);

  const reconcileAccountWithCloud = useCallback(
    async (user: AuthUser, token: string, offerGuestOnFirstLogin: boolean): Promise<void> => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setSyncStatus('offline');
        setSyncMessage('Offline — local progress queued for sync.');
        return;
      }

      setSyncStatus('syncing');

      const profRes = await fetchMyProfile(token);
      if (!profRes.ok) {
        if (profRes.offline) {
          setSyncStatus('offline');
          setSyncMessage(profRes.error);
        } else {
          if (profRes.retryAfterSeconds) {
            syncCooldownUntilRef.current = Date.now() + profRes.retryAfterSeconds * 1000;
          }
          setSyncStatus('error');
          setSyncMessage(profRes.error);
        }
        return;
      }

      if (!profRes.data.profile) {
        setProfile(null);
        setNeedsDisplayName(true);
        setSyncStatus('pending');
        setSyncMessage('Choose a unique display name to finish setting up cloud sync.');
        return;
      }

      setProfile(profRes.data.profile);
      setNeedsDisplayName(false);

      const savesRes = await fetchCloudSaves(token);
      if (!savesRes.ok) {
        if (savesRes.offline) {
          setSyncStatus('offline');
          setSyncMessage(savesRes.error);
        } else {
          if (savesRes.retryAfterSeconds) {
            syncCooldownUntilRef.current = Date.now() + savesRes.retryAfterSeconds * 1000;
          }
          setSyncStatus('error');
          setSyncMessage(savesRes.error);
        }
        return;
      }

      const meta = readCloudSyncMeta();
      if (meta.userId && meta.userId !== user.id) {
        meta.revisions = {};
        meta.pendingCampaignIds = [];
      }
      meta.userId = user.id;
      meta.displayName = profRes.data.profile.displayName;

      const cloudMap = new Map<string, CloudSaveRecord>(
        savesRes.data.saves.map((s) => [s.campaignId, s])
      );

      // Offer guest upload on first login when cloud account has zero saved campaigns
      if (offerGuestOnFirstLogin && cloudMap.size === 0) {
        const guestCampaigns: GuestUploadOffer['campaigns'] = [];
        for (const c of CAMPAIGNS) {
          const localSave =
            c.campaignId === campaignRef.current.campaignId
              ? buildCurrentSaveFromRefs()
              : readStoredSave(c.campaignId);
          if (localSave && hasMeaningfulProgress(localSave)) {
            guestCampaigns.push({
              campaignId: c.campaignId,
              campaignTitle: c.title || c.campaignId,
              save: localSave,
            });
          }
        }
        if (guestCampaigns.length > 0) {
          writeCloudSyncMeta(meta);
          setGuestUploadOffer({ campaigns: guestCampaigns });
          setSyncStatus('pending');
          setSyncMessage('Local guest progress found. Choose whether to upload it to your account.');
          return;
        }
      }

      const conflicts: SaveConflictEntry[] = [];
      const toPush: Array<{
        campaignId: string;
        payload: PersistedSave;
        expectedRevision: number | null;
        force?: boolean;
      }> = [];
      const localSaveByCampaign = new Map<string, PersistedSave>();

      for (const c of CAMPAIGNS) {
        const cloud = cloudMap.get(c.campaignId);
        const local =
          c.campaignId === campaignRef.current.campaignId
            ? buildCurrentSaveFromRefs()
            : readStoredSave(c.campaignId);
        const knownRev = meta.revisions[c.campaignId] ?? null;
        const isPending = meta.pendingCampaignIds.includes(c.campaignId);

        if (!cloud) {
          if (local && hasMeaningfulProgress(local)) {
            localSaveByCampaign.set(c.campaignId, local);
            toPush.push({
              campaignId: c.campaignId,
              payload: local,
              expectedRevision: null,
            });
          } else {
            meta.pendingCampaignIds = meta.pendingCampaignIds.filter((id) => id !== c.campaignId);
          }
          continue;
        }

        if (!local || !hasMeaningfulProgress(local)) {
          applyPersistedSaveLive(c.campaignId, cloud.payload);
          meta.revisions[c.campaignId] = cloud.revision;
          meta.pendingCampaignIds = meta.pendingCampaignIds.filter((id) => id !== c.campaignId);
          continue;
        }

        if (areSavesEquivalent(local, cloud.payload)) {
          meta.revisions[c.campaignId] = cloud.revision;
          meta.pendingCampaignIds = meta.pendingCampaignIds.filter((id) => id !== c.campaignId);
          continue;
        }

        if (isPending && knownRev === cloud.revision) {
          localSaveByCampaign.set(c.campaignId, local);
          toPush.push({
            campaignId: c.campaignId,
            payload: local,
            expectedRevision: cloud.revision,
          });
        } else {
          conflicts.push({
            campaignId: c.campaignId,
            campaignTitle: c.title || c.campaignId,
            localSave: local,
            cloudSave: cloud,
          });
        }
      }

      if (toPush.length > 0) {
        const pushRes = await pushBatchSaves(token, toPush);
        if (pushRes.ok) {
          for (const saved of pushRes.data.saves) {
            meta.revisions[saved.campaignId] = saved.revision;
            meta.pendingCampaignIds = meta.pendingCampaignIds.filter(
              (id) => id !== saved.campaignId
            );
          }
        } else if (pushRes.status === 409 && pushRes.conflicts) {
          for (const item of pushRes.conflicts) {
            const c = getCampaignById(item.campaignId);
            const local = localSaveByCampaign.get(item.campaignId);
            if (local) {
              conflicts.push({
                campaignId: item.campaignId,
                campaignTitle: c.title || item.campaignId,
                localSave: local,
                cloudSave: item.cloudSave,
              });
            }
          }
        } else {
          writeCloudSyncMeta(meta);
          if (pushRes.retryAfterSeconds) {
            syncCooldownUntilRef.current = Date.now() + pushRes.retryAfterSeconds * 1000;
          }
          setSyncStatus(pushRes.offline ? 'offline' : 'error');
          setSyncMessage(pushRes.error);
          return;
        }
      }

      if (conflicts.length > 0) {
        writeCloudSyncMeta(meta);
        setSaveConflicts(conflicts);
        setSyncStatus('conflict');
        setSyncMessage(`${conflicts.length} save conflict(s) require your choice.`);
        return;
      }

      const nowIso = new Date().toISOString();
      meta.lastSyncedAt = nowIso;
      writeCloudSyncMeta(meta);
      setLastSyncedAt(nowIso);
      setSaveConflicts([]);
      setSyncStatus('synced');
      setSyncMessage(null);
    },
    [applyPersistedSaveLive, buildCurrentSaveFromRefs]
  );

  // Restore active Neon Better Auth session on boot and auto-flush pending saves when online
  useEffect(() => {
    let cancelled = false;
    const initAuth = async () => {
      const { user, token, offline } = await getSessionAndToken();
      if (cancelled) return;
      if (!user) {
        setAuthUser(null);
        setProfile(null);
        setNeedsDisplayName(false);
        setSyncStatus('guest');
        return;
      }
      authUserRef.current = user;
      setAuthUser(user);
      if (offline || !token) {
        setSyncStatus(offline ? 'offline' : 'pending');
        setSyncMessage(
          offline
            ? 'Offline — signed-in progress saved locally until reconnected.'
            : 'Session token unavailable — click Sync Now to retry.'
        );
        return;
      }
      await reconcileAccountWithCloud(user, token, false);
    };

    void initAuth();

    const onOnline = async () => {
      if (!authUserRef.current) return;
      const { user, token, offline } = await getSessionAndToken();
      if (offline || !user || !token) return;
      if (
        needsDisplayNameRef.current ||
        guestUploadOfferRef.current ||
        saveConflictsRef.current.length > 0
      ) {
        return;
      }
      await reconcileAccountWithCloud(user, token, false);
    };

    const onOffline = () => {
      if (authUserRef.current) {
        setSyncStatus('offline');
        setSyncMessage('Offline — changes saved locally and queued for sync.');
      }
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      cancelled = true;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [reconcileAccountWithCloud]);

  // Persist delta state per campaign locally + debounced delta sync to Neon Postgres when signed in
  useEffect(() => {
    try {
      const { deltas, deletedBasePaths } = computeVfsDeltas(campaign, vfs, case01EndingChoice);
      const payload: PersistedSave = {
        version: 1,
        solvedIds,
        hintsRevealed,
        seenAlertIds,
        vfsDeltas: deltas,
        deletedBasePaths: deletedBasePaths.length > 0 ? deletedBasePaths : undefined,
        networkNodes: network.nodes,
        windows,
        activePuzzleId,
        soundEnabled,
        soundVolume,
        crtEnabled,
        wallpaperId,
        unlockedApps,
        onboardingSkipped,
        triggeredEventIds,
        commsLog,
        processes,
        terminalBroadcasts,
        case01EndingChoice:
          campaign.campaignId === 'helios-01' ? (case01EndingChoice ?? undefined) : undefined,
      };
      writeStoredSave(campaign.campaignId, payload);

      if (!hasMountedPersistRef.current) {
        hasMountedPersistRef.current = true;
        return;
      }

      if (suppressNextAutoSyncRef.current) {
        suppressNextAutoSyncRef.current = false;
        return;
      }

      if (!authUserRef.current) return;

      enqueuePendingCampaign(campaign.campaignId);

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setSyncStatus('offline');
        setSyncMessage('Offline — progress saved locally and queued for sync.');
        return;
      }

      if (
        needsDisplayNameRef.current ||
        guestUploadOfferRef.current ||
        saveConflictsRef.current.length > 0
      ) {
        return;
      }

      if (Date.now() < syncCooldownUntilRef.current) {
        setSyncStatus('pending');
        return;
      }

      const targetCampaignId = campaign.campaignId;
      const timerId = window.setTimeout(async () => {
        if (!authUserRef.current) return;
        const { user, token, offline } = await getSessionAndToken();
        if (offline || !user || !token) {
          setSyncStatus(offline ? 'offline' : 'pending');
          return;
        }
        const meta = readCloudSyncMeta();
        const expectedRevision = meta.revisions[targetCampaignId] ?? null;
        setSyncStatus('syncing');
        const res = await pushCampaignSave(token, targetCampaignId, payload, expectedRevision, false);
        if (res.ok) {
          const freshMeta = readCloudSyncMeta();
          freshMeta.revisions[targetCampaignId] = res.data.save.revision;
          freshMeta.pendingCampaignIds = freshMeta.pendingCampaignIds.filter(
            (id) => id !== targetCampaignId
          );
          const nowIso = new Date().toISOString();
          freshMeta.lastSyncedAt = nowIso;
          writeCloudSyncMeta(freshMeta);
          setLastSyncedAt(nowIso);
          setSyncStatus('synced');
          setSyncMessage(null);
        } else if (res.status === 409 && res.cloudSave) {
          const targetCamp = getCampaignById(targetCampaignId);
          setSaveConflicts((prev) => {
            const filtered = prev.filter((item) => item.campaignId !== targetCampaignId);
            return [
              ...filtered,
              {
                campaignId: targetCampaignId,
                campaignTitle: targetCamp.title || targetCampaignId,
                localSave: payload,
                cloudSave: res.cloudSave!,
              },
            ];
          });
          setSyncStatus('conflict');
          setSyncMessage('Cloud save diverged — choose which save to keep.');
        } else {
          if (res.retryAfterSeconds) {
            syncCooldownUntilRef.current = Date.now() + res.retryAfterSeconds * 1000;
          }
          setSyncStatus(res.offline ? 'offline' : 'error');
          setSyncMessage(res.error);
        }
      }, 1100);

      return () => window.clearTimeout(timerId);
    } catch {
      // Ignore storage quota issues gracefully
    }
  }, [
    campaign,
    solvedIds,
    hintsRevealed,
    seenAlertIds,
    vfs,
    network,
    windows,
    activePuzzleId,
    soundEnabled,
    soundVolume,
    crtEnabled,
    wallpaperId,
    unlockedApps,
    onboardingSkipped,
    triggeredEventIds,
    commsLog,
    processes,
    terminalBroadcasts,
    case01EndingChoice,
    enqueuePendingCampaign,
  ]);

  const isAppUnlocked = useCallback(
    (appId: AppId) => onboardingSkipped || unlockedApps.includes(appId),
    [onboardingSkipped, unlockedApps]
  );

  const skipOnboarding = useCallback(() => {
    if (onboardingSkippedRef.current) return;
    onboardingSkippedRef.current = true;
    unlockedAppsRef.current = [...ALL_APP_IDS];
    setOnboardingSkipped(true);
    setUnlockedApps([...ALL_APP_IDS]);
    playUiBlip();
    pushToast({
      title: 'Onboarding Skipped — Full Suite Active',
      detail: 'All 7 forensic workstations unlocked on your desktop.',
      tone: 'info',
    });
  }, [pushToast]);

  const killProcess = useCallback(
    (pid: number): boolean => {
      const target = processesRef.current.find((p) => p.pid === pid);
      if (!target || !target.killable) {
        playAlertThud();
        return false;
      }
      const next = processesRef.current.filter((p) => p.pid !== pid);
      processesRef.current = next;
      setProcesses(next);
      playVerifiedChime();
      dispatchScriptedTrigger({ type: 'process_killed', pid });
      return true;
    },
    [dispatchScriptedTrigger]
  );

  const isPuzzleUnlocked = useCallback(
    (puzzle: PuzzleDef) => puzzle.requires.every((req) => solvedIdsRef.current.includes(req)),
    [solvedIds]
  );

  const markSolved = useCallback(
    (newlySolved: PuzzleDef[]) => {
      const fresh = newlySolved.filter((p) => !solvedIdsRef.current.includes(p.id));
      if (fresh.length === 0) return;

      const merged = [...solvedIdsRef.current, ...fresh.map((p) => p.id)];
      solvedIdsRef.current = merged;
      setSolvedIds(merged);

      const nextPending = campaign.puzzles.find((p) => !merged.includes(p.id));
      if (nextPending) setActivePuzzleId(nextPending.id);

      playVerifiedChime();
      const lastPuzzleId = campaign.puzzles[campaign.puzzles.length - 1]?.id;

      for (const p of fresh) {
        pushToast({
          title: `Objective ${p.id} Verified`,
          detail: p.title,
          tone: 'success',
        });

        // Dispatch data-driven scripted events matching this puzzle
        dispatchScriptedTrigger({ type: 'puzzle_solved', puzzleId: p.id });

        // Legacy fallback for campaigns still using commsAlerts (e.g., Case 02)
        const matchingAlert = campaign.commsAlerts?.find((a) => a.triggerPuzzleId === p.id);
        if (matchingAlert && !seenAlertIdsRef.current.includes(matchingAlert.id)) {
          const nextSeen = [...seenAlertIdsRef.current, matchingAlert.id];
          seenAlertIdsRef.current = nextSeen;
          setSeenAlertIds(nextSeen);
          const nextLog = commsLogRef.current.some((m) => m.id === matchingAlert.id)
            ? commsLogRef.current
            : [...commsLogRef.current, matchingAlert];
          commsLogRef.current = nextLog;
          setCommsLog(nextLog);
          setActiveCommsAlert(matchingAlert);
          window.setTimeout(() => playRadioChirp(), 260);
        }

        if (p.id === lastPuzzleId) {
          setShowFinaleModal(true);
        }
      }
    },
    [campaign, pushToast, dispatchScriptedTrigger]
  );

  const evaluateWorldChanges = useCallback(
    (nextVfs: VfsMap, nextNet: NetworkTopology, currentSolved: string[]) => {
      const simulatedSolved = [...currentSolved];
      const newlySolved: PuzzleDef[] = [];
      let changed = true;

      while (changed) {
        changed = false;
        for (const p of campaign.puzzles) {
          if (simulatedSolved.includes(p.id)) continue;
          const unlocked = p.requires.every((r) => simulatedSolved.includes(r));
          if (!unlocked) continue;
          if (
            p.validation.type === 'flag' ||
            p.validation.type === 'sql_result' ||
            p.validation.type === 'sql_uses_index'
          ) {
            continue;
          }
          if (validateWorldRuleSync(p, nextVfs, nextNet)) {
            simulatedSolved.push(p.id);
            newlySolved.push(p);
            changed = true;
          }
        }
      }

      if (newlySolved.length > 0) {
        markSolved(newlySolved);
      }
    },
    [campaign.puzzles, markSolved]
  );

  const updateVfs = useCallback(
    (nextVfs: VfsMap) => {
      vfsRef.current = nextVfs;
      setVfs(nextVfs);
      evaluateWorldChanges(nextVfs, networkRef.current, solvedIdsRef.current);
    },
    [evaluateWorldChanges]
  );

  const updateNetwork = useCallback(
    (updater: (prev: NetworkTopology) => NetworkTopology) => {
      setNetwork((prev) => {
        const next = updater(prev);
        networkRef.current = next;
        window.setTimeout(() => evaluateWorldChanges(vfsRef.current, next, solvedIdsRef.current), 0);
        return next;
      });
    },
    [evaluateWorldChanges]
  );

  const submitFlag = useCallback(
    (puzzleId: string, flagInput: string): { ok: boolean; message: string } => {
      const puzzle = campaign.puzzles.find((p) => p.id === puzzleId);
      if (!puzzle) return { ok: false, message: 'Unknown puzzle ID' };
      if (puzzle.validation.type !== 'flag') {
        return { ok: false, message: 'This objective is verified automatically from live tool state.' };
      }
      if (!isPuzzleUnlocked(puzzle)) {
        return { ok: false, message: 'Complete prerequisite objectives first.' };
      }
      if (validateFlag(puzzle, flagInput)) {
        if (!solvedIdsRef.current.includes(puzzle.id)) {
          markSolved([puzzle]);
        }
        return { ok: true, message: `Verified: ${puzzle.title}` };
      }
      playAlertThud();
      return { ok: false, message: 'Flag mismatch. Check your output and try again.' };
    },
    [campaign.puzzles, isPuzzleUnlocked, markSolved]
  );

  const evaluateSqlSubmission = useCallback(
    async (userSql: string): Promise<string[]> => {
      const newlySolved: PuzzleDef[] = [];
      for (const p of campaign.puzzles) {
        if (p.app !== 'sql' || solvedIdsRef.current.includes(p.id)) continue;
        const unlocked = p.requires.every(
          (r) => solvedIdsRef.current.includes(r) || newlySolved.some((ns) => ns.id === r)
        );
        if (!unlocked) continue;
        const ok = await validateSqlPuzzle(p, campaign, userSql);
        if (ok) newlySolved.push(p);
      }
      if (newlySolved.length > 0) {
        markSolved(newlySolved);
      }
      return newlySolved.map((p) => p.id);
    },
    [campaign, markSolved]
  );

  const revealNextHint = useCallback((puzzleId: string) => {
    setHintsRevealed((prev) => {
      const cur = prev[puzzleId] || 0;
      if (cur >= 3) return prev;
      return { ...prev, [puzzleId]: cur + 1 };
    });
  }, []);

  const focusWindow = useCallback((id: string) => {
    setWindows((prev) => {
      const maxZ = prev.reduce((m, w) => Math.max(m, w.zIndex), 10);
      return prev.map((w) =>
        w.id === id ? { ...w, zIndex: maxZ + 1, minimized: false } : w
      );
    });
    setActiveWindowId(id);
  }, []);

  const openApp = useCallback(
    (appId: AppId, payload?: WindowState['payload']) => {
      if (!onboardingSkippedRef.current && !unlockedAppsRef.current.includes(appId)) {
        playAlertThud();
        const hint =
          campaignRef.current.onboarding?.appUnlockHints?.[appId] ||
          'Complete earlier objectives or click Skip Onboarding in CaseTracker / Apps menu.';
        pushToast({
          title: `${APP_SHORT_NAMES[appId]} Locked During Triage`,
          detail: hint,
          tone: 'info',
        });
        return;
      }

      playUiBlip();
      setWindows((prev) => {
        const maxZ = prev.reduce((m, w) => Math.max(m, w.zIndex), 10);
        const existing = prev.find((w) => w.appId === appId);
        if (existing) {
          setActiveWindowId(existing.id);
          return prev.map((w) =>
            w.id === existing.id
              ? {
                  ...w,
                  minimized: false,
                  zIndex: maxZ + 1,
                  payload: payload ? { ...w.payload, ...payload } : w.payload,
                }
              : w
          );
        }

        const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
        const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
        const def = APP_DEFAULT_SIZES[appId];
        const w = Math.min(def.w, Math.max(360, vw - LEFT_RAIL_W - 16));
        const h = Math.min(def.h, Math.max(260, vh - TOP_PANEL_H - BOTTOM_BAR_H - 16));
        const offset = (prev.length % 5) * 24;
        const newWin: WindowState = {
          id: `win-${appId}-${Date.now()}`,
          appId,
          title: APP_TITLES[appId],
          x: Math.max(LEFT_RAIL_W, Math.min(vw - w - 12, LEFT_RAIL_W + offset)),
          y: Math.max(TOP_PANEL_H + 8, Math.min(vh - h - BOTTOM_BAR_H - 8, TOP_PANEL_H + 10 + offset)),
          w,
          h,
          zIndex: maxZ + 1,
          minimized: false,
          maximized: false,
          payload,
        };
        setActiveWindowId(newWin.id);
        return [...prev, newWin];
      });
    },
    [pushToast]
  );

  const closeWindow = useCallback((id: string) => {
    setWindows((prev) => prev.filter((w) => w.id !== id));
  }, []);

  const minimizeWindow = useCallback((id: string) => {
    setWindows((prev) => prev.map((w) => (w.id === id ? { ...w, minimized: true } : w)));
  }, []);

  const maximizeWindow = useCallback((id: string) => {
    setWindows((prev) =>
      prev.map((w) => (w.id === id ? { ...w, maximized: !w.maximized, minimized: false } : w))
    );
  }, []);

  const snapWindow = useCallback((id: string, side: 'left' | 'right') => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
    const availW = Math.max(360, vw - LEFT_RAIL_W - 14);
    const halfW = Math.max(360, Math.floor((availW - 8) / 2));
    const availH = Math.max(260, vh - TOP_PANEL_H - BOTTOM_BAR_H - 16);
    const x = side === 'left' ? LEFT_RAIL_W : LEFT_RAIL_W + halfW + 8;
    const y = TOP_PANEL_H + 8;
    setWindows((prev) => {
      const maxZ = prev.reduce((m, w) => Math.max(m, w.zIndex), 10);
      return prev.map((w) =>
        w.id === id
          ? { ...w, x, y, w: halfW, h: availH, maximized: false, minimized: false, zIndex: maxZ + 1 }
          : w
      );
    });
    setActiveWindowId(id);
  }, []);

  const updateWindowRect = useCallback(
    (id: string, rect: Partial<Pick<WindowState, 'x' | 'y' | 'w' | 'h'>>) => {
      setWindows((prev) => prev.map((w) => (w.id === id ? { ...w, ...rect } : w)));
    },
    []
  );

  const chooseCase01Ending = useCallback(
    (choice: Case01EndingChoice) => {
      const def = CASE01_ENDINGS[choice];
      case01EndingChoiceRef.current = choice;
      setCase01EndingChoice(choice);
      writeStoredCase01Ending(choice);

      if (campaignRef.current.campaignId === 'helios-01') {
        const nextVfs: VfsMap = {
          ...vfsRef.current,
          '/home/maren/evidence_transmission_receipt.txt': {
            type: 'file',
            perms: '0644',
            owner: 'analyst',
            immutable: false,
            data: utf8ToBytes(def.transmissionReceiptText),
            modifiedAt: new Date().toISOString(),
          },
        };
        updateVfs(nextVfs);
      }

      playVerifiedChime();
      pushToast({
        title: 'Evidence Bundle Dispatched',
        detail: `Sealed transmission sent to ${def.recipientTitle}.`,
        tone: 'success',
      });
    },
    [pushToast, updateVfs]
  );

  const resetPuzzleData = useCallback(
    async (puzzleId: string) => {
      const puzzle = campaign.puzzles.find((p) => p.id === puzzleId);
      if (!puzzle) return;
      const baseVfs = hydrateVfs(
        applyCase01ChoiceToCampaignSeed(campaign, case01EndingChoiceRef.current)
      );
      const dbPath = Object.keys(campaign.databases)[0];
      if (puzzle.app === 'sql' && dbPath) {
        await resetDatabase(dbPath);
      } else if (puzzle.app === 'net') {
        setNetwork(structuredClone(campaign.network));
      } else if (puzzle.id === '2.3') {
        const nextVfs = {
          ...vfsRef.current,
          '/home/maren/badge_photo.png': baseVfs['/home/maren/badge_photo.png'],
        };
        vfsRef.current = nextVfs;
        setVfs(nextVfs);
      } else if (puzzle.id === '1.3') {
        const nextVfs = {
          ...vfsRef.current,
          '/var/spool/quarantine/nightly.sh': baseVfs['/var/spool/quarantine/nightly.sh'],
        };
        vfsRef.current = nextVfs;
        setVfs(nextVfs);
      } else if (puzzle.id === '1.4') {
        const copy = { ...vfsRef.current };
        delete copy['/tmp/attacker.txt'];
        vfsRef.current = copy;
        setVfs(copy);
      }
      pushToast({
        title: `Level ${puzzle.id} Data Reset`,
        detail: 'Target environment restored to clean initial state.',
        tone: 'info',
      });
    },
    [campaign, pushToast]
  );

  const resetCampaign = useCallback(async () => {
    clearEventTimers();
    localStorage.removeItem(getSaveKey(campaign.campaignId));
    if (campaign.campaignId === 'helios-01') {
      localStorage.removeItem('traceos_save_v1');
      case01EndingChoiceRef.current = null;
      setCase01EndingChoice(null);
      writeStoredCase01Ending(null);
    }
    for (const dbPath of Object.keys(campaign.databases)) {
      await resetDatabase(dbPath);
    }

    const freshVfs = hydrateVfs(
      applyCase01ChoiceToCampaignSeed(campaign, case01EndingChoiceRef.current)
    );
    const freshNetwork = structuredClone(campaign.network);
    const freshProcesses = structuredClone(campaign.initialProcesses || []);
    const freshUnlocked = getEffectiveUnlockedApps(campaign, undefined, false, []);

    vfsRef.current = freshVfs;
    networkRef.current = freshNetwork;
    solvedIdsRef.current = [];
    seenAlertIdsRef.current = [];
    unlockedAppsRef.current = freshUnlocked;
    onboardingSkippedRef.current = false;
    processesRef.current = freshProcesses;
    triggeredEventIdsRef.current = [];
    commsLogRef.current = [];
    terminalBroadcastsRef.current = [];
    hintsRevealedRef.current = {};

    setVfs(freshVfs);
    setNetwork(freshNetwork);
    setSolvedIds([]);
    setHintsRevealed({});
    setSeenAlertIds([]);
    setActiveCommsAlert(null);
    setCommsLog([]);
    setUnlockedApps(freshUnlocked);
    setOnboardingSkipped(false);
    setTriggeredEventIds([]);
    setProcesses(freshProcesses);
    setTerminalBroadcasts([]);
    setCampaignResetNonce((n) => n + 1);
    setActivePuzzleId(campaign.puzzles[0]?.id || '1.1');
    setShowFinaleModal(false);
    const defs = getDefaultWindows(campaign);
    setWindows(defs);
    setActiveWindowId(defs[defs.length - 1]?.id || null);

    pushToast({
      title: 'Case Reset',
      detail: `${campaign.title || campaign.campaignId} restored to baseline snapshot.`,
      tone: 'info',
    });

    dispatchScriptedTrigger({ type: 'campaign_start' });
    if (campaign.campaignId === 'campaign-02' && case01EndingChoiceRef.current) {
      const branchAlert = CASE01_ENDINGS[case01EndingChoiceRef.current].case02OpeningCommsAlert;
      const timerId = window.setTimeout(() => {
        eventTimersRef.current = eventTimersRef.current.filter((t) => t !== timerId);
        if (campaignRef.current.campaignId !== 'campaign-02') return;
        if (
          seenAlertIdsRef.current.includes(branchAlert.id) ||
          commsLogRef.current.some((m) => m.id === branchAlert.id)
        ) {
          return;
        }
        const nextSeen = [...seenAlertIdsRef.current, branchAlert.id];
        seenAlertIdsRef.current = nextSeen;
        setSeenAlertIds(nextSeen);
        const nextLog = [...commsLogRef.current, branchAlert];
        commsLogRef.current = nextLog;
        setCommsLog(nextLog);
        setActiveCommsAlert(branchAlert);
        playRadioChirp();
      }, 220);
      eventTimersRef.current.push(timerId);
    }
  }, [campaign, clearEventTimers, dispatchScriptedTrigger, pushToast]);

  const signInAccount = useCallback(
    async (email: string, password: string): Promise<{ ok: true } | { ok: false; error: string }> => {
      const res = await signInWithEmail(email, password);
      if (!res.ok) return res;
      if (!res.user || !res.token) {
        return { ok: false, error: 'Signed in, but failed to retrieve session token.' };
      }
      authUserRef.current = res.user;
      setAuthUser(res.user);
      await reconcileAccountWithCloud(res.user, res.token, true);
      return { ok: true };
    },
    [reconcileAccountWithCloud]
  );

  const signUpAccount = useCallback(
    async (
      email: string,
      password: string,
      displayName: string
    ): Promise<{ ok: true; needsDisplayName?: boolean } | { ok: false; error: string }> => {
      const checkRes = await checkDisplayNameAvailability(displayName);
      if (checkRes.ok && (!checkRes.data.valid || !checkRes.data.available)) {
        return {
          ok: false,
          error: checkRes.data.error || 'That display name is already taken.',
        };
      }

      const res = await signUpWithEmail(email, password, displayName);
      if (!res.ok) return res;
      if (!res.user) {
        return { ok: false, error: 'Account created, but session initialization failed.' };
      }

      authUserRef.current = res.user;
      setAuthUser(res.user);

      if (!res.token) {
        setNeedsDisplayName(true);
        setSyncStatus('pending');
        return { ok: true, needsDisplayName: true };
      }

      const claimRes = await claimDisplayName(displayName, res.token);
      if (!claimRes.ok) {
        setNeedsDisplayName(true);
        setSyncStatus('pending');
        setSyncMessage(claimRes.error);
        return { ok: true, needsDisplayName: true };
      }

      setProfile(claimRes.data.profile);
      setNeedsDisplayName(false);
      await reconcileAccountWithCloud(res.user, res.token, true);
      return { ok: true, needsDisplayName: false };
    },
    [reconcileAccountWithCloud]
  );

  const signOutAccount = useCallback(async () => {
    await signOutAuth();
    authUserRef.current = null;
    setAuthUser(null);
    setProfile(null);
    setNeedsDisplayName(false);
    setGuestUploadOffer(null);
    setSaveConflicts([]);
    clearCloudSyncMeta();
    setSyncStatus('guest');
    setSyncMessage(null);
    setLastSyncedAt(null);
    pushToast({
      title: 'Signed Out — Guest Mode Active',
      detail: 'Progress remains saved locally on this device.',
      tone: 'info',
    });
  }, [pushToast]);

  const saveDisplayName = useCallback(
    async (displayName: string): Promise<{ ok: true } | { ok: false; error: string }> => {
      const { user, token, offline } = await getSessionAndToken();
      if (offline || !user || !token) {
        return {
          ok: false,
          error: offline
            ? 'You are currently offline. Connect to update your unique display name.'
            : 'Session expired. Please sign in again.',
        };
      }

      const claimRes = await claimDisplayName(displayName, token);
      if (!claimRes.ok) {
        return { ok: false, error: claimRes.error };
      }

      setProfile(claimRes.data.profile);
      const wasMissing = needsDisplayNameRef.current;
      setNeedsDisplayName(false);
      const meta = readCloudSyncMeta();
      meta.userId = user.id;
      meta.displayName = claimRes.data.profile.displayName;
      writeCloudSyncMeta(meta);
      void updateAuthDisplayName(claimRes.data.profile.displayName);

      if (wasMissing) {
        await reconcileAccountWithCloud(user, token, true);
      }

      return { ok: true };
    },
    [reconcileAccountWithCloud]
  );

  const sendPasswordReset = useCallback(
    async (email: string): Promise<{ ok: true } | { ok: false; error: string }> => {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      return requestPasswordResetEmail(email, `${origin}/?mode=reset-password`);
    },
    []
  );

  const confirmPasswordReset = useCallback(
    async (newPassword: string, token: string): Promise<{ ok: true } | { ok: false; error: string }> => {
      const res = await resetPasswordWithToken(newPassword, token);
      if (res.ok) {
        clearPasswordResetToken();
        pushToast({
          title: 'Password Updated',
          detail: 'You can now sign in with your new password.',
          tone: 'success',
        });
      }
      return res;
    },
    [clearPasswordResetToken, pushToast]
  );

  const deleteMyAccount = useCallback(
    async (password: string): Promise<{ ok: true } | { ok: false; error: string }> => {
      const email = authUserRef.current?.email;
      if (!email) {
        return { ok: false, error: 'Account email not available in current session.' };
      }

      const res = await deleteAccountComplete(email, password, deleteCloudAccountData);
      if (!res.ok) return res;

      authUserRef.current = null;
      setAuthUser(null);
      setProfile(null);
      setNeedsDisplayName(false);
      setGuestUploadOffer(null);
      setSaveConflicts([]);
      clearCloudSyncMeta();
      setSyncStatus('guest');
      setSyncMessage(null);
      setLastSyncedAt(null);
      setAccountModalOpen(false);
      pushToast({
        title: 'Account Deleted',
        detail: 'Cloud account & saved data removed. Returned to Guest Mode.',
        tone: 'info',
      });
      return { ok: true };
    },
    [pushToast]
  );

  const respondGuestUploadOffer = useCallback(
    async (uploadGuest: boolean) => {
      const offer = guestUploadOfferRef.current;
      setGuestUploadOffer(null);
      if (!offer) return;

      if (!uploadGuest) {
        for (const c of CAMPAIGNS) {
          removeStoredSave(c.campaignId);
        }
        case01EndingChoiceRef.current = null;
        setCase01EndingChoice(null);
        writeStoredCase01Ending(null);
        await resetCampaign();
        setSyncStatus('synced');
        setSyncMessage(null);
        return;
      }

      const { token, offline } = await getSessionAndToken();
      if (offline || !token) {
        for (const item of offer.campaigns) {
          enqueuePendingCampaign(item.campaignId);
        }
        setSyncStatus(offline ? 'offline' : 'pending');
        setSyncMessage('Offline — queued guest progress for upload once back online.');
        return;
      }

      setSyncStatus('syncing');
      const res = await pushBatchSaves(
        token,
        offer.campaigns.map((item) => ({
          campaignId: item.campaignId,
          payload: item.save,
          expectedRevision: null,
          force: true,
        }))
      );

      if (res.ok) {
        const meta = readCloudSyncMeta();
        meta.userId = authUserRef.current?.id || meta.userId;
        for (const saved of res.data.saves) {
          meta.revisions[saved.campaignId] = saved.revision;
          meta.pendingCampaignIds = meta.pendingCampaignIds.filter((id) => id !== saved.campaignId);
        }
        meta.lastSyncedAt = new Date().toISOString();
        writeCloudSyncMeta(meta);
        setLastSyncedAt(meta.lastSyncedAt);
        setSyncStatus('synced');
        setSyncMessage(null);
        pushToast({
          title: 'Guest Progress Uploaded',
          detail: `${res.data.saves.length} campaign save(s) synced to your cloud account.`,
          tone: 'success',
        });
      } else {
        for (const item of offer.campaigns) {
          enqueuePendingCampaign(item.campaignId);
        }
        setSyncStatus(res.offline ? 'offline' : 'error');
        setSyncMessage(res.error);
      }
    },
    [enqueuePendingCampaign, pushToast, resetCampaign]
  );

  const resolveSaveConflict = useCallback(
    async (targetCampaignId: string, choice: 'local' | 'cloud') => {
      const entry = saveConflictsRef.current.find((c) => c.campaignId === targetCampaignId);
      if (!entry) return;

      if (choice === 'cloud') {
        applyPersistedSaveLive(targetCampaignId, entry.cloudSave.payload);
        const meta = readCloudSyncMeta();
        meta.revisions[targetCampaignId] = entry.cloudSave.revision;
        meta.pendingCampaignIds = meta.pendingCampaignIds.filter((id) => id !== targetCampaignId);
        meta.lastSyncedAt = entry.cloudSave.updatedAt;
        writeCloudSyncMeta(meta);
      } else {
        const { token, offline } = await getSessionAndToken();
        if (offline || !token) {
          enqueuePendingCampaign(targetCampaignId);
          setSyncStatus('offline');
          setSyncMessage('Offline — local save retained and queued to overwrite cloud when online.');
          return;
        }
        const res = await pushCampaignSave(
          token,
          targetCampaignId,
          entry.localSave,
          entry.cloudSave.revision,
          true
        );
        if (!res.ok) {
          setSyncStatus(res.offline ? 'offline' : 'error');
          setSyncMessage(res.error);
          return;
        }
        const meta = readCloudSyncMeta();
        meta.revisions[targetCampaignId] = res.data.save.revision;
        meta.pendingCampaignIds = meta.pendingCampaignIds.filter((id) => id !== targetCampaignId);
        meta.lastSyncedAt = res.data.save.updatedAt;
        writeCloudSyncMeta(meta);
        setLastSyncedAt(res.data.save.updatedAt);
      }

      const remaining = saveConflictsRef.current.filter((c) => c.campaignId !== targetCampaignId);
      setSaveConflicts(remaining);
      if (remaining.length === 0) {
        setSyncStatus('synced');
        setSyncMessage(null);
        pushToast({
          title: 'Save Conflict Resolved',
          detail:
            choice === 'cloud'
              ? `Loaded cloud save for ${entry.campaignTitle}.`
              : `Uploaded local progress for ${entry.campaignTitle}.`,
          tone: 'success',
        });
      }
    },
    [applyPersistedSaveLive, enqueuePendingCampaign, pushToast]
  );

  const resolveAllSaveConflicts = useCallback(
    async (choice: 'local' | 'cloud') => {
      const snapshot = [...saveConflictsRef.current];
      for (const item of snapshot) {
        await resolveSaveConflict(item.campaignId, choice);
      }
    },
    [resolveSaveConflict]
  );

  const syncNow = useCallback(async () => {
    if (!authUserRef.current) return;
    const { user, token, offline } = await getSessionAndToken();
    if (offline || !user || !token) {
      enqueuePendingCampaign(campaignRef.current.campaignId);
      setSyncStatus('offline');
      setSyncMessage('Offline — progress saved locally and queued for sync.');
      return;
    }
    enqueuePendingCampaign(campaignRef.current.campaignId);
    await reconcileAccountWithCloud(user, token, false);
  }, [enqueuePendingCampaign, reconcileAccountWithCloud]);

  const value: TraceOSContextValue = {
    campaigns: CAMPAIGNS,
    campaign,
    activeCampaignId,
    switchCampaign,
    vfs,
    network,
    solvedIds,
    hintsRevealed,
    seenAlertIds,
    activeCommsAlert,
    commsLog,
    dismissCommsAlert,
    unlockedApps,
    isAppUnlocked,
    onboardingSkipped,
    skipOnboarding,
    processes,
    killProcess,
    terminalBroadcasts,
    campaignResetNonce,
    windows,
    activeWindowId,
    activePuzzleId,
    toasts,
    showFinaleModal,
    soundEnabled,
    soundVolume,
    crtEnabled,
    wallpaperId,
    themeId,
    setSoundEnabled,
    setSoundVolume,
    setCrtEnabled,
    setWallpaperId,
    setThemeId,
    cycleWallpaper,
    setShowFinaleModal,
    setActivePuzzleId,
    isPuzzleUnlocked,
    openApp,
    focusWindow,
    closeWindow,
    minimizeWindow,
    maximizeWindow,
    snapWindow,
    updateWindowRect,
    updateVfs,
    updateNetwork,
    submitFlag,
    evaluateSqlSubmission,
    revealNextHint,
    dismissToast,
    pushToast,
    resetPuzzleData,
    resetCampaign,
    case01EndingChoice,
    chooseCase01Ending,
    authConfigured,
    authUser,
    profile,
    needsDisplayName,
    syncStatus,
    syncMessage,
    lastSyncedAt,
    accountModalOpen,
    setAccountModalOpen,
    passwordResetToken,
    clearPasswordResetToken,
    guestUploadOffer,
    saveConflicts,
    signInAccount,
    signUpAccount,
    signOutAccount,
    saveDisplayName,
    sendPasswordReset,
    confirmPasswordReset,
    deleteMyAccount,
    respondGuestUploadOffer,
    resolveSaveConflict,
    resolveAllSaveConflicts,
    syncNow,
  };

  return <TraceOSContext.Provider value={value}>{children}</TraceOSContext.Provider>;
}

export function useTraceOS(): TraceOSContextValue {
  const ctx = useContext(TraceOSContext);
  if (!ctx) throw new Error('useTraceOS must be used inside TraceOSProvider');
  return ctx;
}
