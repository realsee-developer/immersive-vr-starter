import { Raycaster, Vector3, type Box3 } from 'three';
import type { Five } from '@realsee/five';
import type { ModelItem } from './model-contracts';
import { copyModelItem } from './model-transform.ts';

type View = { eye: Vector3; ground: Vector3 };
export interface TeamFloor {
  height: number;
  heading: number;
  views: View[];
}

/** Use the entrance floor only. Never apply the source gallery's origin or floor datum. */
export function entranceFloor(five: Five): TeamFloor | undefined {
  const state = five.getCurrentState();
  const entrance = five.observers.find(o => o.panoIndex === state.panoIndex);
  if (!entrance) return;
  const height = entrance.getWorldStandingPosition().y;
  if (!Number.isFinite(height)) return;
  const views = [entrance, ...five.observers.filter(o => o !== entrance && o.floorIndex === entrance.floorIndex)]
    .filter(o => o.active || o.loadable)
    .map(o => ({ eye: o.getWorldPosition(), ground: o.getWorldStandingPosition() }))
    .filter(({ eye, ground }) => Math.abs(ground.y - height) <= 0.24 && eye.y > ground.y &&
      [...eye.toArray(), ...ground.toArray()].every(Number.isFinite));
  if (views.length && Number.isFinite(state.longitude)) return { height, views, heading: state.longitude };
}

interface Placement {
  item: ModelItem;
  localBounds: Box3;
}

export function unplacedExhibits<T extends ModelItem>(items: T[], floor: TeamFloor): T[] {
  const { ground } = floor.views[0]!;
  return items.map(item => ({
    ...item, position: [ground.x, ground.y, ground.z], rotation: 0, placed: false,
  }));
}

function radius(bounds: Box3, scale: number) {
  const size = bounds.getSize(new Vector3());
  return Math.hypot(size.x, size.z) * scale / 2;
}

/** Suggest an editable placement near a real capture. Unsupported objects stay in the tray. */
export function suggestPlacement(
  entry: Placement, floor: TeamFloor, previous: Iterable<Placement>,
  groundAt: (x: number, z: number, height: number) => Vector3 | null,
  valid: (candidate: ModelItem, bounds: Box3) => boolean,
  visible: (eye: Vector3, center: Vector3) => boolean,
): ModelItem {
  const { item, localBounds } = entry;
  const used = [...previous].filter(e => e.item.placed).map(e => ({
    position: e.item.position, radius: radius(e.localBounds, e.item.scale),
  }));
  const candidate = copyModelItem(item);
  const elephant = item.id === 'artwork-3';
  const front = elephant ? -Math.PI / 4 : Math.atan2(0.5, 1);
  const turn = item.id === 'artwork-2' ? Math.PI / 2 : 0;
  // Bound work even for a tour with hundreds of capture points.
  const step = Math.max(1, Math.ceil(floor.views.length / 24));
  const views = floor.views.filter((_, index) => index % step === 0);
  // The original elephant spans several metres. Allow a tabletop-size draft in smaller rooms.
  const scales = elephant ? [1, 0.75, 0.5, 0.35, 0.25, 0.18] : [1, 0.75, 0.5];
  for (const fraction of scales) {
    candidate.scale = item.scale * fraction;
    const r = radius(localBounds, candidate.scale);
    const distance = Math.max(fraction < 0.35 ? 1.25 : 1.8, r * 2.4);
    for (const { eye, ground } of views) {
      for (const offset of [0, -2, 2, -4, 4, -6, 6, 8, -1, 1, -3, 3, -5, 5, -7, 7]) {
        const angle = floor.heading + offset * Math.PI / 8;
        const x = ground.x - Math.sin(angle) * distance;
        const z = ground.z - Math.cos(angle) * distance;
        if (used.some(other => Math.hypot(x - other.position[0], z - other.position[2]) < r + other.radius + 0.15)) continue;
        if (floor.views.some(view => Math.hypot(x - view.eye.x, z - view.eye.z) < r + 0.1)) continue;
        const point = groundAt(x, z, ground.y);
        if (!point || Math.abs(point.y - floor.height) > 0.24) continue;
        candidate.position = [x, point.y, z];
        candidate.rotation = ((angle - front + turn) * 180 / Math.PI % 360 + 360) % 360;
        candidate.placed = true;
        if (!valid(candidate, localBounds)) continue;
        const center = new Vector3(x, point.y + localBounds.getCenter(new Vector3()).y * candidate.scale, z);
        if (visible(eye, center)) return candidate;
      }
    }
  }
  return item;
}

export function clearView(five: Five, eye: Vector3, center: Vector3) {
  const delta = center.clone().sub(eye);
  const ray = new Raycaster(eye, delta.clone().normalize(), 0.05, delta.length() - 0.1);
  return !five.model.intersectRaycaster(ray).some(hit => hit.distance >= ray.near && hit.distance < ray.far);
}
