import type { State } from "@realsee/five";
import type { RawWork } from "./viewer";
export type SharedTourState = Omit<Partial<State>, "offset"> & { offset?: { x: number; y: number; z: number }; shownFloorIndex?: number };
import { imageUrl } from "./image-url.ts";
export function compactTourState(state: SharedTourState & { panoIndex: number }, shownFloorIndex = -1) {
  const values = [state.panoIndex, Math.round((state.longitude ?? 0) * 10000), Math.round((state.latitude ?? 0) * 10000), Math.round((state.fov ?? 90) * 10), ["Panorama", "Floorplan", "Topview"].indexOf(state.mode ?? "Panorama")];
  if ((state.mode === "Floorplan" || state.mode === "Topview") && state.offset && Number.isFinite(state.distance)) {
    values.push(shownFloorIndex + 1, ...(["x", "y", "z"] as const).map(axis => Math.round((state.offset?.[axis] ?? 0) * 100)), Math.round((state.distance ?? 100) * 100));
  }
  return values.map(n => n.toString(36)).join(".");
}
export function readSharedState(search: string, availableIndices: number[]): SharedTourState {
  const params = new URLSearchParams(search);
  const compact = params.get("s");
  let model: Pick<SharedTourState, "shownFloorIndex" | "offset" | "distance"> | undefined;
  if (compact && /^[a-z0-9]+\.-?[a-z0-9]+\.-?[a-z0-9]+\.[a-z0-9]+\.[0-2](?:\.[a-z0-9]+(?:\.-?[a-z0-9]+){3}\.[a-z0-9]+)?$/.test(compact)) {
    const [pano, lng, lat, fov, mode, floor, x, y, z, distance] = compact.split(".").map(n => parseInt(n, 36));
    params.set("pano", String(pano)); params.set("longitude", String(lng / 10000)); params.set("latitude", String(lat / 10000)); params.set("fov", String(fov / 10)); params.set("view", ["Panorama", "Floorplan", "Topview"][mode]);
    if (mode > 0 && Number.isInteger(floor) && floor <= 255 && [x, y, z].every(n => Number.isFinite(n) && Math.abs(n) <= 10000000) && distance > 0 && distance <= 10000000) {
      model = { shownFloorIndex: floor - 1, offset: { x: x / 100, y: y / 100, z: z / 100 }, distance: distance / 100 };
    }
  }
  const rawIndex = params.get("pano");
  const panoIndex = rawIndex !== null && /^\d+$/.test(rawIndex) ? Number(rawIndex) : 0;
  const view = params.get("view");
  const state: SharedTourState = { panoIndex: availableIndices.includes(panoIndex) ? panoIndex : availableIndices[0] ?? 0, mode: view === "Floorplan" || view === "Topview" ? view : "Panorama" };
  for (const [field, low, high] of [
    ["longitude", -100, 100],
    ["latitude", state.mode === "Panorama" ? -Math.PI / 4 : -Math.PI / 2, state.mode === "Panorama" ? Math.PI / 4 : Math.PI / 2],
    ["fov", 40, 120],
  ] as const) {
    const raw = params.get(field);
    const value = raw === null || raw.trim() === "" ? NaN : Number(raw);
    if (Number.isFinite(value)) state[field] = Math.min(high, Math.max(low, value));
  }
  return { ...state, ...model };
}
export function panoramaThumbnail(work: Pick<RawWork, "panorama" | "base_url" | "picture_url">, panoIndex: number, width = 400) {
  const sample = work.panorama.list.find((item) => item.index === panoIndex);
  if (!sample) return imageUrl(work.picture_url, width);
  return imageUrl(
    new URL(
      (sample.front || work.panorama.pattern?.front
        ?.replaceAll("{index}", String(sample.index))
        .replaceAll("{hash}", sample.hash ?? "") || work.picture_url),
      work.base_url,
    ).href, width
  );
}

export function initialTourState(search: string, work: RawWork, scenes: { panoIndex: number; initialState?: Partial<State> }[] = []): SharedTourState {
  if (!new URLSearchParams(search).has("pano") && !new URLSearchParams(search).has("s")) {
    const initial = work.initial;
    const rawOffset = initial?.offset;
    const offset = Array.isArray(rawOffset) ? { x: rawOffset[0], y: rawOffset[1], z: rawOffset[2] } : rawOffset;
    return { ...initial, mode: initial?.mode === "Floorplan" || initial?.mode === "Topview" ? initial.mode : "Panorama", offset, panoIndex: initial?.panoIndex ?? initial?.pano_index ?? 0 };
  }
  const shared = readSharedState(search, work.observers.filter(o => o.active !== false).map(o => o.index));
  return { ...scenes.find(scene => scene.panoIndex === shared.panoIndex)?.initialState, ...shared };
}
