import type {
  CampaignData,
  CommsAlertDef,
  ScriptedEventDef,
  ScriptedEventTrigger,
  SimProcess,
} from '../types/campaign';
import type { VfsMap } from '../types/vfs';
import type { AppId } from '../types/window';
import { parentDir, utf8ToBytes } from './vfs';

export const ALL_APP_IDS: readonly AppId[] = [
  'term',
  'hex',
  'sql',
  'net',
  'board',
  'manual',
  'tracker',
];

export interface TerminalBroadcast {
  id: string;
  eventId: string;
  text: string;
  tone: 'info' | 'warn' | 'alert';
  createdAt: string;
}

export interface EventToast {
  title: string;
  detail: string;
  tone: 'info' | 'success' | 'error';
}

export interface EventWorldState {
  vfs: VfsMap;
  unlockedApps: AppId[];
  processes: SimProcess[];
}

export interface EventExecutionOutput {
  vfs: VfsMap;
  unlockedApps: AppId[];
  processes: SimProcess[];
  commsMessages: CommsAlertDef[];
  toasts: EventToast[];
  terminalBroadcasts: TerminalBroadcast[];
}

function getProtectedPuzzlePaths(campaign: CampaignData): Set<string> {
  const protectedPaths = new Set<string>(Object.keys(campaign.databases));
  for (const p of campaign.puzzles) {
    const v = p.validation;
    if ('path' in v && typeof v.path === 'string') {
      protectedPaths.add(v.path);
    }
    if ('dbPath' in v && typeof v.dbPath === 'string') {
      protectedPaths.add(v.dbPath);
    }
  }
  return protectedPaths;
}

export function getEffectiveUnlockedApps(
  campaign: CampaignData,
  savedUnlockedApps: AppId[] | undefined,
  onboardingSkipped: boolean,
  solvedIds: string[]
): AppId[] {
  if (onboardingSkipped || !campaign.onboarding) {
    return [...ALL_APP_IDS];
  }

  const unlocked = new Set<AppId>(campaign.onboarding.initialUnlockedApps);
  if (savedUnlockedApps) {
    for (const app of savedUnlockedApps) {
      unlocked.add(app);
    }
  }

  for (const ev of campaign.events || []) {
    if (ev.trigger.type === 'puzzle_solved' && solvedIds.includes(ev.trigger.puzzleId)) {
      for (const act of ev.actions) {
        if (act.type === 'unlock_apps') {
          for (const app of act.apps) unlocked.add(app);
        }
      }
    }
  }

  return ALL_APP_IDS.filter((app) => unlocked.has(app));
}

export function doesTriggerMatch(
  eventTrigger: ScriptedEventTrigger,
  incomingTrigger: ScriptedEventTrigger
): boolean {
  if (eventTrigger.type !== incomingTrigger.type) return false;
  if (eventTrigger.type === 'campaign_start') return true;
  if (eventTrigger.type === 'puzzle_solved' && incomingTrigger.type === 'puzzle_solved') {
    return eventTrigger.puzzleId === incomingTrigger.puzzleId;
  }
  if (eventTrigger.type === 'process_killed' && incomingTrigger.type === 'process_killed') {
    return eventTrigger.pid === incomingTrigger.pid;
  }
  return false;
}

export function resolveMatchingEvents(
  events: ScriptedEventDef[] | undefined,
  trigger: ScriptedEventTrigger,
  alreadyTriggeredIds: string[]
): ScriptedEventDef[] {
  if (!events || events.length === 0) return [];
  const firedSet = new Set(alreadyTriggeredIds);
  return events.filter(
    (ev) => !firedSet.has(ev.id) && doesTriggerMatch(ev.trigger, trigger)
  );
}

/**
 * Recovers scripted events whose trigger already persisted (e.g. puzzle_solved
 * or process_killed) before their delayMs timer finished prior to a page reload.
 */
export function getMissedEventTriggers(
  campaign: CampaignData,
  solvedIds: string[],
  triggeredEventIds: string[],
  processes: SimProcess[]
): ScriptedEventTrigger[] {
  const fired = new Set(triggeredEventIds);
  const missed: ScriptedEventTrigger[] = [];

  for (const ev of campaign.events || []) {
    if (fired.has(ev.id)) continue;
    if (ev.trigger.type === 'puzzle_solved' && solvedIds.includes(ev.trigger.puzzleId)) {
      missed.push({ type: 'puzzle_solved', puzzleId: ev.trigger.puzzleId });
    } else if (ev.trigger.type === 'process_killed') {
      const targetPid = ev.trigger.pid;
      const spawnedByEvent = (campaign.events || []).find((cand) =>
        cand.actions.some(
          (a) => a.type === 'spawn_process' && a.process.pid === targetPid
        )
      );
      const spawnerAlreadyTriggered = !spawnedByEvent || fired.has(spawnedByEvent.id);
      if (spawnerAlreadyTriggered && !processes.some((p) => p.pid === targetPid)) {
        missed.push({ type: 'process_killed', pid: targetPid });
      }
    }
  }

  return missed;
}

export function applyScriptedEvent(
  campaign: CampaignData,
  state: EventWorldState,
  event: ScriptedEventDef
): EventExecutionOutput {
  let nextVfs = state.vfs;
  const unlockedSet = new Set<AppId>(state.unlockedApps);
  let nextProcesses = [...state.processes];
  const commsMessages: CommsAlertDef[] = [];
  const toasts: EventToast[] = [];
  const terminalBroadcasts: TerminalBroadcast[] = [];
  const protectedPaths = getProtectedPuzzlePaths(campaign);
  const nowIso = new Date().toISOString();

  for (const action of event.actions) {
    switch (action.type) {
      case 'unlock_apps': {
        for (const app of action.apps) {
          unlockedSet.add(app);
        }
        break;
      }

      case 'comms_message': {
        commsMessages.push(action.message);
        break;
      }

      case 'toast': {
        toasts.push({
          title: action.title,
          detail: action.detail,
          tone: action.tone,
        });
        break;
      }

      case 'upsert_file': {
        const dir = parentDir(action.path);
        const updated = { ...nextVfs };
        if (!updated[dir]) {
          updated[dir] = {
            type: 'dir',
            perms: '0755',
            owner: 'root',
          };
        }
        const prev = updated[action.path];
        let payloadBytes = utf8ToBytes(action.content);
        if (action.append && prev && prev.type === 'file') {
          const prefix = prev.data;
          const needsNewline =
            prefix.length > 0 && prefix[prefix.length - 1] !== 10 ? utf8ToBytes('\n') : new Uint8Array(0);
          const merged = new Uint8Array(prefix.length + needsNewline.length + payloadBytes.length);
          merged.set(prefix, 0);
          merged.set(needsNewline, prefix.length);
          merged.set(payloadBytes, prefix.length + needsNewline.length);
          payloadBytes = merged;
        }
        updated[action.path] = {
          type: 'file',
          perms: action.perms || (prev && prev.type === 'file' ? prev.perms : '0644'),
          owner: action.owner || (prev && prev.type === 'file' ? prev.owner : 'root'),
          immutable: action.immutable ?? (prev && prev.type === 'file' ? prev.immutable : false),
          data: payloadBytes,
          modifiedAt: nowIso,
        };
        nextVfs = updated;
        break;
      }

      case 'delete_file': {
        if (protectedPaths.has(action.path)) {
          break;
        }
        if (nextVfs[action.path]) {
          const updated = { ...nextVfs };
          delete updated[action.path];
          nextVfs = updated;
        }
        break;
      }

      case 'spawn_process': {
        if (!nextProcesses.some((p) => p.pid === action.process.pid)) {
          nextProcesses = [...nextProcesses, action.process];
        }
        break;
      }

      case 'terminal_broadcast': {
        terminalBroadcasts.push({
          id: `bcast-${event.id}-${terminalBroadcasts.length}`,
          eventId: event.id,
          text: action.text,
          tone: action.tone || 'warn',
          createdAt: nowIso,
        });
        break;
      }
    }
  }

  return {
    vfs: nextVfs,
    unlockedApps: ALL_APP_IDS.filter((app) => unlockedSet.has(app)),
    processes: nextProcesses,
    commsMessages,
    toasts,
    terminalBroadcasts,
  };
}
