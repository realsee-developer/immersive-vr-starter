import { loadGltf, type Five, type LoadResultType } from '@realsee/five';
import {
  Box3, BoxHelper, BufferGeometry, Group, Line, LineBasicMaterial, LineLoop,
  Mesh, MeshBasicMaterial, Plane, Raycaster, SphereBufferGeometry, Vector2, Vector3,
  type Object3D, type Intersection, type Geometry, type Material,
} from 'three';
import {
  initialModelEditorState, type ModelEditor, type ModelEditorState, type ModelItem,
  type ModelPosition, type ModelTool,
} from './model-contracts';
import { validateGlbFile } from './model-file';
import { createModelStorage, type StoredModel } from './model-storage';
import { applyModelPatch, copyModelItem, readStoredModelItem } from './model-transform';
import type { ProjectModelEntry } from './exhibition';
import { createModelHistory } from './model-history';
import { passedDragThreshold, positionFromDrag, rotationFromDrag } from './model-interaction';
import { createModelPresentation, prepareExhibitGeometry, type ModelPresentation } from './model-presentation';
import { createGroundDragProjection } from './model-drag-projection';
import { createModelBoundaries } from './model-boundaries';
import { clearView, suggestPlacement, type TeamFloor } from './team-layout.ts';

interface EditorOptions {
  projectModels?: ProjectModelEntry[];
  projectVersion?: number;
  teamFloor?: TeamFloor;
  visitor?: boolean;
  onExhibitClick?: (id: string) => void;
  labelHost?: HTMLElement;
  labels?: Record<string, string>;
}

type Entry = { item: ModelItem; blob: Blob; root: Group; localBounds: Box3; loaded: LoadResultType; presentation?: ModelPresentation; preparedGeometry?: ReturnType<typeof prepareExhibitGeometry> };
type DragSession = {
  pointerId: number;
  entry: Entry;
  before: ModelItem;
  tool: ModelTool;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  startPoint: Vector3;
  plane: Plane;
  moved: boolean;
  canvas: HTMLCanvasElement;
  cursor: string;
  groundProjection?: (dx: number, dy: number) => ModelPosition;
};
const MAX_BYTES = 100 * 1024 * 1024;
// A new editor for the same Work waits for accepted writes from its predecessor.
const workWrites = new Map<string, Promise<void>>();
// Keep failures after an editor is disposed; unrelated successful writes must not
// erase an earlier failed transform, import or deletion for another model.
const workWriteFailures = new Map<string, Map<string, string>>();

export function createModelEditor(five: Five, onChange: (state: ModelEditorState) => void, options: EditorOptions = {}): ModelEditor {
  const entries = new Map<string, Entry>();
  const history = createModelHistory();
  const rootIds = new WeakMap<Object3D, string>();
  const storage = createModelStorage();
  const projectFloors = options.projectModels?.filter(item => item.placed).map(item => item.position[1]).sort((a, b) => a - b);
  const floorHeight = options.teamFloor?.height ?? projectFloors?.[Math.floor(projectFloors.length / 2)];
  const boundaries = floorHeight !== undefined && typeof five.model.traverse === 'function'
    ? createModelBoundaries(five.model, { floorHeight }) : undefined;
  const stopBoundaryRefresh = boundaries ? five.on('model.load', () => boundaries.refresh()) : undefined;
  const urls = new Set<string>();
  const sceneCode = five.work?.workCode || '';
  let workCode = options.projectModels ? `exhibition:${options.projectVersion}:${sceneCode}` : sceneCode;
  const controller = new AbortController();
  const labels = new Map<string, HTMLButtonElement>();
  let stopLabels: (() => void) | undefined;
  let disposed = false;
  let generation = 0;
  let active = false;
  let bootstrapping = true;
  let importing = false;
  let storageFailed = false;
  let storageIssue = '';
  let state: ModelEditorState = { ...initialModelEditorState, items: [], busy: true };
  let highlight: BoxHelper | undefined;
  let highlightedId: string | null = null;
  let rotationGuide: Group | undefined;
  let rotationHandle: Mesh | undefined;
  let drag: DragSession | null = null;
  let dragFrame: number | null = null;
  let lastPreviewEmit = 0;
  let suppressTapUntil = 0;
  let listeners: Array<() => void> = [];
  let writes: Promise<void> = Promise.resolve();
  let writeRevision = 0;

  const current = (expected = generation) => !disposed && expected === generation && five.work?.workCode === sceneCode;
  const emit = (patch: Partial<ModelEditorState> = {}) => {
    if (!current()) return;
    state = { ...state, ...patch, items: [...entries.values()].map(({ item }) => copyModelItem(item)),
      canUndo: history.canUndo, canRedo: history.canRedo };
    if (storageIssue && !state.error) state.error = storageIssue;
    onChange({ ...state, items: state.items.map(copyModelItem) });
  };
  const errorText = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;
  const render = () => { if (current()) five.needsRender = true; };
  const worldBounds = (entry: Entry) => entry.localBounds.clone().applyMatrix4(entry.root.matrixWorld);

  function clearHighlight() {
    if (highlight) {
      five.scene.remove(highlight);
      highlight.geometry.dispose();
      const materials = Array.isArray(highlight.material) ? highlight.material : [highlight.material];
      materials.forEach((material) => material.dispose());
    }
    highlight = undefined;
    highlightedId = null;
    if (rotationGuide) {
      five.scene.remove(rotationGuide);
      rotationGuide.traverse(object => {
        if (object instanceof Line || object instanceof Mesh) {
          (object.geometry as Geometry | BufferGeometry).dispose();
          const materials = Array.isArray(object.material) ? object.material as Material[] : [object.material as Material];
          materials.forEach(material => material.dispose());
        }
      });
      rotationGuide = undefined;
      rotationHandle = undefined;
    }
  }

  function updateHighlight() {
    const selected = state.selectedId ? entries.get(state.selectedId) : undefined;
    if (active && selected?.item.placed) {
      selected.root.updateMatrixWorld(true);
      if (!highlight || highlightedId !== selected.item.id || Boolean(rotationGuide) !== (state.tool === 'rotate')) {
        clearHighlight();
        highlight = new BoxHelper(selected.root, state.tool === 'rotate' ? 0xd8ab67 : 0x60a5fa);
        highlightedId = selected.item.id;
        highlight.name = 'Selected model bounds';
        highlight.raycast = () => {};
        five.scene.add(highlight);
        if (state.tool === 'rotate') {
          rotationGuide = new Group();
          rotationGuide.name = 'Model rotation direction';
          const circle = Array.from({ length: 64 }, (_, index) => {
            const angle = index / 64 * Math.PI * 2;
            return new Vector3(Math.cos(angle), 0, Math.sin(angle));
          });
          const ring = new LineLoop(new BufferGeometry().setFromPoints(circle), new LineBasicMaterial({ color: 0xd8ab67 }));
          const arrow = new Line(new BufferGeometry().setFromPoints([
            new Vector3(-0.12, 0, 0.82), new Vector3(0, 0, 1.08), new Vector3(0.12, 0, 0.82),
          ]), new LineBasicMaterial({ color: 0xffedbf }));
          ring.raycast = () => {}; arrow.raycast = () => {};
          rotationGuide.add(ring, arrow);
          rotationHandle = new Mesh(new SphereBufferGeometry(1, 14, 10), new MeshBasicMaterial({ color: 0xe7b66d }));
          rotationHandle.name = 'Drag to rotate the selected exhibit';
          rotationGuide.add(rotationHandle);
          five.scene.add(rotationGuide);
        }
      }
      highlight.update();
      if (rotationGuide) {
        const size = worldBounds(selected).getSize(new Vector3());
        const radius = Math.max(0.3, Math.hypot(size.x, size.z) / 2 + 0.16);
        rotationGuide.position.copy(selected.root.position);
        rotationGuide.position.y += 0.025;
        rotationGuide.rotation.y = selected.root.rotation.y;
        rotationGuide.scale.set(radius, 1, radius);
        if (rotationHandle) {
          const handleRadius = Math.max(0.075, Math.min(0.16, radius * 0.075));
          rotationHandle.position.set(0, handleRadius + 0.025, 1.08);
          rotationHandle.scale.set(handleRadius / radius, handleRadius, handleRadius / radius);
        }
      }
    } else clearHighlight();
    render();
  }

  function applyTransform(entry: Entry) {
    entry.root.position.fromArray(entry.item.position);
    entry.root.rotation.set(0, entry.item.rotation * Math.PI / 180, 0);
    entry.root.scale.setScalar(entry.item.scale);
    entry.root.visible = entry.item.placed;
    entry.root.updateMatrixWorld(true);
  }

  function storageError(error: unknown) {
    storageFailed = true;
    const detail = error instanceof DOMException && error.name === 'QuotaExceededError'
      ? '浏览器存储空间不足。' : '浏览器无法读写本地模型存储。';
    storageIssue = `${detail}当前修改可能无法在刷新后保留，请保留原始 GLB 文件。`;
    emit({ storage: 'unavailable', error: storageIssue });
  }

  function priorWriteIssue(key = workCode): string {
    const failures = workWriteFailures.get(key);
    if (!failures?.size) return '';
    return `此空间先前有 ${failures.size} 个模型的修改未成功保存。当前还原的是上次成功保存的内容，请重新调整或导入未保存的模型，并确认保存状态。`;
  }

  function enqueueWrite(id: string, action: () => Promise<void>): Promise<void> {
    const key = workCode;
    const revision = ++writeRevision;
    if (!key) {
      storageError(new Error('当前空间没有 Work 标识。'));
      return Promise.resolve();
    }
    emit({ storage: storageFailed ? 'unavailable' : 'saving' });
    // Accepted writes finish even if the renderer is disposed; snapshots never change.
    const previous = workWrites.get(key) ?? Promise.resolve();
    writes = previous.then(action).then(() => {
      const failures = workWriteFailures.get(key);
      failures?.delete(id);
      if (failures?.size === 0) workWriteFailures.delete(key);
      const oldIssue = storageIssue;
      storageIssue = priorWriteIssue();
      storageFailed = Boolean(storageIssue);
      if (revision === writeRevision) {
        emit({ storage: storageFailed ? 'unavailable' : 'saved',
          error: state.error === oldIssue ? storageIssue : state.error });
      }
    }).catch((error: unknown) => {
      const failures = workWriteFailures.get(key) ?? new Map<string, string>();
      failures.set(id, errorText(error, '模型保存失败。'));
      workWriteFailures.set(key, failures);
      storageError(error);
    });
    workWrites.set(key, writes);
    const accepted = writes;
    void accepted.then(() => { if (workWrites.get(key) === accepted) workWrites.delete(key); });
    return writes;
  }

  function save(entry: Entry) {
    if (options.visitor) {
      emit({ storage: 'saved', message: '当前体验已调整。刷新页面即可恢复正式布置。' });
      return Promise.resolve();
    }
    const snapshot: StoredModel = { ...copyModelItem(entry.item), workCode, blob: entry.blob };
    return enqueueWrite(entry.item.id, () => storage.put(snapshot));
  }

  function destroyEntry(entry: Entry) {
    labels.get(entry.item.id)?.remove();
    labels.delete(entry.item.id);
    five.scene.remove(entry.root);
    entry.presentation?.dispose();
    entry.preparedGeometry?.dispose();
    entry.root.remove(...entry.root.children);
    entry.loaded.dispose();
  }

  function addEntry(entry: Entry) {
    entries.set(entry.item.id, entry);
    five.scene.add(entry.root);
    const text = options.labels?.[entry.item.id];
    if (text && options.labelHost) {
      const label = document.createElement('button');
      label.type = 'button'; label.className = 'exhibit-hotspot';
      const number = document.createElement('span'); number.className = 'exhibit-hotspot-index'; number.setAttribute('aria-hidden', 'true');
      const projectIndex = options.projectModels?.findIndex(model => model.id === entry.item.id) ?? -1;
      number.textContent = String(projectIndex >= 0 ? projectIndex + 1 : entries.size).padStart(2, '0');
      const name = document.createElement('span'); name.className = 'exhibit-hotspot-name'; name.textContent = text;
      label.append(number, name); label.setAttribute('aria-label', text);
      label.addEventListener('click', () => options.onExhibitClick?.(entry.item.id));
      options.labelHost.append(label); labels.set(entry.item.id, label);
    }
  }
  function updateLabels() {
    for (const [id, label] of labels) {
      const entry = entries.get(id);
      if (!entry || !entry.item.placed || active) { label.hidden = true; continue; }
      const bounds = worldBounds(entry);
      const anchor = bounds.getCenter(new Vector3()); anchor.y = bounds.max.y + 0.12;
      const point = five.project2d(anchor, true);
      label.hidden = !point;
      if (point) {
        const edge = label.offsetWidth / 2 + 8;
        const width = options.labelHost?.clientWidth ?? point.x + edge;
        label.style.left = `${Math.max(edge, Math.min(point.x, width - edge))}px`;
        label.style.top = `${point.y}px`;
      }
    }
  }

  async function loadEntry(blob: Blob, item: ModelItem, expected: number): Promise<Entry | null> {
    const url = URL.createObjectURL(blob);
    urls.add(url);
    let loaded: LoadResultType | undefined;
    let presentation: ModelPresentation | undefined;
    let preparedGeometry: ReturnType<typeof prepareExhibitGeometry> | undefined;
    try {
      loaded = await loadGltf(url, { upAxis: 'Y', modelUpAxis: 'Y', light: false });
      if (!current(expected)) { loaded.dispose(); return null; }
      loaded.scene.updateMatrixWorld(true);
      const isProjectModel = options.projectModels?.some(model => model.id === item.id);
      if (isProjectModel) preparedGeometry = prepareExhibitGeometry(item.id, loaded.scene);
      const bounds = preparedGeometry?.bounds ?? new Box3().setFromObject(loaded.scene);
      if (bounds.isEmpty() || ![...bounds.min.toArray(), ...bounds.max.toArray()].every(Number.isFinite)) {
        throw new Error('这个 GLB 没有可放置的有效模型几何体。');
      }
      const center = bounds.getCenter(new Vector3());
      const root = new Group();
      root.name = item.name;
      rootIds.set(root, item.id);
      const pivot = new Group();
      pivot.position.set(-center.x, -bounds.min.y, -center.z);
      pivot.add(loaded.scene);
      root.add(pivot);
      if (isProjectModel) {
        presentation = createModelPresentation({ id: item.id,
          normalizedBounds: bounds.clone().translate(pivot.position), displayScale: item.scale, cropped: preparedGeometry?.cropped });
        pivot.position.y += presentation.modelOffsetY;
        root.add(presentation.group);
      }
      root.updateMatrixWorld(true);
      const localBounds = new Box3();
      root.traverse(object => {
        if (!(object instanceof Mesh) || object.userData.exhibitDecoration) return;
        const geometry = object.geometry as Geometry | BufferGeometry;
        if (!geometry.boundingBox) geometry.computeBoundingBox();
        if (geometry.boundingBox) localBounds.union(geometry.boundingBox.clone().applyMatrix4(object.matrixWorld));
      });
      const entry: Entry = { item, blob, root, localBounds, loaded, presentation, preparedGeometry };
      applyTransform(entry);
      return entry;
    } catch (error) {
      presentation?.dispose();
      preparedGeometry?.dispose();
      loaded?.dispose();
      throw error;
    } finally {
      URL.revokeObjectURL(url);
      urls.delete(url);
    }
  }

  function cancelPlacement() {
    if (!current()) return;
    finishDrag(false);
    emit({ placingId: null, message: '已取消放置，模型原有位置保持不变。' });
    updateHighlight();
  }

  function pickEntry(raycaster: Raycaster): { entry: Entry; point: Vector3 } | null {
    const roots = [...entries.values()].filter(({ item }) => item.placed).map(({ root }) => root);
    roots.forEach(root => root.updateMatrixWorld(true));
    let hit = raycaster.intersectObjects(roots, true)[0];
    let handleEntry: Entry | undefined;
    if (active && state.tool === 'rotate' && rotationHandle && state.selectedId) {
      rotationGuide?.updateMatrixWorld(true);
      const handleHit = raycaster.intersectObject(rotationHandle)[0];
      if (handleHit && (!hit || handleHit.distance < hit.distance)) {
        hit = handleHit;
        handleEntry = entries.get(state.selectedId);
      }
    }
    if (!hit) return null;
    // In overview modes the SDK hides roofs visually, but its room raycaster
    // still returns them. They must not cover visible exhibits when picking.
    const overview = five.state?.mode === 'Topview' || five.state?.mode === 'Floorplan';
    const surface = overview ? undefined : five.model.intersectRaycaster(raycaster)[0];
    if (surface && surface.distance + 0.02 < hit.distance) return null;
    if (handleEntry) return { entry: handleEntry, point: hit.point.clone() };
    let object: Object3D | null = hit.object;
    while (object && !rootIds.has(object)) object = object.parent;
    const id = object ? rootIds.get(object) : undefined;
    const entry = id ? entries.get(id) : undefined;
    return entry ? { entry, point: hit.point.clone() } : null;
  }

  function upwardSurface(hit: Intersection): boolean {
    if (!hit.face) return false;
    // Five's room BVH returns world-space normals; applying matrixWorld again
    // would reject valid floors when the source room geometry has a rotation.
    const normal = hit.face.normal.clone().normalize();
    return normal.y >= 0.55;
  }

  /** Uses loaded room geometry only; custom exhibits never become each other's floor. */
  function floorAt(x: number, z: number, referenceY: number): Vector3 | null {
    const raycaster = new Raycaster(new Vector3(x, referenceY + 0.75, z), new Vector3(0, -1, 0), 0, 4.75);
    const hit = five.model.intersectRaycaster(raycaster).find(hit =>
      upwardSurface(hit) && hit.point.toArray().every(Number.isFinite) &&
      hit.point.y <= referenceY + 0.75 && hit.point.y >= referenceY - 4);
    return hit?.point.clone() ?? null;
  }

  function pointerRay(canvas: HTMLCanvasElement, clientX: number, clientY: number): Raycaster | null {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const coords = new Vector2((clientX - rect.left) / rect.width * 2 - 1, -(clientY - rect.top) / rect.height * 2 + 1);
    const raycaster = new Raycaster();
    raycaster.setFromCamera(coords, five.camera);
    return raycaster;
  }

  function finishDrag(commit: boolean) {
    if (dragFrame !== null) { cancelAnimationFrame(dragFrame); dragFrame = null; }
    const session = drag;
    if (!session) return;
    drag = null;
    suppressTapUntil = Date.now() + 350;
    try {
      if (session.canvas.hasPointerCapture(session.pointerId)) session.canvas.releasePointerCapture(session.pointerId);
    } catch { /* Pointer capture can already have been released by the browser. */ }
    session.canvas.style.cursor = session.cursor;
    if (!current()) return;
    if (!commit) {
      session.entry.item = copyModelItem(session.before);
      applyTransform(session.entry);
    }
    const changed = commit && session.moved && history.record(session.before, session.entry.item);
    const error = commit && !changed ? state.error : '';
    emit({ dragging: false, error, message: commit ? (changed ? '展品调整完成。' : '') : '已取消拖动，恢复原来的位置和角度。' });
    updateHighlight();
    updateLabels();
    if (changed) void save(session.entry);
  }

  function applyHistory(direction: 'undo' | 'redo') {
    if (!current() || !active || bootstrapping || importing) return;
    finishDrag(false);
    const item = history[direction]();
    if (!item) { emit(); return; }
    const entry = entries.get(item.id);
    if (!entry) { history.discard(item.id); emit(); return; }
    entry.item = item;
    entry.root.name = item.name;
    applyTransform(entry);
    emit({ selectedId: item.id, placingId: null, error: '', message: direction === 'undo' ? '已撤销上一次调整。' : '已重做上一次调整。' });
    updateHighlight();
    updateLabels();
    void save(entry);
  }

  function bindDirectManipulation() {
    const canvas = five.getElement();
    if (!active || !canvas) return;
    const inputHost = canvas.parentElement ?? canvas;
    const block = (event: Event) => {
      if (event.cancelable) event.preventDefault();
      event.stopImmediatePropagation();
    };
    const onDown = (event: PointerEvent) => {
      if (!event.composedPath().includes(canvas)) return;
      if (!active || !current() || bootstrapping || importing || state.placingId) return;
      if (drag) {
        if (event.pointerId !== drag.pointerId) { block(event); finishDrag(false); }
        return;
      }
      if (event.isPrimary === false || (event.pointerType === 'mouse' && event.button !== 0)) return;
      const ray = pointerRay(canvas, event.clientX, event.clientY);
      const picked = ray && pickEntry(ray);
      if (!picked) return; // Empty space continues to Five's ordinary look/navigation controls.
      block(event);
      const startPoint = picked.point.clone();
      const overview = five.state?.mode === 'Topview' || five.state?.mode === 'Floorplan';
      const normal = new Vector3(0, 1, 0);
      drag = { pointerId: event.pointerId, entry: picked.entry, before: copyModelItem(picked.entry.item), tool: state.tool,
        startX: event.clientX, startY: event.clientY, lastX: event.clientX, lastY: event.clientY, startPoint,
        plane: new Plane().setFromNormalAndCoplanarPoint(normal, startPoint),
        groundProjection: overview ? undefined : createGroundDragProjection(five.camera.matrixWorld,
          ray.ray.origin.distanceTo(startPoint), five.camera.fov, canvas.getBoundingClientRect().height),
        moved: false, canvas, cursor: canvas.style.cursor };
      lastPreviewEmit = 0;
      canvas.style.cursor = state.tool === 'rotate' ? 'ew-resize' : 'grabbing';
      try { canvas.setPointerCapture(event.pointerId); } catch { /* Document listeners also track movement outside the canvas. */ }
      // An existing camera fling should stop before the user starts manipulating an exhibit.
      void five.updateCamera({ longitude: five.camera.pose.longitude, latitude: five.camera.pose.latitude, fov: five.camera.pose.fov }, 0).catch(() => {});
      emit({ selectedId: picked.entry.item.id, dragging: true, error: '', message: '' });
      updateHighlight();
    };
    const processPointer = (clientX: number, clientY: number, forceEmit = false) => {
      const session = drag;
      if (!session) return;
      if (!current() || !active) { finishDrag(false); return; }
      if (!session.moved && !passedDragThreshold(session.startX, session.startY, clientX, clientY)) return;
      session.moved = true;
      try {
        let candidate: ModelItem;
        if (session.tool === 'rotate') {
          candidate = applyModelPatch(session.entry.item, { rotation: rotationFromDrag(session.entry.item.rotation, session.lastX, clientX) });
        } else {
          let position: ModelPosition;
          if (session.groundProjection) {
            const delta = session.groundProjection(clientX - session.lastX, clientY - session.lastY);
            position = [session.entry.item.position[0] + delta[0], session.entry.item.position[1], session.entry.item.position[2] + delta[2]];
          } else {
            const ray = pointerRay(canvas, clientX, clientY);
            const point = ray?.ray.intersectPlane(session.plane, new Vector3());
            if (!point || !point.toArray().every(Number.isFinite)) return;
            position = positionFromDrag(session.entry.item.position, session.startPoint.toArray() as ModelPosition, point.toArray() as ModelPosition);
            session.startPoint.copy(point);
          }
          candidate = applyModelPatch(session.entry.item, { position });
        }
        let result = boundaries?.constrain(session.entry.item, candidate, session.entry.localBounds);
        candidate = result?.item ?? candidate;
        if (session.tool === 'move' && state.floorSnap) {
            const floor = floorAt(candidate.position[0], candidate.position[2], session.before.position[1]);
            if (!floor) {
              // Older drafts can start with their centre outside the floor.
              // Keep their height only while the boundary engine explicitly
              // accepts progress inward; valid placements still need ground.
              const previous = session.entry.item;
              const recovering = boundaries && result
                && (candidate.position[0] !== previous.position[0] || candidate.position[2] !== previous.position[2])
                && !boundaries.validate(previous, session.entry.localBounds).valid;
              if (!recovering) {
                if (!state.error) emit({ error: '未检测到地面，请在已加载的地面范围内拖动，或关闭贴地。' });
                return;
              }
              candidate.position[1] = previous.position[1];
            } else if (Math.abs(candidate.position[1] - floor.y) > 1e-6) {
              // Floor snapping changes the occupied vertical range. Check the
              // complete move again so a raised exhibit cannot descend into,
              // or cross, a wall that its high preview cleared.
              const snapped = applyModelPatch(candidate, { position: [candidate.position[0], floor.y, candidate.position[2]] });
              const snappedResult = boundaries?.constrain(session.entry.item, snapped, session.entry.localBounds);
              candidate = snappedResult?.item ?? snapped;
              if (snappedResult?.limited || !result) result = snappedResult;
            } else candidate.position[1] = floor.y;
        }
        session.entry.item = candidate;
        applyTransform(session.entry);
        const now = performance.now();
        // Three previews follow the display frame; React forms update at most
        // ten times a second and receive the exact final transform on release.
        const error = result?.limited ? result.reason ?? '' : '';
        if (forceEmit || state.error !== error || now - lastPreviewEmit >= 100) { lastPreviewEmit = now; emit({ error }); }
        updateHighlight();
      } catch (error) { emit({ error: errorText(error, '此处无法调整展品。') }); }
      finally { session.lastX = clientX; session.lastY = clientY; }
    };
    let pendingPointer = { x: 0, y: 0 };
    const onMove = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      block(event);
      pendingPointer = { x: event.clientX, y: event.clientY };
      if (typeof requestAnimationFrame !== 'function') { processPointer(event.clientX, event.clientY); return; }
      if (dragFrame !== null) return;
      dragFrame = requestAnimationFrame(() => {
        dragFrame = null;
        processPointer(pendingPointer.x, pendingPointer.y);
      });
    };
    const onUp = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      block(event);
      if (dragFrame !== null) { cancelAnimationFrame(dragFrame); dragFrame = null; }
      processPointer(event.clientX, event.clientY, true);
      finishDrag(true);
    };
    const onCancel = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      block(event);
      finishDrag(false);
    };
    const onLost = (event: PointerEvent) => {
      if (drag?.pointerId === event.pointerId) finishDrag(false);
    };
    const onBlur = () => finishDrag(false);
    const onVisibility = () => { if (document.hidden) finishDrag(false); };
    const onClick = (event: MouseEvent) => { if (Date.now() < suppressTapUntil) block(event); };
    inputHost.addEventListener('pointerdown', onDown, true);
    canvas.addEventListener('lostpointercapture', onLost);
    canvas.addEventListener('click', onClick, true);
    document.addEventListener('pointermove', onMove, { capture: true, passive: false });
    document.addEventListener('pointerup', onUp, true);
    document.addEventListener('pointercancel', onCancel, true);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    listeners.push(() => {
      finishDrag(false);
      inputHost.removeEventListener('pointerdown', onDown, true);
      canvas.removeEventListener('lostpointercapture', onLost);
      canvas.removeEventListener('click', onClick, true);
      document.removeEventListener('pointermove', onMove, true);
      document.removeEventListener('pointerup', onUp, true);
      document.removeEventListener('pointercancel', onCancel, true);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
    });
  }

  function bindPicking() {
    listeners.forEach((stop) => stop());
    listeners = [];
    if ((!active && !options.onExhibitClick) || !current()) return;
    listeners.push(five.on('gesture.tap', (event) => {
      if (!current() || bootstrapping) return;
      if (drag || Date.now() < suppressTapUntil) { event.preventDefault(); return; }
      const placing = active && state.placingId ? entries.get(state.placingId) : undefined;
      if (placing) {
        event.preventDefault();
        try {
          let position: ModelPosition;
          const overview = five.state?.mode === 'Topview' || five.state?.mode === 'Floorplan';
          if (overview) {
            // Overview roofs are hidden by the SDK shader but remain in room
            // raycasts. Resolve the pointer at the exhibition floor instead.
            const floorY = floorHeight ?? placing.item.position[1];
            const planeY = state.floorSnap ? floorY : placing.item.position[1];
            const plane = new Plane(new Vector3(0, 1, 0), -planeY);
            const point = event.center.raycaster.ray.intersectPlane(plane, new Vector3());
            if (!point || !point.toArray().every(Number.isFinite)) {
              emit({ error: '此处未命中空间地面，请在俯视图中点击已加载的地面。' });
              return;
            }
            const floor = floorAt(point.x, point.z, floorY);
            if (!floor) { emit({ error: '此处未检测到地面，请在俯视图中选择已加载的室内地面。' }); return; }
            position = [point.x, state.floorSnap ? floor.y : placing.item.position[1], point.z];
          } else {
            const hit = five.model.intersectRaycaster(event.center.raycaster)[0];
            if (!hit || !hit.point.toArray().every(Number.isFinite)) {
              emit({ error: '此处未命中空间表面，请点击已加载的地面或模型表面。' });
              return;
            }
            position = [hit.point.x, hit.point.y, hit.point.z];
            if (state.floorSnap) {
              const floor = upwardSurface(hit) ? hit.point : floorAt(hit.point.x, hit.point.z, placing.item.placed ? placing.item.position[1] : hit.point.y);
              if (!floor) { emit({ error: '此处未检测到地面，请选择已加载的地面，或关闭贴地。' }); return; }
              position = [floor.x, floor.y, floor.z];
            }
          }
          const before = copyModelItem(placing.item);
          const candidate = { ...applyModelPatch(placing.item, { position }), placed: true };
          const validity = boundaries?.validate(candidate, placing.localBounds);
          if (validity && !validity.valid) { emit({ error: validity.reason ?? '此处无法完整放入展品。' }); return; }
          placing.item = candidate;
          applyTransform(placing);
          const changed = history.record(before, placing.item);
          emit({ selectedId: placing.item.id, placingId: null, error: '', message: '模型已放置，可继续调整位置、旋转和缩放。' });
          updateHighlight();
          if (changed) void save(placing);
        } catch (error) { emit({ error: errorText(error, '无法放置模型。') }); }
        return;
      }
      const picked = pickEntry(event.center.raycaster);
      if (!picked) return;
      const id = picked.entry.item.id;
      event.preventDefault();
      if (!active) { options.onExhibitClick?.(id); return; }
      emit({ selectedId: id, error: '' });
      updateHighlight();
    }));
    // Block point navigation while still allowing the user to look around and zoom.
    const blockPlacement = (event: { preventDefault(): void }) => {
      if (active && current() && (state.placingId || drag || Date.now() < suppressTapUntil)) event.preventDefault();
    };
    listeners.push(five.on('gesture.dbltap', blockPlacement));
    const blockDrag = (event: { preventDefault(): void }) => { if (drag) event.preventDefault(); };
    listeners.push(five.on('gesture.pan', blockDrag));
    listeners.push(five.on('gesture.pinch', blockDrag));
    listeners.push(five.on('gesture.mousewheel', blockDrag));
    listeners.push(five.on('gesture.momentum', blockDrag));
    listeners.push(five.on('pano.prepare', blockDrag));
    listeners.push(five.on('mode.change', () => finishDrag(false)));
    const onKey = (event: KeyboardEvent) => {
      if (!active || !current()) return;
      if (event.key === 'Escape' && (drag || state.placingId)) { event.preventDefault(); cancelPlacement(); return; }
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"]')) return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        const key = event.key.toLowerCase();
        if (key === 'z' || key === 'y') {
          event.preventDefault();
          applyHistory(key === 'y' || event.shiftKey ? 'redo' : 'undo');
        }
      }
    };
    document.addEventListener('keydown', onKey);
    listeners.push(() => document.removeEventListener('keydown', onKey));
    bindDirectManipulation();
  }

  async function restore() {
    const expected = generation;
    let failedLocal = 0;
    const projectById = new Map(options.projectModels?.map(model => [model.id, model]));
    const pendingIds = new Set<string>();
    const failedProject = new Set<string>();
    const fetched = new Map<string, StoredModel>();
    const decodedProject: StoredModel[] = [];
    try {
      if (!workCode) throw new Error('空间缺少 Work 标识。');
      await workWrites.get(workCode);
      if (!current(expected)) return;
      storageIssue = priorWriteIssue();
      storageFailed = Boolean(storageIssue);
      if (storageFailed) emit({ storage: 'unavailable', error: storageIssue });
      let records: unknown[] = [];
      let seeded = false;
      let cacheAvailable = !options.visitor;
      if (!options.visitor) {
        try {
          if (options.projectModels) {
            const cache = await storage.readProject(workCode);
            records = cache.records;
            seeded = cache.seeded;
            cache.pendingIds.filter(id => projectById.has(id)).forEach(id => pendingIds.add(id));
          } else records = await storage.list(workCode);
        } catch (error) {
          if (!options.projectModels) throw error;
          cacheAvailable = false;
          storageError(error);
        }
      }
      if (!current(expected)) return;
      const cachedItems = new Map<string, ModelItem>();
      for (const record of records) {
        try { const item = readStoredModelItem(record); cachedItems.set(item.id, item); }
        catch { /* The record is reported by the validation loop below. */ }
      }
      if (!seeded) for (const id of projectById.keys()) {
        if (!cachedItems.has(id)) pendingIds.add(id);
      }
      // Read existing drafts first. Each missing project asset is independent;
      // one failed download must not blank already cached or healthy exhibits.
      await Promise.all([...pendingIds].map(async id => {
        const model = projectById.get(id)!;
        try {
          const response = await fetch(model.url, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]) });
          if (!response.ok || Number(response.headers.get('content-length')) > MAX_BYTES) throw new Error('项目模型文件无法加载。');
          const blob = await response.blob();
          const item = cachedItems.get(id) ?? copyModelItem(model);
          await validateGlbFile(new File([blob], model.fileName, { type: 'model/gltf-binary' }));
          if (current(expected)) fetched.set(id, { ...copyModelItem(item), workCode, blob });
        } catch { if (current(expected)) failedProject.add(id); }
      }));
      if (!current(expected)) return;
      records = records.filter(record => !fetched.has((record as Partial<StoredModel> | null)?.id ?? ''));
      // Load in guide order regardless of parallel download completion order.
      for (const id of projectById.keys()) {
        const fresh = fetched.get(id);
        if (fresh) records.push(fresh);
      }
      for (const record of records) {
        if (!current(expected)) return;
        let id: string | undefined;
        try {
          const data = record as Partial<StoredModel>;
          id = data.id;
          if (data.workCode !== workCode || !(data.blob instanceof Blob) || data.blob.size > MAX_BYTES) {
            throw new Error('模型保存数据无效。');
          }
          const item = readStoredModelItem(record);
          const file = new File([data.blob], `${item.name}.glb`, { type: 'model/gltf-binary' });
          await validateGlbFile(file);
          if (!current(expected)) return;
          const entry = await loadEntry(data.blob, item, expected);
          if (!entry) return;
          if (options.teamFloor && boundaries?.ready) {
            // A failed suggestion must not discard the loaded model or place it at the source coordinates.
            try {
              entry.item = suggestPlacement(entry, options.teamFloor, entries.values(), floorAt,
                (candidate, bounds) => boundaries.validate(candidate, bounds).valid,
                (eye, center) => clearView(five, eye, center));
              applyTransform(entry);
            } catch { /* Keep the unplaced exhibit available for manual placement. */ }
          }
          addEntry(entry);
          pendingIds.delete(item.id);
          failedProject.delete(item.id);
          const fresh = fetched.get(item.id);
          if (fresh) decodedProject.push(fresh);
          emit();
        } catch {
          if (id && projectById.has(id)) { failedProject.add(id); pendingIds.add(id); }
          else failedLocal++;
        }
      }
      if (options.projectModels && cacheAvailable && current(expected)) {
        try { await storage.seed(workCode, decodedProject, [...pendingIds]); }
        catch (error) { storageError(error); }
      }
      emit({ storage: storageFailed ? 'unavailable' : 'saved',
        error: [storageIssue,
          failedProject.size ? `${failedProject.size} 件项目展品资源未能加载，其余展品仍可浏览。请检查网络后刷新重试。` : '',
          failedLocal ? `${failedLocal} 个本地模型未能还原，请重新导入原始 GLB 文件。` : '',
        ].filter(Boolean).join(' '),
        message: entries.size ? `已加载 ${entries.size} 件展品。` : '导入 GLB 后，点击空间表面放置模型。' });
      render();
    } catch (error) { storageError(error); }
    finally { bootstrapping = false; emit({ busy: importing }); }
  }

  emit();
  bindPicking();
  if (options.labelHost) stopLabels = five.on('render', updateLabels);
  void restore();

  return {
    getFocusTarget(id) {
      const entry = entries.get(id);
      if (!current() || !entry?.item.placed) return null;
      const bounds = worldBounds(entry);
      const front = id === 'artwork-3' ? new Vector3(-Math.SQRT1_2, 0, Math.SQRT1_2) : new Vector3(0, 0, 1);
      // The face in the shared scan points diagonally across its base.
      if (id === 'artwork-1' || id === 'artwork-2') front.x = 0.5;
      front.applyQuaternion(entry.root.quaternion).normalize();
      return { center: bounds.getCenter(new Vector3()).toArray() as ModelPosition,
        size: bounds.getSize(new Vector3()).toArray() as ModelPosition, front: front.toArray() as ModelPosition };
    },
    async rebaseProject(version) {
      if (options.visitor) throw new Error('访客体验不会写入项目或浏览器存储。');
      if (!options.projectModels || !Number.isSafeInteger(version) || version < 1) throw new Error('项目布局版本无效。');
      if (!current() || bootstrapping || importing) throw new Error('模型仍在处理中，请稍后保存项目布局。');
      finishDrag(false);
      const previousKey = workCode;
      const nextKey = `exhibition:${version}:${sceneCode}`;
      if (previousKey === nextKey) return;
      const expected = generation;
      bootstrapping = true;
      emit({ busy: true, storage: 'saving', placingId: null, error: '' });
      const snapshots: StoredModel[] = [...entries.values()].map(entry => ({
        ...copyModelItem(entry.item), workCode: nextKey, blob: entry.blob,
      }));
      const migration = Promise.all([writes, workWrites.get(previousKey), workWrites.get(nextKey)]).then(async () => {
        if (!current(expected)) throw new Error('空间已经切换，本地草稿未迁移。');
        await storage.rebase(previousKey, nextKey, snapshots);
      });
      const settled = migration.then(() => {}, () => {});
      writes = settled;
      workWrites.set(previousKey, settled);
      workWrites.set(nextKey, settled);
      try {
        await migration;
        workCode = nextKey;
        options.projectVersion = version;
        workWriteFailures.delete(previousKey);
        workWriteFailures.delete(nextKey);
        storageIssue = '';
        storageFailed = false;
        emit({ storage: 'saved', error: '', message: '本地草稿已同步到新的项目版本。' });
      } catch (error) {
        storageError(error);
        throw new Error('项目布局已保存，但本地草稿迁移失败。当前模型仍保留，请勿关闭页面，检查浏览器存储后重试。', { cause: error });
      } finally {
        for (const key of [previousKey, nextKey]) if (workWrites.get(key) === settled) workWrites.delete(key);
        bootstrapping = false;
        emit({ busy: importing });
      }
    },
    setLabels(values) {
      options.labels = { ...values };
      for (const [id, label] of labels) {
        const text = values[id] ?? entries.get(id)?.item.name ?? '';
        const name = label.querySelector('.exhibit-hotspot-name');
        if (name) name.textContent = text;
        label.setAttribute('aria-label', text);
      }
      updateLabels();
    },
    async importFile(file) {
      if (options.visitor) return;
      if (!current() || bootstrapping || importing) return;
      finishDrag(false);
      importing = true;
      const expected = generation;
      emit({ busy: true, error: '', message: '正在检查并加载 GLB 模型…' });
      try {
        if (file.size > MAX_BYTES) throw new Error('GLB 文件不得超过 100 MiB。');
        await validateGlbFile(file);
        if (!current(expected)) return;
        const item: ModelItem = { id: crypto.randomUUID(), name: file.name.replace(/\.glb$/iu, '').trim().slice(0, 120) || '模型',
          position: [0, 0, 0], rotation: 0, scale: 1, placed: false };
        const entry = await loadEntry(file, item, expected);
        if (!entry) return;
        addEntry(entry);
        emit({ selectedId: item.id, placingId: active ? item.id : null, error: '',
          message: active ? '点击空间表面放置模型，按 Esc 可取消。' : '模型已导入，打开编辑器后可选择放置。' });
        updateHighlight();
        await save(entry);
      } catch (error) { emit({ error: errorText(error, '模型加载失败，请检查 GLB 文件。'), message: '' }); }
      finally { importing = false; emit({ busy: bootstrapping }); }
    },
    select(id) {
      if (!current() || !entries.has(id)) return;
      finishDrag(false);
      emit({ selectedId: id, placingId: null, error: '' });
      updateHighlight();
    },
    place(id) {
      if (!current() || !active || bootstrapping || importing || !entries.has(id)) return;
      finishDrag(false);
      emit({ selectedId: id, placingId: id, error: '', message: '点击空间表面放置模型，按 Esc 可取消。' });
      updateHighlight();
    },
    cancelPlacement,
    update(id, patch) {
      if (!current() || bootstrapping) return;
      const entry = entries.get(id);
      if (!entry) return;
      finishDrag(false);
      try {
        const before = copyModelItem(entry.item);
        const candidate = applyModelPatch(entry.item, patch);
        const result = boundaries?.constrain(before, candidate, entry.localBounds);
        entry.item = result?.item ?? candidate;
        entry.root.name = entry.item.name;
        applyTransform(entry);
        const changed = history.record(before, entry.item);
        emit({ error: result?.limited ? result.reason ?? '' : '' });
        updateHighlight();
        if (changed) void save(entry);
      } catch (error) { emit({ error: errorText(error, '模型参数无效。') }); }
    },
    async remove(id) {
      if (options.visitor) return;
      if (!current() || bootstrapping) return;
      const entry = entries.get(id);
      if (!entry) return;
      finishDrag(false);
      history.discard(id);
      entries.delete(id);
      destroyEntry(entry);
      emit({ selectedId: state.selectedId === id ? null : state.selectedId,
        placingId: state.placingId === id ? null : state.placingId, error: '', message: '模型已移除。' });
      updateHighlight();
      await enqueueWrite(id, () => storage.remove(workCode, id));
    },
    setActive(value) {
      if (!current()) return;
      finishDrag(false);
      active = value;
      if (!active) emit({ placingId: null });
      bindPicking();
      updateHighlight();
      updateLabels();
    },
    setTool(tool) {
      if (!current() || (tool !== 'move' && tool !== 'rotate')) return;
      finishDrag(false);
      emit({ tool, placingId: null, error: '' });
      updateHighlight();
    },
    setFloorSnap(value) {
      if (!current() || typeof value !== 'boolean') return;
      finishDrag(false);
      emit({ floorSnap: value, error: '' });
    },
    undo() { applyHistory('undo'); },
    redo() { applyHistory('redo'); },
    dispose() {
      if (disposed) return;
      disposed = true;
      controller.abort();
      stopLabels?.();
      stopBoundaryRefresh?.();
      boundaries?.dispose();
      generation++;
      listeners.forEach((stop) => stop());
      listeners = [];
      clearHighlight();
      entries.forEach(destroyEntry);
      entries.clear();
      history.clear();
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
      void writes.finally(() => storage.close());
    },
  };
}
