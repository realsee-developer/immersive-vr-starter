import type { Five as FiveInstance } from '@realsee/five'
import { teamScene } from '../../../src/lib/showcase-scene'
import { entranceFloor, unplacedExhibits } from './team-layout'
import { loadShowcaseWork } from '../../../src/lib/showcase-client'
import type { ExhibitionScene } from '../shared/exhibition-scene'
import { initialModelEditorState, type ModelEditor, type ModelEditorState, type ModelPatch } from './model-contracts'
import { exhibitCatalog, projectEntries, readExhibitionLayout } from './exhibition'
import { createExhibitFocusController, type ExhibitFocusController, type FocusViewport } from './exhibit-focus'

export interface TourState {
  phase: 'loading' | 'ready' | 'error'
  mode: string
  notice: '' | 'loading' | 'viewpoint' | 'navigation' | 'angle' | 'tools' | 'view' | 'fullscreen'
  modelEditorOpen: boolean
  models: ModelEditorState
  exhibitId: string | null
  projectGallery: boolean
}
export const initialTourState: TourState = {
  phase: 'loading', mode: 'Panorama', notice: '', modelEditorOpen: false,
  models: initialModelEditorState, exhibitId: null, projectGallery: true
}
export function tourReadyStatus(state: TourState, language: 'zh' | 'en') {
  if (state.phase !== 'ready') return ''
  if (language === 'zh') return state.mode === 'Panorama' ? '全景漫游已就绪。' : '展厅俯视图已就绪。'
  return state.mode === 'Panorama' ? 'Ready. Panorama view.' : 'Ready. Top view.'
}
type MountedScene = { five: FiveInstance; layer: HTMLDivElement; labels: HTMLDivElement; stop?: () => void; editor?: ModelEditor; focus?: ExhibitFocusController }

export function createTour(host: HTMLElement, onChange: (state: TourState) => void, scene: ExhibitionScene) {
  let state = { ...initialTourState }
  let disposed = false
  let generation = 0
  let request: AbortController | undefined
  let current: MountedScene | undefined
  let modeBusy = false
  let language: 'en' | 'zh' = new URLSearchParams(location.search).get('lang') === 'zh' ? 'zh' : 'en'
  const pending = new Set<MountedScene>()
  const labels = () => Object.fromEntries(exhibitCatalog.map(exhibit => [exhibit.id, language === 'en' ? exhibit.titleEn : exhibit.title]))
  const emit = (patch: Partial<TourState>) => { if (!disposed) { state = { ...state, ...patch }; onChange(state) } }
  const destroy = (mounted: MountedScene) => {
    mounted.focus?.dispose(); mounted.editor?.dispose(); mounted.stop?.(); mounted.five.dispose()
    mounted.layer.remove(); mounted.labels.remove(); pending.delete(mounted)
  }
  let resizeFrame = 0
  const resize = new ResizeObserver(() => {
    current?.five.refresh({ width: host.clientWidth, height: host.clientHeight })
    // The details panel changes sides when the viewport crosses the mobile breakpoint.
    cancelAnimationFrame(resizeFrame)
    const stop = state.exhibitId
    if (stop) resizeFrame = requestAnimationFrame(() => {
      if (disposed || state.exhibitId !== stop) return
      emit({ notice: '' })
      void current?.focus?.focus(stop, true)
    })
  })
  resize.observe(host)

  function focusViewport(): FocusViewport {
    const canvas = host.getBoundingClientRect()
    const viewport = { width: canvas.width, height: canvas.height, left: 24, right: canvas.width - 24, top: 24, bottom: canvas.height - 24 }
    const header = host.parentElement?.querySelector('.gallery-header')?.getBoundingClientRect()
    if (header) viewport.top = Math.max(viewport.top, header.bottom - canvas.top + 44)
    const panel = host.parentElement?.querySelector('.gallery-exhibit-panel')?.getBoundingClientRect()
    if (panel) {
      if (panel.width > canvas.width * 0.65) viewport.bottom = Math.min(viewport.bottom, panel.top - canvas.top - 20)
      else viewport.right = Math.min(viewport.right, panel.left - canvas.left - 24)
    }
    return viewport
  }
  async function load() {
    const token = ++generation
    request?.abort(); request = new AbortController()
    emit({ phase: 'loading', notice: '', modelEditorOpen: false, exhibitId: null })
    let staging: MountedScene | undefined
    try {
      const [{ Five, parseWork, ktx2 }, work, { createModelEditor }, layout] = await Promise.all([
        import('@realsee/five'), loadShowcaseWork(scene.slug, request.signal), import('./model-editor'),
        fetch(import.meta.env.BASE_URL + scene.layoutUrl.replace(/^\//, ''), { signal: request.signal, cache: 'no-cache' })
          .then(response => { if (!response.ok) throw new Error('Layout unavailable'); return response.json() as Promise<unknown> })
          .then(value => readExhibitionLayout(value, scene))
      ])
      if (disposed || token !== generation) return
      ktx2.setTranscoderPath(import.meta.env.BASE_URL + 'vendor/basis/1.16/')
      const five = new Five({ imageOptions: { size: 1024 }, poweredByRealsee: false })
      const layer = document.createElement('div'); layer.className = 'scene-layer'; layer.style.opacity = '0'; host.append(layer)
      const overlay = document.createElement('div'); overlay.className = 'exhibit-hotspots'; host.append(overlay)
      staging = { five, layer, labels: overlay }; pending.add(staging); five.appendTo(layer)
      await five.load(parseWork(work as Parameters<typeof parseWork>[0]), teamScene ? 'initial' : scene.initialView)
      if (teamScene && !five.model.loaded) {
        let timer: ReturnType<typeof setTimeout> | undefined
        try {
          await Promise.race([five.model.loadedReady, new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('Team scene geometry unavailable')), 25000)
          })])
        } finally { clearTimeout(timer) }
      }
      if (disposed || token !== generation) { if (pending.has(staging)) destroy(staging); return }
      const teamFloor = teamScene ? entranceFloor(five) : undefined
      if (teamScene && !teamFloor) throw new Error('No entrance floor in the selected scene')
      if (current) destroy(current)
      current = staging; pending.delete(staging); layer.style.opacity = '1'
      staging.stop = five.on('modeChange', mode => { if (current?.five === five) emit({ mode }) })
      five.refresh({ width: host.clientWidth, height: host.clientHeight })
      emit({ phase: 'ready', mode: five.state.mode, models: { ...initialModelEditorState, items: [] } })
      const mounted = staging
      const exhibits = projectEntries(layout)
      try {
        mounted.editor = createModelEditor(five, models => { if (current === mounted) emit({ models }) }, {
          projectModels: teamFloor ? unplacedExhibits(exhibits, teamFloor) : exhibits,
          teamFloor, projectVersion: layout.version, visitor: true,
          labelHost: overlay, labels: labels(), onExhibitClick: id => { if (current === mounted) openExhibit(id) }
        })
        mounted.focus = createExhibitFocusController(five, {
          target: id => {
            const target = mounted.editor?.getFocusTarget(id) ?? null
            return target && id === 'artwork-2' ? { ...target, aspect: 'profile' } : target
          },
          occluders: id => state.models.items.flatMap(item => {
            if (item.id === id || !item.placed) return []
            const bounds = mounted.editor?.getFocusTarget(item.id); return bounds ? [bounds] : []
          }),
          current: () => !disposed && current === mounted, viewport: focusViewport,
          failure: reason => { if (current === mounted) emit({ notice: reason }) }
        })
        teamScene?.ready()
      } catch {
        emit({ notice: 'tools', models: { ...initialModelEditorState, items: [], storage: 'unavailable', error: 'Exhibit tools unavailable' } })
      }
    } catch {
      if (staging && pending.has(staging)) destroy(staging)
      if (disposed || token !== generation) return
      emit({ phase: current ? 'ready' : 'error', notice: '' })
    }
  }
  function closeModels() { current?.editor?.setActive(false); emit({ modelEditorOpen: false }) }
  function closeExhibit() { current?.focus?.cancel(); emit({ exhibitId: null, notice: '' }) }
  function openExhibit(id: string) {
    if (!exhibitCatalog.some(exhibit => exhibit.id === id)) return
    closeModels(); emit({ exhibitId: id, notice: '' }); void current?.focus?.focus(id)
  }
  function showModels() {
    if (state.phase !== 'ready' || !current?.editor) return
    current.focus?.cancel(); emit({ modelEditorOpen: true, exhibitId: null, notice: '' }); current.editor.setActive(true)
  }
  async function changeMode() {
    if (!current || modeBusy || state.phase !== 'ready') return
    modeBusy = true; current.focus?.cancel()
    const mounted = current
    try { await mounted.five.changeMode(mounted.five.state.mode === 'Panorama' ? 'Topview' : 'Panorama', undefined, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : undefined) }
    catch { if (current === mounted) emit({ notice: 'view' }) }
    finally { modeBusy = false }
  }
  async function toggleFullscreen() {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await host.parentElement?.requestFullscreen() }
    catch { emit({ notice: 'fullscreen' }) }
  }
  const readyEditor = () => state.phase === 'ready' ? current?.editor : undefined
  const keyboard = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      if (state.models.dragging || state.models.placingId) { event.preventDefault(); current?.editor?.cancelPlacement(); return }
      closeModels(); closeExhibit()
    }
  }
  document.addEventListener('keydown', keyboard); void load()
  return {
    changeMode, toggleFullscreen, closeModels, showModels, closeExhibit, openExhibit,
    setExhibitLanguage: (value: 'en' | 'zh') => { language = value; current?.editor?.setLabels(labels()) },
    importModel: async (file: File) => { await readyEditor()?.importFile(file) },
    removeModel: async (id: string) => { await readyEditor()?.remove(id) },
    selectModel: (id: string) => readyEditor()?.select(id), placeModel: (id: string) => readyEditor()?.place(id),
    cancelModelPlacement: () => readyEditor()?.cancelPlacement(), setModelTool: (tool: 'move' | 'rotate') => readyEditor()?.setTool(tool),
    setModelFloorSnap: (value: boolean) => readyEditor()?.setFloorSnap(value), undoModelChange: () => readyEditor()?.undo(), redoModelChange: () => readyEditor()?.redo(),
    updateModel: (id: string, patch: ModelPatch) => readyEditor()?.update(id, patch),
    dismissNotice: () => emit({ notice: '' }), retry: () => { if (!current) void load() },
    dispose() { disposed = true; generation++; request?.abort(); resize.disconnect(); cancelAnimationFrame(resizeFrame); document.removeEventListener('keydown', keyboard); if (current) destroy(current); for (const mounted of [...pending]) destroy(mounted); current = undefined }
  }
}
export type Tour = ReturnType<typeof createTour>
