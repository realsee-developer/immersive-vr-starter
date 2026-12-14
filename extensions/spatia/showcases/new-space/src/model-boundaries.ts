import type { Box3, Mesh } from 'three';
import { BufferGeometry, Vector3, type Object3D } from 'three';
import type { ModelItem, ModelPosition } from './model-contracts';

type Point = { x: number; z: number };
type Triangle = { a: Point; b: Point; c: Point; minX: number; maxX: number; minZ: number; maxZ: number };
type Segment = { a: Point; b: Point; minX: number; maxX: number; minZ: number; maxZ: number; minY: number; maxY: number };
type Rect = { cx: number; cz: number; hx: number; hz: number; cosine: number; sine: number; minY: number; maxY: number; corners: Point[] };
export interface BoundaryResult { item: ModelItem; limited: boolean; reason?: string }
export interface BoundaryValidation { valid: boolean; reason?: string }
export interface ModelBoundaryOptions { floorHeight: number; clearance?: number }
export interface BoundaryInspection extends BoundaryValidation {
  kind: 'valid' | 'unavailable' | 'invalid-size' | 'floor-corner' | 'floor-interior' | 'wall';
  footprint?: { center: [number, number]; half: [number, number]; corners: Array<[number, number]>; minY: number; maxY: number };
  unsupportedPoints?: Array<[number, number]>;
  wallSegmentCount?: number;
  wallSegments?: Array<{ from: [number, number]; to: [number, number]; minY: number; maxY: number }>;
}

const copy = (item: ModelItem): ModelItem => ({ ...item, position: [...item.position] });
const EPSILON = 1e-7;
const CELL = 0.75;
const MAX_STEP = 0.12;
const MAX_STEPS = 160;
const BOUNDARY_MESSAGE = '已到达展厅边界或墙柱，请向展厅内侧移动。';
const LOADING_MESSAGE = '空间边界正在加载，请稍后再调整展品。';

/** Spatial lookup is built once from the public, loaded Three geometry in Five.model.
 * No Work data, private SDK fields, network requests or per-frame room raycasting.
 */
class SpatialIndex<T extends { minX: number; maxX: number; minZ: number; maxZ: number }> {
  private cells = new Map<string, T[]>();
  private broad: T[] = [];
  add(value: T) {
    const minX = Math.floor(value.minX / CELL), maxX = Math.floor(value.maxX / CELL);
    const minZ = Math.floor(value.minZ / CELL), maxZ = Math.floor(value.maxZ / CELL);
    // A giant coarse floor triangle is cheaper in one shared bucket.
    if ((maxX - minX + 1) * (maxZ - minZ + 1) > 2000) { this.broad.push(value); return; }
    for (let x = minX; x <= maxX; x++) for (let z = minZ; z <= maxZ; z++) {
      const key = `${x}:${z}`;
      const bucket = this.cells.get(key);
      if (bucket) bucket.push(value); else this.cells.set(key, [value]);
    }
  }
  at(point: Point): T[] { return [...(this.cells.get(`${Math.floor(point.x / CELL)}:${Math.floor(point.z / CELL)}`) ?? []), ...this.broad]; }
  within(bounds: { minX: number; maxX: number; minZ: number; maxZ: number }): T[] {
    const result = new Set(this.broad);
    for (let x = Math.floor(bounds.minX / CELL); x <= Math.floor(bounds.maxX / CELL); x++) {
      for (let z = Math.floor(bounds.minZ / CELL); z <= Math.floor(bounds.maxZ / CELL); z++) {
        for (const value of this.cells.get(`${x}:${z}`) ?? []) result.add(value);
      }
    }
    return [...result];
  }
}

function envelope(points: Point[]) {
  return { minX: Math.min(...points.map(point => point.x)), maxX: Math.max(...points.map(point => point.x)),
    minZ: Math.min(...points.map(point => point.z)), maxZ: Math.max(...points.map(point => point.z)) };
}
function inTriangle(point: Point, triangle: Triangle): boolean {
  const { a, b, c } = triangle;
  const cross = (one: Point, two: Point) => (two.x - one.x) * (point.z - one.z) - (two.z - one.z) * (point.x - one.x);
  const ab = cross(a, b), bc = cross(b, c), ca = cross(c, a);
  return !((ab < -EPSILON || bc < -EPSILON || ca < -EPSILON) && (ab > EPSILON || bc > EPSILON || ca > EPSILON));
}

function footprint(item: ModelItem, bounds: Box3, clearance: number): Rect {
  const angle = item.rotation * Math.PI / 180;
  const cosine = Math.cos(angle), sine = Math.sin(angle);
  const x = (bounds.min.x + bounds.max.x) * item.scale / 2;
  const z = (bounds.min.z + bounds.max.z) * item.scale / 2;
  const cx = item.position[0] + x * cosine + z * sine;
  const cz = item.position[2] - x * sine + z * cosine;
  const hx = (bounds.max.x - bounds.min.x) * item.scale / 2 + clearance;
  const hz = (bounds.max.z - bounds.min.z) * item.scale / 2 + clearance;
  const transform = (dx: number, dz: number) => ({ x: cx + dx * cosine + dz * sine, z: cz - dx * sine + dz * cosine });
  return { cx, cz, hx, hz, cosine, sine, minY: item.position[1] + bounds.min.y * item.scale,
    maxY: item.position[1] + bounds.max.y * item.scale,
    corners: [transform(-hx, -hz), transform(hx, -hz), transform(hx, hz), transform(-hx, hz)] };
}
function localPoint(point: Point, rect: Rect): Point {
  const x = point.x - rect.cx, z = point.z - rect.cz;
  return { x: x * rect.cosine - z * rect.sine, z: x * rect.sine + z * rect.cosine };
}
function segmentOverlapsRect(segment: Segment, rect: Rect): boolean {
  if (segment.maxY < rect.minY + 0.025 || segment.minY > rect.maxY - 0.025) return false;
  const a = localPoint(segment.a, rect), b = localPoint(segment.b, rect);
  // Slab clipping also catches a pillar whose entire wall segment is inside the footprint.
  let lower = 0, upper = 1;
  for (const [origin, delta, half] of [[a.x, b.x - a.x, rect.hx], [a.z, b.z - a.z, rect.hz]]) {
    if (Math.abs(delta!) < EPSILON) { if (Math.abs(origin!) > half!) return false; continue; }
    const near = (-half! - origin!) / delta!, far = (half! - origin!) / delta!;
    lower = Math.max(lower, Math.min(near, far)); upper = Math.min(upper, Math.max(near, far));
    if (lower > upper) return false;
  }
  return true;
}
const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
function convexHull(points: Point[]): Point[] {
  const ordered = points.slice().sort((a, b) => a.x - b.x || a.z - b.z);
  const half = (values: Point[]) => {
    const result: Point[] = [];
    for (const point of values) {
      while (result.length >= 2 && cross(result[result.length - 2]!, result[result.length - 1]!, point) <= EPSILON) result.pop();
      result.push(point);
    }
    return result.slice(0, -1);
  };
  return [...half(ordered), ...half(ordered.slice().reverse())];
}
function segmentOverlapsPolygon(segment: Segment, polygon: Point[]): boolean {
  const contains = (point: Point) => polygon.every((one, index) => cross(one, polygon[(index + 1) % polygon.length]!, point) >= -EPSILON);
  if (contains(segment.a) || contains(segment.b)) return true;
  return polygon.some((one, index) => {
    const two = polygon[(index + 1) % polygon.length]!;
    if (Math.max(one.x, two.x) < segment.minX || Math.min(one.x, two.x) > segment.maxX
      || Math.max(one.z, two.z) < segment.minZ || Math.min(one.z, two.z) > segment.maxZ) return false;
    return cross(segment.a, segment.b, one) * cross(segment.a, segment.b, two) <= EPSILON
      && cross(one, two, segment.a) * cross(one, two, segment.b) <= EPSILON;
  });
}

/** A loaded triangle's intersection with a horizontal plane, in world coordinates. */
function section(a: Vector3, b: Vector3, c: Vector3, height: number): [Point, Point] | null {
  const intersections: Point[] = [];
  const points = [a, b, c];
  for (let i = 0; i < 3; i++) {
    const one = points[i]!, two = points[(i + 1) % 3]!;
    if ((one.y < height && two.y < height) || (one.y > height && two.y > height) || Math.abs(two.y - one.y) < EPSILON) continue;
    const t = (height - one.y) / (two.y - one.y);
    if (t < 0 || t > 1) continue;
    const point = { x: one.x + (two.x - one.x) * t, z: one.z + (two.z - one.z) * t };
    if (!intersections.some(other => Math.hypot(other.x - point.x, other.z - point.z) < 1e-6)) intersections.push(point);
  }
  return intersections.length >= 2 && Math.hypot(intersections[0]!.x - intersections[1]!.x, intersections[0]!.z - intersections[1]!.z) > 0.005
    ? [intersections[0]!, intersections[1]!] : null;
}

function angleDelta(from: number, to: number) { return ((to - from + 540) % 360) - 180; }
function interpolate(from: ModelItem, to: ModelItem, fraction: number): ModelItem {
  return { ...to, position: from.position.map((value, index) => value + (to.position[index]! - value) * fraction) as ModelPosition,
    rotation: (from.rotation + angleDelta(from.rotation, to.rotation) * fraction + 360) % 360,
    scale: from.scale + (to.scale - from.scale) * fraction };
}

export function createModelBoundaries(room: Object3D, options: ModelBoundaryOptions) {
  let floor = new SpatialIndex<Triangle>();
  let walls = new SpatialIndex<Segment>();
  let floorCount = 0, wallCount = 0;
  let scanned = false, disposed = false, lastAttempt = 0;
  const clearance = Math.max(0.015, Math.min(options.clearance ?? 0.04, 0.2));
  const floorHeight = options.floorHeight;
  const recoveryTargets = new Map<string, { signature: string; start: ModelItem; target: ModelItem; distance: number; dx: number; dz: number }>();
  const unavailableRecovery = new Map<string, string>();
  const invalidate = () => { scanned = false; };
  // These are public Five Model events. Coalesce refinements until the next
  // validation; a tile changing must not leave an old floor/wall index behind.
  for (const event of ['load', 'tileLoad', 'tileUnload']) room.addEventListener(event, invalidate);

  function refresh() {
    if (disposed) return;
    scanned = true; lastAttempt = Date.now(); floorCount = 0; wallCount = 0;
    recoveryTargets.clear();
    unavailableRecovery.clear();
    floor = new SpatialIndex<Triangle>(); walls = new SpatialIndex<Segment>();
    if (!Number.isFinite(floorHeight)) return;
    room.updateMatrixWorld(true);
    const a = new Vector3(), b = new Vector3(), c = new Vector3(), ab = new Vector3(), ac = new Vector3();
    // Floor confidence is a horizontal height band, not the scene's bounding box.
    // Two wall sections catch columns and walls without including ceiling triangles.
    const levels = [floorHeight + 0.32, floorHeight + 1.05];
    room.traverse(object => {
      const mesh = object as Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      const converted = !('getAttribute' in mesh.geometry) ? new BufferGeometry().fromGeometry(mesh.geometry) : undefined;
      const geometry = converted ?? mesh.geometry as BufferGeometry;
      const position = geometry.getAttribute('position');
      if (!position || position.count < 3) { converted?.dispose(); return; }
      const index = geometry.index;
      const count = index ? index.count : position.count;
      const start = Math.max(0, geometry.drawRange.start);
      const end = Math.min(count, Number.isFinite(geometry.drawRange.count) ? start + geometry.drawRange.count : count);
      const read = (vertex: number, target: Vector3) => target.set(position.getX(vertex), position.getY(vertex), position.getZ(vertex)).applyMatrix4(mesh.matrixWorld);
      for (let offset = start; offset + 2 < end; offset += 3) {
        read(index ? index.getX(offset) : offset, a);
        read(index ? index.getX(offset + 1) : offset + 1, b);
        read(index ? index.getX(offset + 2) : offset + 2, c);
        if (![a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z].every(Number.isFinite)) continue;
        const minY = Math.min(a.y, b.y, c.y), maxY = Math.max(a.y, b.y, c.y);
        const normal = ab.copy(b).sub(a).cross(ac.copy(c).sub(a));
        const length = normal.length();
        if (length < 1e-9) continue;
        const vertical = Math.abs(normal.y / length);
        if (vertical >= 0.72 && minY >= floorHeight - 0.24 && maxY <= floorHeight + 0.24) {
          const points = [a, b, c].map(point => ({ x: point.x, z: point.z }));
          const triangle: Triangle = { a: points[0]!, b: points[1]!, c: points[2]!, ...envelope(points) };
          floor.add(triangle); floorCount++;
        }
        if (vertical > 0.72 || maxY - minY < 0.04) continue;
        for (const height of levels) {
          if (height < minY || height > maxY) continue;
          const line = section(a, b, c, height);
          if (!line) continue;
          walls.add({ a: line[0], b: line[1], minY, maxY, ...envelope(line) }); wallCount++;
        }
      }
      converted?.dispose();
    });
  }
  function ensure() {
    // Model loading can complete after the editor. Never cache "no mesh" forever.
    if (!scanned || (!floorCount && Date.now() - lastAttempt >= 500)) refresh();
    return floorCount > 0;
  }
  function supported(point: Point) { return floor.at(point).some(triangle => inTriangle(point, triangle)); }

  function validate(item: ModelItem, bounds: Box3): BoundaryValidation {
    if (disposed || !ensure()) return { valid: false, reason: LOADING_MESSAGE };
    if (!item.placed) return { valid: true };
    if (bounds.isEmpty() || !Number.isFinite(item.scale) || item.scale <= 0 || !item.position.every(Number.isFinite)) return { valid: false, reason: BOUNDARY_MESSAGE };
    const rect = footprint(item, bounds, clearance);
    // Bound work before querying cells for accidentally enormous form inputs.
    if (rect.hx > 100 || rect.hz > 100) return { valid: false, reason: '模型过大，无法完整放进展厅。' };
    if (!rect.corners.every(supported)) return { valid: false, reason: BOUNDARY_MESSAGE };
    const area = envelope(rect.corners);
    if (walls.within(area).some(segment => segmentOverlapsRect(segment, rect))) return { valid: false, reason: BOUNDARY_MESSAGE };
    // Include the entire rectangle, not just its centre or four corners. Walls
    // are checked analytically above; this support lattice also detects floor
    // holes and concave open edges that have no wall mesh.
    const xSteps = Math.max(1, Math.ceil(rect.hx * 2 / 0.18));
    const zSteps = Math.max(1, Math.ceil(rect.hz * 2 / 0.18));
    for (let ix = 0; ix <= xSteps; ix++) for (let iz = 0; iz <= zSteps; iz++) {
      const x = -rect.hx + ix / xSteps * rect.hx * 2, z = -rect.hz + iz / zSteps * rect.hz * 2;
      if (!supported({ x: rect.cx + x * rect.cosine + z * rect.sine, z: rect.cz - x * rect.sine + z * rect.cosine })) {
        return { valid: false, reason: BOUNDARY_MESSAGE };
      }
    }
    return { valid: true };
  }

  /** Explicit developer inspection only; never called by the drag hot path or logged here. */
  function inspect(item: ModelItem, bounds: Box3): BoundaryInspection {
    const result = validate(item, bounds);
    if (disposed || !ensure()) return { ...result, kind: 'unavailable' };
    if (!item.placed) return { ...result, kind: 'valid' };
    if (bounds.isEmpty() || !Number.isFinite(item.scale) || item.scale <= 0 || !item.position.every(Number.isFinite)) return { ...result, kind: 'invalid-size' };
    const rect = footprint(item, bounds, clearance);
    const footprintInfo = { center: [rect.cx, rect.cz] as [number, number], half: [rect.hx, rect.hz] as [number, number],
      corners: rect.corners.map(point => [point.x, point.z] as [number, number]), minY: rect.minY, maxY: rect.maxY };
    if (rect.hx > 100 || rect.hz > 100) return { ...result, kind: 'invalid-size', footprint: footprintInfo };
    if (result.valid) return { ...result, kind: 'valid', footprint: footprintInfo };
    const unsupportedCorners = rect.corners.filter(point => !supported(point));
    if (unsupportedCorners.length) return { ...result, kind: 'floor-corner', footprint: footprintInfo,
      unsupportedPoints: unsupportedCorners.map(point => [point.x, point.z]) };
    const collisions = walls.within(envelope(rect.corners)).filter(segment => segmentOverlapsRect(segment, rect));
    if (collisions.length) return { ...result, kind: 'wall', footprint: footprintInfo, wallSegmentCount: collisions.length,
      wallSegments: collisions.slice(0, 8).map(segment => ({ from: [segment.a.x, segment.a.z], to: [segment.b.x, segment.b.z], minY: segment.minY, maxY: segment.maxY })) };
    const unsupportedPoints: Array<[number, number]> = [];
    const xSteps = Math.max(1, Math.ceil(rect.hx * 2 / 0.18)), zSteps = Math.max(1, Math.ceil(rect.hz * 2 / 0.18));
    for (let ix = 0; ix <= xSteps && unsupportedPoints.length < 8; ix++) for (let iz = 0; iz <= zSteps && unsupportedPoints.length < 8; iz++) {
      const x = -rect.hx + ix / xSteps * rect.hx * 2, z = -rect.hz + iz / zSteps * rect.hz * 2;
      const point = { x: rect.cx + x * rect.cosine + z * rect.sine, z: rect.cz - x * rect.sine + z * rect.cosine };
      if (!supported(point)) unsupportedPoints.push([point.x, point.z]);
    }
    return { ...result, kind: 'floor-interior', footprint: footprintInfo, unsupportedPoints };
  }

  /** Deliberate repair/search operation only, never automatically saves or moves a model. */
  function nearestValid(item: ModelItem, bounds: Box3, maxDistance = 6): ModelItem | null {
    if (disposed || !ensure() || !Number.isFinite(maxDistance) || maxDistance < 0) return null;
    const seed = { ...copy(item), placed: true };
    if (validate(seed, bounds).valid) return seed;
    const limit = Math.min(maxDistance, 20), ringStep = 0.12;
    let best: ModelItem | null = null;
    let bestDistance = Infinity;
    const consider = (x: number, z: number) => {
      const distance = Math.hypot(x - seed.position[0], z - seed.position[2]);
      if (distance > limit || distance >= bestDistance - 1e-8) return;
      const candidate = { ...seed, position: [x, seed.position[1], z] as ModelPosition };
      if (validate(candidate, bounds).valid) { best = candidate; bestDistance = distance; }
    };
    for (let radius = Math.min(ringStep, limit); radius <= limit + 1e-8 && !best && radius > 0; radius = Math.min(radius + ringStep, limit)) {
      const count = Math.max(16, Math.ceil(Math.PI * 2 * radius / 0.16));
      for (let index = 0; index < count; index++) {
        const angle = index / count * Math.PI * 2;
        consider(seed.position[0] + Math.cos(angle) * radius, seed.position[2] + Math.sin(angle) * radius);
      }
      if (radius === limit) break;
    }
    if (!best) return null;
    // Refine around the first valid ring, then approach the exact safe edge.
    // Every candidate is independently checked; no original layout is changed.
    for (let step = ringStep / 2; step >= 0.007; step /= 2) {
      const anchor = best as ModelItem;
      for (const x of [-step, 0, step]) for (const z of [-step, 0, step]) consider(anchor.position[0] + x, anchor.position[2] + z);
    }
    let lower = 0, upper = 1;
    const target = best as ModelItem;
    for (let index = 0; index < 12; index++) {
      const mid = (lower + upper) / 2;
      const candidate = interpolate(seed, target, mid);
      if (validate(candidate, bounds).valid) { upper = mid; best = candidate; } else lower = mid;
    }
    return copy(best);
  }

  function violations(item: ModelItem, bounds: Box3) {
    const rect = footprint(item, bounds, clearance);
    let missing = 0;
    const xSteps = Math.max(1, Math.ceil(rect.hx * 2 / 0.18)), zSteps = Math.max(1, Math.ceil(rect.hz * 2 / 0.18));
    if (xSteps * zSteps > 100000) return { missing: Infinity, wallLength: Infinity, segments: [] as Segment[] };
    for (let ix = 0; ix <= xSteps; ix++) for (let iz = 0; iz <= zSteps; iz++) {
      const x = -rect.hx + ix / xSteps * rect.hx * 2, z = -rect.hz + iz / zSteps * rect.hz * 2;
      if (!supported({ x: rect.cx + x * rect.cosine + z * rect.sine, z: rect.cz - x * rect.sine + z * rect.cosine })) missing++;
    }
    let wallLength = 0;
    const segments: Segment[] = [];
    for (const segment of walls.within(envelope(rect.corners))) {
      if (!segmentOverlapsRect(segment, rect)) continue;
      segments.push(segment);
      const a = localPoint(segment.a, rect), b = localPoint(segment.b, rect);
      let lower = 0, upper = 1;
      for (const [origin, delta, half] of [[a.x, b.x - a.x, rect.hx], [a.z, b.z - a.z, rect.hz]]) {
        if (Math.abs(delta!) < EPSILON) continue;
        const one = (-half! - origin!) / delta!, two = (half! - origin!) / delta!;
        lower = Math.max(lower, Math.min(one, two)); upper = Math.min(upper, Math.max(one, two));
      }
      wallLength += Math.max(0, upper - lower) * Math.hypot(b.x - a.x, b.z - a.z);
    }
    return { missing, wallLength, segments };
  }

  function recover(previous: ModelItem, candidate: ModelItem, bounds: Box3): BoundaryResult {
    const validity = validate(candidate, bounds);
    if (validity.valid) { recoveryTargets.delete(previous.id); return { item: copy(candidate), limited: false }; }
    if (candidate.rotation !== previous.rotation || candidate.scale !== previous.scale || !previous.placed) {
      return { item: copy(previous), limited: true, reason: validity.reason };
    }
    const signature = [previous.rotation, previous.scale, previous.position[1], ...bounds.min.toArray(), ...bounds.max.toArray()].join(':');
    let recovery = recoveryTargets.get(previous.id);
    if (recovery?.signature !== signature) recovery = undefined;
    if (recovery) {
      const px = previous.position[0] - recovery.start.position[0], pz = previous.position[2] - recovery.start.position[2];
      // An undo or another editor action can leave the cached repair path.
      if (Math.abs(px * recovery.dz - pz * recovery.dx) > 0.025) recovery = undefined;
    }
    if (!recovery) {
      const failedSignature = `${signature}:${previous.position[0]}:${previous.position[2]}`;
      if (unavailableRecovery.get(previous.id) === failedSignature) return { item: copy(previous), limited: true, reason: validity.reason };
      const target = nearestValid(previous, bounds);
      if (!target) {
        unavailableRecovery.set(previous.id, failedSignature);
        return { item: copy(previous), limited: true, reason: validity.reason };
      }
      unavailableRecovery.delete(previous.id);
      const dx = target.position[0] - previous.position[0], dz = target.position[2] - previous.position[2];
      const distance = Math.hypot(dx, dz);
      if (distance <= 1e-6) return { item: copy(previous), limited: true, reason: validity.reason };
      recovery = { signature, start: copy(previous), target, distance, dx: dx / distance, dz: dz / distance };
      recoveryTargets.set(previous.id, recovery);
    }
    const progress = (position: ModelPosition) => (position[0] - recovery.start.position[0]) * recovery.dx + (position[2] - recovery.start.position[2]) * recovery.dz;
    const before = Math.max(0, progress(previous.position));
    const desired = Math.min(recovery.distance, progress(candidate.position));
    if (desired <= before + 1e-7) return { item: copy(previous), limited: true, reason: '当前展品与墙柱重叠，请向展厅内可放置的方向移回。' };
    let accepted = copy(previous), prior = violations(previous, bounds);
    const steps = Math.min(80, Math.max(1, Math.ceil((desired - before) / 0.08)));
    for (let step = 1; step <= steps; step++) {
      const distance = before + (desired - before) * step / steps;
      const next = interpolate(recovery.start, recovery.target, distance / recovery.distance);
      const nextViolation = violations(next, bounds);
      // While repairing an already invalid legacy draft, preserve or reduce
      // both unsupported floor area and wall overlap; never push it farther out.
      if (nextViolation.missing > prior.missing || nextViolation.wallLength > prior.wallLength + 0.0001) break;
      const priorSegments = new Set(prior.segments);
      // Newly met segments must belong to the same adjacent wall surface.
      // Reducing overlap with one pillar cannot justify entering another one.
      if (nextViolation.segments.some(segment => !priorSegments.has(segment) && !prior.segments.some(old =>
        segment.maxX + 0.08 >= old.minX && segment.minX - 0.08 <= old.maxX
        && segment.maxZ + 0.08 >= old.minZ && segment.minZ - 0.08 <= old.maxZ))) break;
      accepted = next; prior = nextViolation;
    }
    const repaired = validate(accepted, bounds).valid;
    if (repaired) recoveryTargets.delete(previous.id);
    return { item: accepted, limited: true, reason: repaired ? BOUNDARY_MESSAGE : '原布置与墙柱重叠，正在向最近的可放置区域移回。' };
  }

  function sweep(previous: ModelItem, candidate: ModelItem, bounds: Box3): BoundaryResult {
    const radius = Math.hypot(Math.max(Math.abs(bounds.min.x), Math.abs(bounds.max.x)), Math.max(Math.abs(bounds.min.z), Math.abs(bounds.max.z)));
    const travel = Math.hypot(...candidate.position.map((value, index) => value - previous.position[index]!))
      + Math.abs(angleDelta(previous.rotation, candidate.rotation)) * Math.PI / 180 * radius * Math.max(previous.scale, candidate.scale)
      + Math.abs(candidate.scale - previous.scale) * radius;
    const requestedSteps = Math.max(1, Math.ceil(travel / MAX_STEP));
    const steps = Math.min(MAX_STEPS, requestedSteps);
    let accepted = copy(previous), fraction = 0;
    const motionValidity = (from: ModelItem, to: ModelItem): BoundaryValidation => {
      const validity = validate(to, bounds);
      if (!validity.valid) return validity;
      const first = footprint(from, bounds, clearance), second = footprint(to, bounds, clearance);
      const hull = convexHull([...first.corners, ...second.corners]);
      const minY = Math.min(first.minY, second.minY), maxY = Math.max(first.maxY, second.maxY);
      // Check the swept area as well as endpoints: a sub-centimetre wall cannot
      // be skipped even by a tiny model or a single large pointer event.
      if (walls.within(envelope(hull)).some(segment => segment.maxY >= minY + 0.025
        && segment.minY <= maxY - 0.025 && segmentOverlapsPolygon(segment, hull))) return { valid: false, reason: BOUNDARY_MESSAGE };
      return validity;
    };
    for (let step = 1; step <= steps; step++) {
      const nextFraction = step / requestedSteps;
      const next = interpolate(previous, candidate, nextFraction);
      const validity = motionValidity(accepted, next);
      if (!validity.valid) {
        let lower = fraction, upper = nextFraction;
        for (let refine = 0; refine < 7; refine++) {
          const mid = (lower + upper) / 2;
          const middle = interpolate(previous, candidate, mid);
          if (motionValidity(accepted, middle).valid) { lower = mid; accepted = middle; } else upper = mid;
        }
        return { item: accepted, limited: true, reason: validity.reason };
      }
      accepted = next; fraction = nextFraction;
    }
    return { item: accepted, limited: steps < requestedSteps, reason: steps < requestedSteps ? BOUNDARY_MESSAGE : undefined };
  }
  function constrain(previous: ModelItem, candidate: ModelItem, bounds: Box3): BoundaryResult {
    if (disposed || !ensure()) return { item: copy(previous), limited: true, reason: LOADING_MESSAGE };
    if (!previous.placed || !validate(previous, bounds).valid) {
      // An old browser draft may predate boundaries; permit an explicit move
      // back into the room, never silently rewrite the published baseline.
      return recover(previous, candidate, bounds);
    }
    const result = sweep(previous, candidate, bounds);
    if (!result.limited || previous.rotation !== candidate.rotation || previous.scale !== candidate.scale) return result;
    // Retain a tangent component at a wall instead of sticking when a pointer
    // keeps travelling diagonally outwards. These alternatives are swept too.
    const xOnly = { ...candidate, position: [candidate.position[0], result.item.position[1], result.item.position[2]] as ModelPosition };
    const zOnly = { ...candidate, position: [result.item.position[0], result.item.position[1], candidate.position[2]] as ModelPosition };
    const alternatives = [result.item, sweep(result.item, xOnly, bounds).item, sweep(result.item, zOnly, bounds).item];
    alternatives.sort((one, two) => Math.hypot(one.position[0] - candidate.position[0], one.position[2] - candidate.position[2])
      - Math.hypot(two.position[0] - candidate.position[0], two.position[2] - candidate.position[2]));
    return { item: copy(alternatives[0]!), limited: true, reason: result.reason };
  }
  return {
    constrain, validate, inspect, nearestValid, refresh,
    get ready() { return !disposed && ensure(); },
    get diagnostics() { return { floorTriangles: floorCount, wallSegments: wallCount }; },
    dispose() {
      disposed = true;
      for (const event of ['load', 'tileLoad', 'tileUnload']) room.removeEventListener(event, invalidate);
      floor = new SpatialIndex<Triangle>(); walls = new SpatialIndex<Segment>(); floorCount = 0; wallCount = 0;
      recoveryTargets.clear();
      unavailableRecovery.clear();
    },
  };
}
