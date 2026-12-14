import type { Five } from '@realsee/five';
import { Vector3 } from 'three';
import type { EquipmentAnchor } from './anchors';

export function navigationDuration() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 500;
}

export async function navigateToAnchor(five: Five, anchor: EquipmentAnchor, verticalOffset = 0) {
  const duration = navigationDuration();
  if (five.state.mode !== 'Panorama') await five.changeMode('Panorama', undefined, duration === 0 ? 0 : undefined);
  if (five.state.panoIndex !== anchor.panoIndex) {
    await five.moveToPano({ workCode: five.work.workCode, panoIndex: anchor.panoIndex }, { effect: 'fade', duration });
  }
  const [x,y,z] = anchor.direction;
  await five.updateCamera({ longitude: Math.atan2(-x,-z), latitude: Math.max(-1.3, Math.min(1.3, -Math.asin(y) + verticalOffset)), fov: 90 }, duration);
}

export function trackAnchors(five: Five, root: HTMLElement, anchors: EquipmentAnchor[], onPano: (index: number) => void) {
  let lastPano = -1;
  const update = () => {
    const state = five.getCurrentState();
    if (lastPano !== state.panoIndex) { lastPano = state.panoIndex; onPano(lastPano); }
    // Read-only, non-sensitive camera telemetry for interaction verification.
    root.dataset.camera = JSON.stringify({ panoIndex: state.panoIndex, longitude: state.longitude, latitude: state.latitude, fov: state.fov, mode: state.mode });
    for (const anchor of anchors) {
      const element = root.querySelector<HTMLElement>(`[data-anchor="${anchor.equipmentId}"]`);
      if (!element) continue;
      const observer = five.observers.find(item => item.panoIndex === anchor.panoIndex);
      const world = observer?.position.clone().add(new Vector3(...anchor.direction).multiplyScalar(10));
      // Panorama directions have no measured depth. Do not test the arbitrary
      // projection radius against model geometry as if it were an equipment position.
      const point = world && state.mode === 'Panorama' && state.panoIndex === anchor.panoIndex ? five.project2d(world, false) : null;
      const visible = point && point.x >= 24 && point.y >= 76 && point.x <= root.clientWidth-24 && point.y <= root.clientHeight-100;
      element.hidden = !visible;
      if (point) { element.style.left = `${point.x}px`; element.style.top = `${point.y}px`; }
    }
  };
  update();
  const stop = five.on('render', update);
  return stop;
}
