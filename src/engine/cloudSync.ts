import type { PersistedSave } from './saveTypes';

export interface CloudProfile {
  userId: string;
  displayName: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CloudSaveRecord {
  campaignId: string;
  payload: PersistedSave;
  solvedCount: number;
  revision: number;
  updatedAt: string;
}

export interface SaveConflictEntry {
  campaignId: string;
  campaignTitle: string;
  localSave: PersistedSave;
  cloudSave: CloudSaveRecord;
}

export interface CloudSyncMeta {
  userId: string | null;
  displayName?: string | null;
  revisions: Record<string, number>;
  pendingCampaignIds: string[];
  lastSyncedAt: string | null;
}

export type CloudApiResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: string;
      status?: number;
      offline?: boolean;
      retryAfterSeconds?: number;
      cloudSave?: CloudSaveRecord;
      conflicts?: Array<{ campaignId: string; cloudSave: CloudSaveRecord }>;
    };

const CLOUD_SYNC_META_KEY = 'traceos_cloud_sync_meta_v1';

let testFetchFn: typeof fetch | null = null;

export function setSyncFetchForTests(fn: typeof fetch | null): void {
  testFetchFn = fn;
}

function getFetch(): typeof fetch {
  return testFetchFn || globalThis.fetch.bind(globalThis);
}

export function readCloudSyncMeta(): CloudSyncMeta {
  try {
    const raw = localStorage.getItem(CLOUD_SYNC_META_KEY);
    if (!raw) {
      return { userId: null, revisions: {}, pendingCampaignIds: [], lastSyncedAt: null };
    }
    const parsed = JSON.parse(raw) as Partial<CloudSyncMeta>;
    return {
      userId: typeof parsed.userId === 'string' ? parsed.userId : null,
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName : null,
      revisions: parsed.revisions && typeof parsed.revisions === 'object' ? parsed.revisions : {},
      pendingCampaignIds: Array.isArray(parsed.pendingCampaignIds)
        ? parsed.pendingCampaignIds.filter((id): id is string => typeof id === 'string')
        : [],
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
    };
  } catch {
    return { userId: null, revisions: {}, pendingCampaignIds: [], lastSyncedAt: null };
  }
}

export function writeCloudSyncMeta(meta: CloudSyncMeta): void {
  try {
    localStorage.setItem(CLOUD_SYNC_META_KEY, JSON.stringify(meta));
  } catch {
    // ignore quota errors gracefully
  }
}

export function clearCloudSyncMeta(): void {
  try {
    localStorage.removeItem(CLOUD_SYNC_META_KEY);
  } catch {
    // ignore
  }
}

async function requestJson<T>(
  url: string,
  init: RequestInit & { token?: string }
): Promise<CloudApiResult<T>> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      offline: true,
      error: 'Offline — progress saved locally and queued for sync.',
    };
  }

  const headers = new Headers(init.headers);
  if (init.token) {
    headers.set('Authorization', `Bearer ${init.token}`);
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  try {
    const res = await getFetch()(url, {
      ...init,
      headers,
    });

    const retryHeader = res.headers.get('Retry-After');
    const retryAfterSeconds = retryHeader ? Math.max(1, Number(retryHeader) || 1) : undefined;

    let body: Record<string, unknown> = {};
    try {
      body = (await res.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }

    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: typeof body.error === 'string' ? body.error : `Request failed (${res.status}).`,
        retryAfterSeconds:
          typeof body.retryAfterSeconds === 'number' ? body.retryAfterSeconds : retryAfterSeconds,
        cloudSave: body.cloudSave as CloudSaveRecord | undefined,
        conflicts: body.conflicts as
          | Array<{ campaignId: string; cloudSave: CloudSaveRecord }>
          | undefined,
      };
    }

    return { ok: true, data: body as T };
  } catch (err) {
    const isOffline =
      (typeof navigator !== 'undefined' && navigator.onLine === false) ||
      err instanceof TypeError;
    return {
      ok: false,
      offline: isOffline,
      error: isOffline
        ? 'Offline — unable to reach cloud sync server.'
        : err instanceof Error
        ? err.message
        : 'Cloud sync request failed.',
    };
  }
}

export async function checkDisplayNameAvailability(
  displayName: string
): Promise<CloudApiResult<{ valid: boolean; available: boolean; error?: string }>> {
  return requestJson(`/api/profile?check=${encodeURIComponent(displayName.trim())}`, {
    method: 'GET',
  });
}

export async function fetchMyProfile(
  token: string
): Promise<CloudApiResult<{ profile: CloudProfile | null }>> {
  return requestJson('/api/profile', {
    method: 'GET',
    token,
  });
}

export async function claimDisplayName(
  displayName: string,
  token: string
): Promise<CloudApiResult<{ profile: CloudProfile }>> {
  return requestJson('/api/profile', {
    method: 'PUT',
    token,
    body: JSON.stringify({ displayName: displayName.trim() }),
  });
}

export async function fetchCloudSaves(
  token: string
): Promise<CloudApiResult<{ saves: CloudSaveRecord[] }>> {
  return requestJson('/api/saves', {
    method: 'GET',
    token,
  });
}

export async function pushCampaignSave(
  token: string,
  campaignId: string,
  payload: PersistedSave,
  expectedRevision: number | null,
  force = false
): Promise<CloudApiResult<{ save: CloudSaveRecord }>> {
  return requestJson('/api/saves', {
    method: 'PUT',
    token,
    body: JSON.stringify({
      campaignId,
      payload,
      expectedRevision,
      force,
    }),
  });
}

export async function pushBatchSaves(
  token: string,
  items: Array<{
    campaignId: string;
    payload: PersistedSave;
    expectedRevision: number | null;
    force?: boolean;
  }>
): Promise<CloudApiResult<{ saves: CloudSaveRecord[] }>> {
  return requestJson('/api/saves', {
    method: 'POST',
    token,
    body: JSON.stringify({ items }),
  });
}

export async function deleteCloudAccountData(
  token: string
): Promise<CloudApiResult<{ deleted: boolean }>> {
  return requestJson('/api/account', {
    method: 'DELETE',
    token,
  });
}
