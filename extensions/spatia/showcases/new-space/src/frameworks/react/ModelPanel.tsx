import { useEffect, useId, useRef, useState } from 'react';
import { teamScene } from '../../../../../src/lib/showcase-scene';
import type { ModelEditorState, ModelPatch, ModelPosition } from '../../model-contracts';
import { projectModels, type ProjectModel } from '../../project-models';
import { exhibitCatalog } from '../../exhibition';
import '../../model-editor.css';

export interface ModelPanelProps {
  state: ModelEditorState;
  ready: boolean;
  onClose: () => void;
  onImport: (file: File) => Promise<void>;
  onSelect: (id: string) => void;
  onPlace: (id: string) => void;
  onCancelPlacement: () => void;
  onUpdate: (id: string, patch: ModelPatch) => void;
  onRemove: (id: string) => Promise<void>;
  onToolChange: (tool: 'move' | 'rotate') => void;
  onFloorSnapChange: (enabled: boolean) => void;
  onUndo: () => void;
  onRedo: () => void;
  overview?: boolean;
  onViewChange?: () => void;
  onSaveProject?: () => Promise<void>;
  visitorMode?: boolean;
  language?: 'zh' | 'en';
}

function formatNumber(value: number) {
  return Number(value.toFixed(4)).toString();
}

function NumberField({ label, value, disabled, min, max, step = 0.01, english = false, onCommit }: {
  label: string;
  value: number;
  disabled: boolean;
  min?: number;
  max?: number;
  step?: number;
  english?: boolean;
  onCommit: (value: number) => void;
}) {
  const id = useId();
  const editing = useRef(false);
  const [draft, setDraft] = useState(() => formatNumber(value));
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    if (!editing.current) setDraft(formatNumber(value));
  }, [value]);

  function commit() {
    editing.current = false;
    const number = Number(draft);
    if (!draft.trim() || !Number.isFinite(number) ||
      (min !== undefined && number < min) || (max !== undefined && number > max)) {
      setDraft(formatNumber(value));
      setInvalid(true);
      return;
    }
    setInvalid(false);
    // A boundary may reject or clamp the requested value. Keep the accepted
    // model value until its next prop arrives, even when rejection changes nothing.
    setDraft(formatNumber(value));
    if (number !== value) onCommit(number);
  }

  return <label className="model-field" htmlFor={id}>
    <span>{label}</span>
    <input id={id} type="number" inputMode="decimal" value={draft} step={step}
      min={min} max={max} disabled={disabled} aria-invalid={invalid || undefined}
      title={invalid ? (english ? 'Enter a valid number. The previous value was restored.' : '请输入有效数字；已恢复原值。') : undefined}
      onFocus={() => { editing.current = true; setInvalid(false); }}
      onChange={(event) => { setDraft(event.target.value); setInvalid(false); }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
      }} />
    {invalid && <small className="model-field-error">{english ? 'Invalid value; restored' : '数值无效，已恢复'}</small>}
  </label>;
}

function NameField({ value, disabled, english, onCommit }: {
  value: string;
  disabled: boolean;
  english: boolean;
  onCommit: (value: string) => void;
}) {
  const id = useId();
  const editing = useRef(false);
  const [draft, setDraft] = useState(value);
  useEffect(() => { if (!editing.current) setDraft(value); }, [value]);
  return <label className="model-field model-field--wide" htmlFor={id}>
    <span>{english ? 'Model name' : '模型名称'}</span>
    <input id={id} type="text" value={draft} maxLength={120} disabled={disabled}
      onFocus={() => { editing.current = true; }}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        editing.current = false;
        const name = draft.trim();
        setDraft(name || value);
        if (name && name !== value) onCommit(name);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
      }} />
  </label>;
}

export function ModelPanel({ state, ready, onClose, onImport, onSelect, onPlace,
  onCancelPlacement, onUpdate, onRemove, onSaveProject, onToolChange, onFloorSnapChange, onUndo, onRedo,
  visitorMode = false, language = 'zh', overview = false, onViewChange }: ModelPanelProps) {
  const english = language === 'en';
  const titleId = useId();
  const importInput = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  const readyRef = useRef(ready);
  const projectRequest = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  const [projectSaving, setProjectSaving] = useState(false);
  const [localError, setLocalError] = useState('');
  readyRef.current = ready;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      projectRequest.current?.abort();
      projectRequest.current = null;
    };
  }, []);
  useEffect(() => {
    if (!ready && projectRequest.current) {
      projectRequest.current.abort();
      projectRequest.current = null;
      setPending(false);
    }
  }, [ready]);
  const projectItems = exhibitCatalog.flatMap((exhibit) => {
    const item = state.items.find((entry) => entry.id === exhibit.id);
    return item ? [item] : [];
  });
  const extraItems = state.items.filter((item) => !exhibitCatalog.some((exhibit) => exhibit.id === item.id));
  const visibleItems = visitorMode ? projectItems : [...projectItems, ...extraItems];
  const modelNumber = (id: string) => {
    const catalogIndex = exhibitCatalog.findIndex((exhibit) => exhibit.id === id);
    return catalogIndex >= 0 ? catalogIndex + 1 : exhibitCatalog.length + extraItems.findIndex((item) => item.id === id) + 1;
  };
  const selected = visibleItems.find((item) => item.id === state.selectedId);
  const placing = visibleItems.find((item) => item.id === state.placingId);
  const disabled = !ready || state.busy || state.dragging || pending || projectSaving || (!visitorMode && state.storage === 'loading');
  const modelName = (item: { id: string; name: string }) => {
    const exhibit = exhibitCatalog.find((entry) => entry.id === item.id);
    return exhibit ? (english ? exhibit.titleEn : exhibit.title) : item.name;
  };
  const boundaryErrors: Record<string, string> = {
    '已到达展厅边界或墙柱，请向展厅内侧移动。': 'The exhibit has reached a wall or column. Move it toward the open gallery.',
    '空间边界正在加载，请稍后再调整展品。': 'The gallery boundaries are loading. Please wait before moving exhibits.',
    '当前展品与墙柱重叠，请向展厅内可放置的方向移回。': 'This exhibit overlaps a wall or column. Move it back into the open gallery.',
    '原布置与墙柱重叠，正在向最近的可放置区域移回。': 'The previous placement overlaps a wall or column. Move inward to return it to a valid position.',
  };
  const error = localError || (english ? boundaryErrors[state.error] ?? state.error : state.error);
  const storageText = state.storage === 'loading' ? (english ? 'Restoring models…' : '正在恢复模型…')
    : state.storage === 'saving' ? (english ? 'Saving draft…' : '正在保存草稿…')
      : state.storage === 'unavailable' ? (english ? 'Local storage unavailable' : '本地保存不可用')
        : (english ? 'Draft saved in this browser' : '草稿已保存在此浏览器');

  async function importFile(file: File) {
    if (visitorMode) return;
    setLocalError('');
    if (!/\.glb$/iu.test(file.name)) {
      setLocalError(english ? 'Choose a .glb model with its textures embedded.' : '请选择 .glb 格式的模型，纹理需包含在同一文件中。');
      return;
    }
    if (file.size > 100 * 1024 * 1024) {
      setLocalError(english ? 'This model exceeds 100 MB. Reduce its size before importing.' : '模型超过 100 MB，请先压缩后再导入。');
      return;
    }
    setPending(true);
    try { await onImport(file); }
    catch { if (mounted.current) setLocalError(english ? 'The model could not be imported. Check the GLB file and try again.' : '模型未能导入，请检查 GLB 文件后重试。'); }
    finally { if (mounted.current) setPending(false); }
  }

  async function removeSelected() {
    if (visitorMode || !selected) return;
    setLocalError('');
    setPending(true);
    try { await onRemove(selected.id); }
    catch { if (mounted.current) setLocalError(english ? 'The model could not be removed. Try again.' : '模型未能删除，请重试。'); }
    finally { if (mounted.current) setPending(false); }
  }

  async function saveProject() {
    if (visitorMode || !onSaveProject || disabled) return;
    setProjectSaving(true);
    setLocalError('');
    try { await onSaveProject(); }
    catch { if (mounted.current) setLocalError(english ? 'The project layout could not be saved. Review the message and try again.' : '布局未能保存到项目，请查看提示后重试。'); }
    finally { if (mounted.current) setProjectSaving(false); }
  }

  async function importProjectModel(model: ProjectModel) {
    if (visitorMode || disabled || projectRequest.current) return;
    const controller = new AbortController();
    projectRequest.current = controller;
    setLocalError('');
    setPending(true);
    const timeout = window.setTimeout(() => controller.abort(), 20_000);
    let stage: 'fetch' | 'import' = 'fetch';
    try {
      const response = await fetch(model.url, { signal: controller.signal });
      if (!response.ok) throw new Error('Project model unavailable');
      if (Number(response.headers.get('content-length')) > 100 * 1024 * 1024) {
        throw new Error('Project model too large');
      }
      const blob = await response.blob();
      if (!blob.size || blob.size > 100 * 1024 * 1024) throw new Error('Invalid model size');
      if (controller.signal.aborted || !mounted.current || !readyRef.current || projectRequest.current !== controller) return;
      window.clearTimeout(timeout);
      stage = 'import';
      await onImport(new File([blob], model.fileName, { type: 'model/gltf-binary' }));
    } catch {
      if (mounted.current && readyRef.current && projectRequest.current === controller) {
        setLocalError(stage === 'import' ? (english ? 'The model could not be imported. Check the GLB file and try again.' : '模型未能导入，请检查 GLB 文件后重试。')
          : controller.signal.aborted ? (english ? 'Loading the project model timed out. Try again.' : '读取项目模型超时，请重试。')
            : (english ? 'The project model is unavailable. Check that the file exists and is under 100 MB.' : '无法读取项目模型，请确认文件存在且大小不超过 100 MB。'));
      }
    } finally {
      window.clearTimeout(timeout);
      if (projectRequest.current === controller) {
        projectRequest.current = null;
        if (mounted.current) setPending(false);
      }
    }
  }

  return <section className={`model-panel${state.placingId ? ' model-panel--placing' : ''}${visitorMode ? ' model-panel--visitor' : ''}${state.dragging ? ' model-panel--dragging' : ''}`}
    role="region" aria-labelledby={titleId} aria-busy={state.busy || pending}>
    <header className="model-panel-heading">
      <div><span className="model-eyebrow">{english ? 'LAYOUT STUDIO' : '布展工作台'}</span>
        <h2 id={titleId}>{english ? 'Arrange gallery' : '布置展厅'}</h2></div>
      <div className="model-header-actions">
        {onViewChange && <button className="model-view-switch" type="button" disabled={!ready || state.dragging}
          onClick={onViewChange} aria-label={overview ? (english ? 'Arrange in panorama' : '切换漫游布展') : (english ? 'Arrange from above' : '切换俯视布展')}>
          {overview ? (english ? 'Explore' : '漫游') : (english ? 'Top view' : '俯视')}</button>}
        <button className="model-close" type="button" aria-label={english ? 'Return to exhibition' : '返回浏览展览'} onClick={onClose}>×</button>
      </div>
    </header>

    {state.placingId ? <div className="model-placement">
      <span className="model-placement-mark" aria-hidden="true">＋</span>
      <div className="model-placement-copy">
        <strong>{english ? 'Click a floor position' : '点击地面选择位置'}</strong>
        <p>{placing ? modelName(placing) : english ? 'Selected exhibit' : '选中的展品'}</p>
        <small>{english ? 'You can drag the background to look around first.' : '可先拖动背景环顾，找到合适的位置。'}</small>
      </div>
      <button type="button" className="model-button model-button--secondary" onClick={onCancelPlacement}>{english ? 'Cancel' : '取消放置'}</button>
    </div> : <>
      <div className="model-tools">
        <div className="model-tool-switch" role="group" aria-label={english ? 'Arrangement tool' : '布展工具'}>
          <button type="button" aria-pressed={state.tool === 'move'} disabled={disabled} onClick={() => onToolChange('move')}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M12 3v18M3 12h18m-12-6 3-3 3 3m-6 12 3 3 3-3M6 9l-3 3 3 3m12-6 3 3-3 3" /></svg>
            {english ? 'Move' : '移动'}</button>
          <button type="button" aria-pressed={state.tool === 'rotate'} disabled={disabled} onClick={() => onToolChange('rotate')}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M20 10a8 8 0 1 0-1 7M20 4v6h-6" /></svg>
            {english ? 'Rotate' : '旋转'}</button>
        </div>
        <div className="model-tool-options">
          <label className="model-floor-snap"><input type="checkbox" checked={state.floorSnap} disabled={disabled}
            onChange={(event) => onFloorSnapChange(event.currentTarget.checked)} /><span>{english ? 'Snap to surface' : '贴地移动'}</span></label>
          <div className="model-history" role="group" aria-label={english ? 'Arrangement history' : '布展历史'}>
            <button type="button" disabled={disabled || !state.canUndo} onClick={onUndo}>{english ? 'Undo' : '撤销'}</button>
            <button type="button" disabled={disabled || !state.canRedo} onClick={onRedo}>{english ? 'Redo' : '重做'}</button>
          </div>
        </div>
        <p className="model-tool-hint" role="status">{state.dragging
          ? (english ? 'Release to apply. Press Esc to cancel.' : '松开即可应用，按 Esc 取消本次操作。')
          : state.tool === 'rotate'
            ? (english ? 'Drag a model left or right to rotate it.' : '左右拖动模型，调整它的朝向。')
            : (english ? 'Drag a model to move it. Drag the background to look around.' : '直接拖动模型移动；拖动背景环顾。')}</p>
      </div>

      <div className="model-section-heading"><h3>{english ? 'Exhibits' : '展品'}</h3><span>{visibleItems.length}</span></div>
      {visibleItems.length ? <ul className="model-list" aria-label={english ? 'Choose an exhibit to arrange' : '选择要布置的展品'}>
        {visibleItems.map((item) => <li key={item.id}>
          <button type="button" className="model-list-item" disabled={disabled}
            aria-pressed={state.selectedId === item.id} onClick={() => { setLocalError(''); onSelect(item.id); }}>
            <span className="model-item-number" aria-hidden="true">{String(modelNumber(item.id)).padStart(2, '0')}</span>
            <span className="model-item-copy"><strong>{modelName(item)}</strong>
              <small>{item.placed ? (english ? 'Drag in the gallery' : '可在展厅中拖动') : (english ? 'Choose a position' : '等待放置')}</small></span>
            {state.selectedId === item.id && <span className="model-item-check" aria-hidden="true">✓</span>}
          </button>
        </li>)}
      </ul> : <div className="model-empty"><p>{visitorMode
        ? (english ? 'The exhibits are loading…' : '展品正在加载…')
        : (english ? 'Import a model to start arranging.' : '导入模型，开始布置空间。')}</p></div>}

      {selected && <div className="model-selected-tools" key={selected.id}>
        <div className="model-selection-heading"><span>{english ? 'Selected' : '已选择'}</span><strong>{modelName(selected)}</strong></div>
        <div className="model-quick-actions">
          <button type="button" className="model-button model-button--secondary model-click-place" disabled={disabled}
            onClick={() => { setLocalError(''); onPlace(selected.id); }}>{english ? 'Click floor to place' : '点击地面放置'}</button>
          <div className="model-turn-buttons" role="group" aria-label={english ? 'Rotate in 15 degree steps' : '每次旋转 15 度'}>
            <button type="button" disabled={disabled} aria-label={english ? 'Rotate minus 15 degrees' : '旋转减 15 度'}
              onClick={() => onUpdate(selected.id, { rotation: selected.rotation - 15 })}>−15°</button>
            <button type="button" disabled={disabled} aria-label={english ? 'Rotate plus 15 degrees' : '旋转加 15 度'}
              onClick={() => onUpdate(selected.id, { rotation: selected.rotation + 15 })}>+15°</button>
          </div>
        </div>
        <details className="model-advanced">
          <summary>{english ? 'Precise adjustments' : '精确调整'}<span>XYZ · ° · {english ? 'Scale' : '缩放'}</span></summary>
          <div className="model-properties">
            {!visitorMode && <NameField value={selected.name} disabled={disabled} english={english}
              onCommit={(name) => onUpdate(selected.id, { name })} />}
            <fieldset className="model-position" disabled={disabled}>
              <legend>{english ? 'Position in metres' : '位置（米）'}</legend>
              <div className="model-position-fields">
                {(['X', 'Y', 'Z'] as const).map((axis, index) => <NumberField key={axis}
                  label={`${axis} (m)`} value={selected.position[index]!} disabled={disabled} english={english}
                  onCommit={(value) => {
                    const position = [...selected.position] as ModelPosition;
                    position[index] = value;
                    onUpdate(selected.id, { position });
                  }} />)}
              </div>
            </fieldset>
            <div className="model-transform-fields">
              <NumberField label={english ? 'Rotation (degrees)' : '水平旋转（度）'} value={selected.rotation} disabled={disabled} step={1} english={english}
                onCommit={(rotation) => onUpdate(selected.id, { rotation })} />
              <NumberField label={english ? 'Scale' : '统一缩放（倍）'} value={selected.scale} disabled={disabled} min={0.001} max={1000} step={0.1} english={english}
                onCommit={(scale) => onUpdate(selected.id, { scale })} />
            </div>
            <p className="model-property-hint">{english ? 'Press Enter to apply. Y controls height; scale 1 keeps the original size.' : '按 Enter 应用。Y 控制高度；1 倍保留模型原始尺寸。'}</p>
            {!visitorMode && <button type="button" className="model-button model-button--danger" disabled={disabled}
              onClick={() => void removeSelected()}>{english ? 'Remove model' : '删除模型'}</button>}
          </div>
        </details>
      </div>}

      {visitorMode && <p className="model-visitor-notice">{teamScene ? (english ? 'Local draft only. Reloading resets your changes and leaves the Team VR untouched.' : '仅本地试摆，刷新会重置修改，不会改动团队 VR。') : english ? 'Changes are temporary. Switching spaces or reloading restores the published layout.' : '临时布置仅在本页生效。切换展厅或刷新将恢复原有布置。'}</p>}
      {!visitorMode && <details className="model-import-tools"><summary>{english ? 'Import models' : '导入模型'}</summary>
        <div className="model-import">
          <input ref={importInput} className="model-file-input" type="file" accept=".glb,model/gltf-binary"
            aria-label={english ? 'Choose a GLB file' : '选择 GLB 模型文件'} disabled={disabled}
            onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) void importFile(file); }} />
          <button type="button" className="model-button model-button--secondary" disabled={disabled}
            onClick={() => importInput.current?.click()}>{state.busy || pending ? (english ? 'Processing…' : '正在处理…') : (english ? 'Choose a GLB file' : '选择 GLB 文件')}</button>
          <p>{english ? 'Embedded textures · Up to 100 MB per file' : '内含纹理的 GLB 文件 · 单个不超过 100 MB'}</p>
          <p className="model-privacy">{english ? 'Imported files stay in this browser and are not uploaded to Realsee.' : '导入文件保存在此浏览器，不会上传到如视。'}</p>
        </div>
        <details className="model-project-library"><summary>{english ? 'Models in this project' : '项目中的模型'} <span>{projectModels.length}</span></summary>
          <p>{english ? 'Import another instance of a supplied model.' : '导入项目自带模型的另一实例。'}</p>
          <div className="model-project-list">{projectModels.map((model) => <button key={model.id} type="button"
            className="model-project-item" disabled={disabled} aria-label={english ? `Import ${model.name}` : `导入 ${model.name}`}
            onClick={() => void importProjectModel(model)}><span><strong>{model.name}</strong><small>{model.fileName}</small></span><span aria-hidden="true">＋</span></button>)}</div>
        </details>
      </details>}
    </>}

    {error && <p className="model-error" role="alert">{error}</p>}
    {!state.placingId && !visitorMode && <>
      {onSaveProject && <div className="model-save-project">
        <button type="button" className="model-button model-button--primary" disabled={disabled || state.storage === 'saving'}
          onClick={() => void saveProject()}>{projectSaving ? (english ? 'Saving layout…' : '正在保存布局…') : (english ? 'Save layout to project' : '保存布局到项目')}</button>
        <p>{english ? 'Saves the three project models as the default layout. Extra imports remain browser drafts. Publishing is a separate step.' : '将三个项目模型保存为默认布置。额外导入的模型仅为浏览器草稿；发布需另行执行。'}</p>
      </div>}
      <footer className="model-panel-footer"><span className={`model-storage model-storage--${state.storage}`} role="status">{storageText}</span></footer>
    </>}
  </section>;
}

export default ModelPanel;
