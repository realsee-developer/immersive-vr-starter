import vertexShader from './shaders/panorama.vert.glsl?raw';
import innerFrag from './shaders/panorama.frag.glsl?raw';
import rimFrag from './shaders/panorama-rim.frag.glsl?raw';
import * as THREE from 'three';
import { TypedShaderMaterial } from './material.ts';
import { lookDir, type CameraRig } from './rig.ts';
import type { Room } from './types.ts';
/**
 * Sphere panorama: the room's equirectangular photo on the inside of a unit
 * sphere. It has no camera state of its own: every frame it copies the
 * point-cloud rig (heading, pitch, distance to the station), and dragging,
 * the wheel or a pinch here drive that same rig. So turning or zooming either
 * view moves both.
 *
 * Zoom maps the cloud camera's distance to the station onto the panorama
 * camera's distance to the sphere centre: at the room's default view the
 * sphere is seen from outside as a ball; zooming in moves into it, and at the
 * closest zoom the camera stands at the centre (a normal 360 view).
 */

// Inside: the photo. Column u of the image is at azimuth a0 + 2*pi*u*dir
// (see tools/export_rooms.py, pano_heading). On SphereGeometry the azimuth
// atan2(z, x) is pi - 2*pi*uv.x, so u is linear in uv.x (no seam with
// RepeatWrapping) and v equals uv.y.

// Outside: a faint glass rim.

const R0 = 2.4; // panorama camera distance at the room's default view
export class SpherePano {
  canvas;
  rig;
  onInteract;
  renderer;
  scene;
  camera;
  loader;
  active;
  outside;
  inner;
  rim;
  _target;
  _dir;
  private _token: object | null = null;
  private _ball = false;

  constructor(canvas: HTMLCanvasElement, rig: CameraRig, { onInteract }: { onInteract?: () => void } = {}) {
    this.canvas = canvas;
    this.rig = rig;
    this.onInteract = onInteract;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setClearColor(0x000000, 0);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 2, 0.01, 30);
    this.loader = new THREE.TextureLoader();
    this.active = false;
    this.outside = 1;
    const geo = new THREE.SphereGeometry(1, 128, 64);
    this.inner = new THREE.Mesh(geo, new TypedShaderMaterial({
      name: 'CourtyardPanorama',
      vertexShader,
      fragmentShader: innerFrag,
      side: THREE.BackSide,
      uniforms: { tPano: { value: null as THREE.Texture | null }, uA0: { value: 0 }, uDir: { value: 1 }, uOutside: { value: 1 } },
    }));
    this.rim = new THREE.Mesh(geo, new TypedShaderMaterial({
      name: 'CourtyardPanoramaRim',
      vertexShader,
      fragmentShader: rimFrag,
      side: THREE.FrontSide,
      transparent: true,
      depthWrite: false,
      uniforms: { uOutside: { value: 1 } },
    }));
    this.rim.renderOrder = 1;
    this.scene.add(this.inner, this.rim);
    this._target = new THREE.Vector3();
    this._dir = new THREE.Vector3();
    this._bind();
    new ResizeObserver(() => this.resize()).observe(canvas);
  }
  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
  /** Show a room's panorama. */
  show(room: Room) {
    this.active = true;
    const { a0 = 0, dir = 1 } = room.pano ?? {};
    const u = this.inner.material.uniforms;
    u.uA0.value = a0;
    u.uDir.value = dir;
    // A previous station's image must not remain visible while its replacement loads.
    u.tPano.value?.dispose();
    u.tPano.value = null;
    const token = (this._token = {});
    const apply = (tex: THREE.Texture) => {
      if (this._token !== token) return tex.dispose();
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      u.tPano.value?.dispose?.();
      u.tPano.value = tex;
    };
    // Sidebar thumbnails are ordinary images. On this CDN their cached
    // no-CORS response cannot be reused by TextureLoader. Load the separate
    // full panorama directly as a CORS texture, independently of thumbnails.
    this.loader.load(room.photo, apply);
  }
  hide() {
    this.active = false;
  }
  /** Radians of turn per pixel of drag from inside: the photo follows the pointer. */
  _perPx() {
    return Math.max(THREE.MathUtils.degToRad(this.camera.fov), 1.4) / this.canvas.clientHeight;
  }
  _bind() {
    const c = this.canvas;
    const pts = new Map<number, { x: number; y: number }>();
    let last = { x: 0, y: 0, d: 1 };
    const read = () => {
      const p = [...pts.values()];
      const x = p.reduce((s, q) => s + q.x, 0) / p.length;
      const y = p.reduce((s, q) => s + q.y, 0) / p.length;
      const d = p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0;
      return { x, y, d };
    };
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      last = read();
      // Seen from outside the sphere is a ball: drag it like the cloud, so its
      // near face follows the pointer. From inside, drag the photo instead.
      // Decided once per gesture so the direction never flips mid-drag.
      if (pts.size === 1) this._ball = this.outside > 0.5;
      this.rig.grab('pano');
      c.classList.add('is-dragging');
      this.onInteract?.();
    });
    c.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const g = read();
      if (pts.size > 1) {
        if (g.d > 0 && last.d > 0) this.rig.zoom(last.d / g.d);
      } else {
        const dx = g.x - last.x;
        const dy = g.y - last.y;
        if (this._ball) {
          const k = 2.4 / this.canvas.clientHeight; // ~ball diameter 0.8 h
          this.rig.rotate(dx * k, -dy * k);
        } else {
          // Drag the photo: dragging right brings what is on the left into
          // view (the view turns left); dragging down looks up.
          const k = this._perPx();
          this.rig.rotate(-dx * k, dy * k);
        }
      }
      last = g;
    });
    const end = (e: PointerEvent) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      c.releasePointerCapture?.(e.pointerId);
      if (pts.size) {
        last = read();
        return;
      }
      this.rig.release('pano');
      c.classList.remove('is-dragging');
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.onInteract?.();
      const k = e.ctrlKey ? 0.01 : 0.0015;
      const dy = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
      this.rig.zoom(Math.exp(THREE.MathUtils.clamp(dy * k, -0.5, 0.5)));
    }, { passive: false });
    // Keyboard while focused: arrows turn and tilt, +/- zoom.
    c.tabIndex = 0;
    c.addEventListener('keydown', (e) => {
      const keys: Record<string, () => void> = {
        ArrowLeft: () => this.rig.rotate(-0.2, 0),
        ArrowRight: () => this.rig.rotate(0.2, 0),
        ArrowUp: () => this.rig.rotate(0, 0.12),
        ArrowDown: () => this.rig.rotate(0, -0.12),
        '+': () => this.rig.zoom(0.8),
        '=': () => this.rig.zoom(0.8),
        '-': () => this.rig.zoom(1.25),
      };
      const fn = keys[e.key];
      if (!fn) return;
      e.stopPropagation();
      e.preventDefault();
      this.onInteract?.();
      fn();
    });
  }
  update() {
    const s = this.rig.station;
    if (!this.active || !s) return;
    const { heading, pitch, dist } = this.rig.cur;
    // Cloud distance -> panorama camera distance (0 = sphere centre).
    const r = R0 * THREE.MathUtils.clamp((dist - s.dMin) / (s.d0 - s.dMin), 0, 2.5);
    const o = THREE.MathUtils.smoothstep(r, 0.7, 1.8);
    this.outside = o;
    this.inner.material.uniforms.uOutside.value = o;
    this.rim.material.uniforms.uOutside.value = o;
    const cam = this.camera;
    const fov = THREE.MathUtils.lerp(80, 50, o);
    if (Math.abs(cam.fov - fov) > 1e-3) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    const f = lookDir(heading, pitch, this._dir);
    cam.position.copy(f).multiplyScalar(-r);
    cam.lookAt(this._target.copy(cam.position).add(f));
    this.renderer.render(this.scene, cam);
  }
}
