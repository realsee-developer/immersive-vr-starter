attribute float kind;     // bits 0-2 semantic class (0 floor, 1 wall, 2 ceiling, 3 object, 4 foliage),
                          // 3-4 sampling class, 5-6 grid axis + 1, 7 storey (1 = 2F)
attribute float edge;     // 0..1 crease / boundary strength (see prepare_cloud.py)
uniform vec3 uMin;
uniform vec3 uMax;
uniform float uTime;
uniform float uScale;     // drawing-buffer height / (2 * tan(fov / 2))
uniform float uScatter;   // 0 = assembled, 1 = exploded
uniform float uDrift;     // idle motion amount
uniform float uClipY;     // hide points above this height (cut-away view)
uniform float uLevel;     // audio: overall loudness 0..1
uniform float uLow;       // audio: bass / beat 0..1
uniform float uHigh;      // audio: treble 0..1
uniform vec3 uFocus;      // focus centre
uniform float uFocusR;    // full-detail radius (m)
uniform float uFocusW;    // fall-off width (m)
uniform float uFocusAmt;  // 0 = no focus effect
uniform float uDepthRef;  // camera-to-target distance (m)
uniform float uDepthAmt;  // 0 = no depth fade
uniform float uExpand;    // transition breath: 0 = at rest
uniform vec3 uOrigin;     // centre the breath spreads from
// Look (src/look.ts).
uniform float uBasePx;    // 统一点径: base dot diameter (CSS px)
uniform float uDensity;   // reference sizes x this, for this file's sample spacing
uniform vec2 uCurve[4];   // (log distance, log px per base px)
uniform float uGain[5];   // brightness per class
uniform float uEdge[5];   // edge emphasis per class
uniform vec3 uTone[3];    // (log distance, brightness, saturation): near, mid, far
uniform float uOpacity;   // each dot's share of light
uniform float uSpacing;   // sample spacing of the file (m)
uniform float uLod;       // target dot-to-spacing area ratio; denser is thinned
uniform float uFlat;      // brightness of flat surface vs. its edges (1 = same)
uniform float uEdgeA;     // weight of crease dots vs. flat ones (> 1: edges win)
uniform float uShow1;     // storey visibility, 1F / 2F (0..1)
uniform float uShow2;
uniform float uCeil;      // visibility of ceiling points (0 with a single storey shown)
uniform float uOpaque;    // 1 = old opaque dots (?blend=opaque, EDL)
uniform vec3 uBg;
uniform float uDebug;     // 1 = colour by semantic class
varying vec3 vColor;
varying float vAlpha;
varying float vPx;

float hash(float n){ return fract(sin(n) * 43758.5453123); }
const vec3 PAPER = vec3(0.93, 0.94, 0.92);
const float REF_SCALE = 965.0;  // uScale of a 900 px tall, 50 degree view
// Dot size over distance: piecewise linear on log-log axes through the
// reference stops, extended past the ends with the end slopes.
float curvePx(float d) {
  float x = log(max(d, 0.2));
  vec2 a = uCurve[0], b = uCurve[1];
  if (x > uCurve[1].x) { a = uCurve[1]; b = uCurve[2]; }
  if (x > uCurve[2].x) { a = uCurve[2]; b = uCurve[3]; }
  return exp(a.y + (x - a.x) * (b.y - a.y) / (b.x - a.x));
}
// Tone over distance: brightness and saturation between the three stops.
vec2 tone(float d) {
  float x = log(max(d, 0.05));
  float t0 = clamp((x - uTone[0].x) / (uTone[1].x - uTone[0].x), 0.0, 1.0);
  float t1 = clamp((x - uTone[1].x) / (uTone[2].x - uTone[1].x), 0.0, 1.0);
  return x < uTone[1].x ? mix(uTone[0].yz, uTone[1].yz, t0) : mix(uTone[1].yz, uTone[2].yz, t1);
}
void main() {
  float id = float(gl_VertexID);
  float r1 = hash(id * 0.1234 + 1.0);
  float r2 = hash(id * 0.3711 + 2.0);
  float r3 = hash(id * 0.7193 + 3.0);
  float r4 = hash(id * 0.5279 + 4.0);
  // Walls, floors and ceilings are resampled onto a regular grid; thin dots
  // on it show as stripes (moire). A random shift within the grid cell, along
  // the surface only, breaks the lattice up and keeps the plane flat. Other
  // points (edges, averaged voxels) stay exactly where they are.
  float gax = mod(floor(kind / 32.0 + 0.01), 4.0);  // grid axis + 1, 0 = not on a grid
  vec3 inPlane = vec3(1.0) - vec3(equal(vec3(gax), vec3(1.0, 2.0, 3.0)));
  vec3 jit = (vec3(hash(id * 0.9137 + 5.0), hash(id * 0.2861 + 6.0), hash(id * 0.6427 + 7.0)) - 0.5)
             * uSpacing * 0.5 * inPlane * step(0.5, gax) * (1.0 - uOpaque);
  vec3 base = uMin + position * (uMax - uMin) + jit;
  vec3 p = base;
  float sem = mod(kind, 8.0);  // upper bits: sampling class (look 1), grid axis
  int k = int(sem + 0.5);
  float leaf = step(3.5, sem);
  float isObj = step(2.5, sem) - leaf;
  float show = mix(uShow1, uShow2, step(127.5, kind)) * mix(1.0, uCeil, float(k == 2));
  float crease = step(0.5, edge);
  // Focus fall-off (vertical distance counts less, rooms are wider than tall).
  vec3 fd = (base - uFocus) * vec3(1.0, 0.6, 1.0);
  float far = smoothstep(0.0, 1.0, (length(fd) - uFocusR) / max(uFocusW, 1e-3)) * uFocusAmt;
  // Idle drift (simplex noise). Structure barely moves so lines stay straight;
  // leaves move freely and react to treble.
  float t = uTime;
  vec3 q = base * 0.35;
  vec3 n = vec3(
    snoise(q + vec3(t * 0.05, 0.0, 0.0)),
    snoise(q + vec3(0.0, t * 0.05, 7.1)),
    snoise(q + vec3(3.3, 0.0, t * 0.05))
  );
  p += n * uDrift * (0.001 + far * mix(0.008, 0.03, leaf) + leaf * (0.04 + uHigh * 0.2));
  // Wind sway on leaves, stronger higher up and on the beat.
  float sway = sin(t * 0.9 + base.y * 0.7 + base.z * 0.35);
  p.x += leaf * sway * uDrift * 0.05 * (1.0 + uLow * 2.5) * clamp(base.y * 0.25, 0.0, 1.5);
  // Breathing: the scene swells and settles around the focus, slowly at rest
  // and more with the music.
  // uDrift scales all idle motion: 0 when muted or measuring (cloud at rest).
  float breath = ((0.5 - 0.5 * cos(t * 0.9)) * 0.008 + uLevel * 0.045) * uDrift;
  p += (base - uFocus) * vec3(1.0, 0.6, 1.0) * breath;
  // Transition breath: spread out from the destination (further points travel
  // further, each by its own amount), swirl with the noise field, rise a bit.
  p += (base - uOrigin) * uExpand * (0.9 + r1 * 0.2);
  p += n * uExpand * 0.8;
  p.y += uExpand * (r2 - 0.3) * 1.2;
  // Scatter for load-in and transitions.
  vec3 dir = normalize(vec3(r1 - 0.5, r2 - 0.5, r3 - 0.5) + 1e-4);
  p += dir * uScatter * (1.5 + r1 * 14.0);
  p.y += uScatter * r2 * 8.0;
  // Cut-away: fade points above the clip height (based on the rest position).
  float clipA = 1.0 - smoothstep(uClipY - 0.15, uClipY, base.y);
  // Away from the focus, thin out objects and foliage; walls, floors and
  // ceilings keep every dot so the structure stays whole.
  float keep = step(far * 0.5 * (isObj + leaf), r1);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = -mv.z;
  // Depth: beyond the point the camera looks at, dots dim and fade.
  float fog = smoothstep(uDepthRef * 0.75, uDepthRef * 2.2, dist) * uDepthAmt;
  // Out-of-focus points between the camera and the focus recede too, so the
  // foreground does not crowd the area being looked at.
  float near = (1.0 - smoothstep(uDepthRef * 0.35, uDepthRef * 0.8, dist)) * far * uDepthAmt;

  // --- 统一点径: dot size from the distance curve.
  // Creases are sampled finer (22 mm vs 30 mm), foliage coarser and uneven.
  float cls = mix(1.0, 0.8, crease) * mix(1.0, 1.15 * (0.85 + r2 * 0.3), leaf);
  float px = uBasePx * curvePx(max(dist, 0.05)) * uDensity * (uScale / REF_SCALE) * show
           * cls * mix(1.0, 0.45, far) * mix(1.0, 0.55, near)
           * (1.0 + uLow * 0.35 + leaf * uHigh * 0.9);
  float cap = mix(12.0, 8.0, min(1.0, uExpand * 10.0));
  // Below 1 px a dot is drawn 1 px wide with the light it would cover.
  float cover = min(1.0, px * px);
  // Level of detail: the reference sizes shrink slower than 1/distance past
  // ~3 m, so far surfaces would be covered many times over and fill in.
  // Drop dots at random so each surface keeps about the same coverage.
  float spPx = uSpacing * uScale / max(dist, 0.05);
  float dpx = clamp(px, 0.0, cap);
  float lod = step(r4, uLod * spPx * spPx / max(dpx * dpx, 1e-4));

  // --- 墙地顶与空间物体: brightness per class, creases lifted towards 2x.
  float g = uGain[k] + uEdge[k] * edge * (2.0 - uGain[k]);
  // Flat surfaces sit a little darker than their creases and boundaries, so
  // outlines read clearly (foliage has no edges and keeps its own tone).
  g *= mix(mix(uFlat, 1.0, edge), 1.0, leaf);
  g = mix(g, 1.0, uOpaque);  // ?blend=opaque keeps the round-4 colours
  vec3 col = color * g;
  // --- 连续距离明暗与饱和度.
  vec2 ts = tone(dist);
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = max(mix(vec3(lum), col, ts.y), 0.0) * ts.x;
  col *= 1.0 + uLevel * 0.3;
  col += leaf * uHigh * vec3(0.10, 0.16, 0.06);
  if (uDebug > 0.5) {
    col = k == 0 ? vec3(0.9, 0.55, 0.2) : k == 1 ? vec3(0.85) : k == 2 ? vec3(0.25, 0.45, 1.0)
        : k == 3 ? vec3(1.0, 0.25, 0.5) : vec3(0.3, 0.9, 0.3);
    col *= 0.6 + 0.8 * edge;
  }
  // Out of focus: greyer and darker, so the place being looked at stands out.
  // (Opaque mode keeps the round-4 fade towards white paper.)
  float lumF = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(col, mix(vec3(lumF) * 0.4, PAPER * 0.8, uOpaque), far * 0.7);
  float a = uOpacity * cover * clipA * keep * show * mix(lod, 1.0, uOpaque)
          * mix(1.0, mix(uEdgeA, 1.0, uOpaque), crease)
          * mix(1.0, 0.35, far) * mix(1.0, 0.45, fog) * mix(1.0, 0.5, near)
          * mix(1.0, 0.8 + 0.2 * r3, leaf) * (1.0 - uScatter * 0.6);
  vAlpha = a;
  vColor = col;
  if (uOpaque > 0.5) {
    // Old look: solid dots, fades baked into the colour.
    px = max(px, 1.5);
    vColor = mix(uBg, col, min(1.0, a / uOpacity));
  }
  // Too faint to matter, or clipped: skip.
  gl_PointSize = a < 0.004 ? 0.0 : clamp(px, 1.0, cap);
  vPx = gl_PointSize;
  // A point size of 0 is still drawn 1 px wide: move dropped points out of view.
  if (a < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
