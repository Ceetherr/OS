import React, { useRef } from 'react';
import { Maximize2, Minimize2, Minus, X } from 'lucide-react';
import type { WindowState } from '../types/window';
import { useTraceOS } from '../engine/store';

interface WindowFrameProps {
  win: WindowState;
  isActive: boolean;
  icon: React.ReactNode;
  children: React.ReactNode;
}

const MIN_W = 360;
const MIN_H = 260;
const TOP_PANEL_H = 0;
const BOTTOM_BAR_H = 44;

export function WindowFrame({ win, isActive, icon, children }: WindowFrameProps) {
  const {
    focusWindow,
    closeWindow,
    minimizeWindow,
    maximizeWindow,
    updateWindowRect,
  } = useTraceOS();

  const dragState = useRef<{
    mode: 'drag' | 'resize';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  if (win.minimized) return null;

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    focusWindow(win.id);
    if (win.maximized) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragState.current = {
      mode: 'drag',
      startX: e.clientX,
      startY: e.clientY,
      origX: win.x,
      origY: win.y,
      origW: win.w,
      origH: win.h,
    };
  };

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    focusWindow(win.id);
    if (win.maximized) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragState.current = {
      mode: 'resize',
      startX: e.clientX,
      startY: e.clientY,
      origX: win.x,
      origY: win.y,
      origW: win.w,
      origH: win.h,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragState.current;
    if (!st) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;

    if (st.mode === 'drag') {
      const nextX = Math.max(0, Math.min(vw - 120, st.origX + dx));
      const nextY = Math.max(TOP_PANEL_H, Math.min(vh - BOTTOM_BAR_H - 36, st.origY + dy));
      updateWindowRect(win.id, { x: nextX, y: nextY });
    } else {
      const maxW = vw - st.origX;
      const maxH = vh - BOTTOM_BAR_H - st.origY;
      const nextW = Math.max(MIN_W, Math.min(maxW, st.origW + dx));
      const nextH = Math.max(MIN_H, Math.min(maxH, st.origH + dy));
      updateWindowRect(win.id, { w: nextW, h: nextH });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragState.current) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      dragState.current = null;
    }
  };

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
  const clampedW = Math.min(win.w, Math.max(MIN_W, vw - 12));
  const clampedH = Math.min(win.h, Math.max(MIN_H, vh - TOP_PANEL_H - BOTTOM_BAR_H - 8));
  const clampedX = Math.max(0, Math.min(vw - Math.min(clampedW, 120), win.x));
  const clampedY = Math.max(TOP_PANEL_H, Math.min(vh - BOTTOM_BAR_H - 36, win.y));

  const style: React.CSSProperties = win.maximized
    ? {
        left: 0,
        top: TOP_PANEL_H,
        width: '100%',
        height: `calc(100% - ${TOP_PANEL_H + BOTTOM_BAR_H}px)`,
        zIndex: win.zIndex,
      }
    : {
        left: clampedX,
        top: clampedY,
        width: clampedW,
        height: clampedH,
        zIndex: win.zIndex,
      };

  return (
    <div
      style={style}
      onMouseDown={() => focusWindow(win.id)}
      data-active={isActive ? 'true' : 'false'}
      data-window-app={win.appId}
      className={`fixed flex flex-col overflow-hidden ${
        isActive ? 't-window-active' : 't-window-inactive'
      }`}
    >
      {/* Window Title Bar: Icon + Full Title + ONLY Minimize / Maximize / Close */}
      <div
        onPointerDown={handleHeaderPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onDoubleClick={() => maximizeWindow(win.id)}
        className="h-10 shrink-0 px-2.5 flex items-center justify-between gap-2 select-none cursor-grab active:cursor-grabbing border-b-2"
        style={{
          backgroundColor: isActive ? 'var(--t-title-active-bg)' : 'var(--t-title-inactive-bg)',
          color: isActive ? 'var(--t-title-active-text)' : 'var(--t-title-inactive-text)',
          borderColor: isActive ? 'var(--t-title-active-border)' : 'var(--t-title-inactive-border)',
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="shrink-0 inline-flex items-center justify-center"
            style={{
              color: isActive ? 'var(--t-title-active-accent)' : 'var(--t-title-inactive-accent)',
            }}
          >
            {icon}
          </span>
          <span className="t-heading-sm font-bold tracking-tight whitespace-nowrap">
            {win.title}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => minimizeWindow(win.id)}
            title="Minimize"
            aria-label={`Minimize ${win.title}`}
            className="w-7 h-7 flex items-center justify-center t-btn"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => maximizeWindow(win.id)}
            title={win.maximized ? 'Restore' : 'Maximize'}
            aria-label={`${win.maximized ? 'Restore' : 'Maximize'} ${win.title}`}
            className="w-7 h-7 flex items-center justify-center t-btn"
          >
            {win.maximized ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => closeWindow(win.id)}
            title="Close"
            aria-label={`Close ${win.title}`}
            className="w-7 h-7 flex items-center justify-center t-btn-alert"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* App Content */}
      <div
        className="flex-1 min-h-0 flex flex-col overflow-hidden"
        style={{ backgroundColor: 'var(--t-surface)', color: 'var(--t-text)' }}
      >
        {children}
      </div>

      {/* Bottom-right resize corner */}
      {!win.maximized && (
        <div
          onPointerDown={handleResizePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          title="Drag to resize"
          className="absolute right-0 bottom-0 z-20 w-4 h-4 cursor-nwse-resize flex items-end justify-end p-0.5"
          style={{ color: 'var(--t-text-muted)' }}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" className="opacity-85">
            <path d="M9 1L1 9M9 5L5 9" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </div>
      )}
    </div>
  );
}
