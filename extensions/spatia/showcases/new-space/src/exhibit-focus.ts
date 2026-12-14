import { Box3, PerspectiveCamera, Raycaster, Vector3 } from 'three';
import type { Five } from '@realsee/five';

export type FocusVector = [number, number, number];
export interface ExhibitFocusTarget { center: FocusVector; size: FocusVector; front: FocusVector; aspect?: 'profile' }
export interface FocusObserver { index: number; position: FocusVector; active?: boolean; loadable?: boolean }
export interface FocusViewport {
  width: number; height: number;
  /** Uncovered canvas rectangle, in canvas-local CSS pixels. */
  left: number; right: number; top: number; bottom: number;
}
export interface ExhibitFocusPlan {
  panoIndex: number; longitude: number; latitude: number; fov: number;
  frontal: boolean; overflow: number; visibleFraction: number; facing: number;
}
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const tau = Math.PI * 2;

/** Five 6.9.2 uses +latitude downward and longitude zero towards world -Z. */
export function directionToFocusPose(direction: Vector3) {
  const unit = direction.clone().normalize();
  return { longitude: ((-Math.atan2(unit.x, -unit.z) % tau) + tau) % tau,
    latitude: -Math.asin(clamp(unit.y, -1, 1)) };
}
function setPose(camera: PerspectiveCamera, longitude: number, latitude: number) {
  const direction = new Vector3(-Math.sin(longitude) * Math.cos(latitude), -Math.sin(latitude), -Math.cos(longitude) * Math.cos(latitude));
  camera.lookAt(camera.position.clone().add(direction)); camera.updateMatrixWorld(true);
}

/** Project all eight world bounds corners; a centre-only aim can hide half a large exhibit. */
function frameAt(position: Vector3, target: ExhibitFocusTarget, viewport: FocusViewport) {
  const center = new Vector3().fromArray(target.center);
  const size = new Vector3().fromArray(target.size);
  const corners: Vector3[] = [];
  for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) {
    corners.push(center.clone().add(new Vector3(size.x * x, size.y * y, size.z * z)));
  }
  const left = viewport.left / viewport.width * 2 - 1, right = viewport.right / viewport.width * 2 - 1;
  const top = 1 - viewport.top / viewport.height * 2, bottom = 1 - viewport.bottom / viewport.height * 2;
  const desiredX = (left + right) / 2, desiredY = (bottom + top) / 2;
  const base = directionToFocusPose(center.clone().sub(position));
  // Small rooms may not have a distant capture point. Portrait screens need
  // a wider vertical angle to fit the exhibit above the details sheet.
  // Five 6.9.2 supports up to 120 degrees; retain the desktop composition limit.
  const maxFov = viewport.height > viewport.width ? 118 : 94;
  let result = { ...base, fov: maxFov, overflow: Infinity };
  for (let fov = 46; fov <= maxFov; fov += 4) {
    const camera = new PerspectiveCamera(fov, viewport.width / viewport.height, 0.01, 1000);
    camera.position.copy(position);
    let longitude = base.longitude, latitude = base.latitude;
    const projectedEnvelope = () => {
      const points = corners.map(corner => corner.clone().project(camera));
      return { points,
        x: (Math.min(...points.map(point => point.x)) + Math.max(...points.map(point => point.x))) / 2,
        y: (Math.min(...points.map(point => point.y)) + Math.max(...points.map(point => point.y))) / 2 };
    };
    // Align the projected envelope, not the 3D centre. A deep object viewed near
    // the edge of the frame has a much larger near-side projection; centring only
    // its world midpoint can cut off a trunk even at a very wide field of view.
    for (let iteration = 0; iteration < 10; iteration++) {
      setPose(camera, longitude, latitude);
      const p = projectedEnvelope();
      if (Math.hypot(p.x - desiredX, p.y - desiredY) < 0.0001) break;
      const step = 0.0001;
      setPose(camera, longitude + step, latitude);
      const px = projectedEnvelope();
      setPose(camera, longitude, latitude + step);
      const py = projectedEnvelope();
      const a = (px.x - p.x) / step, b = (py.x - p.x) / step;
      const c = (px.y - p.y) / step, d = (py.y - p.y) / step;
      const determinant = a * d - b * c;
      if (Math.abs(determinant) < 1e-8) break;
      const dx = desiredX - p.x, dy = desiredY - p.y;
      longitude += clamp((d * dx - b * dy) / determinant, -0.4, 0.4);
      latitude = clamp(latitude + (a * dy - c * dx) / determinant, -1.35, 1.35);
    }
    setPose(camera, longitude, latitude);
    const projected = corners.map(corner => corner.clone().project(camera));
    const overflow = projected.reduce((maximum, p) => Math.max(maximum,
      left - p.x, p.x - right, bottom - p.y, p.y - top, p.z > 1 ? 2 : 0), 0);
    if (overflow < result.overflow) result = { longitude: ((longitude % tau) + tau) % tau, latitude, fov, overflow };
    if (overflow < 0.005) break;
  }
  return result;
}

/** Include the other current exhibits when testing a capture-point line of sight. */
export function focusOccluderBounds(targets: readonly Pick<ExhibitFocusTarget, 'center' | 'size'>[]): Box3[] {
  return targets.filter(target => [...target.center, ...target.size].every(Number.isFinite)
    && target.size.every(value => value > 0)).map(target => new Box3().setFromCenterAndSize(
    new Vector3().fromArray(target.center), new Vector3().fromArray(target.size)));
}
export function focusSegmentClearOfModels(from: Vector3, to: Vector3, bounds: readonly Box3[]): boolean {
  const direction = to.clone().sub(from), distance = direction.length();
  if (distance <= 0.1) return true;
  const ray = new Raycaster(from, direction.normalize()).ray;
  return !bounds.some(box => {
    if (box.containsPoint(from)) return true;
    const hit = ray.intersectBox(box, new Vector3());
    return hit && from.distanceTo(hit) < distance - 0.1;
  });
}

export function chooseExhibitFocus(target: ExhibitFocusTarget, observers: readonly FocusObserver[], viewport: FocusViewport,
  visible: (from: Vector3, to: Vector3) => boolean, currentPanoIndex = -1): ExhibitFocusPlan | null {
  if (![...target.center, ...target.size, ...target.front].every(Number.isFinite)
    || target.size.some(value => value <= 0) || viewport.width <= 0 || viewport.height <= 0
    || viewport.right <= viewport.left || viewport.bottom <= viewport.top) return null;
  const center = new Vector3().fromArray(target.center), size = new Vector3().fromArray(target.size);
  const front = new Vector3(target.front[0], 0, target.front[2]).normalize();
  const radius = size.length() / 2;
  // Sample close to the entire envelope, at pedestal, middle and upper levels.
  // The former 28% centre spokes missed narrow columns hiding a trunk, tail or
  // the edge of the display base while leaving the model centre visible.
  const probes: Array<{ point: Vector3; weight: number }> = [];
  for (const y of [-0.45, 0, 0.45]) {
    for (const x of [-0.49, 0, 0.49]) for (const z of [-0.49, 0, 0.49]) {
      if (x === 0 && y === 0 && z === 0) continue;
      probes.push({ point: center.clone().add(new Vector3(size.x * x, size.y * y, size.z * z)),
        weight: y === 0 ? 2 : 1 });
    }
  }
  const totalWeight = probes.reduce((sum, probe) => sum + probe.weight, 0);
  const candidates: Array<ExhibitFocusPlan & { score: number }> = [];
  for (const observer of observers) {
    if (!(observer.active || observer.loadable) || !observer.position.every(Number.isFinite)) continue;
    const position = new Vector3().fromArray(observer.position);
    const delta = position.clone().sub(center), distance = delta.length();
    if (distance <= Math.max(0.8, radius * 1.05)) continue;
    if (!visible(position, center)) continue;
    const visibleWeight = probes.reduce((sum, probe) => sum + (visible(position, probe.point) ? probe.weight : 0), 0);
    const visibleFraction = visibleWeight / totalWeight;
    if (visibleFraction < 0.65) continue;
    const facing = new Vector3(delta.x, 0, delta.z).normalize().dot(front);
    const pose = frameAt(position, target, viewport);
    const idealDistance = Math.max(2.1, radius * 2.7);
    // Either side can show the silhouette. A near-frontal view wins for the other stops.
    const angleError = target.aspect === 'profile' ? Math.abs(facing) : 1 - facing;
    const score = pose.overflow * 60 + angleError * 12
      + Math.abs(Math.log(distance / idealDistance)) * 0.8
      + (observer.index === currentPanoIndex ? -0.12 : 0) + (1 - visibleFraction) * 80;
    candidates.push({ panoIndex: observer.index, ...pose, frontal: facing >= 0.35, visibleFraction, facing, score });
  }
  // Any fully visible capture point beats a partially occluded one. Only after
  // this gate do front direction, framing and distance decide the viewpoint.
  candidates.sort((a, b) => Number(b.visibleFraction === 1) - Number(a.visibleFraction === 1) || a.score - b.score);
  const best = candidates[0];
  if (!best) return null;
  const { panoIndex, longitude, latitude, fov, frontal, visibleFraction, facing, overflow } = best;
  const plan = { panoIndex, longitude, latitude, fov, frontal, visibleFraction, facing, overflow };
  return plan;
}

export interface ExhibitFocusController { focus(id: string, instant?: boolean): Promise<void>; cancel(): void; dispose(): void }
/** A controller belongs to one Five lifecycle; newer guide stops always supersede older ones. */
export function createExhibitFocusController(five: Five, options: {
  target(id: string): ExhibitFocusTarget | null;
  occluders?(id: string): readonly Pick<ExhibitFocusTarget, 'center' | 'size'>[];
  viewport(): FocusViewport;
  current(): boolean;
  failure(reason: 'loading' | 'viewpoint' | 'navigation' | 'angle'): void;
  nextFrame?: () => Promise<void>;
}): ExhibitFocusController {
  let revision = 0, moving = false, disposed = false;
  let stopping: Promise<void> = Promise.resolve();
  const valid = (request: number) => !disposed && revision === request && options.current();
  const cancel = () => {
    revision++;
    if (!moving || disposed || !options.current()) return;
    moving = false;
    // Reinitialising the documented controller cancels pending panorama resources
    // as well as an active animation. An updateCamera alone cannot cancel both.
    const pose = five.getCurrentState();
    stopping = five.changeMode(pose.mode, pose, 0, false, true).catch(() => {});
  };
  return {
    cancel,
    async focus(id: string, instant = false) {
      cancel();
      const request = revision;
      await stopping;
      if (!valid(request)) return;
      // A deep link can arrive before Five has loaded walls and columns for raycasting.
      if (five.model?.loaded === false) {
        try { await five.model.loadedReady; }
        catch { if (valid(request)) options.failure('viewpoint'); return; }
        if (!valid(request)) return;
      }
      await (options.nextFrame?.() ?? new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
      if (!valid(request)) return;
      const target = options.target(id);
      if (!target) { options.failure('loading'); return; }
      const occluders = focusOccluderBounds(options.occluders?.(id) ?? []);
      const viewport = options.viewport();
      const plan = chooseExhibitFocus(target, five.observers.map(observer => ({ index: observer.panoIndex,
        position: observer.getWorldPosition().toArray() as FocusVector, active: observer.active, loadable: observer.loadable })),
      viewport, (from, to) => {
        if (!focusSegmentClearOfModels(from, to, occluders)) return false;
        const direction = to.clone().sub(from); const distance = direction.length();
        const ray = new Raycaster(from, direction.normalize(), 0.05, Math.max(0.05, distance - 0.1));
        return !five.model.intersectRaycaster(ray).some(hit => hit.distance >= ray.near && hit.distance < ray.far);
      }, five.getCurrentState().panoIndex);
      if (!plan) { options.failure('viewpoint'); return; }
      const reduced = instant || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
      moving = true;
      try {
        await five.moveToPano(plan.panoIndex, { longitude: plan.longitude, latitude: plan.latitude, fov: plan.fov, duration: reduced ? 0 : 650 });
        if (!valid(request)) return;
        // Also orient when the chosen observer is already current or was already loading.
        await five.updateCamera({ longitude: plan.longitude, latitude: plan.latitude, fov: plan.fov }, reduced ? 0 : 180);
        const suitableAngle = target.aspect === 'profile' ? Math.abs(plan.facing) <= 0.5 : plan.frontal;
        if (valid(request) && (!suitableAngle || plan.visibleFraction < 1)) options.failure('angle');
      } catch {
        if (valid(request)) options.failure('navigation');
      } finally {
        if (valid(request)) moving = false;
      }
    },
    dispose() { revision++; disposed = true; moving = false; },
  };
}
