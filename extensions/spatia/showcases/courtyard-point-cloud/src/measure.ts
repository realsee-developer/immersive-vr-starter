import pickVertex from './shaders/pick.vert.glsl?raw';
import pickFragment from './shaders/pick.frag.glsl?raw';
import * as THREE from 'three';
import { TypedShaderMaterial } from './material.ts';
import type { PointCloud } from './cloud.ts';
import { element } from './dom.ts';
type Mode = 'length' | 'area';
interface ScreenPoint { x: number; y: number }
interface Hit { p: THREE.Vector3; snap: 'first' | 'point' | null }
interface MeasureOptions { renderer: THREE.WebGLRenderer; camera: THREE.PerspectiveCamera; canvas: HTMLCanvasElement; cloud: PointCloud; root: HTMLElement; bar: HTMLElement; spacing: number }
import { t } from './i18n.ts';
/**
 * Length and area measurement on the point cloud.
 *
 * Picking: the points are drawn once more, into a small window around the
 * cursor, with each point's index as its colour (depth-tested, so the nearest
 * surface wins). The index gives the point's exact position from the file.
 * Measuring freezes the cloud's idle motion (see main.ts), so what is drawn
 * matches those positions.
 *
 * Drawing: an SVG overlay with the lines and areas, HTML labels for the
 * values, re-projected every frame.
 */

/** Finds the point under a screen position. */
class Picker {
  renderer;
  cloud;
  material;
  scene;
  size;
  target: THREE.WebGLRenderTarget | null;
  pixels: Uint8Array<ArrayBuffer> | null;
  _clear;
  _buf;

  constructor(renderer: THREE.WebGLRenderer, cloud: PointCloud, spacing: number) {
    this.renderer = renderer;
    this.cloud = cloud;
    const u = cloud.material.uniforms;
    this.material = new TypedShaderMaterial({
      name: 'CourtyardPointPicking',
      vertexShader: pickVertex,
      fragmentShader: pickFragment,
      uniforms: { uMin: u.uMin, uMax: u.uMax, uScale: u.uScale, uClipY: u.uClipY, uShow1: u.uShow1, uShow2: u.uShow2, uCeil: u.uCeil, uPickSize: { value: spacing * 1.6 } },
    });
    const points = new THREE.Points(cloud.points.geometry, this.material);
    points.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(points);
    this.size = 0;
    this.target = null;
    this.pixels = null;
    this._clear = new THREE.Color();
    this._buf = new THREE.Vector2();
  }
  _ensure(size: number) {
    if (this.size === size) return;
    this.target?.dispose();
    this.size = size;
    this.target = new THREE.WebGLRenderTarget(size, size, { depthBuffer: true });
    this.pixels = new Uint8Array(size * size * 4);
  }
  /** World position of the point under (x, y) in CSS pixels, or null. */
  pick(camera: THREE.PerspectiveCamera, x: number, y: number) {
    const r = this.renderer;
    const dpr = r.getPixelRatio();
    const R = Math.round(7 * dpr);
    const size = 2 * R + 1;
    this._ensure(size);
    const buf = r.getDrawingBufferSize(this._buf);
    camera.setViewOffset(buf.x, buf.y, Math.round(x * dpr) - R, Math.round(y * dpr) - R, size, size);
    const alpha = r.getClearAlpha();
    r.getClearColor(this._clear);
    r.setRenderTarget(this.target);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(this.scene, camera);
    r.readRenderTargetPixels(this.target!, 0, 0, size, size, this.pixels!);
    r.setRenderTarget(null);
    r.setClearColor(this._clear, alpha);
    camera.clearViewOffset();
    // Nearest hit to the centre. Rows are read bottom-up.
    let best = -1;
    let bestD = Infinity;
    const px = this.pixels!;
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const o = (j * size + i) * 4;
        if (!px[o + 3]) continue;
        const d = (i - R) ** 2 + (j - R) ** 2;
        if (d < bestD) {
          bestD = d;
          best = px[o] + px[o + 1] * 256 + px[o + 2] * 65536 - 1;
        }
      }
    }
    if (best < 0) return null;
    const pos = this.cloud.points.geometry.attributes.position.array;
    const { min, max } = this.cloud;
    return new THREE.Vector3(
      min[0] + (pos[best * 3] / 65535) * (max[0] - min[0]),
      min[1] + (pos[best * 3 + 1] / 65535) * (max[1] - min[1]),
      min[2] + (pos[best * 3 + 2] / 65535) * (max[2] - min[2]),
    );
  }
}
/** Area of a planar polygon in 3D (magnitude of its vector area). */
export function polygonArea(pts: THREE.Vector3[]) {
  const s = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i < pts.length; i++) s.add(c.crossVectors(pts[i], pts[(i + 1) % pts.length]));
  return s.length() / 2;
}
const fmtLength = (m: number) => `${m.toFixed(2)} m`;
const fmtArea = (m2: number) => `${m2.toFixed(2)} m²`;
const SNAP_PX = 12;
// Tip keys in i18n.ts: m.length0, m.length1, m.area0, m.area1, m.area3, m.miss.
const TIP = (k: string) => t(`m.${k}`);
export class MeasureTool {
  camera;
  canvas;
  root;
  bar;
  svg;
  labelBox;
  labels: HTMLSpanElement[];
  picker;
  active;
  mode: Mode;
  items: { type: Mode; pts: THREE.Vector3[] }[];
  draft: THREE.Vector3[];
  hover: Hit | null;
  _pointer: ScreenPoint | null;
  _down: (ScreenPoint & { t: number; id: number }) | null;
  _miss;
  _v;

  /**
   * root: the overlay (#measure); bar: the measurement toolbar;
   * spacing: the file's sample spacing (m), for the pick size.
   */
  constructor({ renderer, camera, canvas, cloud, root, bar, spacing }: MeasureOptions) {
    this.camera = camera;
    this.canvas = canvas;
    this.root = root;
    this.bar = bar;
    this.svg = element<SVGSVGElement>('.measure__svg', root);
    this.labelBox = element('.measure__labels', root);
    this.labels = [];
    this.picker = new Picker(renderer, cloud, spacing);
    this.active = false;
    this.mode = 'length';
    this.items = []; // { type: 'length' | 'area', pts: Vector3[] }
    this.draft = [];
    this.hover = null; // { p: Vector3, snap: 'first' | 'point' | null }
    this._pointer = null; // last mouse position to pick on the next frame
    this._down = null;
    this._miss = 0;
    this._v = new THREE.Vector3();
    this._bind();
    this._sync();
  }
  setActive(on: boolean) {
    this.active = on;
    this.bar.hidden = !on;
    this.root.setAttribute('aria-hidden', String(!on));
    this.root.classList.toggle('is-active', on);
    document.body.classList.toggle('is-measuring', on);
    this.draft = [];
    this.hover = null;
    this._sync();
  }
  setMode(mode: Mode) {
    this.mode = mode;
    this.draft = [];
    for (const b of this.bar.querySelectorAll<HTMLButtonElement>('.js-m-mode')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
    this._sync();
  }
  undo() {
    if (this.draft.length) this.draft.pop();
    else this.items.pop();
    this._sync();
  }
  clear() {
    this.items = [];
    this.draft = [];
    this._sync();
  }
  /** Escape: drop the measurement in progress, or leave the tool. Returns true if still active. */
  escape() {
    if (this.draft.length) {
      this.draft = [];
      this._sync();
      return true;
    }
    return false;
  }
  closeArea() {
    if (this.mode !== 'area' || this.draft.length < 3) return;
    this.items.push({ type: 'area', pts: this.draft });
    this.draft = [];
    this._sync();
  }
  _add(hit: Hit) {
    if (this.mode === 'area' && hit.snap === 'first') return this.closeArea();
    this.draft.push(hit.p.clone());
    if (this.mode === 'length' && this.draft.length === 2) {
      this.items.push({ type: 'length', pts: this.draft });
      this.draft = [];
    }
    this._sync();
  }
  _sync() {
    const n = this.draft.length;
    let tip;
    if (this._miss > performance.now()) tip = TIP('miss');
    else if (this.mode === 'length') tip = TIP(n ? 'length1' : 'length0');
    else tip = TIP(n >= 3 ? 'area3' : n ? 'area1' : 'area0');
    element('.js-m-tip', this.bar).textContent = tip;
    element<HTMLButtonElement>('.js-m-close', this.bar).hidden = !(this.mode === 'area' && n >= 3);
    element<HTMLButtonElement>('.js-m-undo', this.bar).disabled = !n && !this.items.length;
    element<HTMLButtonElement>('.js-m-clear', this.bar).disabled = !n && !this.items.length;
  }
  /** Screen position (CSS px) of a world point, or null behind the camera. */
  _screen(p: THREE.Vector3) {
    const v = this._v.copy(p).project(this.camera);
    if (v.z > 1 || v.z < -1) return null;
    return { x: (v.x * 0.5 + 0.5) * this.canvas.clientWidth, y: (-v.y * 0.5 + 0.5) * this.canvas.clientHeight };
  }
  /** Picked point, snapped to the draft's first point or any measured point nearby. */
  _hit(x: number, y: number): Hit | null {
    const cands: Hit[] = [];
    if (this.mode === 'area' && this.draft.length >= 3) cands.push({ p: this.draft[0], snap: 'first' });
    for (const p of this.draft) cands.push({ p, snap: 'point' });
    for (const it of this.items) for (const p of it.pts) cands.push({ p, snap: 'point' });
    for (const c of cands) {
      const s = this._screen(c.p);
      if (s && Math.hypot(s.x - x, s.y - y) < SNAP_PX) return c;
    }
    const p = this.picker.pick(this.camera, x, y);
    return p ? { p, snap: null } : null;
  }
  _bind() {
    const el = this.canvas;
    const pos = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    el.addEventListener('pointerdown', (e) => {
      if (!this.active || !e.isPrimary || e.button !== 0) return;
      this._down = { ...pos(e), t: performance.now(), id: e.pointerId };
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.active || e.pointerType !== 'mouse') return;
      // While dragging the view, no hover picking.
      this._pointer = e.buttons ? null : pos(e);
      if (e.buttons) this.hover = null;
    });
    el.addEventListener('pointerleave', () => {
      this._pointer = null;
      this.hover = null;
    });
    el.addEventListener('pointerup', (e) => {
      const d = this._down;
      this._down = null;
      if (!this.active || !d || d.id !== e.pointerId) return;
      const p = pos(e);
      // A click, not the end of a drag.
      if (Math.hypot(p.x - d.x, p.y - d.y) > 6 || performance.now() - d.t > 600) return;
      const hit = this._hit(p.x, p.y);
      if (!hit) {
        this._miss = performance.now() + 1800;
        this._sync();
        setTimeout(() => this._sync(), 1900);
        return;
      }
      this._add(hit);
      this.hover = e.pointerType === 'mouse' ? hit : null;
    });
    const bar = this.bar;
    for (const b of bar.querySelectorAll<HTMLButtonElement>('.js-m-mode')) b.addEventListener('click', () => this.setMode(b.dataset.mode === 'area' ? 'area' : 'length'));
    element('.js-m-close', bar).addEventListener('click', () => this.closeArea());
    element('.js-m-undo', bar).addEventListener('click', () => this.undo());
    element('.js-m-clear', bar).addEventListener('click', () => this.clear());
  }
  _label(i: number, text: string, s: ScreenPoint, cls: string) {
    let l = this.labels[i];
    if (!l) {
      l = document.createElement('span');
      this.labelBox.appendChild(l);
      this.labels[i] = l;
    }
    l.className = `measure__label ${cls}`;
    if (l.textContent !== text) l.textContent = text;
    l.style.transform = `translate3d(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px, 0) translate(-50%, -50%)`;
    l.hidden = false;
  }
  /** Call every frame after the camera has moved. */
  update() {
    if (!this.active) return;
    if (this._pointer) {
      this.hover = this._hit(this._pointer.x, this._pointer.y);
      this._pointer = null;
    }
    const cam = this.camera;
    const near = cam.near;
    const view = (p: THREE.Vector3) => p.clone().applyMatrix4(cam.matrixWorldInverse);
    const W = this.canvas.clientWidth;
    const H = this.canvas.clientHeight;
    const toPx = (v: THREE.Vector3): [number, number] => {
      const q = v.clone().applyMatrix4(cam.projectionMatrix);
      return [(q.x * 0.5 + 0.5) * W, (-q.y * 0.5 + 0.5) * H];
    };
    // Clip a polyline / polygon (view space) against the near plane.
    const clip = (vs: THREE.Vector3[], closed: boolean) => {
      const out = [];
      const n = vs.length;
      const z = -near * 1.01;
      for (let i = 0; i < (closed ? n : n - 1); i++) {
        const a = vs[i];
        const b = vs[(i + 1) % n];
        const ina = a.z < z;
        const inb = b.z < z;
        if (ina) out.push(a);
        if (ina !== inb) out.push(a.clone().lerp(b, (z - a.z) / (b.z - a.z)));
        if (!closed && i === n - 2 && inb) out.push(b);
      }
      return out.map(toPx);
    };
    const pts = (arr: [number, number][]) => arr.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    let svg = '';
    let li = 0;
    const dot = (p: THREE.Vector3, cls = '') => {
      const s = this._screen(p);
      if (s && view(p).z < -near) svg += `<circle class="m-dot ${cls}" cx="${s.x.toFixed(1)}" cy="${s.y.toFixed(1)}" r="3.5"/>`;
    };
    const label = (p: THREE.Vector3, text: string, cls = '') => {
      const s = view(p).z < -near ? this._screen(p) : null;
      if (s) this._label(li++, text, s, cls);
    };
    const line = (a: THREE.Vector3, b: THREE.Vector3, cls: string) => {
      const c = clip([view(a), view(b)], false);
      if (c.length === 2) svg += `<polyline class="m-halo" points="${pts(c)}"/><polyline class="m-line ${cls}" points="${pts(c)}"/>`;
    };
    for (const it of this.items) {
      if (it.type === 'length') {
        const [a, b] = it.pts;
        line(a, b, '');
        dot(a);
        dot(b);
        label(a.clone().lerp(b, 0.5), fmtLength(a.distanceTo(b)));
      } else {
        const c = clip(it.pts.map(view), true);
        if (c.length >= 3) svg += `<polygon class="m-fill" points="${pts(c)}"/><polygon class="m-halo" points="${pts(c)}"/><polygon class="m-line" points="${pts(c)}"/>`;
        for (const p of it.pts) dot(p);
        const ctr = it.pts.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(it.pts.length);
        label(ctr, fmtArea(polygonArea(it.pts)), 'is-area');
      }
    }
    // Measurement in progress, with the point under the cursor.
    const d = this.draft;
    const h = this.hover;
    if (d.length) {
      const live = h && h.snap !== 'first' ? [...d, h.p] : d;
      if (this.mode === 'area' && live.length >= 3) {
        const c = clip(live.map(view), true);
        if (c.length >= 3) svg += `<polygon class="m-fill is-draft" points="${pts(c)}"/>`;
        const ctr = live.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(live.length);
        label(ctr, fmtArea(polygonArea(live)), 'is-area is-draft');
      }
      for (let i = 0; i < d.length - 1; i++) line(d[i], d[i + 1], '');
      if (h) {
        line(d[d.length - 1], h.p, 'is-draft');
        if (this.mode === 'length') label(d[0].clone().lerp(h.p, 0.5), fmtLength(d[0].distanceTo(h.p)), 'is-draft');
        else if (h.snap !== 'first') label(d[d.length - 1].clone().lerp(h.p, 0.5), fmtLength(d[d.length - 1].distanceTo(h.p)), 'is-draft is-small');
      }
      d.forEach((p, i) => dot(p, i === 0 && this.mode === 'area' && d.length >= 3 ? 'is-first' : ''));
    }
    if (h) {
      const s = this._screen(h.p);
      if (s && view(h.p).z < -near) svg += `<circle class="m-cursor ${h.snap ? 'is-snap' : ''}" cx="${s.x.toFixed(1)}" cy="${s.y.toFixed(1)}" r="${h.snap ? 8 : 6}"/>`;
    }
    this.svg.innerHTML = svg;
    for (let i = li; i < this.labels.length; i++) this.labels[i].hidden = true;
  }
  /** Hide the overlay (labels too) when the tool is off. */
  hideOverlay() {
    this.svg.innerHTML = '';
    for (const l of this.labels) l.hidden = true;
  }
}
