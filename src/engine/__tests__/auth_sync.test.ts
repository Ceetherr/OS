import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { generateKeyPair, SignJWT, exportJWK, createLocalJWKSet } from 'jose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GET as profileGET,
  PUT as profilePUT,
} from '../../../api/profile';
import {
  DELETE as savesDELETE,
  GET as savesGET,
  POST as savesPOST,
  PUT as savesPUT,
} from '../../../api/saves';
import { DELETE as accountDELETE } from '../../../api/account';
import { setJwtKeyResolverForTests } from '../../../api/_lib/auth';
import { setSqlExecutorForTests, type SqlRow } from '../../../api/_lib/db';
import { resetMemoryRateLimitsForTests } from '../../../api/_lib/rateLimit';
import { setAuthClientForTests, type AuthClientAdapter } from '../auth';
import { setSyncFetchForTests } from '../cloudSync';
import { TraceOSProvider, useTraceOS, type TraceOSContextValue } from '../store';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// ---- In-Memory Neon Postgres Simulator for Parameterized Tagged SQL Queries ----

interface DbProfileRow {
  user_id: string;
  display_name: string;
  display_name_lower: string;
  created_at: Date;
  updated_at: Date;
}

interface DbSaveRow {
  user_id: string;
  campaign_id: string;
  payload: unknown;
  solved_count: number;
  revision: number;
  updated_at: Date;
}

function createFakeNeonDb() {
  const profiles = new Map<string, DbProfileRow>();
  const saves = new Map<string, DbSaveRow>(); // key = `${user_id}::${campaign_id}`
  const rateLimits = new Map<string, { windowStartMs: number; count: number }>();

  const sql = async (strings: TemplateStringsArray, ...values: unknown[]): Promise<SqlRow[]> => {
    const query = strings.join('?').replace(/\s+/g, ' ').trim();

    // 1. Rate limits upsert
    if (query.includes('INSERT INTO api_rate_limits')) {
      const bucketKey = String(values[0]);
      const windowSeconds = Number(values[1]) || 60;
      const now = Date.now();
      const windowMs = windowSeconds * 1000;
      const prev = rateLimits.get(bucketKey);
      if (!prev || now - prev.windowStartMs >= windowMs) {
        rateLimits.set(bucketKey, { windowStartMs: now, count: 1 });
        return [{ request_count: 1, reset_seconds: windowSeconds }];
      }
      prev.count += 1;
      const resetSeconds = Math.max(1, Math.ceil((prev.windowStartMs + windowMs - now) / 1000));
      return [{ request_count: prev.count, reset_seconds: resetSeconds }];
    }

    // 2. Profile availability check
    if (query.startsWith('SELECT') && query.includes('FROM user_profiles WHERE display_name_lower =')) {
      const lower = String(values[0]);
      for (const p of profiles.values()) {
        if (p.display_name_lower === lower) {
          return [{ user_id: p.user_id }];
        }
      }
      return [];
    }

    // 3. Profile fetch by user_id
    if (query.startsWith('SELECT') && query.includes('FROM user_profiles WHERE user_id =')) {
      const row = profiles.get(String(values[0]));
      return row ? [row] : [];
    }

    // 4. Profile upsert with unique constraint check
    if (query.includes('INSERT INTO user_profiles')) {
      const userId = String(values[0]);
      const displayName = String(values[1]);
      const lower = String(values[2]);
      for (const p of profiles.values()) {
        if (p.display_name_lower === lower && p.user_id !== userId) {
          const err = new Error('duplicate key value violates unique constraint') as Error & {
            code: string;
          };
          err.code = '23505';
          throw err;
        }
      }
      const existing = profiles.get(userId);
      const now = new Date();
      const next: DbProfileRow = {
        user_id: userId,
        display_name: displayName,
        display_name_lower: lower,
        created_at: existing?.created_at || now,
        updated_at: now,
      };
      profiles.set(userId, next);
      return [next];
    }

    // 5. Fetch single save
    if (
      query.startsWith('SELECT') &&
      query.includes('FROM campaign_saves WHERE user_id =') &&
      query.includes('AND campaign_id =')
    ) {
      const key = `${String(values[0])}::${String(values[1])}`;
      const row = saves.get(key);
      return row ? [row] : [];
    }

    // 6. Fetch all saves for user
    if (query.startsWith('SELECT') && query.includes('FROM campaign_saves WHERE user_id =')) {
      const userId = String(values[0]);
      return Array.from(saves.values()).filter((s) => s.user_id === userId);
    }

    // 7. Insert save
    if (query.includes('INSERT INTO campaign_saves')) {
      const userId = String(values[0]);
      const campaignId = String(values[1]);
      const payload = JSON.parse(String(values[2]));
      const solvedCount = Number(values[3]);
      const key = `${userId}::${campaignId}`;
      const existing = saves.get(key);

      if (query.includes('DO NOTHING')) {
        if (existing) return [];
        const row: DbSaveRow = {
          user_id: userId,
          campaign_id: campaignId,
          payload,
          solved_count: solvedCount,
          revision: 1,
          updated_at: new Date(),
        };
        saves.set(key, row);
        return [row];
      }

      const row: DbSaveRow = {
        user_id: userId,
        campaign_id: campaignId,
        payload,
        solved_count: solvedCount,
        revision: existing ? existing.revision + 1 : 1,
        updated_at: new Date(),
      };
      saves.set(key, row);
      return [row];
    }

    // 8. Conditional revision update
    if (query.includes('UPDATE campaign_saves SET')) {
      const payload = JSON.parse(String(values[0]));
      const solvedCount = Number(values[1]);
      const userId = String(values[2]);
      const campaignId = String(values[3]);
      const expectedRev = Number(values[4]);
      const key = `${userId}::${campaignId}`;
      const existing = saves.get(key);
      if (!existing || existing.revision !== expectedRev) {
        return [];
      }
      const next: DbSaveRow = {
        ...existing,
        payload,
        solved_count: solvedCount,
        revision: existing.revision + 1,
        updated_at: new Date(),
      };
      saves.set(key, next);
      return [next];
    }

    // 9. Delete single campaign save
    if (query.includes('DELETE FROM campaign_saves WHERE user_id =') && query.includes('AND campaign_id =')) {
      saves.delete(`${String(values[0])}::${String(values[1])}`);
      return [];
    }

    // 10. Delete all saves for user
    if (query.includes('DELETE FROM campaign_saves WHERE user_id =')) {
      const userId = String(values[0]);
      for (const [k, row] of saves.entries()) {
        if (row.user_id === userId) saves.delete(k);
      }
      return [];
    }

    // 11. Delete profile for user
    if (query.includes('DELETE FROM user_profiles WHERE user_id =')) {
      profiles.delete(String(values[0]));
      return [];
    }

    throw new Error(`Unexpected SQL query in test DB: ${query}`);
  };

  return { sql, profiles, saves, rateLimits };
}

function makeSampleSave(solvedIds: string[], noteContent = 'clue-data') {
  return {
    version: 1,
    solvedIds,
    hintsRevealed: {},
    vfsDeltas: noteContent
      ? {
          '/home/maren/note.txt': {
            perms: '-rw-r--r--',
            dataBase64: btoa(noteContent),
            modifiedAt: '2026-12-03T10:00:00Z',
          },
        }
      : {},
  };
}

// ---- Minimal DOM & Storage Shim for Provider Integration Tests ----

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(k: string) {
      return map.has(k) ? map.get(k)! : null;
    },
    setItem(k: string, v: string) {
      map.set(k, String(v));
    },
    removeItem(k: string) {
      map.delete(k);
    },
    key(idx: number) {
      return Array.from(map.keys())[idx] ?? null;
    },
  };
}

function installMinimalBrowserShims() {
  const listeners = new Map<string, Set<(ev?: unknown) => void>>();
  let fakeDoc: Record<string, unknown>;
  const makeEl = (nodeName = 'DIV') => {
    const childNodes: unknown[] = [];
    const el: Record<string, unknown> = {
      nodeType: 1,
      nodeName,
      tagName: nodeName,
      get ownerDocument() {
        return fakeDoc;
      },
      parentNode: null,
      childNodes,
      style: {},
      appendChild(child: Record<string, unknown>) {
        child.parentNode = el;
        childNodes.push(child);
        return child;
      },
      insertBefore(child: Record<string, unknown>) {
        child.parentNode = el;
        childNodes.push(child);
        return child;
      },
      removeChild(child: Record<string, unknown>) {
        const idx = childNodes.indexOf(child);
        if (idx !== -1) childNodes.splice(idx, 1);
        child.parentNode = null;
        return child;
      },
      setAttribute() {},
      getAttribute() {
        return null;
      },
      removeAttribute() {},
      addEventListener() {},
      removeEventListener() {},
      querySelectorAll() {
        return [];
      },
      contains() {
        return false;
      },
    };
    return el;
  };
  const docEl = makeEl('DIV');
  fakeDoc = {
    nodeType: 9,
    nodeName: '#document',
    documentElement: docEl,
    body: docEl,
    activeElement: null,
    createElement: (tag: string) => makeEl(tag.toUpperCase()),
    createElementNS: (_ns: string, tag: string) => makeEl(tag.toUpperCase()),
    createTextNode: (text: string) => ({
      nodeType: 3,
      nodeName: '#text',
      nodeValue: text,
      data: text,
      ownerDocument: fakeDoc,
      parentNode: null,
    }),
    createComment: (text: string) => ({
      nodeType: 8,
      nodeName: '#comment',
      data: text,
      ownerDocument: fakeDoc,
      parentNode: null,
    }),
    createDocumentFragment: () => ({
      nodeType: 11,
      nodeName: '#document-fragment',
      ownerDocument: fakeDoc,
      childNodes: [],
    }),
    addEventListener() {},
    removeEventListener() {},
  };

  class DummyDomClass {}

  let online = true;
  const fakeWindow = {
    Node: DummyDomClass,
    Element: DummyDomClass,
    HTMLElement: DummyDomClass,
    HTMLIFrameElement: DummyDomClass,
    innerWidth: 1440,
    innerHeight: 900,
    location: { origin: 'https://traceos.test', href: 'https://traceos.test/', search: '', pathname: '/', hash: '' },
    history: { replaceState: vi.fn() },
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    addEventListener: (type: string, fn: (ev?: unknown) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: (ev?: unknown) => void) => {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent: (ev: { type: string }) => {
      for (const fn of listeners.get(ev.type) || []) fn(ev);
      return true;
    },
  };

  fakeDoc.defaultView = fakeWindow;

  Object.assign(globalThis, {
    Node: DummyDomClass,
    Element: DummyDomClass,
    HTMLElement: DummyDomClass,
    HTMLIFrameElement: DummyDomClass,
  });
  Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true });
  Object.defineProperty(globalThis, 'document', { value: fakeDoc, configurable: true });
  Object.defineProperty(globalThis, 'localStorage', { value: createMemoryStorage(), configurable: true });
  Object.defineProperty(globalThis, 'navigator', {
    value: {
      get onLine() {
        return online;
      },
    },
    configurable: true,
  });

  return {
    container: docEl as unknown as Element,
    setOnline(val: boolean) {
      online = val;
      fakeWindow.dispatchEvent({ type: val ? 'online' : 'offline' });
    },
  };
}

describe('Vercel Functions, Neon Auth JWT Verification, & Cloud Sync Integration', () => {
  let db: ReturnType<typeof createFakeNeonDb>;
  let privateKey: CryptoKey;
  let otherPrivateKey: CryptoKey;
  const ISSUER = 'https://ep-test.neonauth.us-east-1.aws.neon.build/neondb/auth';

  async function signUserJwt(userId: string, email: string, expiresIn = '5m', key = privateKey, iss = ISSUER) {
    return new SignJWT({ email })
      .setProtectedHeader({ alg: 'EdDSA' })
      .setSubject(userId)
      .setIssuer(iss)
      .setIssuedAt()
      .setExpirationTime(expiresIn)
      .sign(key);
  }

  beforeEach(async () => {
    db = createFakeNeonDb();
    setSqlExecutorForTests(db.sql);
    resetMemoryRateLimitsForTests();

    const kp = await generateKeyPair('EdDSA');
    privateKey = kp.privateKey;
    const jwk = await exportJWK(kp.publicKey);
    jwk.alg = 'EdDSA';
    jwk.use = 'sig';
    setJwtKeyResolverForTests(createLocalJWKSet({ keys: [jwk] }));

    const otherKp = await generateKeyPair('EdDSA');
    otherPrivateKey = otherKp.privateKey;

    process.env.NEON_AUTH_BASE_URL = ISSUER;
    process.env.DATABASE_URL = 'postgres://fake:fake@localhost/neondb';
  });

  afterEach(() => {
    setSqlExecutorForTests(null);
    setJwtKeyResolverForTests(null);
    setAuthClientForTests(null);
    setSyncFetchForTests(null);
  });

  describe('Server-side JWT verification & user ownership isolation', () => {
    it('rejects unauthenticated, tampered, expired, and wrong-issuer JWTs with 401', async () => {
      const noAuth = await savesGET(new Request('https://traceos.test/api/saves'));
      expect(noAuth.status).toBe(401);

      const tampered = await savesGET(
        new Request('https://traceos.test/api/saves', {
          headers: { Authorization: 'Bearer not.a.valid.jwt' },
        })
      );
      expect(tampered.status).toBe(401);

      const wrongKeyToken = await signUserJwt('user-1', 'u1@example.com', '5m', otherPrivateKey);
      const wrongSigRes = await savesGET(
        new Request('https://traceos.test/api/saves', {
          headers: { Authorization: `Bearer ${wrongKeyToken}` },
        })
      );
      expect(wrongSigRes.status).toBe(401);

      const expiredToken = await signUserJwt('user-1', 'u1@example.com', '-10s');
      const expiredRes = await savesGET(
        new Request('https://traceos.test/api/saves', {
          headers: { Authorization: `Bearer ${expiredToken}` },
        })
      );
      expect(expiredRes.status).toBe(401);

      const wrongIssuerToken = await signUserJwt(
        'user-1',
        'u1@example.com',
        '5m',
        privateKey,
        'https://evil.example.com'
      );
      const wrongIssRes = await savesGET(
        new Request('https://traceos.test/api/saves', {
          headers: { Authorization: `Bearer ${wrongIssuerToken}` },
        })
      );
      expect(wrongIssRes.status).toBe(401);
    });

    it('isolates saves strictly per authenticated userId and prevents cross-user access or deletion', async () => {
      const tokenA = await signUserJwt('user-alpha', 'alpha@example.com');
      const tokenB = await signUserJwt('user-beta', 'beta@example.com');

      const putA = await savesPUT(
        new Request('https://traceos.test/api/saves', {
          method: 'PUT',
          headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            campaignId: 'helios-01',
            payload: makeSampleSave(['1.1', '1.2']),
            expectedRevision: null,
          }),
        })
      );
      expect(putA.status).toBe(200);

      // User B must see zero saves even though user A has saved helios-01
      const getB = await savesGET(
        new Request('https://traceos.test/api/saves', {
          headers: { Authorization: `Bearer ${tokenB}` },
        })
      );
      const getBBody = await getB.json();
      expect(getB.status).toBe(200);
      expect(getBBody.saves).toEqual([]);

      // User B deleting helios-01 only affects user B, leaving user A untouched
      const delB = await savesDELETE(
        new Request('https://traceos.test/api/saves?campaignId=helios-01', {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${tokenB}` },
        })
      );
      expect(delB.status).toBe(200);

      const getA = await savesGET(
        new Request('https://traceos.test/api/saves', {
          headers: { Authorization: `Bearer ${tokenA}` },
        })
      );
      const getABody = await getA.json();
      expect(getABody.saves).toHaveLength(1);
      expect(getABody.saves[0].payload.solvedIds).toEqual(['1.1', '1.2']);
    });
  });

  describe('Unique display names & Postgres-backed rate limiting', () => {
    it('enforces case-insensitive unique display names and syntax rules', async () => {
      const tokenA = await signUserJwt('user-alpha', 'alpha@example.com');
      const tokenB = await signUserJwt('user-beta', 'beta@example.com');

      const reservedRes = await profilePUT(
        new Request('https://traceos.test/api/profile', {
          method: 'PUT',
          headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ displayName: 'guest' }),
        })
      );
      expect(reservedRes.status).toBe(400);

      const claimA = await profilePUT(
        new Request('https://traceos.test/api/profile', {
          method: 'PUT',
          headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ displayName: 'Maren_Ops' }),
        })
      );
      expect(claimA.status).toBe(200);

      // Different user trying same handle with different case -> 409 conflict
      const claimB = await profilePUT(
        new Request('https://traceos.test/api/profile', {
          method: 'PUT',
          headers: { Authorization: `Bearer ${tokenB}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ displayName: 'maren_ops' }),
        })
      );
      expect(claimB.status).toBe(409);

      const checkB = await profileGET(
        new Request('https://traceos.test/api/profile?check=MAREN_OPS', {
          headers: { Authorization: `Bearer ${tokenB}` },
        })
      );
      const checkBJson = await checkB.json();
      expect(checkBJson.available).toBe(false);

      // Owner checking their own name still sees available: true
      const checkA = await profileGET(
        new Request('https://traceos.test/api/profile?check=MAREN_OPS', {
          headers: { Authorization: `Bearer ${tokenA}` },
        })
      );
      const checkAJson = await checkA.json();
      expect(checkAJson.available).toBe(true);
    });

    it('enforces rate limits with 429 and Retry-After header', async () => {
      const token = await signUserJwt('user-rate', 'rate@example.com');
      let lastStatus = 200;
      let retryAfter: string | null = null;
      for (let i = 0; i < 11; i++) {
        const res = await profilePUT(
          new Request('https://traceos.test/api/profile', {
            method: 'PUT',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ displayName: `operator_${i}` }),
          })
        );
        lastStatus = res.status;
        retryAfter = res.headers.get('Retry-After');
      }
      expect(lastStatus).toBe(429);
      expect(Number(retryAfter)).toBeGreaterThanOrEqual(1);
    });
  });

  describe('Optimistic revision conflict detection & client sync workflows', () => {
    it('returns 409 SAVE_CONFLICT on stale revision and commits cleanly with force: true', async () => {
      const token = await signUserJwt('user-conflict', 'c@example.com');

      const r1 = await savesPUT(
        new Request('https://traceos.test/api/saves', {
          method: 'PUT',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            campaignId: 'helios-01',
            payload: makeSampleSave(['1.1']),
            expectedRevision: null,
          }),
        })
      );
      expect(r1.status).toBe(200);
      expect((await r1.json()).save.revision).toBe(1);

      const r2 = await savesPUT(
        new Request('https://traceos.test/api/saves', {
          method: 'PUT',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            campaignId: 'helios-01',
            payload: makeSampleSave(['1.1', '1.2']),
            expectedRevision: 1,
          }),
        })
      );
      expect(r2.status).toBe(200);
      expect((await r2.json()).save.revision).toBe(2);

      // Another browser with stale revision 1 tries to save -> 409 SAVE_CONFLICT
      const stale = await savesPUT(
        new Request('https://traceos.test/api/saves', {
          method: 'PUT',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            campaignId: 'helios-01',
            payload: makeSampleSave(['1.1'], 'offline-edit'),
            expectedRevision: 1,
          }),
        })
      );
      expect(stale.status).toBe(409);
      const staleJson = await stale.json();
      expect(staleJson.code).toBe('SAVE_CONFLICT');
      expect(staleJson.cloudSave.revision).toBe(2);
      expect(staleJson.cloudSave.payload.solvedIds).toEqual(['1.1', '1.2']);

      // User resolves conflict by choosing Local -> force: true bumps to revision 3
      const forced = await savesPUT(
        new Request('https://traceos.test/api/saves', {
          method: 'PUT',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            campaignId: 'helios-01',
            payload: makeSampleSave(['1.1'], 'offline-edit'),
            expectedRevision: 2,
            force: true,
          }),
        })
      );
      expect(forced.status).toBe(200);
      expect((await forced.json()).save.revision).toBe(3);
    });

    it('supports Guest Mode default, first-login guest upload offer, conflict resolution prompt, offline fallback, password reset, and account deletion', async () => {
      const browser = installMinimalBrowserShims();

      // Wire syncFetch directly to real Vercel Function handlers
      setSyncFetchForTests(async (input, init) => {
        const urlStr = typeof input === 'string' ? input : input.toString();
        const req = new Request(`https://traceos.test${urlStr}`, init);
        if (urlStr.startsWith('/api/profile')) {
          if (req.method === 'PUT' || req.method === 'POST') return profilePUT(req);
          return profileGET(req);
        }
        if (urlStr.startsWith('/api/saves')) {
          if (req.method === 'PUT') return savesPUT(req);
          if (req.method === 'POST') return savesPOST(req);
          if (req.method === 'DELETE') return savesDELETE(req);
          return savesGET(req);
        }
        if (urlStr.startsWith('/api/account')) {
          return accountDELETE(req);
        }
        return new Response('Not Found', { status: 404 });
      });

      let currentSessionUser: { id: string; email: string; name?: string } | null = null;
      let currentToken: string | null = null;
      let deletedAuthUsers: string[] = [];
      let resetRequestedFor: string[] = [];
      let passwordResetCalls: Array<{ newPassword: string; token: string }> = [];

      const mockAuthAdapter: AuthClientAdapter = {
        signUp: {
          email: async ({ email, name }) => {
            currentSessionUser = { id: 'user-new-1', email, name };
            currentToken = await signUserJwt('user-new-1', email);
            return { data: { user: currentSessionUser }, error: null };
          },
        },
        signIn: {
          email: async ({ email }) => {
            const id = email === 'conflict@example.com' ? 'user-conflict-e2e' : 'user-new-1';
            currentSessionUser = { id, email, name: 'kestrel' };
            currentToken = await signUserJwt(id, email);
            return { data: { user: currentSessionUser }, error: null };
          },
        },
        signOut: async () => {
          currentSessionUser = null;
          currentToken = null;
        },
        getSession: async () => ({
          data: currentSessionUser
            ? { session: { token: currentToken || undefined, userId: currentSessionUser.id }, user: currentSessionUser }
            : null,
          error: null,
        }),
        requestPasswordReset: async ({ email }) => {
          resetRequestedFor.push(email);
          return { data: { status: true }, error: null };
        },
        resetPassword: async (input) => {
          passwordResetCalls.push(input);
          return { data: { status: true }, error: null };
        },
        updateUser: async () => ({ data: {}, error: null }),
        deleteUser: async () => {
          if (currentSessionUser) deletedAuthUsers.push(currentSessionUser.id);
          currentSessionUser = null;
          currentToken = null;
          return { data: { success: true, message: 'User deleted' }, error: null };
        },
      };
      setAuthClientForTests(mockAuthAdapter);

      // Seed existing local guest progress BEFORE mounting
      localStorage.setItem(
        'traceos_save_v1_helios-01',
        JSON.stringify(makeSampleSave(['1.1']))
      );

      let ctxRef: TraceOSContextValue | null = null;
      function Harness() {
        ctxRef = useTraceOS();
        return null;
      }

      const root: Root = createRoot(browser.container);
      await act(async () => {
        root.render(
          React.createElement(TraceOSProvider, null, React.createElement(Harness))
        );
      });

      // 1. Default state is Guest Mode with local progress loaded
      expect(ctxRef!.authUser).toBeNull();
      expect(ctxRef!.syncStatus).toBe('guest');
      expect(ctxRef!.solvedIds).toEqual(['1.1']);

      // 2. Sign Up with unique display name -> First-login Guest Upload Offer appears!
      await act(async () => {
        const res = await ctxRef!.signUpAccount('guest2cloud@example.com', 'StrongPass!123', 'Kestrel_01');
        expect(res.ok).toBe(true);
      });
      expect(ctxRef!.profile?.displayName).toBe('Kestrel_01');
      expect(ctxRef!.guestUploadOffer).not.toBeNull();
      expect(ctxRef!.guestUploadOffer!.campaigns[0].campaignId).toBe('helios-01');

      // Player accepts upload of guest progress
      await act(async () => {
        await ctxRef!.respondGuestUploadOffer(true);
      });
      expect(ctxRef!.guestUploadOffer).toBeNull();
      expect(ctxRef!.syncStatus).toBe('synced');
      expect(db.saves.get('user-new-1::helios-01')?.solved_count).toBe(1);

      // 3. Offline fallback: go offline, solve/mutate state, verify queued locally, then reconnect
      await act(async () => {
        browser.setOnline(false);
      });
      expect(ctxRef!.syncStatus).toBe('offline');
      await act(async () => {
        ctxRef!.submitFlag('1.2', 'helios_flag_does_not_need_match'); // keep state intact
        await ctxRef!.syncNow();
      });
      expect(ctxRef!.syncStatus).toBe('offline');

      // Go back online and trigger online sync flush
      await act(async () => {
        browser.setOnline(true);
        await new Promise((r) => setTimeout(r, 30));
      });
      expect(ctxRef!.syncStatus).toBe('synced');

      // 4. Password reset request & confirmation
      await act(async () => {
        await ctxRef!.sendPasswordReset('guest2cloud@example.com');
        await ctxRef!.confirmPasswordReset('NewStrongPass!456', 'reset-tok-123');
      });
      expect(resetRequestedFor).toEqual(['guest2cloud@example.com']);
      expect(passwordResetCalls).toEqual([{ newPassword: 'NewStrongPass!456', token: 'reset-tok-123' }]);

      // 5. Account deletion wipes server saves + profile + Neon Auth user and returns to Guest Mode
      await act(async () => {
        const delRes = await ctxRef!.deleteMyAccount('NewStrongPass!456');
        expect(delRes.ok).toBe(true);
      });
      expect(ctxRef!.authUser).toBeNull();
      expect(ctxRef!.syncStatus).toBe('guest');
      expect(db.saves.get('user-new-1::helios-01')).toBeUndefined();
      expect(db.profiles.get('user-new-1')).toBeUndefined();
      expect(deletedAuthUsers).toEqual(['user-new-1']);

      // 6. Conflict Resolution when signing into an account whose cloud save differs from local save
      const conflictToken = await signUserJwt('user-conflict-e2e', 'conflict@example.com');
      await profilePUT(
        new Request('https://traceos.test/api/profile', {
          method: 'PUT',
          headers: { Authorization: `Bearer ${conflictToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ displayName: 'ConflictOp' }),
        })
      );
      await savesPUT(
        new Request('https://traceos.test/api/saves', {
          method: 'PUT',
          headers: { Authorization: `Bearer ${conflictToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            campaignId: 'helios-01',
            payload: makeSampleSave(['1.1', '1.2'], 'cloud-version'),
            expectedRevision: null,
          }),
        })
      );

      await act(async () => {
        const signRes = await ctxRef!.signInAccount('conflict@example.com', 'Pass123456!');
        expect(signRes.ok).toBe(true);
      });

      // Local had ['1.1'], Cloud had ['1.1', '1.2'] -> must ask player instead of overwriting!
      expect(ctxRef!.saveConflicts).toHaveLength(1);
      expect(ctxRef!.syncStatus).toBe('conflict');
      expect(ctxRef!.solvedIds).toEqual(['1.1']);

      // Player selects Keep Cloud Save -> live workspace updates immediately
      await act(async () => {
        await ctxRef!.resolveSaveConflict('helios-01', 'cloud');
      });
      expect(ctxRef!.saveConflicts).toHaveLength(0);
      expect(ctxRef!.syncStatus).toBe('synced');
      expect(ctxRef!.solvedIds).toEqual(['1.1', '1.2']);

      await act(async () => {
        root.unmount();
      });
    });
  });
});
