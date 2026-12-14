uniform float uOutside;
varying vec3 vN;
varying vec3 vV;
void main() {
  float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 3.0);
  gl_FragColor = vec4(vec3(0.93, 0.91, 0.87), f * 0.5 * uOutside);
}
