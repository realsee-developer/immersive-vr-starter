import { teamScene } from '../../../../../src/lib/showcase-scene.ts';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { anonMode, assetCategories, createTour, initialTourState, isVegetation, tagVisible, type AssetCategory, type AssetTag, type Tour, type TourState } from '../../experience';

function readPreference(key: string) { try { return localStorage.getItem('showcase.park-facilities.' + key); } catch { return null; } }
function savePreference(key: string, value: string) { try { localStorage.setItem('showcase.park-facilities.' + key, value); } catch { /* The views remain usable when storage is unavailable. */ } }

type Skin = 'ops' | 'trail' | 'audit' | 'bushcare' | 'quiz';
const skins: { id: Skin; label: string; hint: string }[] = [
  { id: 'ops', label: 'Ranger Ops', hint: 'Field inspection' },
  { id: 'trail', label: 'Visitor Trail', hint: 'Public guide' },
  { id: 'audit', label: anonMode ? 'Asset Audit' : 'Council Audit', hint: 'Asset register' },
  { id: 'bushcare', label: 'Bushcare', hint: 'Volunteers' },
  { id: 'quiz', label: 'Safety Quiz', hint: 'Trail ready?' },
];
const subtitles: Record<Skin, string> = {
  ops: 'Field operations · VR inspection',
  trail: anonMode ? 'Public trail guide' : 'Mudgeeraba · Gold Coast hinterland',
  audit: 'Asset register · VR survey',
  bushcare: anonMode ? 'Bushcare field notes' : 'Bushcare field notes · NaturallyGC',
  quiz: 'Trail safety check',
};
const PARK_NAME = teamScene?.name ?? (anonMode ? 'Regional Park' : 'Hinterland Regional Park');
const cleanTitle = (title: string) => title.replace(/\s*\d{9,10}:?/u, '').trim() || title;
const catOf = (id: AssetCategory) => assetCategories.find((c) => c.id === id)!;
const severityRank = (t: AssetTag) => (t.issue === 'safety' ? 0 : t.issue === 'maintenance' ? 1 : 2);

function Icon({ category, size = 16 }: { category: AssetCategory; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={catOf(category).icon} /></svg>;
}
function IssueBadge({ tag, long }: { tag: AssetTag; long?: boolean }) {
  if (!tag.issue) return null;
  return <em className={`issue-badge issue-${tag.issue}`}>{tag.issue === 'safety' ? (long ? 'Safety issue' : 'Safety') : (long ? 'Maintenance' : 'Maint.')}</em>;
}

export function App() {
  const host = useRef<HTMLDivElement>(null);
  const tour = useRef<Tour | null>(null);
  const [state, setState] = useState(initialTourState);
  const [skin, setSkin] = useState<Skin>(() => {
    const saved = readPreference('skin') as Skin | null;
    return saved && skins.some((s) => s.id === saved) ? saved : 'ops';
  });
  const [checked, setChecked] = useState<string[]>([]);
  const [menuOpen, setMenuOpen] = useState<boolean>(() => {
    const saved = readPreference('menu');
    if (saved) return saved === 'open';
    return window.innerWidth >= 1180;
  });
  useEffect(() => { savePreference('menu', menuOpen ? 'open' : 'closed'); }, [menuOpen]);
  useEffect(() => {
    if (!host.current) return;
    const instance = createTour(host.current, setState);
    tour.current = instance;
    return () => { instance.dispose(); tour.current = null; };
  }, []);
  useEffect(() => { savePreference('skin', skin); }, [skin]);
  useEffect(() => { if (anonMode) document.title = PARK_NAME + ' · VR asset views'; }, []);

  const t = tour.current;
  const team = state.phase === 'ready';
  const selected = state.tags.find((x) => x.id === state.selectedTagId) || null;
  const toggleChecked = (id: string) => setChecked((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  return (
    <main className={`tour skin-${skin}${team ? (menuOpen ? ' has-menu menu-open' : ' has-menu menu-closed') : ''}`} aria-label="Immersive VR tour">
      <div ref={host} className="scene" role="region" aria-label="VR scene" aria-busy={state.phase === 'loading'} tabIndex={0} aria-keyshortcuts="F" />
      <div className="tour-shade" aria-hidden="true" />
      {state.phase !== 'ready' && <div className="scene-loading" role="status">
        <div className="loading-brand">
          {!teamScene && <img src={import.meta.env.BASE_URL + 'kybos-logo.png'} alt="" aria-hidden="true" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
          <strong>{PARK_NAME}</strong>
          {!teamScene && <span>3D tour captured by KYBOS</span>}
        </div>
        <span className="loading-mark" aria-hidden="true">◌</span><p>{state.message}</p>{state.phase === 'error' && <button className="glass-button" onClick={() => t?.retry()}>Try again</button>}</div>}
      {state.notice && <div className="tour-notice" role="alert"><span>{state.notice}</span><button aria-label="Dismiss message" onClick={() => t?.dismissNotice()}>×</button></div>}

      {team && <SideMenu state={state} tour={t} skin={skin} setSkin={setSkin} selected={selected} open={menuOpen} setOpen={setMenuOpen} checked={checked} />}
      {team && state.tagsError && <div className="tour-notice" role="alert"><span>{state.tagsError}</span></div>}
      {team && skin === 'ops' && <OpsSkin state={state} tour={t} selected={selected} checked={checked} toggleChecked={toggleChecked} />}
      {team && skin === 'trail' && <TrailSkin state={state} tour={t} selected={selected} />}
      {team && skin === 'audit' && <AuditSkin state={state} tour={t} selected={selected} checked={checked} />}
      {team && skin === 'bushcare' && <BushcareSkin state={state} tour={t} selected={selected} />}
      {team && skin === 'quiz' && <QuizSkin state={state} tour={t} selected={selected} />}

      <footer className="tour-footer">
        <div className="tour-controls" role="group" aria-label="Tour controls">
          <button onClick={() => void t?.changeMode()} disabled={state.phase !== 'ready'} aria-label={state.mode === 'Panorama' ? 'Switch to 3D model view' : 'Switch to panorama view'}><span aria-hidden="true">{state.mode === 'Panorama' ? '◇' : '◎'}</span>{state.mode === 'Panorama' ? '3D Model' : 'Panorama'}</button>
        </div>
        <button className="glass-button fullscreen-button" onClick={() => void t?.toggleFullscreen()} aria-label="Toggle fullscreen"><span aria-hidden="true">⛶</span></button>
      </footer>
      <span className="sr-only" role="status" aria-live="polite">{state.phase === 'ready' ? `Ready. ${state.mode} view.` : ''}</span>

    </main>
  );
}

type SkinProps = { state: TourState; tour: Tour | null; selected: AssetTag | null };

/* ---------------- Vertical side menu (shared by all skins) ---------------- */
const skinIcons: Record<Skin, string> = {
  ops: 'M12 3l7 3v5c0 5-3 8.5-7 10-4-1.5-7-5-7-10V6zM9 12l2 2 4-4',
  trail: 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14',
  audit: 'M4 5h16M4 10h16M4 15h10M4 20h7M17 15l2 2 3-3',
  bushcare: 'M5 19C5 11 11 5 19 5c0 8-6 14-14 14zM5 19l7-7',
  quiz: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17h.01',
};
function SvgIcon({ d, size = 18 }: { d: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
}
type Group = { key: string; label: string; color: string; icon: ReactNode; items: AssetTag[]; category?: AssetCategory };

function SideMenu({ state, tour, skin, setSkin, selected, open, setOpen, checked }: SkinProps & { skin: Skin; setSkin: (s: Skin) => void; open: boolean; setOpen: (v: boolean) => void; checked: string[] }) {
  const [expanded, setExpanded] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();
  const match = (x: AssetTag) => !query || `${x.title} ${x.description} ${x.assetId}`.toLowerCase().includes(query);
  const byTitle = (a: AssetTag, b: AssetTag) => severityRank(a) - severityRank(b) || cleanTitle(a.title).localeCompare(cleanTitle(b.title));
  const catGroups: Group[] = assetCategories.map((c) => ({ key: c.id, category: c.id, label: c.label, color: c.color, icon: <Icon category={c.id} size={15} />, items: state.tags.filter((x) => x.category === c.id).sort(byTitle) })).filter((g) => g.items.length);
  const statusGroups: Group[] = [
    { key: 'st-safety', label: 'Safety issues', color: '#ef4444', icon: <b className="menu-sev">!</b>, items: state.tags.filter((x) => x.issue === 'safety').sort(byTitle) },
    { key: 'st-maint', label: 'Maintenance', color: '#f97316', icon: <SvgIcon d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z" size={15} />, items: state.tags.filter((x) => x.issue === 'maintenance').sort(byTitle) },
    { key: 'st-ids', label: 'With asset ID', color: '#38bdf8', icon: <SvgIcon d="M4 7V5h3M17 5h3v2M20 17v2h-3M7 19H4v-2M8 9v6M11 9v6M14 9v6M17 9v6" size={15} />, items: state.tags.filter((x) => x.assetId).sort(byTitle) },
  ].filter((g) => g.items.length);
  const isOpen = (k: string) => query ? true : expanded.includes(k);
  const toggle = (k: string) => setExpanded((e) => (e.includes(k) ? e.filter((x) => x !== k) : [...e, k]));
  const openGroup = (k: string) => { setOpen(true); setExpanded((e) => (e.includes(k) ? e : [...e, k])); };
  const quiz = skin === 'quiz';
  const totalHits = query ? state.tags.filter(match).length : state.tags.length;

  const renderGroup = (g: Group) => {
    const items = g.items.filter(match);
    if (query && !items.length) return null;
    const issues = g.items.filter((x) => x.issue).length;
    const off = g.category ? state.hiddenCategories.includes(g.category) : false;
    const exp = isOpen(g.key);
    return <li key={g.key} className={`menu-group${exp ? ' is-open' : ''}${off ? ' is-off' : ''}`} style={{ ['--c' as string]: g.color }}>
      <div className="menu-group-head">
        <button className="menu-group-toggle" aria-expanded={exp} onClick={() => toggle(g.key)}>
          <span className="menu-group-icon">{g.icon}</span>
          <span className="menu-group-label">{g.label}</span>
          {g.category && issues > 0 && <em className="menu-issue-count" title={`${issues} with issues`}>{issues}</em>}
          <small>{query ? `${items.length}/${g.items.length}` : g.items.length}</small>
          <span className="menu-chevron" aria-hidden="true"><SvgIcon size={14} d="M9 6l6 6-6 6" /></span>
        </button>
        {g.category && <button className="menu-eye" aria-pressed={!off} aria-label={`${off ? 'Show' : 'Hide'} ${g.label} in the scene`} title={off ? 'Hidden in scene' : 'Shown in scene'} onClick={() => tour?.toggleCategory(g.category!)}>
          <SvgIcon size={14} d={off ? 'M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A10 10 0 0 1 12 5c5 0 9 4.5 10 7a13 13 0 0 1-3 4.1M6.2 6.2A13 13 0 0 0 2 12c1 2.5 5 7 10 7a10 10 0 0 0 4.2-.9' : 'M2 12c1-2.5 5-7 10-7s9 4.5 10 7c-1 2.5-5 7-10 7S3 14.5 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'} />
        </button>}
      </div>
      {exp && <ul className="menu-items">
        {items.map((x) => <li key={x.id}><button className={x.id === selected?.id ? 'is-active' : ''} onClick={() => tour?.selectTag(x.id)}>
          <i className={`menu-dot sev-${x.issue || 'ok'}`} style={!x.issue ? { background: catOf(x.category).color } : undefined} />
          <span className="menu-item-text"><b>{cleanTitle(x.title)}</b><small>{[x.assetId && `ID ${x.assetId}`, x.issueText || x.observation || (!x.assetId ? catOf(x.category).short : '')].filter(Boolean).join(' · ')}</small></span>
          {checked.includes(x.id) && <em className="menu-check" title="Checked">✓</em>}
        </button></li>)}
      </ul>}
    </li>;
  };

  return <nav className={`side-menu${open ? ' is-open' : ' is-collapsed'}`} aria-label="Park menu">
    <div className="side-menu-head">
      {!teamScene && <img className="side-menu-logo" src={import.meta.env.BASE_URL + 'kybos-logo.png'} alt="KYBOS Construction 3D Capture" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />}
      {open && <div className="side-menu-title"><strong>{PARK_NAME}</strong><span>{subtitles[skin]}</span></div>}
      <button className="side-menu-collapse" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? 'Collapse menu' : 'Expand menu'} title={open ? 'Collapse menu' : 'Expand menu'}>
        <SvgIcon size={16} d={open ? 'M15 6l-6 6 6 6' : 'M4 6h16M4 12h16M4 18h16'} />
      </button>
    </div>

    <div className="side-menu-body">
      <section className="menu-section" aria-label="Views">
        {open && <h3>Views</h3>}
        <ul className="menu-skins">
          {skins.map((s) => <li key={s.id}><button aria-pressed={skin === s.id} onClick={() => setSkin(s.id)} title={open ? undefined : `${s.label} · ${s.hint}`}>
            <span className="menu-skin-icon"><SvgIcon d={skinIcons[s.id]} /></span>
            {open && <span className="menu-skin-text"><b>{s.label}</b><small>{s.hint}</small></span>}
          </button></li>)}
        </ul>
      </section>

      {quiz ? (open && <p className="menu-note">Asset lists are hidden during the quiz so the answers stay a surprise.</p>) : open ? <>
        <section className="menu-section" aria-label="Assets by category">
          <div className="menu-section-head"><h3>Assets</h3><small>{totalHits} tags</small></div>
          <input className="menu-search" type="search" placeholder="Search name, asset ID or note" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search assets" />
          <ul className="menu-groups">{catGroups.map(renderGroup)}</ul>
          {query && totalHits === 0 && <p className="menu-note">No tags match “{q}”.</p>}
        </section>
        <section className="menu-section" aria-label="By status">
          <div className="menu-section-head"><h3>By status</h3></div>
          <ul className="menu-groups">{statusGroups.map(renderGroup)}</ul>
        </section>
      </> : <ul className="menu-rail-cats" aria-label="Asset categories">
        {catGroups.map((g) => <li key={g.key}><button style={{ ['--c' as string]: g.color }} onClick={() => openGroup(g.key)} title={`${g.label} · ${g.items.length}`} aria-label={`${g.label}, ${g.items.length} tags`}>
          {g.icon}<small>{g.items.length}</small>
        </button></li>)}
      </ul>}
    </div>

    {open && <div className="side-menu-foot"><span className="live-dot" aria-hidden="true" />{state.tags.length} live tags · Demo checks and notes stay in this page</div>}
  </nav>;
}

function CategoryChips({ state, tour, dark }: { state: TourState; tour: Tour | null; dark?: boolean }) {
  return <div className={`cat-chips${dark ? ' dark' : ''}`}>
    {assetCategories.map((c) => {
      const n = state.tags.filter((x) => x.category === c.id).length;
      if (!n) return null;
      const off = state.hiddenCategories.includes(c.id);
      return <button key={c.id} aria-pressed={!off} onClick={() => tour?.toggleCategory(c.id)} style={{ ['--c' as string]: c.color }}>
        <Icon category={c.id} size={14} /><span>{c.short}</span><small>{n}</small>
      </button>;
    })}
  </div>;
}

/* ---------------- Skin 1: Ranger Ops (field inspection) ---------------- */
function OpsSkin({ state, tour, selected, checked, toggleChecked }: SkinProps & { checked: string[]; toggleChecked: (id: string) => void }) {
  const route = useMemo(() => state.tags.filter((x) => teamScene ? x.view !== null : !!x.issue).sort((a, b) => severityRank(a) - severityRank(b)), [state.tags]);
  const step = selected ? route.findIndex((x) => x.id === selected.id) : -1;
  const go = (i: number) => { const x = route[(i + route.length) % route.length]; if (x) tour?.selectTag(x.id); };
  const safety = route.filter((x) => x.issue === 'safety').length;
  const done = route.filter((x) => checked.includes(x.id)).length;
  const today = new Date().toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' });
  return <>
    <aside className="ops-rail" aria-label="Field inspection">
      <div className="ops-rail-head"><span>Field inspection</span><small>{today}</small></div>
      <div className="ops-kpis">
        <div className="kpi kpi-safety"><b>{safety}</b><span>Safety</span></div>
        <div className="kpi kpi-maint"><b>{route.filter(x => x.issue === 'maintenance').length}</b><span>Maintenance</span></div>
        <div className="kpi kpi-done"><b>{done}/{route.length}</b><span>Checked</span></div>
      </div>
      <div className="ops-route">
        <div className="ops-route-head"><span>Inspection route</span><small>{route.length} stops · safety first</small></div>
        <div className="ops-progress"><i style={{ width: `${route.length ? (done / route.length) * 100 : 0}%` }} /></div>
        <ol>
          {route.map((x, i) => <li key={x.id}>
            <button className={`${x.id === selected?.id ? 'is-active' : ''} ${checked.includes(x.id) ? 'is-done' : ''}`} onClick={() => tour?.selectTag(x.id)}>
              <span className={`stop-no sev-${x.issue || 'ok'}`}>{checked.includes(x.id) ? '✓' : i + 1}</span>
              <span className="stop-text"><b>{x.title}</b><small>{x.issueText || x.description || catOf(x.category).label}</small></span>
            </button>
          </li>)}
        </ol>
        <div className="ops-route-nav">
          <button disabled={!route.length} onClick={() => go(step < 0 ? route.length - 1 : step - 1)}>‹ Prev</button>
          <span>{step >= 0 ? `Stop ${step + 1} of ${route.length}` : 'Not started'}</span>
          <button disabled={!route.length} className="primary" onClick={() => go(step + 1)}>{step < 0 ? 'Start route' : 'Next stop ›'}</button>
        </div>
      </div>
      <input className="ops-search" type="search" placeholder="Search asset ID or keyword…" value={state.query} onChange={(e) => tour?.setQuery(e.target.value)} />
      <CategoryChips state={state} tour={tour} dark />
      <label className="ops-toggle"><input type="checkbox" checked={state.issuesOnly} onChange={(e) => tour?.setIssuesOnly(e.target.checked)} /> Show issue markers only</label>
    </aside>
    {selected && <section className={`ops-ticket sev-${selected.issue || 'ok'}`} aria-label="Work order">
      <div className="ops-ticket-head">
        <span className="ops-ticket-cat" style={{ color: catOf(selected.category).color }}><Icon category={selected.category} /> {catOf(selected.category).label}</span>
        <span className="ops-ticket-id">{selected.assetId ? `SAP ${selected.assetId}` : 'No asset ID'}</span>
        <button onClick={() => tour?.closeTag()} aria-label="Close">×</button>
      </div>
      <h2>{selected.title}</h2>
      <div className="ops-ticket-grid">
        <div><small>Severity</small><b className={`sev-text-${selected.issue || 'ok'}`}>{selected.issue === 'safety' ? 'Safety · high' : selected.issue === 'maintenance' ? 'Maintenance' : 'No issue recorded'}</b></div>
        <div><small>Condition</small><b>{selected.condition || '—'}</b></div>
        <div><small>Location</small><b>{selected.view ? `Point ${selected.view.panoIndex}` : '—'}</b></div>
      </div>
      {selected.observation && <p><small>Observation</small>{selected.observation}</p>}
      {selected.issueText && <p className="ops-issue"><small>Action required</small>{selected.issueText}</p>}
      {!selected.observation && !selected.issueText && selected.description && <p>{selected.description}</p>}
      {selected.images[0] && <img src={selected.images[0]} alt="" loading="lazy" />}
      <div className="ops-ticket-actions">
        {selected.view && <button onClick={() => tour?.selectTag(selected.id)}>Go to location</button>}
        {step >= 0 && <button className={checked.includes(selected.id) ? 'done' : 'primary'} onClick={() => toggleChecked(selected.id)}>{checked.includes(selected.id) ? '✓ Checked' : 'Mark as checked'}</button>}
        {step >= 0 && <button onClick={() => go(step + 1)}>Next stop ›</button>}
      </div>
    </section>}
  </>;
}

/* ---------------- Skin 2: Visitor Trail (public guide) ---------------- */
function TrailSkin({ state, tour, selected }: SkinProps) {
  const [storyOpen, setStoryOpen] = useState(true);
  const [focus, setFocus] = useState<AssetCategory | null>(null);
  const items = focus ? state.tags.filter((x) => x.category === focus && tagVisible(x, state)) : [];
  const cautions = state.tags.filter((x) => x.issue === 'safety').length;
  return <>
    <section className={`trail-story${storyOpen ? '' : ' is-closed'}`} aria-label="About this park">
      <button className="trail-story-toggle" onClick={() => setStoryOpen((v) => !v)} aria-expanded={storyOpen}>{storyOpen ? '×' : 'Park story'}</button>
      {storyOpen && <>
        <span className="trail-eyebrow">Welcome to</span>
        {teamScene ? <h2>{PARK_NAME}</h2> : anonMode ? <h2>Regional Park</h2> : <h2>Hinterland<br />Regional Park</h2>}
        {!teamScene && <><p>{anonMode ? 'Grassland, creek and rainforest trails, looked after by the park team and local Bushcare volunteers.' : '62 hectares of grassland, creek and rainforest in Mudgeeraba, cared for by the City of Gold Coast and local Bushcare volunteers.'}</p>
        <div className="trail-bird">
          <span className="trail-bird-mark" aria-hidden="true" />
          <div><b>Look up for the Glossy Black-Cockatoo</b><small>Casuarina trees were planted here to attract this rare red-tailed cockatoo.</small></div>
        </div>
        </>}
        {cautions > 0 && <p className="trail-caution">Take care: {cautions} trip-hazard {cautions === 1 ? 'spot is' : 'spots are'} marked along the trails.</p>}
        {!teamScene && <p className="trail-credit"><img src={import.meta.env.BASE_URL + 'kybos-logo.png'} alt="" aria-hidden="true" />3D tour captured by KYBOS</p>}
      </>}
    </section>
    {focus && <div className="trail-cards" aria-label={`${catOf(focus).label} places`}>
      {items.map((x) => <button key={x.id} className={x.id === selected?.id ? 'is-active' : ''} onClick={() => tour?.selectTag(x.id)} style={{ ['--c' as string]: catOf(x.category).color }}>
        {x.images[0] ? <img src={x.images[0]} alt="" loading="lazy" /> : <span className="trail-card-icon"><Icon category={x.category} size={22} /></span>}
        <b>{x.title.replace(/\s*\d{9,10}:?/u, '')}</b>
        {x.issue === 'safety' && <small className="caution">Take care</small>}
      </button>)}
      {items.length === 0 && <p>No places in this view.</p>}
    </div>}
    <nav className="trail-dock" aria-label="Explore by theme">
      <span>Explore</span>
      {assetCategories.map((c) => {
        const n = state.tags.filter((x) => x.category === c.id).length;
        if (!n || c.id === 'other') return null;
        return <button key={c.id} aria-pressed={focus === c.id} onClick={() => setFocus(focus === c.id ? null : c.id)} style={{ ['--c' as string]: c.color }}>
          <Icon category={c.id} size={18} /><span>{c.short}</span>
        </button>;
      })}
    </nav>
    {selected && <aside className="trail-sheet" aria-label="Place details">
      <button className="trail-sheet-close" onClick={() => tour?.closeTag()} aria-label="Close">×</button>
      {selected.images[0] && <img src={selected.images[0]} alt="" loading="lazy" />}
      <span className="trail-eyebrow" style={{ color: catOf(selected.category).color }}>{catOf(selected.category).label}</span>
      <h2>{selected.title.replace(/\s*\d{9,10}:?/u, '')}</h2>
      {selected.issue === 'safety' && <p className="trail-caution">Take care here: {selected.issueText || selected.description || 'uneven ground reported.'}</p>}
      {selected.issue !== 'safety' && selected.contentType !== 'Text' && selected.description && <p>{selected.description}</p>}
      {selected.issue !== 'safety' && selected.contentType === 'Text' && <p className="muted">{selected.observation ? `Condition: ${selected.observation}` : selected.description || 'A point of interest along the trail.'}</p>}
      <div className="trail-sheet-actions">
        {selected.view && <button onClick={() => tour?.selectTag(selected.id)}>Take me there</button>}
        {selected.link && <a href={selected.link} target="_blank" rel="noreferrer">Learn more ↗</a>}
      </div>
    </aside>}
  </>;
}

/* ---------------- Skin 3: Council Audit (asset register) ---------------- */
function AuditSkin({ state, tour, selected, checked }: SkinProps & { checked: string[] }) {
  const [copied, setCopied] = useState(false);
  const rows = state.tags.filter((x) => tagVisible(x, state)).sort((a, b) => severityRank(a) - severityRank(b) || a.title.localeCompare(b.title));
  const withId = state.tags.filter((x) => x.assetId).length;
  const ids = new Set(state.tags.map((x) => x.assetId).filter(Boolean)).size;
  const issues = state.tags.filter((x) => x.issue).length;
  const safety = state.tags.filter((x) => x.issue === 'safety').length;
  const copy = async (x: AssetTag) => {
    const record = [`Asset: ${x.title}`, `Asset ID: ${x.assetId || '-'}`, `Category: ${catOf(x.category).label}`, `Condition: ${x.condition || '-'}`, `Issue: ${x.issueText || (x.issue ? x.description : 'None recorded')}`, `VR point: ${x.view?.panoIndex ?? '-'}`].join('\n');
    try { await navigator.clipboard.writeText(record); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* clipboard unavailable */ }
  };
  return <>
    <section className="audit-panel" aria-label="Asset register">
      <div className="audit-head"><h2>Asset register</h2><small>{teamScene ? 'Team scene · live tags' : 'Survey: KYBOS 3D capture · live tags'}</small></div>
      <div className="audit-kpis">
        <div><b>{state.tags.length}</b><span>Tags</span></div>
        <div><b>{ids}</b><span>Asset IDs<br /><i>{withId} tags</i></span></div>
        <div className="warn"><b>{issues}</b><span>Open issues</span></div>
        <div className="crit"><b>{safety}</b><span>Safety</span></div>
      </div>
      <div className="audit-bars">
        {assetCategories.map((c) => {
          const all = state.tags.filter((x) => x.category === c.id);
          if (!all.length) return null;
          const bad = all.filter((x) => x.issue).length;
          const off = state.hiddenCategories.includes(c.id);
          return <button key={c.id} className={off ? 'is-off' : ''} onClick={() => tour?.toggleCategory(c.id)} aria-pressed={!off}>
            <span className="audit-bar-label"><i style={{ background: c.color }} />{c.short}</span>
            <span className="audit-bar"><i style={{ width: `${((all.length - bad) / all.length) * 100}%`, background: c.color }} /><i className="bad" style={{ width: `${(bad / all.length) * 100}%` }} /></span>
            <small>{bad}/{all.length}</small>
          </button>;
        })}
      </div>
      <div className="audit-tools">
        <input type="search" placeholder="Filter by ID, asset or issue" value={state.query} onChange={(e) => tour?.setQuery(e.target.value)} />
        <label><input type="checkbox" checked={state.issuesOnly} onChange={(e) => tour?.setIssuesOnly(e.target.checked)} /> Issues</label>
      </div>
      <div className="audit-table" role="table">
        <div className="audit-row audit-row-head" role="row"><span>ID</span><span>Asset</span><span>Status</span></div>
        {rows.map((x) => <button key={x.id} role="row" className={`audit-row${x.id === selected?.id ? ' is-active' : ''}`} onClick={() => tour?.selectTag(x.id)}>
          <span className="mono">{x.assetId ? x.assetId.slice(-6) : '—'}</span>
          <span className="audit-asset"><i style={{ background: catOf(x.category).color }} />{x.title.replace(/\s*\d{9,10}:?/u, '') || x.title}</span>
          <span>{x.issue ? <IssueBadge tag={x} /> : <em className="ok-badge">{teamScene ? 'No issue recorded' : 'OK'}</em>}{checked.includes(x.id) && <em className="chk">✓</em>}</span>
        </button>)}
      </div>
    </section>
    {selected && <aside className="audit-record" aria-label="Asset record">
      <div className="audit-record-head"><span>Asset record</span><button onClick={() => tour?.closeTag()} aria-label="Close">×</button></div>
      <h2>{selected.title}</h2>
      <dl>
        <Field k="Asset ID">{selected.assetId ? <span className="mono">{selected.assetId}</span> : 'Not recorded'}</Field>
        <Field k="Category"><span className="dot" style={{ background: catOf(selected.category).color }} />{catOf(selected.category).label}</Field>
        <Field k="Tag type">{selected.contentType}</Field>
        <Field k="Condition">{selected.condition || '—'}</Field>
        <Field k="Issue">{selected.issue ? <><IssueBadge tag={selected} long /> {selected.issueText}</> : 'None recorded'}</Field>
        <Field k="VR point">{selected.view ? `#${selected.view.panoIndex}` : '—'}</Field>
      </dl>
      {selected.images[0] && <img src={selected.images[0]} alt="" loading="lazy" />}
      {selected.description && !selected.issueText && <p>{selected.description}</p>}
      <div className="audit-record-actions">
        {selected.view && <button onClick={() => tour?.selectTag(selected.id)}>Locate in VR</button>}
        <button onClick={() => void copy(selected)}>{copied ? 'Copied' : 'Copy record'}</button>
      </div>
    </aside>}
  </>;
}
function Field({ k, children }: { k: string; children: ReactNode }) {
  return <><dt>{k}</dt><dd>{children}</dd></>;
}

/* ---------------- Skin 4: Bushcare (volunteer restoration field notes) ---------------- */
const LOG_TYPES = ['Weeds spotted', 'Wildlife seen', 'Planting needed', 'Erosion'] as const;
type LogEntry = { id: string; title: string; type: string; at: string };

// Hinterland Regional Park Bushcare meets on the first Saturday of each month, February to December, 8am–10am.
function nextWorkingBee(now = new Date()): Date | null {
  for (let i = 0; i < 14; i += 1) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1, 8);
    if (d.getMonth() === 0) continue;
    while (d.getDay() !== 6) d.setDate(d.getDate() + 1);
    const end = new Date(d); end.setHours(10);
    if (end >= now) return d;
  }
  return null;
}

function BushcareSkin({ state, tour, selected }: SkinProps) {
  const [tab, setTab] = useState<'restore' | 'watch' | 'habitat'>('restore');
  const [log, setLog] = useState<LogEntry[]>([]);
  const [copied, setCopied] = useState(false);
  const restore = state.tags.filter((x) => x.category === 'ecology');
  const watch = state.tags.filter((x) => x.category !== 'ecology' && isVegetation(x));
  const list = tab === 'restore' ? restore : watch;
  const bee = useMemo(() => nextWorkingBee(), []);
  const hasLog = (id: string, type: string) => log.some((e) => e.id === id && e.type === type);
  const toggleLog = (type: string) => {
    if (!selected) return;
    setLog((l) => (hasLog(selected.id, type)
      ? l.filter((e) => !(e.id === selected.id && e.type === type))
      : [...l, { id: selected.id, title: selected.title, type, at: new Date().toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit' }) }]));
  };
  const copyLog = async () => {
    const csv = ['time,location,observation', ...log.map((e) => `${e.at},"${e.title.replace(/"/g, '""')}",${e.type}`)].join('\n');
    try { await navigator.clipboard.writeText(csv); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* clipboard blocked */ }
  };
  return <>
    <section className="bush-panel" aria-label="Bushcare field notes">
      <header>
        <span className="bush-eyebrow">Bushcare field notes</span>
        <h2>Restoring the bush, one patch at a time</h2>
      </header>
      {!teamScene && bee && <div className="bush-bee">
        <div className="bush-date"><b>{bee.getDate()}</b><small>{bee.toLocaleDateString('en-AU', { month: 'short' })}</small></div>
        <div><b>Example working bee</b><small>{anonMode ? 'Saturday 8–10am' : 'Saturday 8–10am · Hardys Road, Mudgeeraba'}</small><small>Example schedule · confirm with organizer</small></div>
      </div>}
      {!anonMode && <div className="bush-stats">
        <div><b>70,000+</b><small>native plants put in by the group</small></div>
        <div><b>158+</b><small>bird species recorded in the park</small></div>
      </div>}
      <div className="bush-tabs" role="tablist" aria-label="Field note views">
        <button role="tab" aria-selected={tab === 'restore'} onClick={() => setTab('restore')}>Restoration <small>{restore.length}</small></button>
        <button role="tab" aria-selected={tab === 'watch'} onClick={() => setTab('watch')}>Vegetation watch <small>{watch.length}</small></button>
        {!teamScene && <button role="tab" aria-selected={tab === 'habitat'} onClick={() => setTab('habitat')}>Habitat</button>}
      </div>
      {tab !== 'habitat' ? <ol className="bush-list">
        {list.map((x) => {
          const n = log.filter((e) => e.id === x.id).length;
          return <li key={x.id}><button className={x.id === selected?.id ? 'is-active' : ''} onClick={() => tour?.selectTag(x.id)}>
            <span className="bush-leaf" aria-hidden="true"><Icon category={x.category} size={14} /></span>
            <span><b>{cleanTitle(x.title)}</b><small>{x.issueText || x.observation || x.description || catOf(x.category).label}</small></span>
            {n > 0 && <em>{n} logged</em>}
          </button></li>;
        })}
        {list.length === 0 && <li className="bush-empty">Nothing tagged here yet. Add a tag in the VR editor with words like “weeds” or “vegetation”.</li>}
      </ol> : <div className="bush-habitat">
        <article><span className="bush-bird" aria-hidden="true" /><div><b>Glossy Black-Cockatoo</b><small>Feeds almost only on Casuarina cones. Look for red tail panels and chewed cones under the trees.</small></div></article>
        <article><span className="bush-fly" aria-hidden="true" /><div><b>Richmond Birdwing butterfly</b><small>An endangered butterfly also recorded in the park.</small></div></article>
        <article><span className="bush-creek" aria-hidden="true" /><div><b>Creek banks</b><small>{anonMode ? 'Creeks border the park. Repairing riparian vegetation is a key Bushcare goal.' : 'Mudgeeraba and Bonogin creeks border the park. Repairing riparian vegetation is a key Bushcare goal.'}</small></div></article>
      </div>}
      <footer className="bush-foot">
        <span>Today’s log · <b>{log.length}</b> {log.length === 1 ? 'entry' : 'entries'}</span>
        <button disabled={!log.length} onClick={() => void copyLog()}>{copied ? 'Copied' : 'Copy as CSV'}</button>
      </footer>
    </section>
    {selected && <aside className="bush-card" aria-label="Field log">
      <button className="bush-close" onClick={() => tour?.closeTag()} aria-label="Close">×</button>
      {selected.images[0] && <img src={selected.images[0]} alt="" loading="lazy" />}
      <span className="bush-eyebrow">{catOf(selected.category).label}</span>
      <h3>{cleanTitle(selected.title)}</h3>
      {(selected.issueText || selected.observation || selected.description) && <p>{selected.issueText || selected.observation || selected.description}</p>}
      <span className="bush-label">Log an observation</span>
      <div className="bush-chips">
        {LOG_TYPES.map((type) => <button key={type} aria-pressed={hasLog(selected.id, type)} onClick={() => toggleLog(type)}>{type}</button>)}
      </div>
      {selected.view && <button className="bush-go" onClick={() => tour?.selectTag(selected.id)}>Go to this patch</button>}
    </aside>}
  </>;
}

/* ---------------- Skin 5: Safety Quiz (built from real survey tags) ---------------- */
type Verdict = 'safety' | 'maintenance' | 'ok';
const VERDICTS: { id: Verdict; label: string; hint: string }[] = [
  { id: 'safety', label: 'Hazard', hint: 'Watch your step here' },
  { id: 'maintenance', label: 'Needs repair', hint: 'Wear or damage is recorded' },
  { id: 'ok', label: 'All good', hint: 'Nothing to report' },
];
function seeded(seed: number) {
  let a = seed;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function buildRounds(tags: AssetTag[], seed: number): AssetTag[] {
  const seen = new Set<string>();
  const pool = tags.filter((t) => {
    if (teamScene && !t.issue && !t.condition) return false;
    if (!t.view || !['signs', 'trails', 'benches', 'ecology'].includes(t.category)) return false;
    const key = cleanTitle(t.title).toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key); return true;
  });
  const rand = seeded(seed);
  const shuffle = <T,>(arr: T[]) => arr.map((v) => [rand(), v] as const).sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  const pick = (v: Verdict, n: number) => shuffle(pool.filter((t) => (t.issue || 'ok') === v)).slice(0, n);
  return shuffle([...pick('safety', 3), ...pick('maintenance', 3), ...pick('ok', 2)]);
}

function QuizSkin({ state, tour }: SkinProps) {
  const [seed, setSeed] = useState(() => Date.now() % 100000);
  const rounds = useMemo(() => buildRounds(state.tags, seed), [state.tags, seed]);
  const [phase, setPhase] = useState<'intro' | 'play' | 'done'>('intro');
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<Verdict | null>(null);
  const [answers, setAnswers] = useState<boolean[]>([]);
  const round = rounds[idx];
  const truth: Verdict = round ? (round.issue || 'ok') : 'ok';

  useEffect(() => {
    const main = document.querySelector('main.tour');
    main?.classList.toggle('quiz-revealed', picked !== null);
    return () => main?.classList.remove('quiz-revealed');
  }, [picked]);
  useEffect(() => () => tour?.closeTag(), [tour]);

  const go = (i: number) => { setIdx(i); setPicked(null); const r = rounds[i]; if (r) tour?.selectTag(r.id); };
  const start = () => { setAnswers([]); setPhase('play'); go(0); };
  const choose = (v: Verdict) => { if (picked) return; setPicked(v); setAnswers((a) => [...a, v === truth]); };
  const next = () => { if (idx + 1 < rounds.length) go(idx + 1); else { setPhase('done'); setPicked(null); tour?.closeTag(); } };
  const score = answers.filter(Boolean).length;
  const hazards = state.tags.filter((x) => x.issue === 'safety');

  if (rounds.length === 0) return <section className="quiz-card quiz-center"><h2>Not enough tagged spots yet</h2><p>Add a few more tags in the VR editor to build the quiz.</p></section>;

  return <>
    {phase === 'intro' && <section className="quiz-card quiz-center" aria-label="Safety quiz">
      <span className="quiz-sign" aria-hidden="true"><b>!</b></span>
      <span className="quiz-eyebrow">Trail safety check</span>
      <h2>Can you spot the hazard?</h2>
      <p>{rounds.length} real spots from the park’s VR survey. Look around each one, then decide what the rangers found.</p>
      <div className="quiz-legend">{VERDICTS.map((v) => <span key={v.id} className={`v-${v.id}`}><b>{v.label}</b><small>{v.hint}</small></span>)}</div>
      <button className="quiz-primary" onClick={start}>Start the walk</button>
    </section>}

    {phase === 'play' && round && <section className="quiz-card quiz-bottom" aria-label={`Question ${idx + 1} of ${rounds.length}`}>
      <div className="quiz-progress" aria-hidden="true">{rounds.map((r, i) => <i key={r.id} className={i < answers.length ? (answers[i] ? 'ok' : 'bad') : i === idx ? 'now' : ''} />)}</div>
      <div className="quiz-row">
        <span className="quiz-eyebrow">Stop {idx + 1} of {rounds.length} · {catOf(round.category).short}</span>
        <button className="quiz-link" onClick={() => tour?.selectTag(round.id)}>Show me again</button>
      </div>
      <h2>{picked ? cleanTitle(round.title) : 'Look around. What did the rangers find here?'}</h2>
      <div className="quiz-options">
        {VERDICTS.map((v) => <button key={v.id} className={`v-${v.id}${picked ? (v.id === truth ? ' is-right' : v.id === picked ? ' is-wrong' : ' is-dim') : ''}`} onClick={() => choose(v.id)} disabled={!!picked}>
          <b>{v.label}</b><small>{v.hint}</small>
        </button>)}
      </div>
      {picked && <div className={`quiz-reveal ${picked === truth ? 'good' : 'miss'}`}>
        <b>{picked === truth ? 'Spot on.' : `Not quite. This one is “${VERDICTS.find((v) => v.id === truth)!.label}”.`}</b>
        <p>{round.issueText || round.observation || round.description || `Recorded in the survey as “${cleanTitle(round.title)}”.`}</p>
        <button className="quiz-primary" onClick={next}>{idx + 1 < rounds.length ? 'Next stop' : 'See my result'}</button>
      </div>}
    </section>}

    {phase === 'done' && <section className="quiz-card quiz-center" aria-label="Quiz result">
      <span className={`quiz-score${score / rounds.length >= 0.8 ? ' pass' : ''}`}><b>{score}</b>/{rounds.length}</span>
      <h2>{score / rounds.length >= 0.8 ? 'You’re trail ready.' : 'Worth another look.'}</h2>
      <p>{score / rounds.length >= 0.8 ? 'You can read the trail like a ranger. Enjoy the walk and stay on marked paths.' : 'Some spots were trickier than they looked. Review the hazards below and try again.'}</p>
      {hazards.length > 0 && <div className="quiz-hazards"><span className="quiz-eyebrow">Hazards on today’s trails</span>
        {hazards.map((h) => <button key={h.id} onClick={() => tour?.selectTag(h.id)}><span aria-hidden="true"><b>!</b></span>{cleanTitle(h.title)}<small>{h.issueText || h.description}</small></button>)}
      </div>}
      <div className="quiz-actions">
        <button className="quiz-primary" onClick={() => { setSeed((s) => s + 1); setPhase('intro'); }}>Try a new walk</button>
      </div>
    </section>}
  </>;
}
