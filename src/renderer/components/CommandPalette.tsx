import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { useStore } from '../hooks/useStore';
import { setState, t, addRecentNote, getState } from '../store/appStore';
import { api } from '../utils/ipc';
import { loadVaultData } from './App';

interface CmdItem {
  id: string;
  icon: string;
  label: string;
  shortcut?: string;
  action: () => void;
}

export const CommandPalette: React.FC = () => {
  const state = useStore();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const commands = useMemo((): CmdItem[] => {
    const items: CmdItem[] = [];

    // Notes
    for (const note of state.notes) {
      items.push({
        id: 'note:' + note.relativePath,
        icon: '📄',
        label: note.title,
        action: () => {
          setState({ currentNote: note, currentView: 'editor', commandPaletteOpen: false });
          addRecentNote(note.relativePath);
        },
      });
    }

    // Boards
    for (const board of state.boards) {
      items.push({
        id: 'board:' + board.id,
        icon: '◇',
        label: board.name,
        action: async () => {
          const b = await api.readBoard(state.vaultPath!, board.id);
          if (b) setState({ currentBoard: b, currentView: 'canvas', commandPaletteOpen: false });
        },
      });
    }

    // Commands
    items.push({
      id: 'cmd:newNote',
      icon: '＋',
      label: t('cmd.createNote'),
      action: async () => {
        setState({ commandPaletteOpen: false });
        if (!state.vaultPath) return;
        const title = state.settings.language === 'ru' ? 'Новая заметка' : 'New Note';
        const filename = await api.createNote(state.vaultPath, title);
        if (filename) {
          await loadVaultData(state.vaultPath);
          const note = getState().notes.find(n => n.filename === filename);
          if (note) {
            setState({ currentNote: note, currentView: 'editor' });
            addRecentNote(note.relativePath);
          }
        }
      },
    });

    items.push({
      id: 'cmd:newBoard',
      icon: '＋',
      label: t('cmd.createBoard'),
      action: async () => {
        setState({ commandPaletteOpen: false });
        if (!state.vaultPath) return;
        const name = state.settings.language === 'ru' ? 'Новая доска' : 'New Board';
        const board = await api.createBoard(state.vaultPath, name);
        setState({
          boards: [...getState().boards, { id: board.id, name: board.name }],
          currentBoard: board,
          currentView: 'canvas',
        });
      },
    });

    items.push({
      id: 'cmd:settings',
      icon: '⚙',
      label: t('cmd.settings'),
      shortcut: 'Ctrl+,',
      action: () => setState({ commandPaletteOpen: false, settingsOpen: true }),
    });

    items.push({
      id: 'cmd:editor',
      icon: '📝',
      label: t('view.editor'),
      shortcut: 'Ctrl+1',
      action: () => setState({ commandPaletteOpen: false, currentView: 'editor' }),
    });

    items.push({
      id: 'cmd:graph',
      icon: '🔗',
      label: t('view.graph'),
      shortcut: 'Ctrl+2',
      action: () => setState({ commandPaletteOpen: false, currentView: 'graph' }),
    });

    items.push({
      id: 'cmd:canvas',
      icon: '◇',
      label: t('view.canvas'),
      shortcut: 'Ctrl+3',
      action: () => setState({ commandPaletteOpen: false, currentView: 'canvas' }),
    });

    return items;
  }, [state.notes, state.boards, state.vaultPath, state.settings.language]);

  const filtered = useMemo(() => {
    if (!query) return commands.slice(0, 20);
    const q = query.toLowerCase();
    return commands.filter(c => c.label.toLowerCase().includes(q)).slice(0, 20);
  }, [commands, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(i => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(i => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered[selectedIndex]) filtered[selectedIndex].action();
    } else if (e.key === 'Escape') {
      setState({ commandPaletteOpen: false });
    }
  }, [filtered, selectedIndex]);

  return (
    <div
      className="cmd-palette-overlay"
      onClick={() => setState({ commandPaletteOpen: false })}
    >
      <div className="cmd-palette" onClick={e => e.stopPropagation()}>
        <input
          ref={inputRef}
          placeholder={t('cmd.palette') + '...'}
          value={query}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
        />
        <div className="cmd-palette-list">
          {filtered.map((item, idx) => (
            <div
              key={item.id}
              className={`cmd-palette-item ${idx === selectedIndex ? 'selected' : ''}`}
              onClick={() => item.action()}
              onMouseEnter={() => setSelectedIndex(idx)}
            >
              <span className="cmd-icon">{item.icon}</span>
              <span>{item.label}</span>
              {item.shortcut && <span className="cmd-shortcut">{item.shortcut}</span>}
            </div>
          ))}
          {filtered.length === 0 && (
            <div style={{ padding: '12px 20px', color: 'var(--text-muted)', fontSize: 'var(--font-size-sm)' }}>
              No results
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
