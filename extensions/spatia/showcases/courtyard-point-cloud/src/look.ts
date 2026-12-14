import type * as Three from 'three';
// Point-cloud look, modelled on the reference tool's three panels:
// 统一点径 (point size over distance), 墙地顶与空间物体 (brightness per semantic
// class) and 连续距离明暗与饱和度 (brightness / saturation over distance).

export const LOOK = {
  // 统一点径 — dot diameter on screen. The curve is the reference tool's own
  // read-out (1 m ≈ 1.45 px, 2 m ≈ 0.86, 5 m ≈ 0.43, 15 m ≈ 0.28 at a 0.9 px
  // base), interpolated on log-log axes. Those values assume a far denser scan;
  // `density` scales them to this file's sample spacing (30 mm desktop, 60 mm
  // mobile) so surfaces are covered the same way. Pixels are CSS pixels on a
  // 900 px tall, 50° view; other screens scale with them.
  size: {
    basePx: 0.9,
    curve: [[1, 1.45], [2, 0.86], [5, 0.43], [15, 0.28]],
    density: { desktop: 5, mobile: 8 },
  },
  // 墙地顶与空间物体 — brightness gain per class; edge emphasis lifts creases
  // and open boundaries of that class towards 2x. Floor / ceiling reference
  // heights are used when the file is built (tools/prepare_cloud.py,
  // FLOOR_REL / CEIL_MIN), relative to the scanner head, which here stands
  // 1.12 m above the floor (the reference scanner: 1.44 m).
  semantic: {
    floor: 1.0,
    wall: 1.5,
    ceiling: 0.2,
    ceilingEdge: 0.37,
    object: 1.12,
    objectEdge: 0.36,
  },
  // 连续距离明暗与饱和度 — by camera distance, interpolated between the three
  // stops (log distance), constant outside them.
  tone: {
    near: { d: 0.5, bright: 1.05, sat: 1.08 },
    mid: { d: 8, bright: 1.03, sat: 1.1 },
    far: { d: 29.5, bright: 0.9, sat: 1.12 },
  },
  // Overall grade on top of the reference tone: brightness and saturation
  // multipliers (1 = the reference values above).
  grade: { brightness: 0.88, saturation: 0.85 },
  // Outlines: flat surfaces at this brightness relative to their creases and
  // boundaries, and crease dots weighted this much more where dots overlap.
  flat: 0.8,
  edgeWeight: 1.6,
  // Level of detail: past the distance where dots would overlap more than
  // this (dot area / sample-spacing area), dots are dropped at random.
  lod: 1.0,
  // Light from overlapping dots adds up (thin, see-through layers); this is
  // each dot's share.
  opacity: 0.55,
};

/** Look 1 (round-5 shader, src/shaders/points-solid.vert.glsl) adjustments. */
export const LOOK1 = {
  // Brightness of floor and wall points (1 = the round-5 look).
  floor: 1.1,
  wall: 1,
  // Creases and open boundaries lifted by up to this much (0.5 = +50 %).
  edge: 0,
};
/** Shader uniforms for LOOK (see shaders.ts). */
export function lookUniforms(THREE: typeof Three, mobile: boolean, spacing = mobile ? 0.06 : 0.03) {
  const { size, semantic: s, tone } = LOOK;
  // The curve as px per base px; 4 stops, extended by the end slopes.
  const c = size.curve.map(([d, px]) => new THREE.Vector2(Math.log(d), Math.log(px / size.basePx)));
  return {
    uBasePx: { value: size.basePx },
    uDensity: { value: mobile ? size.density.mobile : size.density.desktop },
    uCurve: { value: c },
    // floor, wall, ceiling, object, foliage
    uGain: { value: [s.floor, s.wall, s.ceiling, s.object, s.object] },
    uEdge: { value: [0, 0, s.ceilingEdge, s.objectEdge, 0] },
    uTone: {
      value: [tone.near, tone.mid, tone.far].map((t) => new THREE.Vector3(
        Math.log(t.d), t.bright * LOOK.grade.brightness, t.sat * LOOK.grade.saturation)),
    },
    uFlat: { value: LOOK.flat },
    uEdgeA: { value: LOOK.edgeWeight },
    uOpacity: { value: LOOK.opacity },
    uSpacing: { value: spacing },
    uLod: { value: LOOK.lod },
  };
}
