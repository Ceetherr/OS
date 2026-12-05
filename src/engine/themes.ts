export type ThemeId = 'retro90s' | 'cinematic' | 'neon' | 'noir' | 'classic';

export const DEFAULT_THEME_ID: ThemeId = 'retro90s';
export const THEME_STORAGE_KEY = 'traceos_theme_v1';

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  tagline: string;
  fontSummary: string;
  badgeLabel: string;
  implemented: boolean;
  preview: {
    wallpaper: string;
    surface: string;
    titleBar: string;
    accent: string;
    alert: string;
    terminal: string;
    caseSurface: string;
    text: string;
    radius: string;
  };
}

export const THEMES: ThemeDefinition[] = [
  {
    id: 'retro90s',
    name: 'Retro 90s',
    tagline: 'Beveled slate chrome, hard shadows, dithered teal desktop',
    fontSummary: 'Jersey 10 · IBM Plex Sans · VT323',
    badgeLabel: 'Default',
    implemented: true,
    preview: {
      wallpaper: '#3f6f78',
      surface: '#c9c5d3',
      titleBar: '#4b2a7b',
      accent: '#f2c14e',
      alert: '#9b2335',
      terminal: '#14121c',
      caseSurface: '#e7e4ef',
      text: '#14121c',
      radius: '0px',
    },
  },
  {
    id: 'cinematic',
    name: 'Cinematic',
    tagline: 'Obsidian glass surfaces, teal highlights, mountain ridge backdrop',
    fontSummary: 'Inter · JetBrains Mono',
    badgeLabel: 'Glass',
    implemented: true,
    preview: {
      wallpaper: '#0b0d10',
      surface: '#171a1f',
      titleBar: '#1f252e',
      accent: '#5eead4',
      alert: '#fbbf24',
      terminal: '#0b0d10',
      caseSurface: '#171a1f',
      text: '#eceef1',
      radius: '6px',
    },
  },
  {
    id: 'neon',
    name: 'Neon Hacker',
    tagline: 'Deep void canvas, phosphor green & magenta vector glow',
    fontSummary: 'Chakra Petch · JetBrains Mono',
    badgeLabel: 'Glow',
    implemented: true,
    preview: {
      wallpaper: '#07060d',
      surface: '#0c0a18',
      titleBar: '#6d5dfc',
      accent: '#39ffb0',
      alert: '#ff5cc8',
      terminal: '#07060d',
      caseSurface: '#131026',
      text: '#ecebff',
      radius: '0px',
    },
  },
  {
    id: 'noir',
    name: 'Detective Noir',
    tagline: 'Smoked espresso desk with aged paper case-file dossiers',
    fontSummary: 'Playfair Display · IBM Plex',
    badgeLabel: 'Dossier',
    implemented: true,
    preview: {
      wallpaper: '#121110',
      surface: '#1b1917',
      titleBar: '#2b241d',
      accent: '#d9a85c',
      alert: '#9b2c1f',
      terminal: '#121110',
      caseSurface: '#e8e0cf',
      text: '#f0e7d6',
      radius: '2px',
    },
  },
  {
    id: 'classic',
    name: 'Classic',
    tagline: 'Tactical dark blue workstation with sharper contrast & legibility',
    fontSummary: 'Plus Jakarta · JetBrains Mono',
    badgeLabel: 'Tactical',
    implemented: true,
    preview: {
      wallpaper: '#070a0f',
      surface: '#0d1522',
      titleBar: '#17253a',
      accent: '#38bdf8',
      alert: '#f43f5e',
      terminal: '#070a0f',
      caseSurface: '#121d2f',
      text: '#f1f5f9',
      radius: '2px',
    },
  },
];

export function isThemeId(val: unknown): val is ThemeId {
  return (
    val === 'retro90s' ||
    val === 'cinematic' ||
    val === 'neon' ||
    val === 'noir' ||
    val === 'classic'
  );
}

export function getThemeDefinition(id: ThemeId): ThemeDefinition {
  return THEMES.find((t) => t.id === id) || THEMES[0];
}

export function readStoredThemeId(): ThemeId {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (isThemeId(raw)) {
      const def = getThemeDefinition(raw);
      return def.implemented ? def.id : DEFAULT_THEME_ID;
    }
    return DEFAULT_THEME_ID;
  } catch {
    return DEFAULT_THEME_ID;
  }
}

export function writeStoredThemeId(id: ThemeId): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, id);
  } catch {
    // ignore storage quota errors gracefully
  }
}

export function applyThemeToDocument(id: ThemeId): void {
  try {
    if (typeof document === 'undefined' || !document.documentElement) return;
    const def = getThemeDefinition(id);
    const effectiveId = def.implemented ? def.id : DEFAULT_THEME_ID;
    if (typeof document.documentElement.setAttribute === 'function') {
      document.documentElement.setAttribute('data-theme', effectiveId);
    } else if (document.documentElement.dataset) {
      document.documentElement.dataset.theme = effectiveId;
    }
  } catch {
    // ignore in minimal non-DOM test environments
  }
}
