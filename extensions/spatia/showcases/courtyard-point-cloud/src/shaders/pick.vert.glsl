precision highp float;
uniform vec3 uMin;
uniform vec3 uMax;
uniform float uScale;
uniform float uClipY;
uniform float uPickSize;
uniform float uShow1;
uniform float uShow2;
uniform float uCeil;
attribute float kind;
varying vec3 vId;
void main() {
  vec3 base = uMin + position * (uMax - uMin);
  vec4 mv = modelViewMatrix * vec4(base, 1.0);
  gl_Position = projectionMatrix * mv;
  // Dots large enough to close the gaps, so a click hits the front surface.
  float hidden = max(step(uClipY - 0.08, base.y), step(mix(uShow1, uShow2, step(127.5, kind)) * mix(1.0, uCeil, float(abs(mod(kind, 8.0) - 2.0) < 0.5)), 0.5));
  gl_PointSize = hidden > 0.5 ? 0.0 : clamp(uPickSize * uScale / max(-mv.z, 0.05), 2.0, 16.0);
  if (hidden > 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);  // size 0 still draws 1 px
  float id = float(gl_VertexID + 1);
  vId = vec3(mod(id, 256.0), mod(floor(id / 256.0), 256.0), floor(id / 65536.0)) / 255.0;
}
