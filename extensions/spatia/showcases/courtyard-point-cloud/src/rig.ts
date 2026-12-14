import * as THREE from 'three';
import gsap from 'gsap';
import type { View, Vec3 } from './types.ts';
interface Station { center: THREE.Vector3; d0: number; dMin: number; dMax: number; floorY: number }
interface StationView { center: Vec3; floorY: number }
type RigState = ReturnType<typeof state>;
/**
 * Camera rig: an orbit camera described by a target, a heading (horizontal
 * look direction, three.js azimuth atan2(z, x)), a pitch (+ = looking up) and
 * a distance. User input moves `goal`; `cur` eases towards it every frame.
 *
 * Two modes:
 * - free (global point cloud): rotate, zoom (towards the cursor) and pan.
 * - station (a room is selected): the target is locked on the scan station;
 *   rotate and zoom around it. The panorama (pano.ts) reads the same `cur`
 *   values and drives the rig through rotate() / zoom(), so both stay in step.
 *
 * Programmatic moves (flyTo) animate `cur` directly; any user input during a
 * flight takes over from where the camera is.
 */
const TAU = Math.PI * 2;
const wrap = (a: number) => a - Math.round(a / TAU) * TAU;
const { clamp, lerp, degToRad: deg } = THREE.MathUtils;
const PITCH_MIN = deg(-88);
const PITCH_MAX = deg(40);
const FREE = { dMin: 1.5, dMax: 45, floorY: 0.3 };
/** Unit look direction for a heading and pitch. */
export function lookDir(heading: number, pitch: number, out = new THREE.Vector3()) {
  const c = Math.cos(pitch);
  return out.set(c * Math.cos(heading), Math.sin(pitch), c * Math.sin(heading));
}
function fromView(view: View) {
  const pos = new THREE.Vector3(...view.pos);
  const target = new THREE.Vector3(...view.target);
  const v = target.clone().sub(pos);
  const dist = v.length();
  return { target, heading: Math.atan2(v.z, v.x), pitch: Math.asin(v.y / dist), dist };
}
const state = () => ({ target: new THREE.Vector3(), heading: 0, pitch: -0.5, dist: 10 });
function copyState(dst: RigState, src: RigState) {
  dst.target.copy(src.target);
  dst.heading = src.heading;
  dst.pitch = src.pitch;
  dst.dist = src.dist;
  return dst;
}
export class CameraRig {
  camera;
  dom;
  motion;
  sway;
  cur;
  goal;
  mode;
  station: Station | null;
  bounds: THREE.Box3 | null;
  freeLimits = { ...FREE };
  enabled;
  flying;
  userMoved;
  velocity;
  holding;
  _lastT;
  _fly: gsap.core.Tween | null;
  _dir;
  _v;
  _ray;
  _plane;

  constructor(camera: THREE.PerspectiveCamera, dom: HTMLCanvasElement, { motion = 1 } = {}) {
    this.camera = camera;
    this.dom = dom;
    this.motion = motion;
    this.sway = 1; // hand-held camera drift, 0..1 (0 when muted or measuring)
    this.cur = state();
    this.goal = state();
    this.mode = 'free';
    this.station = null; // { center, d0, dMin, dMax, floorY }
    this.bounds = null; // THREE.Box3 limiting the free-mode target
    this.enabled = false; // ignore input until the intro is dismissed
    this.flying = false;
    this.userMoved = false; // the user has moved the camera since the last flyTo
    this.velocity = new THREE.Vector2(); // heading / pitch, rad/s, after a flick
    this.holding = new Set<string>(); // input sources currently dragging
    this._lastT = 0;
    this._fly = null;
    this._dir = new THREE.Vector3();
    this._v = new THREE.Vector3();
    this._ray = new THREE.Raycaster();
    this._plane = new THREE.Plane();
    this._bind();
  }
  get target() {
    return this.cur.target;
  }
  set(view: View) {
    copyState(this.cur, fromView(view));
    copyState(this.goal, this.cur);
  }
  limits() {
    return this.station ?? this.freeLimits;
  }
  _clamp(s: RigState) {
    const L = this.limits();
    s.dist = clamp(s.dist, L.dMin, L.dMax);
    if (this.station) s.target.copy(this.station.center);
    else if (this.bounds) s.target.clamp(this.bounds.min, this.bounds.max);
    // Keep the camera above the floor: camera y = target y - sin(pitch) * dist.
    const up = Math.asin(clamp((s.target.y - L.floorY) / s.dist, -1, 1));
    s.pitch = clamp(s.pitch, PITCH_MIN, Math.max(PITCH_MIN, Math.min(PITCH_MAX, up)));
  }
  posOf(s: RigState, out = new THREE.Vector3()) {
    return out.copy(s.target).addScaledVector(lookDir(s.heading, s.pitch, this._dir), -s.dist);
  }
  /**
   * Fly to `view` ({pos, target}). With `station` ({center, floorY}) the rig
   * then orbits that point; without it the camera is free.
   */
  flyTo(view: View, duration = 2.4, { station = null }: { station?: StationView | null } = {}) {
    const to = fromView(view);
    this.mode = station ? 'station' : 'free';
    this.station = null;
    if (station) {
      const d0 = to.dist;
      this.station = { center: new THREE.Vector3(...station.center), d0, dMin: 1.0, dMax: Math.max(d0 * 1.6, d0 + 3), floorY: station.floorY };
    }
    this._fly?.kill();
    this.velocity.set(0, 0);
    this.userMoved = false;
    if (this.motion === 0) {
      copyState(this.cur, to);
      copyState(this.goal, to);
      this.flying = false;
      this._fly = null;
      return null;
    }
    const from = copyState(state(), this.cur);
    const dh = wrap(to.heading - from.heading);
    // Pull back a little mid-flight so the path arcs over walls.
    const lift = Math.min(3, this.posOf(from).distanceTo(this.posOf(to)) * 0.15);
    const k = { t: 0 };
    const apply = () => {
      const { t } = k;
      const c = this.cur;
      c.target.lerpVectors(from.target, to.target, t);
      c.heading = from.heading + dh * t;
      c.pitch = lerp(from.pitch, to.pitch, t);
      c.dist = Math.exp(lerp(Math.log(from.dist), Math.log(to.dist), t)) + lift * Math.sin(Math.PI * t);
      copyState(this.goal, c);
    };
    this.flying = true;
    this._fly = gsap.to(k, {
      t: 1,
      duration: Math.max(duration, 0.001),
      ease: 'power3.inOut',
      onUpdate: apply,
      onComplete: () => {
        this.flying = false;
        this._fly = null;
      },
    });
    return this._fly;
  }
  /** User input arrived: stop any flight and continue from the current view. */
  _takeOver() {
    this.userMoved = true;
    if (!this._fly) return;
    this._fly.kill();
    this._fly = null;
    this.flying = false;
    copyState(this.goal, this.cur);
  }
  grab(source: string) {
    if (!this.enabled) return;
    this.holding.add(source);
    this.velocity.set(0, 0);
    this._takeOver();
  }
  release(source: string) {
    this.holding.delete(source);
    // Held still before letting go: no flick.
    if (performance.now() - this._lastT > 80 || this.motion < 1) this.velocity.set(0, 0);
  }
  /** Turn by dh (heading) and dp (pitch), radians. */
  rotate(dh: number, dp: number) {
    if (!this.enabled) return;
    this._takeOver();
    this.goal.heading += dh;
    this.goal.pitch += dp;
    this._clamp(this.goal);
    const now = performance.now();
    const dt = Math.max(1, now - this._lastT) / 1000;
    if (dt < 0.2) {
      this.velocity.x = lerp(this.velocity.x, dh / dt, 0.4);
      this.velocity.y = lerp(this.velocity.y, dp / dt, 0.4);
    } else {
      this.velocity.set(0, 0);
    }
    this._lastT = now;
  }
  /**
   * Scale the distance by `factor` (< 1 = closer). In free mode, `anchor`
   * (a world point) stays under the cursor.
   */
  zoom(factor: number, anchor: THREE.Vector3 | null = null) {
    if (!this.enabled) return;
    this._takeOver();
    const g = this.goal;
    const before = g.dist;
    g.dist *= factor;
    this._clamp(g);
    if (anchor && this.mode === 'free') {
      g.target.lerp(anchor, 1 - g.dist / before);
      this._clamp(g);
    }
  }
  /** Move the target in the screen plane (free mode only), in pixels. */
  pan(dx: number, dy: number) {
    if (!this.enabled || this.mode !== 'free') return;
    this._takeOver();
    const g = this.goal;
    const perPx = (2 * g.dist * Math.tan(deg(this.camera.fov) / 2)) / this.dom.clientHeight;
    const f = lookDir(g.heading, g.pitch, this._dir);
    const right = this._v.set(-Math.sin(g.heading), 0, Math.cos(g.heading));
    const up = new THREE.Vector3().crossVectors(right, f);
    g.target.addScaledVector(right, -dx * perPx).addScaledVector(up, dy * perPx);
    this._clamp(g);
  }
  /** World point under a screen position, on the horizontal plane through the target. */
  pick(clientX: number, clientY: number) {
    const r = this.dom.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this._ray.setFromCamera(ndc, this.camera);
    this._plane.set(new THREE.Vector3(0, 1, 0), -this.goal.target.y);
    const hit = this._ray.ray.intersectPlane(this._plane, new THREE.Vector3());
    if (!hit || hit.distanceTo(this.goal.target) > this.goal.dist * 2) return null;
    return hit;
  }
  _bind() {
    const el = this.dom;
    const pts = new Map<number, { x: number; y: number }>();
    let gesture: 'rotate' | 'pan' | 'pinch' | null = null; // 'rotate' | 'pan' | 'pinch'
    let last = { x: 0, y: 0, d: 1 };
    const read = () => {
      const p = [...pts.values()];
      const x = p.reduce((s, q) => s + q.x, 0) / p.length;
      const y = p.reduce((s, q) => s + q.y, 0) / p.length;
      const d = p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 1;
      return { x, y, d };
    };
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      el.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) {
        const panKey = e.button === 2 || e.button === 1 || e.shiftKey || e.ctrlKey || e.metaKey;
        gesture = panKey && this.mode === 'free' ? 'pan' : 'rotate';
      } else {
        gesture = 'pinch';
      }
      last = read();
      this.grab('cloud');
      el.classList.add('is-dragging');
    });
    el.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const g = read();
      const dx = g.x - last.x;
      const dy = g.y - last.y;
      const h = el.clientHeight;
      if (gesture === 'rotate') {
        // Turntable: drag right turns the view right, drag down looks from higher up.
        this.rotate((dx / h) * Math.PI, (-dy / h) * Math.PI);
      } else if (gesture === 'pan') {
        this.pan(dx, dy);
      } else if (gesture === 'pinch') {
        if (g.d > 0 && last.d > 0) this.zoom(last.d / g.d, this.pick(g.x, g.y));
        this.pan(dx, dy);
      }
      last = g;
    });
    const end = (e: PointerEvent) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      el.releasePointerCapture?.(e.pointerId);
      if (pts.size === 0) {
        gesture = null;
        this.release('cloud');
        el.classList.remove('is-dragging');
      } else {
        // One finger left after a pinch: keep going as a rotate, no jump.
        gesture = 'rotate';
        last = read();
      }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      // Trackpad pinch arrives as ctrl + wheel with small deltas.
      const k = e.ctrlKey ? 0.01 : 0.0015;
      const dy = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
      this.zoom(Math.exp(clamp(dy * k, -0.5, 0.5)), this.pick(e.clientX, e.clientY));
    }, { passive: false });
  }
  update(time: number, dt: number) {
    const c = this.cur;
    const g = this.goal;
    if (!this.flying) {
      if (!this.holding.size && this.velocity.lengthSq() > 1e-6) {
        g.heading += this.velocity.x * dt;
        g.pitch += this.velocity.y * dt;
        this.velocity.multiplyScalar(Math.exp(-dt * 4));
      }
      this._clamp(g);
      const e = 1 - Math.exp(-dt * 10);
      c.target.lerp(g.target, e);
      c.heading += wrap(g.heading - c.heading) * e;
      c.pitch += (g.pitch - c.pitch) * e;
      c.dist = Math.exp(lerp(Math.log(c.dist), Math.log(g.dist), e));
    }
    const cam = this.camera;
    this.posOf(c, cam.position);
    // Slow hand-held drift, scaled with the distance.
    const a = c.dist * 0.015 * this.motion * this.sway;
    cam.position.x += Math.sin(time * 0.13) * a;
    cam.position.y += Math.sin(time * 0.09) * a * 0.5;
    cam.position.z += Math.cos(time * 0.11) * a;
    cam.lookAt(c.target);
    cam.updateMatrixWorld();
  }
}
