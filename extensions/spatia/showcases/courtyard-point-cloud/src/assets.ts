// Where the point files, panoramas and audio are served from. They live on the
// CDN, not in the repository (see README.md, "Assets on the CDN").
//   CDN_BASE                   the CDN folder that holds data/, pano/ and audio/
//   VITE_COURTYARD_ASSET_BASE  build-time override, e.g. a staging CDN folder or
//                              "/assets/showcases/courtyard-point-cloud/" for a local public/ copy
const CDN_BASE = 'https://global-public.realsee-cdn.com/release/web/developer-realsee-ai/showcases/courtyard-point-cloud/v1/';
const base = import.meta.env.VITE_COURTYARD_ASSET_BASE || CDN_BASE;
export const ASSET_BASE = base.endsWith('/') ? base : `${base}/`;
/** URL of a file under the asset folder, e.g. asset('data/rooms.json'). */
export const asset = (path: string) => ASSET_BASE + path;
