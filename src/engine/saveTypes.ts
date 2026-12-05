import type { CommsAlertDef, NetworkTopology, SimProcess } from '../types/campaign';
import type { AppId, WindowState } from '../types/window';
import type { TerminalBroadcast } from './events';

export type WallpaperId =
  | 'kali-grid'
  | 'hex-matrix'
  | 'phosphor-amber'
  | 'emerald-netops'
  | 'obsidian-stealth';

export type Case01EndingChoice = 'ceo' | 'police' | 'journalist';

export const CASE01_ENDING_CHOICES: readonly Case01EndingChoice[] = [
  'ceo',
  'police',
  'journalist',
];

export function isCase01EndingChoice(val: unknown): val is Case01EndingChoice {
  return val === 'ceo' || val === 'police' || val === 'journalist';
}

export interface PersistedSave {
  version: number;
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
  networkNodes?: NetworkTopology['nodes'];
  windows?: WindowState[];
  activePuzzleId?: string;
  soundEnabled?: boolean;
  soundVolume?: number;
  crtEnabled?: boolean;
  wallpaperId?: WallpaperId;
  unlockedApps?: AppId[];
  onboardingSkipped?: boolean;
  triggeredEventIds?: string[];
  commsLog?: CommsAlertDef[];
  processes?: SimProcess[];
  terminalBroadcasts?: TerminalBroadcast[];
  case01EndingChoice?: Case01EndingChoice;
}

const CASE01_ENDING_KEY = 'traceos_c1_ending_v1';

export function getCampaignSaveKey(campaignId: string): string {
  return campaignId === 'campaign-01' ? 'traceos_save_v1' : `traceos_save_v1_${campaignId}`;
}

export function readStoredSave(campaignId: string): PersistedSave | null {
  try {
    let raw = localStorage.getItem(getCampaignSaveKey(campaignId));
    if (!raw && campaignId === 'helios-01') {
      raw = localStorage.getItem('traceos_save_v1');
    }
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedSave;
    if (!parsed || parsed.version !== 1) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeStoredSave(campaignId: string, save: PersistedSave): void {
  try {
    localStorage.setItem(getCampaignSaveKey(campaignId), JSON.stringify(save));
  } catch {
    // ignore storage quota issues gracefully
  }
}

export function removeStoredSave(campaignId: string): void {
  try {
    localStorage.removeItem(getCampaignSaveKey(campaignId));
    if (campaignId === 'helios-01') {
      localStorage.removeItem('traceos_save_v1');
    }
  } catch {
    // ignore
  }
}

export function readStoredCase01Ending(): Case01EndingChoice | null {
  try {
    const direct = localStorage.getItem(CASE01_ENDING_KEY);
    if (isCase01EndingChoice(direct)) return direct;
    const c1Save = readStoredSave('helios-01');
    if (c1Save && isCase01EndingChoice(c1Save.case01EndingChoice)) {
      return c1Save.case01EndingChoice;
    }
    return null;
  } catch {
    return null;
  }
}

export function writeStoredCase01Ending(choice: Case01EndingChoice | null): void {
  try {
    if (choice && isCase01EndingChoice(choice)) {
      localStorage.setItem(CASE01_ENDING_KEY, choice);
    } else {
      localStorage.removeItem(CASE01_ENDING_KEY);
    }
  } catch {
    // ignore
  }
}

export function hasMeaningfulProgress(save: PersistedSave | null): boolean {
  if (!save) return false;
  if (Array.isArray(save.solvedIds) && save.solvedIds.length > 0) return true;
  if (save.vfsDeltas && Object.keys(save.vfsDeltas).length > 0) return true;
  if (Array.isArray(save.deletedBasePaths) && save.deletedBasePaths.length > 0) return true;
  if (save.hintsRevealed && Object.values(save.hintsRevealed).some((n) => n > 0)) return true;
  if (save.onboardingSkipped) return true;
  if (isCase01EndingChoice(save.case01EndingChoice)) return true;
  return false;
}

export function areSavesEquivalent(a: PersistedSave | null, b: PersistedSave | null): boolean {
  if (!a || !b) return false;
  const pickMeaningful = (s: PersistedSave) => ({
    solvedIds: [...(s.solvedIds || [])].sort(),
    hintsRevealed: s.hintsRevealed || {},
    vfsDeltas: s.vfsDeltas || {},
    deletedBasePaths: [...(s.deletedBasePaths || [])].sort(),
    onboardingSkipped: Boolean(s.onboardingSkipped),
    unlockedApps: [...(s.unlockedApps || [])].sort(),
    triggeredEventIds: [...(s.triggeredEventIds || [])].sort(),
    processes: s.processes || [],
    case01EndingChoice: isCase01EndingChoice(s.case01EndingChoice) ? s.case01EndingChoice : null,
  });
  return JSON.stringify(pickMeaningful(a)) === JSON.stringify(pickMeaningful(b));
}
