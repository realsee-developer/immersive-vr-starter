uniform vec3 uColor;
uniform float uOpacity;
uniform float uWidth;
uniform float uClipY;
uniform float uExpand;
uniform float uScatter;
varying float vY;
varying float vA;
varying float vSide;
void main() {
  if (vY > uClipY) discard;  // room cut-away, as the cloud
  float edge = clamp(uWidth * 0.5 + 0.5 - abs(vSide), 0.0, 1.0);  // 1 px soft edge
  // Lines give way while the cloud breathes out between places.
  float a = uOpacity * vA * edge * (1.0 - min(1.0, uExpand * 4.0)) * (1.0 - min(1.0, uScatter * 3.0));
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor, a);
}
