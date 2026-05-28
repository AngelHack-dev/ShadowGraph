import { AppSettings, AppView, NoteMeta, CanvasBoard, ThemeMode, Density, Language } from '../../shared/types';
import { translations, TranslationKey } from '../i18n/translations';

// ============================================================
// Simple reactive store (no Redux/Zustand dependency)
// ============================================================

type Listener = () => void;

export interface AppState {
  // Vault
  vaultPath: string | null;
  notes: NoteMeta[];
  boards: { id: string; name: string }[];

  // Navigation
  currentView: AppView;
  currentNote: NoteMeta | null;
  currentBoard: CanvasBoard | null;

  // Settings
  settings: AppSettings;

  // UI
  sidebarOpen: boolean;
  commandPaletteOpen: boolean;
  settingsOpen: boolean;
}

const defaultSettings: AppSettings = {
  theme: 'dark',
  density: 'compact',
  language: 'en',
  recentNotes: [],
};

let state: AppState = {
  vaultPath: null,
  notes: [],
  boards: [],
  currentView: 'editor',
  currentNote: null,
  currentBoard: null,
  settings: { ...defaultSettings },
  sidebarOpen: true,
  commandPaletteOpen: false,
  settingsOpen: false,
};

const listeners = new Set<Listener>();

export function getState(): AppState {
  return state;
}

export function setState(partial: Partial<AppState>) {
  state = { ...state, ...partial };
  listeners.forEach(l => l());
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Translation helper
export function t(key: TranslationKey): string {
  const lang = state.settings.language || 'en';
  return translations[lang][key] || translations['en'][key] || key;
}

// Settings helpers
export function updateSettings(partial: Partial<AppSettings>) {
  setState({ settings: { ...state.settings, ...partial } });
}

export function addRecentNote(relativePath: string) {
  const recents = [relativePath, ...state.settings.recentNotes.filter(r => r !== relativePath)].slice(0, 10);
  updateSettings({ recentNotes: recents });
}
