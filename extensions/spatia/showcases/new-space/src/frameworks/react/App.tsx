import { useEffect, useMemo, useRef, useState } from 'react';
import { teamScene } from '../../../../../src/lib/showcase-scene';
import { createTour, initialTourState, tourReadyStatus, type Tour } from '../../experience';
import { exhibitionForPath, exhibitionHref, exhibitionName, exhibitionScenes, exhibitionTitle, exhibitionType, type GalleryLanguage } from '../../../shared/exhibition-scene';
import { exhibitCatalog } from '../../exhibition';
import { ExhibitPanel } from './ExhibitPanel';
import { ModelPanel } from './ModelPanel';
import '../../gallery.css';

const notices = {
  loading: { en: 'This exhibit is still loading. Try again in a moment.', zh: '展品还在加载，请稍后再试。' },
  viewpoint: { en: 'No clear view is available. Try moving the exhibit into an open area.', zh: '没有无遮挡的视点，请把展品移至开阔处。' },
  navigation: { en: 'The view could not open. Select the exhibit again.', zh: '暂时无法打开视角，请重新选择展品。' },
  angle: { en: 'This is the clearest available angle. Rotate the exhibit to see another side.', zh: '已选择较清晰的视角。你可以旋转展品查看其他角度。' },
  tools: { en: 'The exhibit tools could not load. Reload to retry.', zh: '布展工具暂时无法加载，请刷新重试。' },
  view: { en: 'This view could not open. You can continue exploring.', zh: '暂时无法切换视角，仍可继续浏览。' },
  fullscreen: { en: 'Fullscreen is unavailable in this browser.', zh: '当前浏览器不支持全屏。' },
};

function GalleryIcon({ name }: { name: 'view' | 'expand' | 'collection' | 'guide' }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
    {name === 'view' && <><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 12 9 5 9-5M3 16l9 5 9-5" /></>}
    {name === 'expand' && <path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" />}
    {name === 'collection' && <><rect x="3" y="4" width="7" height="16" rx="1" /><rect x="14" y="4" width="7" height="10" rx="1" /><path d="M14 18h7" /></>}
    {name === 'guide' && <><path d="M4 19V5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0 0 4h12" /><path d="M9 7h5M9 11h5" /></>}
  </svg>;
}

export function App() {
  const local = import.meta.env.STARTER_CASE === 'gallery';
  const venue = local
    ? (new URLSearchParams(location.search).get('venue') === 'apartment' ? exhibitionScenes.current : exhibitionScenes.original)
    : exhibitionForPath(location.pathname) ?? exhibitionScenes.current;
  const host = useRef<HTMLDivElement>(null);
  const tour = useRef<Tour | null>(null);
  const [state, setState] = useState(initialTourState);
  const [language, setLanguage] = useState<GalleryLanguage>(new URLSearchParams(location.search).get('lang') === 'zh' ? 'zh' : 'en');
  const [collectionOpen, setCollectionOpen] = useState(false);
  const english = language === 'en';
  const notice = state.notice ? notices[state.notice][language] : '';
  const exhibitIndex = exhibitCatalog.findIndex((exhibit) => exhibit.id === state.exhibitId);
  const exhibit = exhibitCatalog[exhibitIndex];
  const linkedStop = useRef(new URLSearchParams(location.search).get('stop'));
  const ready = state.phase === 'ready' && !state.models.busy && state.models.storage !== 'loading';
  const available = useMemo(() => exhibitCatalog.filter(item =>
    state.models.items.some(model => model.id === item.id && model.placed)), [state.models.items]);
  const firstStop = available[0];
  const label = teamScene?.name ?? venue.label[language];
  const picker = '/?scene-picker=1' + (english ? '' : '&lang=zh');
  const title = teamScene ? `${exhibitionName[language]} · ${label}` : exhibitionTitle(venue, language);
  const description = teamScene
    ? (english ? 'Review the draft in your Team VR. Use Arrange to adjust or place exhibits. Changes stay local.'
      : '请检查试摆效果。可在「布置展厅」中调整展品或放置未就位的展品。修改仅在本地生效。')
    : venue.description[language];
  const missing = exhibitCatalog.length - state.models.items.length;
  const placement = !ready ? (english ? 'Preparing exhibits…' : '正在准备展品…')
    : (english ? `${available.length}/${exhibitCatalog.length} placed` : `已就位 ${available.length}/${exhibitCatalog.length}`)
      + (missing ? (english ? ` · ${missing} unavailable` : ` · ${missing} 件加载失败`) : '');
  const isPanorama = state.mode === 'Panorama';
  useEffect(() => {
    if (!host.current) return;
    const instance = createTour(host.current, setState, venue);
    tour.current = instance;
    return () => { instance.dispose(); tour.current = null; };
  }, [venue]);
  useEffect(() => {
    tour.current?.setExhibitLanguage(language);
    document.title = title;
    document.documentElement.lang = english ? 'en' : 'zh-CN';
    document.querySelector('meta[name="description"]')?.setAttribute('content', description);
  }, [description, title, english, language]);

  useEffect(() => {
    if (!ready) return;
    const id = linkedStop.current;
    linkedStop.current = null;
    if (id && !state.exhibitId && available.some(item => item.id === id)) {
      tour.current?.openExhibit(id);
      return;
    }
    const url = new URL(location.href);
    if (language === 'zh') url.searchParams.set('lang', 'zh');
    else url.searchParams.delete('lang');
    if (state.exhibitId) url.searchParams.set('stop', state.exhibitId);
    else url.searchParams.delete('stop');
    if (url.href !== location.href) history.replaceState(history.state, '', url);
  }, [language, ready, state.exhibitId, available]);

  function step(offset: number) {
    const index = available.findIndex(item => item.id === state.exhibitId);
    const next = available[(index + offset + available.length) % available.length];
    if (next) openExhibit(next.id);
  }

  function confirmSwitch(event: React.MouseEvent<HTMLElement>) {
    if (event.defaultPrevented || !state.models.canUndo || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.target instanceof Element && event.target.closest('a') &&
      !window.confirm(english ? 'Switching spaces will reset your temporary arrangement. Continue?' : '切换展厅将还原本页的临时布置，继续吗？')) event.preventDefault();
  }

  function openExhibit(id: string) {
    setCollectionOpen(false);
    tour.current?.openExhibit(id);
  }

  return <main className={`tour gallery${exhibit ? ' gallery--exhibit-open' : ''}${state.modelEditorOpen ? ' gallery--editing' : ''}`}
    aria-label={title} lang={english ? 'en' : 'zh-CN'}>
    <div ref={host} className="scene" role="region" aria-label={english ? 'VR scene' : '全景场景'}
      aria-busy={state.phase === 'loading'} tabIndex={0} aria-keyshortcuts="F" />
    <div className="gallery-vignette" aria-hidden="true" />
    <header className="gallery-header">
      <div className="gallery-identity">
        <span className="gallery-mark" aria-hidden="true"><svg viewBox="0 0 40 40" fill="none" stroke="currentColor" strokeWidth="1.2"><circle cx="20" cy="20" r="17" /><ellipse cx="20" cy="20" rx="8" ry="17" /><path d="M3 20h34M7 10c8 5 18 5 26 0M7 30c8-5 18-5 26 0" /></svg></span>
        <div><span className="gallery-overline">{exhibitionType[language]}</span><h1>{exhibitionName[language]}<span className="sr-only"> · {label}</span></h1></div>
      </div>
      <nav className="gallery-venues" aria-label={english ? 'Compare spaces' : '对比展厅'}
        onClick={confirmSwitch}>
        {teamScene ? <>
          <a href={english ? '/' : '/?lang=zh'}>{english ? 'Example' : '原展厅'}</a>
          <a href={picker}>{english ? 'Change VR' : '更换场景'}</a>
        </> : Object.values(exhibitionScenes).map(space => {
          const selected = space.id === venue.id;
          const url = new URL(exhibitionHref(space, language, state.exhibitId), location.origin);
          if (local) {
            url.pathname = '/';
            if (space.id === 'current') url.searchParams.set('venue', 'apartment');
          }
          return <a key={space.id} href={url.pathname + url.search}
            aria-current={selected ? 'page' : undefined}
            onClick={event => { if (selected) event.preventDefault(); }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {space.id === 'original' ? <path d="m2 8 10-5 10 5H2Zm3 3v7m5-7v7m4-7v7m5-7v7M3 21h18"/> : <path d="M2 11 12 3l10 8M5 9v12h5v-7h4v7h5V9"/>}
            </svg>
            {space.label[language]}
          </a>;
        })}
      </nav>
      <div className="gallery-header-actions">
        {state.projectGallery && <div className="gallery-mode-switch" role="group" aria-label={english ? 'Gallery mode' : '展厅模式'}>
          <button type="button" aria-pressed={!state.modelEditorOpen}
            onClick={() => { tour.current?.closeModels(); tour.current?.closeExhibit(); }}>
            {english ? 'Explore' : '浏览展览'}</button>
          <button type="button" aria-pressed={state.modelEditorOpen} disabled={!ready}
            onClick={() => { setCollectionOpen(false); tour.current?.closeExhibit(); tour.current?.showModels(); }}>
            {english ? 'Arrange' : '布置展厅'}</button>
        </div>}
        <div className="gallery-language" role="group" aria-label={english ? 'Language' : '语言'}>
          <button type="button" lang="zh-CN" aria-pressed={!english} onClick={() => setLanguage('zh')}>中文</button>
          <button type="button" lang="en" aria-pressed={english} onClick={() => setLanguage('en')}>EN</button>
        </div>
      </div>
    </header>

    {state.phase !== 'ready' && <div className="gallery-loading" role="status">
      <span className="gallery-loading-orbit" hidden={state.phase === 'error'} aria-hidden="true" />
      <span className="gallery-overline">{label}</span>
      <h2>{state.phase === 'error' ? (english ? 'The gallery could not open.' : '展厅暂时无法打开') : (english ? 'Entering the gallery' : '正在走进展厅')}</h2>
      <p>{state.phase === 'error'
        ? teamScene ? (english ? 'Check Team access and choose a scan with usable floor geometry.' : '请检查团队权限，并选择有可用地面几何的场景。')
          : (english ? 'Check your connection, then try again.' : '请检查网络连接后重试。')
        : description}</p>
      {teamScene && state.phase === 'error' && <a className="gallery-team-link" href={picker}>{english ? 'Choose another Team VR' : '选择其他团队场景'}</a>}
      {state.phase === 'error' && <button type="button" className="gallery-primary-button" onClick={() => tour.current?.retry()}>{english ? 'Try again' : '重新加载'}</button>}
    </div>}

    {!exhibit && notice && <div className="gallery-notice" role="alert"><span>{notice}</span><button type="button" aria-label={english ? 'Dismiss message' : '关闭提示'} onClick={() => tour.current?.dismissNotice()}>×</button></div>}

    {state.phase === 'ready' && <div className="gallery-bottom">
      {state.projectGallery ? <section className={`gallery-collection${collectionOpen ? ' gallery-collection--open' : ''}`} aria-label={english ? 'Exhibition guide' : '展览导览'}>
        {!state.exhibitId && <div className="gallery-context">
          <strong>{label}</strong>
          {teamScene && <div className="gallery-placement" role="status">{placement}</div>}
          <p>{description}</p>
          {local && !teamScene && <a className="gallery-team-link" href={picker}
            onClick={confirmSwitch}>{english ? 'Use my Team VR' : '迁移到我的团队 VR'} <span aria-hidden="true">→</span></a>}
        </div>}
        <div className="gallery-guide-controls">
          <button type="button" className="gallery-guide-button" disabled={!ready || !firstStop} onClick={() => { if (firstStop) openExhibit(firstStop.id); }}>
            <GalleryIcon name="guide" /><span>{english ? 'Start tour' : '精选导览'}</span></button>
          <button type="button" className="gallery-collection-toggle" aria-expanded={collectionOpen}
            aria-controls="gallery-collection-list" onClick={() => setCollectionOpen((open) => !open)}>
            <GalleryIcon name="collection" /><span>{english ? '3 stops' : '3 个展项'}</span>
            <span className="gallery-toggle-sign" aria-hidden="true">{collectionOpen ? '−' : '＋'}</span>
          </button>
        </div>
        {collectionOpen && <div id="gallery-collection-list">
          <p className="gallery-collection-note">{teamScene ? placement : english ? 'Two views of one reconstruction and an African elephant. Switch spaces to compare the same stop.' : '两座半身像使用同一复原模型。选择展项后切换展厅，可以对比同一件展品的布置。'}</p>
          <nav className="gallery-collection-list" aria-label={english ? 'Choose an exhibit' : '选择展项'}>
          {exhibitCatalog.map((item, index) => <button type="button" key={item.id}
            className={`gallery-exhibit-card gallery-exhibit-card--${index + 1}`}
            disabled={!ready || !state.models.items.some(model => model.id === item.id)} aria-pressed={state.exhibitId === item.id}
            onClick={() => {
              if (available.includes(item)) { openExhibit(item.id); return; }
              setCollectionOpen(false);
              tour.current?.showModels();
              tour.current?.selectModel(item.id);
            }}>
            <span className="gallery-exhibit-number">{String(index + 1).padStart(2, '0')}</span>
            <span className="gallery-exhibit-copy"><small>{teamScene && !available.includes(item) ? (english ? 'Not placed' : '待放置') : english ? item.categoryEn : item.category}</small><strong>{english ? item.titleEn : item.title}</strong></span>
          </button>)}
        </nav></div>}
      </section> : <p className="gallery-browse-hint">{english ? 'Drag to look around · Click the floor to move' : '拖动环顾四周 · 点击地面向前探索'}</p>}

      <div className="gallery-navigation">
        <p>{english ? 'Drag to look around · Select a numbered stop' : '拖动环顾 · 点击编号观看'}</p>
        <div className="gallery-navigation-buttons" role="group" aria-label={english ? 'Tour controls' : '漫游控制'}>
          <button type="button" className="gallery-view-button" disabled={!ready}
            aria-label={isPanorama ? (english ? 'Switch to Top view' : '切换到俯视展厅') : (english ? 'Switch to Panorama' : '切换到全景漫游')}
            onClick={() => void tour.current?.changeMode()}><GalleryIcon name="view" /><span>{isPanorama ? (english ? 'Top view' : '俯视展厅') : (english ? 'Panorama' : '返回漫游')}</span></button>
          <button type="button" className="gallery-icon-button" aria-label={english ? 'Toggle fullscreen' : '切换全屏'}
            onClick={() => void tour.current?.toggleFullscreen()}><GalleryIcon name="expand" /></button>
        </div>
        <a className="gallery-powered" href="https://developer.realsee.ai" target="_blank" rel="noreferrer">{english ? 'Powered by Realsee' : '如视提供技术支持'}</a>
      </div>
    </div>}

    <span className="sr-only" role="status" aria-live="polite">{tourReadyStatus(state, language)}</span>
    {exhibit && state.projectGallery && <ExhibitPanel key={exhibit.id} exhibit={exhibit} language={language} notice={notice}
      index={exhibitIndex} total={exhibitCatalog.length} onClose={() => tour.current?.closeExhibit()}
      onMove={ready && available.includes(exhibit)
        ? () => { tour.current?.showModels(); tour.current?.selectModel(exhibit.id); tour.current?.setModelTool('move'); } : undefined}
      onPrevious={() => step(-1)}
      onNext={() => step(1)} />}

    {state.modelEditorOpen && state.projectGallery && <ModelPanel state={state.models} ready={state.phase === 'ready'}
      overview={!isPanorama} onViewChange={() => void tour.current?.changeMode()}
      visitorMode language={language}
      onClose={() => tour.current?.closeModels()} onImport={async (file) => { await tour.current?.importModel(file); }}
      onSelect={(id) => tour.current?.selectModel(id)} onPlace={(id) => tour.current?.placeModel(id)}
      onCancelPlacement={() => tour.current?.cancelModelPlacement()} onUpdate={(id, patch) => tour.current?.updateModel(id, patch)}
      onToolChange={(tool) => tour.current?.setModelTool(tool)} onFloorSnapChange={(enabled) => tour.current?.setModelFloorSnap(enabled)}
      onUndo={() => tour.current?.undoModelChange()} onRedo={() => tour.current?.redoModelChange()}
      onRemove={async (id) => { await tour.current?.removeModel(id); }}
 />}


  </main>;
}
