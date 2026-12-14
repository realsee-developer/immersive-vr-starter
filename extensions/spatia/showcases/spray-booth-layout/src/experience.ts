import { teamScene } from '../../../src/lib/showcase-scene.ts';
import { createBoothGizmo, type BoothHandle } from './boothGizmo';
import { createPlanning, type PlanningSummary } from './planning';
import { BoxHelper, Plane, Raycaster, Vector2, Vector3 } from 'three';
import { pickModelPoint, watchPickedPoint } from './recipes/pickPoint';
import type { Five as FiveInstance, Intersection, LoadResultType } from '@realsee/five';
import { loadShowcaseWork } from '../../../src/lib/showcase-client';

export interface TourState {
  phase: 'loading' | 'ready' | 'error';
  title: string;
  mode: string;
  message: string;
  notice: string;
  layout: 'idle' | 'loading' | 'select' | 'preview';
  boothVisible: boolean;
  boothSelected: boolean;
  planningTool: 'browse' | 'route' | 'measure';
  heading: number;
  plan: PlanningSummary;
  exporting: boolean;
  simulating: boolean;

}
const emptyPlan: PlanningSummary = { routePoints: 0, routeMeters: 0, measurement: null };

export const initialTourState: TourState = {
  phase: 'loading', title: teamScene?.name ?? 'Collision Repair Workshop', mode: 'Panorama',
  message: 'Opening the workshop…', notice: '', layout: 'idle', boothVisible: false,
  boothSelected: false, planningTool: 'browse', heading: 0, plan: emptyPlan,
  exporting: false, simulating: false,
};

export function tourReadyStatus(state: TourState) {
  return state.phase !== 'ready' ? '' : state.mode === 'Topview' ? 'Ready. Top view.' : `Ready. ${state.mode} view.`;
}

type MountedScene = { five: FiveInstance; layer: HTMLDivElement; stop?: () => void; booth?: LoadResultType; boothPick?: () => void; planning?: ReturnType<typeof createPlanning>; planningStop?: () => void; interactionStop?: () => void; outline?: BoxHelper; gizmo?: ReturnType<typeof createBoothGizmo>; previousPlacement?: { position: Vector3; rotation: number; visible: boolean } };

/** The renderer and authorized data flow are shared. Each framework owns its UI. */
export function createTour(host: HTMLElement, onChange: (state: TourState) => void) {
  let state: TourState = { ...initialTourState };
  let disposed = false;
  let sceneGeneration = 0;
  let current: MountedScene | null = null;
  const pending = new Set<MountedScene>();
  let workRequest: AbortController | null = null;
  let modeBusy = false;
  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const emit = (patch: Partial<TourState>) => {
    if (disposed) return;
    state = { ...state, ...patch };
    onChange(state);
  };
  const destroy = (scene: MountedScene) => {
    scene.stop?.();
    scene.planningStop?.(); scene.interactionStop?.(); scene.planning?.dispose();
    if (scene.outline) { scene.five.scene.remove(scene.outline); scene.outline.geometry.dispose(); for (const material of [scene.outline.material].flat()) material.dispose(); }
    scene.boothPick?.();
    scene.gizmo?.dispose();
    if (scene.booth) { scene.five.scene.remove(scene.booth.scene); scene.booth.dispose(); }
    scene.five.dispose();
    scene.layer.remove();
    pending.delete(scene);
  };
  const resize = new ResizeObserver(([entry]) => {
    const rect = entry?.contentRect;
    if (rect) current?.five.refresh({ width: rect.width, height: rect.height });
  });
  resize.observe(host);

  async function loadScene() {
    const generation = ++sceneGeneration;
    workRequest?.abort();
    const request = new AbortController();
    workRequest = request;
    emit({ phase: 'loading', message: 'Opening your space…', notice: '' });
    let staging: MountedScene | null = null;
    try {
      const [{ Five, parseWork, ktx2 }, work] = await Promise.all([
        import('@realsee/five'), loadShowcaseWork('spray-booth-layout', request.signal),
      ]);
      ktx2.setTranscoderPath(import.meta.env.BASE_URL + 'vendor/basis/1.16/');
      if (disposed || generation !== sceneGeneration) return;
      const five = new Five({ imageOptions: { size: 1024 }, poweredByRealsee: false });
      const layer = document.createElement('div');
      layer.className = 'scene-layer';
      layer.style.opacity = '0';
      host.append(layer);
      staging = { five, layer };
      pending.add(staging);
      five.appendTo(layer);
      const sceneWork = parseWork(work as Parameters<typeof parseWork>[0]);
      // Frame the open work area to the right of the service pit on entry.
      const openingView = { mode: 'Panorama' as const, longitude: -Math.PI / 3, latitude: 0 };
      await five.load(sceneWork, teamScene ? 'initial' : openingView);
      if (disposed || generation !== sceneGeneration) {
        if (pending.has(staging)) destroy(staging);
        return;
      }
      if (current) destroy(current);
      current = staging;
      pending.delete(staging);
      layer.style.opacity = '1';
      staging.stop = five.on('modeChange', (mode) => {
        if (current?.five === five) emit({ mode });
      });
      five.refresh({ width: host.clientWidth, height: host.clientHeight });
      teamScene?.ready();
      emit({ layout: 'idle', boothVisible: false, boothSelected: false, planningTool: 'browse', heading: 0, plan: emptyPlan, exporting: false, simulating: false, phase: 'ready', title: teamScene?.name ?? 'Collision Repair Workshop', mode: five.state.mode, message: 'Ready' });

    } catch {
      if (staging && pending.has(staging)) destroy(staging);
      if (disposed || generation !== sceneGeneration) return;
      emit({ phase: current ? 'ready' : 'error', message: current ? 'Ready' : 'This space could not load.',
        notice: 'The workshop could not load. Check your connection and try again.' });
    }
  }

  async function changeMode() {
    if (!current || modeBusy || state.phase !== 'ready') return;
    modeBusy = true;
    const scene = current;
    try {
      await scene.five.changeMode(scene.five.state.mode === 'Panorama' ? 'Topview' : 'Panorama', undefined, reducedMotion() ? 0 : undefined);
      if (current === scene) {
        if (scene.five.state.mode === 'Panorama') {
          scene.planningStop?.();
          scene.planningStop = undefined;
        }
        emit({
          mode: scene.five.state.mode,
          planningTool: scene.five.state.mode === 'Panorama' ? 'browse' : state.planningTool,
          notice: '',
        });
      }
    } catch {
      if (current === scene) emit({ notice: 'A floorplan is not available for this space. You can keep exploring the current view.' });
    } finally { modeBusy = false; }
  }
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (host.parentElement?.requestFullscreen) await host.parentElement.requestFullscreen();
      else emit({ notice: 'Fullscreen is not available in this browser.' });
    } catch { emit({ notice: 'Fullscreen is not available in this browser.' }); }
  }
  const keyboard = (event: KeyboardEvent) => {
    if (event.key === 'Escape') { cancelBooth(); return; }
    if (event.ctrlKey || event.metaKey || event.altKey || /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/u.test((event.target as HTMLElement).tagName)) return;
    if (event.key.toLowerCase() === 'f') void toggleFullscreen();
  };
  document.addEventListener('keydown', keyboard);
  void loadScene();

  function selectBooth(scene: MountedScene, selected: boolean) {
    if (!scene.booth) return;
    if (selected && !scene.outline) {
      scene.outline = new BoxHelper(scene.booth.scene, 0xffbb46);
      scene.five.scene.add(scene.outline);
    }
    if (scene.outline) { scene.outline.visible = selected; scene.outline.update(); }
    if (scene.gizmo) {
      scene.gizmo.root.visible = selected && scene.booth.scene.visible;
      scene.gizmo.update(scene.booth.scene.position);
    }
    scene.five.needsRender = true;
    const yaw = scene.booth.scene.rotation.y;
    const degrees = Math.round(yaw * 180 / Math.PI);
    const heading = ((degrees % 360 + 540) % 360) - 180;
    emit({ boothSelected: selected, heading });
  }
  function isPlacementSurface(hit: Intersection | null | undefined): hit is Intersection {
    if (!hit) return false;
    // Five's model raycast returns the face normal in scene coordinates.
    const normal = hit.face?.normal;
    return !normal || Math.abs(normal.y) >= .75;
  }

  function bindBoothInteraction(scene: MountedScene) {
    const ray = new Raycaster();
    const floorRay = new Raycaster();
    const coords = new Vector2();
    const dragPlane = new Plane(new Vector3(0, 1, 0));
    const pointerOnPlane = new Vector3();
    const dragOffset = new Vector3();
    floorRay.ray.direction.set(0, -1, 0);
    floorRay.far = .5;
    let hovered: BoothHandle | undefined;
    let active: {
      id: number; x: number; y: number; moved: boolean; handle?: BoothHandle;
      angle: number; heading: number;
    } | undefined;
    const start = new Vector3();
    const candidate = new Vector3();
    const stopCameraUpdate = scene.five.on('camera.update', () => {
      if (scene.booth) scene.gizmo?.update(scene.booth.scene.position);
    });
    function showHandle(handle?: BoothHandle) {
      if (handle === hovered) return;
      hovered = handle;
      scene.gizmo?.highlight(handle);
      scene.layer.style.cursor = handle ? 'grab' : '';
      scene.five.needsRender = true;
    }
    function relativeAngle(point: Vector3, center: Vector3) {
      return Math.atan2(point.x - center.x, point.z - center.z);
    }
    function rayAt(event: PointerEvent) {
      const r = scene.layer.getBoundingClientRect();
      coords.set((event.clientX - r.left) / r.width * 2 - 1, 1 - (event.clientY - r.top) / r.height * 2);
      ray.setFromCamera(coords, scene.five.camera);
    }
    function down(event: PointerEvent) {
      const model = scene.booth?.scene;
      const canDrag = state.layout === 'preview' || (state.layout === 'idle' && state.planningTool === 'browse');
      if (!model?.visible || !canDrag || event.button !== 0) return;
      rayAt(event);
      const handle = scene.gizmo?.pick(ray);
      if (!handle && !ray.intersectObject(model, true).length) {
        selectBooth(scene, false);
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      selectBooth(scene, true);
      dragPlane.constant = -(handle && scene.gizmo ? scene.gizmo.root.position.y : model.position.y);
      if (!ray.ray.intersectPlane(dragPlane, pointerOnPlane)) return;
      dragOffset.copy(model.position).sub(pointerOnPlane);
      start.copy(model.position);
      active = {
        id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, handle,
        angle: relativeAngle(pointerOnPlane, start), heading: model.rotation.y,
      };
      scene.layer.setPointerCapture(event.pointerId);
      scene.layer.style.cursor = 'grabbing';
    }
    function hidePlacementPreview() {
      if (state.layout !== 'select' || !scene.booth?.scene.visible) return;
      scene.booth.scene.visible = false;
      scene.five.needsRender = true;
    }
    function move(event:PointerEvent){
      if (state.layout === 'select' && scene.booth && event.pointerType !== 'touch' && event.buttons === 0) {
        rayAt(event);
        const hit = pickModelPoint(scene.five, ray, isPlacementSurface);
        if (!hit) {
          hidePlacementPreview();
          return;
        }
        scene.booth.scene.position.copy(hit.point);
        scene.booth.scene.visible = true;
        scene.five.needsRender = true;
        return;
      }
      if (!active) {
        if (scene.gizmo?.root.visible && event.buttons === 0) {
          rayAt(event);
          showHandle(scene.gizmo.pick(ray));
        }
        return;
      }
      if (active.id !== event.pointerId || !scene.booth) return;
      event.preventDefault();event.stopImmediatePropagation();
      if(!active.moved && Math.hypot(event.clientX-active.x,event.clientY-active.y)<4)return;
      active.moved = true;
      rayAt(event);
      if (!ray.ray.intersectPlane(dragPlane, pointerOnPlane)) return;
      if (active.handle === 'rotate') {
        const turn = relativeAngle(pointerOnPlane, start) - active.angle;
        scene.booth.scene.rotation.y = active.heading + Math.atan2(Math.sin(turn), Math.cos(turn));
        selectBooth(scene, true);
        return;
      }
      candidate.copy(pointerOnPlane).add(dragOffset);
      if (active.handle === 'x') candidate.z = start.z;
      if (active.handle === 'z') candidate.x = start.x;
      floorRay.ray.origin.copy(candidate);
      floorRay.ray.origin.y += .25;
      const hit = pickModelPoint(scene.five, floorRay, isPlacementSurface);
      if (!hit) return;
      scene.booth.scene.position.copy(hit.point);
      scene.outline?.update();
      scene.gizmo?.update(scene.booth.scene.position);
      scene.five.needsRender = true;
    }
    function up(event:PointerEvent){
      if(!active || active.id!==event.pointerId)return;
      if (scene.layer.hasPointerCapture(active.id)) scene.layer.releasePointerCapture(active.id);
      active = undefined;
      showHandle();
      scene.layer.style.cursor = '';
      event.stopImmediatePropagation();
    }
    function leave() {
      hidePlacementPreview();
      if (!active) showHandle();
    }
    scene.layer.addEventListener('pointerdown',down,true);scene.layer.addEventListener('pointermove',move,true);
    scene.layer.addEventListener('pointerup',up,true);scene.layer.addEventListener('pointercancel',up,true);
    scene.layer.addEventListener('pointerleave', leave);
    return () => {
      stopCameraUpdate();
      scene.layer.removeEventListener('pointerleave', leave);
      scene.layer.removeEventListener('pointerdown', down, true);
      scene.layer.removeEventListener('pointermove', move, true);
      scene.layer.removeEventListener('pointerup', up, true);
      scene.layer.removeEventListener('pointercancel', up, true);
    };
  }
  function planningFor(scene: MountedScene) {
    return scene.planning ??= createPlanning(
      scene.five,
      notice => { if (current === scene) emit({ notice }); },
      plan => { if (current === scene) emit({ plan }); },
    );
  }

  function cancelBooth() {
      if (!current?.booth || !current.previousPlacement) return;
      const { position, rotation, visible } = current.previousPlacement;
      current.booth.scene.position.copy(position);
      current.booth.scene.rotation.y = rotation;
      current.booth.scene.visible = visible;
      current.boothPick?.(); current.boothPick = undefined; current.previousPlacement = undefined;
      selectBooth(current,visible);
      emit({ layout: 'idle', boothVisible: visible, notice: '' });
    }

  return {
    changeMode, toggleFullscreen,
    async planningTool(tool: 'browse'|'route'|'measure') {
      const scene=current;
      if (!scene || state.layout !== 'idle' || state.simulating) return;
      scene.planningStop?.();scene.planningStop=undefined;
      emit({planningTool:tool,notice:''});
      if(tool==='browse')return;
      selectBooth(scene, false);
      try{
        if(scene.five.state.mode!=='Topview')await scene.five.changeMode('Topview', undefined, reducedMotion() ? 0 : undefined);
        if(current!==scene || state.planningTool!==tool)return;
        const plan=planningFor(scene);
        emit({notice:tool==='route'?'Click floor points to draw a route.':'Choose two points to measure.'});
        scene.planningStop = watchPickedPoint(scene.five, hit => {
          if (tool === 'route' && !hit) {
            emit({ notice: 'Choose a flat area of the floor for the route.' });
            return;
          }
          if (hit) {
            if (tool === 'route') emit({ notice: '' });
            plan.add(tool, hit.point);
          }
        }, tool === 'route' ? isPlacementSurface : undefined);
      }catch{emit({planningTool:'browse',notice:'Planning view could not be opened.'});}
    },
    async simulateRoute() {
      const scene = current;
      if (!scene || state.layout !== 'idle' || state.simulating || state.plan.routePoints < 2) return;
      scene.planningStop?.();
      scene.planningStop = undefined;
      emit({ planningTool: 'browse', simulating: true, notice: 'Loading vehicle…' });
      try {
        await planningFor(scene).simulate(() => {
          if (current === scene) emit({ notice: 'Vehicle preview complete.', simulating: false });
        });
      } catch {
        if (current === scene) emit({ notice: 'The vehicle could not be loaded. Try playing the route again.', simulating: false });
      }
    },
    clearGuides() {
      if (state.layout === 'idle' && !state.simulating) current?.planning?.clear();
    },
    async exportPlan() {
      const scene = current;
      if (!scene || state.layout !== 'idle' || state.exporting) return;
      emit({ exporting: true, notice: 'Preparing planning image…' });
      const gizmo = scene.gizmo;
      if (gizmo) gizmo.root.visible = false;
      try {
        await planningFor(scene).download();
        if (current === scene) emit({ notice: 'Planning image exported.' });
      } catch {
        if (current === scene) emit({ notice: 'Could not export this view. Try again.' });
      } finally {
        if (current === scene) {
          if (gizmo) gizmo.root.visible = state.boothSelected && state.boothVisible;
          scene.five.needsRender = true;
          emit({ exporting: false });
        }
      }
    },
    setBoothHeading(degrees:number) {
      if(!current?.booth || !state.boothSelected || !Number.isFinite(degrees))return;
      current.booth.scene.rotation.y=degrees*Math.PI/180;
      selectBooth(current,true);
    },
    async placeBooth() {
      const scene = current;
      if (!scene || state.layout !== 'idle' || state.simulating) return;
      scene.planningStop?.();scene.planningStop=undefined;
      emit({ layout: 'loading', planningTool: 'browse' });
      try {
        if (!scene.booth) {
          const { loadGltf } = await import('@realsee/five');
          const booth = await loadGltf(import.meta.env.BASE_URL + 'delta-250-24ft.glb', { modelUpAxis: 'Y', upAxis: 'Y' });
          if (disposed || current !== scene || scene.booth) { booth.dispose(); return; }
          scene.booth = booth;
          if (scene.five.state.mode === 'Panorama') {
            const forward = scene.five.camera.getDirection(new Vector3());
            booth.scene.rotation.y = Math.atan2(-forward.x, -forward.z) - Math.PI / 7;
          }
          booth.scene.visible = false;
          scene.five.scene.add(booth.scene);
          scene.gizmo = createBoothGizmo(scene.five.camera, scene.layer);
          scene.five.scene.add(scene.gizmo.root);
          scene.interactionStop=bindBoothInteraction(scene);
        }
        if (current !== scene || disposed) return;
        scene.previousPlacement = { position: scene.booth.scene.position.clone(), rotation: scene.booth.scene.rotation.y, visible: scene.booth.scene.visible };
        scene.booth.scene.visible = false;
        selectBooth(scene, false);
        emit({ layout: 'select', notice: 'Move over the floor to preview. Click to set the position.' });
        scene.boothPick?.();
        scene.boothPick = watchPickedPoint(scene.five, hit => {
          if (!scene.booth || (state.layout !== 'select' && state.layout !== 'preview')) return;
          if (!hit) {
            emit({ notice: 'Choose a flat floor surface.' });
            return;
          }
          scene.booth.scene.position.copy(hit.point);
          scene.booth.scene.visible = true;
          selectBooth(scene, true);
          emit({ layout: 'preview', boothVisible: true, notice: 'Drag the booth or click a new spot to adjust it, then confirm.' });
        }, isPlacementSurface);
      } catch { if (current === scene) emit({ layout: 'idle', notice: 'Layout mode could not be opened.' }); }
    },
    confirmBooth() {
      if (state.layout !== 'preview' || !current) return;
      current.boothPick?.(); current.boothPick = undefined; current.previousPlacement = undefined;
      selectBooth(current,true);
      emit({ layout: 'idle', notice: '' });
    },
    cancelBooth,
    rotateBooth(direction: number) {
      if (!current?.booth?.scene.visible) return;
      current.booth.scene.rotation.y += direction * Math.PI / 12;
      selectBooth(current,true);
    },
    hideBooth() {
      if (!current?.booth) return;
      current.booth.scene.visible = false;
      current.boothPick?.();
      current.boothPick = undefined;
      current.five.needsRender = true;
      selectBooth(current,false);
      emit({ boothVisible: false, notice: '' });
    },
    dismissNotice: () => emit({ notice: '' }),
    retry: () => { if (!current) void loadScene(); },
    dispose() {
      disposed = true;
      ++sceneGeneration;
      workRequest?.abort();
      resize.disconnect(); document.removeEventListener('keydown', keyboard);
      if (current) destroy(current);
      for (const scene of [...pending]) destroy(scene);
      current = null;
    },
  };
}
export type Tour = ReturnType<typeof createTour>;
