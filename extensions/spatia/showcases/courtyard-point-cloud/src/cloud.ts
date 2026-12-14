import * as THREE from 'three';
import { TypedShaderMaterial } from './material.ts';
import { additiveVertex, additiveFragment, solidVertex, solidFragment } from './point-shaders.ts';
import { lookUniforms, LOOK1 } from './look.ts';
// Look 1 (round 5): dot diameter (m) on flat surfaces, ~30% of the grid pitch
// (30 mm desktop, 60 mm mobile).
const POINT_SIZE_1 = { desktop: 0.009, mobile: 0.017 };

/** Fetch with download progress (0..1). */
async function fetchWithProgress(url: string, onProgress: (progress: number) => void) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body) return new Uint8Array(await res.arrayBuffer());
  // Content-Length can describe the compressed transfer, while fetch exposes
  // decoded bytes. Allocate from bytes actually received, not that header.
  const chunks: Uint8Array[] = [];
  const reader = res.body.getReader();
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    if (total) onProgress(Math.min(got / total, 1));
  }
  const out = new Uint8Array(got);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  onProgress(1);
  return out;
}

/** The files are gzip-compressed; a server may already have decoded them. */
async function gunzip(bytes: Uint8Array<ArrayBuffer>) {
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Parse the "PCB3" format written by tools/prepare_cloud.py (byte planes). */
function parse(bytes: Uint8Array<ArrayBuffer>) {
  if (bytes.byteLength < 32) throw new Error('Incomplete point cloud header');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = String.fromCharCode(...bytes.subarray(0, 4));
  if (magic !== 'PCB3') throw new Error('Unknown point cloud format');
  const n = view.getUint32(4, true);
  if (!n || bytes.byteLength !== 32 + n * 11) throw new Error('Invalid point cloud byte planes');
  const box: number[] = [];
  for (let i = 0; i < 6; i++) box.push(view.getFloat32(8 + i * 4, true));
  if (!box.every(Number.isFinite) || box.slice(0, 3).some((v,i) => v > box[i+3])) throw new Error('Invalid point cloud bounds');
  const plane = (i: number) => bytes.subarray(32 + i * n, 32 + (i + 1) * n);

  const positions = new Uint16Array(n * 3);
  for (let a = 0; a < 3; a++) {
    const hi = plane(a * 2);
    const lo = plane(a * 2 + 1);
    for (let i = 0; i < n; i++) positions[i * 3 + a] = (hi[i] << 8) | lo[i];
  }
  const colors = new Uint8Array(n * 3);
  for (let a = 0; a < 3; a++) {
    const src = plane(6 + a);
    for (let i = 0; i < n; i++) colors[i * 3 + a] = src[i];
  }
  const kind = plane(9).slice();
  const edge = plane(10).slice();
  return { count: n, min: box.slice(0, 3), max: box.slice(3), positions, colors, kind, edge };
}

/**
 * opaque: solid dots that hide what is behind them (the round-4 look; also
 * needed by the EDL pass, which reads depth). Default: additive, see-through.
 */
export async function loadCloud(url: string | Uint8Array<ArrayBuffer>, onProgress: (progress: number) => void, { mobile = false, opaque = false } = {}) {
  const bytes = typeof url === 'string' ? await fetchWithProgress(url, onProgress) : url;
  const data = parse(await gunzip(bytes));

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(data.positions, 3, true));
  geometry.setAttribute('color', new THREE.BufferAttribute(data.colors, 3, true));
  geometry.setAttribute('kind', new THREE.BufferAttribute(data.kind, 1, false));
  geometry.setAttribute('edge', new THREE.BufferAttribute(data.edge, 1, true));

  const material = new TypedShaderMaterial({
    name: 'CourtyardAdditivePoints',
    vertexShader: additiveVertex,
    fragmentShader: additiveFragment,
    vertexColors: true,
    // See-through: each dot adds colour x coverage (rgb) and coverage (alpha);
    // src/tonemap.ts resolves the sums, so no draw order is needed.
    ...(opaque
      ? { transparent: false, depthTest: true, depthWrite: true }
      : {
        transparent: true, depthTest: false, depthWrite: false,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      }),
    uniforms: {
      ...lookUniforms(THREE, mobile),
      uOpaque: { value: opaque ? 1 : 0 },
      uDebug: { value: 0 },
      uMin: { value: new THREE.Vector3(...data.min) },
      uMax: { value: new THREE.Vector3(...data.max) },
      uTime: { value: 0 },
      uScale: { value: 1 },
      uScatter: { value: 1 },
      // Transition "breath": spread out from uOrigin (0 = at rest).
      uExpand: { value: 0 },
      uOrigin: { value: new THREE.Vector3() },
      // Same raw values as the renderer's clear colour (see main.ts BG).
      uBg: { value: new THREE.Color().setHex(0x07080a, THREE.NoColorSpace) },
      uDrift: { value: 1 },
      // Storey filter: visibility of 1F / 2F points (main.ts setStorey).
      uShow1: { value: 1 },
      uShow2: { value: 1 },
      uCeil: { value: 1 }, // ceilings hidden with a single storey, to see into the rooms
      // 1 in the global view (main.ts): look 1 keeps far dots at full strength.
      uOverview: { value: 1 },
      uClipY: { value: 30 },
      uLevel: { value: 0 },
      uLow: { value: 0 },
      uHigh: { value: 0 },
      // Focus: full detail inside uFocusR, then over uFocusW metres points
      // shrink, thin out, pale and fade. uFocusAmt 0 disables it.
      uFocus: { value: new THREE.Vector3() },
      uFocusR: { value: 6 },
      uFocusW: { value: 8 },
      uFocusAmt: { value: 1 },
      // Depth fade: past uDepthRef (camera-to-target distance) dots dim and
      // shrink. uDepthAmt 0 disables it.
      uDepthRef: { value: 10 },
      uDepthAmt: { value: 1 },
    },
  });

  // Look 1: the round-5 solid, depth-tested dots. It shares look 2's uniform
  // objects, so everything main.ts animates on `material` drives both.
  const material1 = new TypedShaderMaterial({
    name: 'CourtyardSolidPoints',
    vertexShader: solidVertex,
    fragmentShader: solidFragment,
    vertexColors: true,
    transparent: false,
    depthTest: true,
    depthWrite: true,
    uniforms: {
      ...material.uniforms,
      uSize: { value: mobile ? POINT_SIZE_1.mobile : POINT_SIZE_1.desktop },
      uGain1: { value: new THREE.Vector2(LOOK1.floor, LOOK1.wall) },
      uEdge1: { value: LOOK1.edge },
    },
  });
  const points = new THREE.Points<THREE.BufferGeometry, typeof material | typeof material1>(geometry, material);
  // Positions are decoded in the shader, so the CPU-side bounds are meaningless.
  points.frustumCulled = false;
  let look: 1 | 2 = 2;
  return {
    points, material, count: data.count, min: data.min, max: data.max,
    get look() { return look; },
    /** 1 = round-5 look, 2 = current look. */
    setLook(n: number) {
      look = n === 1 ? 1 : 2;
      points.material = look === 1 ? material1 : material;
    },
  };
}

export type PointCloud = Awaited<ReturnType<typeof loadCloud>>;
export type CloudUniforms = PointCloud['material']['uniforms'];
