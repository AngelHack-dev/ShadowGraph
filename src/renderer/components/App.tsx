import React, { useEffect, useCallback } from 'react';
import { useStore } from '../hooks/useStore';
import { getState, setState, updateSettings } from '../store/appStore';
import { api } from '../utils/ipc';
import { TitleBar } from './TitleBar';
import { Sidebar } from './Sidebar';
import { EditorView } from './EditorView';
import { GraphView } from './GraphView';
import { CanvasView } from './CanvasView';
import { CommandPalette } from './CommandPalette';
import { SettingsPanel } from './SettingsPanel';
import { VaultPicker } from './VaultPicker';

export const App: React.FC = () => {
  const state = useStore();

  // Load settings and vault on mount
  useEffect(() => {
    (async () => {
      const settings = await api.getSettings();
      setState({ settings });
      
      const vaultPath = await api.getVaultPath();
      if (vaultPath) {
        setState({ vaultPath });
        await loadVaultData(vaultPath);
      }
    })();
  }, []);

  // Save settings when they change
  useEffect(() => {
    api.saveSettings(state.settings);
  }, [state.settings]);

  // Global keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // Ctrl+K — command palette
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        setState({ commandPaletteOpen: !getState().commandPaletteOpen });
      }
      // Ctrl+, — settings
      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        setState({ settingsOpen: !getState().settingsOpen });
      }
      // Ctrl+1/2/3 — switch views
      if ((e.ctrlKey || e.metaKey) && e.key === '1') {
        e.preventDefault();
        setState({ currentView: 'editor' });
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '2') {
        e.preventDefault();
        setState({ currentView: 'graph' });
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '3') {
        e.preventDefault();
        setState({ currentView: 'canvas' });
      }
      // Escape — close overlays
      if (e.key === 'Escape') {
        const s = getState();
        if (s.commandPaletteOpen) setState({ commandPaletteOpen: false });
        else if (s.settingsOpen) setState({ settingsOpen: false });
      }
      // Ctrl+B — toggle sidebar
      if ((e.ctrlKey || e.metaKey) && e.key === 'b') {
        e.preventDefault();
        setState({ sidebarOpen: !getState().sidebarOpen });
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const theme = state.settings.theme;
  const density = state.settings.density;

  if (!state.vaultPath) {
    return (
      <div className="app-container" data-theme={theme} data-density={density}>
        <TitleBar />
        <VaultPicker />
      </div>
    );
  }

  return (
    <div className="app-container" data-theme={theme} data-density={density}>
      <TitleBar />
      <div className="app-body">
        <Sidebar />
        <div className="main-content">
          {state.currentView === 'editor' && <EditorView />}
          {state.currentView === 'graph' && <GraphView />}
          {state.currentView === 'canvas' && <CanvasView />}
        </div>
        {state.settingsOpen && <SettingsPanel />}
      </div>
      {state.commandPaletteOpen && <CommandPalette />}
    </div>
  );
};

export async function loadVaultData(vaultPath: string) {
  const [notes, boards] = await Promise.all([
    api.readNotes(vaultPath),
    api.readBoards(vaultPath),
  ]);
  setState({ notes, boards });
}
