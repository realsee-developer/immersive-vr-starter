#include <packing>
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 uTexel;       // 1 / buffer size
uniform float uRadius;     // neighbour distance (buffer pixels)
uniform float uStrength;   // 0 = off
uniform float uMinStep;    // ignore depth steps below this (log2 units)
uniform float uNear;
uniform float uFar;
uniform vec3 uBg;          // background colour (same values as the clear colour)
varying vec2 vUv;
float logDepth(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  return d >= 1.0 ? 0.0 : log2(-perspectiveDepthToViewZ(d, uNear, uFar));
}
void main() {
  float d = logDepth(vUv);
  if (d == 0.0) { gl_FragColor = vec4(uBg, 1.0); return; }
  float sum = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.7853982;
    float n = logDepth(vUv + vec2(cos(a), sin(a)) * uRadius * uTexel);
    if (n != 0.0) sum += max(0.0, d - n - uMinStep);
  }
  // Dots seen through gaps of a nearer surface dim, gently: a strong shade
  // draws dark outlines around the fine dots.
  float shade = mix(0.5, 1.0, exp(-sum / 8.0 * 40.0 * uStrength));
  gl_FragColor = vec4(texture2D(tColor, vUv).rgb * shade, 1.0);
}
