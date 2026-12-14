import { IconCube as Box, IconDownload as Download, IconEraser as Eraser, IconLayoutGrid as Grid2X2, IconMaximize as Maximize, IconPointer as MousePointer2, IconPlayerPlay as Play, IconRotate as RotateCcw, IconRotateClockwise as RotateCw, IconRoute as Route, IconRuler as Ruler, IconScan as Scan, type Icon as PlannerIcon } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { createTour, initialTourState, tourReadyStatus, type Tour } from '../../experience';

function PlannerButton({ icon: Icon, label, pressed, disabled, onClick }: {
  icon: PlannerIcon;
  label: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <div className="planner-tool">
      <button type="button" aria-label={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
        <Icon size={19} stroke={1.75} aria-hidden="true" />
      </button>
      <span className="planner-tooltip" aria-hidden="true">{label}</span>
    </div>
  );
}

export function App() {
  const host = useRef<HTMLDivElement>(null);
  const tour = useRef<Tour | null>(null);
  const [state, setState] = useState(initialTourState);
  useEffect(() => {
    if (!host.current) return;
    const instance = createTour(host.current, setState);
    tour.current = instance;
    return () => { instance.dispose(); tour.current = null; };
  }, []);
  const ready = state.phase === 'ready';
  const planning = ready;
  const top = state.mode === 'Topview';
  const locked = state.layout !== 'idle' || state.simulating;
  const { routePoints, routeMeters, measurement } = state.plan;
  const guide = state.layout === 'select' ? state.notice || 'Move over the floor to preview. Click to set the position.'
    : state.layout === 'preview' ? 'Drag an arrow to move or the green ring to rotate, then confirm.'
    : state.planningTool === 'route' ? 'Click the floor to add waypoints. Play after adding at least two.'
    : state.planningTool === 'measure' ? 'Pick two points on the floor to measure a distance.'
    : state.boothSelected ? 'Drag an arrow to move along one axis, or drag the green ring to rotate.'
    : state.boothVisible ? 'Select the booth to show its move and rotate handles.'
    : 'Place the spray booth, then check the vehicle route and clearances.';
  return (
    <main className="tour workshop" aria-label="Workshop planner">
      <div ref={host} className="scene" role="region" aria-label="Workshop scene" aria-busy={state.phase === 'loading'} tabIndex={0} aria-keyshortcuts="F" />
      <div className="tour-shade" aria-hidden="true" />
      <header className="tour-heading">
        <div className="workshop-title">
          <a href="https://developer.realsee.ai" target="_blank" rel="noreferrer">
            <img src={import.meta.env.BASE_URL + 'realsee-wordmark.svg'} alt="Realsee" width="83" height="20" />
          </a>
          <h1>{ready ? state.title : 'Workshop planner'}</h1>
        </div>
      </header>
      {state.phase !== 'ready' && <div className="scene-loading" role="status"><span className="loading-mark" aria-hidden="true">◌</span><p>{state.message}</p>{state.phase === 'error' && <button className="glass-button" onClick={() => tour.current?.retry()}>Try again</button>}</div>}
      {state.notice && state.layout === 'idle' && <div className="tour-notice" role="status"><span>{state.notice}</span><button aria-label="Dismiss message" onClick={() => tour.current?.dismissNotice()}>×</button></div>}
      {planning && <>
        <aside className="planner-tools" aria-label="Planning tools">
          <div className="planner-group" role="group" aria-label="Layout">
            <PlannerButton icon={MousePointer2} label="Select" pressed={state.planningTool === 'browse'} disabled={locked} onClick={() => void tour.current?.planningTool('browse')} />
            <PlannerButton icon={Ruler} label="Measure" pressed={state.planningTool === 'measure'} disabled={locked} onClick={() => void tour.current?.planningTool('measure')} />
          </div>
          <div className="planner-group" role="group" aria-label="Vehicle route">
            <PlannerButton icon={Route} label="Draw route" pressed={state.planningTool === 'route'} disabled={locked} onClick={() => void tour.current?.planningTool('route')} />
            <PlannerButton icon={Play} label={state.simulating ? "Playing route" : "Play route"} disabled={locked || routePoints < 2} onClick={() => void tour.current?.simulateRoute()} />
          </div>
          <div className="planner-group" role="group" aria-label="Planning output">
            <PlannerButton icon={Eraser} label="Clear guides" disabled={locked || (routePoints === 0 && measurement === null && state.planningTool !== "measure")} onClick={() => tour.current?.clearGuides()} />
            <PlannerButton icon={Download} label={state.exporting ? "Exporting PNG" : "Export current view as PNG"} disabled={locked || state.exporting} onClick={() => void tour.current?.exportPlan()} />
          </div>
        </aside>
        <aside className="planner-inspector" aria-label="Layout plan">
          <div className="plan-heading"><h2>Layout plan</h2><span>{top ? 'Top view' : 'Panorama'}</span></div>
          <section className="plan-asset" aria-label="Spray booth">
            <Box size={19} aria-hidden="true" />
            <div><h3>RGI Delta 250</h3><p>{state.layout === 'preview' ? 'Placement preview' : state.boothVisible ? 'Placed' : 'Not placed'} · 24 ft reference</p></div>
          </section>
          {state.boothSelected && state.boothVisible && <div className="plan-properties">
            <p>Width × Length × Height</p>
            <strong>4.98 × 7.42 × 3.51 m</strong>
            <label>Heading (°)<input aria-label="Heading in degrees" key={state.heading} type="number" defaultValue={state.heading} onBlur={e => tour.current?.setBoothHeading(e.currentTarget.valueAsNumber)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>
            {state.layout === 'idle' && <div className="plan-rotation" role="group" aria-label="Rotate spray booth">
              <button aria-label="Rotate left" title="Rotate left" onClick={() => tour.current?.rotateBooth(-1)}><RotateCcw size={15} aria-hidden="true" /></button>
              <button aria-label="Rotate right" title="Rotate right" onClick={() => tour.current?.rotateBooth(1)}><RotateCw size={15} aria-hidden="true" /></button>
            </div>}
          </div>}
          <dl className="plan-results">
            <dt><Route size={14} aria-hidden="true" />Vehicle route</dt>
            <dd>{routePoints > 1 ? `${routeMeters.toFixed(2)} m` : routePoints ? '1 point' : '—'}</dd>
            <dt><Ruler size={14} aria-hidden="true" />Measurement</dt>
            <dd>{measurement === null ? '—' : `${measurement.toFixed(2)} m`}</dd>
          </dl>
          <p className="plan-guide" aria-live="polite">{guide}</p>
        </aside>
      </>}
      <footer className="tour-footer">
        <div className="tour-controls" role="group" aria-label="Tour controls">
          {ready && <>
            {state.layout === 'idle' && <>
              <button className="workshop-primary" disabled={locked} onClick={() => void tour.current?.placeBooth()}><Box size={15} aria-hidden="true" />{state.boothVisible ? 'Move booth' : 'Place booth'}</button>
              {state.boothVisible && <button onClick={() => tour.current?.hideBooth()}>Hide booth</button>}
            </>}
            {state.layout === 'loading' && <button disabled>Opening layout…</button>}
            {state.layout === 'preview' && <>
              <button aria-label="Rotate left" title="Rotate left" onClick={() => tour.current?.rotateBooth(-1)}><RotateCcw size={16} aria-hidden="true" /></button>
              <button aria-label="Rotate right" title="Rotate right" onClick={() => tour.current?.rotateBooth(1)}><RotateCw size={16} aria-hidden="true" /></button>
              <button className="workshop-primary" onClick={() => tour.current?.confirmBooth()}>Confirm position</button>
            </>}
            {(state.layout === 'preview' || state.layout === 'select') && <button onClick={() => tour.current?.cancelBooth()}>Cancel</button>}
          </>}
          <button onClick={() => void tour.current?.changeMode()} disabled={state.phase !== 'ready' || state.layout !== 'idle'} aria-label={state.mode === 'Panorama' ? 'Switch to Top view' : 'Switch to Panorama'}>{top ? <Scan size={16} aria-hidden="true" /> : <Grid2X2 size={16} aria-hidden="true" />}{state.mode === 'Panorama' ? 'Top view' : 'Panorama'}</button>
        </div>
        <button className="glass-button fullscreen-button" onClick={() => void tour.current?.toggleFullscreen()} aria-label="Toggle fullscreen"><Maximize size={18} aria-hidden="true" /></button>
      </footer>
      <span className="sr-only" role="status" aria-live="polite">{tourReadyStatus(state)}</span>
    </main>
  );
}
