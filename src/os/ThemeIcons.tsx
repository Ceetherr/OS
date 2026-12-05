import React from 'react';
import type { ThemeId } from '../engine/themes';
import type { AppId } from '../types/window';

export type ThemeIconKind = AppId | 'folder' | 'readme' | 'menu';

interface ThemeAppIconProps {
  kind: ThemeIconKind;
  themeId: ThemeId;
  size?: number;
  className?: string;
}

/* ==========================================================================
   1. Retro 90s: Original 32x32 colorful pixel-art grid icons (16x16 matrix)
   ========================================================================== */
function RetroPixelIcon({ kind, size }: { kind: ThemeIconKind; size: number }) {
  const s = size;
  switch (kind) {
    case 'term':
      return (
        <svg width={s} height={s} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="1" y="2" width="14" height="11" fill="#14121c" />
          <rect x="2" y="3" width="12" height="9" fill="#c9c5d3" />
          <rect x="2" y="3" width="12" height="2" fill="#4b2a7b" />
          <rect x="12" y="3" width="1" height="1" fill="#f2c14e" />
          <rect x="3" y="6" width="10" height="5" fill="#14121c" />
          <rect x="4" y="7" width="1" height="1" fill="#f2c14e" />
          <rect x="5" y="8" width="1" height="1" fill="#f2c14e" />
          <rect x="4" y="9" width="1" height="1" fill="#f2c14e" />
          <rect x="7" y="9" width="3" height="1" fill="#79eeb0" />
          <rect x="5" y="13" width="6" height="1" fill="#6c6880" />
          <rect x="3" y="14" width="10" height="1" fill="#14121c" />
        </svg>
      );
    case 'hex':
      return (
        <svg width={s} height={s} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="2" y="1" width="10" height="14" fill="#14121c" />
          <rect x="3" y="2" width="8" height="12" fill="#e7e4ef" />
          <rect x="4" y="3" width="6" height="2" fill="#4b2a7b" />
          <rect x="4" y="6" width="2" height="1" fill="#3f6f78" />
          <rect x="7" y="6" width="3" height="1" fill="#9b2335" />
          <rect x="4" y="8" width="3" height="1" fill="#14121c" />
          <rect x="4" y="10" width="2" height="1" fill="#3f6f78" />
          <rect x="8" y="8" width="5" height="5" fill="#14121c" />
          <rect x="9" y="9" width="3" height="3" fill="#f2c14e" />
          <rect x="13" y="13" width="2" height="2" fill="#4b2a7b" />
        </svg>
      );
    case 'sql':
      return (
        <svg width={s} height={s} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="3" y="2" width="10" height="12" fill="#14121c" />
          <rect x="4" y="3" width="8" height="2" fill="#f2c14e" />
          <rect x="4" y="6" width="8" height="2" fill="#3f6f78" />
          <rect x="5" y="6" width="2" height="1" fill="#c9c5d3" />
          <rect x="4" y="9" width="8" height="2" fill="#4b2a7b" />
          <rect x="5" y="9" width="2" height="1" fill="#f2c14e" />
          <rect x="4" y="12" width="8" height="1" fill="#3f6f78" />
        </svg>
      );
    case 'net':
      return (
        <svg width={s} height={s} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="1" y="2" width="6" height="5" fill="#14121c" />
          <rect x="2" y="3" width="4" height="3" fill="#3f6f78" />
          <rect x="9" y="2" width="6" height="5" fill="#14121c" />
          <rect x="10" y="3" width="4" height="3" fill="#4b2a7b" />
          <rect x="7" y="4" width="2" height="1" fill="#f2c14e" />
          <rect x="3" y="7" width="1" height="4" fill="#14121c" />
          <rect x="12" y="7" width="1" height="4" fill="#14121c" />
          <rect x="3" y="10" width="10" height="1" fill="#f2c14e" />
          <rect x="5" y="11" width="6" height="4" fill="#14121c" />
          <rect x="6" y="12" width="4" height="2" fill="#9b2335" />
        </svg>
      );
    case 'board':
      return (
        <svg width={s} height={s} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="1" y="2" width="14" height="12" fill="#14121c" />
          <rect x="2" y="3" width="12" height="10" fill="#c9c5d3" />
          <rect x="3" y="4" width="4" height="3" fill="#e7e4ef" />
          <rect x="4" y="4" width="1" height="1" fill="#9b2335" />
          <rect x="9" y="4" width="4" height="3" fill="#e7e4ef" />
          <rect x="10" y="4" width="1" height="1" fill="#4b2a7b" />
          <rect x="7" y="5" width="2" height="1" fill="#9b2335" />
          <rect x="6" y="9" width="5" height="3" fill="#f2c14e" />
          <rect x="5" y="7" width="1" height="3" fill="#4b2a7b" />
        </svg>
      );
    case 'manual':
      return (
        <svg width={s} height={s} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="2" y="2" width="12" height="12" fill="#14121c" />
          <rect x="3" y="3" width="4" height="10" fill="#4b2a7b" />
          <rect x="8" y="3" width="5" height="10" fill="#e7e4ef" />
          <rect x="9" y="5" width="3" height="1" fill="#14121c" />
          <rect x="9" y="7" width="3" height="1" fill="#3f6f78" />
          <rect x="9" y="9" width="2" height="1" fill="#9b2335" />
          <rect x="4" y="5" width="2" height="2" fill="#f2c14e" />
        </svg>
      );
    case 'tracker':
      return (
        <svg width={s} height={s} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="3" y="2" width="10" height="13" fill="#14121c" />
          <rect x="6" y="1" width="4" height="2" fill="#f2c14e" />
          <rect x="4" y="4" width="8" height="10" fill="#e7e4ef" />
          <rect x="5" y="6" width="2" height="2" fill="#4b2a7b" />
          <rect x="8" y="6" width="3" height="1" fill="#14121c" />
          <rect x="5" y="9" width="2" height="2" fill="#9b2335" />
          <rect x="8" y="9" width="3" height="1" fill="#14121c" />
          <rect x="5" y="12" width="6" height="1" fill="#3f6f78" />
        </svg>
      );
    case 'folder':
      return (
        <svg width={s} height={s} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="1" y="3" width="6" height="2" fill="#14121c" />
          <rect x="2" y="4" width="4" height="1" fill="#f2c14e" />
          <rect x="1" y="5" width="14" height="9" fill="#14121c" />
          <rect x="2" y="6" width="12" height="7" fill="#f2c14e" />
          <rect x="2" y="6" width="12" height="1" fill="#fff2b2" />
          <rect x="4" y="8" width="8" height="4" fill="#d9a536" />
          <rect x="6" y="9" width="4" height="2" fill="#4b2a7b" />
        </svg>
      );
    case 'readme':
      return (
        <svg width={s} height={s} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="3" y="1" width="10" height="14" fill="#14121c" />
          <rect x="4" y="2" width="8" height="12" fill="#e7e4ef" />
          <rect x="9" y="2" width="3" height="3" fill="#c9c5d3" />
          <rect x="5" y="4" width="3" height="1" fill="#9b2335" />
          <rect x="5" y="6" width="6" height="1" fill="#14121c" />
          <rect x="5" y="8" width="6" height="1" fill="#4b2a7b" />
          <rect x="5" y="10" width="4" height="1" fill="#3f6f78" />
        </svg>
      );
    case 'menu':
      return (
        <svg width={s} height={s} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="1" y="1" width="14" height="14" fill="#14121c" />
          <rect x="2" y="2" width="5" height="5" fill="#4b2a7b" />
          <rect x="9" y="2" width="5" height="5" fill="#f2c14e" />
          <rect x="2" y="9" width="5" height="5" fill="#3f6f78" />
          <rect x="9" y="9" width="5" height="5" fill="#9b2335" />
        </svg>
      );
  }
}

/* ==========================================================================
   2. Cinematic: Filled rounded modern glassmorphic icons (accent #5eead4)
   ========================================================================== */
function CinematicIcon({ kind, size }: { kind: ThemeIconKind; size: number }) {
  const s = size;
  const base = (
    <>
      <rect x="1" y="1" width="22" height="22" rx="6" fill="#1d2229" stroke="#313946" strokeWidth="1.2" />
      <rect x="2" y="2" width="20" height="9" rx="5" fill="#252c36" opacity="0.55" />
    </>
  );
  switch (kind) {
    case 'term':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          {base}
          <path d="M6.5 9.5L10.5 12L6.5 14.5" stroke="#5eead4" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <rect x="12" y="14" width="5.5" height="2" rx="1" fill="#eceef1" />
        </svg>
      );
    case 'hex':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          {base}
          <rect x="5" y="6" width="6" height="5" rx="1.5" fill="#5eead4" />
          <rect x="13" y="6" width="6" height="5" rx="1.5" fill="#334155" />
          <rect x="5" y="13" width="6" height="5" rx="1.5" fill="#334155" />
          <rect x="13" y="13" width="6" height="5" rx="1.5" fill="#fbbf24" />
        </svg>
      );
    case 'sql':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          {base}
          <ellipse cx="12" cy="7.5" rx="6" ry="2.4" fill="#5eead4" />
          <path d="M6 10.5C6 11.8 8.7 12.8 12 12.8C15.3 12.8 18 11.8 18 10.5V13C18 14.3 15.3 15.3 12 15.3C8.7 15.3 6 14.3 6 13Z" fill="#94a3b8" />
          <path d="M6 14.8C6 16.1 8.7 17.1 12 17.1C15.3 17.1 18 16.1 18 14.8V17C18 18.3 15.3 19.3 12 19.3C8.7 19.3 6 18.3 6 17Z" fill="#64748b" />
        </svg>
      );
    case 'net':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          {base}
          <circle cx="7" cy="8.5" r="2.3" fill="#5eead4" />
          <circle cx="17" cy="8.5" r="2.3" fill="#5eead4" />
          <circle cx="12" cy="16.5" r="2.5" fill="#fbbf24" />
          <path d="M9 9.5L15 9.5M8 10.5L11 14.5M16 10.5L13 14.5" stroke="#eceef1" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'board':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          {base}
          <rect x="5" y="6" width="6" height="4.5" rx="1.5" fill="#5eead4" />
          <rect x="13" y="6" width="6" height="4.5" rx="1.5" fill="#eceef1" />
          <rect x="8.5" y="13.5" width="7" height="4.5" rx="1.5" fill="#fbbf24" />
          <path d="M11 8.2H13M16 10.5L12 13.5" stroke="#94a3b8" strokeWidth="1.5" />
        </svg>
      );
    case 'manual':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          {base}
          <rect x="6" y="5.5" width="12" height="13" rx="2" fill="#eceef1" />
          <rect x="6" y="5.5" width="3.5" height="13" rx="1" fill="#5eead4" />
          <rect x="11" y="8.5" width="5" height="1.5" rx="0.7" fill="#1d2229" />
          <rect x="11" y="11.5" width="4" height="1.5" rx="0.7" fill="#475569" />
        </svg>
      );
    case 'tracker':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          {base}
          <rect x="6" y="5.5" width="12" height="13" rx="2.5" fill="#2a323f" />
          <rect x="9" y="4.5" width="6" height="2.2" rx="1" fill="#5eead4" />
          <path d="M8.5 11.5L10.8 13.8L15.5 9" stroke="#5eead4" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <rect x="8.5" y="15.5" width="7" height="1.5" rx="0.7" fill="#94a3b8" />
        </svg>
      );
    case 'folder':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 7C3 5.9 3.9 5 5 5H9.5L11.5 7H19C20.1 7 21 7.9 21 9V17C21 18.1 20.1 19 19 19H5C3.9 19 3 18.1 3 17V7Z" fill="#5eead4" />
          <rect x="3" y="9" width="18" height="10" rx="2" fill="#2dd4bf" />
          <rect x="7" y="12" width="10" height="2" rx="1" fill="#0b0d10" opacity="0.7" />
        </svg>
      );
    case 'readme':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="5" y="3.5" width="14" height="17" rx="3" fill="#eceef1" />
          <circle cx="9" cy="8" r="1.5" fill="#fbbf24" />
          <rect x="8" y="11" width="8" height="1.6" rx="0.8" fill="#171a1f" />
          <rect x="8" y="14" width="6" height="1.6" rx="0.8" fill="#475569" />
        </svg>
      );
    case 'menu':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="3" width="8" height="8" rx="2.5" fill="#5eead4" />
          <rect x="13" y="3" width="8" height="8" rx="2.5" fill="#334155" />
          <rect x="3" y="13" width="8" height="8" rx="2.5" fill="#334155" />
          <rect x="13" y="13" width="8" height="8" rx="2.5" fill="#fbbf24" />
        </svg>
      );
  }
}

/* ==========================================================================
   3. Neon Hacker: Square wireframe/outline neon icons (#39ffb0 / #ff5cc8 / #6d5dfc)
   ========================================================================== */
function NeonIcon({ kind, size }: { kind: ThemeIconKind; size: number }) {
  const s = size;
  const frame = (
    <rect x="1.5" y="1.5" width="21" height="21" fill="#07060d" stroke="#6d5dfc" strokeWidth="1.5" />
  );
  switch (kind) {
    case 'term':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          {frame}
          <path d="M6 8.5L10.5 12L6 15.5" stroke="#39ffb0" strokeWidth="2" strokeLinecap="square" />
          <path d="M12.5 15.5H18" stroke="#ff5cc8" strokeWidth="2" />
        </svg>
      );
    case 'hex':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          {frame}
          <polygon points="12,5 18,8.5 18,15.5 12,19 6,15.5 6,8.5" stroke="#39ffb0" strokeWidth="1.75" />
          <rect x="9.5" y="9.5" width="5" height="5" stroke="#ff5cc8" strokeWidth="1.5" />
        </svg>
      );
    case 'sql':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          {frame}
          <ellipse cx="12" cy="7.5" rx="5.5" ry="2" stroke="#39ffb0" strokeWidth="1.6" />
          <path d="M6.5 7.5V16.5C6.5 17.6 9 18.5 12 18.5C15 18.5 17.5 17.6 17.5 16.5V7.5" stroke="#39ffb0" strokeWidth="1.6" />
          <path d="M6.5 12C6.5 13.1 9 14 12 14C15 14 17.5 13.1 17.5 12" stroke="#ff5cc8" strokeWidth="1.5" />
        </svg>
      );
    case 'net':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          {frame}
          <rect x="5" y="5.5" width="4.5" height="4.5" stroke="#39ffb0" strokeWidth="1.5" />
          <rect x="14.5" y="5.5" width="4.5" height="4.5" stroke="#39ffb0" strokeWidth="1.5" />
          <rect x="9.75" y="14.5" width="4.5" height="4.5" stroke="#ff5cc8" strokeWidth="1.5" />
          <path d="M9.5 7.7H14.5M7.2 10V12.5H16.8V10M12 12.5V14.5" stroke="#6d5dfc" strokeWidth="1.5" />
        </svg>
      );
    case 'board':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          {frame}
          <rect x="5" y="6" width="5" height="4" stroke="#39ffb0" strokeWidth="1.5" />
          <rect x="14" y="6" width="5" height="4" stroke="#39ffb0" strokeWidth="1.5" />
          <rect x="9" y="14" width="6" height="4" stroke="#ff5cc8" strokeWidth="1.5" />
          <path d="M10 8H14M16.5 10L13 14" stroke="#39ffb0" strokeWidth="1.4" />
        </svg>
      );
    case 'manual':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          {frame}
          <path d="M6 5.5H18V18.5H6V5.5Z" stroke="#39ffb0" strokeWidth="1.5" />
          <path d="M9.5 5.5V18.5" stroke="#6d5dfc" strokeWidth="1.5" />
          <path d="M12 9.5H15.5M12 13H15.5" stroke="#ff5cc8" strokeWidth="1.5" />
        </svg>
      );
    case 'tracker':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          {frame}
          <path d="M6 7H18V18.5H6V7Z" stroke="#39ffb0" strokeWidth="1.5" />
          <path d="M9 5H15V7H9V5Z" stroke="#ff5cc8" strokeWidth="1.5" />
          <path d="M8.5 12.5L11 15L15.5 10" stroke="#39ffb0" strokeWidth="1.8" />
        </svg>
      );
    case 'folder':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M2.5 5.5H9.5L11.5 7.5H21.5V18.5H2.5V5.5Z" fill="#07060d" stroke="#39ffb0" strokeWidth="1.7" />
          <path d="M6 12H18" stroke="#ff5cc8" strokeWidth="1.5" />
        </svg>
      );
    case 'readme':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M5 3.5H15L19 7.5V20.5H5V3.5Z" fill="#07060d" stroke="#ff5cc8" strokeWidth="1.7" />
          <path d="M8.5 10H15.5M8.5 13.5H15.5M8.5 17H13" stroke="#39ffb0" strokeWidth="1.5" />
        </svg>
      );
    case 'menu':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <polygon points="12,3 21,12 12,21 3,12" stroke="#39ffb0" strokeWidth="1.8" />
          <rect x="9.5" y="9.5" width="5" height="5" stroke="#ff5cc8" strokeWidth="1.6" />
        </svg>
      );
  }
}

/* ==========================================================================
   4. Detective Noir: Desk evidence & manila dossier icons (#e8e0cf / #9b2c1f / #d9a85c)
   ========================================================================== */
function NoirIcon({ kind, size }: { kind: ThemeIconKind; size: number }) {
  const s = size;
  switch (kind) {
    case 'term':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="2" y="4" width="20" height="16" rx="2" fill="#24201c" stroke="#d9a85c" strokeWidth="1.5" />
          <rect x="4" y="6" width="16" height="9" fill="#121110" />
          <path d="M6.5 9L9.5 11L6.5 13" stroke="#d9a85c" strokeWidth="1.7" fill="none" />
          <rect x="11" y="12" width="5" height="1.5" fill="#e8e0cf" />
          <rect x="5" y="17" width="14" height="1.5" fill="#9b2c1f" />
        </svg>
      );
    case 'hex':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="3" width="13" height="16" rx="1" fill="#e8e0cf" stroke="#221e19" strokeWidth="1.3" />
          <rect x="5" y="6" width="7" height="1.5" fill="#221e19" />
          <rect x="5" y="9" width="5" height="1.5" fill="#9b2c1f" />
          <circle cx="16" cy="15" r="4.5" fill="#1b1917" stroke="#d9a85c" strokeWidth="1.8" />
          <line x1="19" y1="18" x2="22" y2="21" stroke="#d9a85c" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case 'sql':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="1.5" fill="#24201c" stroke="#d9a85c" strokeWidth="1.4" />
          <rect x="5" y="6" width="14" height="3.5" fill="#e8e0cf" />
          <rect x="10" y="7" width="4" height="1.5" fill="#9b2c1f" />
          <rect x="5" y="11" width="14" height="3.5" fill="#d8cbb0" />
          <rect x="10" y="12" width="4" height="1.5" fill="#221e19" />
          <rect x="5" y="15.5" width="14" height="3" fill="#c7b89c" />
        </svg>
      );
    case 'net':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="2" y="3" width="20" height="18" rx="2" fill="#1b1917" stroke="#d9a85c" strokeWidth="1.4" />
          <circle cx="7" cy="8.5" r="2.2" fill="#d9a85c" />
          <circle cx="17" cy="8.5" r="2.2" fill="#9b2c1f" />
          <path d="M9.2 8.5H14.8M7 10.8V16H17V10.8" stroke="#e8e0cf" strokeWidth="1.5" fill="none" />
          <rect x="9.5" y="14.5" width="5" height="3" fill="#d9a85c" />
        </svg>
      );
    case 'board':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="2" y="3" width="20" height="18" rx="1" fill="#e8e0cf" stroke="#5c4e3e" strokeWidth="1.5" />
          <rect x="4.5" y="5.5" width="5.5" height="4.5" fill="#f5efe2" stroke="#221e19" strokeWidth="1" />
          <rect x="14" y="5.5" width="5.5" height="4.5" fill="#f5efe2" stroke="#221e19" strokeWidth="1" />
          <rect x="8.5" y="13.5" width="7" height="4.5" fill="#f5efe2" stroke="#221e19" strokeWidth="1" />
          <path d="M7.2 7.5L16.7 7.5L12 15.2Z" stroke="#9b2c1f" strokeWidth="1.4" fill="none" />
          <circle cx="7.2" cy="7.2" r="1.1" fill="#9b2c1f" />
          <circle cx="16.7" cy="7.2" r="1.1" fill="#9b2c1f" />
        </svg>
      );
    case 'manual':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="4" y="3" width="16" height="18" rx="1.5" fill="#5e231c" stroke="#d9a85c" strokeWidth="1.3" />
          <rect x="4" y="3" width="3.5" height="18" fill="#2b241d" />
          <rect x="9.5" y="6" width="8" height="3" fill="#e8e0cf" />
          <rect x="10.5" y="7" width="6" height="1" fill="#221e19" />
          <rect x="9.5" y="15" width="8" height="1.5" fill="#d9a85c" />
        </svg>
      );
    case 'tracker':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="4" y="4" width="16" height="17" rx="1" fill="#e8e0cf" stroke="#5c4e3e" strokeWidth="1.5" />
          <rect x="8.5" y="2.5" width="7" height="3" rx="0.5" fill="#d9a85c" stroke="#221e19" strokeWidth="1" />
          <rect x="7" y="8" width="10" height="1.5" fill="#221e19" />
          <rect x="7" y="11" width="8" height="1.5" fill="#5c4e3e" />
          <circle cx="15" cy="16" r="2.7" fill="#9b2c1f" />
        </svg>
      );
    case 'folder':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          <path d="M2.5 5.5H10L12 7.5H21.5V19H2.5V5.5Z" fill="#d9a85c" stroke="#221e19" strokeWidth="1.4" />
          <rect x="4.5" y="9" width="15" height="8" fill="#e8e0cf" />
          <rect x="11" y="11" width="6.5" height="2.2" fill="#9b2c1f" />
        </svg>
      );
    case 'readme':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 3H15L19 7V21H5V3Z" fill="#e8e0cf" stroke="#221e19" strokeWidth="1.4" />
          <rect x="7.5" y="6.5" width="6" height="2" fill="#9b2c1f" />
          <rect x="7.5" y="11" width="9" height="1.5" fill="#221e19" />
          <rect x="7.5" y="14" width="9" height="1.5" fill="#5c4e3e" />
          <rect x="7.5" y="17" width="6" height="1.5" fill="#5c4e3e" />
        </svg>
      );
    case 'menu':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="9" fill="#9b2c1f" stroke="#d9a85c" strokeWidth="1.6" />
          <circle cx="12" cy="12" r="4.5" fill="none" stroke="#e8e0cf" strokeWidth="1.4" />
          <circle cx="12" cy="12" r="1.5" fill="#d9a85c" />
        </svg>
      );
  }
}

/* ==========================================================================
   5. Classic: Tactical dark blue workstation icons (#38bdf8 / #60a5fa / #f43f5e)
   ========================================================================== */
function ClassicIcon({ kind, size }: { kind: ThemeIconKind; size: number }) {
  const s = size;
  const shell = (
    <rect x="1.5" y="1.5" width="21" height="21" rx="3" fill="#0d1726" stroke="#38bdf8" strokeWidth="1.4" />
  );
  switch (kind) {
    case 'term':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          {shell}
          <path d="M6.5 9L10.5 12L6.5 15" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <rect x="12" y="14" width="5.5" height="2" fill="#f1f5f9" />
        </svg>
      );
    case 'hex':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          {shell}
          <rect x="5" y="6" width="6" height="5" fill="#38bdf8" />
          <rect x="13" y="6" width="6" height="5" fill="#1e3a5f" />
          <rect x="5" y="13" width="6" height="5" fill="#1e3a5f" />
          <rect x="13" y="13" width="6" height="5" fill="#34d399" />
        </svg>
      );
    case 'sql':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          {shell}
          <ellipse cx="12" cy="7.5" rx="6" ry="2.2" fill="#38bdf8" />
          <path d="M6 10.5V16.8C6 18 8.7 19 12 19C15.3 19 18 18 18 16.8V10.5" stroke="#93c5fd" strokeWidth="1.6" fill="none" />
          <path d="M6 13.8C6 15 8.7 16 12 16C15.3 16 18 15 18 13.8" stroke="#38bdf8" strokeWidth="1.5" fill="none" />
        </svg>
      );
    case 'net':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          {shell}
          <circle cx="7" cy="8" r="2.2" fill="#34d399" />
          <circle cx="17" cy="8" r="2.2" fill="#38bdf8" />
          <circle cx="12" cy="16.5" r="2.3" fill="#f43f5e" />
          <path d="M9.2 8H14.8M8 10L11 14.5M16 10L13 14.5" stroke="#cbd5e1" strokeWidth="1.5" />
        </svg>
      );
    case 'board':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          {shell}
          <rect x="5" y="6" width="5.5" height="4" fill="#38bdf8" />
          <rect x="13.5" y="6" width="5.5" height="4" fill="#93c5fd" />
          <rect x="9" y="14" width="6" height="4" fill="#34d399" />
          <path d="M10.5 8H13.5M16 10L12.5 14" stroke="#f1f5f9" strokeWidth="1.4" />
        </svg>
      );
    case 'manual':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          {shell}
          <rect x="6" y="5.5" width="12" height="13" fill="#1e293b" stroke="#93c5fd" strokeWidth="1.3" />
          <rect x="6" y="5.5" width="3" height="13" fill="#38bdf8" />
          <rect x="11" y="9" width="5" height="1.5" fill="#f1f5f9" />
          <rect x="11" y="12.5" width="4" height="1.5" fill="#94a3b8" />
        </svg>
      );
    case 'tracker':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          {shell}
          <rect x="6" y="5.5" width="12" height="13" fill="#162338" stroke="#60a5fa" strokeWidth="1.2" />
          <path d="M8.5 12L11 14.5L15.8 9" stroke="#34d399" strokeWidth="2" strokeLinecap="round" fill="none" />
          <rect x="8.5" y="16" width="7" height="1.4" fill="#94a3b8" />
        </svg>
      );
    case 'folder':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 6H9.5L11.5 8H21V18.5H3V6Z" fill="#1e3a5f" stroke="#38bdf8" strokeWidth="1.5" />
          <rect x="3" y="9.5" width="18" height="9" fill="#0d1726" stroke="#38bdf8" strokeWidth="1.3" />
          <rect x="7" y="13" width="10" height="1.8" fill="#38bdf8" />
        </svg>
      );
    case 'readme':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 3.5H15L19 7.5V20.5H5V3.5Z" fill="#0d1726" stroke="#38bdf8" strokeWidth="1.5" />
          <rect x="8" y="9.5" width="8" height="1.5" fill="#34d399" />
          <rect x="8" y="13" width="8" height="1.5" fill="#f1f5f9" />
          <rect x="8" y="16.5" width="5" height="1.5" fill="#94a3b8" />
        </svg>
      );
    case 'menu':
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
          <polygon points="12,3 20.5,8 20.5,16 12,21 3.5,16 3.5,8" fill="#0d1726" stroke="#38bdf8" strokeWidth="1.7" />
          <polygon points="12,7.5 16.5,10 16.5,14 12,16.5 7.5,14 7.5,10" fill="#38bdf8" />
        </svg>
      );
  }
}

export function ThemeAppIcon({ kind, themeId, size = 18, className = '' }: ThemeAppIconProps) {
  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 leading-none ${className}`}
      style={{ width: size, height: size }}
    >
      {themeId === 'retro90s' ? (
        <RetroPixelIcon kind={kind} size={size} />
      ) : themeId === 'cinematic' ? (
        <CinematicIcon kind={kind} size={size} />
      ) : themeId === 'neon' ? (
        <NeonIcon kind={kind} size={size} />
      ) : themeId === 'noir' ? (
        <NoirIcon kind={kind} size={size} />
      ) : (
        <ClassicIcon kind={kind} size={size} />
      )}
    </span>
  );
}
