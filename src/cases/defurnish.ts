import { readArtifact } from './artifact';
import { requestApi } from '../api';
import { mountScene, type MountedScene } from '../recipes/mountScene';
import type { TeamVr } from '../../shared/contracts';
import './defurnish.css';

const selection = new URLSearchParams(location.hash.slice(1));
const handle = selection.get('scene');
const root = document.querySelector<HTMLElement>('#root')!;
root.innerHTML = `
  <main class="comparison">
    <header><strong>Furniture removal</strong><a href="/">Original example</a>
      <a href="/?scene-picker=1">Choose Team VR</a>
      <button id="edited" hidden>Choose edited VR</button>
      <button id="load" hidden>Load panorama export</button>
      <select id="points" aria-label="Exported capture point" hidden></select>
      <button id="photos">Open image pair</button>
    </header>
    <div id="stage"></div>
    <footer><span role="status"></span><button id="switch" hidden>Show edited</button></footer>
  </main>
  <dialog aria-label="Choose edited VR"><form method="dialog"><button>Cancel</button></form>
    <iframe title="Edited VR picker"></iframe>
  </dialog>
  <dialog aria-labelledby="pair-title"><h2 id="pair-title">Compare local panoramas</h2>
    <form id="pair"><label>Original 2:1 panorama<input type="file" accept="image/jpeg,image/png,image/webp" required></label>
    <label>Edited 2:1 panorama<input type="file" accept="image/jpeg,image/png,image/webp" required></label>
    <p role="alert"></p><button>Compare</button><button type="button" id="cancel">Cancel</button></form>
  </dialog>`;

const stage = root.querySelector<HTMLElement>('#stage')!;
const status = root.querySelector<HTMLElement>('footer span')!;
const choose = root.querySelector<HTMLButtonElement>('#edited')!;
const toggle = root.querySelector<HTMLButtonElement>('#switch')!;
const picker = root.querySelector<HTMLDialogElement>('dialog')!;
const pickerFrame = picker.querySelector('iframe')!;
const photoForm = root.querySelector<HTMLFormElement>('#pair')!;
const photos = photoForm.closest('dialog')!;
const layers: HTMLElement[] = [];
let original: MountedScene | undefined;
let edited: MountedScene | undefined;
let disposeImages: (() => void) | undefined;
let current = 0;

function layer() {
  const div = document.createElement('div');
  div.className = 'layer';
  div.style.visibility = 'hidden';
  stage.append(div);
  return div;
}
function show(index: number) {
  current = index;
  layers.forEach((div, i) => { div.style.visibility = i === index ? 'visible' : 'hidden'; });
  toggle.hidden = layers.length !== 2;
  toggle.textContent = index ? 'Show original' : 'Show edited';
  status.textContent = index ? 'Edited view' : 'Original view';
}

async function openScene(sceneHandle: string) {
  const {work} = await requestApi<{work:unknown}>('/api/team/work', {
    method: 'POST', body: JSON.stringify({sceneHandle}),
  });
  const target = layer();
  try {
    const scene = await mountScene(target, work);
    return { scene, target };
  } catch (error) { target.remove(); throw error; }
}

async function start() {
  if (!handle) {
    const tour = document.createElement('iframe');
    tour.src = 'https://realsee.ai/EOxx8d7D';
    tour.allow = 'fullscreen; autoplay; xr-spatial-tracking';
    tour.allowFullscreen = true;
    tour.title = 'Furniture removal · Realsee tour';
    stage.append(tour);
    status.textContent = 'Original Realsee example · Use the controls inside the tour.';
    return;
  }
  status.textContent = 'Loading your Team VR…';
  try {
    const {scene, target} = await openScene(handle);
    original = scene;
    layers.push(target);
    show(0);
    choose.hidden = false;
    status.textContent = 'Original · ' + (selection.get('name') || 'Team VR') + ' · Choose a matching edited VR to compare.';
    if (selection.get('confirmed') === '1') {
      const query = new URLSearchParams({ flow: selection.get('flow') || 'local' });
      await requestApi('/api/team/confirmed-scene?' + query, { method: 'POST', body: JSON.stringify({ sceneHandle: handle }) });
    }
  } catch {
    status.textContent = original ? 'VR loaded. Selection not confirmed. Please choose again.' : 'Could not open this Team VR. Refresh the selection.';
  }
}

choose.onclick = () => {
  pickerFrame.src = '/?scene-picker=1&pair=1';
  picker.showModal();
};
picker.onclose = () => pickerFrame.removeAttribute('src');
window.addEventListener('message', async event => {
  if (!picker.open || event.origin !== location.origin || event.source !== pickerFrame.contentWindow ||
      event.data?.type !== 'edited-scene' || !original) return;
  const {sceneHandle} = event.data as Pick<TeamVr, 'sceneHandle'>;
  if (typeof sceneHandle !== 'string') return;
  picker.close();
  choose.disabled = true;
  status.textContent = 'Loading edited VR…';
  try {
    const {scene, target} = await openScene(sceneHandle);
    if (scene.five.work.workCode === original.five.work.workCode) {
      scene.dispose(); target.remove();
      status.textContent = 'Select a different VR for the edited view.';
      return;
    }
    edited?.dispose();
    layers[1]?.remove();
    edited = scene;
    layers[1] = target;
    show(0);
    status.textContent = 'Original · Check that both tours use matching capture points and orientation.';
  } catch {
    status.textContent = 'Edited VR unavailable. Choose it again.';
  } finally { choose.disabled = false; }
});

toggle.onclick = async () => {
  const next = 1 - current;
  if (disposeImages) { show(next); return; }
  if (!original || !edited) return;
  const from = current ? edited.five : original.five;
  const to = current ? original.five : edited.five;
  const { panoIndex, longitude, latitude, fov } = from.getCurrentState();
  if (!to.observers.some(o => o.panoIndex === panoIndex && (o.active || o.loadable))) {
    status.textContent = 'No matching capture point. Return to a shared viewpoint.';
    return;
  }
  toggle.disabled = true;
  try {
    if (to.state.panoIndex !== panoIndex) await to.moveToPano({ workCode: to.work.workCode, panoIndex }, {duration: 0});
    await to.updateCamera({longitude, latitude, fov}, 0);
    show(next);
  } catch { status.textContent = 'Could not match this viewpoint.'; }
  finally { toggle.disabled = false; }
};

const load = root.querySelector<HTMLButtonElement>('#load')!;
const points = root.querySelector<HTMLSelectElement>('#points')!;
load.hidden = !handle;
let photoGeneration = 0;
async function showPhotos(files: Blob[]) {
  const generation = ++photoGeneration;
  const {comparePhotos} = await import('./photo-pair');
  const pair = await comparePhotos(files);
  if (generation !== photoGeneration) { pair.dispose(); return; }
  disposeImages?.(); original?.dispose(); edited?.dispose();
  original = edited = undefined;
  choose.hidden = true;
  layers.length = 0;
  layers.push(...pair.layers);
  stage.replaceChildren(...layers);
  disposeImages = pair.dispose;
  pair.draw();
  show(0);
}
async function openPoint() {
  const index = points.value;
  points.disabled = true;
  try {
    const source = await readArtifact('pano_' + index + '.jpg');
    const edited = await readArtifact('edited_' + index + '.jpg').catch(() => null);
    await showPhotos(edited ? [source, edited] : [source]);
    status.textContent = 'Capture ' + index + (edited ? ' · Original' : ' · Original only. Add an edited counterpart to compare.');
  } catch { status.textContent = 'Could not open the exported panorama. Check its format and dimensions.'; }
  finally { points.disabled = false; }
}
points.onchange = openPoint;
load.onclick = async () => {
  load.disabled = true;
  try {
    const {indexes} = JSON.parse(await (await readArtifact('index.json')).text()) as {indexes:number[]};
    points.replaceChildren(...indexes.map(index => new Option('Capture ' + index, String(index))));
    points.hidden = false;
    await openPoint();
  } catch { status.textContent = 'Finish the full panorama export in your agent, then try again.'; }
  finally { load.disabled = false; }
};

root.querySelector<HTMLButtonElement>('#photos')!.onclick = () => photos.showModal();
root.querySelector<HTMLButtonElement>('#cancel')!.onclick = () => photos.close();
photoForm.onsubmit = async event => {
  event.preventDefault();
  const files = [...photoForm.querySelectorAll('input')].map(input => input.files![0]!);
  const submit = photoForm.querySelector('button')!;
  submit.disabled = true;
  try {
    await showPhotos(files);
    points.hidden = true;
    photos.close();
  } catch { photoForm.querySelector('p')!.textContent = 'Choose two readable 2:1 images at the same resolution.'; }
  finally { submit.disabled = false; }
};
window.addEventListener('pagehide', e => {
  if (!e.persisted) { original?.dispose(); edited?.dispose(); disposeImages?.(); }
});
await start();
