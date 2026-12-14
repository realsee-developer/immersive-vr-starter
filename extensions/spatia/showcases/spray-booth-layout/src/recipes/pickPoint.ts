import type { Five, Intersection } from "@realsee/five";
import type { Raycaster } from "three";

/** Opt in while a placement tool is active; the returned cleanup restores it. */
export function watchPickedPoint(
  five: Five,
  onPick: (hit: Intersection | null) => void,
  filter?: (hit: Intersection) => boolean,
): () => void {
  return five.on("gesture.tap", (event) => {
    // Prevent this tool's tap from also triggering default point navigation.
    event.preventDefault();
    onPick(pickModelPoint(five, event.center.raycaster, filter));
  });
}

/** Inspect further intersections when a nearer surface is hidden in Top view. */
export function pickModelPoint(
  five: Five,
  ray: Raycaster & { firstHitOnly?: boolean },
  filter?: (hit: Intersection) => boolean,
): Intersection | null {
  if (!filter) return five.model.intersectRaycaster(ray)[0] ?? null;
  const previous = ray.firstHitOnly;
  ray.firstHitOnly = false;
  try {
    return five.model.intersectRaycaster(ray).find(filter) ?? null;
  } finally {
    ray.firstHitOnly = previous;
  }
}
