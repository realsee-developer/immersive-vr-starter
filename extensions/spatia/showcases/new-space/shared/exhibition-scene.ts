export type GalleryLanguage = 'en' | 'zh'
export const exhibitionName = { en: 'Forms of Life', zh: '观察生命的形态' }
export const exhibitionType = { en: 'Virtual exhibition', zh: '虚拟布展' }

/** Public page names and their existing, fixed Work operations. */
export const exhibitionScenes = {
  original: {
    id: 'original',
    path: '/showcase/virtual-exhibition',
    slug: 'new-space-original',
    resourceCode: '1D4jqRjPBtBRdPt3xJ',
    layoutUrl: '/exhibition/original/layout.json',
    initialView: 'initial',
    label: { en: 'Original gallery', zh: '原展厅' },
    description: {
      en: 'See the two busts and the elephant across an open gallery, then compare their placement in an apartment.',
      zh: '在开阔的原展厅里观察两座半身像与大象，再切换到住宅，比较同一组展品的摆放。'
    }
  },
  current: {
    id: 'current',
    path: '/showcase/virtual-exhibition/apartment',
    slug: 'new-space',
    resourceCode: 'BD0gggXRLcjLWrF1oN',
    layoutUrl: '/exhibition/layout.json',
    initialView: { panoIndex: 0, longitude: 4.4318, latitude: 0.164, fov: 75 },
    label: { en: 'Apartment', zh: '住宅展厅' },
    description: {
      en: 'Explore the same exhibits in a home. The busts are further apart and the elephant is scaled down to fit.',
      zh: '同一组展品移入住宅后，两座半身像间距更大，大象按房间大小缩小了比例。'
    }
  },
} as const
export type ExhibitionId = keyof typeof exhibitionScenes
export type ExhibitionScene = (typeof exhibitionScenes)[ExhibitionId]

export function exhibitionForPath(pathname: string) {
  const path = pathname.replace(/\/$/u, '')
  return Object.values(exhibitionScenes).find(scene => path === scene.path || path === '/showcase/' + scene.slug)
}

export function exhibitionTitle(scene: ExhibitionScene, language: GalleryLanguage) {
  return `${exhibitionName[language]} · ${scene.label[language]} | ${exhibitionType[language]}`
}

export function exhibitionHref(scene: ExhibitionScene, language: GalleryLanguage, stop?: string | null) {
  const query = new URLSearchParams()
  if (language === 'zh') query.set('lang', language)
  if (stop) query.set('stop', stop)
  return scene.path + (query.size ? '?' + query.toString() : '')
}
