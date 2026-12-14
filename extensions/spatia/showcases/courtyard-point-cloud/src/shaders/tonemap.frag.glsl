uniform sampler2D tLight;
uniform float uCover;     // coverage per unit of summed alpha
uniform float uGlow;      // share of the light past full coverage that is kept
uniform float uExposure;
uniform vec3 uBg;
varying vec2 vUv;
void main() {
  vec4 s = texture2D(tLight, vUv);
  vec3 avg = s.rgb / max(s.a, 1e-4);
  float cov = 1.0 - exp(-s.a * uCover);
  vec3 c = (avg * cov + uGlow * max(s.rgb - avg * cov, 0.0)) * uExposure;
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  // Linear up to 0.6, then a smooth shoulder towards 1.
  float m = l < 0.6 ? l : 0.6 + 0.4 * (1.0 - exp(-(l - 0.6) / 0.4));
  c *= l > 1e-5 ? m / l : 1.0;
  // What still overflows a channel goes to white rather than clipping the hue.
  float over = max(max(c.r, c.g), c.b) - 1.0;
  c = over > 0.0 ? mix(c, vec3(1.0), clamp(over, 0.0, 1.0)) : c;
  gl_FragColor = vec4(uBg * (1.0 - cov) + min(c, 1.0), 1.0);
}
