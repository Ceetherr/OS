export type AppId = 'term' | 'hex' | 'sql' | 'net' | 'board' | 'manual' | 'tracker';

export interface WindowState {
  id: string;
  appId: AppId;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
  zIndex: number;
  minimized: boolean;
  maximized: boolean;
  payload?: {
    filePath?: string;
    puzzleId?: string;
    manualPageId?: string;
    tab?: string;
    sqlPreset?: string;
  };
}
