uniform sampler2D tPano;
uniform float uA0;
uniform float uDir;
uniform float uOutside; // 0 inside the sphere .. 1 seen from outside
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
const float PI = 3.141592653589793;
void main() {
  float u = uDir * (0.5 - vUv.x - uA0 / (2.0 * PI));
  vec3 c = texture2D(tPano, vec2(u, vUv.y)).rgb;
  // From outside, shade towards the silhouette so it reads as a ball.
  float facing = abs(dot(normalize(vN), normalize(vV)));
  c *= mix(1.0, 0.55 + 0.45 * facing, uOutside);
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}
