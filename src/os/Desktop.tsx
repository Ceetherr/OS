import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  FileText,
  FolderOpen,
  Lock,
  Monitor,
  Newspaper,
  Palette,
  Radio,
  Scale,
  Send,
  ShieldCheck,
  Terminal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { CaseBoard } from '../apps/CaseBoard';
import { CaseTracker } from '../apps/CaseTracker';
import { FieldManual } from '../apps/FieldManual';
import { HexPeek } from '../apps/HexPeek';
import { NetOps } from '../apps/NetOps';
import { QueryBench } from '../apps/QueryBench';
import { TermSH } from '../apps/TermSH';
import { CASE01_ENDINGS } from '../content/case01Endings';
import { scheduleBootUpAudioOnFirstInteraction } from '../engine/audio';
import { CASE01_ENDING_CHOICES, type Case01EndingChoice } from '../engine/saveTypes';
import { useTraceOS } from '../engine/store';
import { THEMES } from '../engine/themes';
import { bytesToUtf8 } from '../engine/vfs';
import type { AppId, WindowState } from '../types/window';
import { AccountModal } from './AccountModal';
import { TrayMonitorPopover } from './StatusBar';
import { APP_META, Taskbar } from './Taskbar';
import { ThemeAppIcon } from './ThemeIcons';
import { WindowFrame } from './WindowFrame';

const BOOT_KEY = 'traceos_booted_session';

export function Desktop() {
  const {
    windows,
    activeWindowId,
    openApp,
    toasts,
    dismissToast,
    activeCommsAlert,
    dismissCommsAlert,
    showFinaleModal,
    setShowFinaleModal,
    vfs,
    solvedIds,
    hintsRevealed,
    campaign,
    activeCampaignId,
    switchCampaign,
    resetCampaign,
    crtEnabled,
    setCrtEnabled,
    soundEnabled,
    setSoundEnabled,
    soundVolume,
    setSoundVolume,
    themeId,
    setThemeId,
    isAppUnlocked,
    case01EndingChoice,
    chooseCase01Ending,
  } = useTraceOS();

  const [showReadme, setShowReadme] = useState(false);
  const [showEvidenceFolder, setShowEvidenceFolder] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [trayOpen, setTrayOpen] = useState(false);
  const [booting, setBooting] = useState<boolean>(() => {
    try {
      return !sessionStorage.getItem(BOOT_KEY);
    } catch {
      return false;
    }
  });
  const [bootStep, setBootStep] = useState(0);

  useEffect(() => {
    return scheduleBootUpAudioOnFirstInteraction();
  }, []);

  useEffect(() => {
    if (!booting) return;
    const t1 = setTimeout(() => setBootStep(1), 220);
    const t2 = setTimeout(() => setBootStep(2), 520);
    const t3 = setTimeout(() => setBootStep(3), 900);
    const t4 = setTimeout(() => {
      setBooting(false);
      try {
        sessionStorage.setItem(BOOT_KEY, '1');
      } catch {
        // ignore
      }
    }, 1450);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        setBooting(false);
        try {
          sessionStorage.setItem(BOOT_KEY, '1');
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      clearTimeout(t4);
      window.removeEventListener('keydown', onKey);
    };
  }, [booting]);

  const dismissBoot = () => {
    setBooting(false);
    try {
      sessionStorage.setItem(BOOT_KEY, '1');
    } catch {
      // ignore
    }
  };

  const renderApp = (appId: AppId, payload?: WindowState['payload']) => {
    switch (appId) {
      case 'term':
        return <TermSH />;
      case 'hex':
        return <HexPeek initialFile={payload?.filePath} />;
      case 'sql':
        return <QueryBench initialSql={payload?.sqlPreset} />;
      case 'net':
        return <NetOps initialTab={payload?.tab} />;
      case 'board':
        return <CaseBoard />;
      case 'manual':
        return <FieldManual initialPageId={payload?.manualPageId} />;
      case 'tracker':
        return <CaseTracker />;
    }
  };

  const isCase02 = activeCampaignId === 'campaign-02';
  const readmeNode = vfs['/home/maren/README_IF_MISSING.txt'];
  const readmeText =
    readmeNode && readmeNode.type === 'file' ? bytesToUtf8(readmeNode.data) : '';

  const finalLogPath = isCase02 ? '/home/maren/c2_containment.log' : '/home/maren/final_trace.log';
  const finalLogNode = vfs[finalLogPath];
  const finalLogText =
    finalLogNode && finalLogNode.type === 'file' ? bytesToUtf8(finalLogNode.data) : '';

  const totalHintsUsed = Object.values(hintsRevealed).reduce((sum, n) => sum + n, 0);
  const selectedEnding = case01EndingChoice ? CASE01_ENDINGS[case01EndingChoice] : null;

  const endingIcons: Record<Case01EndingChoice, React.ReactNode> = {
    ceo: <Building2 className="w-4 h-4 shrink-0" style={{ color: 'var(--t-warning)' }} />,
    police: <Scale className="w-4 h-4 shrink-0" style={{ color: 'var(--t-info)' }} />,
    journalist: <Newspaper className="w-4 h-4 shrink-0" style={{ color: 'var(--t-success)' }} />,
  };

  const toastDockRef = useRef<HTMLDivElement>(null);
  const commsDockRef = useRef<HTMLElement>(null);
  const [toastPos, setToastPos] = useState<{ left: number; top: number }>({ left: 148, top: 14 });
  const [commsPos, setCommsPos] = useState<{ left: number; top: number }>({ left: 148, top: 560 });

  const recomputeNotificationPositions = useCallback(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const topBound = 12;
    const bottomBound = vh - 56;
    const dockW = Math.min(390, Math.max(260, vw - 24));
    const leftSafe = vw >= 640 ? 148 : 12;
    const rightSafe = Math.max(12, vw - 12 - dockW);
    const centerSafe = Math.max(12, Math.floor((vw - dockW) / 2));

    const rectIntersectArea = (
      a: { left: number; top: number; right: number; bottom: number },
      b: { left: number; top: number; right: number; bottom: number }
    ) => {
      const ix = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
      const iy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
      return ix * iy;
    };

    const queryBoxes = (selector: string) =>
      typeof document.querySelectorAll === 'function'
        ? Array.from(document.querySelectorAll(selector))
            .map((el) => (typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null))
            .filter((r): r is DOMRect => Boolean(r && r.width > 0 && r.height > 0))
        : [];

    const objRects = queryBoxes('[data-objective-region="true"]');
    const termPromptRects = queryBoxes('[data-terminal-prompt="true"]');
    const trackerRects = queryBoxes('[data-window-app="tracker"]');
    const termWinRects = queryBoxes('[data-window-app="term"]');

    const pickBestBox = (
      h: number,
      avoidBoxes: Array<{ left: number; top: number; right: number; bottom: number }>,
      preferBottom: boolean
    ) => {
      const safeH = Math.min(Math.max(70, h), Math.max(70, bottomBound - topBound));
      const yTop = topBound;
      const yBottom = Math.max(topBound, bottomBound - safeH);
      const yMid = Math.min(yBottom, topBound + Math.floor((bottomBound - topBound - safeH) * 0.42));

      const rawSlots = preferBottom
        ? [
            { left: rightSafe, top: yBottom, penalty: 0 },
            { left: leftSafe, top: yBottom, penalty: 1 },
            { left: rightSafe, top: yTop, penalty: 2 },
            { left: leftSafe, top: yTop, penalty: 3 },
            { left: centerSafe, top: yBottom, penalty: 4 },
            { left: centerSafe, top: yTop, penalty: 5 },
            { left: rightSafe, top: yMid, penalty: 6 },
            { left: leftSafe, top: yMid, penalty: 7 },
          ]
        : [
            { left: rightSafe, top: yTop, penalty: 0 },
            { left: leftSafe, top: yTop, penalty: 1 },
            { left: rightSafe, top: yBottom, penalty: 2 },
            { left: leftSafe, top: yBottom, penalty: 3 },
            { left: centerSafe, top: yTop, penalty: 4 },
            { left: centerSafe, top: yBottom, penalty: 5 },
            { left: rightSafe, top: yMid, penalty: 6 },
            { left: leftSafe, top: yMid, penalty: 7 },
          ];

      let best = { left: rightSafe, top: preferBottom ? yBottom : yTop, score: Number.POSITIVE_INFINITY };
      for (const slot of rawSlots) {
        const cand = {
          left: slot.left,
          top: slot.top,
          right: slot.left + dockW,
          bottom: slot.top + safeH,
        };
        const objArea = objRects.reduce((s, r) => s + rectIntersectArea(cand, r), 0);
        const promptArea = termPromptRects.reduce((s, r) => s + rectIntersectArea(cand, r), 0);
        const siblingArea = avoidBoxes.reduce((s, r) => s + rectIntersectArea(cand, r), 0);
        const trackerArea = trackerRects.reduce((s, r) => s + rectIntersectArea(cand, r), 0);
        const termWinArea = termWinRects.reduce((s, r) => s + rectIntersectArea(cand, r), 0);
        const score =
          objArea * 1_000_000 +
          promptArea * 1_000_000 +
          siblingArea * 10_000 +
          (trackerArea + termWinArea) * 20 +
          slot.penalty;
        if (score < best.score) {
          best = { left: slot.left, top: slot.top, score };
        }
      }
      return { left: best.left, top: best.top, right: best.left + dockW, bottom: best.top + safeH };
    };

    const commsH = commsDockRef.current?.offsetHeight || 220;
    const toastH = toastDockRef.current?.offsetHeight || 108;

    const chosenBoxes: Array<{ left: number; top: number; right: number; bottom: number }> = [];
    if (activeCommsAlert) {
      const box = pickBestBox(commsH, [], true);
      chosenBoxes.push(box);
      setCommsPos((prev) => (prev.left === box.left && prev.top === box.top ? prev : { left: box.left, top: box.top }));
    }
    if (toasts.length > 0) {
      const box = pickBestBox(toastH, chosenBoxes, !activeCommsAlert);
      setToastPos((prev) => (prev.left === box.left && prev.top === box.top ? prev : { left: box.left, top: box.top }));
    }
  }, [activeCommsAlert, toasts.length]);

  useLayoutEffect(() => {
    recomputeNotificationPositions();
  }, [recomputeNotificationPositions, windows, activeWindowId]);

  useEffect(() => {
    if (!activeCommsAlert && toasts.length === 0) return;
    let raf = 0;
    const hasRaf = typeof window.requestAnimationFrame === 'function';
    const schedule = () => {
      if (!hasRaf) {
        recomputeNotificationPositions();
        return;
      }
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        recomputeNotificationPositions();
      });
    };
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('traceos-layout-shift', schedule);
    const trackerEl =
      typeof document !== 'undefined' && typeof document.querySelector === 'function'
        ? document.querySelector('[data-window-app="tracker"]')
        : null;
    const termEl =
      typeof document !== 'undefined' && typeof document.querySelector === 'function'
        ? document.querySelector('[data-window-app="term"]')
        : null;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    if (ro && trackerEl) ro.observe(trackerEl);
    if (ro && termEl) ro.observe(termEl);
    return () => {
      if (raf && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('traceos-layout-shift', schedule);
      ro?.disconnect();
    };
  }, [activeCommsAlert, toasts.length, recomputeNotificationPositions]);

  const evidenceDirPrefix = isCase02 ? '/home/maren/captures' : '/home/maren/evidence';
  const evidenceFiles = Object.keys(vfs)
    .filter(
      (p) =>
        vfs[p].type === 'file' &&
        (p.startsWith('/home/maren/evidence/') ||
          p.startsWith('/home/maren/captures/') ||
          p === '/home/maren/badge_photo.png' ||
          p === '/home/maren/case01_outcome.txt')
    )
    .sort();

  return (
    <div className="relative w-screen h-screen overflow-hidden select-none traceos-wallpaper">
      {/* Desktop App Icons Rail (7 Apps + Evidence Folder + README) */}
      <nav
        aria-label="Desktop applications"
        className="absolute top-3 left-3 bottom-14 flex flex-col flex-wrap content-start gap-2 z-0 pointer-events-auto"
      >
        {(['term', 'hex', 'sql', 'net', 'board', 'manual', 'tracker'] as AppId[]).map((appId) => {
          const meta = APP_META[appId];
          const unlocked = isAppUnlocked(appId);
          return (
            <button
              key={appId}
              type="button"
              onClick={() => openApp(appId)}
              title={
                unlocked
                  ? meta.label
                  : campaign.onboarding?.appUnlockHints?.[appId] || `${meta.label} locked during triage`
              }
              className="group relative w-[122px] flex flex-col items-center gap-1.5 py-1.5 px-1 transition-opacity shrink-0"
              style={{ opacity: unlocked ? 1 : 0.72 }}
            >
              <div className="relative w-11 h-11 flex items-center justify-center">
                <ThemeAppIcon kind={appId} themeId={themeId} size={32} />
                {!unlocked && (
                  <span
                    className="absolute -top-0.5 -right-0.5 w-4 h-4 flex items-center justify-center border"
                    style={{
                      backgroundColor: 'var(--t-accent)',
                      color: 'var(--t-accent-ink)',
                      borderColor: 'var(--t-border-active)',
                      borderRadius: 'var(--t-radius-sm)',
                    }}
                  >
                    <Lock className="w-2.5 h-2.5" />
                  </span>
                )}
              </div>
              <span
                className="t-text-xs font-bold text-center leading-tight px-2 py-0.5 whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--t-desktop-label-bg)',
                  color: 'var(--t-desktop-label-text)',
                  borderRadius: 'var(--t-radius-sm)',
                }}
              >
                {meta.label}
              </span>
            </button>
          );
        })}

        {/* Evidence Folder Desktop Icon */}
        <button
          type="button"
          onClick={() => setShowEvidenceFolder(true)}
          title={`Browse ${evidenceDirPrefix}`}
          className="group w-[122px] flex flex-col items-center gap-1.5 py-1.5 px-1 shrink-0"
        >
          <div className="w-11 h-11 flex items-center justify-center">
            <ThemeAppIcon kind="folder" themeId={themeId} size={32} />
          </div>
          <span
            className="t-text-xs font-bold text-center leading-tight px-2 py-0.5 whitespace-nowrap"
            style={{
              backgroundColor: 'var(--t-desktop-label-bg)',
              color: 'var(--t-desktop-label-text)',
              borderRadius: 'var(--t-radius-sm)',
            }}
          >
            Evidence
          </span>
        </button>

        {/* README Desktop Icon */}
        <button
          type="button"
          onClick={() => setShowReadme(true)}
          title="Open /home/maren/README_IF_MISSING.txt"
          className="group w-[122px] flex flex-col items-center gap-1.5 py-1.5 px-1 shrink-0"
        >
          <div className="w-11 h-11 flex items-center justify-center">
            <ThemeAppIcon kind="readme" themeId={themeId} size={32} />
          </div>
          <span
            className="t-text-xs font-bold text-center leading-tight px-2 py-0.5 whitespace-nowrap"
            style={{
              backgroundColor: 'var(--t-desktop-label-bg)',
              color: 'var(--t-accent)',
              borderRadius: 'var(--t-radius-sm)',
            }}
          >
            README
          </span>
        </button>
      </nav>

      {/* Open Windows */}
      {windows.map((win) => (
        <WindowFrame
          key={win.id}
          win={win}
          isActive={win.id === activeWindowId}
          icon={<ThemeAppIcon kind={win.appId} themeId={themeId} size={18} />}
        >
          {renderApp(win.appId, win.payload)}
        </WindowFrame>
      ))}

      {/* Toast Stack (dialog-style in Retro 90s; auto-positioned away from objective text & terminal prompt) */}
      {toasts.length > 0 && (
        <div
          ref={toastDockRef}
          data-toast-dock="true"
          style={{ left: toastPos.left, top: toastPos.top }}
          className="fixed z-[999] flex flex-col gap-2 w-[390px] max-w-[calc(100vw-24px)] pointer-events-none"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className="pointer-events-auto t-panel overflow-hidden flex flex-col"
              style={{
                borderColor:
                  t.tone === 'success'
                    ? 'var(--t-success)'
                    : t.tone === 'error'
                    ? 'var(--t-alert)'
                    : 'var(--t-border-active)',
              }}
            >
              {/* Dialog Title Strip (visible in Retro 90s for authentic dialog-style notifications) */}
              <div
                className="t-toast-dialog-bar px-2.5 py-1 border-b-2 items-center justify-between gap-2"
                style={{
                  backgroundColor:
                    t.tone === 'error'
                      ? 'var(--t-alert)'
                      : t.tone === 'success'
                      ? 'var(--t-success)'
                      : 'var(--t-title-active-bg)',
                  color: '#ffffff',
                  borderColor: 'var(--t-border-active)',
                }}
              >
                <span className="t-text-xs font-bold tracking-wide uppercase">
                  {t.tone === 'error' ? 'System Alert' : t.tone === 'success' ? 'Verified' : 'System Notice'}
                </span>
                <button
                  type="button"
                  onClick={() => dismissToast(t.id)}
                  aria-label="Dismiss dialog notification"
                  className="w-5 h-5 flex items-center justify-center t-btn"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>

              <div className="p-3 flex items-start justify-between gap-2.5">
                <div className="flex items-start gap-2 min-w-0">
                  {t.tone === 'success' && (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--t-success)' }} />
                  )}
                  <div className="min-w-0">
                    <div className="t-text-sm font-bold" style={{ color: 'var(--t-text)' }}>
                      {t.title}
                    </div>
                    <div className="t-text-xs mt-0.5 break-words" style={{ color: 'var(--t-text-muted)' }}>
                      {t.detail}
                    </div>
                  </div>
                </div>
                {themeId !== 'retro90s' && (
                  <button
                    type="button"
                    onClick={() => dismissToast(t.id)}
                    aria-label="Dismiss notification"
                    className="w-7 h-7 flex items-center justify-center t-btn shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Live Milestone-Triggered Incoming Comms Alert (auto-positioned away from objective text & terminal prompt) */}
      {activeCommsAlert && (
        <aside
          ref={commsDockRef}
          data-comms-dock="true"
          aria-label="Incoming Incident Dispatch"
          className="fixed z-[998] w-[390px] max-w-[calc(100vw-24px)] t-panel overflow-hidden"
          style={{
            left: commsPos.left,
            top: commsPos.top,
            borderColor:
              activeCommsAlert.tone === 'intruder'
                ? 'var(--t-alert)'
                : activeCommsAlert.tone === 'system'
                ? 'var(--t-warning)'
                : 'var(--t-border-active)',
          }}
        >
          <div
            className="px-3 py-2 border-b-2 flex items-center justify-between gap-2"
            style={{
              backgroundColor:
                activeCommsAlert.tone === 'intruder'
                  ? 'var(--t-alert)'
                  : activeCommsAlert.tone === 'system'
                  ? 'var(--t-accent)'
                  : 'var(--t-title-active-bg)',
              color:
                activeCommsAlert.tone === 'system'
                  ? 'var(--t-accent-ink)'
                  : 'var(--t-title-active-text)',
              borderColor: 'var(--t-border-active)',
            }}
          >
            <div className="flex items-center gap-2 min-w-0">
              {activeCommsAlert.tone === 'intruder' ? (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              ) : (
                <Radio className="w-4 h-4 shrink-0" />
              )}
              <span className="t-text-xs font-bold truncate">
                {activeCommsAlert.sender} · {activeCommsAlert.role}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {activeCommsAlert.timestampLabel && (
                <span className="t-text-xs tabular-mono opacity-90">
                  {activeCommsAlert.timestampLabel}
                </span>
              )}
              <button
                type="button"
                onClick={dismissCommsAlert}
                aria-label="Dismiss alert"
                className="w-6 h-6 flex items-center justify-center t-btn shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="p-3 space-y-2.5" style={{ backgroundColor: 'var(--t-surface-inset)' }}>
            <div className="t-text-sm font-bold" style={{ color: 'var(--t-text)' }}>
              {activeCommsAlert.title}
            </div>
            <p className="t-text-xs leading-relaxed" style={{ color: 'var(--t-text-muted)' }}>
              {activeCommsAlert.message}
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={dismissCommsAlert}
                className="px-3 py-1 t-btn t-text-xs font-semibold whitespace-nowrap shrink-0"
              >
                Acknowledge
              </button>
              {activeCommsAlert.actionLabel && activeCommsAlert.actionApp && (
                <button
                  type="button"
                  onClick={() => {
                    openApp(activeCommsAlert.actionApp!, activeCommsAlert.actionPayload);
                    dismissCommsAlert();
                  }}
                  className={`px-3 py-1 t-text-xs font-bold whitespace-nowrap shrink-0 ${
                    activeCommsAlert.tone === 'intruder' ? 't-btn-alert' : 't-btn-primary'
                  }`}
                >
                  {activeCommsAlert.actionLabel}
                </button>
              )}
            </div>
          </div>
        </aside>
      )}

      {/* README_IF_MISSING.txt Modal */}
      {showReadme && (
        <div
          className="fixed inset-0 z-[1000] flex items-center justify-center p-4"
          style={{ backgroundColor: 'var(--t-overlay)' }}
        >
          <div className="w-full max-w-xl t-panel overflow-hidden">
            <div
              className="px-4 py-2.5 border-b-2 flex items-center justify-between"
              style={{
                backgroundColor: 'var(--t-title-active-bg)',
                color: 'var(--t-title-active-text)',
                borderColor: 'var(--t-border-active)',
              }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="w-4 h-4 shrink-0" style={{ color: 'var(--t-title-active-accent)' }} />
                <span className="t-text-sm font-bold break-all">
                  /home/maren/README_IF_MISSING.txt
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowReadme(false)}
                aria-label="Close README"
                className="w-6 h-6 flex items-center justify-center t-btn-alert"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre
              className="p-4 t-text-mono whitespace-pre-wrap leading-relaxed max-h-[60vh] overflow-y-auto"
              style={{
                backgroundColor: 'var(--t-term-bg)',
                color: 'var(--t-term-text)',
              }}
            >
              {readmeText}
            </pre>
            <div
              className="px-4 py-2.5 border-t-2 flex justify-end gap-2"
              style={{
                backgroundColor: 'var(--t-surface)',
                borderColor: 'var(--t-border-active)',
              }}
            >
              <button
                type="button"
                onClick={() => {
                  setShowReadme(false);
                  openApp('term');
                }}
                className="px-4 py-1.5 t-btn-primary t-text-xs font-bold"
              >
                Open TermSH
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Evidence Folder Explorer Modal */}
      {showEvidenceFolder && (
        <div
          className="fixed inset-0 z-[1000] flex items-center justify-center p-4"
          style={{ backgroundColor: 'var(--t-overlay)' }}
        >
          <div className="w-full max-w-xl t-panel overflow-hidden">
            <div
              className="px-4 py-2.5 border-b-2 flex items-center justify-between gap-2"
              style={{
                backgroundColor: 'var(--t-title-active-bg)',
                color: 'var(--t-title-active-text)',
                borderColor: 'var(--t-border-active)',
              }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <FolderOpen className="w-4 h-4 shrink-0" style={{ color: 'var(--t-title-active-accent)' }} />
                <span className="t-heading-sm font-bold">{evidenceDirPrefix}</span>
              </div>
              <button
                type="button"
                onClick={() => setShowEvidenceFolder(false)}
                aria-label="Close evidence folder"
                className="w-7 h-7 flex items-center justify-center t-btn-alert shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="p-3.5 space-y-2 max-h-[60vh] overflow-y-auto" style={{ backgroundColor: 'var(--t-surface)' }}>
              <p className="t-text-xs" style={{ color: 'var(--t-text-muted)' }}>
                Recovered disk artifacts mounted read-only or ready for forensic inspection:
              </p>
              <div className="space-y-1.5">
                {evidenceFiles.map((filePath) => {
                  const node = vfs[filePath];
                  const size = node?.type === 'file' ? node.data.length : 0;
                  return (
                    <div
                      key={filePath}
                      className="px-3 py-2 t-bevel-inset flex items-center justify-between gap-2"
                      style={{ backgroundColor: 'var(--t-surface-inset)' }}
                    >
                      <div className="min-w-0">
                        <div className="t-text-mono font-bold break-all" style={{ color: 'var(--t-text)' }}>
                          {filePath}
                        </div>
                        <div className="t-text-xs" style={{ color: 'var(--t-text-muted)' }}>
                          {size} bytes
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setShowEvidenceFolder(false);
                          openApp('hex', { filePath });
                        }}
                        className="px-2.5 py-1 t-btn-primary t-text-xs font-bold whitespace-nowrap shrink-0"
                      >
                        Inspect Hex
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div
              className="px-4 py-2.5 border-t-2 flex justify-end gap-2"
              style={{
                backgroundColor: 'var(--t-surface-2)',
                borderColor: 'var(--t-border-active)',
              }}
            >
              <button
                type="button"
                onClick={() => {
                  setShowEvidenceFolder(false);
                  openApp('term');
                }}
                className="px-3.5 py-1.5 t-btn t-text-xs font-semibold"
              >
                Open TermSH
              </button>
              <button
                type="button"
                onClick={() => setShowEvidenceFolder(false)}
                className="px-3.5 py-1.5 t-btn-primary t-text-xs font-bold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Whistleblower / Containment Finale Dossier Modal */}
      {showFinaleModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Case Closing Dossier"
          className="fixed inset-0 z-[1000] flex items-center justify-center p-4"
          style={{ backgroundColor: 'var(--t-overlay)' }}
        >
          <div className="w-full max-w-3xl t-panel overflow-hidden">
            <div
              className="px-4 py-3 border-b-2 flex items-center justify-between gap-2"
              style={{
                backgroundColor: 'var(--t-title-active-bg)',
                color: 'var(--t-title-active-text)',
                borderColor: 'var(--t-border-active)',
              }}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <ShieldCheck className="w-5 h-5 shrink-0" style={{ color: 'var(--t-title-active-accent)' }} />
                <h2 className="t-heading font-bold">
                  {isCase02
                    ? selectedEnding
                      ? `Case 02 Closed — ${selectedEnding.case02FinaleHeadline}`
                      : 'Case 02 Closed — Edge Cache Containment Verified'
                    : selectedEnding
                    ? `Incident #7741 Closed — ${selectedEnding.dispositionBadge}`
                    : 'Incident #7741 Verified — Choose Evidence Recipient'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowFinaleModal(false)}
                aria-label="Close dossier modal"
                className="w-7 h-7 flex items-center justify-center t-btn-alert shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              className="p-5 space-y-4 max-h-[75vh] overflow-y-auto"
              style={{ backgroundColor: 'var(--t-surface)' }}
            >
              {isCase02 ? (
                <>
                  <p className="t-text-sm leading-relaxed" style={{ color: 'var(--t-text)' }}>
                    You traced the silent Redis configuration drift in{' '}
                    <code
                      className="px-1.5 py-0.5 t-text-mono"
                      style={{ backgroundColor: 'var(--t-code-bg)', color: 'var(--t-code-text)' }}
                    >
                      /srv/cache-ops
                    </code>
                    , isolated the{' '}
                    <code
                      className="px-1.5 py-0.5 t-text-mono"
                      style={{ backgroundColor: 'var(--t-code-bg)', color: 'var(--t-code-text)' }}
                    >
                      10.88.4.19
                    </code>{' '}
                    pivot, decoded the XOR beacon key, blocked rogue drop{' '}
                    <code
                      className="px-1.5 py-0.5 t-text-mono"
                      style={{ backgroundColor: 'var(--t-code-bg)', color: 'var(--t-code-text)' }}
                    >
                      198.51.100.77:6389
                    </code>{' '}
                    at{' '}
                    <code
                      className="px-1.5 py-0.5 t-text-mono"
                      style={{ backgroundColor: 'var(--t-code-bg)', color: 'var(--t-code-text)' }}
                    >
                      gw-edge
                    </code>
                    , and sealed{' '}
                    <code
                      className="px-1.5 py-0.5 t-text-mono"
                      style={{ backgroundColor: 'var(--t-code-bg)', color: 'var(--t-code-text)' }}
                    >
                      edge-cache-02
                    </code>
                    .
                  </p>

                  {selectedEnding && (
                    <div
                      className="p-3.5 border-2 space-y-1.5"
                      style={{
                        backgroundColor: 'var(--t-info-bg)',
                        borderColor: 'var(--t-info)',
                      }}
                    >
                      <div className="t-text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--t-info)' }}>
                        Combined Fallout · {selectedEnding.case02DispositionTag}
                      </div>
                      <div className="t-text-sm font-bold" style={{ color: 'var(--t-text)' }}>
                        {selectedEnding.case02FinaleHeadline}
                      </div>
                      <p className="t-text-xs leading-relaxed" style={{ color: 'var(--t-text-muted)' }}>
                        {selectedEnding.case02FinaleAftermath}
                      </p>
                    </div>
                  )}

                  {finalLogText && (
                    <pre
                      className="p-3.5 border-2 t-text-mono overflow-x-auto whitespace-pre-wrap"
                      style={{
                        backgroundColor: 'var(--t-code-bg)',
                        color: 'var(--t-code-success)',
                        borderColor: 'var(--t-code-border)',
                      }}
                    >
                      {finalLogText}
                    </pre>
                  )}
                </>
              ) : !selectedEnding ? (
                <>
                  <p className="t-text-sm leading-relaxed" style={{ color: 'var(--t-text)' }}>
                    You recovered Maren Lindqvist&apos;s sealed audit bundle from{' '}
                    <code
                      className="px-1.5 py-0.5 t-text-mono"
                      style={{ backgroundColor: 'var(--t-code-bg)', color: 'var(--t-code-text)' }}
                    >
                      vault.helios.internal
                    </code>
                    , proving VP V. Krell authorized temp badge{' '}
                    <code
                      className="px-1.5 py-0.5 t-text-mono"
                      style={{ backgroundColor: 'var(--t-code-bg)', color: 'var(--t-code-text)' }}
                    >
                      E-409
                    </code>{' '}
                    and rogue{' '}
                    <code
                      className="px-1.5 py-0.5 t-text-mono"
                      style={{ backgroundColor: 'var(--t-code-bg)', color: 'var(--t-code-text)' }}
                    >
                      svc_ci_runner
                    </code>{' '}
                    deploys to stage 400,000 customer manifests offsite. Decide where to transmit the signed evidence bundle.
                  </p>

                  {finalLogText && (
                    <pre
                      className="p-3 border-2 t-text-mono overflow-x-auto whitespace-pre-wrap max-h-36 overflow-y-auto"
                      style={{
                        backgroundColor: 'var(--t-code-bg)',
                        color: 'var(--t-code-success)',
                        borderColor: 'var(--t-code-border)',
                      }}
                    >
                      {finalLogText}
                    </pre>
                  )}

                  <div className="space-y-2">
                    <div
                      className="t-text-xs font-bold uppercase tracking-wider"
                      style={{ color: 'var(--t-warning)' }}
                    >
                      Select Evidence Recipient (Permanent Case 01 Disposition)
                    </div>
                    <div className="space-y-2.5">
                      {CASE01_ENDING_CHOICES.map((choiceKey) => {
                        const def = CASE01_ENDINGS[choiceKey];
                        return (
                          <div
                            key={choiceKey}
                            className="p-3 border-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                            style={{
                              backgroundColor: 'var(--t-surface-inset)',
                              borderColor: 'var(--t-border)',
                            }}
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                {endingIcons[choiceKey]}
                                <span className="t-text-sm font-bold" style={{ color: 'var(--t-text)' }}>
                                  {def.recipientTitle}
                                </span>
                                <span className="t-text-xs hidden sm:inline" style={{ color: 'var(--t-text-muted)' }}>
                                  · {def.recipientRole}
                                </span>
                              </div>
                              <div className="t-text-mono" style={{ color: 'var(--t-info)' }}>
                                &lt;{def.recipientAddress}&gt;
                              </div>
                              <p className="t-text-xs leading-snug" style={{ color: 'var(--t-text-muted)' }}>
                                {def.choiceSummary}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => chooseCase01Ending(choiceKey)}
                              className="px-3 py-2 t-btn-primary t-text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                            >
                              <Send className="w-3.5 h-3.5" />
                              <span>Send to {def.shortLabel}</span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div
                    className="p-3.5 border-2 space-y-2"
                    style={{
                      backgroundColor: 'var(--t-success-bg)',
                      borderColor: 'var(--t-success)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        {endingIcons[selectedEnding.choice]}
                        <span className="t-text-sm font-bold" style={{ color: 'var(--t-text)' }}>
                          {selectedEnding.endingHeadline}
                        </span>
                      </div>
                      <span
                        className="px-2 py-0.5 t-text-xs font-bold"
                        style={{
                          backgroundColor: 'var(--t-success)',
                          color: 'var(--t-primary-text)',
                        }}
                      >
                        SENT TO {selectedEnding.shortLabel.toUpperCase()}
                      </span>
                    </div>
                    <p className="t-text-xs leading-relaxed" style={{ color: 'var(--t-text)' }}>
                      {selectedEnding.endingParagraphs[0]}
                    </p>
                    <p className="t-text-xs leading-relaxed" style={{ color: 'var(--t-text-muted)' }}>
                      {selectedEnding.endingParagraphs[1]}
                    </p>
                  </div>

                  <pre
                    className="p-3 border-2 t-text-mono overflow-x-auto whitespace-pre-wrap"
                    style={{
                      backgroundColor: 'var(--t-code-bg)',
                      color: 'var(--t-code-success)',
                      borderColor: 'var(--t-code-border)',
                    }}
                  >
                    {selectedEnding.transmissionReceiptText}
                  </pre>

                  <div
                    className="p-3 border-2 t-text-xs leading-snug"
                    style={{
                      backgroundColor: 'var(--t-warning-bg)',
                      borderColor: 'var(--t-warning)',
                      color: 'var(--t-text)',
                    }}
                  >
                    <strong style={{ color: 'var(--t-warning)' }}>Next Flashpoint (Case 02): </strong>
                    {selectedEnding.case02FallbackPreview}
                  </div>
                </>
              )}

              <div className="grid grid-cols-3 gap-3 pt-1">
                <div className="p-3 t-bevel-inset" style={{ backgroundColor: 'var(--t-surface-inset)' }}>
                  <div className="t-text-xs font-semibold" style={{ color: 'var(--t-text-muted)' }}>
                    Objectives Solved
                  </div>
                  <div className="t-heading-lg font-bold tabular-mono mt-0.5" style={{ color: 'var(--t-success)' }}>
                    {solvedIds.length} / {campaign.puzzles.length}
                  </div>
                </div>
                <div className="p-3 t-bevel-inset" style={{ backgroundColor: 'var(--t-surface-inset)' }}>
                  <div className="t-text-xs font-semibold" style={{ color: 'var(--t-text-muted)' }}>
                    Hints Revealed
                  </div>
                  <div className="t-heading-lg font-bold tabular-mono mt-0.5" style={{ color: 'var(--t-text)' }}>
                    {totalHintsUsed}
                  </div>
                </div>
                <div className="p-3 t-bevel-inset" style={{ backgroundColor: 'var(--t-surface-inset)' }}>
                  <div className="t-text-xs font-semibold" style={{ color: 'var(--t-text-muted)' }}>
                    {!isCase02 && selectedEnding ? 'Dispatched To' : 'Audit Status'}
                  </div>
                  <div className="t-heading-sm font-bold tabular-mono mt-0.5" style={{ color: 'var(--t-info)' }}>
                    {!isCase02
                      ? selectedEnding
                        ? selectedEnding.shortLabel.toUpperCase()
                        : 'AWAITING SEND'
                      : 'SEALED'}
                  </div>
                </div>
              </div>
            </div>

            <div
              className="px-5 py-3 border-t-2 flex flex-wrap items-center justify-between gap-2"
              style={{
                backgroundColor: 'var(--t-surface-2)',
                borderColor: 'var(--t-border-active)',
              }}
            >
              <div className="flex items-center gap-2 flex-wrap">
                {!isCase02 && (
                  <button
                    type="button"
                    disabled={!selectedEnding}
                    onClick={() => switchCampaign('campaign-02')}
                    title={
                      selectedEnding
                        ? 'Continue to Case 02 with your Case 01 decision carried forward'
                        : 'Choose an evidence recipient above before launching Case 02'
                    }
                    className={`px-3.5 py-1.5 t-text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                      selectedEnding ? 't-btn-primary' : 't-btn opacity-50 cursor-not-allowed'
                    }`}
                  >
                    <span>Launch Case 02: Ghost in the Cache</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void resetCampaign()}
                  className="px-3.5 py-1.5 t-btn t-text-xs font-semibold"
                >
                  Reset Case
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowFinaleModal(false)}
                className="px-4 py-1.5 t-btn-primary t-text-xs font-bold"
              >
                Continue Exploring Desktop
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Brief Skippable Forensic Recovery Mount Screen */}
      {booting && (
        <div
          onClick={dismissBoot}
          className="fixed inset-0 z-[1100] flex items-center justify-center p-6 cursor-pointer"
          style={{ backgroundColor: 'var(--t-term-bg)' }}
        >
          <div className="w-full max-w-lg t-panel overflow-hidden">
            <div
              className="px-4 py-2.5 border-b-2 flex items-center justify-between"
              style={{
                backgroundColor: 'var(--t-title-active-bg)',
                color: 'var(--t-title-active-text)',
                borderColor: 'var(--t-border-active)',
              }}
            >
              <div className="flex items-center gap-2 t-text-sm font-bold">
                <Terminal className="w-4 h-4" style={{ color: 'var(--t-title-active-accent)' }} />
                <span>TraceOS Forensic Recovery Mount</span>
              </div>
              <button
                type="button"
                onClick={dismissBoot}
                className="t-btn t-text-xs font-semibold px-2.5 py-0.5"
              >
                Skip [ESC]
              </button>
            </div>

            <div
              className="p-4 space-y-1.5 t-term-font"
              style={{ backgroundColor: 'var(--t-term-bg)', color: 'var(--t-term-text)' }}
            >
              <div>
                [OK] Mounting offline image:{' '}
                <span style={{ color: 'var(--t-term-user)' }}>maren-x1-nvme0n1p3.img</span>
              </div>
              {bootStep >= 1 && (
                <div>
                  [OK] Verifying read-only evidence locks (/var/log, /opt/helios/repo)
                </div>
              )}
              {bootStep >= 2 && (
                <div style={{ color: 'var(--t-term-prompt)' }}>
                  [WARN] Incident #7741 active — Principal SRE Maren Lindqvist missing since 03:00 UTC
                </div>
              )}
              {bootStep >= 3 && (
                <div style={{ color: 'var(--t-term-success)' }}>
                  [READY] Starting TraceOS recovery workspace for analyst@maren-x1...
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* System Settings Popover Menu (Theme Picker + Display & Audio) */}
      {settingsOpen && (
        <>
          <div
            className="fixed inset-0 z-[1040]"
            onClick={() => setSettingsOpen(false)}
          />
          <aside
            aria-label="System Settings"
            className="fixed bottom-12 right-2 z-[1050] w-[420px] max-w-[calc(100vw-16px)] max-h-[calc(100vh-64px)] overflow-y-auto t-panel"
          >
            <div
              className="px-3.5 py-2.5 border-b-2 flex items-center justify-between sticky top-0 z-10"
              style={{
                backgroundColor: 'var(--t-title-active-bg)',
                color: 'var(--t-title-active-text)',
                borderColor: 'var(--t-border-active)',
              }}
            >
              <div className="flex items-center gap-2">
                <Palette className="w-4 h-4 shrink-0" style={{ color: 'var(--t-title-active-accent)' }} />
                <span className="t-heading-sm font-bold">System Settings</span>
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Close system settings"
                className="w-7 h-7 flex items-center justify-center t-btn-alert shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="p-3.5 space-y-4">
              {/* Theme Picker with Distinct Live Previews */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="t-text-xs font-bold uppercase tracking-wider"
                    style={{ color: 'var(--t-text-muted)' }}
                  >
                    Workstation Theme
                  </span>
                  <span className="t-text-xs font-semibold" style={{ color: 'var(--t-accent-text)' }}>
                    Instant Switch
                  </span>
                </div>

                <div className="space-y-2">
                  {THEMES.map((theme) => {
                    const active = theme.id === themeId;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => setThemeId(theme.id)}
                        className={`w-full p-2.5 text-left flex items-center justify-between gap-2.5 border-2 transition-opacity ${
                          active ? 't-bevel-inset' : 't-btn'
                        }`}
                        style={{
                          backgroundColor: active
                            ? 'var(--t-surface-inset)'
                            : 'var(--t-surface-2)',
                          borderColor: active ? 'var(--t-primary-bg)' : undefined,
                          color: 'var(--t-text)',
                        }}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {/* Mini Desktop Window + Case File Swatch Preview */}
                          <div
                            aria-hidden="true"
                            className="w-16 h-11 shrink-0 p-1 flex flex-col justify-between border"
                            style={{
                              backgroundColor: theme.preview.wallpaper,
                              borderColor: theme.preview.text === '#14121c' ? '#14121c' : '#334155',
                              borderRadius: theme.preview.radius,
                            }}
                          >
                            <div
                              className="w-full h-8 flex flex-col overflow-hidden border"
                              style={{
                                backgroundColor: theme.preview.surface,
                                borderColor: theme.preview.titleBar,
                                borderRadius: theme.preview.radius,
                              }}
                            >
                              <div
                                className="h-2 px-1 flex items-center justify-between"
                                style={{ backgroundColor: theme.preview.titleBar }}
                              >
                                <span
                                  className="w-3 h-1"
                                  style={{ backgroundColor: theme.preview.accent }}
                                />
                                <span
                                  className="w-1.5 h-1.5"
                                  style={{ backgroundColor: theme.preview.alert }}
                                />
                              </div>
                              <div className="flex-1 p-0.5 flex items-center gap-0.5">
                                <span
                                  className="flex-1 h-full"
                                  style={{ backgroundColor: theme.preview.terminal }}
                                />
                                <span
                                  className="w-4 h-full"
                                  style={{ backgroundColor: theme.preview.caseSurface }}
                                />
                                <span
                                  className="w-1.5 h-full"
                                  style={{ backgroundColor: theme.preview.accent }}
                                />
                              </div>
                            </div>
                          </div>

                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="t-text-sm font-bold" style={{ color: 'var(--t-text)' }}>
                                {theme.name}
                              </span>
                              <span
                                className="px-1.5 py-0.5 t-text-xs font-bold shrink-0"
                                style={{
                                  backgroundColor: active ? 'var(--t-primary-bg)' : 'var(--t-accent)',
                                  color: active ? 'var(--t-primary-text)' : 'var(--t-accent-ink)',
                                }}
                              >
                                {active ? 'Active' : theme.badgeLabel}
                              </span>
                            </div>
                            <div className="t-text-xs mt-0.5" style={{ color: 'var(--t-text-muted)' }}>
                              {theme.fontSummary}
                            </div>
                          </div>
                        </div>

                        {active && (
                          <Check
                            className="w-4 h-4 shrink-0"
                            style={{ color: 'var(--t-accent-text)' }}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Display & Audio Controls */}
              <div
                className="pt-3 border-t-2 space-y-3"
                style={{ borderColor: 'var(--t-border)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 t-text-xs font-semibold" style={{ color: 'var(--t-text)' }}>
                    <Monitor className="w-4 h-4 shrink-0" style={{ color: 'var(--t-accent-text)' }} />
                    <span>CRT Scanline Overlay</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setCrtEnabled(!crtEnabled)}
                    className={`px-3 py-1 t-text-xs font-bold whitespace-nowrap shrink-0 ${
                      crtEnabled ? 't-btn-primary' : 't-btn'
                    }`}
                  >
                    {crtEnabled ? 'ON' : 'OFF'}
                  </button>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 t-text-xs font-semibold" style={{ color: 'var(--t-text)' }}>
                      {soundEnabled && soundVolume > 0 ? (
                        <Volume2 className="w-4 h-4 shrink-0" style={{ color: 'var(--t-accent-text)' }} />
                      ) : (
                        <VolumeX className="w-4 h-4 shrink-0" style={{ color: 'var(--t-text-muted)' }} />
                      )}
                      <span>Forensic Audio Cues</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setSoundEnabled(!soundEnabled)}
                      className={`px-3 py-1 t-text-xs font-bold whitespace-nowrap shrink-0 ${
                        soundEnabled ? 't-btn-primary' : 't-btn'
                      }`}
                    >
                      {soundEnabled ? `${Math.round(soundVolume * 100)}%` : 'MUTED'}
                    </button>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={soundEnabled ? Math.round(soundVolume * 100) : 0}
                    onChange={(e) => {
                      const pct = Number(e.target.value);
                      if (pct === 0) {
                        setSoundEnabled(false);
                      } else {
                        if (!soundEnabled) setSoundEnabled(true);
                        setSoundVolume(pct / 100);
                      }
                    }}
                    aria-label="System audio volume"
                    className="w-full h-2 cursor-pointer"
                    style={{ accentColor: 'var(--t-primary-bg)' }}
                  />
                </div>
              </div>
            </div>
          </aside>
        </>
      )}

      {/* Optional Cloud Account, First-Login Upload & Conflict Resolution Modal */}
      <AccountModal />

      {/* Tray System & Process Monitor Popover */}
      <TrayMonitorPopover
        open={trayOpen}
        onClose={() => setTrayOpen(false)}
        onOpenSettings={() => {
          setTrayOpen(false);
          setSettingsOpen(true);
        }}
      />

      {/* Shared Bottom Taskbar */}
      <Taskbar
        menuOpen={menuOpen}
        onToggleMenu={() => {
          setSettingsOpen(false);
          setTrayOpen(false);
          setMenuOpen((v) => !v);
        }}
        onCloseAllPopovers={() => {
          setMenuOpen(false);
          setSettingsOpen(false);
          setTrayOpen(false);
        }}
        settingsOpen={settingsOpen}
        onToggleSettings={() => {
          setMenuOpen(false);
          setTrayOpen(false);
          setSettingsOpen((v) => !v);
        }}
        trayOpen={trayOpen}
        onToggleTray={() => {
          setMenuOpen(false);
          setSettingsOpen(false);
          setTrayOpen((v) => !v);
        }}
        onOpenReadme={() => setShowReadme(true)}
        onOpenEvidenceFolder={() => setShowEvidenceFolder(true)}
      />

      {/* Independent Toggleable CRT Scanline & Vignette Atmosphere */}
      {crtEnabled && (
        <div className="fixed inset-0 z-[1200] pointer-events-none traceos-crt-overlay" />
      )}
    </div>
  );
}
