import * as THREE from 'three';
import gsap from 'gsap';
import './style.css';
import { element } from './dom.ts';
import type { Room, Focus, Vec3, Storey, SoundMode, WallSegment } from './types.ts';
import type { PointCloud, CloudUniforms } from './cloud.ts';
import { loadCloud } from './cloud.ts';
import { EDLPass } from './edl.ts';
import { ToneMapPass } from './tonemap.ts';
import { AudioReactive } from './audio.ts';
import { CameraRig } from './rig.ts';
import { OVERVIEW, OVERVIEW_FOCUS, roomView, roomFocus } from './views.ts';
import { Hotspots, Sidebar, Popup } from './ui.ts';
import { SpherePano } from './pano.ts';
import { MeasureTool } from './measure.ts';
import { WallLines } from './walls.ts';
import { t, getLang, setLang, onLang } from './i18n.ts';
import { localScan, scanOverview } from './scan.ts';
import { asset } from './assets.ts';
let noClip = 30;
let overview = OVERVIEW;
let overviewFocus = OVERVIEW_FOCUS;
const isMobile = matchMedia('(max-width: 820px), (pointer: coarse)').matches;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = element;

// --- Renderer / scene ---------------------------------------------------------
const canvas = $<HTMLCanvasElement>('#gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, isMobile ? 1.5 : 2));
const BG = 0x07080a;
renderer.setClearColor(BG, 1);
// Depth shading (eye-dome lighting). Off by default: with the fine dots it
// draws dark outlines; depth comes from the fog / near fade in the shader.
// ?edl=1 (or any strength) turns it on; it needs the opaque dots, as does
// ?blend=opaque (the round-4 look).
const params = new URLSearchParams(location.search);
const edl = new EDLPass(renderer, { strength: Number(params.get('edl') ?? 0), background: BG });
const opaque = params.get('blend') === 'opaque' || edl.uniforms.uStrength.value > 0;
// See-through dots add up their light; this maps the sum to the screen.
const tone = opaque ? null : new ToneMapPass(renderer, { background: BG });
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.05, 200);
const motion = reducedMotion ? 0 : 1;
const rig = new CameraRig(camera, canvas, { motion });
rig.set({ pos: [OVERVIEW.pos[0] + 6, OVERVIEW.pos[1] + 14, OVERVIEW.pos[2] + 10], target: OVERVIEW.target });

const audio = new AudioReactive(asset('audio/test-loop.wav'));

let cloud: PointCloud | null = null;
let rooms: Room[] = [];
let currentId: string | null = null;
let hotspots: Hotspots, sidebar: Sidebar, popup: Popup, pano: SpherePano;
let measure: MeasureTool | undefined, walls: WallLines | undefined;
// Sound button, one click to the next mode (default 波动):
//   静音 mute    no music, the cloud is still
//   律动 rhythm  music on, the cloud reacts to it (the earlier "music on")
//   波动 wave    no music, the cloud keeps its gentle idle motion (the earlier
//                "music off")
let soundMode: SoundMode = 'wave';
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  const buf = renderer.getDrawingBufferSize(new THREE.Vector2());
  edl.setSize(buf.x, buf.y);
  tone?.setSize(buf.x, buf.y);
  if (cloud) {
    const h = buf.y;
    cloud.material.uniforms.uScale.value = h / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  }
}
addEventListener('resize', resize);

// --- Navigation ---------------------------------------------------------------
// Moving to a new place: the cloud breathes out from the destination (spreads
// and scatters), then draws back in while the camera arrives.
const FLY = 1.6; // seconds for a move between places
function transitionPulse(origin: Vec3) {
  if (!cloud) return;
  if (reducedMotion) return;
  const u = cloud.material.uniforms;
  u.uOrigin.value.fromArray(origin);
  const amt = reducedMotion ? 0.3 : 1;
  gsap.killTweensOf([u.uExpand, u.uScatter]);
  gsap.timeline()
    .to(u.uExpand, { value: 0.32 * amt, duration: 0.55, ease: 'sine.out' })
    .to(u.uExpand, { value: 0, duration: 1.25, ease: 'power2.inOut' });
  gsap.timeline()
    .to(u.uScatter, { value: 0.12 * amt, duration: 0.5, ease: 'sine.out' })
    .to(u.uScatter, { value: 0, duration: 1.3, ease: 'power2.inOut' });
}
function setClip(y: number | null) {
  if (!cloud) return;
  gsap.to(cloud.material.uniforms.uClipY, { value: y ?? noClip, duration: 1.3, ease: 'power2.inOut' });
}
// Global view: every point at full strength (no focus or depth fade), so the
// whole cloud reads from above. In a room: the focus stands out from the rest.
function setGlobal(on: boolean, duration = FLY) {
  if (!cloud) return;
  const u = cloud.material.uniforms;
  const opts = { duration, ease: 'power2.inOut', overwrite: 'auto' as const };
  gsap.to(u.uFocusAmt, { value: on ? 0 : 1, ...opts });
  gsap.to(u.uDepthAmt, { value: on ? 0 : 1, ...opts });
  gsap.to(u.uOverview, { value: on ? 1 : 0, ...opts });
}
function setFocus({ center, r, w }: Focus, duration = FLY) {
  if (!cloud) return;
  const u = cloud.material.uniforms;
  const [x, y, z] = center;
  const ease = 'power2.inOut';
  gsap.to(u.uFocus.value, { x, y, z, duration, ease });
  gsap.to(u.uFocusR, { value: r, duration, ease });
  gsap.to(u.uFocusW, { value: w, duration, ease });
}
function goRoom(id: string, { updateHash = true } = {}) {
  if (!cloud) return;
  const index = rooms.findIndex((r) => r.id === id);
  if (index < 0) return goHome();
  const room = rooms[index];
  currentId = id;
  // A room on the hidden storey: show its storey.
  if (storey !== 'all' && storeyOf(room) !== storey) setStorey(storeyOf(room));
  // Orbit around the scan station (the floor is ~1.1 m below the scanner);
  // the panorama follows the same camera.
  rig.flyTo({ pos: roomView(room).pos, target: room.hotspot }, FLY, {
    station: { center: room.hotspot, floorY: room.hotspot[1] - 0.8 },
  });
  popupEl.classList.remove('was-dragged');
  setFocus(roomFocus(room));
  setGlobal(false);
  setClip(room.clipY);
  transitionPulse(room.hotspot);
  popup.show(room, index, rooms.length);
  hotspots.setActive(id);
  sidebar.setActive(id);
  if (isMobile) sidebar.toggle(false);
  if (updateHash && !localScan) history.replaceState(null, '', `#${id}`);
}

function goHome() {
  if (!cloud) return;
  currentId = null;
  rig.flyTo(overview, FLY);
  setFocus(overviewFocus);
  setGlobal(true);
  setClip(null);
  transitionPulse(overviewFocus.center);
  popup.hide();
  hotspots.setActive(null);
  sidebar.setActive(null);
  if (!localScan) history.replaceState(null, '', location.pathname + location.search);
}

// --- Storeys: 全部 / 1F / 2F ------------------------------------------------------
// Each point carries its storey (tools/prepare_cloud.py); outdoor places count
// as 1F.
let storey: Storey = 'all';
const storeyOf = (room: Room): Storey => localScan ? (room.level ? `${room.level}` : 'all') : (room.zone === '二层' ? '2' : '1');
if (localScan) {
  const group = $('.storeys');
  group.querySelectorAll('button:not([data-storey="all"])').forEach(el => el.remove());
  group.hidden = !localScan.floors.length;
  group.classList.add('storeys--scan');
  for (const floor of localScan.floors) {
    const button = document.createElement('button');
    button.dataset.storey = String(floor.id);
    button.className = 'js-storey';
    button.textContent = floor.name;
    button.setAttribute('aria-pressed', 'false');
    group.append(button);
  }
}
const storeyBtns = [...document.querySelectorAll<HTMLButtonElement>('.js-storey')];
function setStorey(s: Storey) {
  storey = s;
  for (const b of storeyBtns) b.setAttribute('aria-pressed', String(b.dataset.storey === s));
  if (!cloud) return;
  const u = cloud.material.uniforms;
  const opts = { duration: 0.8, ease: 'power2.inOut', overwrite: 'auto' as const };
  if (localScan) {
    // Both drawing materials and the measurement picker share the same kind attribute.
    const level = s === 'all' ? 0 : Number(s);
    const kind = cloud.points.geometry.getAttribute('kind');
    for (let i = 0; i < cloud.count; i++) {
      kind.setX(i, (kind.getX(i) & 127) | (level && localScan.levels[i] !== level ? 128 : 0));
    }
    kind.needsUpdate = true;
    u.uShow2.value = 0;
    walls?.selectFloor(level);
  } else {
    gsap.to(u.uShow1, { value: s === '2' ? 0 : 1, ...opts });
    gsap.to(u.uShow2, { value: s === '1' ? 0 : 1, ...opts });
  }
  // One storey from above: leave its ceilings out so the rooms show.
  gsap.to(u.uCeil, { value: s === 'all' ? 1 : 0, ...opts });
  hotspots.setVisible((room) => s === 'all' || storeyOf(room) === s);
  // The room being viewed is on the hidden storey: back to the whole cloud.
  if (currentId && s !== 'all' && storeyOf(rooms.find((r) => r.id === currentId)!) !== s) goHome();
}
for (const b of storeyBtns) b.addEventListener('click', () => cloud && setStorey(b.dataset.storey as Storey));
function step(dir: number) {
  const i = rooms.findIndex((r) => r.id === currentId);
  goRoom(rooms[(i + dir + rooms.length) % rooms.length].id);
}

addEventListener('keydown', (e) => {
  if (!cloud || !document.body.classList.contains('is-ready')) return;
  if (e.key === 'Escape') {
    if (measure?.active) return measure.escape() || setMeasure(false);
    return currentId ? goHome() : sidebar.toggle(false);
  }
  if (measure?.active) {
    if (e.key === 'Enter') measure.closeArea();
    if (e.key === 'Backspace' || ((e.metaKey || e.ctrlKey) && e.key === 'z')) {
      e.preventDefault();
      measure.undo();
    }
  }
  if (currentId && e.key === 'ArrowRight') step(1);
  if (currentId && e.key === 'ArrowLeft') step(-1);
});

// --- Idle motion ---------------------------------------------------------------
// The cloud (drift, breathing, music reaction) and the hand-held camera rest
// when the sound is muted or while measuring.
function applyMotion(duration = 1.2) {
  if (!cloud) return;
  const still = soundMode === 'mute' || measure?.active;
  const u = cloud.material.uniforms;
  const opts = { duration, ease: 'sine.inOut', overwrite: 'auto' as const };
  gsap.to(u.uDrift, { value: still ? 0 : motion, ...opts });
  gsap.to(rig, { sway: still ? 0 : 1, ...opts });
}

// --- Sound: 静音 → 律动 → 波动 ------------------------------------------------------
const SOUND_ORDER: SoundMode[] = ['mute', 'rhythm', 'wave'];
const soundName = (mode: SoundMode) => t(`sound.${mode}`);
const soundBtn = $('.js-music');
const soundLabel = $('.js-sound-label');
let labelTimer = 0;
function syncSound() {
  const name = soundName(soundMode);
  soundBtn.classList.toggle('is-playing', audio.playing);
  soundBtn.dataset.sound = soundMode;
  soundBtn.setAttribute('aria-label', t('sound.aria', { name }));
  soundBtn.title = name;
}
async function setSound(mode: SoundMode) {
  soundMode = mode;
  if (mode === 'rhythm') {
    if (!audio.playing) {
      try { await audio.start(); } catch (err) { console.warn(err); }
    }
  } else {
    audio.pause();
  }
  syncSound();
  applyMotion();
}
soundBtn.addEventListener('click', () => {
  void setSound(SOUND_ORDER[(SOUND_ORDER.indexOf(soundMode) + 1) % SOUND_ORDER.length]);
  // Name the new mode briefly under the button.
  soundLabel.textContent = soundName(soundMode);
  soundLabel.classList.add('is-shown');
  clearTimeout(labelTimer);
  labelTimer = window.setTimeout(() => soundLabel.classList.remove('is-shown'), 1400);
});
// --- Measuring ------------------------------------------------------------------
const measureBtn = $('.js-measure');
function setMeasure(on: boolean) {
  if (!measure) return;
  measure.setActive(on);
  measureBtn.setAttribute('aria-pressed', String(on));
  if (!on) measure.hideOverlay();
  applyMotion(on ? 0.5 : 1.2);
}
measureBtn.addEventListener('click', () => setMeasure(!measure?.active));
// The bar sits at the bottom centre; it moves left of the room card, or above
// it when there is no room beside it.
const measureBar = $('.measure-bar');
function placeMeasureBar() {
  const bar = measureBar;
  bar.style.left = '';
  bar.style.bottom = '';
  const r = bar.getBoundingClientRect();
  if (!popupEl.classList.contains('is-open')) return;
  const p = popupEl.getBoundingClientRect();
  if (r.right <= p.left - 12 || r.bottom <= p.top) return;
  const side = sidebar?.root.classList.contains('is-open') ? sidebar.root.getBoundingClientRect().right : 0;
  const left = p.left - 16 - r.width;
  if (left >= side + 16) bar.style.left = `${left + r.width / 2}px`;
  else bar.style.bottom = `${innerHeight - p.top + 12}px`;
}
// --- Wall outlines -----------------------------------------------------------------
const wallsBtn = $('.js-walls');
function setWalls(on: boolean) {
  if (!walls) return;
  wallsBtn.setAttribute('aria-pressed', String(on));
  gsap.to(walls.opacity, { value: on ? 0.9 : 0, duration: 0.6, ease: 'sine.inOut', overwrite: 'auto' as const });
}
wallsBtn.addEventListener('click', () => setWalls(wallsBtn.getAttribute('aria-pressed') !== 'true'));
$('.js-m-exit').addEventListener('click', () => setMeasure(false));

// The navigation's close button also leaves the room for the whole cloud.
$('.js-menu').addEventListener('click', () => {
  if (!sidebar) return;
  const open = !sidebar.root.classList.contains('is-open');
  sidebar.toggle(open);
  if (!open && currentId) goHome();
});
// --- Look switch: 1 = round-5 solid dots, 2 = current see-through look -------
const lookBtns = [...document.querySelectorAll<HTMLButtonElement>('.js-look')];
function setLook(n: number) {
  if (!cloud) return;
  cloud.setLook(n);
  for (const b of lookBtns) b.setAttribute('aria-pressed', String(Number(b.dataset.look) === cloud.look));
}
for (const b of lookBtns) b.addEventListener('click', () => cloud && setLook(Number(b.dataset.look)));
$('.js-reset').addEventListener('click', () => cloud && goHome());
const popupEl = $('#popup');
// --- Language: 中文 / English ---------------------------------------------------
let loadFailed = false;
function showPointCount() {
  if (!cloud || loadFailed) return;
  if (localScan) {
    const n = cloud.count.toLocaleString(), total = localScan.sourcePoints.toLocaleString();
    $('.js-progress').textContent = getLang() === 'zh' ? `预览 ${n} / ${total} 个点` : `${n} of ${total} points`;
    return;
  }
  $('.js-progress').textContent = t('points', { n: (cloud.count / 1e4).toFixed(0), m: (cloud.count / 1e6).toFixed(1) });
}
onLang(() => {
  syncSound();
  soundLabel.textContent = soundName(soundMode);
  showPointCount();
  if (loadFailed) $('.js-progress').textContent = t('loadFailed');
  hotspots?.relabel();
  sidebar?.relabel();
  popup?.relabel();
  measure?._sync();
  if (measure?.active) placeMeasureBar();
});
$('.js-lang').addEventListener('click', () => setLang(getLang() === 'en' ? 'zh' : 'en'));
syncSound();
// --- Boot ---------------------------------------------------------------------
async function boot() {
  const progress = $('.js-progress');
  const [loaded, roomData, wallData] = await Promise.all([
    loadCloud(localScan?.cloud ?? asset(`data/${isMobile ? 'cloud_mobile.bin' : 'cloud.bin'}`), (p) => {
      progress.textContent = `${Math.round(p * 100)}%`;
    }, { mobile: isMobile, opaque }),
    localScan ? localScan.rooms : fetch(asset('data/rooms.json')).then((r) => { if (!r.ok) throw new Error('Rooms unavailable'); return r.json() as Promise<Room[]>; }),
    // Optional: without the file the walls button stays hidden.
    localScan ? { segments: localScan.walls } : fetch(asset('data/walls.json')).then((r) => (r.ok ? r.json() as Promise<{ segments: WallSegment[] }> : null)).catch(() => null),
  ]);
  cloud = loaded;
  rooms = localScan ? roomData : roomData.map((r) => ({ ...r, photo: asset(r.photo), thumb: asset(r.thumb) }));
  if (localScan) {
    if (cloud.count !== localScan.count) throw new Error('Point count mismatch');
    overview = scanOverview(cloud.min, cloud.max, camera.aspect);
    const distance = new THREE.Vector3(...overview.pos).distanceTo(new THREE.Vector3(...overview.target));
    overviewFocus = { center: overview.target, r: distance / 2, w: distance };
    rig.freeLimits = { floorY: cloud.min[1] - 1, dMin: Math.min(1, distance / 8), dMax: distance * 3 };
    camera.far = Math.max(200, distance * 5);
    noClip = cloud.max[1] + 2;
    cloud.material.uniforms.uClipY.value = noClip;
    rig.set(overview);
    if (!rooms.length) {
      $('.js-menu').hidden = true;
      document.body.classList.add('scan-no-places');
    }
    if (!localScan.floors.length && localScan.classes.ceiling > 0) {
      // Keep a single-floor interior visible from above, with access to the complete scan.
      const group = $('.storeys');
      const ceiling = document.createElement('button');
      const label = () => { ceiling.textContent = getLang() === 'zh' ? '天花板' : 'Ceiling'; };
      onLang(label);
      label();
      const toggle = (show: boolean) => {
        loaded.material.uniforms.uCeil.value = Number(show);
        ceiling.setAttribute('aria-pressed', String(show));
      };
      toggle(false);
      ceiling.onclick = () => toggle(!loaded.material.uniforms.uCeil.value);
      group.replaceChildren(ceiling);
      group.hidden = false;
    }
    if (localScan.classified) {
      const group = $('.storeys');
      if (group.hidden) group.replaceChildren();
      group.hidden = false;
      const button = document.createElement('button');
      const legend = document.createElement('div');
      legend.className = 'scan-legend';
      const { classes } = localScan;
      const label = () => {
        const zh = getLang() === 'zh';
        button.textContent = zh ? '逐点分类' : 'Classes';
        const labels = zh ? ['地面', '墙体', '天花板', '物体', '植被'] : ['Floor', 'Wall', 'Ceiling', 'Object', 'Foliage'];
        legend.replaceChildren(...([classes.floor, classes.wall, classes.ceiling, classes.object, classes.foliage]).map((n, i) => {
          const row = document.createElement('span');
          row.textContent = labels[i] + ' ' + n.toLocaleString();
          row.style.borderColor = ['#e68c33', '#d9d9d9', '#4073ff', '#ff4080', '#4de64d'][i];
          return row;
        }));
      };
      onLang(label);
      label();
      const toggle = (show: boolean) => {
        loaded.material.uniforms.uDebug.value = Number(show);
        button.setAttribute('aria-pressed', String(show));
        legend.hidden = !show;
      };
      toggle(params.has('semantic'));
      button.onclick = () => toggle(!loaded.material.uniforms.uDebug.value);
      group.append(button, legend);
    }
  }
  cloud.material.uniforms.uDrift.value = 0;
  rig.sway = 0;
  if (params.has('semantic')) cloud.material.uniforms.uDebug.value = 1;
  // Look 1 by default; ?look=2 starts with the see-through look.
  setLook(params.get('look') === '2' ? 2 : 1);
  setGlobal(true, 0);
  scene.add(cloud.points);
  if (wallData?.segments?.length) walls = new WallLines(wallData.segments, cloud.material.uniforms);
  else wallsBtn.hidden = true;
  setFocus(overviewFocus, 0);
  resize();

  hotspots = new Hotspots($('#hotspots'), rooms, (id) => goRoom(id));
  sidebar = new Sidebar($('#sidebar'), rooms, (id) => goRoom(id));
  // Free-mode camera target stays over the model.
  rig.bounds = new THREE.Box3(
    new THREE.Vector3(cloud.min[0] - 2, localScan ? cloud.min[1] : 0, cloud.min[2] - 2),
    new THREE.Vector3(cloud.max[0] + 2, cloud.max[1], cloud.max[2] + 2),
  );
  pano = new SpherePano($<HTMLCanvasElement>('.popup__sphere'), rig, { onInteract: () => popupEl.classList.add('was-dragged') });
  popup = new Popup(popupEl, { onClose: goHome, onPrev: () => step(-1), onNext: () => step(1), pano });

  measure = new MeasureTool({
    renderer, camera, canvas, cloud, root: $('#measure'), bar: $('.measure-bar'), spacing: isMobile ? 0.06 : 0.03,
  });
  showPointCount();
  document.body.classList.add('is-loaded');
  gsap.to(cloud.material.uniforms.uScatter, { value: reducedMotion ? 0 : 0.35, duration: reducedMotion ? 0 : 2, ease: 'sine.out' });
}

async function enter(withSound: boolean) {
  if (!cloud) return;
  await setSound(withSound ? 'rhythm' : 'wave');
  document.body.classList.add('is-ready');
  rig.enabled = true;
  gsap.to(cloud.material.uniforms.uScatter, { value: 0, duration: reducedMotion ? 0 : 4, ease: 'power2.out' });
  const hash = localScan ? '' : decodeURIComponent(location.hash.slice(1));
  if (hash && rooms.some((r) => r.id === hash)) {
    goRoom(hash, { updateHash: false });
  } else {
    rig.flyTo(overview, reducedMotion ? 1 : 3.5);
  }
  if (!isMobile && rooms.length) sidebar.toggle(true);
}
$('.js-enter').addEventListener('click', () => { void enter(true); });
$('.js-enter-muted').addEventListener('click', () => { void enter(false); });

// Global point cloud: once the user moves the camera, full detail follows
// the orbit target (and widens as they zoom out).
function followFocus(u: CloudUniforms, dt: number) {
  gsap.killTweensOf([u.uFocus.value, u.uFocusR, u.uFocusW]);
  const e = 1 - Math.exp(-dt * 3);
  const r = THREE.MathUtils.clamp(rig.cur.dist * 0.38, 4, 14);
  u.uFocus.value.lerp(rig.cur.target, e);
  u.uFocusR.value += (r - u.uFocusR.value) * e;
  u.uFocusW.value += (r * 1.8 - u.uFocusW.value) * e;
}
// --- Loop ---------------------------------------------------------------------
const clock = new THREE.Timer();
clock.connect(document);
const rootStyle = document.documentElement.style;
let animationFrame = 0;
function frame() {
  clock.update();
  const dt = Math.min(clock.getDelta(), 0.1);
  const t = clock.getElapsed();
  audio.update(dt);
  if (cloud) {
    const u = cloud.material.uniforms;
    u.uTime.value = t;
    // uDrift is `motion`, or 0 when muted / measuring (see applyMotion).
    u.uLevel.value = audio.level * u.uDrift.value;
    u.uLow.value = audio.low * u.uDrift.value;
    u.uHigh.value = audio.high * u.uDrift.value;
    rig.update(t, dt);
    if (!currentId && rig.userMoved) followFocus(u, dt);
    // Depth fade is relative to the view distance, but zooming in close should
    // not black out the room: never fade nearer than 6 m.
    u.uDepthRef.value = Math.max(6, camera.position.distanceTo(rig.target));
    // Look 1 draws solid dots straight to the screen, as in round 5.
    if (tone && cloud.look === 2) tone.render(scene, camera);
    else if (edl.uniforms.uStrength.value > 0) edl.render(scene, camera);
    else renderer.render(scene, camera);
    if (walls) walls.render(renderer, camera);
    if (hotspots) hotspots.update(camera, u.uClipY.value, innerWidth, innerHeight);
    if (pano) pano.update();
    if (measure?.active) {
      measure.update();
      placeMeasureBar();
    }
    rootStyle.setProperty('--beat', audio.low.toFixed(3));
    rootStyle.setProperty('--level', audio.level.toFixed(3));
  }
  animationFrame = requestAnimationFrame(frame);
}

document.addEventListener('visibilitychange', () => {
  cancelAnimationFrame(animationFrame);
  if (!document.hidden) {
    clock.reset(); // Discard time spent in the background.
    frame();
  }
});

resize();
frame();
boot().catch((err) => {
  console.error(err);
  loadFailed = true;
  $('.js-progress').textContent = t('loadFailed');
});

// Hooks for automated screenshots (only with ?debug).
if (params.has('debug')) {
  Object.assign(window, { __app: { setLang, goRoom, goHome, enter, rig, audio, setFocus, setLook, setSound, setMeasure, setStorey, setWalls, get walls() { return walls; }, get measure() { return measure; }, edl, tone, get pano() { return pano; }, get cloud() { return cloud; } } });
}
