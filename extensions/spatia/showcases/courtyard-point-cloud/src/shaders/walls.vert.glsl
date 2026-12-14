attribute vec3 other;     // the line's other end
attribute vec2 corner;    // x: 1 at the line's second end; y: offset side -1 / +1
attribute float storey;
uniform vec2 uRes;        // drawing buffer, px
uniform float uWidth;     // line width, buffer px
uniform float uShow1;
uniform float uShow2;
uniform vec3 uFocus;
uniform float uFocusR;
uniform float uFocusW;
uniform float uFocusAmt;
varying float vY;
varying float vA;
varying float vSide;      // across the line, in px from its centre
void main() {
  // Both ends in view space, clipped to just in front of the camera.
  vec4 a = modelViewMatrix * vec4(position, 1.0);
  vec4 b = modelViewMatrix * vec4(other, 1.0);
  vec3 wa = position, wb = other;
  const float NEAR = 0.06;
  float behind = 0.0;
  if (a.z > -NEAR) {
    if (b.z > -NEAR) behind = 1.0;
    float t = (a.z + NEAR) / (a.z - b.z);
    a = mix(a, b, t);
    wa = mix(wa, wb, t);
  }
  if (b.z > -NEAR && behind < 0.5) {
    float t = (b.z + NEAR) / (b.z - a.z);
    b = mix(b, a, t);
  }
  vec4 ca = projectionMatrix * a;
  vec4 cb = projectionMatrix * b;
  vec2 sa = ca.xy / ca.w * uRes * 0.5;
  vec2 sb = cb.xy / cb.w * uRes * 0.5;
  vec2 dir = sb - sa;
  dir = length(dir) > 1e-4 ? normalize(dir) : vec2(1.0, 0.0);
  vec2 n = vec2(-dir.y, dir.x);
  float hw = uWidth * 0.5 + 1.0;  // one more px for the soft edge
  vSide = corner.y * hw * (1.0 - 2.0 * corner.x);  // same sign on both ends
  ca.xy += n * corner.y * hw / (uRes * 0.5) * ca.w;
  gl_Position = behind > 0.5 ? vec4(2.0, 2.0, 2.0, 1.0) : ca;
  vY = wa.y;
  // In a room the walls around the focus stand out; the rest recede, as do
  // lines right in front of the camera (they would cut across the view).
  vec3 fd = (wa - uFocus) * vec3(1.0, 0.6, 1.0);
  float far = smoothstep(0.0, 1.0, (length(fd) - uFocusR) / max(uFocusW, 1e-3)) * uFocusAmt;
  vA = mix(uShow1, uShow2, storey) * mix(1.0, 0.15, far) * smoothstep(1.0, 3.0, -a.z);
}
