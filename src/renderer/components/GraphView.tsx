import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { useStore } from '../hooks/useStore';
import { setState, t, addRecentNote, getState } from '../store/appStore';
import { api } from '../utils/ipc';
import { GraphLens, LensesFile, NoteMeta } from '../../shared/types';
import { forceSimulation, forceLink, forceManyBody, forceCenter, forceCollide, SimulationNodeDatum, SimulationLinkDatum } from 'd3-force';

interface SimNode extends SimulationNodeDatum { id: string; title: string; tags: string[]; linkCount: number; dimmed?: boolean; }
interface SimLink extends SimulationLinkDatum<SimNode> { source: SimNode|string; target: SimNode|string; }
interface GS { repulsion: number; linkDistance: number; gravity: number; showLabels: boolean; }

const defaultGS: GS = { repulsion: 200, linkDistance: 80, gravity: 0.05, showLabels: true };

function emptyLens(): GraphLens {
  return { id: 'l_'+Date.now().toString(36)+Math.random().toString(36).slice(2,5), name: '', scope: 'global', depth: 2, includeTags: [], excludeTags: [], nameFilter: '', unlinkedOnly: false, highlight: true };
}

/** Apply lens to notes, returning { visible, dimmed } sets of titles */
function applyLens(lens: GraphLens, notes: NoteMeta[]): { visible: Set<string>; dimmed: Set<string> } {
  const allTitles = new Set(notes.map(n => n.title));
  let matching = new Set<string>();

  // Build adjacency
  const adj = new Map<string, Set<string>>();
  for (const n of notes) {
    if (!adj.has(n.title)) adj.set(n.title, new Set());
    for (const l of n.links) { if (allTitles.has(l)) { adj.get(n.title)!.add(l); if (!adj.has(l)) adj.set(l, new Set()); adj.get(l)!.add(n.title); } }
  }

  if (lens.scope === 'local' && lens.centerNote && allTitles.has(lens.centerNote)) {
    // BFS from center up to depth
    const visited = new Set<string>();
    let frontier = new Set([lens.centerNote]);
    for (let d = 0; d <= lens.depth && frontier.size > 0; d++) {
      for (const t of frontier) visited.add(t);
      const next = new Set<string>();
      for (const t of frontier) { for (const nb of (adj.get(t) || [])) { if (!visited.has(nb)) next.add(nb); } }
      frontier = next;
    }
    matching = visited;
  } else {
    matching = new Set(allTitles);
  }

  // Apply tag filters
  if (lens.includeTags.length > 0) {
    matching = new Set([...matching].filter(title => {
      const n = notes.find(x => x.title === title);
      return n && lens.includeTags.some(tag => n.tags.includes(tag));
    }));
  }
  if (lens.excludeTags.length > 0) {
    matching = new Set([...matching].filter(title => {
      const n = notes.find(x => x.title === title);
      return n && !lens.excludeTags.some(tag => n.tags.includes(tag));
    }));
  }

  // Name filter
  if (lens.nameFilter) {
    const q = lens.nameFilter.toLowerCase();
    matching = new Set([...matching].filter(t => t.toLowerCase().includes(q)));
  }

  // Unlinked only
  if (lens.unlinkedOnly) {
    matching = new Set([...matching].filter(title => {
      const n = notes.find(x => x.title === title);
      return n && n.links.length === 0 && !notes.some(o => o.links.includes(title));
    }));
  }

  if (lens.highlight) {
    // Show all, dim non-matching
    const dimmed = new Set([...allTitles].filter(t => !matching.has(t)));
    return { visible: allTitles, dimmed };
  } else {
    return { visible: matching, dimmed: new Set() };
  }
}

export const GraphView: React.FC = () => {
  const state = useStore();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [showLensPanel, setShowLensPanel] = useState(false);
  const [gs, setGs] = useState<GS>({...defaultGS});
  const [lenses, setLenses] = useState<GraphLens[]>([]);
  const [activeLensId, setActiveLensId] = useState<string|null>(null);
  const [editingLens, setEditingLens] = useState<GraphLens|null>(null);
  const simRef = useRef<any>(null);
  const vpRef = useRef({x:0,y:0,zoom:1});
  const nodesRef = useRef<SimNode[]>([]);
  const linksRef = useRef<SimLink[]>([]);
  const dragRef = useRef<{node:SimNode|null;startX:number;startY:number;isPan:boolean}>({node:null,startX:0,startY:0,isPan:false});
  const hoveredRef = useRef<SimNode|null>(null);

  const isDark = !['light'].includes(state.settings.theme);

  // Load lenses
  useEffect(() => {
    if (!state.vaultPath) return;
    api.readLenses(state.vaultPath).then(f => setLenses(f.lenses));
  }, [state.vaultPath]);

  const saveLenses = useCallback(async (ls: GraphLens[]) => {
    if (!state.vaultPath) return;
    setLenses(ls);
    await api.saveLenses(state.vaultPath, { version: 1, lenses: ls });
  }, [state.vaultPath]);

  const activeLens = useMemo(() => lenses.find(l => l.id === activeLensId) || null, [lenses, activeLensId]);

  // Build graph
  useEffect(() => {
    const notes = state.notes;
    const filterLower = filter.toLowerCase();

    // Apply text filter first
    let base = filter
      ? notes.filter(n => n.title.toLowerCase().includes(filterLower) || n.tags.some(t => t.toLowerCase().includes(filterLower)))
      : notes;

    // Apply lens
    let dimmedSet = new Set<string>();
    if (activeLens) {
      const result = applyLens(activeLens, base);
      if (!activeLens.highlight) {
        base = base.filter(n => result.visible.has(n.title));
      }
      dimmedSet = result.dimmed;
    }

    const noteSet = new Set(base.map(n => n.title));
    const nodes: SimNode[] = base.map(n => ({
      id: n.title, title: n.title, tags: n.tags, linkCount: n.links.length,
      dimmed: dimmedSet.has(n.title),
    }));
    const links: SimLink[] = [];
    for (const n of base) { for (const l of n.links) { if (noteSet.has(l)) links.push({source:n.title,target:l}); } }

    nodesRef.current = nodes; linksRef.current = links;
    if (simRef.current) simRef.current.stop();

    const sim = forceSimulation<SimNode>(nodes)
      .force('link', forceLink<SimNode,SimLink>(links).id(d=>d.id).distance(gs.linkDistance))
      .force('charge', forceManyBody().strength(-gs.repulsion))
      .force('center', forceCenter(0,0).strength(gs.gravity))
      .force('collide', forceCollide(25))
      .on('tick', ()=>{renderGraph();});
    simRef.current = sim;
    vpRef.current = {x:0,y:0,zoom:1};
    setTimeout(()=>fitToContent(),400);
    return()=>{sim.stop();};
  }, [state.notes, filter, gs.repulsion, gs.linkDistance, gs.gravity, activeLensId, lenses]);

  const fitToContent = useCallback(()=>{
    const canvas=canvasRef.current;if(!canvas)return;const nodes=nodesRef.current;if(!nodes.length)return;
    let x1=Infinity,y1=Infinity,x2=-Infinity,y2=-Infinity;
    for(const n of nodes){if(n.x!==undefined&&n.y!==undefined){x1=Math.min(x1,n.x);y1=Math.min(y1,n.y);x2=Math.max(x2,n.x);y2=Math.max(y2,n.y);}}
    const rect=canvas.parentElement?.getBoundingClientRect();if(!rect||x1===Infinity)return;
    const p=80,z=Math.min(1.5,rect.width/(x2-x1+p*2),rect.height/(y2-y1+p*2));
    vpRef.current={zoom:z,x:rect.width/2-((x1+x2)/2)*z,y:rect.height/2-((y1+y2)/2)*z};
  },[]);

  useEffect(()=>{const c=canvasRef.current;if(!c)return;const resize=()=>{const r=c.parentElement?.getBoundingClientRect();if(!r)return;const d=window.devicePixelRatio||1;c.width=r.width*d;c.height=r.height*d;c.style.width=r.width+'px';c.style.height=r.height+'px';renderGraph();};resize();window.addEventListener('resize',resize);return()=>window.removeEventListener('resize',resize);},[]);

  const s2w=(sx:number,sy:number):[number,number]=>{const v=vpRef.current;return[(sx-v.x)/v.zoom,(sy-v.y)/v.zoom];};

  const renderGraph = useCallback(()=>{
    const c=canvasRef.current;if(!c)return;const ctx=c.getContext('2d')!;const d=window.devicePixelRatio||1;
    const w=c.width/d,h=c.height/d,vp=vpRef.current,nodes=nodesRef.current,links=linksRef.current,dark=isDark;
    ctx.save();ctx.scale(d,d);ctx.fillStyle=dark?'var(--bg-primary, #0d0d0d)':'#fafafa';
    // Use getComputedStyle to get theme bg
    const cs = getComputedStyle(c.parentElement || document.body);
    ctx.fillStyle = cs.getPropertyValue('--bg-primary').trim() || (dark?'#0d0d0d':'#fafafa');
    ctx.fillRect(0,0,w,h);
    ctx.save();ctx.translate(vp.x,vp.y);ctx.scale(vp.zoom,vp.zoom);

    const accentColor = cs.getPropertyValue('--accent').trim() || '#7aa2f7';

    for(const link of links){const s=link.source as SimNode,tg=link.target as SimNode;if(s.x===undefined||tg.x===undefined)continue;
      const hl=hoveredRef.current&&(hoveredRef.current.id===s.id||hoveredRef.current.id===tg.id);
      const dimmed = s.dimmed && tg.dimmed;
      ctx.beginPath();ctx.moveTo(s.x,s.y!);ctx.lineTo(tg.x,tg.y!);
      ctx.strokeStyle=hl?(accentColor+'66'):(dimmed?'rgba(128,128,128,0.03)':(dark?'rgba(255,255,255,0.06)':'rgba(0,0,0,0.06)'));
      ctx.lineWidth=(hl?1.5:0.8)/vp.zoom;ctx.stroke();}

    for(const node of nodes){if(node.x===undefined)continue;
      const isH=hoveredRef.current?.id===node.id;
      const isN=hoveredRef.current&&links.some(l=>{const s=(l.source as SimNode).id,t=(l.target as SimNode).id;return(s===hoveredRef.current!.id&&t===node.id)||(t===hoveredRef.current!.id&&s===node.id);});
      const r=Math.max(4,Math.min(14,4+node.linkCount*1.2));
      if(isH){ctx.save();ctx.shadowColor=accentColor;ctx.shadowBlur=18/vp.zoom;ctx.beginPath();ctx.arc(node.x,node.y!,r*1.2,0,Math.PI*2);ctx.fillStyle='transparent';ctx.fill();ctx.restore();}
      ctx.beginPath();ctx.arc(node.x,node.y!,r,0,Math.PI*2);
      ctx.fillStyle=isH?accentColor:isN?(accentColor+'99'):node.dimmed?(dark?'#282828':'#ddd'):(dark?'#444':'#c0c0c0');
      ctx.fill();
      if(gs.showLabels&&(vp.zoom>0.35||isH)){const fs=Math.max(10,11)/vp.zoom;ctx.font=`${isH?'600':'400'} ${fs}px Inter,sans-serif`;ctx.fillStyle=isH?(dark?'#e8e8e8':'#111'):node.dimmed?(dark?'#333':'#ccc'):(dark?'#666':'#999');ctx.textAlign='center';ctx.textBaseline='top';ctx.fillText(node.title,node.x,node.y!+r+4/vp.zoom);}
    }
    ctx.restore();ctx.restore();
  },[isDark,gs.showLabels]);

  // Mouse
  useEffect(()=>{const c=canvasRef.current;if(!c)return;
    const gp=(e:MouseEvent)=>{const r=c.getBoundingClientRect();return[e.clientX-r.left,e.clientY-r.top]as[number,number];};
    const fn=(wx:number,wy:number):SimNode|null=>{for(const n of nodesRef.current){if(n.x===undefined)continue;const r=Math.max(4,Math.min(14,4+n.linkCount*1.2))+6;if(Math.hypot(wx-n.x,wy-n.y!)<r/vpRef.current.zoom)return n;}return null;};
    const md=(e:MouseEvent)=>{const[sx,sy]=gp(e),[wx,wy]=s2w(sx,sy);const node=fn(wx,wy);if(node){dragRef.current={node,startX:sx,startY:sy,isPan:false};if(simRef.current){node.fx=node.x;node.fy=node.y;simRef.current.alphaTarget(0.3).restart();}}else{dragRef.current={node:null,startX:sx,startY:sy,isPan:true};}};
    const mm=(e:MouseEvent)=>{const[sx,sy]=gp(e);const dr=dragRef.current;if(dr.isPan&&e.buttons===1){vpRef.current.x+=sx-dr.startX;vpRef.current.y+=sy-dr.startY;dr.startX=sx;dr.startY=sy;renderGraph();return;}if(dr.node&&e.buttons===1){const[wx,wy]=s2w(sx,sy);dr.node.fx=wx;dr.node.fy=wy;return;}const[wx,wy]=s2w(sx,sy);const node=fn(wx,wy);if(node!==hoveredRef.current){hoveredRef.current=node;c.style.cursor=node?'pointer':'grab';renderGraph();}};
    const mu=()=>{const dr=dragRef.current;if(dr.node){dr.node.fx=null;dr.node.fy=null;if(simRef.current)simRef.current.alphaTarget(0);}dragRef.current={node:null,startX:0,startY:0,isPan:false};};
    const cl=(e:MouseEvent)=>{const[sx,sy]=gp(e),[wx,wy]=s2w(sx,sy);const node=fn(wx,wy);if(node){const note=state.notes.find(n=>n.title===node.id);if(note){setState({currentNote:note,currentView:'editor'});addRecentNote(note.relativePath);}}};
    const wh=(e:WheelEvent)=>{e.preventDefault();const[sx,sy]=gp(e);const f=e.deltaY<0?1.08:0.92;const vp=vpRef.current;const nz=Math.max(0.05,Math.min(8,vp.zoom*f));vp.x=sx-(sx-vp.x)*(nz/vp.zoom);vp.y=sy-(sy-vp.y)*(nz/vp.zoom);vp.zoom=nz;renderGraph();};
    c.addEventListener('mousedown',md);c.addEventListener('mousemove',mm);c.addEventListener('mouseup',mu);c.addEventListener('click',cl);c.addEventListener('wheel',wh,{passive:false});
    return()=>{c.removeEventListener('mousedown',md);c.removeEventListener('mousemove',mm);c.removeEventListener('mouseup',mu);c.removeEventListener('click',cl);c.removeEventListener('wheel',wh);};
  },[state.notes,renderGraph]);

  const allTags = useMemo(() => [...new Set(state.notes.flatMap(n => n.tags))].sort(), [state.notes]);

  return(
    <div className="graph-container" ref={containerRef}>
      <div className="graph-top-bar">
        <input className="search-input" placeholder={t('graph.filter')} value={filter} onChange={e=>setFilter(e.target.value)} style={{width:180}}/>
        {/* Lens selector */}
        <select
          value={activeLensId||''}
          onChange={e=>{setActiveLensId(e.target.value||null);}}
          style={{marginLeft:6,padding:'4px 6px',background:'var(--bg-tertiary)',border:'1px solid var(--border)',borderRadius:'var(--radius-sm)',color:'var(--text-primary)',fontSize:'var(--font-size-xs)',fontFamily:'inherit',cursor:'pointer',outline:'none',maxWidth:120}}
        >
          <option value="">{t('graph.lens.none')}</option>
          {lenses.map(l=><option key={l.id} value={l.id}>🔍 {l.name||'Untitled'}</option>)}
        </select>
        <button className="btn sm" onClick={()=>setShowLensPanel(!showLensPanel)} style={{marginLeft:4}} title={t('graph.lenses')}>🔍</button>
        <button className="btn sm" onClick={()=>setShowSettings(!showSettings)} style={{marginLeft:4}}>⚙</button>
      </div>

      {/* Lens Editor Panel */}
      {showLensPanel&&(
        <div className="graph-settings-panel" style={{width:280,maxHeight:400,overflowY:'auto'}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:8}}>
            <span style={{fontSize:'var(--font-size-xs)',fontWeight:600,color:'var(--text-muted)',textTransform:'uppercase',letterSpacing:0.5}}>{t('graph.lenses')}</span>
            <button className="btn sm" onClick={()=>{const l=emptyLens();l.name=state.settings.language==='ru'?'Линза':'Lens';setEditingLens(l);}}>{t('graph.lens.new')}</button>
          </div>
          {/* List */}
          {lenses.map(l=>(
            <div key={l.id} style={{display:'flex',alignItems:'center',gap:4,padding:'3px 0',borderBottom:'1px solid var(--border-subtle)'}}>
              <span style={{flex:1,fontSize:'var(--font-size-xs)',color:activeLensId===l.id?'var(--accent)':'var(--text-secondary)',cursor:'pointer'}} onClick={()=>setActiveLensId(activeLensId===l.id?null:l.id)}>
                {l.name||'Untitled'} <span style={{color:'var(--text-muted)'}}>({l.scope})</span>
              </span>
              <button style={{background:'none',border:'none',color:'var(--text-muted)',cursor:'pointer',fontSize:10}} onClick={()=>setEditingLens({...l})}>✎</button>
              <button style={{background:'none',border:'none',color:'var(--danger)',cursor:'pointer',fontSize:10}} onClick={()=>{if(activeLensId===l.id)setActiveLensId(null);saveLenses(lenses.filter(x=>x.id!==l.id));}}>✕</button>
            </div>
          ))}
          {/* Edit form */}
          {editingLens&&(
            <div style={{marginTop:8,padding:8,background:'var(--bg-tertiary)',borderRadius:'var(--radius-sm)'}}>
              <input value={editingLens.name} onChange={e=>setEditingLens({...editingLens,name:e.target.value})} placeholder={t('graph.lens.name')}
                style={{width:'100%',marginBottom:4,padding:'3px 6px',background:'var(--bg-elevated)',border:'1px solid var(--border)',borderRadius:'var(--radius-sm)',color:'var(--text-primary)',fontSize:'var(--font-size-xs)',fontFamily:'inherit',outline:'none'}}/>
              <div style={{display:'flex',gap:4,marginBottom:4}}>
                <button className={`btn sm ${editingLens.scope==='global'?'primary':''}`} onClick={()=>setEditingLens({...editingLens,scope:'global'})}>{t('graph.lens.global')}</button>
                <button className={`btn sm ${editingLens.scope==='local'?'primary':''}`} onClick={()=>setEditingLens({...editingLens,scope:'local'})}>{t('graph.lens.local')}</button>
              </div>
              {editingLens.scope==='local'&&(
                <input value={editingLens.centerNote||''} onChange={e=>setEditingLens({...editingLens,centerNote:e.target.value})} placeholder={t('graph.lens.center')}
                  list="note-titles"
                  style={{width:'100%',marginBottom:4,padding:'3px 6px',background:'var(--bg-elevated)',border:'1px solid var(--border)',borderRadius:'var(--radius-sm)',color:'var(--text-primary)',fontSize:'var(--font-size-xs)',fontFamily:'inherit',outline:'none'}}/>
              )}
              <datalist id="note-titles">{state.notes.map(n=><option key={n.title} value={n.title}/>)}</datalist>
              <div style={{display:'flex',alignItems:'center',gap:4,marginBottom:4}}>
                <span style={{fontSize:'var(--font-size-xs)',color:'var(--text-muted)'}}>{t('graph.lens.depth')}:</span>
                {[1,2,3].map(d=><button key={d} className={`btn sm ${editingLens.depth===d?'primary':''}`} onClick={()=>setEditingLens({...editingLens,depth:d as 1|2|3})}>{d}</button>)}
              </div>
              <input value={editingLens.includeTags.join(', ')} onChange={e=>setEditingLens({...editingLens,includeTags:e.target.value.split(',').map(s=>s.trim()).filter(Boolean)})} placeholder={t('graph.lens.includeTags')+' (comma sep)'}
                style={{width:'100%',marginBottom:4,padding:'3px 6px',background:'var(--bg-elevated)',border:'1px solid var(--border)',borderRadius:'var(--radius-sm)',color:'var(--text-primary)',fontSize:'var(--font-size-xs)',fontFamily:'inherit',outline:'none'}}/>
              <input value={editingLens.excludeTags.join(', ')} onChange={e=>setEditingLens({...editingLens,excludeTags:e.target.value.split(',').map(s=>s.trim()).filter(Boolean)})} placeholder={t('graph.lens.excludeTags')}
                style={{width:'100%',marginBottom:4,padding:'3px 6px',background:'var(--bg-elevated)',border:'1px solid var(--border)',borderRadius:'var(--radius-sm)',color:'var(--text-primary)',fontSize:'var(--font-size-xs)',fontFamily:'inherit',outline:'none'}}/>
              <input value={editingLens.nameFilter} onChange={e=>setEditingLens({...editingLens,nameFilter:e.target.value})} placeholder={t('graph.lens.nameFilter')}
                style={{width:'100%',marginBottom:4,padding:'3px 6px',background:'var(--bg-elevated)',border:'1px solid var(--border)',borderRadius:'var(--radius-sm)',color:'var(--text-primary)',fontSize:'var(--font-size-xs)',fontFamily:'inherit',outline:'none'}}/>
              <label style={{display:'flex',alignItems:'center',gap:4,fontSize:'var(--font-size-xs)',color:'var(--text-secondary)',marginBottom:4,cursor:'pointer'}}>
                <input type="checkbox" checked={editingLens.unlinkedOnly} onChange={e=>setEditingLens({...editingLens,unlinkedOnly:e.target.checked})}/>{t('graph.lens.unlinked')}
              </label>
              <label style={{display:'flex',alignItems:'center',gap:4,fontSize:'var(--font-size-xs)',color:'var(--text-secondary)',marginBottom:6,cursor:'pointer'}}>
                <input type="checkbox" checked={editingLens.highlight} onChange={e=>setEditingLens({...editingLens,highlight:e.target.checked})}/>{t('graph.lens.highlight')}
              </label>
              <div style={{display:'flex',gap:4}}>
                <button className="btn sm primary" onClick={()=>{
                  const existing = lenses.findIndex(l=>l.id===editingLens.id);
                  const updated = existing>=0?lenses.map(l=>l.id===editingLens.id?editingLens:l):[...lenses,editingLens];
                  saveLenses(updated);setActiveLensId(editingLens.id);setEditingLens(null);
                }}>{t('graph.lens.save')}</button>
                <button className="btn sm" onClick={()=>setEditingLens(null)}>{t('btn.cancel')}</button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Physics settings */}
      {showSettings&&!showLensPanel&&(
        <div className="graph-settings-panel">
          <div className="graph-setting-row"><label>{t('graph.repulsion')}: {gs.repulsion}</label><input type="range" min="50" max="800" step="10" value={gs.repulsion} onChange={e=>setGs({...gs,repulsion:+e.target.value})}/></div>
          <div className="graph-setting-row"><label>{t('graph.linkDist')}: {gs.linkDistance}</label><input type="range" min="20" max="300" step="5" value={gs.linkDistance} onChange={e=>setGs({...gs,linkDistance:+e.target.value})}/></div>
          <div className="graph-setting-row"><label>{t('graph.gravity')}: {gs.gravity.toFixed(2)}</label><input type="range" min="0" max="0.3" step="0.005" value={gs.gravity} onChange={e=>setGs({...gs,gravity:+e.target.value})}/></div>
          <div className="graph-setting-row"><label>{t('graph.labels')}</label><button className={`btn sm ${gs.showLabels?'primary':''}`} onClick={()=>setGs({...gs,showLabels:!gs.showLabels})} style={{padding:'2px 10px'}}>{gs.showLabels?'ON':'OFF'}</button></div>
        </div>
      )}

      <canvas ref={canvasRef}/>
    </div>
  );
};
