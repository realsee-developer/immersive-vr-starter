import vertexShader from './shaders/tonemap.vert.glsl?raw';
import fragmentShader from './shaders/tonemap.frag.glsl?raw';
import * as THREE from 'three';
import { TypedShaderMaterial } from './material.ts';

/**
 * Resolves the see-through dots. They are summed into a half-float buffer:
 * rgb = sum of colour x coverage, a = sum of coverage. Here
 *   - the average colour of the stacked dots keeps each surface's own hue,
 *     however many layers overlap (no blow-out on walls seen edge-on);
 *   - coverage 1 - exp(-sum) sets how much of the background they hide
 *     (many small independent dots: the exact limit of stacking them);
 *   - `glow` adds back part of the light beyond that, so dense structure
 *     (wall lines, creases) shines a little;
 *   - a soft shoulder on luminance keeps bright colours from clipping.
 */

export class ToneMapPass {
  renderer;
  target;
  material;
  quad;
  camera;
  _clear;

  constructor(renderer: THREE.WebGLRenderer, { cover = 2, glow = 0.04, exposure = 1, background = 0x000000 } = {}) {
    this.renderer = renderer;
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
    });
    this.material = new TypedShaderMaterial({
      name: 'CourtyardToneMap',
      vertexShader,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tLight: { value: this.target.texture },
        uCover: { value: cover },
        uGlow: { value: glow },
        uExposure: { value: exposure },
        // Raw values, written as-is like the clear colour on screen.
        uBg: { value: new THREE.Color().setHex(background, THREE.NoColorSpace) },
      },
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this._clear = new THREE.Color();
  }

  get uniforms() {
    return this.material.uniforms;
  }

  /** Buffer size in pixels; call after renderer.setSize / setPixelRatio. */
  setSize(width: number, height: number) {
    this.target.setSize(width, height);
  }

  render(scene: THREE.Scene, camera: THREE.Camera) {
    const r = this.renderer;
    const alpha = r.getClearAlpha();
    r.getClearColor(this._clear);
    r.setRenderTarget(this.target);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(scene, camera);
    r.setRenderTarget(null);
    r.setClearColor(this._clear, alpha);
    r.render(this.quad, this.camera);
  }
}
