import * as THREE from 'three';
import { t, roomName, roomDesc, zoneName } from './i18n.ts';
import type { Room } from './types.ts';
import type { SpherePano } from './pano.ts';
import { localScan } from './scan.ts';
import { element } from './dom.ts';
const ZONES = ['室外', '一层', '二层'];
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
};

/** HTML hotspots pinned to 3D positions. */
export class Hotspots {
  items;
  _p;

  constructor(container: HTMLElement, rooms: Room[], onSelect: (id: string) => void) {
    this.items = rooms.map((room) => {
      const btn = el('button', 'hotspot', '<span class="hotspot__ring"></span><span class="hotspot__dot"></span><span class="hotspot__label"></span>');
      btn.dataset.zone = room.zone;
      btn.addEventListener('click', () => onSelect(room.id));
      container.appendChild(btn);
      return { room, btn, v: new THREE.Vector3(...room.hotspot) };
    });
    this._p = new THREE.Vector3();
    this.relabel();
  }
  /** Room names in the current language. */
  relabel() {
    for (const { room, btn } of this.items) {
      element('.hotspot__label', btn).textContent = roomName(room);
      btn.setAttribute('aria-label', t('room.view', { name: roomName(room) }));
    }
  }
  setActive(id: string | null) {
    for (const it of this.items) it.btn.classList.toggle('is-active', it.room.id === id);
  }
  /** Hide the hotspots of rooms for which `test(room)` is false (storey filter). */
  setVisible(test: (room: Room) => boolean) {
    for (const it of this.items) it.btn.classList.toggle('is-off', !test(it.room));
  }

  update(camera: THREE.Camera, clipY: number, width: number, height: number) {
    for (const it of this.items) {
      const p = this._p.copy(it.v).project(camera);
      const hiddenByClip = it.v.y > clipY - 0.2;
      const visible = p.z < 1 && Math.abs(p.x) < 1.1 && Math.abs(p.y) < 1.1 && !hiddenByClip;
      it.btn.classList.toggle('is-hidden', !visible);
      if (!visible) continue;
      const x = (p.x * 0.5 + 0.5) * width;
      const y = (-p.y * 0.5 + 0.5) * height;
      const d = camera.position.distanceTo(it.v);
      const s = THREE.MathUtils.clamp(9 / d, 0.55, 1.15);
      it.btn.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${s.toFixed(3)})`;
      it.btn.style.zIndex = String(1000 - Math.round(d * 10));
    }
  }
}

/** Left-hand navigation listing every room with its photo. */
export class Sidebar {
  root;
  list;
  links;
  zones: HTMLHeadingElement[];
  rooms;

  constructor(root: HTMLElement, rooms: Room[], onSelect: (id: string) => void) {
    this.root = root;
    const list = element('.sidebar__list', root);
    this.list = list;
    this.links = new Map<string, HTMLButtonElement>();
    this.zones = [];
    this.rooms = rooms;
    for (const zone of localScan ? new Set(rooms.map(r => r.zone)) : ZONES) {
      const group = rooms.filter((r) => r.zone === zone);
      if (!group.length) continue;
      const h = el('h3', 'sidebar__zone');
      h.dataset.zone = zone;
      list.appendChild(h);
      this.zones.push(h);
      const ul = el('ul', 'sidebar__rooms');
      for (const room of group) {
        const li = el('li');
        const a = el('button', 'room-link', `
          <img class="room-link__thumb" alt="" />
          <span class="room-link__name"></span>`);
        const thumb = element<HTMLImageElement>('.room-link__thumb', a);
        if (room.thumb) thumb.src = room.thumb;
        else thumb.remove();
        a.addEventListener('click', () => onSelect(room.id));
        li.appendChild(a);
        ul.appendChild(li);
        this.links.set(room.id, a);
      }
      list.appendChild(ul);
    }
    this.relabel();
    this._scrollbar();
  }
  /** Zone headings and room names in the current language. */
  relabel() {
    for (const h of this.zones) h.textContent = zoneName(h.dataset.zone ?? '');
    for (const room of this.rooms) element('.room-link__name', this.links.get(room.id)).textContent = roomName(room);
  }
  /** A thin white scrollbar on the panel's right edge (the native one is hidden). */
  _scrollbar() {
    const list = this.list;
    const track = el('div', 'sidebar__scroll');
    const thumb = el('div', 'sidebar__thumb');
    track.setAttribute('aria-hidden', 'true');
    track.appendChild(thumb);
    this.root.appendChild(track);
    const MIN = 28;
    const layout = () => {
      const view = list.clientHeight;
      const full = list.scrollHeight;
      track.hidden = full <= view + 1;
      if (track.hidden) return;
      track.style.top = `${list.offsetTop + 6}px`;
      const h = track.clientHeight;
      const th = Math.max(MIN, (h * view) / full);
      thumb.style.height = `${th}px`;
      thumb.style.top = `${((h - th) * list.scrollTop) / (full - view)}px`;
    };
    list.addEventListener('scroll', layout, { passive: true });
    new ResizeObserver(layout).observe(list);
    // Drag the thumb; click the track to jump there.
    let drag: { y: number; top: number } | null = null;
    thumb.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      thumb.setPointerCapture(e.pointerId);
      drag = { y: e.clientY, top: list.scrollTop };
      track.classList.add('is-dragging');
    });
    thumb.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const h = track.clientHeight - thumb.offsetHeight;
      const range = list.scrollHeight - list.clientHeight;
      list.scrollTop = drag.top + ((e.clientY - drag.y) * range) / Math.max(1, h);
    });
    const end = () => {
      drag = null;
      track.classList.remove('is-dragging');
    };
    thumb.addEventListener('pointerup', end);
    thumb.addEventListener('pointercancel', end);
    track.addEventListener('pointerdown', (e) => {
      if (e.target !== track) return;
      const r = track.getBoundingClientRect();
      const f = (e.clientY - r.top) / r.height;
      list.scrollTo({ top: f * (list.scrollHeight - list.clientHeight), behavior: 'smooth' });
    });
    layout();
  }

  setActive(id: string | null) {
    for (const [rid, a] of this.links) {
      a.classList.toggle('is-active', rid === id);
      if (rid === id) a.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  toggle(open = !this.root.classList.contains('is-open')) {
    this.root.classList.toggle('is-open', open);
    document.body.classList.toggle('sidebar-open', open);
    document.querySelector('.js-menu')?.setAttribute('aria-expanded', String(open));
  }
}

/** Card with the room's sphere panorama (drag to turn, wheel / pinch to zoom) and text. */
export class Popup {
  root;
  pano;
  zone;
  title;
  desc;
  current: { room: Room; index: number; total: number } | null = null;

  constructor(root: HTMLElement, { onClose, onPrev, onNext, pano }: { onClose: () => void; onPrev: () => void; onNext: () => void; pano: SpherePano }) {
    this.root = root;
    this.pano = pano;
    this.zone = element('.popup__zone', root);
    this.title = element('.popup__title', root);
    this.desc = element('.popup__desc', root);
    element('.js-close', root).addEventListener('click', onClose);
    element('.js-prev', root).addEventListener('click', onPrev);
    element('.js-next', root).addEventListener('click', onNext);
  }

  show(room: Room, index: number, total: number) {
    element('.popup__pano', this.root).hidden = !room.photo;
    if (room.photo) this.pano.show(room);
    else this.pano.hide();
    this.current = { room, index, total };
    this.relabel();
    this.root.classList.add('is-open');
    this.root.setAttribute('aria-hidden', 'false');
  }

  /** The shown room's text in the current language. */
  relabel() {
    if (!this.current) return;
    const { room, index, total } = this.current;
    this.zone.textContent = `${zoneName(room.zone)} · ${String(index + 1).padStart(2, '0')} / ${total}`;
    this.title.textContent = roomName(room);
    this.desc.textContent = roomDesc(room);
  }
  hide() {
    this.pano.hide();
    this.root.classList.remove('is-open');
    this.root.setAttribute('aria-hidden', 'true');
  }
}
