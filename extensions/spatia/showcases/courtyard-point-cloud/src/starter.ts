// This entry is used only by the downloadable template. The portal boots main.ts directly.
import markup from '../index.html?raw';
import { teamScene } from '../../../src/lib/showcase-scene.ts';
import { readScan, setLocalScan } from './scan.ts';
import './starter.css';

const root = document.getElementById('root')!;
const search = new URLSearchParams(location.search);
let zh = search.get('lang') === 'zh';
if (!search.has('lang')) {
  try { zh = localStorage.getItem('courtyard.lang') === 'zh'; } catch { /* use English */ }
}
document.documentElement.lang = zh ? 'zh-CN' : 'en';
const say = (en: string, cn: string) => zh ? cn : en;
const actions = document.createElement('nav');
actions.className = 'scan-actions';
function action(text: string, href: string) {
  const link = document.createElement('a');
  link.href = href;
  link.textContent = text;
  actions.append(link);
}
function renderLinks() {
  const lang = zh ? '&lang=zh' : '&lang=en';
  actions.replaceChildren();
  actions.setAttribute('aria-label', say('Point cloud source', '点云来源'));
  action(say('Courtyard', '庭院原案例'), '/?demo=1' + lang);
  action(say('Open local E57', '打开本地 E57'), '/?local=1' + lang);
  action(say('Choose Team VR', '选择团队 VR'), '/?scene-picker=1' + lang);
}
renderLinks();
document.body.append(actions);

async function mountPointCloud() {
  const page = new DOMParser().parseFromString(markup, 'text/html');
  page.body.querySelectorAll('script').forEach(script => script.remove());
  root.replaceChildren(...page.body.childNodes);
  await import('./main.ts');
  const { onLang } = await import('./i18n.ts');
  onLang(lang => { zh = lang === 'zh'; renderLinks(); });
}

if (!teamScene && !search.has('local')) {
  await mountPointCloud();
} else {
  document.body.classList.add('scan-select');
  const pane = document.createElement('section');
  pane.className = 'scan-card';
  root.append(pane);
  const heading = document.createElement('h1');
  heading.textContent = teamScene?.name || say('Open an E57 scan', '打开 E57 点云');
  const note = document.createElement('p');
  note.setAttribute('role', 'status');
  pane.append(heading, note);

  const load = async (button: HTMLButtonElement, file: () => Promise<Blob>) => {
    button.disabled = true;
    note.textContent = say('Analysing each scan point on this computer. Large scans can take several minutes…', '正在本机逐点分析，大型扫描可能需要几分钟…');
    try {
      const blob = await file();
      setLocalScan(readScan(JSON.parse(await blob.text()), matchMedia('(max-width: 820px), (pointer: coarse)').matches));
      document.body.classList.remove('scan-select');
      await mountPointCloud();
    } catch (error) {
      button.disabled = false;
      note.textContent = error instanceof Error && error.message === 'Conversion failed'
        ? say('Check your E57 file and Python environment (numpy, scipy, pye57, Pillow).', '请检查 E57 文件和 Python 环境（numpy、pye57、Pillow）。')
        : say('No compatible scan yet. Convert the original E57 with this starter or finish the Team export.', '尚无可用点云。请用本模板转换原始 E57 或完成团队导出。');
    }
  };
  const button = document.createElement('button');
  button.type = 'button';
  if (teamScene) {
    const frame = document.createElement('iframe');
    frame.title = say('Selected Team VR', '已选团队场景');
    frame.src = '/?preview=1' + location.hash;
    frame.referrerPolicy = 'no-referrer';
    pane.before(frame);
    note.textContent = say('Use your agent to check existing files before approving an E57 export. A new export is listed at 20 Credits per project.', '先让 Agent 检查已有文件。新导出 E57 公开价为每项目 20 Credits，确认后再提交。');
    button.textContent = say('Load E57 export', '载入 E57 导出结果');
    button.onclick = () => void load(button, () => teamScene!.readScan!());
  } else {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.e57,.json';
    input.hidden = true;
    note.textContent = say('Choose an E57 (up to 4 GiB) or converted JSON. Processing stays on this computer. No export credits are used.', '选择 E57（最大 4 GiB）或转换后的 JSON。文件只在本机处理，不消耗下载额度。');
    button.textContent = say('Choose file', '选择文件');
    button.onclick = () => input.click();
    pane.append(input);
    input.onchange = () => {
      const file = input.files?.[0];
      input.value = '';
      if (!file) return;
      void load(button, async () => {
        if (file.name.toLowerCase().endsWith('.json')) return file;
        const response = await fetch('/api/local/e57', {
          method: 'POST', body: file, headers: { 'Content-Type': 'application/vnd.astm.e57' },
        });
        if (!response.ok) throw new Error('Conversion failed');
        return response.blob();
      });
    };
  }
  pane.append(button);
}
