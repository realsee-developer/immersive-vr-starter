import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
export function SceneGallery({ children, label, lang, active, header }: { children: ReactNode; label: string; lang: string; active: string; header?: ReactNode }) {
  const viewport = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ x: number; scroll: number; dragged: boolean } | null>(null);
  const [edges, setEdges] = useState({ start: true, end: false });
  const update = () => {
    const el = viewport.current;
    if (el) setEdges({ start: el.scrollLeft < 2, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 2 });
  };
  useEffect(() => {
    const el = viewport.current!;
    const wheel = (event: WheelEvent) => {
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (!delta) return;
      event.preventDefault();
      el.scrollLeft += delta * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? el.clientWidth : 1);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    const resize = new ResizeObserver(update); resize.observe(el); update();
    return () => { el.removeEventListener('wheel', wheel); resize.disconnect(); };
  }, []);
  useEffect(() => {
    const el = viewport.current;
    const current = el?.querySelector<HTMLButtonElement>('button.current');
    if (el && current) el.scrollTo({ left: Math.max(0, current.offsetLeft - (el.clientWidth - current.clientWidth) / 2), behavior: 'smooth' });
  }, [active]);
  const move = (direction: number) => viewport.current?.scrollBy({ left: direction * viewport.current.clientWidth * .75, behavior: 'smooth' });
  return <div className={`gallery-shell${header ? " has-tour" : ""}`}>
    {header}
    <button className="gallery-arrow gallery-back" disabled={edges.start} aria-label={lang === 'en' ? 'Scroll highlights left' : '向左滚动精选'} onClick={() => move(-1)}><ChevronLeft size={24}/></button>
    <div ref={viewport} className="scene-gallery" aria-label={label} tabIndex={0} onScroll={update}
      onKeyDown={e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); move(e.key === 'ArrowLeft' ? -1 : 1); } }}
      onPointerDown={e => { if (e.pointerType === 'mouse' && e.button === 0) gesture.current = { x: e.clientX, scroll: e.currentTarget.scrollLeft, dragged: false }; }}
      onPointerMove={e => { const g = gesture.current; if (!g || !e.buttons) return; if (Math.abs(e.clientX - g.x) > 6) { g.dragged = true; e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.scrollLeft = g.scroll - (e.clientX - g.x); } }}
      onPointerUp={() => { if (gesture.current && !gesture.current.dragged) gesture.current = null; }}
      onPointerCancel={() => { gesture.current = null; }}
      onClickCapture={e => { if (gesture.current?.dragged) { e.preventDefault(); e.stopPropagation(); } gesture.current = null; }}>
      {children}
    </div>
    <button className="gallery-arrow gallery-forward" disabled={edges.end} aria-label={lang === 'en' ? 'Scroll highlights right' : '向右滚动精选'} onClick={() => move(1)}><ChevronRight size={24}/></button>
  </div>;
}
