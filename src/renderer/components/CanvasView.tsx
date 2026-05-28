import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useStore } from '../hooks/useStore';
import { setState, t, getState } from '../store/appStore';
import { api } from '../utils/ipc';
import { CanvasEngine, AnchorPosition, ResizeHandle } from '../canvas/CanvasEngine';
import { CanvasCard, CanvasConnection } from '../../shared/types';

export const CanvasView: React.FC = () => {
  const state = useStore();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<CanvasEngine | null>(null);
  const boardIdRef = useRef<string | null>(null);

  const [editingCard, setEditingCard] = useState<{ card: CanvasCard; sx: number; sy: number; sw: number; sh: number } | null>(null);
  const [editingConn, setEditingConn] = useState<{ conn: CanvasConnection; sx: number; sy: number } | null>(null);
  const [editText, setEditText] = useState('');
  const [connLabel, setConnLabel] = useState('');
  const [isPanning, setIsPanning] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(100);
  const [cursor, setCursor] = useState('grab');
  const [showTidy, setShowTidy] = useState(false);
  // Counter to force re-bindng event listeners after edit ends
  const [editGeneration, setEditGeneration] = useState(0);

  const board = state.currentBoard;
  const isDark = !['light'].includes(state.settings.theme);

  const saveBoard = useCallback(async () => {
    const e = engineRef.current, s = getState();
    if (!e || !s.currentBoard || !s.vaultPath) return;
    const d = e.toBoard(s.currentBoard.id, s.currentBoard.name);
    setState({ currentBoard: d });
    await api.saveBoard(s.vaultPath, d);
  }, []);

  // ── Init / switch board ──
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !board) return;
    if (engineRef.current) { engineRef.current.destroy(); engineRef.current = null; }
    boardIdRef.current = board.id;
    setEditingCard(null); setEditingConn(null); setEditText(''); setConnLabel('');
    setIsPanning(false); setIsConnecting(false); setShowTidy(false);

    const engine = new CanvasEngine(canvas);
    engine.setTheme(isDark);
    engineRef.current = engine;

    engine.onCardEdit = (card, sx, sy, sw, sh) => { setEditingCard({ card, sx, sy, sw, sh }); setEditText(card.text); };
    engine.onConnectionLabelEdit = (conn, sx, sy) => { setEditingConn({ conn, sx, sy }); setConnLabel(conn.label || ''); };
    engine.onChanged = () => saveBoard();

    engine.loadBoard(board);
    engine.startRenderLoop();
    requestAnimationFrame(() => engine.resize());

    return () => { engine.destroy(); if (engineRef.current === engine) engineRef.current = null; };
  }, [board?.id]);

  useEffect(() => { engineRef.current?.setTheme(isDark); }, [isDark]);
  useEffect(() => {
    const fn = () => engineRef.current?.resize();
    window.addEventListener('resize', fn);
    const obs = new ResizeObserver(fn);
    if (containerRef.current) obs.observe(containerRef.current);
    return () => { window.removeEventListener('resize', fn); obs.disconnect(); };
  }, []);

  // ═══════════════════════════════════════════
  //  DOUBLE-CLICK BUG FIX:
  //  The root cause was the event-listener useEffect depending on
  //  editingCard/editingConn React state. When dbl-click created a card
  //  and opened the editor, this effect would tear down and rebind
  //  listeners with stale closure — making the canvas unresponsive.
  //
  //  Fix: use refs for editing state in the event handler, not the
  //  React state directly. The effect now only depends on board?.id
  //  and editGeneration (bumped when editing finishes).
  // ═══════════════════════════════════════════

  const editingCardRef = useRef(editingCard);
  const editingConnRef = useRef(editingConn);
  editingCardRef.current = editingCard;
  editingConnRef.current = editingConn;

  useEffect(() => {
    const canvas = canvasRef.current;
    const engine = engineRef.current;
    if (!canvas || !engine) return;

    let dragging = false, dStart = { x: 0, y: 0 };
    let dMode: 'pan'|'move'|'select'|'connect'|'resize' = 'pan';
    let dCards: string[] = [], dPos = new Map<string,{x:number;y:number}>();
    let rId: string|null = null, rH: ResizeHandle|null = null, rLast: [number,number] = [0,0];

    const pos = (e: MouseEvent) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

    const onDown = (e: MouseEvent) => {
      if (e.button !== 0 || editingCardRef.current || editingConnRef.current) return;
      const p = pos(e), [wx,wy] = engine.screenToWorld(p.x,p.y);
      const rz = engine.hitTestResize(wx,wy);
      if (rz) { dragging=true; dMode='resize'; rId=rz.cardId; rH=rz.handle; rLast=[wx,wy]; if(!engine.selectedIds.has(rz.cardId)){engine.selectedIds.clear();engine.selectedIds.add(rz.cardId);} engine.requestRender(); return; }
      const anch = engine.hitTestAnchor(wx,wy);
      if (anch) { dragging=true; dMode='connect'; engine.dragConnection={fromId:anch.cardId,fromAnchor:anch.anchor,toX:wx,toY:wy}; setIsConnecting(true); engine.requestRender(); return; }
      const card = engine.hitTestCard(wx,wy);
      if (card) { dragging=true; dMode='move'; dStart=p; if(e.shiftKey){if(engine.selectedIds.has(card.id))engine.selectedIds.delete(card.id);else engine.selectedIds.add(card.id);}else if(!engine.selectedIds.has(card.id)){engine.selectedIds.clear();engine.selectedIds.add(card.id);} dCards=[...engine.selectedIds]; dPos.clear(); for(const id of dCards){const c=engine.cards.find(x=>x.id===id);if(c)dPos.set(id,{x:c.x,y:c.y});} engine.requestRender(); return; }
      const cn = engine.hitTestConnection(wx,wy);
      if (cn) { if(!e.shiftKey)engine.selectedIds.clear(); engine.selectedIds.add(cn.id); engine.requestRender(); return; }
      if (e.shiftKey) { dragging=true; dMode='select'; engine.selectionBox={x:wx,y:wy,w:0,h:0}; }
      else { dragging=true; dMode='pan'; dStart=p; setIsPanning(true); }
      if (!e.shiftKey) { engine.selectedIds.clear(); engine.requestRender(); }
    };
    const onMove = (e: MouseEvent) => {
      const p=pos(e),[wx,wy]=engine.screenToWorld(p.x,p.y);
      if(!dragging){const rz=engine.hitTestResize(wx,wy);engine.hoveredResize=rz;if(rz){engine.hoveredAnchor=null;engine.hoveredCardId=rz.cardId;engine.hoveredConnectionId=null;setCursor(engine.resizeHandleCursor(rz.handle));engine.requestRender();return;}const an=engine.hitTestAnchor(wx,wy);engine.hoveredAnchor=an;if(an){engine.hoveredCardId=an.cardId;engine.hoveredConnectionId=null;setCursor('crosshair');engine.requestRender();return;}const cd=engine.hitTestCard(wx,wy);engine.hoveredCardId=cd?.id||null;if(cd){engine.hoveredConnectionId=null;setCursor('pointer');}else{const cn=engine.hitTestConnection(wx,wy);engine.hoveredConnectionId=cn?.id||null;setCursor(cn?'pointer':'grab');}engine.requestRender();return;}
      switch(dMode){
        case'pan':engine.pan(p.x-dStart.x,p.y-dStart.y);dStart=p;setZoomLevel(Math.round(engine.viewport.zoom*100));setCursor('grabbing');break;
        case'move':{const dx=(p.x-dStart.x)/engine.viewport.zoom,dy=(p.y-dStart.y)/engine.viewport.zoom;for(const id of dCards){const s=dPos.get(id);if(s)engine.updateCard(id,{x:s.x+dx,y:s.y+dy});}setCursor('grabbing');engine.requestRender();break;}
        case'select':if(engine.selectionBox){engine.selectionBox.w=wx-engine.selectionBox.x;engine.selectionBox.h=wy-engine.selectionBox.y;const h=engine.computeSelectionBoxHits();engine.selectedIds.clear();h.forEach(i=>engine.selectedIds.add(i));engine.requestRender();}break;
        case'connect':if(engine.dragConnection){engine.dragConnection.toX=wx;engine.dragConnection.toY=wy;engine.requestRender();}break;
        case'resize':if(rId&&rH){engine.applyResize(rId,rH,wx-rLast[0],wy-rLast[1]);rLast=[wx,wy];setCursor(engine.resizeHandleCursor(rH));engine.requestRender();}break;
      }
    };
    const onUp = (e: MouseEvent) => {
      const p=pos(e),[wx,wy]=engine.screenToWorld(p.x,p.y);
      if(dMode==='move'&&dragging){const dx=(p.x-dStart.x)/engine.viewport.zoom,dy=(p.y-dStart.y)/engine.viewport.zoom;if(Math.abs(dx)>1||Math.abs(dy)>1){engine.pushUndo();saveBoard();}}
      if(dMode==='resize'&&dragging){engine.pushUndo();saveBoard();}
      if(dMode==='connect'&&engine.dragConnection){const tc=engine.hitTestCard(wx,wy),ta=engine.hitTestAnchor(wx,wy);if(tc&&tc.id!==engine.dragConnection.fromId)engine.addConnection(engine.dragConnection.fromId,engine.dragConnection.fromAnchor,tc.id,ta?.anchor||'left');engine.dragConnection=null;setIsConnecting(false);}
      if(dMode==='select')engine.selectionBox=null;
      dragging=false;dMode='pan';rId=null;rH=null;setIsPanning(false);setCursor('grab');engine.requestRender();
    };

    // ── DOUBLE-CLICK: careful state management ──
    const onDbl = (e: MouseEvent) => {
      if (editingCardRef.current || editingConnRef.current) return; // guard
      const p=pos(e),[wx,wy]=engine.screenToWorld(p.x,p.y);
      const card=engine.hitTestCard(wx,wy);
      if(card){openCardEditor(card);return;}
      const cn=engine.hitTestConnection(wx,wy);
      if(cn){const f=engine.cards.find(c=>c.id===cn.fromId),tt=engine.cards.find(c=>c.id===cn.toId);if(f&&tt){const[fx,fy]=engine.getAnchorPos(f,cn.fromAnchor||'right'),[tx,ty]=engine.getAnchorPos(tt,cn.toAnchor||'left');const[sx,sy]=engine.worldToScreen((fx+tx)/2,(fy+ty)/2);engine.editingConnectionId=cn.id;engine.onConnectionLabelEdit?.(cn,sx,sy);}return;}
      // Create card + open editor
      const nc = engine.addCard(wx-100,wy-40,'',200,80);
      engine.selectedIds.clear();engine.selectedIds.add(nc.id);
      openCardEditor(nc);
    };

    const openCardEditor = (card: CanvasCard) => {
      const [sx,sy]=engine.worldToScreen(card.x,card.y);
      const sw=card.width*engine.viewport.zoom, sh=card.height*engine.viewport.zoom;
      engine.editingCardId=card.id;
      engine.onCardEdit?.(card,sx,sy,sw,sh);
      engine.requestRender();
    };

    const onWheel = (e: WheelEvent) => { e.preventDefault(); const p=pos(e); engine.zoomAt(p.x,p.y,e.deltaY<0?1.06:0.94); setZoomLevel(Math.round(engine.viewport.zoom*100)); };

    const onKey = (e: KeyboardEvent) => {
      if(editingCardRef.current||editingConnRef.current) return;
      const tgt=e.target as HTMLElement;
      if(tgt?.tagName==='INPUT'||tgt?.tagName==='TEXTAREA') return;
      if(e.key==='Delete'||e.key==='Backspace'){engine.deleteSelected();return;}
      if((e.ctrlKey||e.metaKey)&&e.key==='z'&&!e.shiftKey){e.preventDefault();engine.undo();return;}
      if((e.ctrlKey||e.metaKey)&&(e.key==='y'||(e.key==='z'&&e.shiftKey))){e.preventDefault();engine.redo();return;}
      if((e.ctrlKey||e.metaKey)&&e.key==='d'){e.preventDefault();engine.duplicateSelected();return;}
      if((e.ctrlKey||e.metaKey)&&e.key==='a'){e.preventDefault();engine.cards.forEach(c=>engine.selectedIds.add(c.id));engine.requestRender();return;}
      if(e.key==='n'){const r=canvas.getBoundingClientRect();const[wx,wy]=engine.screenToWorld(r.width/2,r.height/2);const nc=engine.addCard(wx-100,wy-40,'',200,80);engine.selectedIds.clear();engine.selectedIds.add(nc.id);openCardEditor(nc);return;}
      if(e.key==='f'){engine.fitToContent();setZoomLevel(Math.round(engine.viewport.zoom*100));return;}
      if(e.key==='c'&&!e.ctrlKey){for(const id of engine.selectedIds)engine.toggleCollapse(id);return;}
      if(e.key==='t'&&!e.ctrlKey){engine.tidyHierarchical();saveBoard();return;}
    };
    const onCtx = (e: MouseEvent) => { e.preventDefault(); };

    canvas.addEventListener('mousedown',onDown);canvas.addEventListener('mousemove',onMove);
    canvas.addEventListener('mouseup',onUp);canvas.addEventListener('dblclick',onDbl);
    canvas.addEventListener('wheel',onWheel,{passive:false});canvas.addEventListener('contextmenu',onCtx);
    window.addEventListener('keydown',onKey);
    return()=>{canvas.removeEventListener('mousedown',onDown);canvas.removeEventListener('mousemove',onMove);canvas.removeEventListener('mouseup',onUp);canvas.removeEventListener('dblclick',onDbl);canvas.removeEventListener('wheel',onWheel);canvas.removeEventListener('contextmenu',onCtx);window.removeEventListener('keydown',onKey);};
  }, [board?.id, editGeneration, saveBoard]);

  const finishCardEdit = useCallback(() => {
    const e = engineRef.current; if(!e||!editingCard) return;
    e.updateCard(editingCard.card.id,{text:editText});
    e.editingCardId=null; e.pushUndo();
    setEditingCard(null); setEditGeneration(g=>g+1); // rebind listeners
    saveBoard(); e.requestRender();
  },[editingCard,editText,saveBoard]);

  const finishConnEdit = useCallback(() => {
    const e=engineRef.current; if(!e||!editingConn) return;
    const cn=e.connections.find(c=>c.id===editingConn.conn.id);
    if(cn){cn.label=connLabel||undefined;e.pushUndo();saveBoard();}
    e.editingConnectionId=null; setEditingConn(null); setEditGeneration(g=>g+1);
    e.requestRender();
  },[editingConn,connLabel,saveBoard]);

  const createCardCenter = useCallback(() => {
    const e=engineRef.current,c=canvasRef.current;if(!e||!c)return;
    const r=c.getBoundingClientRect(),[wx,wy]=e.screenToWorld(r.width/2,r.height/2);
    const nc=e.addCard(wx-100,wy-40,'',200,80);e.selectedIds.clear();e.selectedIds.add(nc.id);
    const[sx,sy]=e.worldToScreen(nc.x,nc.y);e.editingCardId=nc.id;
    e.onCardEdit?.(nc,sx,sy,nc.width*e.viewport.zoom,nc.height*e.viewport.zoom);e.requestRender();
  },[]);

  const handleExport=useCallback(async(v:boolean)=>{const e=engineRef.current;if(!e)return;await api.exportPng(e.exportPng(v),`${state.currentBoard?.name||'canvas'}-export.png`);},[state.currentBoard?.name]);

  if(!board)return<div className="empty-state"><div style={{fontSize:36,opacity:0.5}}>◇</div><p>{t('canvas.noBoard')}</p></div>;

  return(
    <div ref={containerRef} className="canvas-container" style={{cursor:isPanning?'grabbing':isConnecting?'crosshair':cursor}}>
      <canvas ref={canvasRef}/>

      {editingCard&&(
        <div className="canvas-text-edit" style={{left:editingCard.sx,top:editingCard.sy,width:Math.max(editingCard.sw,120),minHeight:editingCard.sh}}>
          <textarea value={editText} onChange={e=>setEditText(e.target.value)} onBlur={finishCardEdit}
            onKeyDown={e=>{if(e.key==='Escape')finishCardEdit();if(e.key==='Enter'&&(e.ctrlKey||e.metaKey))finishCardEdit();e.stopPropagation();}}
            autoFocus placeholder={t('card.placeholder')} style={{minHeight:editingCard.sh-4}}/>
        </div>
      )}
      {editingConn&&(
        <div className="canvas-label-edit" style={{left:editingConn.sx-50,top:editingConn.sy-12}}>
          <input value={connLabel} onChange={e=>setConnLabel(e.target.value)} onBlur={finishConnEdit}
            onKeyDown={e=>{if(e.key==='Enter'||e.key==='Escape')finishConnEdit();e.stopPropagation();}}
            autoFocus placeholder={t('connection.label')}/>
        </div>
      )}

      <div className="canvas-toolbar">
        <button onClick={createCardCenter} title={`${t('canvas.addCard')} (N)`} className="canvas-toolbar-primary">＋ {t('canvas.newCard')}</button>
        <div className="canvas-toolbar-sep"/>
        <button onClick={()=>engineRef.current?.undo()} title={`${t('undo')} (Ctrl+Z)`}>↩</button>
        <button onClick={()=>engineRef.current?.redo()} title={`${t('redo')} (Ctrl+Y)`}>↪</button>
        <div className="canvas-toolbar-sep"/>
        <button onClick={()=>engineRef.current?.deleteSelected()} title="Del">🗑</button>
        <button onClick={()=>engineRef.current?.duplicateSelected()} title="Ctrl+D">⊕</button>
        <button onClick={()=>{engineRef.current?.fitToContent();setZoomLevel(Math.round(engineRef.current!.viewport.zoom*100));}} title="Fit (F)">⊞</button>
        <div className="canvas-toolbar-sep"/>
        {/* Tidy dropdown */}
        <div style={{position:'relative'}}>
          <button onClick={()=>setShowTidy(!showTidy)} title={`${t('canvas.tidy')} (T)`}>⊟ {t('canvas.tidy')}</button>
          {showTidy&&(
            <div style={{position:'absolute',bottom:'100%',left:0,marginBottom:4,background:'var(--bg-elevated)',border:'1px solid var(--border)',borderRadius:'var(--radius-md)',padding:3,display:'flex',flexDirection:'column',gap:2,minWidth:100,boxShadow:'var(--shadow-md)',animation:'slideDown 0.12s ease',zIndex:20}}>
              <button style={{padding:'4px 10px',background:'transparent',border:'none',color:'var(--text-secondary)',fontSize:'var(--font-size-xs)',fontFamily:'inherit',cursor:'pointer',borderRadius:'var(--radius-sm)',textAlign:'left'}}
                onClick={()=>{engineRef.current?.tidyHierarchical();saveBoard();setShowTidy(false);}}>{t('canvas.tidy.hierarchical')}</button>
              <button style={{padding:'4px 10px',background:'transparent',border:'none',color:'var(--text-secondary)',fontSize:'var(--font-size-xs)',fontFamily:'inherit',cursor:'pointer',borderRadius:'var(--radius-sm)',textAlign:'left'}}
                onClick={()=>{engineRef.current?.tidyRadial();saveBoard();setShowTidy(false);}}>{t('canvas.tidy.radial')}</button>
              <button style={{padding:'4px 10px',background:'transparent',border:'none',color:'var(--text-secondary)',fontSize:'var(--font-size-xs)',fontFamily:'inherit',cursor:'pointer',borderRadius:'var(--radius-sm)',textAlign:'left'}}
                onClick={()=>{engineRef.current?.tidyGrid();saveBoard();setShowTidy(false);}}>{t('canvas.tidy.grid')}</button>
            </div>
          )}
        </div>
        <div className="canvas-toolbar-sep"/>
        <button onClick={()=>handleExport(true)} title={t('canvas.exportView')}>📷</button>
        <button onClick={()=>handleExport(false)} title={t('canvas.exportAll')}>🖼</button>
      </div>

      <div className="canvas-zoom-display">{zoomLevel}%</div>
      <div className="canvas-hints"><span>Dbl-click: card</span><span>Shift+drag: select</span><span>N: card · F: fit · T: tidy</span></div>
    </div>
  );
};
