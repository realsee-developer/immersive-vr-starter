import { localScan } from './scan.ts';
import type { Room } from './types.ts';

type Language = 'zh' | 'en';
// Chinese / English UI text.
// Language: ?lang=en|zh, else the last choice (localStorage), else English.
// index.html carries the English text so nothing switches on first paint.
// Static markup is tagged in index.html:
//   data-i18n        textContent        data-i18n-html   innerHTML
//   data-i18n-title  title              data-i18n-aria   aria-label
// Room names and descriptions come from rooms.json (name / name_en, desc / desc_en).
const DICT: Record<Language, Record<string, string>> = {
  zh: {
    'doc.title': '庭院 · 点云',
    'brand.title': '庭院 <span>Courtyard</span>',
    'brand.sub': '一座宅院的三维扫描 · 49 个测站',
    'nav': '空间导航',
    'look': '点云效果',
    'look.1': '效果 1：实心点',
    'look.2': '效果 2：透明点',
    'walls': '墙线',
    'walls.aria': '显示墙线轮廓',
    'measure': '测量',
    'measure.aria': '测量长度和面积',
    'reset': '全局点云',
    'reset.aria': '全局点云视角',
    'sound.mute': '静音',
    'sound.rhythm': '律动',
    'sound.wave': '波动',
    'sound.aria': '声音：{name}，点击切换',
    'lang.btn': 'EN',
    'lang.title': 'English',
    'lang.aria': 'Switch to English',
    'storeys': '楼层',
    'storey.all': '全部',
    'storey.all.title': '全部楼层',
    'storey.2.title': '只看二层',
    'storey.1.title': '只看一层（含室外）',
    'pano.aria': '全景图：拖拽旋转，滚轮或双指缩放，与点云同步',
    'pano.drag': '拖拽旋转 · 滚轮 / 双指缩放',
    'prev': '‹ 上一个',
    'prev.aria': '上一个空间',
    'next': '下一个 ›',
    'next.aria': '下一个空间',
    'close.aria': '关闭，回到全局点云',
    'm.type': '测量类型',
    'm.length': '长度',
    'm.area': '面积',
    'm.closeLoop': '闭合',
    'm.undo': '撤销',
    'm.clear': '清除',
    'm.exit': '退出测量',
    'm.length0': '点击点云，选择起点',
    'm.length1': '点击选择终点',
    'm.area0': '依次点击点云，勾画区域',
    'm.area1': '继续点击，至少 3 个点',
    'm.area3': '点击起点、按回车或「闭合」完成',
    'm.miss': '这里没有点，换个位置试试',
    'hint': '拖拽旋转 · 右键或 Shift 拖拽平移 · 滚轮缩放 · 点击圆点进入空间',
    'intro.title': '庭院',
    'intro.lead': '庭院中的一棵树，和围绕它的屋子。',
    'intro.enter': '进入（开启声音）',
    'intro.muted': '静音进入',
    'points': '{n} 万个点',
    'loadFailed': '加载失败，请刷新重试',
    'room.view': '查看 {name}',
    'zone.室外': '室外',
    'zone.一层': '一层',
    'zone.二层': '二层',
  },
  en: {
    'doc.title': 'Courtyard · Point Cloud',
    'brand.title': 'Courtyard',
    'brand.sub': '3D scan of a house · 49 stations',
    'nav': 'Places',
    'look': 'Point style',
    'look.1': 'Look 1: solid dots',
    'look.2': 'Look 2: see-through dots',
    'walls': 'Walls',
    'walls.aria': 'Show wall outlines',
    'measure': 'Measure',
    'measure.aria': 'Measure length and area',
    'reset': 'Overview',
    'reset.aria': 'Whole point cloud view',
    'sound.mute': 'Mute',
    'sound.rhythm': 'Rhythm',
    'sound.wave': 'Wave',
    'sound.aria': 'Sound: {name}, click to switch',
    'lang.btn': '中',
    'lang.title': '中文',
    'lang.aria': '切换到中文',
    'storeys': 'Storeys',
    'storey.all': 'All',
    'storey.all.title': 'All storeys',
    'storey.2.title': 'Level 2 only',
    'storey.1.title': 'Level 1 only (with outdoors)',
    'pano.aria': 'Panorama: drag to turn, scroll or pinch to zoom, synced with the point cloud',
    'pano.drag': 'Drag to turn · Scroll / pinch to zoom',
    'prev': '‹ Previous',
    'prev.aria': 'Previous place',
    'next': 'Next ›',
    'next.aria': 'Next place',
    'close.aria': 'Close and return to the whole point cloud',
    'm.type': 'Measure type',
    'm.length': 'Length',
    'm.area': 'Area',
    'm.closeLoop': 'Close shape',
    'm.undo': 'Undo',
    'm.clear': 'Clear',
    'm.exit': 'Exit measuring',
    'm.length0': 'Click the point cloud to set a start point',
    'm.length1': 'Click to set the end point',
    'm.area0': 'Click points on the cloud to outline an area',
    'm.area1': 'Keep clicking, at least 3 points',
    'm.area3': 'Click the first point, press Enter or “Close shape” to finish',
    'm.miss': 'No points here, try another spot',
    'hint': 'Drag to orbit · Right-drag or Shift-drag to pan · Scroll to zoom · Click a dot to enter a place',
    'intro.title': 'Courtyard',
    'intro.lead': 'A tree in a courtyard, and the house around it.',
    'intro.enter': 'Enter with sound',
    'intro.muted': 'Enter muted',
    'points': '{m} million points',
    'loadFailed': 'Failed to load. Please refresh.',
    'room.view': 'View {name}',
    'zone.室外': 'Outdoors',
    'zone.一层': 'Level 1',
    'zone.二层': 'Level 2',
  },
};
const KEY = 'courtyard.lang';
const pick = (v: unknown): Language | null => (v === 'en' || v === 'zh' ? v : null);
function initial() {
  const fromUrl = pick(new URLSearchParams(location.search).get('lang'));
  if (fromUrl) return fromUrl;
  try { return pick(localStorage.getItem(KEY)) ?? 'en'; } catch { return 'en'; }
}
let lang = initial();
const listeners = new Set<(lang: Language) => void>();
export const getLang = () => lang;
/** Text for `key`, with {name} style placeholders filled from `vars`. */
export function t(key: string, vars?: Record<string, string>) {
  const s = DICT[lang][key] ?? DICT.zh[key] ?? key;
  return vars ? s.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '') : s;
}
export const roomName = (room: Room) => (lang === 'en' && room.name_en) || room.name;
export const roomDesc = (room: Room) => (lang === 'en' && room.desc_en) || room.desc;
export const zoneName = (zone: string) => localScan
  ? localScan.floors.find(f => zone === 'level-' + f.id)?.name ?? (lang === 'zh' ? '测站' : 'Stations')
  : t(`zone.${zone}`);
/** Call `fn` after every language change. */
export function onLang(fn: (lang: Language) => void) {
  listeners.add(fn);
}
function applyDom() {
  const html = document.documentElement;
  html.lang = lang === 'en' ? 'en' : 'zh-CN';
  if (localScan) {
    const zh = lang === 'zh';
    const title = zh ? '我的点云' : 'My scan';
    const stats = zh ? `${localScan.scans} 个测站` : `${localScan.scans} stations`;
    DICT[lang]['doc.title'] = title + ' · E57';
    DICT[lang]['brand.title'] = title;
    DICT[lang]['brand.sub'] = stats;
    DICT[lang]['intro.title'] = 'E57';
    DICT[lang]['intro.lead'] = stats
      + (localScan.projected ? (zh ? ' · 全景投影着色（估算）' : ' · Projected panorama colours (estimated)') : '')
      + (localScan.neutral ? (zh ? ' · 缺色点以灰色显示' : ' · Uncoloured points shown in grey') : '');
    DICT[lang]['nav'] = zh ? '测站与区域' : 'Stations and areas';
    DICT[lang]['walls.aria'] = zh ? '显示估算墙线' : 'Show estimated wall outlines';
    if (!localScan.rooms.length) DICT[lang]['hint'] = zh ? '拖拽旋转 · 滚轮缩放' : 'Drag to orbit · Scroll to zoom';
  }
  document.title = t('doc.title');
  for (const n of document.querySelectorAll<HTMLElement>('[data-i18n]')) n.textContent = t(n.dataset.i18n!);
  for (const n of document.querySelectorAll<HTMLElement>('[data-i18n-html]')) n.innerHTML = t(n.dataset.i18nHtml!);
  for (const n of document.querySelectorAll<HTMLElement>('[data-i18n-title]')) n.title = t(n.dataset.i18nTitle!);
  for (const n of document.querySelectorAll<HTMLElement>('[data-i18n-aria]')) n.setAttribute('aria-label', t(n.dataset.i18nAria!));
}
export function setLang(next: Language) {
  lang = pick(next) ?? 'en';
  try { localStorage.setItem(KEY, lang); } catch { /* private mode */ }
  applyDom();
  for (const fn of listeners) fn(lang);
}
applyDom();
