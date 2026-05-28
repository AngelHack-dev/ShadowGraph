import React from 'react';
import { useStore } from '../hooks/useStore';
import { setState, t, updateSettings } from '../store/appStore';
import { ThemeMode } from '../../shared/types';

const THEMES: { id: ThemeMode; label: string; dot: string }[] = [
  { id: 'dark',    label: 'settings.dark',    dot: '#0d0d0d' },
  { id: 'light',   label: 'settings.light',   dot: '#fafafa' },
  { id: 'violet',  label: 'settings.violet',  dot: '#b4a0e8' },
  { id: 'crimson', label: 'settings.crimson', dot: '#e85050' },
  { id: 'amber',   label: 'settings.amber',   dot: '#e8a840' },
  { id: 'ocean',   label: 'settings.ocean',   dot: '#50c8e8' },
];

export const SettingsPanel: React.FC = () => {
  const state = useStore();
  const { settings } = state;

  return (
    <div className="settings-panel">
      <div className="settings-panel-header">
        <h3 style={{ fontSize: 'var(--font-size-lg)', fontWeight: 600 }}>{t('settings.title')}</h3>
        <button className="titlebar-btn" onClick={() => setState({ settingsOpen: false })} style={{ fontSize: 16 }}>✕</button>
      </div>
      <div className="settings-panel-body">
        {/* Theme */}
        <div style={{ marginBottom: 'var(--spacing-lg)' }}>
          <div style={{ fontSize: 'var(--font-size-sm)', color: 'var(--text-secondary)', marginBottom: 'var(--spacing-sm)' }}>
            {t('settings.theme')}
          </div>
          <div className="theme-grid">
            {THEMES.map(th => (
              <button
                key={th.id}
                className={`theme-swatch ${settings.theme === th.id ? 'active' : ''}`}
                onClick={() => updateSettings({ theme: th.id })}
              >
                <span className="theme-swatch-dot" style={{ background: th.dot, border: th.id === 'light' ? '1px solid #ccc' : 'none' }} />
                {t(th.label as any)}
              </button>
            ))}
          </div>
        </div>

        {/* Density */}
        <div className="settings-row">
          <label>{t('settings.density')}</label>
          <div className="settings-toggle">
            <button className={settings.density === 'compact' ? 'active' : ''} onClick={() => updateSettings({ density: 'compact' })}>{t('settings.compact')}</button>
            <button className={settings.density === 'comfortable' ? 'active' : ''} onClick={() => updateSettings({ density: 'comfortable' })}>{t('settings.comfortable')}</button>
          </div>
        </div>

        {/* Language */}
        <div className="settings-row">
          <label>{t('settings.language')}</label>
          <div className="settings-toggle">
            <button className={settings.language === 'en' ? 'active' : ''} onClick={() => updateSettings({ language: 'en' })}>EN</button>
            <button className={settings.language === 'ru' ? 'active' : ''} onClick={() => updateSettings({ language: 'ru' })}>RU</button>
          </div>
        </div>

        {/* Shortcuts */}
        <div style={{ marginTop: 'var(--spacing-xl)', borderTop: '1px solid var(--border)', paddingTop: 'var(--spacing-lg)' }}>
          <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 'var(--spacing-md)', fontWeight: 600 }}>
            Shortcuts
          </div>
          {[
            ['Ctrl+K', t('cmd.palette')], ['Ctrl+1/2/3', 'Editor / Graph / Canvas'],
            ['Ctrl+B', 'Sidebar'], ['Ctrl+,', t('settings.title')],
            ['Ctrl+Z/Y', `${t('undo')}/${t('redo')}`], ['Ctrl+D', t('btn.duplicate')],
            ['Del', t('btn.delete')], ['T', `${t('canvas.tidy')} (Canvas)`],
            ['N', 'New card'], ['F', 'Fit'], ['C', 'Collapse'],
          ].map(([k, d]) => (
            <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0', fontSize: 'var(--font-size-xs)' }}>
              <span style={{ color: 'var(--text-secondary)' }}>{d}</span>
              <span style={{ color: 'var(--text-muted)', background: 'var(--bg-tertiary)', padding: '1px 5px', borderRadius: 'var(--radius-sm)', fontFamily: 'monospace' }}>{k}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
