import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { validatePersistedSave } from '../../../api/_lib/validation';
import { CaseTracker } from '../../apps/CaseTracker';
import { TermSH } from '../../apps/TermSH';
import { CAMPAIGN_01 } from '../../content/campaigns';
import { CASE01_ENDINGS } from '../../content/case01Endings';
import { Desktop } from '../../os/Desktop';
import { ALL_APP_IDS } from '../events';
import {
  areSavesEquivalent,
  CASE01_ENDING_CHOICES,
  type Case01EndingChoice,
  hasMeaningfulProgress,
  type PersistedSave,
  readStoredCase01Ending,
  readStoredSave,
  writeStoredSave,
} from '../saveTypes';
import { executeShellCommand } from '../shell/commands';
import { TraceOSProvider, useTraceOS, type TraceOSContextValue } from '../store';
import { bytesToUtf8 } from '../vfs';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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
  selected?: boolean;
  options: FakeNode[];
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
    disabled: false,
    selected: false,
    get options() {
      return children.filter((c) => c.tagName === 'OPTION');
    },
    className: '',
    scrollTop: 0,
    scrollHeight: 0,
    get nodeValue() {
      return nodeType === 3 || nodeType === 8 ? nodeVal : null;
    },
    set nodeValue(val: string | null) {
      nodeVal = val ?? '';
    },
    get data() {
      return nodeVal;
    },
    set data(val: string) {
      nodeVal = val ?? '';
    },
    get textContent() {
      if (nodeType === 3 || nodeType === 8) return nodeVal;
      return children.map((c) => c.textContent).join('');
    },
    set textContent(val: string) {
      if (nodeType === 3 || nodeType === 8) {
        nodeVal = val ?? '';
      } else {
        children.length = 0;
        if (val) {
          const t = makeFakeNode(ownerDocument, 3, '#text', val);
          t.parentNode = node;
          children.push(t);
        }
      }
    },
    get firstChild() {
      return children[0] || null;
    },
    get lastChild() {
      return children[children.length - 1] || null;
    },
    nextSibling: null,
    previousSibling: null,
    appendChild(child: FakeNode) {
      if (child.nodeType === 11) {
        const moved = [...child.childNodes];
        for (const m of moved) {
          child.removeChild(m);
          node.appendChild(m);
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
      if (!ref) return node.appendChild(child);
      if (child.nodeType === 11) {
        const moved = [...child.childNodes];
        for (const m of moved) {
          child.removeChild(m);
          node.insertBefore(m, ref);
        }
        return child;
      }
      if (child.parentNode) child.parentNode.removeChild(child);
      const idx = children.indexOf(ref);
      child.parentNode = node;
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
        child.previousSibling = null;
        child.nextSibling = null;
        syncLinks();
      }
      return child;
    },
    setAttribute(k: string, v: string) {
      attrs.set(k, String(v));
      if (k === 'disabled') node.disabled = true;
    },
    getAttribute(k: string) {
      return attrs.has(k) ? attrs.get(k)! : null;
    },
    removeAttribute(k: string) {
      attrs.delete(k);
      if (k === 'disabled') node.disabled = false;
    },
    addEventListener(type: string, fn: (ev: unknown) => void) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, fn: (ev: unknown) => void) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev: Record<string, unknown> & { type: string }) {
      const target = (ev.target as FakeNode) || node;
      let cur: FakeNode | null = node;
      while (cur) {
        const set = cur.listeners.get(ev.type);
        if (set) {
          for (const fn of set) fn({ ...ev, target, currentTarget: cur });
        }
        cur = ev.bubbles !== false ? cur.parentNode : null;
      }
      if (ev.bubbles !== false && ownerDocument) {
        ownerDocument.dispatchEvent({ ...ev, target, currentTarget: ownerDocument } as unknown as {
          type: string;
        });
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
      const targetTag = selector.toUpperCase();
      const out: FakeNode[] = [];
      const walk = (cur: FakeNode) => {
        if (cur.tagName === targetTag) out.push(cur);
        for (const ch of cur.childNodes) walk(ch);
      };
      for (const ch of children) walk(ch);
      return out;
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

function installBrowserEnvironment() {
  const local = createMemoryStorage();
  const session = createMemoryStorage();
  session.setItem('traceos_booted_session', '1');
  const docListeners = new Map<string, Set<(ev: unknown) => void>>();
  const winListeners = new Map<string, Set<(ev: unknown) => void>>();

  const fakeDoc = {
    nodeType: 9,
    nodeName: '#document',
    defaultView: null as unknown,
    documentElement: null as unknown as FakeNode,
    body: null as unknown as FakeNode,
    activeElement: null as FakeNode | null,
    createElement(tag: string) {
      return makeFakeNode(fakeDoc, 1, tag);
    },
    createElementNS(ns: string, tag: string) {
      const el = makeFakeNode(fakeDoc, 1, tag);
      el.namespaceURI = ns;
      return el;
    },
    createTextNode(text: string) {
      return makeFakeNode(fakeDoc, 3, '#text', text);
    },
    createComment(text: string) {
      return makeFakeNode(fakeDoc, 8, '#comment', text);
    },
    createDocumentFragment() {
      return makeFakeNode(fakeDoc, 11, '#document-fragment');
    },
    addEventListener(type: string, fn: (ev: unknown) => void) {
      let set = docListeners.get(type);
      if (!set) {
        set = new Set();
        docListeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, fn: (ev: unknown) => void) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev: { type: string }) {
      docListeners.get(ev.type)?.forEach((fn) => fn(ev));
      return true;
    },
  } as FakeDocument;

  const fakeHtml = makeFakeNode(fakeDoc, 1, 'html');
  const fakeBody = makeFakeNode(fakeDoc, 1, 'body');
  fakeHtml.appendChild(fakeBody);
  fakeDoc.documentElement = fakeHtml;
  fakeDoc.body = fakeBody;

  const fakeWindow = {
    innerWidth: 1440,
    innerHeight: 900,
    document: fakeDoc,
    localStorage: local,
    sessionStorage: session,
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
    addEventListener(type: string, fn: (ev: unknown) => void) {
      let set = winListeners.get(type);
      if (!set) {
        set = new Set();
        winListeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, fn: (ev: unknown) => void) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev: { type: string }) {
      winListeners.get(ev.type)?.forEach((fn) => fn(ev));
      return true;
    },
    navigator: { onLine: true, userActivation: { hasBeenActive: false } },
    location: { origin: 'http://localhost:3000', href: 'http://localhost:3000/', search: '' },
    history: { replaceState: () => undefined },
  };
  fakeDoc.defaultView = fakeWindow;

  class DummyDomClass {}
  Object.assign(fakeWindow, {
    Node: DummyDomClass,
    Element: DummyDomClass,
    HTMLElement: DummyDomClass,
    HTMLIFrameElement: DummyDomClass,
  });

  const g = globalThis as unknown as Record<string, unknown>;
  g.window = fakeWindow;
  g.document = fakeDoc;
  g.localStorage = local;
  g.sessionStorage = session;
  g.Node = DummyDomClass;
  g.Element = DummyDomClass;
  g.HTMLElement = DummyDomClass;
  g.HTMLIFrameElement = DummyDomClass;
  Object.defineProperty(globalThis, 'navigator', {
    value: fakeWindow.navigator,
    configurable: true,
  });

  return { container: fakeBody, localStorage: local };
}

function mountApp(container: FakeNode, withDesktopUi = false) {
  let latestCtx: TraceOSContextValue | null = null;
  const Harness = () => {
    latestCtx = useTraceOS();
    if (!withDesktopUi) {
      return (
        <>
          <TermSH />
          <CaseTracker />
        </>
      );
    }
    return <Desktop />;
  };

  const mountNode = document.createElement('div') as unknown as FakeNode;
  container.appendChild(mountNode);
  const root: Root = createRoot(mountNode as unknown as HTMLElement);
  act(() => {
    root.render(
      <TraceOSProvider>
        <Harness />
      </TraceOSProvider>
    );
  });

  return {
    ctx: () => {
      if (!latestCtx) throw new Error('Context not initialized');
      return latestCtx;
    },
    rootNode: mountNode,
    unmount: () => {
      act(() => {
        root.unmount();
      });
    },
  };
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function findButtonsByText(root: FakeNode, substring: string): FakeNode[] {
  return root
    .querySelectorAll('button')
    .filter((btn) => btn.textContent.includes(substring));
}

describe('Case 01 Branching Endings & Case 02 Reflection', () => {
  let env: ReturnType<typeof installBrowserEnvironment>;

  beforeEach(() => {
    vi.useFakeTimers();
    env = installBrowserEnvironment();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('persists case01EndingChoice in saveTypes and validates safely in API sanitizer', () => {
    const emptySave: PersistedSave = { version: 1, solvedIds: [], hintsRevealed: {}, vfsDeltas: {} };
    expect(hasMeaningfulProgress(emptySave)).toBe(false);

    const ceoSave: PersistedSave = {
      version: 1,
      solvedIds: ['4.5'],
      hintsRevealed: {},
      vfsDeltas: {},
      case01EndingChoice: 'ceo',
    };
    const policeSave: PersistedSave = {
      version: 1,
      solvedIds: ['4.5'],
      hintsRevealed: {},
      vfsDeltas: {},
      case01EndingChoice: 'police',
    };
    expect(
      hasMeaningfulProgress({
        version: 1,
        solvedIds: [],
        hintsRevealed: {},
        vfsDeltas: {},
        case01EndingChoice: 'ceo',
      })
    ).toBe(true);
    expect(areSavesEquivalent(ceoSave, policeSave)).toBe(false);
    expect(areSavesEquivalent(ceoSave, { ...ceoSave })).toBe(true);

    const validatedPolice = validatePersistedSave({
      version: 1,
      solvedIds: ['1.1', '4.5'],
      hintsRevealed: {},
      vfsDeltas: {},
      case01EndingChoice: 'police',
    });
    expect(validatedPolice.ok).toBe(true);
    if (validatedPolice.ok) {
      expect(validatedPolice.save.case01EndingChoice).toBe('police');
    }

    const validatedInvalidChoice = validatePersistedSave({
      version: 1,
      solvedIds: ['4.5'],
      hintsRevealed: {},
      vfsDeltas: {},
      case01EndingChoice: 'rogue_hacker',
    });
    expect(validatedInvalidChoice.ok).toBe(true);
    if (validatedInvalidChoice.ok) {
      expect(validatedInvalidChoice.save.case01EndingChoice).toBeUndefined();
    }
  });

  it('presents 3 recipient choices at Case 01 finale and gates Case 02 launch until chosen', async () => {
    const app = mountApp(env.container, true);
    await advance(400);

    expect(app.ctx().case01EndingChoice).toBeNull();

    // Open finale dossier modal on Case 01
    act(() => {
      app.ctx().setShowFinaleModal(true);
    });

    const text = env.container.textContent;
    expect(text).toContain('Incident #7741 Verified — Choose Evidence Recipient');
    expect(text).toContain('Helios CEO · Henrik Lindholm');
    expect(text).toContain('Federal Cyber Crime Taskforce');
    expect(text).toContain('The Civic Ledger · Clara Vance');

    const sendCeoBtn = findButtonsByText(env.container, 'Send to Helios CEO')[0];
    const sendPoliceBtn = findButtonsByText(env.container, 'Send to Cyber Police')[0];
    const sendPressBtn = findButtonsByText(env.container, 'Send to Journalist')[0];
    expect(sendCeoBtn).toBeTruthy();
    expect(sendPoliceBtn).toBeTruthy();
    expect(sendPressBtn).toBeTruthy();

    const launchBtnBefore = findButtonsByText(env.container, 'Launch Case 02')[0];
    expect(launchBtnBefore).toBeTruthy();
    expect(launchBtnBefore.disabled).toBe(true);

    app.unmount();
  });

  it.each(CASE01_ENDING_CHOICES)(
    'writes distinct ending, persists across reload, reflects in Case 02, and isolates resets (%s)',
    async (choice: Case01EndingChoice) => {
      const def = CASE01_ENDINGS[choice];
      env = installBrowserEnvironment();
      // Pre-seed Case 01 with all prerequisite puzzles solved (all except final 4.5)
      writeStoredSave('helios-01', {
        version: 1,
        solvedIds: CAMPAIGN_01.puzzles.filter((p) => p.id !== '4.5').map((p) => p.id),
        hintsRevealed: {},
        vfsDeltas: {},
        unlockedApps: [...ALL_APP_IDS],
        onboardingSkipped: true,
      });

      let app = mountApp(env.container, true);
      await advance(400);

      // Repair final vault network path and fetch final_trace.log to solve Objective 4.5 genuinely
      act(() => {
        app.ctx().updateNetwork((prev) => {
          const next = structuredClone(prev);
          const ws = next.nodes.find((n) => n.id === 'ws')!;
          delete ws.hostsFile!['vault.helios.internal'];
          ws.routes![0].via = '10.42.1.1';
          ws.mask = 24;
          const gw = next.nodes.find((n) => n.id === 'gw-1')!;
          const allowRule = gw.firewall!.splice(2, 1)[0];
          gw.firewall!.unshift(allowRule);
          const vault = next.nodes.find((n) => n.id === 'vault')!;
          vault.services![0].bindAddress = '0.0.0.0';
          return next;
        });
      });
      await advance(20);
      act(() => {
        const res = executeShellCommand(
          'curl -i -H "Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJzdmNfYXVkaXQiLCJyb2xlIjoiYWRtaW4iLCJleHAiOjE4OTM0NTYwMDB9.helios_valid_sig_9941" http://vault.helios.internal:8443/final_trace.log > /home/maren/final_trace.log',
          {
            cwd: '/home/maren',
            vfs: app.ctx().vfs,
            gitRepos: app.ctx().campaign.gitRepos,
            network: app.ctx().network,
            processes: app.ctx().processes,
          }
        );
        if (res.vfs) app.ctx().updateVfs(res.vfs);
      });
      await advance(20);
      expect(app.ctx().solvedIds).toContain('4.5');
      expect(app.ctx().showFinaleModal).toBe(true);

      // Trigger selection via the real UI button in the modal (bubbling to React root)
      const targetBtn = findButtonsByText(env.container, `Send to ${def.shortLabel}`)[0];
      expect(targetBtn).toBeTruthy();
      act(() => {
        (targetBtn.dispatchEvent as unknown as (ev: Record<string, unknown>) => boolean)({
          type: 'click',
          bubbles: true,
          cancelable: true,
          nativeEvent: { type: 'click' },
          preventDefault: () => undefined,
          stopPropagation: () => undefined,
        });
      });
      await advance(50);

      expect(app.ctx().case01EndingChoice).toBe(choice);
      expect(env.container.textContent).toContain(def.endingHeadline);
      expect(env.container.textContent).toContain(def.endingParagraphs[0]);
      expect(env.container.textContent).toContain(def.endingParagraphs[1]);

      const receiptNode = app.ctx().vfs['/home/maren/evidence_transmission_receipt.txt'];
      expect(receiptNode && receiptNode.type === 'file').toBe(true);
      if (receiptNode && receiptNode.type === 'file') {
        expect(bytesToUtf8(receiptNode.data)).toContain(def.recipientAddress);
      }

      const launchBtnAfter = findButtonsByText(env.container, 'Launch Case 02')[0];
      expect(launchBtnAfter.disabled).toBe(false);

      // Verify persistence in both mirror key and Case 01 save
      expect(readStoredCase01Ending()).toBe(choice);
      expect(readStoredSave('helios-01')?.case01EndingChoice).toBe(choice);

      // Reload app while still in Case 01 and confirm choice survives
      app.unmount();
      app = mountApp(env.container, true);
      await advance(300);
      expect(app.ctx().case01EndingChoice).toBe(choice);
      expect(readStoredCase01Ending()).toBe(choice);

      // Launch Case 02 and check CaseTracker, TermSH, VFS, and Comms reflection
      app.unmount();
      app = mountApp(env.container, false);
      act(() => {
        app.ctx().switchCampaign('campaign-02');
      });
      await advance(400);

      expect(app.ctx().activeCampaignId).toBe('campaign-02');
      expect(app.ctx().case01EndingChoice).toBe(choice);

      // Case 02 dynamic VFS seed files
      const c2Readme = app.ctx().vfs['/home/maren/README_IF_MISSING.txt'];
      const c2Outcome = app.ctx().vfs['/home/maren/case01_outcome.txt'];
      expect(c2Readme && c2Readme.type === 'file').toBe(true);
      expect(c2Outcome && c2Outcome.type === 'file').toBe(true);
      if (c2Readme?.type === 'file') {
        expect(bytesToUtf8(c2Readme.data)).toBe(def.case02BriefingReadme);
      }
      if (c2Outcome?.type === 'file') {
        expect(bytesToUtf8(c2Outcome.data)).toBe(def.case02OutcomeFileText);
      }

      // Dynamic Case 02 opening comms alert delivered once
      expect(app.ctx().commsLog.map((m) => m.id)).toEqual([def.case02OpeningCommsAlert.id]);
      expect(app.ctx().activeCommsAlert?.title).toBe(def.case02OpeningCommsAlert.title);

      // TermSH boot banner & CaseTracker disposition reflected
      expect(app.rootNode.textContent).toContain(def.case02DispositionTag);
      expect(app.rootNode.textContent).toContain(def.case02TrackerDispatches[1].subject);
      expect(app.rootNode.textContent).toContain(def.case02BootMotd.split('\n')[1]);

      // Reload Case 02: alert is NOT duplicated and dynamic files remain
      app.unmount();
      app = mountApp(env.container, false);
      await advance(400);
      expect(app.ctx().commsLog.map((m) => m.id)).toEqual([def.case02OpeningCommsAlert.id]);
      expect(app.ctx().case01EndingChoice).toBe(choice);

      // Reset Case 02: must preserve Case 01 choice!
      await act(async () => {
        await app.ctx().resetCampaign();
      });
      await advance(350);
      expect(app.ctx().case01EndingChoice).toBe(choice);
      expect(readStoredCase01Ending()).toBe(choice);
      expect(app.ctx().commsLog.map((m) => m.id)).toEqual([def.case02OpeningCommsAlert.id]);

      // Check Case 02 Finale dossier copy reflects Case 01 aftermath
      app.unmount();
      app = mountApp(env.container, true);
      act(() => {
        app.ctx().setShowFinaleModal(true);
      });
      expect(env.container.textContent).toContain(def.case02FinaleHeadline);
      expect(env.container.textContent).toContain(def.case02FinaleAftermath);

      // Switch back to Case 01 and reset Case 01: clears choice completely
      act(() => {
        app.ctx().switchCampaign('helios-01');
      });
      await act(async () => {
        await app.ctx().resetCampaign();
      });
      expect(app.ctx().case01EndingChoice).toBeNull();
      expect(readStoredCase01Ending()).toBeNull();
      expect(readStoredSave('helios-01')?.case01EndingChoice).toBeUndefined();

      app.unmount();
    }
  );
});
