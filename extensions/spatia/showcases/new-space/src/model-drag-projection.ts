import type { Matrix4 } from 'three';
import type { ModelPosition } from './model-contracts';

/**
 * Freeze a screen-to-floor mapping for one perspective drag. Intersecting each
 * pointer ray with a horizontal plane becomes singular at the horizon, so a
 * distant exhibit can jump metres or stop moving as the pointer crosses it.
 * This local mapping keeps the camera yaw and approximate scale at grab time,
 * without dividing by the changing pointer ray's vertical component.
 */
export function createGroundDragProjection(
  cameraMatrixWorld: Matrix4,
  depth: number,
  fovDegrees: number,
  viewportHeight: number,
  maxMetersPerPixel = 0.04,
): (dx: number, dy: number) => ModelPosition {
  if (![depth, fovDegrees, viewportHeight, maxMetersPerPixel].every(Number.isFinite)
    || depth <= 0 || fovDegrees <= 0 || fovDegrees >= 180
    || viewportHeight <= 0 || maxMetersPerPixel <= 0) {
    throw new Error('无法计算拖动比例，请在场景加载完成后重试。');
  }
  const e = cameraMatrixWorld.elements;
  if (!e.every(Number.isFinite)) throw new Error('相机坐标无效，无法开始拖动。');

  // Camera local -Z is forward. Looking straight down has no horizontal
  // forward component; use local +X to retain a stable yaw in that limit.
  let forwardX = -e[8]!;
  let forwardZ = -e[10]!;
  const forwardLength = Math.hypot(forwardX, forwardZ);
  if (forwardLength > 1e-6) {
    forwardX /= forwardLength;
    forwardZ /= forwardLength;
  } else {
    const rightLength = Math.hypot(e[0]!, e[2]!);
    if (rightLength < 1e-6) throw new Error('相机朝向无效，无法开始拖动。');
    forwardX = e[2]! / rightLength;
    forwardZ = -e[0]! / rightLength;
  }
  const rightX = -forwardZ;
  const rightZ = forwardX;
  const upLength = Math.hypot(e[4]!, e[5]!, e[6]!);
  const projectedUp = upLength > 1e-6
    ? Math.abs((e[4]! * forwardX + e[6]! * forwardZ) / upLength)
    : 0;

  const perspectiveScale = 2 * depth * Math.tan(fovDegrees * Math.PI / 360) / viewportHeight;
  const horizontalScale = Math.min(maxMetersPerPixel, perspectiveScale);
  // A shallow viewing angle needs somewhat more depth travel. Bound that gain
  // to 2.5x and cap the final scale, including at extremely distant targets.
  const verticalScale = Math.min(maxMetersPerPixel, perspectiveScale / Math.max(0.4, projectedUp));

  return (dx, dy) => {
    if (![dx, dy].every(Number.isFinite)) throw new Error('拖动坐标无效。');
    // Negative screen Y means away from the viewer, positive means toward it.
    return [
      rightX * dx * horizontalScale - forwardX * dy * verticalScale,
      0,
      rightZ * dx * horizontalScale - forwardZ * dy * verticalScale,
    ];
  };
}
