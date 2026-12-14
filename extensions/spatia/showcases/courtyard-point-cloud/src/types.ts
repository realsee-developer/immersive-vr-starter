export type Vec3 = [number, number, number];
export interface View { pos: Vec3; target: Vec3 }
export interface Focus { center: Vec3; r: number; w: number }
export interface Room {
  id: string; name: string; name_en?: string; desc: string; desc_en?: string;
  zone: string; level?: number; photo: string; thumb: string; hotspot: Vec3; center: Vec3;
  radius?: number; clipY: number | null; pano?: { a0?: number; dir?: number };
}
export type WallSegment = [storey: number, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number];
export type Storey = 'all' | `${number}`;
export type SoundMode = 'mute' | 'rhythm' | 'wave';
