varying vec3 vColor;
varying float vPx;
void main() {
  // Crisp round dots with a hard edge. Dots of a few pixels are left square:
  // a circle test there would drop pixels and make them flicker.
  if (vPx >= 3.0 && length(gl_PointCoord - 0.5) > 0.5) discard;
  gl_FragColor = vec4(vColor, 1.0);
}
