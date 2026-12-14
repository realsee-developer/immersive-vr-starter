import type {
  Box3} from 'three';
import { BufferGeometry, CanvasTexture, Color, Float32BufferAttribute, Group,
  Mesh, MeshBasicMaterial, PlaneBufferGeometry, Vector3,
} from 'three';
export { prepareExhibitGeometry, type PreparedExhibitGeometry } from './model-presentation-geometry.ts';

interface PresentationOptions {
  id: string;
  /** Model bounds after the existing X/Z centring and bottom-to-zero pivot. */
  normalizedBounds: Box3;
  /** True only when prepareExhibitGeometry successfully treated the known scan. */
  cropped?: boolean;
  /** Reporting only: decoration geometry never depends on a saved user scale. */
  displayScale?: number;
}

export interface ModelPresentation {
  /** Add alongside the model pivot, inside the uniformly scaled entry.root. */
  group: Group;
  /** Add to pivot.position.y; entry.root.position continues to mean the floor. */
  modelOffsetY: number;
  metrics: {
    pedestal: { width: number; height: number; depth: number };
    modelLift: number;
    overallHeight: number;
    obscuredBottomHeight: number;
  };
  /** Disposes only this module's resources, never the supplied GLB. */
  dispose(): void;
}

/**
 * Presentation geometry is proportional to the authored model, so changing a
 * saved scale and reopening the tour cannot change the pedestal/model ratio.
 * The optional preview preparation removes the supplied busts' scanned table;
 * their original files and the scene's saved placement remain unchanged.
 */
export function createModelPresentation(options: PresentationOptions): ModelPresentation {
  const { id, normalizedBounds } = options;
  const size = normalizedBounds.getSize(new Vector3());
  const center = normalizedBounds.getCenter(new Vector3());
  if (normalizedBounds.isEmpty() || ![size.x, size.y, size.z, center.x, center.y, center.z].every(Number.isFinite)
    || size.x <= 0 || size.y <= 0 || size.z <= 0) {
    throw new Error('无法为尺寸无效的模型创建展台。');
  }
  const bust = id === 'artwork-1' || id === 'artwork-2';
  const elephant = id === 'artwork-3';
  const croppedBust = bust && options.cropped;
  const footprint = bust ? 1.07 : 1.04;
  // A bust can naturally overhang a narrower pedestal at its shoulders. Size
  // the compact square to the observed head, not the former scan-table envelope.
  const square = Math.max(size.x, size.z) * 0.90;
  const width = croppedBust ? square : size.x * footprint;
  const depth = croppedBust ? square : size.z * footprint;
  const height = size.y * (croppedBust ? 1.16 : bust ? 0.765 : 0.06);
  const overlap = size.y * (croppedBust ? 0.04 : bust ? 0.30 : 0.002);
  const modelOffsetY = height - overlap - normalizedBounds.min.y;
  const group = new Group();
  group.name = `${id} presentation`;
  group.position.set(center.x, 0, center.z);

  const geometries: BufferGeometry[] = [];
  const materials: MeshBasicMaterial[] = [];
  const textures: CanvasTexture[] = [];
  const own = (mesh: Mesh, pickable = true) => {
    geometries.push(mesh.geometry as BufferGeometry);
    const material = mesh.material as MeshBasicMaterial;
    materials.push(material);
    if (!pickable) { mesh.raycast = () => {}; mesh.userData.exhibitDecoration = true; }
    group.add(mesh);
    return mesh;
  };

  const block = (name: string, w: number, h: number, d: number, bottom: number, color: number) => {
    const geometry = beveledBlock(w, h, d, Math.min(w, d, h) * 0.08, color);
    const mesh = own(new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true })));
    mesh.name = name;
    mesh.position.y = bottom;
    return mesh;
  };

  // Subtle per-face colours provide shape without changing Five's lighting.
  const footHeight = height * (bust ? 0.045 : 0.22);
  const capHeight = height * (bust ? 0.045 : 0.22);
  block('Recessed plinth foot', width * 0.975, footHeight, depth * 0.975, 0, 0x827d70);
  block('Stone plinth', width, height - footHeight - capHeight, depth, footHeight, 0xc9c3b4);
  block('Plinth top', width, capHeight, depth, height - capHeight, 0xd8d2c5);

  const shadow = (name: string, w: number, d: number, y: number, opacity: number, rectangular: boolean) => {
    const texture = makeShadowTexture(rectangular);
    if (!texture) return undefined;
    textures.push(texture);
    const mesh = own(new Mesh(new PlaneBufferGeometry(w, d), new MeshBasicMaterial({
      map: texture, transparent: true, opacity, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    })), false);
    mesh.name = name;
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = y;
    return mesh;
  };

  // Keep the transparent edge close to the pedestal: Box3(root) also includes
  // these planes, and a broad shadow must not enlarge selection or hit targets.
  shadow('Soft floor contact shadow', width * 1.08, depth * 1.08, height * 0.002, 0.32, true);
  if (!bust) {
    const contact = shadow('Model contact shadow', size.x * 0.80, size.z * 0.67,
      height + Math.min(height * 0.015, size.y * 0.0004), 0.19, false);
    if (contact && elephant) {
      // The elephant's trunk and ears extend beyond the feet; keep contact under
      // the lower-body footprint measured from the source POSITION vertices.
      contact.position.x = size.x * 0.065;
      contact.position.z = -size.z * 0.16;
    }
  }

  let disposed = false;
  const scale = options.displayScale && Number.isFinite(options.displayScale) && options.displayScale > 0
    ? options.displayScale : 1;
  return {
    group,
    modelOffsetY,
    metrics: {
      pedestal: { width: width * scale, height: height * scale, depth: depth * scale },
      modelLift: modelOffsetY * scale,
      overallHeight: (height - overlap + size.y) * scale,
      obscuredBottomHeight: overlap * scale,
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (group.parent) group.parent.remove(group);
      group.remove(...group.children);
      geometries.forEach(geometry => geometry.dispose());
      materials.forEach(material => material.dispose());
      textures.forEach(texture => texture.dispose());
    },
  };
}

/** A tiny chamfer with baked, neutral directional shading; no renderer changes. */
function beveledBlock(width: number, height: number, depth: number, bevel: number, tint: number): BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const base = new Color(tint);
  const ring = (inset: number, y: number) => [
    new Vector3(-width / 2 + inset, y, -depth / 2 + inset),
    new Vector3(-width / 2 + inset, y, depth / 2 - inset),
    new Vector3(width / 2 - inset, y, depth / 2 - inset),
    new Vector3(width / 2 - inset, y, -depth / 2 + inset),
  ];
  const rings = [ring(bevel, 0), ring(0, bevel), ring(0, height - bevel), ring(bevel, height)];
  const triangle = (a: Vector3, b: Vector3, c: Vector3) => {
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    const tone = 0.83 + Math.max(normal.y, 0) * 0.17 + normal.x * 0.035 + normal.z * 0.045;
    for (const point of [a, b, c]) {
      positions.push(point.x, point.y, point.z);
      colors.push(base.r * tone, base.g * tone, base.b * tone);
    }
  };
  for (let r = 0; r < rings.length - 1; r += 1) {
    for (let i = 0; i < 4; i += 1) {
      const next = (i + 1) % 4;
      const a = rings[r]![i]!; const b = rings[r]![next]!;
      const c = rings[r + 1]![next]!; const d = rings[r + 1]![i]!;
      triangle(a, b, d); triangle(b, c, d);
    }
  }
  const bottom = rings[0]!; const top = rings[3]!;
  triangle(bottom[0]!, bottom[2]!, bottom[1]!); triangle(bottom[0]!, bottom[3]!, bottom[2]!);
  triangle(top[0]!, top[1]!, top[2]!); triangle(top[0]!, top[2]!, top[3]!);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function makeShadowTexture(rectangular: boolean): CanvasTexture | undefined {
  // Geometry remains usable in non-DOM checks or a browser without a 2D canvas.
  if (typeof document === 'undefined') return undefined;
  const canvas = document.createElement('canvas');
  canvas.width = 128; canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) return undefined;
  if (rectangular) {
    // A short rounded falloff follows the plinth footprint. Explicit zero-alpha
    // outer texels prevent a rectangular seam where the shadow plane ends.
    const pixels = context.createImageData(128, 128);
    for (let y = 0; y < 128; y += 1) {
      for (let x = 0; x < 128; x += 1) {
        const dx = Math.max(7 - x, 0, x - 120);
        const dy = Math.max(7 - y, 0, y - 120);
        const falloff = Math.min(1, Math.sqrt(dx * dx + dy * dy) / 7);
        const alpha = 1 - falloff * falloff * (3 - 2 * falloff);
        const i = (y * 128 + x) * 4;
        pixels.data[i] = 32; pixels.data[i + 1] = 27; pixels.data[i + 2] = 20;
        pixels.data[i + 3] = Math.round(217 * alpha);
      }
    }
    context.putImageData(pixels, 0, 0);
  } else {
    const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, 'rgba(35, 29, 20, 0.80)');
    gradient.addColorStop(0.45, 'rgba(35, 29, 20, 0.56)');
    gradient.addColorStop(1, 'rgba(35, 29, 20, 0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 128, 128);
  }
  return new CanvasTexture(canvas);
}
