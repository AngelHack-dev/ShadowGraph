import React, { useEffect, useRef, useCallback, useState } from 'react';
import { useStore } from '../hooks/useStore';
import { setState, t, addRecentNote, getState } from '../store/appStore';
import { api } from '../utils/ipc';
import { EditorState, Transaction } from '@codemirror/state';
import { EditorView as CMEditorView, keymap, placeholder as cmPlaceholder, drawSelection, highlightActiveLine } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, undo, redo } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { syntaxHighlighting, defaultHighlightStyle, HighlightStyle } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { autocompletion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { loadVaultData } from './App';

// Dark theme highlight
const darkHighlightStyle = HighlightStyle.define([
  { tag: tags.heading1, color: '#7aa2f7', fontWeight: '700', fontSize: '1.4em' },
  { tag: tags.heading2, color: '#7aa2f7', fontWeight: '600', fontSize: '1.2em' },
  { tag: tags.heading3, color: '#7aa2f7', fontWeight: '600', fontSize: '1.1em' },
  { tag: tags.heading, color: '#7aa2f7', fontWeight: '600' },
  { tag: tags.emphasis, fontStyle: 'italic', color: '#bb9af7' },
  { tag: tags.strong, fontWeight: '700', color: '#e0e0e0' },
  { tag: tags.link, color: '#7aa2f7', textDecoration: 'underline' },
  { tag: tags.url, color: '#7aa2f7' },
  { tag: tags.monospace, color: '#9ece6a', fontFamily: 'monospace' },
  { tag: tags.strikethrough, textDecoration: 'line-through', color: '#666' },
  { tag: tags.list, color: '#e0af68' },
  { tag: tags.quote, color: '#73daca', fontStyle: 'italic' },
  { tag: tags.meta, color: '#565f89' },
  { tag: tags.comment, color: '#565f89' },
]);

export const EditorView: React.FC = () => {
  const state = useStore();
  const editorRef = useRef<HTMLDivElement>(null);
  const cmViewRef = useRef<CMEditorView | null>(null);
  const [content, setContent] = useState<string>('');
  const saveTimerRef = useRef<any>(null);
  const currentPathRef = useRef<string>('');

  const note = state.currentNote;

  // Load note content
  useEffect(() => {
    if (!note || !state.vaultPath) {
      setContent('');
      currentPathRef.current = '';
      return;
    }
    currentPathRef.current = note.relativePath;
    api.readNote(state.vaultPath, note.relativePath).then(text => {
      if (text !== null && currentPathRef.current === note.relativePath) {
        setContent(text);
      }
    });
  }, [note?.relativePath, state.vaultPath]);

  // Save handler
  const saveContent = useCallback((text: string) => {
    if (!state.vaultPath || !note) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(async () => {
      await api.saveNote(state.vaultPath!, note.relativePath, text);
      // Refresh notes to update links/tags
      const notes = await api.readNotes(state.vaultPath!);
      setState({ notes });
    }, 1000);
  }, [state.vaultPath, note]);

  // Wiki-link autocompletion
  const wikiLinkCompletion = useCallback((context: CompletionContext): CompletionResult | null => {
    const before = context.matchBefore(/\[\[[^\]]*$/);
    if (!before) return null;
    const query = before.text.slice(2).toLowerCase();
    const notes = getState().notes;
    const options = notes
      .filter(n => n.title.toLowerCase().includes(query))
      .slice(0, 15)
      .map(n => ({
        label: n.title,
        apply: n.title + ']]',
      }));
    return {
      from: before.from + 2,
      options,
      filter: false,
    };
  }, []);

  // Initialize CodeMirror
  useEffect(() => {
    if (!editorRef.current) return;

    // Destroy previous
    if (cmViewRef.current) {
      cmViewRef.current.destroy();
    }

    const isDark = getState().settings.theme === 'dark';

    const darkTheme = CMEditorView.theme({
      '&': { backgroundColor: 'transparent' },
      '.cm-content': { color: isDark ? '#e0e0e0' : '#1a1a1a', caretColor: isDark ? '#7aa2f7' : '#4a6bc5' },
      '.cm-cursor': { borderLeftColor: isDark ? '#7aa2f7' : '#4a6bc5' },
      '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
        backgroundColor: isDark ? 'rgba(122,162,247,0.15)' : 'rgba(74,107,197,0.15)',
      },
      '.cm-activeLine': {
        backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.03)',
      },
      '.cm-gutters': {
        backgroundColor: 'transparent',
        color: isDark ? '#444' : '#ccc',
        border: 'none',
      },
    });

    const startState = EditorState.create({
      doc: content,
      extensions: [
        history(),
        drawSelection(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        markdown(),
        syntaxHighlighting(isDark ? darkHighlightStyle : defaultHighlightStyle),
        darkTheme,
        keymap.of([
          ...defaultKeymap,
          ...historyKeymap,
          ...searchKeymap,
        ]),
        autocompletion({
          override: [wikiLinkCompletion],
        }),
        cmPlaceholder(t('editor.placeholder')),
        CMEditorView.updateListener.of(update => {
          if (update.docChanged) {
            const text = update.state.doc.toString();
            saveContent(text);
          }
        }),
        CMEditorView.domEventHandlers({
          click: (event, view) => {
            // Handle wiki-link clicks
            const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
            if (pos === null) return false;
            if (!event.ctrlKey && !event.metaKey) return false;
            
            const line = view.state.doc.lineAt(pos);
            const text = line.text;
            const offset = pos - line.from;
            
            // Find [[link]] at cursor position
            const re = /\[\[([^\]|#]+)[^\]]*\]\]/g;
            let m;
            while ((m = re.exec(text))) {
              if (offset >= m.index && offset <= m.index + m[0].length) {
                const target = m[1].trim();
                const notes = getState().notes;
                const targetNote = notes.find(n => n.title === target);
                if (targetNote) {
                  setState({ currentNote: targetNote });
                  addRecentNote(targetNote.relativePath);
                }
                return true;
              }
            }
            return false;
          }
        }),
      ],
    });

    cmViewRef.current = new CMEditorView({
      state: startState,
      parent: editorRef.current,
    });

    return () => {
      cmViewRef.current?.destroy();
      cmViewRef.current = null;
    };
  }, [content, state.settings.theme]);

  // Cleanup save timer
  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  if (!note) {
    return (
      <div className="empty-state">
        <div style={{ fontSize: 36 }}>📝</div>
        <p>{t('editor.noNote')}</p>
      </div>
    );
  }

  return (
    <div className="editor-container">
      <div className="editor-header">
        <span>📄</span>
        <span>{note.title}</span>
        {note.tags.length > 0 && (
          <div style={{ display: 'flex', gap: 4, marginLeft: 'auto' }}>
            {note.tags.slice(0, 5).map(tag => (
              <span key={tag} style={{
                fontSize: 'var(--font-size-xs)',
                color: 'var(--accent)',
                background: 'var(--accent-muted)',
                padding: '1px 6px',
                borderRadius: 'var(--radius-sm)',
              }}>
                #{tag}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="editor-body" ref={editorRef} />
    </div>
  );
};
