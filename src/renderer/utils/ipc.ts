const { ipcRenderer } = window.require('electron');
import { IPC, AppSettings, NoteMeta, CanvasBoard, LensesFile } from '../../shared/types';

export const api = {
  openVault: (): Promise<string | null> => ipcRenderer.invoke(IPC.OPEN_VAULT),
  getVaultPath: (): Promise<string | null> => ipcRenderer.invoke(IPC.GET_VAULT_PATH),
  readNotes: (v: string): Promise<NoteMeta[]> => ipcRenderer.invoke(IPC.READ_NOTES, v),
  readNote: (v: string, rp: string): Promise<string | null> => ipcRenderer.invoke(IPC.READ_NOTE, v, rp),
  saveNote: (v: string, rp: string, c: string): Promise<boolean> => ipcRenderer.invoke(IPC.SAVE_NOTE, v, rp, c),
  createNote: (v: string, t: string): Promise<string | null> => ipcRenderer.invoke(IPC.CREATE_NOTE, v, t),
  deleteNote: (v: string, rp: string): Promise<boolean> => ipcRenderer.invoke(IPC.DELETE_NOTE, v, rp),
  readBoards: (v: string): Promise<{ id: string; name: string }[]> => ipcRenderer.invoke(IPC.READ_BOARDS, v),
  readBoard: (v: string, id: string): Promise<CanvasBoard | null> => ipcRenderer.invoke(IPC.READ_BOARD, v, id),
  saveBoard: (v: string, b: CanvasBoard): Promise<boolean> => ipcRenderer.invoke(IPC.SAVE_BOARD, v, b),
  createBoard: (v: string, n: string): Promise<CanvasBoard> => ipcRenderer.invoke(IPC.CREATE_BOARD, v, n),
  deleteBoard: (v: string, id: string): Promise<boolean> => ipcRenderer.invoke(IPC.DELETE_BOARD, v, id),
  renameBoard: (v: string, id: string, n: string): Promise<boolean> => ipcRenderer.invoke(IPC.RENAME_BOARD, v, id, n),
  readLenses: (v: string): Promise<LensesFile> => ipcRenderer.invoke(IPC.READ_LENSES, v),
  saveLenses: (v: string, d: LensesFile): Promise<boolean> => ipcRenderer.invoke(IPC.SAVE_LENSES, v, d),
  getSettings: (): Promise<AppSettings> => ipcRenderer.invoke(IPC.GET_SETTINGS),
  saveSettings: (s: AppSettings): Promise<boolean> => ipcRenderer.invoke(IPC.SAVE_SETTINGS, s),
  exportPng: (d: string, f?: string): Promise<boolean> => ipcRenderer.invoke(IPC.EXPORT_PNG, d, f),
  minimize: () => ipcRenderer.send('win:minimize'),
  maximize: () => ipcRenderer.send('win:maximize'),
  close: () => ipcRenderer.send('win:close'),
};
