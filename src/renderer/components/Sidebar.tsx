import React, { useState, useMemo } from 'react';
import { useStore } from '../hooks/useStore';
import { setState, t, addRecentNote, getState } from '../store/appStore';
import { api } from '../utils/ipc';
import { loadVaultData } from './App';
import { NoteMeta } from '../../shared/types';

export const Sidebar: React.FC = () => {
  const state = useStore();
  const [search, setSearch] = useState('');
  const [renamingBoardId, setRenamingBoardId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [hoveredNote, setHoveredNote] = useState<string | null>(null);

  if (!state.sidebarOpen) return null;

  const searchLower = search.toLowerCase();

  const filteredNotes = useMemo(() => {
    if (!search) return [];
    return state.notes.filter(n =>
      n.title.toLowerCase().includes(searchLower) ||
      n.tags.some(t => t.toLowerCase().includes(searchLower))
    ).slice(0, 20);
  }, [state.notes, searchLower]);

  const recentNotes = useMemo(() => {
    return state.settings.recentNotes
      .map(rp => state.notes.find(n => n.relativePath === rp))
      .filter(Boolean) as NoteMeta[];
  }, [state.settings.recentNotes, state.notes]);

  const openNote = (note: NoteMeta) => {
    setState({ currentNote: note, currentView: 'editor' });
    addRecentNote(note.relativePath);
  };

  const deleteNote = async (note: NoteMeta, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!state.vaultPath) return;
    const lang = state.settings.language;
    const msg = lang === 'ru' ? `Удалить "${note.title}"?` : `Delete "${note.title}"?`;
    if (!confirm(msg)) return;
    await api.deleteNote(state.vaultPath, note.relativePath);
    // If this note was open, close it
    if (state.currentNote?.relativePath === note.relativePath) {
      setState({ currentNote: null });
    }
    await loadVaultData(state.vaultPath);
  };

  const openBoard = async (boardId: string) => {
    if (!state.vaultPath) return;
    const board = await api.readBoard(state.vaultPath, boardId);
    if (board) setState({ currentBoard: board, currentView: 'canvas' });
  };

  const createNewBoard = async () => {
    if (!state.vaultPath) return;
    const name = state.settings.language === 'ru' ? 'Новая доска' : 'New Board';
    const board = await api.createBoard(state.vaultPath, name);
    setState({ boards: [...state.boards, { id: board.id, name: board.name }], currentBoard: board, currentView: 'canvas' });
  };

  const createNewNote = async () => {
    if (!state.vaultPath) return;
    const title = state.settings.language === 'ru' ? 'Новая заметка' : 'New Note';
    let finalTitle = title; let i = 1;
    while (state.notes.some(n => n.title === finalTitle)) finalTitle = `${title} ${i++}`;
    const filename = await api.createNote(state.vaultPath, finalTitle);
    if (filename) {
      await loadVaultData(state.vaultPath);
      const note = getState().notes.find(n => n.filename === filename);
      if (note) openNote(note);
    }
  };

  const startRename = (boardId: string, currentName: string) => { setRenamingBoardId(boardId); setRenameText(currentName); };
  const finishRename = async () => {
    if (renamingBoardId && renameText.trim() && state.vaultPath) {
      await api.renameBoard(state.vaultPath, renamingBoardId, renameText.trim());
      setState({ boards: state.boards.map(b => b.id === renamingBoardId ? { ...b, name: renameText.trim() } : b) });
    }
    setRenamingBoardId(null);
  };

  const deleteBoard = async (boardId: string) => {
    if (!state.vaultPath) return;
    const msg = state.settings.language === 'ru' ? 'Удалить доску?' : 'Delete board?';
    if (!confirm(msg)) return;
    await api.deleteBoard(state.vaultPath, boardId);
    setState({
      boards: state.boards.filter(b => b.id !== boardId),
      currentBoard: state.currentBoard?.id === boardId ? null : state.currentBoard,
    });
  };

  const NoteItem: React.FC<{ note: NoteMeta; active: boolean }> = ({ note, active }) => (
    <div
      className={`sidebar-item ${active ? 'active' : ''}`}
      onClick={() => openNote(note)}
      onMouseEnter={() => setHoveredNote(note.relativePath)}
      onMouseLeave={() => setHoveredNote(null)}
      style={{ position: 'relative' }}
    >
      <span className="icon">📄</span>
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', flex: 1 }}>{note.title}</span>
      {hoveredNote === note.relativePath && (
        <button
          onClick={(e) => deleteNote(note, e)}
          style={{
            background: 'none', border: 'none', color: 'var(--danger)',
            cursor: 'pointer', fontSize: 12, padding: '0 2px',
            opacity: 0.7, flexShrink: 0,
          }}
          title={state.settings.language === 'ru' ? 'Удалить' : 'Delete'}
        >
          ✕
        </button>
      )}
    </div>
  );

  return (
    <div className="sidebar">
      {/* Search */}
      <div className="sidebar-section">
        <input className="search-input" placeholder={t('sidebar.search')} value={search} onChange={e => setSearch(e.target.value)} />
      </div>

      {search && (
        <div className="sidebar-section sidebar-list" style={{ maxHeight: 200, overflow: 'auto' }}>
          {filteredNotes.map(note => (
            <NoteItem key={note.relativePath} note={note} active={state.currentNote?.relativePath === note.relativePath} />
          ))}
          {filteredNotes.length === 0 && (
            <div style={{ padding: '8px 12px', fontSize: 'var(--font-size-xs)', color: 'var(--text-muted)' }}>
              {state.settings.language === 'ru' ? 'Ничего не найдено' : 'No results'}
            </div>
          )}
        </div>
      )}

      {/* Boards */}
      <div className="sidebar-section">
        <div className="sidebar-section-header">
          <span>{t('sidebar.boards')}</span>
          <button onClick={createNewBoard} title={t('sidebar.newBoard')}>＋</button>
        </div>
      </div>
      <div className="sidebar-list" style={{ flex: 'none', maxHeight: 200, overflow: 'auto' }}>
        {state.boards.map(board => (
          <div key={board.id}
            className={`sidebar-item ${state.currentBoard?.id === board.id ? 'active' : ''}`}
            onClick={() => openBoard(board.id)}
            onDoubleClick={() => startRename(board.id, board.name)}
            onContextMenu={e => { e.preventDefault(); deleteBoard(board.id); }}
          >
            <span className="icon">◇</span>
            {renamingBoardId === board.id ? (
              <input value={renameText} onChange={e => setRenameText(e.target.value)}
                onBlur={finishRename} onKeyDown={e => { if (e.key === 'Enter') finishRename(); if (e.key === 'Escape') setRenamingBoardId(null); }}
                autoFocus onClick={e => e.stopPropagation()}
                style={{ background: 'var(--bg-tertiary)', border: '1px solid var(--accent)', borderRadius: 'var(--radius-sm)', color: 'var(--text-primary)', fontSize: 'var(--font-size-sm)', padding: '1px 4px', fontFamily: 'inherit', outline: 'none', width: '100%' }} />
            ) : (
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{board.name}</span>
            )}
          </div>
        ))}
      </div>

      {/* Recent notes */}
      <div className="sidebar-section" style={{ borderTop: '1px solid var(--border-subtle)', marginTop: 'auto' }}>
        <div className="sidebar-section-header">
          <span>{t('sidebar.recent')}</span>
          <button onClick={createNewNote} title={t('sidebar.newNote')}>＋</button>
        </div>
      </div>
      <div className="sidebar-list" style={{ flex: 1, overflow: 'auto' }}>
        {recentNotes.map(note => (
          <NoteItem key={note.relativePath} note={note} active={state.currentNote?.relativePath === note.relativePath} />
        ))}
        {recentNotes.length === 0 && (
          <div style={{ padding: '8px 12px', fontSize: 'var(--font-size-xs)', color: 'var(--text-muted)' }}>
            {state.settings.language === 'ru' ? 'Нет недавних заметок' : 'No recent notes'}
          </div>
        )}
      </div>

      {/* Vault info */}
      <div style={{ padding: 'var(--spacing-sm) var(--spacing-md)', borderTop: '1px solid var(--border-subtle)', fontSize: 'var(--font-size-xs)', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span>{state.notes.length} {state.settings.language === 'ru' ? 'заметок' : 'notes'}</span>
        <button className="btn sm" onClick={async () => {
          const vaultPath = await api.openVault();
          if (vaultPath) { setState({ vaultPath, currentNote: null, currentBoard: null }); await loadVaultData(vaultPath); }
        }} style={{ fontSize: 'var(--font-size-xs)' }}>{t('vault.change')}</button>
      </div>
    </div>
  );
};
