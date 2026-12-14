uniform float uOpaque;
varying vec3 vColor;
varying float vAlpha;
varying float vPx;
void main() {
  // Round dots with a one-pixel soft rim; small dots stay square (a circle
  // test there drops pixels and flickers).
  float w = 1.0;
  if (vPx >= 2.5) {
    float r = length(gl_PointCoord - 0.5) * vPx;
    w = 1.0 - smoothstep(vPx * 0.5 - 1.0, vPx * 0.5, r);
    if (w <= 0.0) discard;
    if (uOpaque > 0.5) {
      // Opaque dots: hard edge, a soft rim would darken the outline.
      if (w < 0.5) discard;
      w = 1.0;
    }
  }
  // See-through: colour x coverage and coverage, summed (src/tonemap.ts).
  gl_FragColor = uOpaque > 0.5 ? vec4(vColor, 1.0) : vec4(vColor, 1.0) * (vAlpha * w);
}
