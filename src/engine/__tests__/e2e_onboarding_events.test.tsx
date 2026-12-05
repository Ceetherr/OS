import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CAMPAIGN_01, CAMPAIGN_02 } from '../../content/campaigns';
import { TermSH } from '../../apps/TermSH';
import { ALL_APP_IDS } from '../events';
import { executeShellCommand } from '../shell/commands';
import { executeUserQuery } from '../sql/client';
import { TraceOSProvider, useTraceOS, type TraceOSContextValue } from '../store';
import { bytesToUtf8 } from '../vfs';
import type { PuzzleDef } from '../../types/campaign';

// Ensure React 19 act() works cleanly without warnings in non-browser Vitest environment
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Wire real sql.js to locate public/sql-wasm.wasm in Node/Vitest
vi.mock('sql.js', async () => {
  const actual = await vi.importActual<{ default: (opts?: unknown) => Promise<unknown> }>('sql.js');
  return {
    default: (opts: Record<string, unknown> = {}) =>
      actual.default({
        ...opts,
        locateFile: (file: string) => path.resolve(process.cwd(), 'public', file),
      }),
  };
});

// Minimal DOM & Storage shim so real React createRoot + TraceOSProvider + TermSH run in Node Vitest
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
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
  };
}

interface FakeNode {
  nodeType: number;
  nodeName: string;
  tagName?: string;
  namespaceURI?: string;
  ownerDocument: FakeDocument;
  parentNode: FakeNode | null;
  childNodes: FakeNode[];
  style: Record<string, string>;
  attributes: Map<string, string>;
  listeners: Map<string, Set<(ev: unknown) => void>>;
  value: string;
  checked?: boolean;
  disabled?: boolean;
  className: string;
  scrollTop: number;
  scrollHeight: number;
  _nodeValue?: string;
  nodeValue?: string | null;
  data?: string;
  textContent: string;
  firstChild: FakeNode | null;
  lastChild: FakeNode | null;
  nextSibling: FakeNode | null;
  previousSibling: FakeNode | null;
  appendChild: (child: FakeNode) => FakeNode;
  insertBefore: (child: FakeNode, ref: FakeNode | null) => FakeNode;
  removeChild: (child: FakeNode) => FakeNode;
  setAttribute: (k: string, v: string) => void;
  getAttribute: (k: string) => string | null;
  removeAttribute: (k: string) => void;
  addEventListener: (type: string, fn: (ev: unknown) => void) => void;
  removeEventListener: (type: string, fn: (ev: unknown) => void) => void;
  dispatchEvent: (ev: { type: string }) => boolean;
  focus: () => void;
  blur: () => void;
  querySelectorAll: (selector: string) => FakeNode[];
  contains: (other: FakeNode | null) => boolean;
}

interface FakeDocument {
  nodeType: number;
  nodeName: string;
  defaultView: unknown;
  documentElement: FakeNode;
  body: FakeNode;
  activeElement: FakeNode | null;
  createElement: (tag: string) => FakeNode;
  createElementNS: (ns: string, tag: string) => FakeNode;
  createTextNode: (text: string) => FakeNode;
  createComment: (text: string) => FakeNode;
  createDocumentFragment: () => FakeNode;
  addEventListener: (type: string, fn: (ev: unknown) => void) => void;
  removeEventListener: (type: string, fn: (ev: unknown) => void) => void;
  dispatchEvent: (ev: { type: string }) => boolean;
}

function makeFakeNode(
  ownerDocument: FakeDocument,
  nodeType: number,
  nodeName: string,
  text?: string
): FakeNode {
  const children: FakeNode[] = [];
  let nodeVal = text ?? '';
  const listeners = new Map<string, Set<(ev: unknown) => void>>();
  const attrs = new Map<string, string>();

  const syncLinks = () => {
    for (let i = 0; i < children.length; i++) {
      children[i].previousSibling = i > 0 ? children[i - 1] : null;
      children[i].nextSibling = i < children.length - 1 ? children[i + 1] : null;
    }
  };

  const node: FakeNode = {
    nodeType,
    nodeName,
    tagName: nodeType === 1 ? nodeName.toUpperCase() : undefined,
    namespaceURI: nodeType === 1 ? 'http://www.w3.org/1999/xhtml' : undefined,
    ownerDocument,
    parentNode: null,
    childNodes: children,
    style: {},
    attributes: attrs,
    listeners,
    value: '',
    className: '',
    scrollTop: 0,
    scrollHeight: 0,
    get nodeValue() {
      return nodeType === 3 || nodeType === 8 ? nodeVal : null;
    },
    set nodeValue(v: string | null) {
      nodeVal = v ?? '';
    },
    get data() {
      return nodeVal;
    },
    set data(v: string) {
      nodeVal = v ?? '';
    },
    get textContent(): string {
      if (nodeType === 3 || nodeType === 8) return nodeVal;
      return children.map((c) => c.textContent).join('');
    },
    set textContent(v: string) {
      if (nodeType === 3 || nodeType === 8) {
        nodeVal = v ?? '';
        return;
      }
      children.length = 0;
      if (v) {
        const tn = ownerDocument.createTextNode(v);
        tn.parentNode = node;
        children.push(tn);
      }
      syncLinks();
    },
    get firstChild() {
      return children[0] ?? null;
    },
    get lastChild() {
      return children[children.length - 1] ?? null;
    },
    nextSibling: null,
    previousSibling: null,
    appendChild(child: FakeNode) {
      if (child.nodeType === 11) {
        while (child.childNodes.length > 0) {
          node.appendChild(child.childNodes[0]);
        }
        return child;
      }
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = node;
      children.push(child);
      syncLinks();
      return child;
    },
    insertBefore(child: FakeNode, ref: FakeNode | null) {
      if (child.nodeType === 11) {
        const copy = [...child.childNodes];
        for (const c of copy) {
          node.insertBefore(c, ref);
        }
        return child;
      }
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = node;
      const idx = ref ? children.indexOf(ref) : -1;
      if (idx === -1) children.push(child);
      else children.splice(idx, 0, child);
      syncLinks();
      return child;
    },
    removeChild(child: FakeNode) {
      const idx = children.indexOf(child);
      if (idx !== -1) {
        children.splice(idx, 1);
        child.parentNode = null;
        child.nextSibling = null;
        child.previousSibling = null;
        syncLinks();
      }
      return child;
    },
    setAttribute(k: string, v: string) {
      attrs.set(k, String(v));
      if (k === 'class') node.className = String(v);
    },
    getAttribute(k: string) {
      return attrs.get(k) ?? null;
    },
    removeAttribute(k: string) {
      attrs.delete(k);
    },
    addEventListener(type: string, fn: (ev: unknown) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: (ev: unknown) => void) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev: { type: string }) {
      const set = listeners.get(ev.type);
      if (set) {
        for (const fn of set) fn(ev);
      }
      return true;
    },
    focus() {
      ownerDocument.activeElement = node;
    },
    blur() {
      if (ownerDocument.activeElement === node) ownerDocument.activeElement = null;
    },
    querySelectorAll(selector: string) {
      const results: FakeNode[] = [];
      const tagWanted = selector.toUpperCase();
      const visit = (cur: FakeNode) => {
        for (const c of cur.childNodes) {
          if (c.nodeType === 1 && (selector === '*' || c.tagName === tagWanted)) {
            results.push(c);
          }
          visit(c);
        }
      };
      visit(node);
      return results;
    },
    contains(other: FakeNode | null) {
      let cur = other;
      while (cur) {
        if (cur === node) return true;
        cur = cur.parentNode;
      }
      return false;
    },
  };

  return node;
}

function installDomEnv() {
  const localStore = createMemoryStorage();
  const sessionStore = createMemoryStorage();
  const winListeners = new Map<string, Set<(ev: unknown) => void>>();

  const doc: FakeDocument = {
    nodeType: 9,
    nodeName: '#document',
    defaultView: globalThis,
    documentElement: null as unknown as FakeNode,
    body: null as unknown as FakeNode,
    activeElement: null,
    createElement: (tag: string) => makeFakeNode(doc, 1, tag),
    createElementNS: (ns: string, tag: string) => {
      const n = makeFakeNode(doc, 1, tag);
      n.namespaceURI = ns;
      return n;
    },
    createTextNode: (text: string) => makeFakeNode(doc, 3, '#text', text),
    createComment: (text: string) => makeFakeNode(doc, 8, '#comment', text),
    createDocumentFragment: () => makeFakeNode(doc, 11, '#document-fragment'),
    addEventListener: (t: string, fn: (ev: unknown) => void) => {
      if (!winListeners.has(t)) winListeners.set(t, new Set());
      winListeners.get(t)!.add(fn);
    },
    removeEventListener: (t: string, fn: (ev: unknown) => void) => {
      winListeners.get(t)?.delete(fn);
    },
    dispatchEvent: (ev: { type: string }) => {
      const set = winListeners.get(ev.type);
      if (set) for (const fn of set) fn(ev);
      return true;
    },
  };
  doc.documentElement = makeFakeNode(doc, 1, 'html');
  doc.body = makeFakeNode(doc, 1, 'body');
  doc.documentElement.appendChild(doc.body);

  const g = globalThis as Record<string, unknown>;
  class DummyDomClass {}
  g.Node = DummyDomClass;
  g.Element = DummyDomClass;
  g.HTMLElement = DummyDomClass;
  g.HTMLIFrameElement = DummyDomClass;
  g.window = globalThis;
  g.document = doc;
  g.localStorage = localStore;
  g.sessionStorage = sessionStore;
  g.innerWidth = 1440;
  g.innerHeight = 900;
  g.addEventListener = doc.addEventListener;
  g.removeEventListener = doc.removeEventListener;
  g.dispatchEvent = doc.dispatchEvent;
  if (typeof g.navigator === 'undefined') {
    g.navigator = { userActivation: { hasBeenActive: false } };
  }

  return { doc, localStore, sessionStore };
}

interface MountedApp {
  ctx: () => TraceOSContextValue;
  container: FakeNode;
  unmount: () => void;
}

function mountTraceOS(withTermSH = false): MountedApp {
  const container = (globalThis.document as unknown as FakeDocument).createElement('div');
  (globalThis.document as unknown as FakeDocument).body.appendChild(container);

  let latestCtx: TraceOSContextValue | null = null;
  function Probe() {
    latestCtx = useTraceOS();
    return null;
  }

  let root: Root | null = null;
  act(() => {
    root = createRoot(container as unknown as Element);
    root.render(
      <TraceOSProvider>
        <Probe />
        {withTermSH ? <TermSH /> : null}
      </TraceOSProvider>
    );
  });

  return {
    ctx: () => {
      if (!latestCtx) throw new Error('Context not mounted');
      return latestCtx;
    },
    container,
    unmount: () => {
      act(() => {
        root?.unmount();
      });
    },
  };
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function runShell(app: MountedApp, cmd: string, cwd = '/home/maren') {
  let out!: ReturnType<typeof executeShellCommand>;
  act(() => {
    const c = app.ctx();
    out = executeShellCommand(cmd, {
      cwd,
      vfs: c.vfs,
      gitRepos: c.campaign.gitRepos,
      network: c.network,
      processes: c.processes,
    });
    if (out.vfs !== c.vfs) {
      c.updateVfs(out.vfs);
    }
    if (out.killedPids) {
      for (const pid of out.killedPids) {
        c.killProcess(pid);
      }
    }
  });
  return out;
}

async function solveCase01UpTo(
  app: MountedApp,
  stopAfterId: string,
  options?: { kill4821After11?: boolean; allowAdvanceTimers?: boolean }
) {
  const orderedIds = CAMPAIGN_01.puzzles.map((p: PuzzleDef) => p.id);
  const stopIdx = orderedIds.indexOf(stopAfterId);
  if (stopIdx === -1) throw new Error(`Unknown puzzle ${stopAfterId}`);

  const solveOne = async (id: string) => {
    if (app.ctx().solvedIds.includes(id)) return;
    switch (id) {
      case '1.1':
        act(() => {
          expect(app.ctx().submitFlag('1.1', '7741').ok).toBe(true);
        });
        if (options?.allowAdvanceTimers) {
          await advance(550);
          if (options.kill4821After11) {
            act(() => {
              expect(app.ctx().killProcess(4821)).toBe(true);
            });
            await advance(250);
          }
        }
        break;
      case '1.2':
        act(() => {
          expect(app.ctx().submitFlag('1.2', 'svc_ci_runner').ok).toBe(true);
        });
        break;
      case '1.3':
        runShell(app, 'chmod +r /var/spool/quarantine/nightly.sh');
        break;
      case '1.4':
        runShell(app, 'echo "192.168.14.99" > /tmp/attacker.txt');
        break;
      case '1.5':
        act(() => {
          expect(app.ctx().submitFlag('1.5', 'helios_0247').ok).toBe(true);
        });
        break;
      case '2.1':
        act(() => {
          expect(app.ctx().submitFlag('2.1', 'staging-db-04.internal').ok).toBe(true);
        });
        break;
      case '2.2':
        act(() => {
          expect(app.ctx().submitFlag('2.2', 'sqlite').ok).toBe(true);
        });
        break;
      case '2.3':
        act(() => {
          const next = { ...app.ctx().vfs };
          const cur = next['/home/maren/badge_photo.png'];
          if (cur && cur.type === 'file') {
            const copy = new Uint8Array(cur.data);
            copy[0] = 0x89;
            copy[1] = 0x50;
            copy[2] = 0x4e;
            copy[3] = 0x47;
            next['/home/maren/badge_photo.png'] = { ...cur, data: copy };
            app.ctx().updateVfs(next);
          }
        });
        break;
      case '2.4':
        act(() => {
          expect(app.ctx().submitFlag('2.4', '1772256424').ok).toBe(true);
        });
        break;
      case '2.5':
        act(() => {
          expect(app.ctx().submitFlag('2.5', 'HELIOS_AUDIT_OK').ok).toBe(true);
        });
        break;
      case '3.1':
        await act(async () => {
          const s = await app.ctx().evaluateSqlSubmission(
            "SELECT employee_id, timestamp FROM access_logs WHERE location = 'SERVER_ROOM_B' AND status = 'GRANTED' AND timestamp BETWEEN '02:00:00' AND '03:00:00';"
          );
          expect(s).toContain('3.1');
        });
        break;
      case '3.2':
        await act(async () => {
          const s = await app.ctx().evaluateSqlSubmission(
            "SELECT e.full_name, d.dept_name, e.approved_by FROM employees e JOIN departments d ON e.dept_id = d.id WHERE e.id = 'E-409';"
          );
          expect(s).toContain('3.2');
        });
        break;
      case '3.3':
        await act(async () => {
          const s = await app.ctx().evaluateSqlSubmission(
            "SELECT service_account, SUM(bytes_mb) AS total_mb FROM net_transfers WHERE transfer_date = '2026-11-15' GROUP BY service_account HAVING SUM(bytes_mb) > 500;"
          );
          expect(s).toContain('3.3');
        });
        break;
      case '3.4':
        await act(async () => {
          const s = await app.ctx().evaluateSqlSubmission(
            'SELECT d.deploy_id, d.commit_hash, d.triggered_by FROM deploys d LEFT JOIN change_tickets c ON d.ticket_id = c.id WHERE c.id IS NULL;'
          );
          expect(s).toContain('3.4');
        });
        break;
      case '3.5':
        await act(async () => {
          const dbPath = Object.keys(app.ctx().campaign.databases)[0];
          const seedSql = app.ctx().campaign.databases[dbPath].seedSql;
          await executeUserQuery(
            dbPath,
            seedSql,
            'CREATE INDEX idx_src_hour ON packet_events(src_ip, event_hour);'
          );
          const s = await app.ctx().evaluateSqlSubmission(
            'CREATE INDEX idx_src_hour ON packet_events(src_ip, event_hour);'
          );
          expect(s).toContain('3.5');
        });
        break;
      case '4.1':
        act(() => {
          app.ctx().updateNetwork((prev) => {
            const next = structuredClone(prev);
            const ws = next.nodes.find((n) => n.id === 'ws')!;
            delete ws.hostsFile!['vault.helios.internal'];
            return next;
          });
        });
        await advance(10);
        break;
      case '4.2':
        act(() => {
          app.ctx().updateNetwork((prev) => {
            const next = structuredClone(prev);
            const ws = next.nodes.find((n) => n.id === 'ws')!;
            ws.routes![0].via = '10.42.1.1';
            return next;
          });
        });
        await advance(10);
        break;
      case '4.3':
        act(() => {
          app.ctx().updateNetwork((prev) => {
            const next = structuredClone(prev);
            const ws = next.nodes.find((n) => n.id === 'ws')!;
            ws.mask = 24;
            return next;
          });
        });
        await advance(10);
        break;
      case '4.4':
        act(() => {
          app.ctx().updateNetwork((prev) => {
            const next = structuredClone(prev);
            const gw = next.nodes.find((n) => n.id === 'gw-1')!;
            const allowRule = gw.firewall!.splice(2, 1)[0];
            gw.firewall!.unshift(allowRule);
            return next;
          });
        });
        await advance(10);
        break;
      case '4.5':
        act(() => {
          app.ctx().updateNetwork((prev) => {
            const next = structuredClone(prev);
            const vault = next.nodes.find((n) => n.id === 'vault')!;
            vault.services![0].bindAddress = '0.0.0.0';
            return next;
          });
        });
        await advance(10);
        runShell(
          app,
          'curl -i -H "Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJzdmNfYXVkaXQiLCJyb2xlIjoiYWRtaW4iLCJleHAiOjE4OTM0NTYwMDB9.helios_valid_sig_9941" http://vault.helios.internal:8443/final_trace.log > /home/maren/final_trace.log'
        );
        break;
    }
    if (options?.allowAdvanceTimers && id !== '1.1') {
      await advance(900);
    }
  };

  for (let i = 0; i <= stopIdx; i++) {
    await solveOne(orderedIds[i]);
  }
}

describe('End-to-End Case 01 Onboarding, Scripted Events, Save/Reload & Campaign Verification', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    installDomEnv();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('1. New game: mounts 3 tools, fires ev-c1-start once, unlocks progressively, completes 20/20', async () => {
    const app = mountTraceOS();

    expect(app.ctx().activeCampaignId).toBe('helios-01');
    expect(app.ctx().unlockedApps).toEqual(['term', 'manual', 'tracker']);
    expect(app.ctx().isAppUnlocked('hex')).toBe(false);
    expect(app.ctx().isAppUnlocked('sql')).toBe(false);
    expect(app.ctx().isAppUnlocked('net')).toBe(false);
    expect(app.ctx().isAppUnlocked('board')).toBe(false);
    expect(app.ctx().vfs['/home/maren/sync_buffer.tmp']).toBeDefined();
    expect(app.ctx().processes.some((p) => p.pid === 4821)).toBe(false);

    // Locked apps reject openApp cleanly with hint toast
    act(() => {
      app.ctx().openApp('hex');
    });
    expect(app.ctx().windows.some((w) => w.appId === 'hex')).toBe(false);
    expect(app.ctx().toasts.some((t) => t.title.includes('HexPeek Locked'))).toBe(true);

    // First discovery timing check (< 3 min player path: ls -la / cat .incident_checklist -> 1.1)
    const lsOut = runShell(app, 'ls -la');
    expect(lsOut.stdout).toContain('.incident_checklist');
    expect(lsOut.stdout).toContain('.journal_draft.txt');
    const clOut = runShell(app, 'cat .incident_checklist');
    expect(clOut.stdout).toContain('7741');

    // ev-c1-start fires after 350ms
    await advance(400);
    expect(app.ctx().activeCommsAlert?.id).toBe('msg-c1-start');
    expect(app.ctx().commsLog.map((m) => m.id)).toEqual(['msg-c1-start']);

    // Progress through all 20 objectives with live events firing
    await solveCase01UpTo(app, '1.1', { allowAdvanceTimers: true });
    expect(app.ctx().processes.some((p) => p.pid === 4821)).toBe(true);
    expect(app.ctx().vfs['/var/log/auth.log']).toBeDefined();
    expect(app.ctx().terminalBroadcasts.some((b) => b.eventId === 'ev-c1-remote-login')).toBe(true);

    await solveCase01UpTo(app, '1.2', { allowAdvanceTimers: true });
    // Note: since solveCase01UpTo runs 1.1..1.2 from start, 1.1 is already solved so only 1.2 runs
    expect(app.ctx().vfs['/home/maren/sync_buffer.tmp']).toBeUndefined();
    expect(app.ctx().isAppUnlocked('board')).toBe(true);

    // Solve 1.3..1.4 -> intruder warning + .intruder_msg.txt
    await solveCase01UpTo(app, '1.4', { allowAdvanceTimers: true });
    expect(app.ctx().vfs['/home/maren/.intruder_msg.txt']).toBeDefined();
    expect(app.ctx().commsLog.some((m) => m.id === 'msg-c1-intruder')).toBe(true);

    // Solve 1.5 -> HexPeek unlocks
    await solveCase01UpTo(app, '1.5', { allowAdvanceTimers: true });
    expect(app.ctx().isAppUnlocked('hex')).toBe(true);

    // Solve 2.1..2.2 -> QueryBench unlocks; 2.3 -> badge watch alert
    await solveCase01UpTo(app, '2.3', { allowAdvanceTimers: true });
    expect(app.ctx().isAppUnlocked('sql')).toBe(true);
    expect(app.ctx().commsLog.some((m) => m.id === 'alert-c1-badge')).toBe(true);

    // Solve 2.4..3.4 -> NetOps unlocks
    await solveCase01UpTo(app, '3.4', { allowAdvanceTimers: true });
    expect(app.ctx().isAppUnlocked('net')).toBe(true);

    // Complete 3.5..4.5 -> 20/20 + Finale modal
    await solveCase01UpTo(app, '4.5', { allowAdvanceTimers: true });
    expect(app.ctx().solvedIds).toHaveLength(20);
    expect(app.ctx().showFinaleModal).toBe(true);
    app.unmount();
  });

  it('2. Loading pre-update saves: handles empty/partial/full saves under new and legacy keys without false events', async () => {
    // 2A: Pre-update empty save with stale locked windows open
    localStorage.setItem(
      'traceos_save_v1_helios-01',
      JSON.stringify({
        version: 1,
        solvedIds: [],
        hintsRevealed: {},
        seenAlertIds: [],
        vfsDeltas: {},
        windows: [
          { id: 'w1', appId: 'term', title: 'TermSH', x: 10, y: 10, w: 600, h: 400, zIndex: 10, minimized: false, maximized: false },
          { id: 'w2', appId: 'hex', title: 'HexPeek', x: 20, y: 20, w: 600, h: 400, zIndex: 11, minimized: false, maximized: false },
          { id: 'w3', appId: 'net', title: 'NetOps', x: 30, y: 30, w: 600, h: 400, zIndex: 12, minimized: false, maximized: false },
        ],
      })
    );
    const appEmpty = mountTraceOS();
    expect(appEmpty.ctx().unlockedApps).toEqual(['term', 'manual', 'tracker']);
    expect(appEmpty.ctx().windows.map((w) => w.appId)).toEqual(['term']);
    await advance(400);
    expect(appEmpty.ctx().commsLog.map((m) => m.id)).toEqual(['msg-c1-start']);
    appEmpty.unmount();

    // 2B: Pre-update partial save under legacy key 'traceos_save_v1' with 1.1..1.3 solved (no triggeredEventIds, no processes)
    localStorage.clear();
    localStorage.setItem(
      'traceos_save_v1',
      JSON.stringify({
        version: 1,
        solvedIds: ['1.1', '1.2', '1.3'],
        hintsRevealed: { '1.2': 1 },
        seenAlertIds: [],
        vfsDeltas: {},
        windows: [
          { id: 'w1', appId: 'term', title: 'TermSH', x: 10, y: 10, w: 600, h: 400, zIndex: 10, minimized: false, maximized: false },
          { id: 'w2', appId: 'board', title: 'CaseBoard', x: 20, y: 20, w: 600, h: 400, zIndex: 11, minimized: false, maximized: false },
          { id: 'w3', appId: 'sql', title: 'QueryBench', x: 30, y: 30, w: 600, h: 400, zIndex: 12, minimized: false, maximized: false },
        ],
      })
    );
    const appPartial = mountTraceOS();
    expect(appPartial.ctx().solvedIds).toEqual(['1.1', '1.2', '1.3']);
    // Should unlock board (due to 1.2) + 3 initial, and prune locked sql window
    expect(appPartial.ctx().unlockedApps).toEqual(['term', 'board', 'manual', 'tracker']);
    expect(appPartial.ctx().windows.map((w) => w.appId)).toEqual(['term', 'board']);
    await advance(1000);
    // Crucial: must NOT replay old 1.1/1.2 events OR falsely fire ev-c1-killed-agent!
    expect(appPartial.ctx().commsLog).toHaveLength(0);
    expect(appPartial.ctx().vfs['/tmp/killed_agent_trace.log']).toBeUndefined();
    // Future 1.4+ events must still work
    runShell(appPartial, 'echo "192.168.14.99" > /tmp/attacker.txt');
    await advance(750);
    expect(appPartial.ctx().commsLog.map((m) => m.id)).toEqual(['msg-c1-intruder']);
    appPartial.unmount();

    // 2C: Pre-update completed save (20/20 solved, no triggeredEventIds)
    localStorage.clear();
    localStorage.setItem(
      'traceos_save_v1_helios-01',
      JSON.stringify({
        version: 1,
        solvedIds: CAMPAIGN_01.puzzles.map((p: PuzzleDef) => p.id),
        hintsRevealed: {},
        seenAlertIds: [],
        vfsDeltas: {},
      })
    );
    const appFull = mountTraceOS();
    expect(appFull.ctx().unlockedApps).toEqual([...ALL_APP_IDS]);
    await advance(1000);
    expect(appFull.ctx().commsLog).toHaveLength(0);
    appFull.unmount();
  });

  it('3. Skip Onboarding: unlocks all 7 apps immediately and persists across reloads & events', async () => {
    const app1 = mountTraceOS();
    await advance(400);
    expect(app1.ctx().onboardingSkipped).toBe(false);
    expect(app1.ctx().unlockedApps).toEqual(['term', 'manual', 'tracker']);

    act(() => {
      app1.ctx().skipOnboarding();
    });
    expect(app1.ctx().onboardingSkipped).toBe(true);
    expect(app1.ctx().unlockedApps).toEqual([...ALL_APP_IDS]);
    act(() => {
      app1.ctx().openApp('hex');
      app1.ctx().openApp('net');
    });
    expect(app1.ctx().windows.some((w) => w.appId === 'hex')).toBe(true);
    expect(app1.ctx().windows.some((w) => w.appId === 'net')).toBe(true);
    app1.unmount();

    // Reload and verify skip persists and subsequent events don't re-lock anything
    const app2 = mountTraceOS();
    expect(app2.ctx().onboardingSkipped).toBe(true);
    expect(app2.ctx().unlockedApps).toEqual([...ALL_APP_IDS]);
    await solveCase01UpTo(app2, '1.1', { allowAdvanceTimers: true });
    expect(app2.ctx().unlockedApps).toEqual([...ALL_APP_IDS]);
    expect(app2.ctx().commsLog.map((m) => m.id)).toEqual(['msg-c1-start', 'msg-c1-remote-login']);
    app2.unmount();
  });

  it('4. Reloading BEFORE, DURING, and AFTER every single scripted event never loses or duplicates events', async () => {
    // 4A. ev-c1-start (delay 350ms): reload DURING (<350ms), then AFTER (>350ms)
    let app = mountTraceOS();
    await advance(100); // interrupted during ev-c1-start
    expect(app.ctx().commsLog).toHaveLength(0);
    app.unmount();

    app = mountTraceOS();
    await advance(400); // completes once after reload
    expect(app.ctx().commsLog.map((m) => m.id)).toEqual(['msg-c1-start']);
    app.unmount();

    app = mountTraceOS(); // reload AFTER
    await advance(500);
    expect(app.ctx().commsLog.map((m) => m.id)).toEqual(['msg-c1-start']); // never repeats

    // 4B. Helper to verify BEFORE, DURING, AFTER for puzzle-triggered events
    const testReloadAroundPuzzleEvent = async (
      puzzleId: string,
      delayMs: number,
      expectedCommsId: string,
      solveFn: (a: MountedApp) => Promise<void>
    ) => {
      // Reload BEFORE trigger
      app.unmount();
      app = mountTraceOS();
      await advance(delayMs + 200);
      expect(app.ctx().commsLog.some((m) => m.id === expectedCommsId)).toBe(false);

      // Trigger puzzle, reload DURING delayMs (< delayMs)
      await solveFn(app);
      await advance(Math.max(10, Math.floor(delayMs / 3)));
      expect(app.ctx().commsLog.some((m) => m.id === expectedCommsId)).toBe(false);
      app.unmount();

      // Remount recovers the interrupted event cleanly
      app = mountTraceOS();
      await advance(delayMs + 200);
      expect(app.ctx().commsLog.filter((m) => m.id === expectedCommsId)).toHaveLength(1);

      // Reload AFTER event -> never repeats
      app.unmount();
      app = mountTraceOS();
      await advance(delayMs + 200);
      expect(app.ctx().commsLog.filter((m) => m.id === expectedCommsId)).toHaveLength(1);
    };

    // ev-c1-remote-login (1.1, 500ms)
    await testReloadAroundPuzzleEvent('1.1', 500, 'msg-c1-remote-login', async (a) => {
      act(() => {
        expect(a.ctx().submitFlag('1.1', '7741').ok).toBe(true);
      });
    });
    expect(app.ctx().processes.some((p) => p.pid === 4821)).toBe(true);

    // ev-c1-file-wipe-board (1.2, 800ms)
    await testReloadAroundPuzzleEvent('1.2', 800, 'msg-c1-board', async (a) => {
      act(() => {
        expect(a.ctx().submitFlag('1.2', 'svc_ci_runner').ok).toBe(true);
      });
    });
    expect(app.ctx().vfs['/home/maren/sync_buffer.tmp']).toBeUndefined();
    // Verify reload AFTER keeps sync_buffer.tmp deleted
    app.unmount();
    app = mountTraceOS();
    expect(app.ctx().vfs['/home/maren/sync_buffer.tmp']).toBeUndefined();

    // Solve 1.3 prerequisite (no event on 1.3)
    runShell(app, 'chmod +r /var/spool/quarantine/nightly.sh');

    // ev-c1-intruder-warn (1.4, 650ms)
    await testReloadAroundPuzzleEvent('1.4', 650, 'msg-c1-intruder', async (a) => {
      runShell(a, 'echo "192.168.14.99" > /tmp/attacker.txt');
    });
    expect(app.ctx().vfs['/home/maren/.intruder_msg.txt']).toBeDefined();

    // ev-c1-unlock-hex (1.5, 500ms)
    await testReloadAroundPuzzleEvent('1.5', 500, 'msg-c1-hex', async (a) => {
      act(() => {
        expect(a.ctx().submitFlag('1.5', 'helios_0247').ok).toBe(true);
      });
    });
    expect(app.ctx().isAppUnlocked('hex')).toBe(true);

    // Solve 2.1 prerequisite
    act(() => {
      expect(app.ctx().submitFlag('2.1', 'staging-db-04.internal').ok).toBe(true);
    });

    // ev-c1-unlock-sql (2.2, 450ms)
    await testReloadAroundPuzzleEvent('2.2', 450, 'msg-c1-sql', async (a) => {
      act(() => {
        expect(a.ctx().submitFlag('2.2', 'sqlite').ok).toBe(true);
      });
    });
    expect(app.ctx().isAppUnlocked('sql')).toBe(true);

    // ev-c1-badge-watch (2.3, 450ms)
    await testReloadAroundPuzzleEvent('2.3', 450, 'alert-c1-badge', async (a) => {
      act(() => {
        const next = { ...a.ctx().vfs };
        const cur = next['/home/maren/badge_photo.png'];
        if (cur && cur.type === 'file') {
          const copy = new Uint8Array(cur.data);
          copy[0] = 0x89;
          copy[1] = 0x50;
          copy[2] = 0x4e;
          copy[3] = 0x47;
          next['/home/maren/badge_photo.png'] = { ...cur, data: copy };
          a.ctx().updateVfs(next);
        }
      });
    });

    // Solve 2.4..3.3 prerequisites
    act(() => {
      expect(app.ctx().submitFlag('2.4', '1772256424').ok).toBe(true);
      expect(app.ctx().submitFlag('2.5', 'HELIOS_AUDIT_OK').ok).toBe(true);
    });
    await act(async () => {
      await app.ctx().evaluateSqlSubmission(
        "SELECT employee_id, timestamp FROM access_logs WHERE location = 'SERVER_ROOM_B' AND status = 'GRANTED' AND timestamp BETWEEN '02:00:00' AND '03:00:00';"
      );
      await app.ctx().evaluateSqlSubmission(
        "SELECT e.full_name, d.dept_name, e.approved_by FROM employees e JOIN departments d ON e.dept_id = d.id WHERE e.id = 'E-409';"
      );
      await app.ctx().evaluateSqlSubmission(
        "SELECT service_account, SUM(bytes_mb) AS total_mb FROM net_transfers WHERE transfer_date = '2026-11-15' GROUP BY service_account HAVING SUM(bytes_mb) > 500;"
      );
    });

    // ev-c1-unlock-net (3.4, 500ms)
    await testReloadAroundPuzzleEvent('3.4', 500, 'alert-c1-vault', async (a) => {
      await act(async () => {
        await a.ctx().evaluateSqlSubmission(
          'SELECT d.deploy_id, d.commit_hash, d.triggered_by FROM deploys d LEFT JOIN change_tickets c ON d.ticket_id = c.id WHERE c.id IS NULL;'
        );
      });
    });
    expect(app.ctx().isAppUnlocked('net')).toBe(true);

    // 4C. ev-c1-killed-agent (process_killed 4821, 180ms): BEFORE -> DURING -> AFTER
    app.unmount();
    app = mountTraceOS();
    await advance(300);
    expect(app.ctx().commsLog.some((m) => m.id === 'msg-c1-killed-4821')).toBe(false);

    act(() => {
      expect(app.ctx().killProcess(4821)).toBe(true);
    });
    await advance(50); // DURING 180ms delay
    expect(app.ctx().commsLog.some((m) => m.id === 'msg-c1-killed-4821')).toBe(false);
    app.unmount();

    app = mountTraceOS();
    await advance(250);
    expect(app.ctx().commsLog.filter((m) => m.id === 'msg-c1-killed-4821')).toHaveLength(1);
    expect(app.ctx().vfs['/tmp/killed_agent_trace.log']).toBeDefined();

    // Reload AFTER -> never repeats
    app.unmount();
    app = mountTraceOS();
    await advance(300);
    expect(app.ctx().commsLog.filter((m) => m.id === 'msg-c1-killed-4821')).toHaveLength(1);
    expect(app.ctx().processes.some((p) => p.pid === 4821)).toBe(false);
    app.unmount();
  });

  it('5. Killing PID 4821 early, late, or never keeps Case 01 100% solvable', async () => {
    // 5A: Kill EARLY (right after 1.1, before 1.2)
    let app = mountTraceOS();
    await advance(400);
    await solveCase01UpTo(app, '1.1', { allowAdvanceTimers: true, kill4821After11: true });
    expect(app.ctx().processes.some((p) => p.pid === 4821)).toBe(false);
    expect(app.ctx().vfs['/tmp/killed_agent_trace.log']).toBeDefined();
    // Killing protected PID 1 or already-dead 4821 fails safely
    act(() => {
      expect(app.ctx().killProcess(1)).toBe(false);
      expect(app.ctx().killProcess(4821)).toBe(false);
    });
    await solveCase01UpTo(app, '4.5', { allowAdvanceTimers: true });
    expect(app.ctx().solvedIds).toHaveLength(20);
    app.unmount();

    // 5B: Kill LATE (keep 4821 alive until after 3.4, then kill before Chapter 4)
    localStorage.clear();
    app = mountTraceOS();
    await advance(400);
    await solveCase01UpTo(app, '3.4', { allowAdvanceTimers: true, kill4821After11: false });
    expect(app.ctx().processes.some((p) => p.pid === 4821)).toBe(true);
    act(() => {
      expect(app.ctx().killProcess(4821)).toBe(true);
    });
    await advance(250);
    expect(app.ctx().vfs['/tmp/killed_agent_trace.log']).toBeDefined();
    await solveCase01UpTo(app, '4.5', { allowAdvanceTimers: true });
    expect(app.ctx().solvedIds).toHaveLength(20);
    app.unmount();

    // 5C: Kill NEVER (complete 1.1..4.5 without touching PID 4821)
    localStorage.clear();
    app = mountTraceOS();
    await advance(400);
    await solveCase01UpTo(app, '4.5', { allowAdvanceTimers: true, kill4821After11: false });
    expect(app.ctx().solvedIds).toHaveLength(20);
    expect(app.ctx().processes.some((p) => p.pid === 4821)).toBe(true);
    const finalNode = app.ctx().vfs['/home/maren/final_trace.log'];
    expect(finalNode?.type).toBe('file');
    if (finalNode?.type === 'file') {
      expect(bytesToUtf8(finalNode.data)).toContain('HELIOS_WHISTLEBLOWER_BUNDLE_2026_VERIFIED');
    }
    app.unmount();
  });

  it('6. Case reset: clears save, VFS deltas, processes, TermSH cwd/scrollback, unlocks, and restarts onboarding', async () => {
    const app = mountTraceOS(true);
    await advance(400);

    // Interact with TermSH (cd + command in scrollback) and solve up to 1.4
    const inputEl = app.container.querySelectorAll('input').find((el) => el.getAttribute('aria-label') === 'Terminal command input') as unknown as FakeNode;
    expect(inputEl).toBeDefined();

    await solveCase01UpTo(app, '1.4', { allowAdvanceTimers: true, kill4821After11: true });
    act(() => {
      app.ctx().skipOnboarding();
    });
    expect(app.ctx().solvedIds).toContain('1.4');
    expect(app.ctx().vfs['/home/maren/sync_buffer.tmp']).toBeUndefined();
    expect(app.ctx().vfs['/home/maren/.intruder_msg.txt']).toBeDefined();
    expect(app.ctx().vfs['/tmp/killed_agent_trace.log']).toBeDefined();
    expect(app.ctx().onboardingSkipped).toBe(true);

    // Trigger TermSH clear check via campaignResetNonce + textContent verification
    const nonceBefore = app.ctx().campaignResetNonce;
    await act(async () => {
      await app.ctx().resetCampaign();
    });
    await advance(400);

    expect(app.ctx().campaignResetNonce).toBe(nonceBefore + 1);
    expect(app.ctx().solvedIds).toEqual([]);
    expect(app.ctx().onboardingSkipped).toBe(false);
    expect(app.ctx().unlockedApps).toEqual(['term', 'manual', 'tracker']);
    expect(app.ctx().vfs['/home/maren/sync_buffer.tmp']).toBeDefined();
    expect(app.ctx().vfs['/home/maren/.intruder_msg.txt']).toBeUndefined();
    expect(app.ctx().vfs['/var/log/auth.log']).toBeUndefined();
    expect(app.ctx().vfs['/tmp/killed_agent_trace.log']).toBeUndefined();
    expect(app.ctx().processes.some((p) => p.pid === 4821)).toBe(false);
    // TermSH should have freshly printed Case 01 bootMotd and no leftover old broadcasts
    expect(app.container.textContent).toContain('Compliance Hold #7741');
    expect(app.container.textContent).not.toContain('Stop probing 192.168.14.99');
    // ev-c1-start fires once again after reset
    expect(app.ctx().commsLog.map((m) => m.id)).toEqual(['msg-c1-start']);

    // Reload after reset stays clean at baseline
    app.unmount();
    const appReloaded = mountTraceOS();
    await advance(400);
    expect(appReloaded.ctx().solvedIds).toEqual([]);
    expect(appReloaded.ctx().unlockedApps).toEqual(['term', 'manual', 'tracker']);
    expect(appReloaded.ctx().commsLog.map((m) => m.id)).toEqual(['msg-c1-start']);
    appReloaded.unmount();
  });

  it('7. Switching Case 01 <-> Case 02 cancels pending timers, isolates state, and restores cleanly', async () => {
    // Also verify legacy 'campaign-01' active campaign key normalizes to 'helios-01'
    localStorage.setItem('traceos_active_campaign', 'campaign-01');
    let app = mountTraceOS();
    expect(app.ctx().activeCampaignId).toBe('helios-01');
    await advance(400);

    // Solve 1.1 in Case 01 and immediately switch to Case 02 BEFORE 500ms timer fires
    act(() => {
      expect(app.ctx().submitFlag('1.1', '7741').ok).toBe(true);
      app.ctx().switchCampaign('campaign-02');
    });
    expect(app.ctx().activeCampaignId).toBe('campaign-02');
    expect(app.ctx().campaign.campaignId).toBe(CAMPAIGN_02.campaignId);
    expect(app.ctx().unlockedApps).toEqual([...ALL_APP_IDS]);

    // Advancing 1000ms must NOT leak Case 01's PID 4821 or broadcasts into Case 02
    await advance(1000);
    expect(app.ctx().processes.some((p) => p.pid === 4821)).toBe(false);
    expect(app.ctx().terminalBroadcasts).toHaveLength(0);
    expect(app.ctx().commsLog).toHaveLength(0);

    // Solve Case 02 c2.1 & c2.2 -> triggers Case 02 alert-c2-intruder once
    act(() => {
      expect(app.ctx().submitFlag('c2.1', '198.51.100.77').ok).toBe(true);
    });
    runShell(app, 'echo "10.88.4.19" > /tmp/c2_intruder.txt');
    await advance(350);
    expect(app.ctx().commsLog.map((m) => m.id)).toEqual(['alert-c2-intruder']);

    // Reload on Case 02 stays on Case 02 without duplicating alert
    app.unmount();
    app = mountTraceOS();
    expect(app.ctx().activeCampaignId).toBe('campaign-02');
    expect(app.ctx().solvedIds).toEqual(['c2.1', 'c2.2']);
    expect(app.ctx().commsLog.map((m) => m.id)).toEqual(['alert-c2-intruder']);

    // Switch back to Case 01 -> restores Case 01 state and recovers interrupted ev-c1-remote-login!
    act(() => {
      app.ctx().switchCampaign('helios-01');
    });
    expect(app.ctx().activeCampaignId).toBe('helios-01');
    expect(app.ctx().solvedIds).toEqual(['1.1']);
    await advance(600);
    expect(app.ctx().processes.some((p) => p.pid === 4821)).toBe(true);
    expect(app.ctx().commsLog.map((m) => m.id)).toEqual(['msg-c1-start', 'msg-c1-remote-login']);
    app.unmount();
  });
});
