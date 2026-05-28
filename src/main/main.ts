import { app, BrowserWindow, ipcMain, dialog } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { IPC, AppSettings, NoteMeta, CanvasBoard, LensesFile } from '../shared/types';

let mainWindow: BrowserWindow | null = null;
let vaultPath: string | null = null;

const SETTINGS_FILE = path.join(app.getPath('userData'), 'settings.json');
const DATA_DIR = '.knowledge-canvas';

function defaults(): AppSettings {
  return { theme: 'dark', density: 'compact', language: 'en', recentNotes: [] };
}
function loadSettings(): AppSettings {
  try { if (fs.existsSync(SETTINGS_FILE)) return { ...defaults(), ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf-8')) }; } catch {}
  return defaults();
}
function saveSettings(s: AppSettings) { fs.writeFileSync(SETTINGS_FILE, JSON.stringify(s, null, 2), 'utf-8'); }

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400, height: 900, minWidth: 900, minHeight: 600,
    frame: false, titleBarStyle: 'hidden', backgroundColor: '#0d0d0d',
    webPreferences: { nodeIntegration: true, contextIsolation: false },
    icon: path.join(__dirname, '..', '..', 'assets', 'icon.ico'),
  });
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  mainWindow.on('closed', () => { mainWindow = null; });
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());

function ensureDataDir(vault: string) {
  const dir = path.join(vault, DATA_DIR);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function extractWikiLinks(content: string): string[] {
  const re = /\[\[([^\]|#]+)[^\]]*\]\]/g, links: string[] = []; let m;
  while ((m = re.exec(content))) links.push(m[1].trim());
  return [...new Set(links)];
}
function extractTags(content: string): string[] {
  const re = /(?:^|\s)#([A-Za-z0-9_\u0400-\u04FF/-]+)/g, tags: string[] = []; let m;
  while ((m = re.exec(content))) tags.push(m[1]);
  return [...new Set(tags)];
}
function walkMd(dir: string, base: string): { rel: string; full: string }[] {
  const r: { rel: string; full: string }[] = [];
  try { for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name), rel = path.relative(base, full);
    if (e.isDirectory()) r.push(...walkMd(full, base));
    else if (e.name.endsWith('.md')) r.push({ rel, full });
  }} catch {} return r;
}

// ── Settings ──
ipcMain.handle(IPC.GET_SETTINGS, () => loadSettings());
ipcMain.handle(IPC.SAVE_SETTINGS, (_e, s: AppSettings) => { saveSettings(s); return true; });

// ── Vault ──
ipcMain.handle(IPC.OPEN_VAULT, async () => {
  const r = await dialog.showOpenDialog(mainWindow!, { properties: ['openDirectory'], title: 'Open Vault' });
  if (r.canceled || !r.filePaths.length) return null;
  vaultPath = r.filePaths[0];
  const s = loadSettings(); s.lastVaultPath = vaultPath; saveSettings(s);
  return vaultPath;
});
ipcMain.handle(IPC.GET_VAULT_PATH, () => {
  if (vaultPath) return vaultPath;
  const s = loadSettings();
  if (s.lastVaultPath && fs.existsSync(s.lastVaultPath)) { vaultPath = s.lastVaultPath; return vaultPath; }
  return null;
});

// ── Notes ──
ipcMain.handle(IPC.READ_NOTES, (_e, vault: string) => {
  vaultPath = vault;
  return walkMd(vault, vault).map(f => {
    try {
      const c = fs.readFileSync(f.full, 'utf-8'), st = fs.statSync(f.full);
      return { filename: path.basename(f.rel), title: path.basename(f.rel, '.md'),
        relativePath: f.rel.replace(/\\/g, '/'), tags: extractTags(c), links: extractWikiLinks(c), lastModified: st.mtimeMs } as NoteMeta;
    } catch { return null; }
  }).filter(Boolean) as NoteMeta[];
});
ipcMain.handle(IPC.READ_NOTE, (_e, v: string, rp: string) => { const p = path.join(v, rp); return fs.existsSync(p) ? fs.readFileSync(p, 'utf-8') : null; });
ipcMain.handle(IPC.SAVE_NOTE, (_e, v: string, rp: string, c: string) => { const p = path.join(v, rp); const d = path.dirname(p); if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(p, c, 'utf-8'); return true; });
ipcMain.handle(IPC.CREATE_NOTE, (_e, v: string, t: string) => { const fn = t.endsWith('.md') ? t : `${t}.md`; const p = path.join(v, fn); if (fs.existsSync(p)) return null; fs.writeFileSync(p, `# ${t.replace('.md','')}\n\n`, 'utf-8'); return fn; });
ipcMain.handle(IPC.DELETE_NOTE, (_e, v: string, rp: string) => { const p = path.join(v, rp); if (fs.existsSync(p)) fs.unlinkSync(p); return true; });

// ── Boards ──
ipcMain.handle(IPC.READ_BOARDS, (_e, v: string) => {
  const dir = ensureDataDir(v);
  return fs.readdirSync(dir).filter(f => f.endsWith('.json') && !f.startsWith('_')).map(f => {
    try { const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf-8')); return { id: d.id, name: d.name }; } catch { return null; }
  }).filter(Boolean);
});
ipcMain.handle(IPC.READ_BOARD, (_e, v: string, id: string) => { const p = path.join(ensureDataDir(v), `${id}.json`); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf-8')) as CanvasBoard : null; });
ipcMain.handle(IPC.SAVE_BOARD, (_e, v: string, b: CanvasBoard) => { fs.writeFileSync(path.join(ensureDataDir(v), `${b.id}.json`), JSON.stringify(b, null, 2), 'utf-8'); return true; });
ipcMain.handle(IPC.CREATE_BOARD, (_e, v: string, n: string) => { const id = 'board_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,6); const b: CanvasBoard = { id, name: n, cards: [], connections: [], groups: [] }; fs.writeFileSync(path.join(ensureDataDir(v), `${id}.json`), JSON.stringify(b, null, 2), 'utf-8'); return b; });
ipcMain.handle(IPC.DELETE_BOARD, (_e, v: string, id: string) => { const p = path.join(ensureDataDir(v), `${id}.json`); if (fs.existsSync(p)) fs.unlinkSync(p); return true; });
ipcMain.handle(IPC.RENAME_BOARD, (_e, v: string, id: string, n: string) => { const p = path.join(ensureDataDir(v), `${id}.json`); if (!fs.existsSync(p)) return false; const b = JSON.parse(fs.readFileSync(p, 'utf-8')); b.name = n; fs.writeFileSync(p, JSON.stringify(b, null, 2), 'utf-8'); return true; });

// ── Lenses (NEW) ──
const LENSES_FILE = '_lenses.json';
ipcMain.handle(IPC.READ_LENSES, (_e, v: string): LensesFile => {
  const p = path.join(ensureDataDir(v), LENSES_FILE);
  if (fs.existsSync(p)) { try { return JSON.parse(fs.readFileSync(p, 'utf-8')); } catch {} }
  return { version: 1, lenses: [] };
});
ipcMain.handle(IPC.SAVE_LENSES, (_e, v: string, data: LensesFile) => {
  fs.writeFileSync(path.join(ensureDataDir(v), LENSES_FILE), JSON.stringify(data, null, 2), 'utf-8');
  return true;
});

// ── Export ──
ipcMain.handle(IPC.EXPORT_PNG, async (_e, dataUrl: string, filename?: string) => {
  const r = await dialog.showSaveDialog(mainWindow!, { title: 'Export Canvas as PNG', defaultPath: filename || 'canvas-export.png', filters: [{ name: 'PNG', extensions: ['png'] }] });
  if (r.canceled || !r.filePath) return false;
  fs.writeFileSync(r.filePath, Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64'));
  return true;
});
ipcMain.handle(IPC.PICK_IMAGE, async () => {
  const r = await dialog.showOpenDialog(mainWindow!, { properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png','jpg','jpeg','gif','webp','svg'] }] });
  return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
});
ipcMain.handle(IPC.GET_IMAGE, (_e, v: string, ip: string) => {
  let full = path.isAbsolute(ip) ? ip : path.join(v, ip);
  if (!fs.existsSync(full)) return null;
  const ext = path.extname(full).toLowerCase().replace('.','');
  return `data:image/${ext==='svg'?'svg+xml':ext==='jpg'?'jpeg':ext};base64,${fs.readFileSync(full).toString('base64')}`;
});

// ── Window controls ──
ipcMain.on('win:minimize', () => mainWindow?.minimize());
ipcMain.on('win:maximize', () => { if (mainWindow?.isMaximized()) mainWindow.unmaximize(); else mainWindow?.maximize(); });
ipcMain.on('win:close', () => mainWindow?.close());
