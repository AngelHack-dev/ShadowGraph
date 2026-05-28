import React from 'react';
import { useStore } from '../hooks/useStore';
import { setState, t } from '../store/appStore';
import { api } from '../utils/ipc';
import { AppView } from '../../shared/types';

export const TitleBar: React.FC = () => {
  const state = useStore();
  const views: { key: AppView; shortcut: string }[] = [
    { key: 'editor', shortcut: '1' },
    { key: 'graph', shortcut: '2' },
    { key: 'canvas', shortcut: '3' },
  ];

  const viewLabels: Record<AppView, string> = {
    editor: t('view.editor'),
    graph: t('view.graph'),
    canvas: t('view.canvas'),
  };

  return (
    <div className="titlebar">
      <button
        className="titlebar-btn"
        style={{ WebkitAppRegion: 'no-drag' } as any}
        onClick={() => setState({ sidebarOpen: !state.sidebarOpen })}
        title="Toggle sidebar (Ctrl+B)"
      >
        ☰
      </button>

      <span className="titlebar-logo">ShadowGraph</span>

      <span className="titlebar-title">
        {state.vaultPath ? '/ ' + state.vaultPath.split(/[/\\]/).pop() : ''}
      </span>

      {state.vaultPath && (
        <div className="view-switcher">
          {views.map(v => (
            <button
              key={v.key}
              className={`view-btn ${state.currentView === v.key ? 'active' : ''}`}
              onClick={() => setState({ currentView: v.key })}
              title={`Ctrl+${v.shortcut}`}
            >
              {viewLabels[v.key]}
            </button>
          ))}
        </div>
      )}

      <button
        className="titlebar-btn"
        style={{ WebkitAppRegion: 'no-drag', marginLeft: 'auto' } as any}
        onClick={() => setState({ settingsOpen: !state.settingsOpen })}
        title={t('settings.title') + ' (Ctrl+,)'}
      >
        ⚙
      </button>

      <div className="titlebar-controls">
        <button className="titlebar-btn" onClick={() => api.minimize()}>─</button>
        <button className="titlebar-btn" onClick={() => api.maximize()}>□</button>
        <button className="titlebar-btn close" onClick={() => api.close()}>✕</button>
      </div>
    </div>
  );
};
