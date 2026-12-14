import { teamScene } from '../../src/lib/showcase-scene.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createTour, initialTourState, type Tour } from './experience';
import { equipment as demoEquipment, checklist } from './catalog';
import { anchors as demoAnchors } from './anchors';
import { emptyRecord, LocalInspectionStore, summarize, type InspectionStore, type InspectionRecords, type InspectionRecord, type InspectionStatus } from './inspection';
import { navigateToAnchor, navigationDuration, trackAnchors } from './spatial';
import './interface.css';
import { MatchingPanel } from './MatchingPanel';
import { emptyRegister, loadRegister, registerKey, type Register } from './matching';
import { fileAnchor, generatedTags } from './tagging';
import { useDrawerFocus } from './useDrawerFocus';
const demoIds = demoEquipment.map(item => item.id);
const savedText = teamScene ? 'Local review · cleared on reload' : 'Saved locally for this demo';
const statusText: Record<InspectionStatus, string> = { not_checked: 'Not checked', checked: 'Checked', needs_attention: 'Needs attention' };

export function App({ inspectionStore }: { inspectionStore?: InspectionStore } = {}) {
  const host = useRef<HTMLDivElement>(null), overlay = useRef<HTMLDivElement>(null);
  const tour = useRef<Tour | null>(null), store = useRef<InspectionStore | null>(null), navLock = useRef(false);
  const saveQueue = useRef(Promise.resolve());
  const saveVersion = useRef(0);
  const [state, setState] = useState(initialTourState);
  const [records, setRecords] = useState<InspectionRecords>({});
  const [saveMessage, setSaveMessage] = useState(savedText);
  const [storageError, setStorageError] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const drawer = useRef<HTMLElement>(null), returnFocus = useRef<HTMLElement | null>(null);
  const mobileEquipmentButton = useRef<HTMLButtonElement>(null), equipmentListButton = useRef<HTMLButtonElement>(null);
  const closeDetails = useCallback(() => setActiveId(null), []);
  useDrawerFocus(drawer, !!activeId, closeDetails, () => {
    const opener = returnFocus.current;
    if (opener?.isConnected && opener.getClientRects().length) opener.focus();
    else (window.matchMedia('(max-width: 640px)').matches ? mobileEquipmentButton : equipmentListButton).current?.focus();
  });
  const [search, setSearch] = useState(''), [category, setCategory] = useState('All categories'), [status, setStatus] = useState('all');
  const [visible, setVisible] = useState(true), [filtersOpen, setFiltersOpen] = useState(false), [listOpen, setListOpen] = useState(false), [nearby, setNearby] = useState(false);
  const [panoIndex, setPanoIndex] = useState(-1), [inspection, setInspection] = useState(false), [summaryOpen, setSummaryOpen] = useState(false);
  const [viewpoints, setViewpoints] = useState<number[]>([]);
  const [navigating, setNavigating] = useState(false), [notice, setNotice] = useState('');
  const [register,setRegister]=useState<Register>(emptyRegister),[matchingOpen,setMatchingOpen]=useState(false),[registerError,setRegisterError]=useState('');
  const [reviewId,setReviewId]=useState<string>();
  const tags=useMemo(()=>generatedTags(register,viewpoints),[register,viewpoints]);
  const confirmed = useMemo(() => tags.filter(tag => tag.decision.status === 'confirmed'), [tags]);
  const equipment = teamScene ? confirmed.map(({ row, decision }) => ({
    id: decision.target, name: row.name, category: row.category || 'Unclassified', deviceIdentifier: row.id,
    summary: row.description, function: row.description || 'Unknown', location: row.location || 'Unknown',
    safetyNotes: ['Check the original register and confirm the position on site.']
  })) : demoEquipment;
  const anchors = useMemo(() => teamScene ? confirmed.map(tag => ({ ...tag.anchor, equipmentId: tag.decision.target })) : demoAnchors, [confirmed]);
  const ids = teamScene ? confirmed.map(tag => tag.decision.target) : demoIds;
  const tagMatches=useMemo(()=>tags.filter(tag=>`${tag.row.id} ${tag.row.name}`.toLowerCase().includes(search.toLowerCase())&&(category==='All categories'||(tag.row.category||'Unclassified')===category)&&(status==='all'||(records[tag.decision.target]?.status??'not_checked')===status)&&(!nearby||tag.anchor.panoIndex===panoIndex)),[tags,search,category,status,nearby,panoIndex,records]);
  useEffect(()=>{if(teamScene)return;try{setRegister(loadRegister());}catch{setRegisterError('The saved register could not be read. Import it again; inspection records are unaffected.');}},[]);
  const linked=(id:string)=>register.rows.find(row=>register.decisions[row.id]?.status==='confirmed'&&register.decisions[row.id]?.target===id);
  function updateRegister(value:Register){
    if (teamScene && value.rows !== register.rows) {
      setRecords({}); setInspection(false); setSummaryOpen(false); setActiveId(null);
    }
    setRegister(value);if(teamScene)return;try{localStorage.setItem(registerKey,JSON.stringify(value));setRegisterError('');}catch{setRegisterError('Could not save the register. Changes may be lost when you close or refresh this page.');}}
  const active = equipment.find(item => item.id === activeId), activeIndex = equipment.findIndex(item => item.id === activeId);
  const record = activeId ? records[activeId] ?? emptyRecord() : emptyRecord();
  const summary = summarize(records, ids), ready = state.phase === 'ready';
  const matches = equipment.filter(item => `${item.name} ${item.id} ${item.deviceIdentifier ?? ''} ${linked(item.id)?.name??''} ${linked(item.id)?.id??''}`.toLowerCase().includes(search.toLowerCase()) && (category === 'All categories' || item.category === category) && (status === 'all' || (records[item.id]?.status ?? 'not_checked') === status) && (!nearby || anchors.find(a=>a.equipmentId===item.id)?.panoIndex === panoIndex));

  useEffect(() => {
    if (teamScene) return;
    let disposed = false;
    try { store.current = inspectionStore ?? new LocalInspectionStore(window.localStorage, demoIds); void Promise.resolve(store.current.load()).then(value=>{if(!disposed)setRecords(value);}).catch(()=>{if(!disposed){setStorageError(true);setSaveMessage('Local data could not be read. New edits will replace it.');}}); }
    catch { setStorageError(true); setSaveMessage('Local data could not be read. New edits will replace it.'); }
    return () => { disposed = true; };
  }, [inspectionStore]);
  useEffect(() => {
    if (!host.current) return;
    const instance = createTour(host.current, setState); tour.current = instance;
    return () => { instance.dispose(); tour.current = null; };
  }, []);
  const matchedIds = matches.map(item=>item.id).join(',');
  useEffect(() => {
    const five = tour.current?.getFive();
    if (!ready || !five || !overlay.current) return;
    return trackAnchors(five, overlay.current, [...anchors,...tagMatches.map(tag=>tag.anchor)], setPanoIndex);
  }, [ready, matchedIds, visible, tagMatches, anchors]);
  useEffect(() => {
    const five = tour.current?.getFive();
    if(ready && five) setViewpoints(five.observers.filter(item=>item.active||item.loadable).map(item=>item.panoIndex));
  }, [ready]);

  function updateRecord(id: string, patch: Partial<InspectionRecord>) {
    const next = { ...records, [id]: { ...(records[id] ?? emptyRecord()), ...patch } }; setRecords(next);
    if (!teamScene) {
    const version = ++saveVersion.current;
    saveQueue.current = saveQueue.current.catch(()=>{}).then(async()=>{
      if(!store.current) store.current = inspectionStore ?? new LocalInspectionStore(window.localStorage, demoIds);
      await store.current.save(next);
    }).then(()=>{if(version===saveVersion.current){setSaveMessage('Saved locally for this demo');setStorageError(false);}}).catch(()=>{if(version===saveVersion.current){setSaveMessage('Could not save locally. Keep this page open; changes may be lost.');setStorageError(true);}});
    }
    if(inspection && summary.inspected < equipment.length && summarize(next,ids).inspected===equipment.length){setSummaryOpen(true);setActiveId(null);}
  }
  async function goTo(id: string) {
    const five = tour.current?.getFive(), anchor = anchors.find(item=>item.equipmentId===id)??register.rows.map(fileAnchor).find(item=>item?.equipmentId===id);
    if (!five || !anchor || navLock.current) return;
    navLock.current=true; setNavigating(true); setNotice('');
    try { await navigateToAnchor(five,anchor, window.innerWidth <= 640 ? 0.42 : 0); } catch { setNotice('This viewpoint could not be reached. Try again when scene loading finishes.'); }
    finally { navLock.current=false; setNavigating(false); }
  }
  function select(id: string, navigate=false) { if (!activeId) returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; setActiveId(id); setSummaryOpen(false); setFiltersOpen(false); if(navigate) void goTo(id); }
  async function visit(index: number) {
    const five = tour.current?.getFive();
    if(!five || navLock.current) return;
    navLock.current=true;setNavigating(true);setNotice('');
    try { if(five.state.mode!=='Panorama')await five.changeMode('Panorama',undefined,navigationDuration()===0?0:undefined);await five.moveToPano({workCode:five.work.workCode,panoIndex:index},{effect:'fade',duration:navigationDuration()}); }
    catch {setNotice('This capture point could not load. Choose another point or retry.');}
    finally {navLock.current=false;setNavigating(false);}
  }
  function step(delta: number) { const next=equipment[(Math.max(activeIndex,0)+delta+equipment.length)%equipment.length]; if(next) select(next.id,true); }
  function startInspection() { setInspection(true);setVisible(true);setSearch('');setCategory('All categories');setStatus('all');setNearby(false);select(equipment.find(item=>!records[item.id]||records[item.id]?.status==='not_checked')?.id??ids[0]!,true); }

  return <main className="plant-app" aria-label="Equipment intelligence demo">
    <div ref={host} className="scene" aria-label="VR scene" role="region" tabIndex={0} aria-busy={!ready}/><div className="plant-shade"/>
    {matchingOpen&&<MatchingPanel key={reviewId} initialSelected={reviewId} availablePanos={viewpoints} onPreview={target=>{setMatchingOpen(false);setActiveId(null);setSearch('');setCategory('All categories');setStatus('all');setNearby(false);setVisible(true);void goTo(target);}} value={register} onChange={updateRegister} saveError={registerError} onClose={()=>setMatchingOpen(false)} onLocate={id=>{setMatchingOpen(false);setSearch('');setCategory('All categories');setStatus('all');setNearby(false);setVisible(true);if(id.startsWith('FILE:'))void goTo(id);else select(id,true);}}/>}
    <div ref={overlay} className="equipment-overlay" aria-label="Spatial equipment labels">
      {ready&&visible&&tagMatches.map((tag,index)=>{
        const device = equipment.find(item=>item.id===tag.decision.target);
        const inspectionStatus = records[tag.decision.target]?.status??'not_checked';
        return <button key={tag.anchor.equipmentId} hidden data-anchor={tag.anchor.equipmentId} className={`spatial-label side-${tag.anchor.labelSide} generated-label ${tag.decision.status==='confirmed'?'tag-confirmed':'tag-draft'} ${device&&activeId===device.id?'active':''} ${device?inspectionStatus:''}`} aria-label={device?`Select ${teamScene ? tag.row.id : device.id} ${tag.row.name}`:`Review label ${tag.row.id} ${tag.row.name}`} aria-pressed={device?activeId===device.id:undefined} onClick={()=>{if(device)select(device.id);else{setReviewId(tag.row.id);setMatchingOpen(true);setActiveId(null);setSummaryOpen(false);}}}><span className="anchor-dot">{index+1}</span><span className="anchor-line"/><span className="anchor-card"><strong>{tag.row.name}</strong><span>{tag.row.id} · {tag.row.category||'Unclassified'}</span><span>{tag.decision.status==='confirmed'?'Confirmed link':'Draft · review required'}</span>{device&&<span className={`status-text ${inspectionStatus}`}>{statusText[inspectionStatus]}</span>}<span className="anchor-description">{tag.row.coordinates?'Position from file':'Text match · existing position'}</span></span></button>;
      })}

      {ready&&visible&&!teamScene&&matches.filter(item=>!tagMatches.some(tag=>tag.decision.target===item.id)).map(item=>{ const index=ids.indexOf(item.id), inspectionStatus=records[item.id]?.status??'not_checked'; return <button key={item.id} hidden data-anchor={item.id} className={`spatial-label side-${anchors[index]!.labelSide} ${activeId===item.id?'active':''} ${inspectionStatus}`} aria-label={`Select ${item.id} ${item.name}`} aria-pressed={activeId===item.id} onClick={()=>select(item.id)}><span className="anchor-dot">{String(index+1).padStart(2,'0')}</span><span className="anchor-line"/><span className="anchor-card"><strong>{item.name}</strong>{linked(item.id)&&<span className="register-name">{linked(item.id)!.name} · Manually linked</span>}<span>{item.category} · Demo data</span><span className={`status-text ${inspectionStatus}`}>{statusText[inspectionStatus]}</span><span className="anchor-description">{item.summary}</span></span></button>;})}
    </div>
    <header className="plant-header"><div className="plant-identity"><span className="brand-mark" aria-hidden="true">E<span>i</span></span><div><span className="eyebrow">EQUIPMENT INTELLIGENCE</span><h1>{teamScene?.name ?? 'Sodium sulfate plant'}</h1></div></div><div className="header-actions"><button className="register-launch" onClick={()=>{setReviewId(undefined);setMatchingOpen(true);setActiveId(null);setSummaryOpen(false);}}>Match equipment</button><span className="demo-tag">{teamScene ? 'TEAM VR' : 'FRONTEND DEMO'}</span><span className="ready-label" role="status">{ready?'Ready':state.phase==='error'?'Unavailable':'Connecting'}</span><button className="icon-button" aria-label="Toggle fullscreen" onClick={()=>void tour.current?.toggleFullscreen()}>⛶</button></div></header>
    <nav className="mobile-toolbar" aria-label="Equipment tools"><button ref={mobileEquipmentButton} onClick={()=>setFiltersOpen(v=>!v)} aria-expanded={filtersOpen}>Equipment · {matches.length}</button><button onClick={()=>setVisible(v=>!v)} aria-pressed={visible}>{visible?'Hide labels':'Show labels'}</button></nav>
    <aside className={`equipment-panel glass ${filtersOpen?'mobile-open':''}`} aria-label="Equipment filters">
      <div className="panel-heading"><div><span className="eyebrow">SPATIAL REGISTER</span><h2>Equipment <span className="count">{equipment.length}</span></h2></div><button className="mobile-close icon-button" aria-label="Close filters" onClick={()=>setFiltersOpen(false)}>×</button></div>
      <label className="search-box"><span aria-hidden="true">⌕</span><input type="search" aria-label="Search equipment" placeholder={teamScene ? 'Find name or register ID' : 'Find name or demo ID'} value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <div className="filter-pair"><label>Category<select aria-label="Equipment category" value={category} onChange={e=>setCategory(e.target.value)}>{['All categories',...new Set(equipment.map(item=>item.category))].map(value=><option key={value}>{value}</option>)}</select></label><label>Inspection<select aria-label="Inspection status" value={status} onChange={e=>setStatus(e.target.value)}><option value="all">All states</option>{Object.entries(statusText).map(([key,text])=><option key={key} value={key}>{text}</option>)}</select></label></div>
      <div className="filter-toggles"><button aria-pressed={visible} onClick={()=>setVisible(v=>!v)}><span className={`switch ${visible?'on':''}`}/> Labels</button><button aria-pressed={nearby} onClick={()=>setNearby(v=>!v)} className={nearby?'selected':''}>Nearby</button></div>
      <button ref={equipmentListButton} className="list-toggle" aria-expanded={listOpen} onClick={()=>setListOpen(v=>!v)}>{listOpen?'Hide equipment list':'Browse equipment'}<span>{matches.length} / {equipment.length}</span></button>
      {(listOpen||search||category!=='All categories'||status!=='all'||nearby)&&<div className="equipment-list">{matches.map(item=><button key={item.id} disabled={!ready||navigating} className={activeId===item.id?'chosen':''} onClick={()=>select(item.id,true)}><span className="list-number">{String(ids.indexOf(item.id)+1).padStart(2,'0')}</span><span><strong>{item.name}</strong><small>{teamScene ? item.deviceIdentifier : item.id} · {statusText[records[item.id]?.status??'not_checked']}</small></span></button>)}{!matches.length&&<p className="empty-state">No matching equipment. Try another filter.</p>}</div>}
      <p className="panel-footnote">{teamScene ? 'Match equipment → import and confirm your coordinates' : 'Manually placed · Demo IDs'}<br/>Nearby means this capture point.</p>
    </aside>
    <div className="scene-meta"><span className="eyebrow">{teamScene?.name ?? 'SODIUM SULFATE PLANT-copy'}</span><span>{panoIndex>=0?`Capture point ${String(panoIndex+1).padStart(2,'0')}`:'Loading capture point'} · {state.mode}</span></div>
    <div className="scene-tools"><label>Viewpoint <select aria-label="Capture viewpoint" disabled={!ready||navigating} value={panoIndex} onChange={e=>void visit(Number(e.target.value))}>{!viewpoints.length&&<option value={-1}>Loading</option>}{viewpoints.map(index=><option key={index} value={index}>Point {String(index+1).padStart(2,'0')}{!teamScene&&index===0?' · Equipment':''}</option>)}</select></label><span>Drag to look · Choose a point to explore</span></div>
    {active&&<aside ref={drawer} className="equipment-drawer glass" role="dialog" aria-modal="true" aria-label="Equipment details" tabIndex={-1}>
      <div className="drawer-heading"><span className="eyebrow">EQUIPMENT / {String(activeIndex+1).padStart(2,'0')}</span><button className="icon-button" aria-label="Close equipment details" onClick={closeDetails}>×</button></div>
      <div className="drawer-scroll"><div className="drawer-badges"><span className="demo-tag">{teamScene ? 'Team register' : 'Demo data'}</span><span className="unverified">Technical data unverified</span></div><h2>{active.name}</h2><p className="device-id">{teamScene ? active.deviceIdentifier : active.id} <span>{teamScene ? 'Register position' : 'Demo equipment ID'}</span></p><p className="equipment-summary">{active.summary}</p>{!teamScene&&active.deviceIdentifier&&<p className="visible-identifier">Visible plate: <strong>{active.deviceIdentifier}</strong><small>Manually transcribed · association unverified</small></p>}
        <section className="linked-register"><span className="eyebrow">Linked register entry</span>{linked(active.id)?<><h3>{linked(active.id)!.name}</h3><small>{linked(active.id)!.id} · Manually confirmed link</small><p>Function: {linked(active.id)!.description||'No function description supplied.'}</p><p>Register location: {linked(active.id)!.location||'Not supplied'}</p><small>Source: {register.source} · User supplied; not engineering-verified</small></>:<p>No register entry linked yet.</p>}<button className="secondary-button" onClick={()=>{setReviewId(register.rows.find(row=>register.decisions[row.id]?.target===active.id)?.id);setMatchingOpen(true);setActiveId(null);}}>Review matches</button></section>
        <button className="primary-button take-there" disabled={!ready||navigating} onClick={()=>void goTo(active.id)}>{navigating?'Moving to viewpoint…':'Take me there'}</button>
        <dl className="equipment-facts"><div><dt>System category</dt><dd>{active.category}{!teamScene && <small>Demo classification</small>}</dd></div><div><dt>Location / floor</dt><dd>{active.location}</dd></div><div><dt>Equipment function</dt><dd>{active.function}</dd></div></dl>
        <section className="inspection-section"><div className="section-title"><h3>Inspection review</h3><span className={`status-pill ${record.status}`}>{statusText[record.status]}</span></div><p className="muted">Demo review checklist · not a maintenance procedure</p><div className="checklist">{checklist.map((text,index)=><label key={text}><input type="checkbox" checked={record.checklist[index]??false} onChange={e=>updateRecord(active.id,{checklist:record.checklist.map((value,i)=>i===index?e.target.checked:value)})}/><span>{text}</span></label>)}</div>
          <div className="outcomes"><button className={`checked ${record.status==='checked'?'chosen':''}`} aria-pressed={record.status==='checked'} onClick={()=>updateRecord(active.id,{status:'checked'})}>✓ Checked</button><button className={`needs_attention ${record.status==='needs_attention'?'chosen':''}`} aria-pressed={record.status==='needs_attention'} onClick={()=>updateRecord(active.id,{status:'needs_attention'})}>! Needs attention</button></div>
          <label className="note-label" htmlFor="local-note">Local note <span>{record.note.length}/1000</span></label><textarea id="local-note" placeholder="Record a question or observation for this demo…" maxLength={1000} value={record.note} onChange={e=>updateRecord(active.id,{note:e.target.value})}/><p className={`save-state ${storageError?'save-error':''}`} role="status">{saveMessage}</p>
        </section>
        <details><summary>Safety notes</summary>{active.safetyNotes.map(text=><p key={text}>{text}</p>)}</details><details><summary>Maintenance information</summary><p>No verified maintenance records, dates, service intervals, or procedures supplied.</p></details><details><summary>Related documents <span>0</span></summary><ul className="document-placeholders"><li>Equipment manual — not supplied</li><li>Site safety guidance — not supplied</li><li>Maintenance record — not supplied</li></ul><p>Demo placeholders. No documents are linked.</p></details>
      </div><footer className="drawer-footer"><button disabled={navigating} onClick={()=>step(-1)}>Previous</button><span>{activeIndex+1} / {equipment.length}</span><button disabled={navigating} onClick={()=>step(1)}>Next device</button></footer>
    </aside>}
    <footer className="inspection-bar glass"><div className="progress-copy"><span className="eyebrow">{inspection?'INSPECTION IN PROGRESS':'VIRTUAL INSPECTION'}</span><strong>{summary.inspected} of {summary.total} devices inspected</strong><span className={storageError?'save-error':'muted'}>{saveMessage}</span></div><div className="progress-track"><progress max={summary.total || 1} value={summary.inspected} aria-label="Inspection progress"/><span>{summary.percentage}%</span></div><div className="inspection-actions">{!inspection?<button className="primary-button" disabled={!ready||!equipment.length} onClick={startInspection}>{summary.inspected?'Resume inspection':'Start Inspection'}</button>:<><button className="secondary-button" onClick={()=>{setSummaryOpen(true);setActiveId(null);}}>View summary</button>{summary.inspected<equipment.length&&<button className="primary-button" disabled={navigating} onClick={()=>step(1)}>Next device</button>}</>}{!inspection&&summary.inspected>0&&<button className="summary-link" onClick={()=>{setSummaryOpen(true);setActiveId(null);}}>Summary</button>}</div></footer>
    {summaryOpen&&<section className="summary-sheet glass" aria-label="Inspection summary"><div className="drawer-heading"><span className="eyebrow">LOCAL INSPECTION REPORT</span><button className="icon-button" aria-label="Close inspection summary" onClick={()=>setSummaryOpen(false)}>×</button></div><h2>{summary.percentage===100?'Review complete.':'Your review so far.'}</h2><p>Training outcomes for this browser only.</p><div className="summary-stats"><div><strong>{summary.total}</strong><span>Total devices</span></div><div className="checked"><strong>{summary.checked}</strong><span>Checked</span></div><div className="needs_attention"><strong>{summary.attention}</strong><span>Needs attention</span></div><div><strong>{summary.notes}</strong><span>Notes added</span></div></div><div className="completion"><strong>{summary.percentage}%</strong><span>Completion</span></div><ul className="summary-items">{equipment.map(item=><li key={item.id}><button onClick={()=>select(item.id,true)}>{teamScene ? item.deviceIdentifier : item.id} · {item.name}</button><span className={`status-text ${records[item.id]?.status??'not_checked'}`}>{statusText[records[item.id]?.status??'not_checked']}</span>{records[item.id]?.note&&<p>{records[item.id]?.note}</p>}</li>)}</ul><p className="save-state">{saveMessage}</p><p className="muted">No machinery or sensors are connected. Nothing has been submitted to a maintenance system.</p></section>}
    {(notice||state.notice)&&<div className="plant-notice" role="alert">{notice||state.notice}<button aria-label="Dismiss notice" onClick={()=>{setNotice('');tour.current?.dismissNotice();}}>×</button></div>}
    {!ready&&<div className="plant-loading" role="status"><span className="brand-mark">Ei</span><h2>{state.phase==='error'?'Scene unavailable':teamScene ? 'Opening your Team scene' : 'Opening the real plant'}</h2><p>{state.phase==='error'?'The authorized scene could not load. No substitute scene is shown.':'Loading the selected Realsee scene through Five SDK…'}</p>{state.phase==='error'&&<button className="primary-button" onClick={()=>tour.current?.retry()}>Retry scene</button>}</div>}
    <span className="sr-only" role="status">{ready?`Ready. ${state.mode} view.`:state.message}</span>
  </main>;
}
