const RESERVED_NAMES = new Set([
  'guest',
  'admin',
  'administrator',
  'root',
  'system',
  'analyst',
  'maren',
  'support',
  'moderator',
  'traceos',
  'null',
  'undefined',
]);

export const ALLOWED_CAMPAIGN_IDS = new Set(['helios-01', 'campaign-02']);

export function validateDisplayName(
  raw: unknown
): { ok: true; displayName: string; normalized: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Display name is required.' };
  }
  const trimmed = raw.trim();
  if (trimmed.length < 3 || trimmed.length > 24) {
    return { ok: false, error: 'Display name must be between 3 and 24 characters.' };
  }
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{1,22}[a-zA-Z0-9]$/.test(trimmed)) {
    return {
      ok: false,
      error: 'Use letters, numbers, underscores, or hyphens (start and end with a letter or number).',
    };
  }
  const normalized = trimmed.toLowerCase();
  if (RESERVED_NAMES.has(normalized)) {
    return { ok: false, error: 'That display name is reserved.' };
  }
  return { ok: true, displayName: trimmed, normalized };
}

export function validateCampaignId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return ALLOWED_CAMPAIGN_IDS.has(trimmed) ? trimmed : null;
}

export interface SanitizedPersistedSave {
  version: 1;
  solvedIds: string[];
  hintsRevealed: Record<string, number>;
  seenAlertIds?: string[];
  vfsDeltas: Record<
    string,
    {
      perms: string;
      dataBase64: string;
      modifiedAt: string;
    }
  >;
  deletedBasePaths?: string[];
  networkNodes?: unknown[];
  windows?: unknown[];
  activePuzzleId?: string;
  soundEnabled?: boolean;
  soundVolume?: number;
  crtEnabled?: boolean;
  wallpaperId?: string;
  unlockedApps?: string[];
  onboardingSkipped?: boolean;
  triggeredEventIds?: string[];
  commsLog?: unknown[];
  processes?: unknown[];
  terminalBroadcasts?: unknown[];
  case01EndingChoice?: 'ceo' | 'police' | 'journalist';
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

export function validatePersistedSave(
  raw: unknown
): { ok: true; save: SanitizedPersistedSave; solvedCount: number } | { ok: false; error: string } {
  if (!isPlainRecord(raw)) {
    return { ok: false, error: 'Save payload must be a JSON object.' };
  }
  if (raw.version !== 1) {
    return { ok: false, error: 'Unsupported save payload version.' };
  }
  if (!Array.isArray(raw.solvedIds) || raw.solvedIds.some((id) => typeof id !== 'string')) {
    return { ok: false, error: 'Invalid solvedIds field.' };
  }
  if (!isPlainRecord(raw.hintsRevealed)) {
    return { ok: false, error: 'Invalid hintsRevealed field.' };
  }
  if (!isPlainRecord(raw.vfsDeltas)) {
    return { ok: false, error: 'Invalid vfsDeltas field.' };
  }

  const solvedIds = Array.from(new Set(raw.solvedIds.slice(0, 64)));
  const hintsRevealed: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw.hintsRevealed)) {
    if (typeof k === 'string' && typeof v === 'number' && Number.isFinite(v)) {
      hintsRevealed[k.slice(0, 32)] = Math.max(0, Math.min(10, Math.floor(v)));
    }
  }

  const vfsDeltas: SanitizedPersistedSave['vfsDeltas'] = {};
  const deltaEntries = Object.entries(raw.vfsDeltas);
  if (deltaEntries.length > 250) {
    return { ok: false, error: 'Too many VFS delta entries in save payload.' };
  }
  for (const [path, entry] of deltaEntries) {
    if (
      typeof path !== 'string' ||
      path.length === 0 ||
      path.length > 512 ||
      !isPlainRecord(entry) ||
      typeof entry.perms !== 'string' ||
      typeof entry.dataBase64 !== 'string' ||
      typeof entry.modifiedAt !== 'string'
    ) {
      return { ok: false, error: `Invalid VFS delta entry for ${String(path)}.` };
    }
    vfsDeltas[path] = {
      perms: entry.perms.slice(0, 32),
      dataBase64: entry.dataBase64,
      modifiedAt: entry.modifiedAt.slice(0, 64),
    };
  }

  const sanitized: SanitizedPersistedSave = {
    version: 1,
    solvedIds,
    hintsRevealed,
    vfsDeltas,
  };

  if (Array.isArray(raw.seenAlertIds)) {
    sanitized.seenAlertIds = raw.seenAlertIds
      .filter((x): x is string => typeof x === 'string')
      .slice(0, 100);
  }
  if (Array.isArray(raw.deletedBasePaths)) {
    sanitized.deletedBasePaths = raw.deletedBasePaths
      .filter((x): x is string => typeof x === 'string')
      .slice(0, 250);
  }
  if (Array.isArray(raw.networkNodes)) {
    sanitized.networkNodes = raw.networkNodes.slice(0, 64);
  }
  if (Array.isArray(raw.windows)) {
    sanitized.windows = raw.windows.slice(0, 16);
  }
  if (typeof raw.activePuzzleId === 'string') {
    sanitized.activePuzzleId = raw.activePuzzleId.slice(0, 32);
  }
  if (typeof raw.soundEnabled === 'boolean') {
    sanitized.soundEnabled = raw.soundEnabled;
  }
  if (typeof raw.soundVolume === 'number' && Number.isFinite(raw.soundVolume)) {
    sanitized.soundVolume = Math.max(0, Math.min(1, raw.soundVolume));
  }
  if (typeof raw.crtEnabled === 'boolean') {
    sanitized.crtEnabled = raw.crtEnabled;
  }
  if (typeof raw.wallpaperId === 'string') {
    sanitized.wallpaperId = raw.wallpaperId.slice(0, 32);
  }
  if (Array.isArray(raw.unlockedApps)) {
    sanitized.unlockedApps = raw.unlockedApps
      .filter((x): x is string => typeof x === 'string')
      .slice(0, 16);
  }
  if (typeof raw.onboardingSkipped === 'boolean') {
    sanitized.onboardingSkipped = raw.onboardingSkipped;
  }
  if (Array.isArray(raw.triggeredEventIds)) {
    sanitized.triggeredEventIds = raw.triggeredEventIds
      .filter((x): x is string => typeof x === 'string')
      .slice(0, 100);
  }
  if (Array.isArray(raw.commsLog)) {
    sanitized.commsLog = raw.commsLog.slice(0, 100);
  }
  if (Array.isArray(raw.processes)) {
    sanitized.processes = raw.processes.slice(0, 64);
  }
  if (Array.isArray(raw.terminalBroadcasts)) {
    sanitized.terminalBroadcasts = raw.terminalBroadcasts.slice(0, 100);
  }
  if (
    raw.case01EndingChoice === 'ceo' ||
    raw.case01EndingChoice === 'police' ||
    raw.case01EndingChoice === 'journalist'
  ) {
    sanitized.case01EndingChoice = raw.case01EndingChoice;
  }

  return {
    ok: true,
    save: sanitized,
    solvedCount: solvedIds.length,
  };
}
