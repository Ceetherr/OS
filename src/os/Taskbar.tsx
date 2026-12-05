import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronUp,
  Clock,
  Cloud,
  CloudOff,
  FileText,
  FolderOpen,
  Lock,
  Minimize2,
  PanelLeft,
  PanelRight,
  SlidersHorizontal,
  Unlock,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ALL_APP_IDS } from '../engine/events';
import type { AppId } from '../types/window';
import { useTraceOS } from '../engine/store';
import { ThemeAppIcon } from './ThemeIcons';
import { useSystemTelemetry } from './StatusBar';

export const APP_META: Record<AppId, { label: string; shortDesc: string }> = {
  term: {
    label: 'TermSH',
    shortDesc: 'Shell & Git',
  },
  hex: {
    label: 'HexPeek',
    shortDesc: 'Binary & Hex',
  },
  sql: {
    label: 'QueryBench',
    shortDesc: 'SQLite WASM',
  },
  net: {
    label: 'NetOps',
    shortDesc: 'Network & PCAP',
  },
  board: {
    label: 'CaseBoard',
    shortDesc: 'Timeline Map',
  },
  manual: {
    label: 'FieldManual',
    shortDesc: 'Reference Docs',
  },
  tracker: {
    label: 'CaseTracker',
    shortDesc: 'Objectives',
  },
};

const APP_ORDER: AppId[] = ['term', 'hex', 'sql', 'net', 'board', 'manual', 'tracker'];

interface TaskbarProps {
  menuOpen: boolean;
  onToggleMenu: () => void;
  onCloseAllPopovers: () => void;
  settingsOpen: boolean;
  onToggleSettings: () => void;
  trayOpen: boolean;
  onToggleTray: () => void;
  onOpenReadme: () => void;
  onOpenEvidenceFolder: () => void;
}

export function Taskbar({
  menuOpen,
  onToggleMenu,
  onCloseAllPopovers,
  settingsOpen,
  onToggleSettings,
  trayOpen,
  onToggleTray,
  onOpenReadme,
  onOpenEvidenceFolder,
}: TaskbarProps) {
  const {
    windows,
    activeWindowId,
    openApp,
    focusWindow,
    minimizeWindow,
    snapWindow,
    solvedIds,
    campaigns,
    campaign,
    activeCampaignId,
    switchCampaign,
    setShowFinaleModal,
    soundEnabled,
    soundVolume,
    setSoundEnabled,
    isAppUnlocked,
    unlockedApps,
    onboardingSkipped,
    skipOnboarding,
    authUser,
    profile,
    syncStatus,
    setAccountModalOpen,
    case01EndingChoice,
    themeId,
  } = useTraceOS();
  const [clockText, setClockText] = useState<string>(() => {
    const now = new Date();
    return now.toISOString().slice(11, 16);
  });

  useEffect(() => {
    const update = () => {
      const now = new Date();
      setClockText(now.toISOString().slice(11, 16));
    };
    update();
    const id = window.setInterval(update, 15000);
    return () => window.clearInterval(id);
  }, []);

  const telemetry = useSystemTelemetry();
  const totalPuzzles = campaign.puzzles.length;
  const solvedCount = solvedIds.length;
  const allSolved = solvedCount === totalPuzzles;
  const isCase02 = activeCampaignId === 'campaign-02';
  const snapshotDate = isCase02 ? '2026-11-17' : '2026-11-15';

  const activeWin = windows.find((w) => w.id === activeWindowId && !w.minimized) || windows.find((w) => !w.minimized);

  const accountLabel = authUser
    ? `@${profile?.displayName || authUser.name || 'user'}`
    : 'Guest';

  return (
    <footer
      aria-label="Workstation taskbar"
      className="fixed bottom-0 left-0 right-0 h-11 z-[1045] px-2 flex items-center justify-between gap-2 select-none border-t-2"
      style={{
        backgroundColor: 'var(--t-surface)',
        color: 'var(--t-text)',
        borderColor: 'var(--t-border-active)',
      }}
    >
      {/* Left: Menu Button & Upward Popover */}
      <div className="relative flex items-center shrink-0 h-full py-1">
        <button
          type="button"
          onClick={onToggleMenu}
          aria-expanded={menuOpen}
          aria-label="Open TraceOS Menu"
          className={`h-full px-3 t-text-xs font-bold flex items-center gap-2 whitespace-nowrap shrink-0 ${
            menuOpen ? 't-btn-primary' : 't-btn'
          }`}
        >
          <ThemeAppIcon kind="menu" themeId={themeId} size={18} />
          <span>Menu</span>
          <ChevronUp className={`w-3.5 h-3.5 shrink-0 transition-transform ${menuOpen ? 'rotate-180' : ''}`} />
        </button>

        {menuOpen && (
          <>
            <div className="fixed inset-0 z-[1040]" onClick={onCloseAllPopovers} />
            <div
              role="menu"
              aria-label="TraceOS Start Menu"
              className="fixed bottom-12 left-2 z-[1050] w-[360px] max-w-[calc(100vw-16px)] max-h-[calc(100vh-64px)] overflow-y-auto t-panel"
            >
              {/* Menu Banner */}
              <div
                className="px-3.5 py-2.5 border-b-2 flex items-center justify-between gap-2 sticky top-0 z-10"
                style={{
                  backgroundColor: 'var(--t-title-active-bg)',
                  color: 'var(--t-title-active-text)',
                  borderColor: 'var(--t-border-active)',
                }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <ThemeAppIcon kind="menu" themeId={themeId} size={18} />
                  <span className="t-heading-sm font-bold whitespace-nowrap">TraceOS Workstation</span>
                </div>
                <span
                  className="t-text-xs font-bold px-2 py-0.5 whitespace-nowrap shrink-0"
                  style={{ backgroundColor: 'var(--t-accent)', color: 'var(--t-accent-ink)' }}
                >
                  {solvedCount}/{totalPuzzles}
                </span>
              </div>

              {/* Applications */}
              <div className="py-1">
                <div
                  className="px-3 py-1 t-text-xs font-bold uppercase tracking-wider"
                  style={{ color: 'var(--t-text-muted)' }}
                >
                  Applications
                </div>
                {APP_ORDER.map((appId) => {
                  const meta = APP_META[appId];
                  const unlocked = isAppUnlocked(appId);
                  const win = windows.find((w) => w.appId === appId);
                  const isFocused = Boolean(win && win.id === activeWindowId && !win.minimized);
                  return (
                    <button
                      key={appId}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        openApp(appId);
                        onCloseAllPopovers();
                      }}
                      className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors border-b"
                      style={{
                        backgroundColor: isFocused
                          ? 'var(--t-title-active-bg)'
                          : unlocked
                          ? 'transparent'
                          : 'var(--t-surface-3)',
                        color: isFocused
                          ? 'var(--t-title-active-text)'
                          : unlocked
                          ? 'var(--t-text)'
                          : 'var(--t-text-muted)',
                        borderColor: 'var(--t-border-subtle)',
                      }}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <ThemeAppIcon kind={appId} themeId={themeId} size={22} />
                        <div className="min-w-0">
                          <div className="t-text-xs font-bold whitespace-nowrap">{meta.label}</div>
                          <div
                            className="t-text-xs"
                            style={{
                              color: isFocused ? 'var(--t-title-active-text)' : 'var(--t-text-muted)',
                            }}
                          >
                            {meta.shortDesc}
                          </div>
                        </div>
                      </div>
                      {!unlocked ? (
                        <span
                          className="inline-flex items-center gap-1 t-text-xs font-bold shrink-0 px-2 py-0.5"
                          style={{
                            backgroundColor: 'var(--t-warning-bg)',
                            color: 'var(--t-warning)',
                          }}
                        >
                          <Lock className="w-3 h-3" />
                          <span>LOCKED</span>
                        </span>
                      ) : (
                        win && (
                          <span
                            className="t-text-xs font-bold shrink-0 px-2 py-0.5"
                            style={{
                              backgroundColor: isFocused ? 'var(--t-accent)' : 'var(--t-info-bg)',
                              color: isFocused ? 'var(--t-accent-ink)' : 'var(--t-info)',
                            }}
                          >
                            {win.minimized ? 'MIN' : 'OPEN'}
                          </span>
                        )
                      )}
                    </button>
                  );
                })}

                {!onboardingSkipped && unlockedApps.length < ALL_APP_IDS.length && (
                  <div className="px-3 py-2">
                    <button
                      type="button"
                      onClick={() => {
                        skipOnboarding();
                        onCloseAllPopovers();
                      }}
                      className="w-full px-2.5 py-1.5 t-btn-accent t-text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <Unlock className="w-3.5 h-3.5" />
                      <span>Skip Onboarding (Unlock All)</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Files & Window Layout Actions (Moved cleanly from titlebar / top bar into Menu) */}
              <div
                className="p-3 border-t-2 space-y-2.5"
                style={{ backgroundColor: 'var(--t-surface-2)', borderColor: 'var(--t-border-subtle)' }}
              >
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onCloseAllPopovers();
                      onOpenEvidenceFolder();
                    }}
                    className="px-2.5 py-1.5 t-btn t-text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <FolderOpen className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--t-accent-text)' }} />
                    <span>Evidence Dir</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onCloseAllPopovers();
                      onOpenReadme();
                    }}
                    className="px-2.5 py-1.5 t-btn t-text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--t-accent-text)' }} />
                    <span>README Note</span>
                  </button>
                </div>

                {activeWin && (
                  <div className="space-y-1">
                    <div className="t-text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--t-text-muted)' }}>
                      Active Window Layout ({APP_META[activeWin.appId].label})
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          snapWindow(activeWin.id, 'left');
                          onCloseAllPopovers();
                        }}
                        className="px-2 py-1 t-btn t-text-xs font-semibold flex items-center justify-center gap-1 whitespace-nowrap"
                      >
                        <PanelLeft className="w-3.5 h-3.5" />
                        <span>Tile Left</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          snapWindow(activeWin.id, 'right');
                          onCloseAllPopovers();
                        }}
                        className="px-2 py-1 t-btn t-text-xs font-semibold flex items-center justify-center gap-1 whitespace-nowrap"
                      >
                        <PanelRight className="w-3.5 h-3.5" />
                        <span>Tile Right</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          for (const w of windows) {
                            if (!w.minimized) minimizeWindow(w.id);
                          }
                          onCloseAllPopovers();
                        }}
                        className="px-2 py-1 t-btn t-text-xs font-semibold flex items-center justify-center gap-1 whitespace-nowrap"
                      >
                        <Minimize2 className="w-3.5 h-3.5" />
                        <span>Minimize All</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Investigation Case Switcher */}
                <div className="space-y-1">
                  <label
                    htmlFor="menu-case-select"
                    className="block t-text-xs font-bold uppercase tracking-wider"
                    style={{ color: 'var(--t-text-muted)' }}
                  >
                    Active Investigation
                  </label>
                  <select
                    id="menu-case-select"
                    value={activeCampaignId}
                    onChange={(e) => {
                      switchCampaign(e.target.value);
                      onCloseAllPopovers();
                    }}
                    className="w-full px-2.5 py-1.5 t-input t-text-xs font-semibold outline-none cursor-pointer"
                  >
                    {campaigns.map((c, idx) => (
                      <option
                        key={c.campaignId}
                        value={c.campaignId}
                        style={{ backgroundColor: 'var(--t-surface-inset)', color: 'var(--t-text)' }}
                      >
                        {c.title || `Case 0${idx + 1}`}
                      </option>
                    ))}
                  </select>
                </div>

                {/* System & Account Row */}
                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      onCloseAllPopovers();
                      setAccountModalOpen(true);
                    }}
                    className="px-2.5 py-1.5 t-btn t-text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <User className="w-3.5 h-3.5" style={{ color: 'var(--t-accent-text)' }} />
                    <span>{accountLabel}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onCloseAllPopovers();
                      if (!settingsOpen) onToggleSettings();
                    }}
                    className="px-2.5 py-1.5 t-btn-primary t-text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Settings</span>
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Center: Responsive Open Window Tabs (icons stay centered even when cramped) */}
      <div className="flex flex-1 items-center gap-1 min-w-0 h-full py-1 overflow-hidden">
        {windows.map((w) => {
          const isActive = w.id === activeWindowId && !w.minimized;
          return (
            <button
              key={w.id}
              type="button"
              onClick={() => {
                if (isActive) minimizeWindow(w.id);
                else focusWindow(w.id);
              }}
              title={w.title}
              aria-label={`${APP_META[w.appId].label} window`}
              className={`@container h-full px-1.5 @[128px]:px-2.5 t-text-xs flex items-center justify-center @[128px]:justify-start gap-0 @[128px]:gap-1.5 flex-1 min-w-[30px] max-w-[196px] whitespace-nowrap overflow-hidden ${
                isActive ? 't-btn-primary font-bold' : 't-btn font-semibold'
              }`}
              style={!isActive && w.minimized ? { opacity: 0.78 } : undefined}
            >
              <ThemeAppIcon kind={w.appId} themeId={themeId} size={18} />
              <span className="hidden @[128px]:inline leading-none">
                {APP_META[w.appId].label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Right System Tray & Tray Clock */}
      <div className="flex items-center gap-1.5 min-w-0 shrink-0 h-full py-1">
        {allSolved && (
          <button
            type="button"
            onClick={() => setShowFinaleModal(true)}
            className={`h-full px-2.5 t-text-xs font-bold whitespace-nowrap shrink-0 ${
              activeCampaignId === 'helios-01' && !case01EndingChoice
                ? 't-btn-accent'
                : 't-btn-primary'
            }`}
          >
            {activeCampaignId === 'helios-01' && !case01EndingChoice ? 'Send Evidence' : 'Report'}
          </button>
        )}

        {/* Objectives Quick Trigger */}
        <button
          type="button"
          onClick={() => openApp('tracker')}
          title="Open CaseTracker Objectives"
          className="h-full px-2.5 t-btn t-text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <span
            style={{
              color: allSolved ? 'var(--t-success)' : 'var(--t-accent-text)',
            }}
          >
            {solvedCount}/{totalPuzzles}
          </span>
        </button>

        {/* System / Process / Network Tray Button (replaces removed bottom StatusBar) */}
        <button
          type="button"
          onClick={onToggleTray}
          aria-expanded={trayOpen}
          title="System, Process & Network Tray"
          aria-label="System and Process Monitor Tray"
          className={`h-full px-2 t-text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 ${
            trayOpen ? 't-btn-primary' : telemetry.suspiciousCount > 0 ? 't-btn-alert' : 't-btn'
          }`}
        >
          {telemetry.suspiciousCount > 0 ? (
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <Activity className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--t-success)' }} />
          )}
          <span className="hidden md:inline">
            {telemetry.suspiciousCount > 0 ? `${telemetry.suspiciousCount} Alert` : `${Math.round(telemetry.cpuPct)}%`}
          </span>
        </button>

        {/* Volume Quick Toggle */}
        <button
          type="button"
          onClick={() => setSoundEnabled(!soundEnabled)}
          title={soundEnabled ? 'Mute audio cues' : 'Enable audio cues'}
          aria-label={soundEnabled ? 'Mute audio cues' : 'Enable audio cues'}
          className="h-full px-2 t-btn t-text-xs font-semibold hidden sm:flex items-center justify-center shrink-0"
        >
          {soundEnabled && soundVolume > 0 ? (
            <Volume2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--t-accent-text)' }} />
          ) : (
            <VolumeX className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--t-text-muted)' }} />
          )}
        </button>

        {/* Account Trigger */}
        <button
          type="button"
          onClick={() => setAccountModalOpen(true)}
          title={
            authUser
              ? `Account (${accountLabel}) — Sync status: ${syncStatus}`
              : 'Guest Mode (Local Saves) — Sign in for optional cloud sync'
          }
          className={`h-full px-2 t-text-xs font-semibold hidden md:flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 ${
            authUser ? 't-btn-primary' : 't-btn'
          }`}
        >
          {authUser ? (
            syncStatus === 'offline' ? (
              <CloudOff className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--t-accent)' }} />
            ) : (
              <Cloud className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--t-accent)' }} />
            )
          ) : (
            <User className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--t-accent-text)' }} />
          )}
          <span className="hidden xl:inline">{accountLabel}</span>
        </button>

        {/* Settings / Theme Trigger */}
        <button
          type="button"
          onClick={onToggleSettings}
          title="System Settings (Themes, Display, Audio)"
          aria-label="Open System Settings"
          className={`h-full px-2 t-text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 ${
            settingsOpen ? 't-btn-primary' : 't-btn'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden lg:inline">Settings</span>
        </button>

        {/* Tray Clock */}
        <div
          title={`Snapshot: ${snapshotDate} · Live UTC Clock`}
          className="h-full px-2.5 t-bevel-inset flex items-center gap-1.5 t-text-mono font-bold whitespace-nowrap shrink-0"
          style={{
            backgroundColor: 'var(--t-surface-inset)',
            color: 'var(--t-text)',
          }}
        >
          <Clock className="w-3.5 h-3.5 shrink-0 hidden sm:inline" style={{ color: 'var(--t-accent-text)' }} />
          <span>{clockText} UTC</span>
        </div>
      </div>
    </footer>
  );
}
