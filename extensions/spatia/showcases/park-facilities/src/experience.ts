import { teamScene } from '../../../src/lib/showcase-scene.ts';
import type { Five as FiveInstance } from '@realsee/five';
import { Vector3 } from 'three';
import { readParkTour } from './api';

export type AssetCategory = 'signs' | 'trails' | 'benches' | 'ecology' | 'aerial' | 'other';
export const assetCategories: { id: AssetCategory; label: string; short: string; color: string; icon: string }[] = [
  { id: 'signs', label: 'Signs & Wayfinding', short: 'Signs', color: '#3b82f6', icon: 'M12 3v18M5 6h11l3 3-3 3H5zM8 21h8' },
  { id: 'trails', label: 'Trails & Boardwalks', short: 'Trails', color: '#14b8a6', icon: 'M3 20c5 0 5-5 9-5s4-5 9-5M7 9l2-2M15 5l2-2' },
  { id: 'benches', label: 'Benches', short: 'Benches', color: '#f59e0b', icon: 'M4 10h16M4 14h16M6 14v5M18 14v5M5 6h14' },
  { id: 'ecology', label: 'Ecology & Restoration', short: 'Ecology', color: '#22c55e', icon: 'M5 19C5 11 11 5 19 5c0 8-6 14-14 14zM5 19l7-7' },
  { id: 'aerial', label: 'Aerial Views', short: 'Aerial', color: '#a855f7', icon: 'M12 9v6M9 12h6M4 4l4 4M20 4l-4 4M4 20l4-4M20 20l-4-4' },
  { id: 'other', label: 'Other', short: 'Other', color: '#94a3b8', icon: 'M12 8h.01M11 12h1v5h1M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z' },
];
export function iconSvg(path: string) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
}
export interface AssetTag {
  id: string;
  title: string;
  description: string;
  contentType: string;
  category: AssetCategory;
  issue: 'safety' | 'maintenance' | null;
  assetId: string;
  condition: string;
  issueText: string;
  observation: string;
  images: string[];
  link: string;
  position: [number, number, number] | null;
  view: { panoIndex: number; longitude?: number; latitude?: number; fov?: number } | null;
}

export interface TourState {
  phase: 'loading' | 'ready' | 'error';
  title: string;
  mode: string;
  message: string;
  notice: string;
  tags: AssetTag[];
  tagsBusy: boolean;
  tagsError: string;
  hiddenCategories: AssetCategory[];
  issuesOnly: boolean;
  query: string;
  selectedTagId: string | null;
}
export const initialTourState: TourState = {
  phase: 'loading', title: teamScene?.name ?? 'Regional Park', mode: 'Panorama',
  message: 'Opening the park…', notice: '', tags: [], tagsBusy: true, tagsError: '',
  hiddenCategories: [], issuesOnly: false, query: '', selectedTagId: null,
};

// ---------- Editor tags (Hot data V4) -> park assets ----------
const record = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

function categorize(title: string, contentType: string): AssetCategory {
  const t = title.toLowerCase();
  if (contentType === 'VRLink' || t.includes('aerial')) return 'aerial';
  if (t.includes('bench')) return 'benches';
  if (t.includes('restoration') || t.includes('ecolog')) return 'ecology';
  if (/sign|map|signage/u.test(t)) return 'signs';
  if (/path|trail|boardwalk|broadwalk|track|trip hazard|roots/u.test(t)) return 'trails';
  return 'other';
}
function detectIssue(body: string): AssetTag['issue'] {
  const t = body.toLowerCase();
  if (/hazard|trip|roots? coming|unsafe|danger/u.test(t)) return 'safety';
  if (/issue:|damaged|encroach|no signage|needs |repair|missing/u.test(t)) return 'maintenance';
  return null;
}
/** Tags that matter to Bushcare volunteers: weeds, encroaching vegetation, erosion, restoration. */
export function isVegetation(tag: Pick<AssetTag, 'title' | 'description' | 'category'>): boolean {
  return tag.category === 'ecology' || /vegetat|weed|overgrow|encroach|lantana|erosion|revegetat|planting/iu.test(`${tag.title} ${tag.description}`);
}
// The public showcase always keeps the supplied anonymous presentation.
export const anonMode = true;
const ANON_RULES: [RegExp, string][] = [
  [/\bHinterland\s+Regional\s+Park\b/giu, 'Regional Park'],
  [/\b(?:City\s+of\s+Gold\s+Coast|Gold\s+Coast\s+City\s+Council|GCCC)\b\s*/giu, ''],
  [/\b(?:Hinterland|Gold\s+Coast|Mudgeeraba|Bonogin|NaturallyGC)\b\s*/giu, ''],
];
export function anonText(value: string): string {
  if (teamScene || !anonMode || !value) return value;
  let out = value;
  for (const [re, to] of ANON_RULES) out = out.replace(re, to);
  return out.replace(/\(\s+/gu, '(').replace(/\s+\)/gu, ')').replace(/\s{2,}/gu, ' ').replace(/\s+([.,;:])/gu, '$1').trim();
}
const anonLink = (url: string) => (anonMode && /goldcoast|\.gov\.au|realsee\.(?:ai|com)\//iu.test(url) ? '' : url);
function anonTag(tag: AssetTag): AssetTag {
  if (teamScene || !anonMode) return tag;
  return { ...tag, title: anonText(tag.title) || `${tag.contentType} tag`, description: anonText(tag.description), issueText: anonText(tag.issueText), observation: anonText(tag.observation), link: anonLink(tag.link) };
}
export function normalizeTags(raw: unknown): AssetTag[] {
  const list = record(raw) && Array.isArray(raw.tagList) ? raw.tagList : [];
  return list.flatMap((item: unknown, index: number): AssetTag[] => {
    if (!record(item) || item.enabled === false) return [];
    const data = record(item.data) ? item.data : {};
    const contentType = text(item.contentType) || 'Text';
    const title = text(data.title) || text(item.name) || text(data.vrLinkName) || `${contentType} tag`;
    const description = text(data.description);
    const pos = Array.isArray(item.position) && item.position.length === 3 && item.position.every((n) => typeof n === 'number' && Number.isFinite(n))
      ? (item.position as [number, number, number]) : null;
    const fs = record(item.fiveState) ? item.fiveState : null;
    const candidateIndex = fs ? num(fs.panoIndex) : undefined;
    const panoIndex = candidateIndex !== undefined && Number.isInteger(candidateIndex) && candidateIndex >= 0 ? candidateIndex : undefined;
    const media = JSON.stringify(data.mediaData ?? null);
    const images = [...new Set(media.match(/(?:https?:)?\/\/[^"\s]+?\.(?:jpe?g|png|webp|gif)(?:\?[^"\s]*)?/giu) || [])]
      .map((u) => (u.startsWith('//') ? `https:${u}` : u));
    const action = record(data.action) ? data.action : {};
    const link = text(data.targetUrl) || text(action.url);
    const assetId = (`${title} ${description}`.match(/\b\d{9,10}\b/u) || [''])[0];
    const condition = (description.match(/\b(good|fair|poor|damaged)\b(?:\s+condition)?/iu) || [''])[0].replace(/\s+condition/iu, '').toLowerCase();
    const issueText = (description.match(/issue:\s*([^\n]+)/iu)?.[1] ?? '').trim();
    const observation = (description.match(/observation:\s*([^\n]+)/iu)?.[1] ?? '').trim();
    return [{
      id: typeof item.id === 'string' || typeof item.id === 'number' ? String(item.id) : String(index), title, description, contentType, assetId, condition, issueText, observation,
      category: categorize(title, contentType),
      issue: detectIssue(`${title} ${description}`),
      images, link: /^https?:\/\//u.test(link) ? link : '',
      position: pos,
      view: panoIndex === undefined ? null : { panoIndex, longitude: num(fs!.longitude), latitude: num(fs!.latitude), fov: num(fs!.fov) },
    }].map(anonTag);
  });
}
export function tagVisible(tag: AssetTag, s: Pick<TourState, 'hiddenCategories' | 'issuesOnly' | 'query'>) {
  if (s.hiddenCategories.includes(tag.category)) return false;
  if (s.issuesOnly && !tag.issue) return false;
  const q = s.query.trim().toLowerCase();
  return !q || `${tag.title} ${tag.description}`.toLowerCase().includes(q);
}
const colorOf = (c: AssetCategory) => assetCategories.find((x) => x.id === c)?.color || '#94a3b8';

type MountedScene = { five: FiveInstance; layer: HTMLDivElement; stop?: () => void; hotspots?: HTMLDivElement; frame?: number };

/** The renderer and authorized data flow are shared. Each framework owns its UI. */
export function createTour(host: HTMLElement, onChange: (state: TourState) => void) {
  let state: TourState = { ...initialTourState };
  let disposed = false;
  let sceneGeneration = 0;
  let navigationGeneration = 0;
  let current: MountedScene | null = null;
  const pending = new Set<MountedScene>();
  let workRequest: AbortController | null = null;
  let modeBusy = false;
  const emit = (patch: Partial<TourState>) => {
    if (disposed) return;
    state = { ...state, ...patch };
    onChange(state);
  };
  const destroy = (scene: MountedScene) => {
    if (scene.frame) cancelAnimationFrame(scene.frame);
    scene.stop?.();
    scene.five.dispose();
    scene.layer.remove();
    pending.delete(scene);
  };
  const resize = new ResizeObserver(([entry]) => {
    const rect = entry?.contentRect;
    if (rect) current?.five.refresh({ width: rect.width, height: rect.height });
  });
  resize.observe(host);

  // Draw one dot per visible tag, projected from its 3D position every frame.
  const dots = new Map<string, HTMLButtonElement>();
  function buildHotspots(scene: MountedScene) {
    const layer = scene.hotspots;
    if (!layer) return;
    layer.replaceChildren();
    dots.clear();
    for (const tag of state.tags) {
      if (!tag.position) continue;
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = `hotspot${tag.issue ? ` hotspot-${tag.issue}` : ''}`;
      dot.style.setProperty('--dot', colorOf(tag.category));
      dot.setAttribute('aria-label', tag.title);
      dot.dataset.title = tag.title;
      dot.dataset.category = tag.category;
      if (isVegetation(tag)) dot.dataset.veg = '1';
      dot.dataset.short = tag.assetId ? tag.assetId.slice(-4) : (assetCategories.find((c) => c.id === tag.category)?.short || '').slice(0, 1);
      const cat = assetCategories.find((c) => c.id === tag.category);
      dot.innerHTML = `<span class="hotspot-icon">${cat ? iconSvg(cat.icon) : ''}</span><span class="hotspot-short">${dot.dataset.short}</span>`;
      dot.addEventListener('click', () => api.selectTag(tag.id, false));
      layer.append(dot);
      dots.set(tag.id, dot);
    }
    applyVisibility();
  }
  function applyVisibility() {
    for (const tag of state.tags) {
      const dot = dots.get(tag.id);
      if (!dot) continue;
      dot.hidden = !tagVisible(tag, state);
      dot.classList.toggle('hotspot-active', tag.id === state.selectedTagId);
    }
  }
  function startProjection(scene: MountedScene) {
    const view = new Vector3();
    const projected = new Vector3();
    const tick = () => {
      if (disposed || current !== scene || !scene.hotspots) return;
      scene.frame = requestAnimationFrame(tick);
      const camera = scene.five.camera;
      camera.updateMatrixWorld();
      const width = host.clientWidth, height = host.clientHeight;
      for (const tag of state.tags) {
        const dot = dots.get(tag.id);
        if (!dot || dot.hidden || !tag.position) continue;
        view.fromArray(tag.position).applyMatrix4(camera.matrixWorldInverse);
        projected.copy(view).applyMatrix4(camera.projectionMatrix);
        const x = (projected.x + 1) / 2 * width, y = (1 - projected.y) / 2 * height;
        if (view.z >= -0.05 || projected.z < -1 || projected.z > 1 || !Number.isFinite(x + y) || x < -40 || x > width + 40 || y < -40 || y > height + 40) {
          dot.style.display = 'none'; continue;
        }
        const distance = view.length();
        dot.style.display = '';
        dot.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${Math.max(0.6, Math.min(1.25, 12 / distance))})`;
        dot.style.opacity = distance > 40 && tag.id !== state.selectedTagId ? '0.55' : '1';
      }
    };
    scene.frame = requestAnimationFrame(tick);
  }

  async function loadScene() {
    const generation = ++sceneGeneration;
    workRequest?.abort();
    const request = new AbortController();
    workRequest = request;
    emit({ phase: 'loading', message: 'Opening your space…', notice: '' });
    let staging: MountedScene | null = null;
    try {
      const [{ Five, parseWork, ktx2 }, tour] = await Promise.all([
        import('@realsee/five'), readParkTour(request.signal),
      ]);
      ktx2.setTranscoderPath(import.meta.env.BASE_URL + 'vendor/basis/1.16/');
      const work = tour.work;
      if (disposed || generation !== sceneGeneration) return;
      const five = new Five({ imageOptions: { size: 1024 }, poweredByRealsee: false });
      const layer = document.createElement('div');
      layer.className = 'scene-layer';
      layer.style.opacity = '0';
      host.append(layer);
      staging = { five, layer };
      pending.add(staging);
      five.appendTo(layer);
      const hotspots = document.createElement('div');
      hotspots.className = 'hotspot-layer';
      layer.append(hotspots);
      staging.hotspots = hotspots;
      await five.load(parseWork(work as Parameters<typeof parseWork>[0]), 'initial');
      if (disposed || generation !== sceneGeneration) {
        if (pending.has(staging)) destroy(staging);
        return;
      }
      if (current) destroy(current);
      current = staging;
      pending.delete(staging);
      layer.style.opacity = '1';
      staging.stop = five.on('modeChange', (mode) => {
        if (current?.five === five) emit({ mode });
      });
      five.refresh({ width: host.clientWidth, height: host.clientHeight });
      startProjection(staging);
      const tags = normalizeTags(tour.labels);
      const tagsError = teamScene && !tags.length
        ? (tour.labels ? 'This scene has no visible facility tags.' : 'Facility tags unavailable. Check app permissions.') : '';
      emit({ tags, tagsBusy: false, tagsError, selectedTagId: null,
        phase: 'ready', title: teamScene?.name ?? 'Regional Park', mode: five.state.mode, message: 'Ready' });
      buildHotspots(staging);
      teamScene?.ready();

    } catch {
      if (staging && pending.has(staging)) destroy(staging);
      if (disposed || generation !== sceneGeneration) return;
      emit({ phase: current ? 'ready' : 'error', message: current ? 'Ready' : 'This space could not load.',
        notice: 'The park could not load. Check your connection and try again.' });
    }
  }

  async function changeMode() {
    if (!current || modeBusy || state.phase !== 'ready') return;
    modeBusy = true;
    const scene = current;
    try {
      await scene.five.changeMode(scene.five.state.mode === 'Panorama' ? 'Floorplan' : 'Panorama', undefined, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : undefined);
      if (current === scene) emit({ mode: scene.five.state.mode, notice: '' });
    } catch {
      if (current === scene) emit({ notice: 'A floorplan is not available for this space. You can keep exploring the current view.' });
    } finally { modeBusy = false; }
  }
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (host.parentElement?.requestFullscreen) await host.parentElement.requestFullscreen();
      else emit({ notice: 'Fullscreen is not available in this browser.' });
    } catch { emit({ notice: 'Fullscreen is not available in this browser.' }); }
  }
  const keyboard = (event: KeyboardEvent) => {
    if (event.key === 'Escape') { api.closeTag(); return; }
    if (event.ctrlKey || event.metaKey || event.altKey || /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/u.test((event.target as HTMLElement).tagName)) return;
    if (event.key.toLowerCase() === 'f') void toggleFullscreen();
  };
  document.addEventListener('keydown', keyboard);
  void loadScene();

  async function flyTo(tag: AssetTag) {
    const scene = current;
    if (!scene || !tag.view) return;
    const token = ++navigationGeneration;
    const active = () => !disposed && current === scene && token === navigationGeneration;
    const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 350;
    const five = scene.five;
    try {
      await five.changeMode('Panorama', undefined, duration === 0 ? 0 : undefined);
      if (!active()) return;
      await five.moveToPano({ workCode: five.work.workCode, panoIndex: tag.view.panoIndex }, { effect: 'fade', duration });
      if (!active()) return;
      const pose = { longitude: tag.view.longitude ?? five.state.longitude, latitude: tag.view.latitude ?? five.state.latitude, fov: tag.view.fov ?? five.state.fov };
      await five.updateCamera(pose, duration);
    } catch {
      if (active()) emit({ notice: 'This tag could not be located in the scene. You can still read its details.' });
    }
  }

  const api = {
    changeMode, toggleFullscreen,
    dismissNotice: () => emit({ notice: '' }),
    retry: () => { if (!current) void loadScene(); },
    toggleCategory: (category: AssetCategory) => {
      const hidden = state.hiddenCategories.includes(category)
        ? state.hiddenCategories.filter((c) => c !== category) : [...state.hiddenCategories, category];
      emit({ hiddenCategories: hidden }); applyVisibility();
    },
    setIssuesOnly: (issuesOnly: boolean) => { emit({ issuesOnly }); applyVisibility(); },
    setQuery: (query: string) => { emit({ query }); applyVisibility(); },
    selectTag: (id: string, fly = true) => {
      emit({ selectedTagId: id }); applyVisibility();
      const tag = state.tags.find((t) => t.id === id);
      if (tag && fly) void flyTo(tag);
    },
    closeTag: () => { ++navigationGeneration; emit({ selectedTagId: null }); applyVisibility(); },
    dispose() {
      disposed = true;
      ++sceneGeneration;
      ++navigationGeneration;
      workRequest?.abort();
      resize.disconnect(); document.removeEventListener('keydown', keyboard);
      if (current) destroy(current);
      for (const scene of [...pending]) destroy(scene);
      current = null;
    },
  };
  return api;
}
export type Tour = ReturnType<typeof createTour>;
