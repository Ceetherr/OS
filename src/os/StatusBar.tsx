import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Cpu,
  HardDrive,
  Monitor,
  Palette,
  Skull,
  Volume2,
  VolumeX,
  Wifi,
  X,
} from 'lucide-react';
import { tracePacket } from '../engine/network/simulator';
import { useTraceOS } from '../engine/store';
import { getThemeDefinition } from '../engine/themes';

function MicroMeter({ pct, fillColor }: { pct: number; fillColor: string }) {
  const filledBars = Math.max(1, Math.min(5, Math.round((pct / 100) * 5)));
  return (
    <span className="inline-flex items-end gap-[2px] h-3" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((bar) => (
        <span
          key={bar}
          className="w-[3px]"
          style={{
            height: `${5 + bar * 1.3}px`,
            backgroundColor: bar <= filledBars ? fillColor : 'var(--t-border-subtle)',
          }}
        />
      ))}
    </span>
  );
}

export function useSystemTelemetry() {
  const { windows, network, activeCampaignId, processes } = useTraceOS();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setTick((t) => (t + 1) % 10000);
    }, 2200);
    return () => window.clearInterval(id);
  }, []);

  const openCount = windows.filter((w) => !w.minimized).length;
  const hasHeavyApp = windows.some(
    (w) => !w.minimized && (w.appId === 'sql' || w.appId === 'net' || w.appId === 'hex')
  );
  const suspiciousProcs = processes.filter((p) => p.suspicious);
  const suspiciousCpuSum = suspiciousProcs.reduce((sum, p) => sum + p.cpu, 0);

  return useMemo(() => {
    const waveA = Math.sin(tick * 1.37) * 2.4 + Math.cos(tick * 0.61) * 1.3;
    const waveB = Math.cos(tick * 0.93) * 0.12;

    const baseCpu = 7.4 + openCount * 3.1 + (hasHeavyApp ? 4.8 : 0) + suspiciousCpuSum;
    const cpuPct = Math.max(4.2, Math.min(96.5, baseCpu + waveA));

    const memUsedGb = Math.max(
      1.1,
      Math.min(7.6, 1.35 + openCount * 0.28 + (hasHeavyApp ? 0.55 : 0) + suspiciousProcs.length * 0.45 + waveB)
    );
    const memPct = (memUsedGb / 8.0) * 100;

    const targetIp = activeCampaignId === 'campaign-02' ? '10.88.9.20' : '10.42.9.50';
    const icmpTrace = tracePacket(network, 'ws', targetIp, 'ICMP');
    const latencyMs = Math.max(
      3,
      Math.round(8 + (tick % 3) * 1.5 + Math.abs(Math.sin(tick * 1.7)) * 4)
    );

    return {
      cpuPct,
      memUsedGb,
      memPct,
      netReachable: icmpTrace.reachable,
      latencyMs,
      targetIp,
      suspiciousCount: suspiciousProcs.length,
    };
  }, [tick, openCount, hasHeavyApp, suspiciousCpuSum, suspiciousProcs.length, network, activeCampaignId]);
}

interface TrayMonitorPopoverProps {
  open: boolean;
  onClose: () => void;
  onOpenSettings: () => void;
}

export function TrayMonitorPopover({ open, onClose, onOpenSettings }: TrayMonitorPopoverProps) {
  const {
    themeId,
    processes,
    killProcess,
    crtEnabled,
    setCrtEnabled,
    soundEnabled,
    setSoundEnabled,
    soundVolume,
    setSoundVolume,
    openApp,
  } = useTraceOS();
  const telemetry = useSystemTelemetry();
  const activeTheme = getThemeDefinition(themeId);

  if (!open) return null;

  return (
    <>
      <div className="fixed inset-0 z-[1040]" onClick={onClose} />
      <aside
        aria-label="System & Process Monitor"
        className="fixed bottom-12 right-2 z-[1050] w-[460px] max-w-[calc(100vw-16px)] max-h-[calc(100vh-64px)] overflow-y-auto t-panel"
      >
        {/* Header */}
        <div
          className="px-3.5 py-2.5 border-b-2 flex items-center justify-between gap-2 sticky top-0 z-10"
          style={{
            backgroundColor: 'var(--t-title-active-bg)',
            color: 'var(--t-title-active-text)',
            borderColor: 'var(--t-border-active)',
          }}
        >
          <div className="flex items-center gap-2">
            {telemetry.suspiciousCount > 0 ? (
              <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: 'var(--t-title-active-accent)' }} />
            ) : (
              <Cpu className="w-4 h-4 shrink-0" style={{ color: 'var(--t-title-active-accent)' }} />
            )}
            <span className="t-heading-sm font-bold">System &amp; Process Tray</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close system tray monitor"
            className="w-7 h-7 flex items-center justify-center t-btn-alert shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="p-3.5 space-y-3.5">
          {/* Resource & Network Path Snapshot */}
          <div className="grid grid-cols-3 gap-2">
            <div className="p-2.5 t-bevel-inset space-y-1" style={{ backgroundColor: 'var(--t-surface-inset)' }}>
              <div className="flex items-center justify-between gap-1 t-text-xs font-semibold" style={{ color: 'var(--t-text-muted)' }}>
                <span className="flex items-center gap-1">
                  <Cpu className="w-3.5 h-3.5" style={{ color: 'var(--t-accent-text)' }} />
                  <span>CPU</span>
                </span>
                <MicroMeter
                  pct={telemetry.cpuPct}
                  fillColor={telemetry.suspiciousCount > 0 ? 'var(--t-alert)' : 'var(--t-primary-bg)'}
                />
              </div>
              <div
                className="t-text-mono font-bold"
                style={{ color: telemetry.suspiciousCount > 0 ? 'var(--t-alert)' : 'var(--t-text)' }}
              >
                {telemetry.cpuPct.toFixed(1)}%
              </div>
            </div>

            <div className="p-2.5 t-bevel-inset space-y-1" style={{ backgroundColor: 'var(--t-surface-inset)' }}>
              <div className="flex items-center justify-between gap-1 t-text-xs font-semibold" style={{ color: 'var(--t-text-muted)' }}>
                <span className="flex items-center gap-1">
                  <HardDrive className="w-3.5 h-3.5" style={{ color: 'var(--t-info)' }} />
                  <span>MEM</span>
                </span>
                <MicroMeter pct={telemetry.memPct} fillColor="var(--t-info)" />
              </div>
              <div className="t-text-mono font-bold" style={{ color: 'var(--t-text)' }}>
                {telemetry.memUsedGb.toFixed(1)}G / 8.0G
              </div>
            </div>

            <div className="p-2.5 t-bevel-inset space-y-1" style={{ backgroundColor: 'var(--t-surface-inset)' }}>
              <div className="flex items-center gap-1 t-text-xs font-semibold" style={{ color: 'var(--t-text-muted)' }}>
                {telemetry.netReachable ? (
                  <Wifi className="w-3.5 h-3.5" style={{ color: 'var(--t-success)' }} />
                ) : (
                  <Activity className="w-3.5 h-3.5" style={{ color: 'var(--t-warning)' }} />
                )}
                <span>ENCLAVE</span>
              </div>
              <div
                className="t-text-mono font-bold whitespace-nowrap"
                style={{ color: telemetry.netReachable ? 'var(--t-success)' : 'var(--t-warning)' }}
              >
                {telemetry.netReachable ? `${telemetry.latencyMs}ms UP` : 'DEGRADED'}
              </div>
            </div>
          </div>

          {/* Live Process List */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="t-text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--t-text-muted)' }}>
                Host Processes (maren-x1)
              </span>
              {telemetry.suspiciousCount > 0 && (
                <span
                  className="px-2 py-0.5 t-text-xs font-bold"
                  style={{ backgroundColor: 'var(--t-alert-bg)', color: 'var(--t-alert)' }}
                >
                  {telemetry.suspiciousCount} Suspicious
                </span>
              )}
            </div>

            <div
              className="max-h-52 overflow-y-auto divide-y t-bevel-inset t-text-mono"
              style={{
                backgroundColor: 'var(--t-surface-inset)',
                borderColor: 'var(--t-border-subtle)',
              }}
            >
              {processes.length === 0 ? (
                <div className="p-3 t-font-sans t-text-xs" style={{ color: 'var(--t-text-muted)' }}>
                  No tracked background anomalies on maren-x1.
                </div>
              ) : (
                [...processes]
                  .sort((a, b) => Number(Boolean(b.suspicious)) - Number(Boolean(a.suspicious)))
                  .map((p) => (
                  <div
                    key={p.pid}
                    className="px-3 py-2 flex items-center justify-between gap-2"
                    style={{
                      backgroundColor: p.suspicious ? 'var(--t-alert-bg)' : 'transparent',
                      borderColor: 'var(--t-border-subtle)',
                    }}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className="font-bold"
                          style={{ color: p.suspicious ? 'var(--t-alert)' : 'var(--t-info)' }}
                        >
                          PID {p.pid}
                        </span>
                        <span style={{ color: 'var(--t-text-muted)' }}>
                          {p.user}@{p.tty}
                        </span>
                        <span
                          className="font-semibold"
                          style={{ color: p.suspicious ? 'var(--t-alert)' : 'var(--t-text-muted)' }}
                        >
                          {p.cpu.toFixed(1)}% CPU
                        </span>
                      </div>
                      <div className="break-all" style={{ color: 'var(--t-text)' }}>
                        {p.command}
                      </div>
                      {p.note && (
                        <div className="t-font-sans t-text-xs font-semibold" style={{ color: 'var(--t-alert)' }}>
                          {p.note}
                        </div>
                      )}
                    </div>
                    {p.killable && (
                      <button
                        type="button"
                        onClick={() => killProcess(p.pid)}
                        className="px-2.5 py-1 t-btn-alert t-font-sans t-text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0"
                      >
                        <Skull className="w-3.5 h-3.5" />
                        <span>Kill</span>
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Quick Workstation Toggles */}
          <div
            className="pt-2.5 border-t-2 space-y-2.5"
            style={{ borderColor: 'var(--t-border-subtle)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCrtEnabled(!crtEnabled)}
                  className={`px-2.5 py-1 t-text-xs font-bold flex items-center gap-1.5 whitespace-nowrap ${
                    crtEnabled ? 't-btn-primary' : 't-btn'
                  }`}
                >
                  <Monitor className="w-3.5 h-3.5" />
                  <span>CRT: {crtEnabled ? 'ON' : 'OFF'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    openApp('net');
                  }}
                  className="px-2.5 py-1 t-btn t-text-xs font-semibold whitespace-nowrap"
                >
                  Open NetOps
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSettings();
                }}
                className="px-2.5 py-1 t-btn-accent t-text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Palette className="w-3.5 h-3.5" />
                <span>Theme: {activeTheme.name}</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSoundEnabled(!soundEnabled)}
                aria-label={soundEnabled ? 'Mute sound' : 'Unmute sound'}
                className="px-2 py-1 t-btn t-text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                {soundEnabled && soundVolume > 0 ? (
                  <Volume2 className="w-3.5 h-3.5" style={{ color: 'var(--t-accent-text)' }} />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" style={{ color: 'var(--t-text-muted)' }} />
                )}
                <span>{soundEnabled ? `${Math.round(soundVolume * 100)}%` : 'MUTED'}</span>
              </button>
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
                aria-label="Tray audio volume"
                className="flex-1 h-2 cursor-pointer"
                style={{ accentColor: 'var(--t-primary-bg)' }}
              />
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
