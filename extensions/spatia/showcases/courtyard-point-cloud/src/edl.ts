import vertexShader from './shaders/edl.vert.glsl?raw';
import fragmentShader from './shaders/edl.frag.glsl?raw';
import * as THREE from 'three';
import { TypedShaderMaterial } from './material.ts';

/**
 * Eye-dome lighting: a screen-space pass that darkens pixels lying behind
 * their neighbours (by log depth). Silhouettes and steps in depth get a dark
 * rim, which makes near / far separation in a point cloud much easier to read.
 * The scene is first drawn into an offscreen target with a depth texture.
 */

export class EDLPass {
  radius;
  renderer;
  target;
  material;
  quad;
  camera;

  constructor(renderer: THREE.WebGLRenderer, { strength = 1, radius = 1.5, minStep = 0.08, background = 0x000000 } = {}) {
    this.radius = radius;
    this.renderer = renderer;
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      depthTexture: new THREE.DepthTexture(1, 1),
    });
    this.material = new TypedShaderMaterial({
      name: 'CourtyardEDL',
      vertexShader,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColor: { value: this.target.texture },
        tDepth: { value: this.target.depthTexture },
        uTexel: { value: new THREE.Vector2(1, 1) },
        uRadius: { value: radius },
        // Neighbouring dots on one surface differ a little in depth; only real
        // steps (about 6% of the distance and more) should get shaded.
        uMinStep: { value: minStep },
        uStrength: { value: strength },
        uNear: { value: 0.1 },
        uFar: { value: 100 },
        // Raw values, written as-is like the clear colour on screen.
        uBg: { value: new THREE.Color().setHex(background, THREE.NoColorSpace) },
      },
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  get uniforms() {
    return this.material.uniforms;
  }

  /** Buffer size in pixels; call after renderer.setSize / setPixelRatio. */
  setSize(width: number, height: number) {
    this.target.setSize(width, height);
    this.material.uniforms.uTexel.value.set(1 / width, 1 / height);
    this.material.uniforms.uRadius.value = this.radius * this.renderer.getPixelRatio();
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    const r = this.renderer;
    const u = this.material.uniforms;
    u.uNear.value = camera.near;
    u.uFar.value = camera.far;
    r.setRenderTarget(this.target);
    r.render(scene, camera);
    r.setRenderTarget(null);
    r.render(this.quad, this.camera);
  }
}
