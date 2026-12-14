import vertexShader from './shaders/walls.vert.glsl?raw';
import fragmentShader from './shaders/walls.frag.glsl?raw';
import * as THREE from 'three';
import type { WallSegment } from './types.ts';
import type { CloudUniforms } from './cloud.ts';
import { TypedShaderMaterial } from './material.ts';
/**
 * Wall outlines traced from the scan (tools/prepare_cloud.py, walls.json):
 * every wall face as a frame (bottom, top and both ends), drawn over the
 * cloud. It follows the cloud's storey filter, room cut-away, focus and
 * transitions by sharing those uniforms.
 *
 * WebGL draws GL_LINES 1 px wide whatever the requested width, so each line
 * is a strip of two triangles widened on screen in the vertex shader: a white
 * line of WIDTH px over a slightly wider, faint dark edge that keeps it
 * readable on bright walls.
 */
const WIDTH = 2.2;   // CSS px
const HALO = 2.0;    // extra width of the dark edge, CSS px

export class WallLines {
  res;
  opacity;
  haloOpacity;
  halo;
  line;
  scene;
  count;
  storeys;
  segments;
  _buf;

  /** segments: [storey, x0, z0, x1, z1, y0, y1]; cloudUniforms: the cloud material's. */
  constructor(segments: WallSegment[], cloudUniforms: CloudUniforms) {
    const pos = [], oth = [], cor = [], st = [], idx = [];
    for (const [s, x0, z0, x1, z1, y0, y1] of segments) {
      const a0 = [x0, y0, z0], a1 = [x1, y0, z1], b0 = [x0, y1, z0], b1 = [x1, y1, z1];
      for (const [p, q] of [[a0, a1], [b0, b1], [a0, b0], [a1, b1]]) {
        const i = pos.length / 3;
        // Each vertex holds its own end and the other one. Seen from the far
        // end the line runs the other way, so its offset side is flipped
        // (corner.x = 1); vertices: p-n, p+n, q-n, q+n.
        for (const [me, you, end, side] of [[p, q, 0, -1], [p, q, 0, 1], [q, p, 1, 1], [q, p, 1, -1]] as const) {
          pos.push(...me);
          oth.push(...you);
          cor.push(end, side);
          st.push(s);
        }
        idx.push(i, i + 1, i + 3, i, i + 3, i + 2);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute('other', new THREE.Float32BufferAttribute(oth, 3));
    geometry.setAttribute('corner', new THREE.Float32BufferAttribute(cor, 2));
    this.segments = segments;
    this.storeys = new THREE.Float32BufferAttribute(st, 1);
    geometry.setAttribute('storey', this.storeys);
    geometry.setIndex(idx);
    const u = cloudUniforms;
    this.res = { value: new THREE.Vector2(1, 1) };
    this.opacity = { value: 0 };
    const make = (color: THREE.ColorRepresentation, opacity: THREE.IUniform<number>, width: number) => new TypedShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      // The strip faces either way depending on the line's direction on screen.
      side: THREE.DoubleSide,
      // Drawn over the cloud: the outline of a room stays visible through it.
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uColor: { value: new THREE.Color(color) },
        uOpacity: opacity,
        uWidth: { value: width },
        uRes: this.res,
        uShow1: u.uShow1, uShow2: u.uShow2, uClipY: u.uClipY,
        uFocus: u.uFocus, uFocusR: u.uFocusR, uFocusW: u.uFocusW, uFocusAmt: u.uFocusAmt,
        uExpand: u.uExpand, uScatter: u.uScatter,
      },
    });
    this.haloOpacity = { value: 0 };
    this.halo = make(0x000000, this.haloOpacity, WIDTH + HALO);
    this.line = make(0xffffff, this.opacity, WIDTH);
    this.halo.name = 'CourtyardWallHalo';
    this.line.name = 'CourtyardWalls';
    this.scene = new THREE.Scene();
    for (const [m, order] of [[this.halo, 0], [this.line, 1]] as const) {
      const mesh = new THREE.Mesh(geometry, m);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      this.scene.add(mesh);
    }
    this.count = segments.length;
    this._buf = new THREE.Vector2();
  }
  /** Remap the chosen customer floor to the shader's visible plane. */
  selectFloor(level: number) {
    this.segments.forEach(([floor], i) => this.storeys.array.fill(!level || floor === level ? 0 : 1, i * 16, (i+1) * 16));
    this.storeys.needsUpdate = true;
  }
  /** Draw over whatever is on screen (call after the cloud). */
  render(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
    if (this.opacity.value < 0.01) return;
    const buf = renderer.getDrawingBufferSize(this._buf);
    this.res.value.copy(buf);
    const dpr = renderer.getPixelRatio();
    this.line.uniforms.uWidth.value = WIDTH * dpr;
    this.halo.uniforms.uWidth.value = (WIDTH + HALO) * dpr;
    this.haloOpacity.value = this.opacity.value * 0.35;
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(this.scene, camera);
    renderer.autoClear = auto;
  }
}
