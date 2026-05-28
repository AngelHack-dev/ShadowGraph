// ============================================================
// ShadowGraph — Shared Types (v2)
// ============================================================

export interface VaultMeta { path: string; name: string; }

export interface NoteMeta {
  filename: string;
  title: string;
  relativePath: string;
  tags: string[];
  links: string[];
  lastModified: number;
}

export interface CanvasCard {
  id: string;
  x: number; y: number;
  width: number; height: number;
  text: string;
  color?: string;
  collapsed?: boolean;
  locked?: boolean;          // NEW: tidy won't move locked cards
  linkedNote?: string;
}

export interface CanvasConnection {
  id: string;
  fromId: string; toId: string;
  fromAnchor?: AnchorDir; toAnchor?: AnchorDir;
  label?: string; color?: string;
  style?: 'solid' | 'dashed';
}

export type AnchorDir = 'top' | 'right' | 'bottom' | 'left';

export interface CanvasGroup {
  id: string;
  x: number; y: number;
  width: number; height: number;
  label?: string; color?: string;
}

export interface CanvasBoard {
  id: string; name: string;
  cards: CanvasCard[];
  connections: CanvasConnection[];
  groups: CanvasGroup[];
  viewport?: { x: number; y: number; zoom: number };
}

// ── Graph Lens (NEW) ──
export interface GraphLens {
  id: string;
  name: string;
  scope: 'global' | 'local';
  centerNote?: string;       // for local scope
  depth: 1 | 2 | 3;
  includeTags: string[];     // show only nodes with these tags (empty = all)
  excludeTags: string[];     // hide nodes with these tags
  nameFilter: string;        // text filter on title
  unlinkedOnly: boolean;     // show only orphan nodes
  highlight: boolean;        // dim non-matching instead of hiding
}

export interface LensesFile {
  version: 1;
  lenses: GraphLens[];
}

// ── Types ──
export interface GraphNode {
  id: string; title: string; tags: string[];
  linkCount: number;
  x?: number; y?: number; vx?: number; vy?: number;
}

export interface GraphLink { source: string; target: string; }

export type AppView = 'editor' | 'graph' | 'canvas';
export type ThemeMode = 'dark' | 'light' | 'violet' | 'crimson' | 'amber' | 'ocean';
export type Density = 'compact' | 'comfortable';
export type Language = 'en' | 'ru';

export interface AppSettings {
  theme: ThemeMode;
  density: Density;
  language: Language;
  lastVaultPath?: string;
  recentNotes: string[];
  lastOpenBoard?: string;
}

// ── IPC ──
export const IPC = {
  OPEN_VAULT: 'vault:open',
  GET_VAULT_PATH: 'vault:getPath',
  READ_NOTES: 'notes:readAll',
  READ_NOTE: 'note:read',
  SAVE_NOTE: 'note:save',
  CREATE_NOTE: 'note:create',
  DELETE_NOTE: 'note:delete',
  READ_BOARDS: 'boards:readAll',
  READ_BOARD: 'board:read',
  SAVE_BOARD: 'board:save',
  CREATE_BOARD: 'board:create',
  DELETE_BOARD: 'board:delete',
  RENAME_BOARD: 'board:rename',
  READ_LENSES: 'lenses:readAll',
  SAVE_LENSES: 'lenses:save',
  GET_SETTINGS: 'settings:get',
  SAVE_SETTINGS: 'settings:save',
  EXPORT_PNG: 'canvas:exportPng',
  PICK_IMAGE: 'image:pick',
  GET_IMAGE: 'image:get',
} as const;
