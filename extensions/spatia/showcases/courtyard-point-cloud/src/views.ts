import type { View, Focus, Room, Vec3 } from './types.ts';

// Camera views (three.js coords, metres; origin = foot of the courtyard tree,
// +Y up, building to the north = -Z).

export const OVERVIEW: View = { pos: [5, 7.5, 9.5], target: [0, 2.2, -1.5] };

/**
 * Focus = where the cloud shows full detail. Outside `r` (metres) points get
 * smaller, sparser and whiter over the next `w` metres.
 */
export const OVERVIEW_FOCUS: Focus = { center: [0, 1.5, 0], r: 5, w: 9 };
export function roomFocus(room: Room): Focus {
  return { center: room.center, r: room.radius ?? 3.5, w: 5 };
}
/** Per-room camera overrides, keyed by room id. */
const CUSTOM: Record<string, View> = {
  courtyard: { pos: [3.2, 5.2, 6.8], target: [0, 2.8, -1.2] },
};

export function roomView(room: Room): View {
  if (CUSTOM[room.id]) return CUSTOM[room.id];
  const [cx, , cz] = room.center;
  const floorY = room.hotspot[1] - 1.1;
  if (room.clipY == null) {
    // Outdoor: lower, more frontal angle.
    const t: Vec3 = [cx, floorY + 1.0, cz];
    return { pos: [t[0] + 2.0, t[1] + 3.2, t[2] + 6.2], target: t };
  }
  // Indoor: look down into the cut-away room.
  const t: Vec3 = [cx, floorY + 0.6, cz];
  return { pos: [t[0] + 1.6, t[1] + 6.4, t[2] + 5.2], target: t };
}
