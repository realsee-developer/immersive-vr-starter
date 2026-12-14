import { teamScene } from '../../src/lib/showcase-scene.ts';
import type { Five as FiveInstance, State as FiveState } from '@realsee/five';
import { loadShowcaseWork } from '../../src/lib/showcase-client';

export interface TourState {
  phase: 'loading' | 'ready' | 'error';
  mode: string;
  message: string;
  notice: string;
}
export const initialTourState: TourState = {
  phase: 'loading', mode: 'Panorama', message: 'Opening the real plant…', notice: '',
};
type Scene = { five: FiveInstance; layer: HTMLDivElement; stop?: () => void };

/** Portal-owned Work access; no credentials, starter backend or substitute scene. */
export function createTour(host: HTMLElement, onChange: (state: TourState) => void) {
  let state = { ...initialTourState };
  let disposed = false;
  let generation = 0;
  let current: Scene | null = null;
  let request: AbortController | null = null;
  let recovered = false;
  const pending = new Set<Scene>();
  const emit = (patch: Partial<TourState>) => {
    if (!disposed) { state = { ...state, ...patch }; onChange(state); }
  };
  const destroy = (scene: Scene) => {
    scene.stop?.(); scene.five.dispose(); scene.layer.remove(); pending.delete(scene);
  };
  const resize = new ResizeObserver(() => {
    current?.five.refresh({ width: host.clientWidth, height: host.clientHeight });
  });
  resize.observe(host);

  async function load(restore?: FiveState) {
    const token = ++generation;
    request?.abort();
    const controller = new AbortController();
    request = controller;
    emit({ phase: 'loading', message: 'Opening the real plant…', notice: '' });
    let staging: Scene | null = null;
    try {
      const [{ Five, parseWork }, work] = await Promise.all([
        import('@realsee/five'), loadShowcaseWork('factory-equipment', controller.signal),
      ]);
      if (disposed || token !== generation) return;
      const five = new Five({ imageOptions: { size: 1024 }, poweredByRealsee: false });
      const layer = document.createElement('div');
      layer.className = 'scene-layer'; layer.style.opacity = '0'; host.append(layer);
      staging = { five, layer }; pending.add(staging); five.appendTo(layer);
      await five.load(parseWork(work as Parameters<typeof parseWork>[0]), 'initial');
      if (disposed || token !== generation) {
        if (pending.has(staging)) destroy(staging);
        return;
      }
      if (restore) five.setState({ ...restore, workCode: five.work.workCode }, true);
      if (current) destroy(current);
      current = staging; pending.delete(staging); layer.style.opacity = '1';
      const stopMode = five.on('modeChange', mode => {
        if (current?.five === five) emit({ mode });
      });
      const stopErrors = five.on('pano.texture.error', () => {
        if (disposed || current?.five !== five || state.phase !== 'ready') return;
        if (!recovered) { recovered = true; void load(five.getCurrentState()); }
        else emit({ notice: 'A panorama asset could not load. Check your connection and reload to retry.' });
      });
      staging.stop = () => { stopMode(); stopErrors(); };
      five.refresh({ width: host.clientWidth, height: host.clientHeight });
      emit({ phase: 'ready', mode: five.state.mode, message: 'Ready' });
      teamScene?.ready();
    } catch {
      if (staging && pending.has(staging)) destroy(staging);
      if (!disposed && token === generation) emit({
        phase: current ? 'ready' : 'error', message: current ? 'Ready' : 'Scene unavailable',
        notice: 'The configured scene could not load. Check scene access, network connection and WebGL support.',
      });
    }
  }
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (host.parentElement?.requestFullscreen) await host.parentElement.requestFullscreen();
      else emit({ notice: 'Fullscreen is not available in this browser.' });
    } catch { emit({ notice: 'Fullscreen is not available in this browser.' }); }
  }
  void load();
  return {
    getFive: () => current?.five ?? null,
    toggleFullscreen,
    dismissNotice: () => emit({ notice: '' }),
    retry: () => { if (!current) void load(); },
    dispose() {
      disposed = true; ++generation; request?.abort(); resize.disconnect();
      if (current) destroy(current);
      for (const scene of [...pending]) destroy(scene);
      current = null;
    },
  };
}
export type Tour = ReturnType<typeof createTour>;
