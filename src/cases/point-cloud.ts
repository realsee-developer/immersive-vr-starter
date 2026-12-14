import { readArtifact } from './artifact';
import './point-cloud.css';
type Point = { x:number; y:number; z:number; floor:number|string; room:number|string; color:string };
const team = new URLSearchParams(location.hash.slice(1)).has('scene');
const root = document.querySelector<HTMLElement>('#root')!;
root.innerHTML = `<header><strong>E57 point cloud</strong>
  <a href="/">Original sample</a><a href="/?scene-picker=1">Choose Team VR</a>
  <button id="export">Load E57 export</button>
  <label class="load">Open local scan<input type="file" id="scan" accept=".json"></label>
</header>
<main><div class="spatia-cloud" data-spatia-cloud>
  <div class="spatia-cloud-options">
    <div>
      <label for="spatia-sample-floor">Floor</label>
      <select id="spatia-sample-floor" data-spatia-floor>
        <option value="all">Whole building</option>
        <option value="0">Ground floor</option>
        <option value="1">Upper floor</option>
      </select>
    </div>
    <div>
      <label for="spatia-sample-room">Room</label>
      <select id="spatia-sample-room" data-spatia-room>
        <option value="all">All rooms</option>
        <option value="0">West room</option>
        <option value="1">East room</option>
      </select>
    </div>
  </div>
  <canvas data-spatia-canvas role="img" aria-label="Rotatable sample building point cloud"></canvas>
  <div class="spatia-cloud-actions" aria-label="Point cloud view controls">
    <button type="button" data-spatia-view="left" aria-label="Rotate left">↶</button>
    <button type="button" data-spatia-view="right" aria-label="Rotate right">↷</button>
    <button type="button" data-spatia-view="out" aria-label="Zoom out">−</button>
    <button type="button" data-spatia-view="in" aria-label="Zoom in">+</button>
    <button type="button" data-spatia-view="reset">Reset view</button>
  </div>
</div>

<iframe title="Selected Team VR"></iframe></main>
<footer role="status"></footer>`;
const note = root.querySelector<HTMLElement>('footer')!;
const stage = root.querySelector<HTMLElement>('[data-spatia-cloud]')!;
const preview = root.querySelector<HTMLIFrameElement>('iframe')!;
root.querySelector<HTMLButtonElement>('#export')!.hidden = !team;
stage.hidden = team;
if (team) {
  preview.src = '/?preview=1' + location.hash;
  note.textContent = 'Selected VR · Ask your agent to export the E57, then choose Load E57 export.';
} else {
  preview.remove();
  note.textContent = 'Interactive preview · Sample data. Use convert-e57.py to prepare a local scan.';
}
mountPointCloud(stage);

// Storefront sample and controls from shopify-store/assets/spatia-ai.js.
function buildSamplePoints(): Point[] {
  const points: Point[] = [];
  const colors = ['#79dce3', '#b6eee0', '#87a8fc', '#baaffe'];
  [0, 1].forEach((floor) => {
    [0, 1].forEach((room) => {
      const minX = room === 0 ? -6 : 0.12;
      const maxX = room === 0 ? -0.12 : 6;
      const base = floor * 3.1;
      function add(x: number, y: number, z: number, shade: number) {
        points.push({ x, y: base + y, z, floor, room, color: colors[shade]! });
      }
      for (let x = minX; x <= maxX; x += .18) {
        for (let z = -3.9; z <= 3.9; z += .18) add(x, 0, z, floor * 2);
        for (let y = .12; y < 2.65; y += .16) {
          add(x, y, 3.9, floor * 2 + 1);
          if (x < minX + 1.1 || x > maxX - 1.1 || y > 2) add(x, y, -3.9, floor * 2);
        }
      }
      for (let z = -3.9; z <= 3.9; z += .18) {
        for (let y = .12; y < 2.65; y += .16) {
          add(room === 0 ? minX : maxX, y, z, floor * 2 + 1);
          if (z < -1 || z > 1 || y > 2.2) add(room === 0 ? maxX : minX, y, z, floor * 2);
        }
      }
    });
  });
  return points;
}

function mountPointCloud(viewer: HTMLElement) {
  const canvas = viewer.querySelector<HTMLCanvasElement>('[data-spatia-canvas]')!;
  const floorSelector = viewer.querySelector<HTMLSelectElement>('[data-spatia-floor]')!;
  const roomSelector = viewer.querySelector<HTMLSelectElement>('[data-spatia-room]')!;
  const context = canvas.getContext('2d')!;
  let points = team ? [] : buildSamplePoints();
  let imported = false;
  let span = 1;
  function load(data: {points: unknown[]; scans: number}) {
    if (!Array.isArray(data.points) || !data.points.length || data.points.length > 100000) throw new Error('Invalid point count');
    let extent = 0;
    const next: Point[] = data.points.map(row => {
      if (!Array.isArray(row) || row.length !== 6) throw new Error('Invalid point');
      const [x,y,z,color,floor,room] = row;
      if (![x,y,z].every(Number.isFinite) || !/^#[0-9a-f]{6}$/i.test(color) ||
          typeof floor !== 'string' || typeof room !== 'string') throw new Error('Invalid scan');
      extent = Math.max(extent, Math.abs(x), Math.abs(y), Math.abs(z));
      return {x,y,z,color,floor,room};
    });
    if (!extent) throw new Error('Empty extent');
    for (const [select, key] of [[floorSelector,'floor'],[roomSelector,'room']] as const) {
      const names = new Set(next.map(p => String(p[key])).filter(Boolean));
      select.replaceChildren(new Option(key === 'floor' ? 'Whole building' : 'All rooms','all'),
        ...Array.from(names, name => new Option(name, name)));
      select.disabled = names.size === 0;
    }
    points = next;
    imported = true;
    span = extent * 3.4;
    angle = -.58;
    zoom = 1;
    canvas.setAttribute('aria-label', 'Rotatable local point cloud');
    stage.hidden = false;
    preview.remove();
    note.textContent = 'Local E57 · ' + points.length.toLocaleString() + ' preview points · ' + data.scans + ' scans. Filters require supplied bounds.';
    queueDraw();
  }
  viewer.querySelector<HTMLButtonElement>('[data-spatia-view="reset"]')!.title = 'Reset view';
  const file = document.querySelector<HTMLInputElement>('#scan')!;
  file.onchange = async () => {
    const source = file.files?.[0];
    if (!source) return;
    try { load(JSON.parse(await source.text())); }
    catch { note.textContent = 'Select the JSON produced by convert-e57.py. The current view is unchanged.'; }
    file.value = '';
  };
  document.querySelector<HTMLButtonElement>('#export')!.onclick = async () => {
    try { load(JSON.parse(await (await readArtifact('cloud.json')).text())); }
    catch { note.textContent = 'Finish the E57 export in your agent, then try again.'; }
  };
  let angle = -.58;
  let zoom = 1;
  let pointer: number | undefined;
  let renderFrame = 0;

  function draw() {
    renderFrame = 0;
    const { width, height } = canvas.getBoundingClientRect();
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    const selectedFloor = floorSelector.value;
    const selectedRoom = roomSelector.value;
    const centerX = imported ? 0 : selectedRoom === 'all' ? 0 : (selectedRoom === '0' ? -3 : 3);
    const centerY = imported ? 0 : selectedFloor === 'all' ? 2.6 : Number(selectedFloor) * 3.1 + 1.25;
    const scale = (imported ? Math.min(width, height) / span : Math.min(width / 17, height / 12)) * zoom;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);

    const visible = points.filter(({ floor, room }) => (
      (selectedFloor === 'all' || selectedFloor === String(floor)) &&
      (selectedRoom === 'all' || selectedRoom === String(room))
    )).map(({ x, y, z, color }) => {
      const depth = (x - centerX) * sin + z * cos;
      return {
        color,
        depth,
        horizontal: (x - centerX) * cos - z * sin,
        vertical: (centerY - y) * .90 - depth * .44
      };
    }).sort((first, second) => first.depth - second.depth);

    visible.forEach(({ color, horizontal, vertical, depth }) => {
      context.fillStyle = color;
      context.globalAlpha = Math.max(.22, Math.min(.87, .56 + depth / 38));
      const size = Math.max(1.05, Math.min(2.4, scale / 24));
      context.fillRect(width / 2 + horizontal * scale, height / 2 + vertical * scale, size, size);
    });
  }

  function queueDraw() {
    if (!renderFrame) renderFrame = requestAnimationFrame(draw);
  }

  function changeZoom(factor: number) {
    zoom = Math.max(.65, Math.min(2.5, zoom * factor));
  }

  floorSelector.addEventListener('change', queueDraw);
  roomSelector.addEventListener('change', queueDraw);
  viewer.querySelector('[data-spatia-view]')!.parentElement!.addEventListener('click', (event) => {
    switch ((event.target as Element).closest('button')?.dataset.spatiaView) {
      case 'left': angle -= .28; break;
      case 'right': angle += .28; break;
      case 'out': changeZoom(1 / 1.2); break;
      case 'in': changeZoom(1.2); break;
      case 'reset': angle = -.58; zoom = 1; break;
      default: return;
    }
    queueDraw();
  });

  canvas.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    pointer = event.clientX;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (pointer === undefined || !event.isPrimary) return;
    angle += (event.clientX - pointer) * .008;
    pointer = event.clientX;
    queueDraw();
  });
  canvas.addEventListener('lostpointercapture', () => { pointer = undefined; });

  const resize = new ResizeObserver(queueDraw);
  resize.observe(canvas);
  queueDraw();
  return () => {
    resize.disconnect();
    cancelAnimationFrame(renderFrame);
  };
}
