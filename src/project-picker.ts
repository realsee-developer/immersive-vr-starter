import { requestApi } from './api';
import './scene-picker.css';

export let selected = false;
const root = document.getElementById('root')!;
root.innerHTML = `<main class="scene-picker"><a href="/">Realsee</a><h1>Choose a Team project</h1>
  <p role="status">Opening Realsee Developer…</p><a href="/?scene-picker=1" hidden>Try again</a></main>`;
const status = root.querySelector('p')!;
const params = new URLSearchParams(location.search);
const ticket = new URLSearchParams(location.hash.slice(1)).get('project');
if (ticket) history.replaceState(null, '', location.pathname + location.search);
try {
  if (!ticket) {
    const flow = params.get('flow') || crypto.randomUUID();
    const {url} = await requestApi<{url: string}>('/api/team/project', {
      method: 'POST', body: JSON.stringify({flow, lang: params.get('lang')}),
    });
    location.replace(url);
  } else {
    status.textContent = 'Opening your selected project…';
    const scene = await requestApi<{name: string; sceneHandle: string; flow: string; lang: string}>('/api/team/project', {
      method: 'POST', body: JSON.stringify({ticket}),
    });
    const hash = new URLSearchParams({ scene: scene.sceneHandle, name: scene.name, confirmed: '1', flow: scene.flow });
    history.replaceState(null, '', '/?lang=' + scene.lang + '#' + hash);
    root.replaceChildren();
    selected = true;
  }
} catch {
  status.textContent = ticket ? 'Selection expired or invalid. Return to your agent and start a new selection.'
    : 'Connect your Team in your coding tool with npm run configure -- --device, then restart the project.';
  root.querySelector<HTMLAnchorElement>('a[hidden]')!.hidden = false;
}
