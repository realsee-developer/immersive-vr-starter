import { teamScene } from '../../../src/lib/showcase-scene'
import './style.css'
import planPoster from './assets/plan.png'
import overview from './assets/overview.jpg'
import comparison from './assets/source-comparison.jpg'
import type { loadModel } from './model'

const repository = 'https://github.com/realsee-developer/realsee-astra-blender'
const publicSite = 'https://realsee-developer.github.io/realsee-astra-blender'
const params = new URLSearchParams(location.search)
const zh = params.get('lang') === 'zh'
const t = (en: string, cn: string) => zh ? cn : en
const mobile = matchMedia('(max-width: 700px)')
type View = 'compare' | 'original' | 'model'
const root = document.querySelector<HTMLDivElement>('#app, #root')!
const local = import.meta.env.STARTER_CASE === 'blender'
const selected = local && !!teamScene
document.documentElement.lang = zh ? 'zh-CN' : 'en'
root.innerHTML = `
<div class="shell">
  <header class="header">
    <div class="brand"><a href="/">Realsee</a><h1>${t('From scan to an editable Blender scene', '从实景扫描，到可编辑的 Blender 空间')}</h1></div>
    <nav class="resources" aria-label="${t('Case resources', '案例资料')}">
      <button class="button" data-open="walkthrough">${t('Watch walkthrough', '观看漫游视频')}</button>
      <a class="button primary" href="https://drive.google.com/file/d/1JyFKeJIy5DCdDGdL0WhAM8c_82Hdz3tG/view" target="_blank" rel="noreferrer">${t('Get Blender project', '获取 Blender 工程')}</a>
      <button class="language">${zh ? 'English' : '中文'}</button>
    </nav>
  </header>
  <div class="toolbar">
    <div class="segmented" role="group" aria-label="${t('View mode', '查看模式')}">
      <button data-mode="compare" aria-pressed="false">${t('Compare', '对照查看')}</button>
      <button data-mode="original" aria-pressed="false">${t('Original space', '原始实景')}</button>
      <button data-mode="model" aria-pressed="false">${t('Blender reconstruction', 'Blender 重建')}</button>
    </div>
    <p class="intro">${t('Realsee exports · GPT-6 Astra · Native Blender geometry', 'Realsee 导出资料 · GPT-6 Astra · Blender 原生几何')}</p>
  </div>
  <main class="comparison" data-view="compare">
    <section class="panel original" aria-label="${t('Original Realsee space', 'Realsee 原始空间')}">
      <div class="panel-head"><div><h2>${t('The original space', '原始实景空间')}</h2><p>${t('Captured with Realsee', '由 Realsee 采集')}</p></div></div>
      <div class="viewport"><iframe class="tour-frame" src="${selected ? 'about:blank' : 'https://realsee.ai/O3eeL2R3'}" title="${t('Original space — Realsee virtual tour', 'Realsee 原始空间漫游')}" allow="fullscreen; xr-spatial-tracking; gyroscope; accelerometer" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>
      <p class="panel-caption">${t('Drag to look around. Follow the capture points to move.', '拖动环视，点击采集点移动。')}</p>
    </section>
    <section class="panel reconstruction" aria-label="${t('Reconstructed Blender model', 'Blender 重建模型')}">
      <div class="panel-head"><div><h2>${t('Rebuilt in Blender', '在 Blender 中重建')}</h2><p>${t('Editable structure, materials and objects', '可编辑的结构、材质与独立物体')}</p></div>
        <div class="model-controls"><button class="button reset-model" disabled>${t('Reset view', '重置视角')}</button><button class="button plan-model" disabled>${t('Plan view', '俯视图')}</button></div>
      </div>
      <div class="viewport">
        <div class="model-canvas" tabindex="0" aria-label="${t('3D model: drag to orbit, scroll to zoom, arrow keys to pan', '三维模型：拖动旋转，滚轮缩放，方向键平移')}" aria-busy="true"></div>
        <div class="model-cover"><img src="${planPoster}" alt="${t('Plan preview of the reconstructed space', '重建空间俯视预览')}" /><p class="model-status" role="status">${t('Preparing the reconstruction…', '正在准备重建模型…')}</p><button class="button retry-model" hidden>${t('Retry model', '重新加载模型')}</button></div>
      </div>
      <p class="panel-caption">${t('Drag to orbit. Scroll to zoom. Use Plan view to inspect the layout.', '拖动旋转，滚轮缩放；切换俯视图查看空间布局。')}</p>
    </section>
  </main>
  <footer class="footer"><p>${t('Explore each view independently. The browser model is a visual preview; open the .blend project to edit the space.', '两侧视角可独立操作。网页展示轻量预览，编辑空间请打开 .blend 工程。')}</p><button data-open="details">${t('How it was built', '查看重建过程')}</button></footer>
</div>
<dialog id="walkthrough" aria-labelledby="walkthrough-title"><div class="dialog-head"><h2 id="walkthrough-title">${t('85 seconds through the reconstruction', '85 秒看重建空间')}</h2><button class="button close-dialog">${t('Close', '关闭')}</button></div><video class="walkthrough" controls playsinline preload="none" poster="${overview}" aria-label="${t('Blender space walkthrough', 'Blender 空间漫游')}"><source src="${publicSite}/assets/reconstruction_roaming.mp4" type="video/mp4" /></video></dialog>
<dialog id="details" aria-labelledby="details-title"><div class="dialog-head"><h2 id="details-title">${t('A real space, rebuilt with Astra', '用 Astra 重建真实空间')}</h2><button class="button close-dialog">${t('Close', '关闭')}</button></div><div class="dialog-body">
<img src="${comparison}" alt="${t('Source photographs on the left and Blender reconstruction on the right in each pair', '每组左侧为现场照片，右侧为 Blender 重建效果')}" />
<p>${t('Realsee models, point clouds, panoramas and CAD supplied the references. GPT-6 Astra operated Blender locally to rebuild the walls, floors, openings and room connections, then refine the materials and details.', '以 Realsee 模型、点云、全景图和 CAD 为参考，GPT-6 Astra 在本地操作 Blender，先重建墙体、地面、门窗和房间连接，再细化材质与物体。')}</p>
<p>${t('This browser preview comes from the published USDZ. Ceilings are hidden and geometry and textures are compressed for browsing. The native Blender files retain separately editable scene objects.', '网页预览来自已发布的 USDZ，为浏览隐藏了天花并压缩几何与贴图。原生 Blender 工程保留可单独编辑的场景物体。')}</p>
<div class="actions"><a class="button" href="https://drive.google.com/file/d/1JyFKeJIy5DCdDGdL0WhAM8c_82Hdz3tG/view" target="_blank" rel="noreferrer">${t('Get Blender project', '获取 Blender 工程')}</a><a class="button primary" href="${publicSite}/${zh ? 'zh' : 'en'}/tutorial.html" target="_blank" rel="noreferrer">${t('Read the tutorial', '阅读完整教程')}</a><a class="button" href="${repository}" target="_blank" rel="noreferrer">${t('Explore the code', '查看案例代码')}</a><button class="button" data-open="walkthrough">${t('Watch walkthrough', '观看漫游视频')}</button></div>
<p class="license">${t('Code and documentation: PolyForm Noncommercial 1.0.0. Case assets retain their separate terms.', '代码与文档使用 PolyForm Noncommercial 1.0.0；案例素材保留各自许可。')} <a href="${publicSite}/${zh ? 'zh' : 'en'}/licensing.html" target="_blank" rel="noreferrer">${t('Data and licensing', '数据与许可')}</a></p>
</div></dialog>`
const stage = root.querySelector<HTMLElement>('.comparison')!
const mount = root.querySelector<HTMLElement>('.model-canvas')!
const cover = root.querySelector<HTMLElement>('.model-cover')!
const status = root.querySelector<HTMLElement>('.model-status')!
const retry = root.querySelector<HTMLButtonElement>('.retry-model')!
let model: Awaited<ReturnType<typeof loadModel>> | undefined
let loading = false
let localModel: File | undefined
const intro = root.querySelector<HTMLElement>('.intro')!
const choose = document.createElement('button')
if (local) {
  const file = document.createElement('input')
  file.type = 'file'
  file.accept = '.glb'
  file.hidden = true
  choose.className = 'button'
  choose.textContent = t('Open local GLB', '打开本地 GLB')
  choose.onclick = () => file.click()
  intro.replaceChildren()
  intro.append(choose, file)
  if (selected) {
    const frame = root.querySelector<HTMLIFrameElement>('.tour-frame')!
    frame.src = '/?preview=1' + location.hash
    const title = new URLSearchParams(location.hash.slice(1)).get('name')
    root.querySelector('.original h2')!.textContent = title || t('Team scene', '团队场景')
    root.querySelector('.reconstruction h2')!.textContent = t('Your model', '你的模型')
    root.querySelector('.reconstruction .panel-head p')!.textContent = t('Choose the matching Blender export', '请选择对应的 Blender 导出文件')
    cover.querySelector('img')!.remove()
    root.querySelectorAll<HTMLElement>('[data-open], .resources a').forEach(el => { el.hidden = true })
  } else {
    const pick = document.createElement('a')
    pick.className = 'button'
    pick.href = '/?scene-picker=1'
    pick.textContent = t('Choose Team VR', '选择团队 VR')
    intro.prepend(pick)
  }
  if (teamScene?.readModel) {
    const load = document.createElement('button')
    load.className = 'button'
    load.textContent = t('Load model export', '载入模型包')
    load.onclick = async () => {
      load.disabled = true
      try {
        const blob = await teamScene!.readModel!()
        replaceModel(new File([blob], 'model.glb'))
      } catch {
        status.textContent = t('Finish the model export in your agent and try again.', '请先在 Agent 中完成模型打包再重试。')
      } finally { load.disabled = false }
    }
    intro.prepend(load)
  }
  file.onchange = () => replaceModel(file.files?.[0])
  function replaceModel(next?: File) {
    if (!next || loading) return
    localModel = next
    file.value = ''
    model?.dispose()
    model = undefined
    cover.querySelector('img')?.remove()
    root.querySelector('.reconstruction h2')!.textContent = next.name
    root.querySelector('.reconstruction .panel-head p')!.textContent = t('Local GLB preview', '本地 GLB 预览')
    root.querySelectorAll<HTMLButtonElement>('.model-controls button').forEach(button => { button.disabled = true })
    setView(mobile.matches ? 'model' : 'compare')
  }
}
async function prepareModel() {
  if (model || loading) return
  if (selected && !localModel) {
    status.textContent = t('Open the GLB exported from this space to compare it here.', '打开该空间对应的 GLB 文件进行对比。')
    mount.setAttribute('aria-busy', 'false')
    return
  }
  choose.disabled = true
  loading = true; retry.hidden = true; mount.setAttribute('aria-busy', 'true')
  cover.classList.remove('ready'); mount.dataset.state = 'loading'
  status.textContent = t('Loading the reconstruction…', '正在加载重建模型…')
  try {
    const { loadModel } = await import('./model')
    model = await loadModel(mount, progress => { status.textContent = t(`Loading model ${Math.round(progress * 100)}%`, `正在加载模型 ${Math.round(progress * 100)}%`) }, localModel)
    cover.classList.add('ready'); mount.dataset.state = 'ready'
    root.querySelectorAll<HTMLButtonElement>('.model-controls button').forEach(button => { button.disabled = false })
  } catch (error) {
    console.error('Reconstruction preview unavailable', error)
    status.textContent = localModel ? t('Choose a valid GLB with embedded assets.', '请选择包含所有资源的有效 GLB 文件。') : t('The model could not load. Check your connection and WebGL support, then retry.', '模型加载失败，请检查网络和 WebGL 支持后重试。')
    mount.dataset.state = 'error'; retry.hidden = false
  } finally { choose.disabled = false; loading = false; mount.setAttribute('aria-busy', 'false') }
}
function setView(view: View) {
  if (mobile.matches && view === 'compare') view = 'original'
  stage.dataset.view = view
  root.querySelectorAll<HTMLElement>('[data-mode]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.mode === view)))
  const url = new URL(location.href); url.searchParams.set('view', view); history.replaceState(null, '', url)
  if (view !== 'original') void prepareModel()
}
root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(button => button.addEventListener('click', () => setView(button.dataset.mode as View)))
retry.addEventListener('click', () => { void prepareModel() })
root.querySelector('.reset-model')!.addEventListener('click', () => model?.reset())
root.querySelector('.plan-model')!.addEventListener('click', () => model?.plan())
root.querySelector('.language')!.addEventListener('click', () => {
  const url = new URL(location.href); url.searchParams.set('lang', zh ? 'en' : 'zh'); location.assign(url)
})
mobile.addEventListener('change', () => { if (mobile.matches && stage.dataset.view === 'compare') setView('original') })
const view = params.get('view')
setView(view === 'original' || view === 'model' ? view : mobile.matches ? 'original' : 'compare')
root.querySelectorAll<HTMLButtonElement>('[data-open]').forEach(button => button.addEventListener('click', () => {
  root.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach(dialog => dialog.close())
  root.querySelector<HTMLDialogElement>(`#${button.dataset.open}`)!.showModal()
}))
root.querySelectorAll<HTMLButtonElement>('.close-dialog').forEach(button => button.addEventListener('click', () => button.closest('dialog')!.close()))
root.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('close', () => root.querySelector('video')?.pause()))
addEventListener('pagehide', event => { if (!event.persisted) model?.dispose() })
