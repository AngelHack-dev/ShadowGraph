import { CanvasCard, CanvasConnection, CanvasGroup, CanvasBoard } from '../../shared/types';

// ============================================================
// ShadowGraph Canvas Engine — High-performance 2D Canvas
// ============================================================

export interface Viewport { x: number; y: number; zoom: number; }
export interface SelectionBox { x: number; y: number; w: number; h: number; }
export interface DragConnection { fromId: string; fromAnchor: AnchorPosition; toX: number; toY: number; }
export type AnchorPosition = 'top' | 'right' | 'bottom' | 'left';
export type ResizeHandle = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';

interface HoveredAnchor { cardId: string; anchor: AnchorPosition; }
interface HoveredResize { cardId: string; handle: ResizeHandle; }
interface Snapshot { cards: CanvasCard[]; connections: CanvasConnection[]; groups: CanvasGroup[]; }
interface AnimState { opacity: number; scale: number; }

// ── Constants: all in WORLD units ──
const MIN_CARD_W = 100;
const MIN_CARD_H = 48;
const CARD_PAD   = 12;   // world px
const FONT_SIZE  = 13;   // world px
const LINE_H     = 20;   // world px
const RESIZE_HS  = 7;
const ANCHOR_R   = 5;
const ANCHOR_HR  = 7;

export class CanvasEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private destroyed = false;

  viewport: Viewport = { x: 0, y: 0, zoom: 1 };
  cards: CanvasCard[] = [];
  connections: CanvasConnection[] = [];
  groups: CanvasGroup[] = [];

  selectedIds = new Set<string>();
  hoveredCardId: string | null = null;
  hoveredConnectionId: string | null = null;
  hoveredAnchor: HoveredAnchor | null = null;
  hoveredResize: HoveredResize | null = null;

  selectionBox: SelectionBox | null = null;
  dragConnection: DragConnection | null = null;
  editingCardId: string | null = null;
  editingConnectionId: string | null = null;

  private undoStack: Snapshot[] = [];
  private redoStack: Snapshot[] = [];
  private maxHistory = 100;
  private isDark = true;
  private animFrameId = 0;
  private needsRender = true;
  private cardAnims = new Map<string, AnimState>();
  private dashOffset = 0;

  onCardEdit?: (card: CanvasCard, sx: number, sy: number, sw: number, sh: number) => void;
  onConnectionLabelEdit?: (conn: CanvasConnection, sx: number, sy: number) => void;
  onChanged?: () => void;
  onSelectionChanged?: () => void;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.dpr = window.devicePixelRatio || 1;
    this.resize();
  }

  setTheme(d: boolean) { this.isDark = d; this.requestRender(); }

  // ── Board ──
  loadBoard(board: CanvasBoard) {
    this.cards = JSON.parse(JSON.stringify(board.cards));
    this.connections = JSON.parse(JSON.stringify(board.connections));
    this.groups = JSON.parse(JSON.stringify(board.groups));
    this.viewport = board.viewport ? { ...board.viewport } : { x: 0, y: 0, zoom: 1 };
    this.selectedIds.clear();
    this.undoStack = []; this.redoStack = [];
    this.editingCardId = null;
    this.editingConnectionId = null;
    this.dragConnection = null;
    this.selectionBox = null;
    this.cardAnims.clear();
    this.pushUndo();
    if (!board.viewport) this.fitToContent();
    this.requestRender();
  }

  toBoard(id: string, name: string): CanvasBoard {
    return {
      id, name,
      cards: JSON.parse(JSON.stringify(this.cards)),
      connections: JSON.parse(JSON.stringify(this.connections)),
      groups: JSON.parse(JSON.stringify(this.groups)),
      viewport: { ...this.viewport },
    };
  }

  // ── Undo/Redo ──
  private snap(): Snapshot {
    return {
      cards: JSON.parse(JSON.stringify(this.cards)),
      connections: JSON.parse(JSON.stringify(this.connections)),
      groups: JSON.parse(JSON.stringify(this.groups)),
    };
  }
  pushUndo() { this.undoStack.push(this.snap()); if (this.undoStack.length > this.maxHistory) this.undoStack.shift(); this.redoStack = []; }
  undo() {
    if (this.undoStack.length <= 1) return;
    this.redoStack.push(this.undoStack.pop()!);
    this.apply(this.undoStack[this.undoStack.length - 1]);
    this.onChanged?.();
  }
  redo() {
    if (!this.redoStack.length) return;
    const n = this.redoStack.pop()!; this.undoStack.push(n);
    this.apply(n); this.onChanged?.();
  }
  private apply(s: Snapshot) {
    this.cards = JSON.parse(JSON.stringify(s.cards));
    this.connections = JSON.parse(JSON.stringify(s.connections));
    this.groups = JSON.parse(JSON.stringify(s.groups));
    this.selectedIds.clear(); this.requestRender();
  }

  // ── Coords ──
  screenToWorld(sx: number, sy: number): [number, number] {
    return [(sx - this.viewport.x) / this.viewport.zoom, (sy - this.viewport.y) / this.viewport.zoom];
  }
  worldToScreen(wx: number, wy: number): [number, number] {
    return [wx * this.viewport.zoom + this.viewport.x, wy * this.viewport.zoom + this.viewport.y];
  }

  // ── Resize ──
  resize() {
    const r = this.canvas.parentElement?.getBoundingClientRect();
    if (!r) return;
    this.dpr = window.devicePixelRatio || 1;
    this.canvas.width = r.width * this.dpr;
    this.canvas.height = r.height * this.dpr;
    this.canvas.style.width = r.width + 'px';
    this.canvas.style.height = r.height + 'px';
    this.requestRender();
  }

  // ── Hit tests ──
  hitTestCard(wx: number, wy: number): CanvasCard | null {
    for (let i = this.cards.length - 1; i >= 0; i--) {
      const c = this.cards[i];
      if (c.collapsed) continue;
      if (wx >= c.x && wx <= c.x + c.width && wy >= c.y && wy <= c.y + c.height) return c;
    }
    return null;
  }

  hitTestAnchor(wx: number, wy: number): HoveredAnchor | null {
    const t = 14 / this.viewport.zoom;
    for (let i = this.cards.length - 1; i >= 0; i--) {
      const c = this.cards[i]; if (c.collapsed) continue;
      if (c.id !== this.hoveredCardId && !this.selectedIds.has(c.id)) continue;
      for (const [a, ax, ay] of this.getCardAnchors(c)) {
        if (Math.hypot(wx - ax, wy - ay) < t) return { cardId: c.id, anchor: a };
      }
    }
    return null;
  }

  hitTestResize(wx: number, wy: number): HoveredResize | null {
    const t = 8 / this.viewport.zoom;
    for (let i = this.cards.length - 1; i >= 0; i--) {
      const c = this.cards[i]; if (c.collapsed) continue;
      if (!this.selectedIds.has(c.id) && c.id !== this.hoveredCardId) continue;
      for (const [h, hx, hy] of this.getResizeHandles(c)) {
        if (Math.hypot(wx - hx, wy - hy) < t) return { cardId: c.id, handle: h };
      }
    }
    return null;
  }

  getResizeHandles(c: CanvasCard): [ResizeHandle, number, number][] {
    const mx = c.x + c.width / 2, my = c.y + c.height / 2;
    return [
      ['n', mx, c.y], ['ne', c.x + c.width, c.y], ['e', c.x + c.width, my],
      ['se', c.x + c.width, c.y + c.height], ['s', mx, c.y + c.height],
      ['sw', c.x, c.y + c.height], ['w', c.x, my], ['nw', c.x, c.y],
    ];
  }

  hitTestConnection(wx: number, wy: number): CanvasConnection | null {
    const t = 8 / this.viewport.zoom;
    for (const cn of this.connections) {
      const f = this.cards.find(c => c.id === cn.fromId);
      const to = this.cards.find(c => c.id === cn.toId);
      if (!f || !to) continue;
      const [fx, fy] = this.getAnchorPos(f, cn.fromAnchor || 'right');
      const [tx, ty] = this.getAnchorPos(to, cn.toAnchor || 'left');
      if (this.distSeg(wx, wy, fx, fy, tx, ty) < t) return cn;
    }
    return null;
  }

  private distSeg(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
    const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
    if (l2 === 0) return Math.hypot(px - x1, py - y1);
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  getCardAnchors(c: CanvasCard): [AnchorPosition, number, number][] {
    return [['top', c.x + c.width / 2, c.y], ['right', c.x + c.width, c.y + c.height / 2],
      ['bottom', c.x + c.width / 2, c.y + c.height], ['left', c.x, c.y + c.height / 2]];
  }
  getAnchorPos(c: CanvasCard, a: AnchorPosition): [number, number] {
    switch (a) {
      case 'top': return [c.x + c.width / 2, c.y];
      case 'right': return [c.x + c.width, c.y + c.height / 2];
      case 'bottom': return [c.x + c.width / 2, c.y + c.height];
      case 'left': return [c.x, c.y + c.height / 2];
    }
  }
  resizeHandleCursor(h: ResizeHandle): string {
    return { n:'ns-resize',s:'ns-resize',e:'ew-resize',w:'ew-resize',ne:'nesw-resize',sw:'nesw-resize',nw:'nwse-resize',se:'nwse-resize' }[h];
  }

  // ── Text wrapping (world coords) ──
  wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
    if (!text) return [''];
    const lines: string[] = [];
    for (const para of text.split('\n')) {
      if (!para) { lines.push(''); continue; }
      const words = para.split(' ');
      let cur = '';
      for (const w of words) {
        if (ctx.measureText(w).width > maxW && !cur) {
          let p = '';
          for (const ch of w) {
            if (ctx.measureText(p + ch).width > maxW && p) { lines.push(p); p = ch; }
            else p += ch;
          }
          cur = p; continue;
        }
        const test = cur ? cur + ' ' + w : w;
        if (ctx.measureText(test).width > maxW && cur) { lines.push(cur); cur = w; }
        else cur = test;
      }
      if (cur) lines.push(cur);
    }
    return lines.length ? lines : [''];
  }

  autoSizeCard(card: CanvasCard): boolean {
    const ctx = this.ctx;
    ctx.save();
    ctx.font = `400 ${FONT_SIZE}px Inter, sans-serif`;
    const lines = this.wrapText(ctx, card.text || '', card.width - CARD_PAD * 2);
    ctx.restore();
    const h = Math.max(MIN_CARD_H, lines.length * LINE_H + CARD_PAD * 2);
    if (Math.abs(card.height - h) > 1) { card.height = h; return true; }
    return false;
  }

  // ── Card ops ──
  addCard(x: number, y: number, text = '', width = 200, height = 80): CanvasCard {
    const card: CanvasCard = {
      id: 'c_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      x, y, width, height, text,
    };
    this.cards.push(card);
    this.cardAnims.set(card.id, { opacity: 0, scale: 0.85 });
    this.pushUndo(); this.requestRender(); this.onChanged?.();
    return card;
  }

  updateCard(id: string, u: Partial<CanvasCard>) {
    const c = this.cards.find(x => x.id === id);
    if (!c) return;
    Object.assign(c, u);
    if ('text' in u) this.autoSizeCard(c);
    this.requestRender();
  }

  applyResize(id: string, h: ResizeHandle, dwx: number, dwy: number) {
    const c = this.cards.find(x => x.id === id); if (!c) return;
    let { x, y, width, height } = c;
    if (h.includes('e')) width += dwx;
    if (h.includes('w')) { x += dwx; width -= dwx; }
    if (h.includes('s')) height += dwy;
    if (h.includes('n')) { y += dwy; height -= dwy; }
    if (width < MIN_CARD_W) { if (h.includes('w')) x -= MIN_CARD_W - width; width = MIN_CARD_W; }
    if (height < MIN_CARD_H) { if (h.includes('n')) y -= MIN_CARD_H - height; height = MIN_CARD_H; }
    c.x = x; c.y = y; c.width = width; c.height = height;
    this.requestRender();
  }

  deleteSelected() {
    if (!this.selectedIds.size) return;
    const ids = this.selectedIds;
    this.cards = this.cards.filter(c => !ids.has(c.id));
    this.connections = this.connections.filter(c => !ids.has(c.id) && !ids.has(c.fromId) && !ids.has(c.toId));
    this.groups = this.groups.filter(g => !ids.has(g.id));
    this.selectedIds.clear(); this.pushUndo(); this.requestRender();
    this.onChanged?.(); this.onSelectionChanged?.();
  }

  duplicateSelected() {
    if (!this.selectedIds.size) return;
    const map = new Map<string, string>();
    const nc: CanvasCard[] = [];
    for (const c of this.cards) {
      if (!this.selectedIds.has(c.id)) continue;
      const nid = 'c_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      map.set(c.id, nid);
      nc.push({ ...c, id: nid, x: c.x + 30, y: c.y + 30 });
    }
    const nconn: CanvasConnection[] = [];
    for (const cn of this.connections) {
      if (map.has(cn.fromId) && map.has(cn.toId)) {
        nconn.push({ ...cn, id: 'cn_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), fromId: map.get(cn.fromId)!, toId: map.get(cn.toId)! });
      }
    }
    this.cards.push(...nc); this.connections.push(...nconn);
    this.selectedIds.clear(); nc.forEach(c => { this.selectedIds.add(c.id); this.cardAnims.set(c.id, { opacity: 0, scale: 0.85 }); });
    this.pushUndo(); this.requestRender(); this.onChanged?.(); this.onSelectionChanged?.();
  }

  addConnection(fid: string, fa: AnchorPosition, tid: string, ta: AnchorPosition): CanvasConnection {
    const e = this.connections.find(c => c.fromId === fid && c.toId === tid);
    if (e) return e;
    const cn: CanvasConnection = { id: 'cn_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), fromId: fid, toId: tid, fromAnchor: fa, toAnchor: ta };
    this.connections.push(cn); this.pushUndo(); this.requestRender(); this.onChanged?.();
    return cn;
  }

  // ── Collapse ──
  toggleCollapse(cid: string) {
    const c = this.cards.find(x => x.id === cid); if (!c) return;
    c.collapsed = !c.collapsed;
    for (const d of this.getDesc(cid)) { const ch = this.cards.find(x => x.id === d); if (ch) ch.collapsed = c.collapsed; }
    this.pushUndo(); this.requestRender(); this.onChanged?.();
  }
  private getDesc(cid: string, v = new Set<string>()): Set<string> {
    v.add(cid);
    for (const cn of this.connections) { if (cn.fromId === cid && !v.has(cn.toId)) { v.add(cn.toId); this.getDesc(cn.toId, v); } }
    v.delete(cid); return v;
  }
  hasChildren(cid: string) { return this.connections.some(c => c.fromId === cid); }

  // ── Viewport ──
  pan(dx: number, dy: number) { this.viewport.x += dx; this.viewport.y += dy; this.requestRender(); }
  zoomAt(cx: number, cy: number, f: number) {
    const oz = this.viewport.zoom, nz = Math.max(0.1, Math.min(5, oz * f));
    this.viewport.x = cx - (cx - this.viewport.x) * (nz / oz);
    this.viewport.y = cy - (cy - this.viewport.y) * (nz / oz);
    this.viewport.zoom = nz; this.requestRender();
  }
  fitToContent() {
    if (!this.cards.length) { this.viewport = { x: this.canvas.width / this.dpr / 2, y: this.canvas.height / this.dpr / 2, zoom: 1 }; return; }
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const c of this.cards) { if (c.collapsed) continue; x1 = Math.min(x1, c.x); y1 = Math.min(y1, c.y); x2 = Math.max(x2, c.x + c.width); y2 = Math.max(y2, c.y + c.height); }
    if (x1 === Infinity) { this.viewport = { x: 0, y: 0, zoom: 1 }; return; }
    const p = 60, cw = this.canvas.width / this.dpr, ch = this.canvas.height / this.dpr;
    const z = Math.min(1.5, cw / (x2 - x1 + p * 2), ch / (y2 - y1 + p * 2));
    this.viewport.zoom = z;
    this.viewport.x = (cw - (x2 - x1) * z) / 2 - x1 * z;
    this.viewport.y = (ch - (y2 - y1) * z) / 2 - y1 * z;
    this.requestRender();
  }

  computeSelectionBoxHits(): string[] {
    if (!this.selectionBox) return [];
    const s = this.selectionBox;
    const a = Math.min(s.x, s.x + s.w), b = Math.min(s.y, s.y + s.h);
    const c = Math.max(s.x, s.x + s.w), d = Math.max(s.y, s.y + s.h);
    return this.cards.filter(x => !x.collapsed && x.x + x.width > a && x.x < c && x.y + x.height > b && x.y < d).map(x => x.id);
  }

  // ── Export ──
  exportPng(viewOnly = false): string {
    const sc = 2;
    let x1: number, y1: number, x2: number, y2: number;
    if (viewOnly) {
      const cw = this.canvas.width / this.dpr, ch = this.canvas.height / this.dpr;
      [x1, y1] = this.screenToWorld(0, 0); [x2, y2] = this.screenToWorld(cw, ch);
    } else {
      x1 = Infinity; y1 = Infinity; x2 = -Infinity; y2 = -Infinity;
      for (const c of this.cards) { x1 = Math.min(x1, c.x); y1 = Math.min(y1, c.y); x2 = Math.max(x2, c.x + c.width); y2 = Math.max(y2, c.y + c.height); }
      if (x1 === Infinity) { x1 = 0; y1 = 0; x2 = 800; y2 = 600; }
      x1 -= 40; y1 -= 40; x2 += 40; y2 += 40;
    }
    const w = (x2 - x1) * sc, h = (y2 - y1) * sc;
    const oc = document.createElement('canvas'); oc.width = w; oc.height = h;
    const ox = oc.getContext('2d')!;
    ox.fillStyle = this.isDark ? '#0d0d0d' : '#fafafa'; ox.fillRect(0, 0, w, h);
    ox.save(); ox.scale(sc, sc); ox.translate(-x1, -y1);
    this.drawConns(ox); this.drawCards(ox, false);
    ox.restore();
    return oc.toDataURL('image/png');
  }

  // ── Render loop ──
  requestRender() { this.needsRender = true; }

  startRenderLoop() {
    const loop = () => {
      if (this.destroyed) return;
      let animR = false;
      for (const [id, a] of this.cardAnims) {
        if (a.opacity < 1) { a.opacity = Math.min(1, a.opacity + 0.08); animR = true; }
        if (a.scale < 1) { a.scale = Math.min(1, a.scale + 0.04); animR = true; }
        if (a.opacity >= 1 && a.scale >= 1) this.cardAnims.delete(id);
      }
      this.dashOffset -= 0.3;
      if (animR) this.needsRender = true;
      if (this.needsRender) { this.render(); this.needsRender = false; }
      this.animFrameId = requestAnimationFrame(loop);
    };
    this.animFrameId = requestAnimationFrame(loop);
  }

  stopRenderLoop() { cancelAnimationFrame(this.animFrameId); }

  destroy() { this.destroyed = true; this.stopRenderLoop(); }

  // ── Main render ──
  private render() {
    const ctx = this.ctx, z = this.viewport.zoom;
    const cw = this.canvas.width / this.dpr, ch = this.canvas.height / this.dpr;
    ctx.save(); ctx.scale(this.dpr, this.dpr);

    ctx.fillStyle = this.isDark ? '#0d0d0d' : '#fafafa';
    ctx.fillRect(0, 0, cw, ch);
    this.drawGrid(ctx, cw, ch, z);

    // Enter world space
    ctx.save();
    ctx.translate(this.viewport.x, this.viewport.y);
    ctx.scale(z, z);

    this.drawConns(ctx);

    // Drag preview
    if (this.dragConnection) {
      const fc = this.cards.find(c => c.id === this.dragConnection!.fromId);
      if (fc) {
        const [fx, fy] = this.getAnchorPos(fc, this.dragConnection.fromAnchor);
        ctx.beginPath(); ctx.moveTo(fx, fy);
        ctx.lineTo(this.dragConnection.toX, this.dragConnection.toY);
        ctx.strokeStyle = this.isDark ? '#7aa2f7' : '#4a6bc5';
        ctx.lineWidth = 2; ctx.setLineDash([6, 4]); ctx.lineDashOffset = this.dashOffset;
        ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0;
        this.drawArrow(ctx, fx, fy, this.dragConnection.toX, this.dragConnection.toY);
        this.needsRender = true;
      }
    }

    this.drawCards(ctx, true);
    ctx.restore(); // exit world space

    // Selection box (screen space)
    if (this.selectionBox) {
      const [sx, sy] = this.worldToScreen(this.selectionBox.x, this.selectionBox.y);
      const sw = this.selectionBox.w * z, sh = this.selectionBox.h * z;
      ctx.fillStyle = this.isDark ? 'rgba(122,162,247,0.06)' : 'rgba(74,107,197,0.06)';
      ctx.fillRect(sx, sy, sw, sh);
      ctx.strokeStyle = this.isDark ? 'rgba(122,162,247,0.35)' : 'rgba(74,107,197,0.35)';
      ctx.lineWidth = 1; ctx.setLineDash([4, 3]); ctx.strokeRect(sx, sy, sw, sh); ctx.setLineDash([]);
    }

    ctx.restore();
  }

  private drawGrid(ctx: CanvasRenderingContext2D, cw: number, ch: number, z: number) {
    if (z < 0.15) return;
    let gs = 30; if (z < 0.3) gs = 120; else if (z < 0.7) gs = 60;
    const sx = this.viewport.x % (gs * z), sy = this.viewport.y % (gs * z);
    ctx.beginPath();
    const a = Math.min(0.10, 0.05 * z);
    ctx.strokeStyle = this.isDark ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
    ctx.lineWidth = 1;
    for (let x = sx; x < cw; x += gs * z) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, ch); }
    for (let y = sy; y < ch; y += gs * z) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(cw, Math.round(y) + 0.5); }
    ctx.stroke();
  }

  // ══════════════════════════════════════════════════════════════
  //  ALL drawing below happens in WORLD coordinates.
  //  ctx already has translate+scale applied.
  //  Everything uses absolute world px — NO dividing by zoom!
  // ══════════════════════════════════════════════════════════════

  private drawConns(ctx: CanvasRenderingContext2D) {
    for (const cn of this.connections) {
      const fc = this.cards.find(c => c.id === cn.fromId);
      const tc = this.cards.find(c => c.id === cn.toId);
      if (!fc || !tc || (fc.collapsed && tc.collapsed)) continue;

      const [fx, fy] = this.getAnchorPos(fc, cn.fromAnchor || 'right');
      const [tx, ty] = this.getAnchorPos(tc, cn.toAnchor || 'left');
      const hov = this.hoveredConnectionId === cn.id, sel = this.selectedIds.has(cn.id);

      const d = Math.hypot(tx - fx, ty - fy), crv = Math.min(d * 0.35, 100);
      const fd = this.aDir(cn.fromAnchor || 'right'), td = this.aDir(cn.toAnchor || 'left');
      const c1x = fx + fd[0] * crv, c1y = fy + fd[1] * crv;
      const c2x = tx + td[0] * crv, c2y = ty + td[1] * crv;

      ctx.beginPath(); ctx.moveTo(fx, fy); ctx.bezierCurveTo(c1x, c1y, c2x, c2y, tx, ty);
      const col = sel ? (this.isDark ? '#7aa2f7' : '#4a6bc5') : hov ? (this.isDark ? '#aaa' : '#555') : cn.color || (this.isDark ? '#4a4a4a' : '#c0c0c0');
      ctx.strokeStyle = col; ctx.lineWidth = sel || hov ? 2.5 : 1.8;
      if (cn.style === 'dashed') ctx.setLineDash([6, 4]);
      ctx.stroke(); ctx.setLineDash([]);

      this.drawArrow(ctx, c2x, c2y, tx, ty, col);
      ctx.beginPath(); ctx.arc(fx, fy, 3, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill();

      if (cn.label) {
        const mx = (fx + tx) / 2, my = (fy + ty) / 2;
        ctx.font = `500 11px Inter,sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const m = ctx.measureText(cn.label), lw = m.width + 10, lh = 18, lr = 4;
        ctx.fillStyle = this.isDark ? '#1a1a1a' : '#f0f0f0';
        this.rr(ctx, mx - lw / 2, my - lh / 2, lw, lh, lr); ctx.fill();
        ctx.strokeStyle = this.isDark ? '#333' : '#ddd'; ctx.lineWidth = 0.5;
        this.rr(ctx, mx - lw / 2, my - lh / 2, lw, lh, lr); ctx.stroke();
        ctx.fillStyle = this.isDark ? '#bbb' : '#555'; ctx.fillText(cn.label, mx, my);
      }
    }
  }

  private aDir(a: AnchorPosition): [number, number] {
    return a === 'top' ? [0, -1] : a === 'right' ? [1, 0] : a === 'bottom' ? [0, 1] : [-1, 0];
  }

  private drawArrow(ctx: CanvasRenderingContext2D, fx: number, fy: number, tx: number, ty: number, col?: string) {
    const ang = Math.atan2(ty - fy, tx - fx), sz = 10, hw = 5;
    ctx.save(); ctx.translate(tx, ty); ctx.rotate(ang);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-sz, -hw); ctx.lineTo(-sz * 0.7, 0); ctx.lineTo(-sz, hw); ctx.closePath();
    ctx.fillStyle = col || ctx.strokeStyle; ctx.fill(); ctx.restore();
  }

  private drawCards(ctx: CanvasRenderingContext2D, inter: boolean) {
    for (const card of this.cards) {
      if (card.collapsed || card.id === this.editingCardId) continue;
      const sel = this.selectedIds.has(card.id);
      const hov = inter && this.hoveredCardId === card.id;

      const anim = this.cardAnims.get(card.id);
      if (anim) {
        ctx.save(); ctx.globalAlpha = anim.opacity;
        const cx = card.x + card.width / 2, cy = card.y + card.height / 2;
        ctx.translate(cx, cy); ctx.scale(anim.scale, anim.scale); ctx.translate(-cx, -cy);
      }

      // Shadow
      ctx.save();
      ctx.shadowColor = sel ? (this.isDark ? 'rgba(122,162,247,0.25)' : 'rgba(74,107,197,0.2)') : 'rgba(0,0,0,0.2)';
      ctx.shadowBlur = sel ? 14 : 8; ctx.shadowOffsetY = 2;
      ctx.fillStyle = card.color || (this.isDark ? '#1c1c1e' : '#ffffff');
      this.rr(ctx, card.x, card.y, card.width, card.height, 8); ctx.fill();
      ctx.restore();

      // Border
      ctx.strokeStyle = sel ? (this.isDark ? '#7aa2f7' : '#4a6bc5') : hov ? (this.isDark ? '#4a4a4a' : '#c0c0c0') : (this.isDark ? '#2c2c2e' : '#e0e0e0');
      ctx.lineWidth = sel ? 2 : hov ? 1.5 : 1;
      this.rr(ctx, card.x, card.y, card.width, card.height, 8); ctx.stroke();

      // ── TEXT: world coordinates, clip to card ──
      ctx.save();
      this.rr(ctx, card.x, card.y, card.width, card.height, 8);
      ctx.clip();

      ctx.fillStyle = this.isDark ? '#e0e0e0' : '#1a1a1a';
      ctx.font = `400 ${FONT_SIZE}px Inter,sans-serif`;
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';

      const maxW = card.width - CARD_PAD * 2;
      const lines = this.wrapText(ctx, card.text || '', maxW);
      const maxL = Math.max(1, Math.floor((card.height - CARD_PAD * 2 + 2) / LINE_H));
      for (let i = 0; i < Math.min(lines.length, maxL); i++) {
        let ln = lines[i];
        if (i === maxL - 1 && lines.length > maxL) ln += '…';
        ctx.fillText(ln, card.x + CARD_PAD, card.y + CARD_PAD + i * LINE_H);
      }
      ctx.restore();

      // Collapse indicator
      if (inter && this.hasChildren(card.id)) {
        const ix = card.x + card.width - 16, iy = card.y + 10, s = 4;
        ctx.fillStyle = this.isDark ? '#666' : '#999'; ctx.beginPath();
        const col = this.connections.some(cn => cn.fromId === card.id && this.cards.find(x => x.id === cn.toId)?.collapsed);
        if (!col) { ctx.moveTo(ix - s, iy - s / 2); ctx.lineTo(ix + s, iy - s / 2); ctx.lineTo(ix, iy + s); }
        else { ctx.moveTo(ix - s / 2, iy - s); ctx.lineTo(ix + s, iy); ctx.lineTo(ix - s / 2, iy + s); }
        ctx.closePath(); ctx.fill();
      }

      // Anchors + resize handles
      if (inter && (hov || sel)) {
        for (const [an, ax, ay] of this.getCardAnchors(card)) {
          const ah = this.hoveredAnchor?.cardId === card.id && this.hoveredAnchor?.anchor === an;
          const r = ah ? ANCHOR_HR : ANCHOR_R;
          ctx.beginPath(); ctx.arc(ax, ay, r, 0, Math.PI * 2);
          ctx.fillStyle = this.isDark ? '#1c1c1e' : '#fff'; ctx.fill();
          ctx.strokeStyle = ah ? (this.isDark ? '#7aa2f7' : '#4a6bc5') : (this.isDark ? '#555' : '#bbb');
          ctx.lineWidth = 1.5; ctx.stroke();
          if (ah) { ctx.beginPath(); ctx.arc(ax, ay, 2, 0, Math.PI * 2); ctx.fillStyle = this.isDark ? '#7aa2f7' : '#4a6bc5'; ctx.fill(); }
        }
        if (sel) {
          const hs = RESIZE_HS;
          for (const [h, hx, hy] of this.getResizeHandles(card)) {
            const rh = this.hoveredResize?.cardId === card.id && this.hoveredResize?.handle === h;
            ctx.fillStyle = rh ? (this.isDark ? '#7aa2f7' : '#4a6bc5') : (this.isDark ? '#333' : '#ccc');
            ctx.fillRect(hx - hs / 2, hy - hs / 2, hs, hs);
            ctx.strokeStyle = this.isDark ? '#555' : '#aaa'; ctx.lineWidth = 0.5;
            ctx.strokeRect(hx - hs / 2, hy - hs / 2, hs, hs);
          }
        }
      }
      if (anim) ctx.restore();
    }
  }

  private rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  // ══════════════════════════════════════════════════════════════
  // Auto-layout / Tidy
  // ══════════════════════════════════════════════════════════════

  /** Get IDs that should be laid out (selected non-locked, or all non-locked if none selected) */
  private tidyTargets(): string[] {
    const ids = this.selectedIds.size > 0
      ? [...this.selectedIds].filter(id => { const c = this.cards.find(x => x.id === id); return c && !c.locked && !c.collapsed; })
      : this.cards.filter(c => !c.locked && !c.collapsed).map(c => c.id);
    return ids;
  }

  /** Hierarchical layout: top-to-bottom tree based on connections */
  tidyHierarchical() {
    const ids = this.tidyTargets();
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const cards = ids.map(id => this.cards.find(c => c.id === id)!);
    const conns = this.connections.filter(c => idSet.has(c.fromId) && idSet.has(c.toId));

    // Find roots (no incoming edges within set)
    const hasIncoming = new Set(conns.map(c => c.toId));
    let roots = ids.filter(id => !hasIncoming.has(id));
    if (roots.length === 0) roots = [ids[0]];

    // BFS levels
    const levels: string[][] = [];
    const visited = new Set<string>();
    let frontier = roots;
    while (frontier.length > 0) {
      levels.push(frontier);
      frontier.forEach(id => visited.add(id));
      const next: string[] = [];
      for (const id of frontier) {
        for (const cn of conns) {
          if (cn.fromId === id && !visited.has(cn.toId)) next.push(cn.toId);
        }
      }
      frontier = [...new Set(next)];
    }
    // Add unvisited
    const unvisited = ids.filter(id => !visited.has(id));
    if (unvisited.length) levels.push(unvisited);

    // Compute center of current selection
    let cx = 0, cy = 0;
    cards.forEach(c => { cx += c.x + c.width / 2; cy += c.y + c.height / 2; });
    cx /= cards.length; cy /= cards.length;

    const gapX = 40, gapY = 60;
    let totalH = 0;
    const levelWidths: number[] = [];
    for (const level of levels) {
      let w = 0;
      for (const id of level) { const c = this.cards.find(x => x.id === id)!; w += c.width + gapX; }
      w -= gapX;
      levelWidths.push(w);
    }
    totalH = levels.length * 80 + (levels.length - 1) * gapY; // approx

    let currentY = cy - totalH / 2;
    for (let li = 0; li < levels.length; li++) {
      const level = levels[li];
      const lw = levelWidths[li];
      let currentX = cx - lw / 2;
      let maxH = 0;
      for (const id of level) {
        const c = this.cards.find(x => x.id === id)!;
        c.x = currentX; c.y = currentY;
        currentX += c.width + gapX;
        maxH = Math.max(maxH, c.height);
      }
      currentY += maxH + gapY;
    }

    this.pushUndo(); this.requestRender(); this.onChanged?.();
  }

  /** Radial layout: cards arranged in concentric circles */
  tidyRadial() {
    const ids = this.tidyTargets();
    if (ids.length === 0) return;
    const cards = ids.map(id => this.cards.find(c => c.id === id)!);

    // Center
    let cx = 0, cy = 0;
    cards.forEach(c => { cx += c.x + c.width / 2; cy += c.y + c.height / 2; });
    cx /= cards.length; cy /= cards.length;

    if (cards.length === 1) {
      cards[0].x = cx - cards[0].width / 2;
      cards[0].y = cy - cards[0].height / 2;
    } else {
      const ringGap = 160;
      const perRing = 8;
      for (let i = 0; i < cards.length; i++) {
        const ring = Math.floor(i / perRing);
        const posInRing = i % perRing;
        const totalInRing = Math.min(perRing, cards.length - ring * perRing);
        const radius = (ring + 1) * ringGap;
        const angle = (posInRing / totalInRing) * Math.PI * 2 - Math.PI / 2;
        const c = cards[i];
        c.x = cx + Math.cos(angle) * radius - c.width / 2;
        c.y = cy + Math.sin(angle) * radius - c.height / 2;
      }
    }

    this.pushUndo(); this.requestRender(); this.onChanged?.();
  }

  /** Grid layout: even grid */
  tidyGrid() {
    const ids = this.tidyTargets();
    if (ids.length === 0) return;
    const cards = ids.map(id => this.cards.find(c => c.id === id)!);

    let cx = 0, cy = 0;
    cards.forEach(c => { cx += c.x + c.width / 2; cy += c.y + c.height / 2; });
    cx /= cards.length; cy /= cards.length;

    const cols = Math.ceil(Math.sqrt(cards.length));
    const gapX = 40, gapY = 40;
    const maxW = Math.max(...cards.map(c => c.width));
    const maxH = Math.max(...cards.map(c => c.height));
    const totalW = cols * (maxW + gapX) - gapX;
    const rows = Math.ceil(cards.length / cols);
    const totalH = rows * (maxH + gapY) - gapY;
    const startX = cx - totalW / 2, startY = cy - totalH / 2;

    for (let i = 0; i < cards.length; i++) {
      const col = i % cols, row = Math.floor(i / cols);
      cards[i].x = startX + col * (maxW + gapX) + (maxW - cards[i].width) / 2;
      cards[i].y = startY + row * (maxH + gapY) + (maxH - cards[i].height) / 2;
    }

    this.pushUndo(); this.requestRender(); this.onChanged?.();
  }
}
