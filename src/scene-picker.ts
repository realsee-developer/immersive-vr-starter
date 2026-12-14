import type { TeamDirectory, TeamVr } from '../shared/contracts';
import { requestApi } from './api';
import './scene-picker.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing scene picker root');
root.innerHTML = `
<main class="scene-picker">
  <a href="/">Realsee</a>
  <h1>Choose a Team scene</h1>
  <label for="scene-search">Search by name or resource code</label>
  <input type="search" id="scene-search" />
  <p role="status" id="scene-count"></p>
  <button id="scene-retry" type="button" hidden>Retry</button>
  <nav id="scene-pagination" aria-label="Scene pages" hidden>
    <button id="scene-previous" type="button">Previous</button>
    <label for="scene-page">Page</label>
    <select id="scene-page"></select>
    <span id="scene-page-total"></span>
    <button id="scene-next" type="button">Next</button>
  </nav>
  <ul id="scene-list"></ul>
  <dialog aria-labelledby="scene-preview-title" id="scene-preview">
    <header>
      <h2 id="scene-preview-title"></h2>
      <form method="dialog"><button type="submit" autofocus>Close preview</button></form>
    </header>
    <p id="scene-preview-status" role="status" hidden></p>
    <iframe title="Interactive VR preview" referrerpolicy="no-referrer" allowfullscreen></iframe>
    <footer><button id="scene-confirm" type="button">Use this scene</button></footer>
  </dialog>
</main>`;

const search = document.querySelector<HTMLInputElement>('#scene-search')!;
const list = document.querySelector<HTMLUListElement>('#scene-list')!;
const count = document.querySelector<HTMLParagraphElement>('#scene-count')!;
const retry = document.querySelector<HTMLButtonElement>('#scene-retry')!;
const dialog = document.querySelector<HTMLDialogElement>('#scene-preview')!;
const title = dialog.querySelector('h2')!;
const frame = dialog.querySelector('iframe')!;
const confirm = dialog.querySelector<HTMLButtonElement>('#scene-confirm')!;
const previewStatus = dialog.querySelector<HTMLParagraphElement>('#scene-preview-status')!;
const pagination = document.querySelector<HTMLElement>('#scene-pagination')!;
const previous = document.querySelector<HTMLButtonElement>('#scene-previous')!;
const next = document.querySelector<HTMLButtonElement>('#scene-next')!;
const pageSelect = document.querySelector<HTMLSelectElement>('#scene-page')!;
const pageTotal = document.querySelector<HTMLSpanElement>('#scene-page-total')!;
const pageSize = 24;
const flow = new URLSearchParams(window.location.search).get('flow') || crypto.randomUUID();
let visiblePage = 1;
type DirectoryPage = { page: number; inactive: boolean };
type ListedScene = DirectoryPage & { scene: TeamVr; receivedAt: number };
const scenes = new Map<string, ListedScene>();
let loading = false;
let failedPage: DirectoryPage | undefined;
let selected: ListedScene | undefined;

function coverThumbnail(source: string) {
  const url = new URL(source);
  const supportsImageProcessing = /(^|\.)realsee-cdn\.(com|cn)$/u.test(url.hostname);
  // Rewrite standalone image rules only. Preserve signed and other query strings.
  if (supportsImageProcessing && (!url.search || /^\?imageMogr2\/[^&=]+$/u.test(url.search))) {
    url.search = 'imageMogr2/crop/480x270/gravity/center';
  }
  return url.href;
}

function viewerUrl(scene: TeamVr, confirmed = false) {
  const selection = new URLSearchParams({ scene: scene.sceneHandle, name: scene.name });
  if (confirmed) {
    selection.set('confirmed', '1');
    if (flow) selection.set('flow', flow);
  }
  const query = new URLSearchParams();
  if (!confirmed && import.meta.env.STARTER_CASE) query.set('preview', '1');
  if (['gallery', 'point-cloud'].includes(import.meta.env.STARTER_CASE) && new URLSearchParams(location.search).get('lang') === 'zh') query.set('lang', 'zh');
  return `/${query.size ? '?' + query.toString() : ''}#${selection}`;
}

function readPage({ page, inactive }: DirectoryPage) {
  return requestApi<TeamDirectory>(`/api/team/vrs?page=${page}&pageSize=${pageSize}${inactive ? '&active=0' : ''}`);
}

async function getCurrentScene(entry: ListedScene) {
  // The local server's signed scene handles expire after five minutes.
  if (Date.now() - entry.receivedAt < 4 * 60_000) return entry.scene;
  const directory = await readPage(entry);
  const scene = directory.list.find((item) => item.resourceCode === entry.scene.resourceCode);
  if (!scene) throw new Error('Scene directory changed');
  entry.scene = scene;
  entry.receivedAt = Date.now();
  return scene;
}

function showPreviewStatus(message: string) {
  previewStatus.textContent = message;
  previewStatus.hidden = !message;
}

async function openPreview(entry: ListedScene) {
  selected = entry;
  title.textContent = entry.scene.name;
  confirm.disabled = true;
  showPreviewStatus('Opening preview…');
  dialog.showModal();
  try {
    const scene = await getCurrentScene(entry);
    if (selected !== entry) return;
    frame.src = viewerUrl(scene);
    showPreviewStatus('');
    confirm.disabled = false;
  } catch {
    if (selected === entry) showPreviewStatus('Could not open this scene. Close the preview and refresh the page to try again.');
  }
}

function render() {
  const query = search.value.trim().toLowerCase();
  const matches = [...scenes.values()].filter(({ scene }) =>
    `${scene.name} ${scene.resourceCode}`.toLowerCase().includes(query)
  );
  const pages = Math.max(1, Math.ceil(matches.length / pageSize));
  visiblePage = Math.min(visiblePage, pages);
  const offset = (visiblePage - 1) * pageSize;
  if (pageSelect.options.length !== pages) {
    pageSelect.replaceChildren(...Array.from({ length: pages }, (_, index) =>
      new Option(String(index + 1), String(index + 1))
    ));
  }
  pageSelect.value = String(visiblePage);
  pageTotal.textContent = `of ${pages}`;
  pagination.hidden = pages === 1;
  previous.disabled = visiblePage === 1;
  next.disabled = visiblePage === pages;
  list.replaceChildren(...matches.slice(offset, offset + pageSize).map((entry) => {
    const { scene } = entry;
    const card = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    const cover = document.createElement('span');
    cover.className = 'scene-cover';
    cover.textContent = 'No cover available';
    if (scene.coverUrl) {
      const image = document.createElement('img');
      image.alt = '';
      image.loading = 'lazy';
      image.referrerPolicy = 'no-referrer';
      image.addEventListener('error', () => image.remove(), { once: true });
      image.src = coverThumbnail(scene.coverUrl);
      cover.append(image);
    }
    const label = document.createElement('strong');
    label.textContent = scene.name;
    const code = document.createElement('small');
    code.textContent = scene.resourceCode;
    button.append(cover, label, code);
    button.addEventListener('click', () => void openPreview(entry));
    card.append(button);
    return card;
  }));
  count.textContent = loading ? 'Loading Team scenes…'
    : failedPage ? 'Could not load all Team scenes. Retry to continue.'
      : scenes.size ? `Showing ${matches.length} of ${scenes.size} scenes`
        : 'There are no scenes in this Team directory.';
  retry.hidden = failedPage === undefined;
}

async function loadDirectory(start: DirectoryPage = { page: 1, inactive: false }) {
  loading = true;
  failedPage = undefined;
  render();
  const cursor = { ...start };
  try {
    // V3 lists active scenes by default. Both lists require the same Team app.
    for (;;) {
      const directory = await readPage(cursor);
      for (const scene of directory.list) {
        if (!scenes.has(scene.resourceCode)) {
          scenes.set(scene.resourceCode, { scene, ...cursor, receivedAt: Date.now() });
        }
      }
      const last = !directory.list.length || (directory.totalPages === null
        ? directory.list.length < pageSize : cursor.page >= directory.totalPages);
      if (!last) cursor.page += 1;
      else if (!cursor.inactive) {
        cursor.inactive = true;
        cursor.page = 1;
      } else break;
    }
  } catch {
    failedPage = cursor;
  } finally {
    loading = false;
    render();
  }
}

search.addEventListener('input', () => {
  visiblePage = 1;
  render();
});
pageSelect.addEventListener('change', () => {
  visiblePage = Number(pageSelect.value);
  render();
});
previous.addEventListener('click', () => {
  visiblePage -= 1;
  render();
});
next.addEventListener('click', () => {
  visiblePage += 1;
  render();
});
retry.addEventListener('click', () => void loadDirectory(failedPage));
dialog.addEventListener('close', () => {
  selected = undefined;
  frame.removeAttribute('src');
});
confirm.addEventListener('click', async () => {
  const entry = selected;
  if (!entry) return;
  confirm.disabled = true;
  try {
    const scene = await getCurrentScene(entry);
    if (selected !== entry) return;
    if (import.meta.env.STARTER_CASE === 'defurnish' && window.parent !== window &&
        new URLSearchParams(location.search).get('pair') === '1') {
      window.parent.postMessage({ type: 'edited-scene', sceneHandle: scene.sceneHandle }, location.origin);
    } else window.location.assign(viewerUrl(scene, true));
  } catch {
    if (selected === entry) {
      showPreviewStatus('Could not confirm this scene. Close the preview and refresh the page to try again.');
      confirm.disabled = false;
    }
  }
});
async function startPicker() {
  if (import.meta.env.STARTER_CASE === 'gallery' || import.meta.env.STARTER_CASE === 'point-cloud') {
    const config = await requestApi<{teamConfigured: boolean}>('/api/config').catch(() => null);
    if (config && !config.teamConfigured) {
      count.textContent = 'Connect your Team in the agent with npm run configure -- --device, then restart the project.';
      search.disabled = true;
      return;
    }
  }
  await loadDirectory();
}
void startPicker();
