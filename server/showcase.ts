import { unavailable } from './errors.ts';
import type { createGateway } from './gateway.ts';

const portal = 'https://developer.realsee.ai';
const operations = new Map([
  ['new-space-original', ['work']],
  ['new-space', ['work']],
  ['factory-equipment', ['work']],
  ['park-facilities', ['tour']],
  ['hospitality-vr', ['cover', 'tour', 'features']],
  ['spray-booth-layout', ['work']],
]);

export function supportsShowcase(slug: string, action: string) {
  return operations.get(slug)?.includes(action) === true;
}

// Create a fresh anonymous session against the same fixed public page that
// serves the original experience. No visitor cookies, Team tokens or redirects.
export async function publicCase(slug: string, action: string, transport = fetch) {
  if (!supportsShowcase(slug, action)) throw unavailable('work');
  const signal = AbortSignal.timeout(25_000);
  const page = portal + '/showcase/' + slug;
  const response = await transport(page, { signal, redirect: 'error' });
  await response.body?.cancel();
  const cookie = response.headers.getSetCookie().find(value => value.startsWith('csrf='))?.split(';')[0];
  if (!response.ok || !cookie) throw unavailable('work');
  const data = await transport(portal + '/api/showcase/' + slug + '/' + action, {
    method: 'POST', signal, redirect: 'error',
    headers: { origin: portal, referer: page, cookie, 'x-csrf-token': cookie.slice(5) },
  });
  if (!data.ok) throw unavailable('work');
  return data.json();
}

export async function teamCase(
  slug: string, action: string, code: string, gateway: ReturnType<typeof createGateway>,
) {
  if (!supportsShowcase(slug, action)) throw unavailable('work');
  if (action === 'features') {
    const paths = {
      guide: '/open/saas/v1/custom/observer/guide/list',
      tags: '/open/v5/custom/hot/list',
      profile: '/open/v3/view/contact/detail',
      floorplan: '/open/v3/floorplan/plugins',
      rulers: '/open/saas/v1/custom/ruler/list',
      videos: '/open/v3/panovideo/search',
      groups: '/open/saas/v1/vr/tag/group/list',
      introduction: '/open/v3/custom/vr/introduction',
    };
    const results = await Promise.all(Object.entries(paths).map(async ([name, path]) => {
      try {
        const data = await gateway.feature(code, path);
        return [name, { state: 'ready', data }];
      } catch { return [name, { state: 'error' }]; }
    }));
    return { resourceCode: code, ...Object.fromEntries(results) };
  }
  const work = await gateway.work(code);
  if (work.resource_code !== code || !Array.isArray(work.observers)) throw unavailable('work');
  if (slug === 'park-facilities') {
    const labels = await gateway.feature(code, '/open/v4/custom/hot/list').catch(() => null);
    return { work, labels };
  }
  return { work, initial: work.initial };
}
