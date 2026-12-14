import type { ModelPosition } from './model-contracts';

/** Move parallel to the ground while retaining the object's grabbed offset. */
export function positionFromDrag(origin: ModelPosition, start: ModelPosition, point: ModelPosition): ModelPosition {
  return [origin[0] + point[0] - start[0], origin[1], origin[2] + point[2] - start[2]];
}

/** Horizontal motion is deterministic in every camera angle, including top view. */
export function rotationFromDrag(rotation: number, startX: number, currentX: number): number {
  return ((rotation + (currentX - startX) * 0.5) % 360 + 360) % 360;
}

export function passedDragThreshold(startX: number, startY: number, x: number, y: number): boolean {
  return Math.hypot(x - startX, y - startY) >= 4;
}
