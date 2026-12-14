import type { Scene } from './tour-config'
interface GuideEntry {
  id: string | number; pano_index: number; display_index: number; name: string;
  config?: { title?: string; description?: string }; picture_url?: string;
  data: { longitude: number; latitude: number; fov: number };
}
function isGuideEntry(value: unknown): value is GuideEntry {
  if (!value || typeof value !== 'object') return false
  const item = value as Partial<GuideEntry>
  return typeof item.pano_index === 'number' && typeof item.name === 'string' &&
    typeof item.display_index === 'number' && !!item.data &&
    ['longitude', 'latitude', 'fov'].every(key => typeof Reflect.get(item.data!, key) === 'number')
}
const identities: Record<number, string> = { 0: 'arrival', 258: 'guest-room', 233: 'upper-room', 349: 'suite', 111: 'gather', 583: 'dining', 58: 'pool', 46: 'terrace' }
export function scenesFromGuide(guide: { list: unknown[] } | undefined, observers: { index: number; active?: boolean }[]): Scene[] {
  const allowed = new Set(observers.filter(o => o.active !== false).map(o => o.index))
  return (guide?.list ?? []).filter(isGuideEntry).filter(item => allowed.has(item.pano_index))
    .sort((a, b) => a.display_index - b.display_index).map(item => {
      const name = item.config?.title || item.name
      const category = /Executive Lounge/i.test(name) ? 'lounge' : /Room|Suite/i.test(name) && !/Ballroom|Meeting|Boardroom|Function/i.test(name) ? 'rooms' : /Ballroom|Meeting|Boardroom|Function/i.test(name) ? 'events' : /Restaurant|Dining|Lobby Lounge/i.test(name) ? 'dining' : /Pool|Spa|Fitness|Terrace/i.test(name) ? 'relax' : 'key'
      return { id: identities[item.pano_index] ?? `source-${item.id}`, category, panoIndex: item.pano_index,
        title: { en: name, zh: name }, description: { en: item.config?.description || `Explore ${name} in 360°.`, zh: item.config?.description || `360° 探索 ${name}。` }, thumbnail: item.picture_url,
        initialState: { longitude: item.data.longitude, latitude: item.data.latitude, fov: item.data.fov } }
    })
}
export function safeSourceUrl(value: string | undefined): string | null {
  if (!value) return null
  try { const url = new URL(value); return ['https:', 'http:', 'mailto:', 'tel:'].includes(url.protocol) ? url.href : null } catch { return null }
}
export function reservationLinks(tags: unknown): { title: string; url: string }[] {
  if (!tags || typeof tags !== 'object' || !('tagList' in tags) || !Array.isArray(tags.tagList)) return []
  return (tags.tagList as unknown[]).flatMap(value => {
    if (!value || typeof value !== 'object') return []
    const tag = value as { enabled?: boolean; contentType?: string; data?: { title?: string; targetUrl?: string; action?: { url?: string } } }
    if (tag.enabled === false || tag.contentType !== 'Link' || !tag.data) return []
    const raw = tag.data.targetUrl || tag.data.action?.url
    const url = safeSourceUrl(typeof raw === 'string' ? raw : undefined)
    return url ? [{ title: typeof tag.data.title === 'string' ? tag.data.title : '', url }] : []
  })
}
