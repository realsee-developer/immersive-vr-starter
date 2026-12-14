attribute float kind;     // bits 0-2 semantic class, 3-4 sampling class (0 flat, 1 edge, 2 foliage), 7 storey
attribute float edge;     // 0..1 crease / boundary strength
uniform vec2 uGain1;      // brightness of floor, wall points
uniform float uEdge1;     // lift of creases and boundaries (0 = none)
uniform float uShow1;     // storey visibility, 1F / 2F (0..1)
uniform float uShow2;
uniform float uDebug;
uniform float uCeil;      // visibility of ceiling points (0 with a single storey shown)
uniform float uOverview;  // 1 = global view: no fades, visibility independent of distance
uniform vec3 uMin;
uniform vec3 uMax;
uniform float uTime;
uniform float uSize;      // dot diameter (m) on flat surfaces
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
uniform vec3 uBg;         // background colour (faded dots blend towards it)
varying vec3 vColor;
varying float vPx;

float hash(float n){ return fract(sin(n) * 43758.5453123); }
const float MIN_PX = 1.5;  // smaller dots are drawn at this size, fainter
void main() {
  vec3 base = uMin + position * (uMax - uMin);
  vec3 p = base;
  float id = float(gl_VertexID);
  float r1 = hash(id * 0.1234 + 1.0);
  float r2 = hash(id * 0.3711 + 2.0);
  float r3 = hash(id * 0.7193 + 3.0);
  float sem = mod(kind, 8.0);
  float samp = mod(floor(kind / 8.0 + 0.01), 4.0);
  float upper = step(127.5, kind);
  float show = mix(uShow1, uShow2, upper) * mix(1.0, uCeil, step(1.5, sem) * step(sem, 2.5));
  float leaf = step(1.5, samp);
  float isEdge = step(0.5, samp) - leaf;
  float plane = 1.0 - isEdge - leaf;
  // Focus fall-off (vertical distance counts less, rooms are wider than tall).
  vec3 fd = (base - uFocus) * vec3(1.0, 0.6, 1.0);
  float far = smoothstep(0.0, 1.0, (length(fd) - uFocusR) / max(uFocusW, 1e-3)) * uFocusAmt;
  // Idle drift (simplex noise). Walls and edges barely move so the dot grid
  // stays in rows; leaves move freely and react to treble.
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
  // Away from the focus, thin out edges and foliage (flat grids just shrink,
  // so their rows stay regular).
  float keep = step(far * 0.45 * (1.0 - plane), r1);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = -mv.z;
  // Depth: beyond the point the camera looks at, dots dim and fade.
  float fog = smoothstep(uDepthRef * 0.75, uDepthRef * 2.2, dist) * uDepthAmt;
  // Out-of-focus points between the camera and the focus recede too, so the
  // foreground does not crowd the area being looked at.
  float near = (1.0 - smoothstep(uDepthRef * 0.35, uDepthRef * 0.8, dist)) * far * uDepthAmt;
  // Dot size follows each class's sample spacing (edges 22 mm, foliage 50 mm,
  // flat grid 30 mm; see prepare_cloud.py). Only foliage varies per point.
  float cls = mix(1.0, 0.75, isEdge) * mix(1.0, 1.15 * (0.85 + r2 * 0.3), leaf);
  float size = uSize * cls * show * mix(1.0, 0.35, far) * mix(1.0, 0.8, fog) * mix(1.0, 0.55, near)
             * (1.0 + uLow * 0.35 + leaf * uHigh * 0.9);
  float px = size * uScale / max(dist, 0.05);
  // Sub-pixel dots: keep a stable 1.5 px footprint and fade instead (avoids
  // shimmer on the regular grid). Linear, not by area, so fine dots stay bright.
  // In the global view a dot keeps full strength however far the camera is
  // (the cloud stays legible from above); elsewhere it fades below MIN_PX.
  float cover = min(1.0, px / (MIN_PX * mix(1.0, 0.2, uOverview)));
  // Nearly invisible dots are dropped rather than drawn faint: they would still
  // write depth and hide (and, with EDL, darken) what is behind them.
  gl_PointSize = (clipA * keep) < 0.5 ? 0.0 : clamp(px, MIN_PX, mix(12.0, 8.0, min(1.0, uExpand * 10.0)));
  vPx = gl_PointSize;
  // Fine dots cover little of the screen; lift them a little to compensate.
  // Floors and walls a little brighter; creases and boundaries brighter still,
  // so outlines read clearly.
  float g = sem < 0.5 ? uGain1.x : sem < 1.5 ? uGain1.y : 1.0;
  g *= 1.0 + uEdge1 * edge * (1.0 - leaf);
  vec3 col = color * g * (1.12 + uLevel * 0.3) + leaf * uHigh * vec3(0.10, 0.16, 0.06);
  if (uDebug > 0.5) {
    col = sem < 0.5 ? vec3(0.9, 0.55, 0.2) : sem < 1.5 ? vec3(0.85) : sem < 2.5 ? vec3(0.25, 0.45, 1.0)
        : sem < 3.5 ? vec3(1.0, 0.25, 0.5) : vec3(0.3, 0.9, 0.3);
    col *= 0.6 + 0.8 * edge;
  }
  // Out of focus: greyer and darker, so the place being looked at stands out.
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(col, vec3(lum), far * 0.6) * mix(1.0, 0.38, far);
  col *= mix(1.0, 0.42, fog);
  // Fades are baked into the colour (towards the background) and the dots are
  // drawn opaque: no half-transparent rims, so nothing darkens a dot's outline
  // or what lies behind it.
  float a = mix(1.0, 0.8 + 0.2 * r3, leaf);
  a *= cover * clipA * show * mix(1.0, 0.7, far) * mix(1.0, 0.7, fog) * mix(1.0, 0.6, near) * (1.0 - uScatter * 0.7);
  // Too faint to matter, clipped or on a hidden storey: drop it. Moved outside
  // the view, since a point size of 0 is still drawn 1 px wide (and would
  // write depth over what lies behind).
  if (a < 0.06 || clipA * keep < 0.5) {
    gl_PointSize = 0.0;
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }
  vColor = mix(uBg, col, a);
}
