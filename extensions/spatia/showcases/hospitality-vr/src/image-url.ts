/** Realsee image CDN adapter. Only display images are transformed, never signed Work data. */
export function imageUrl(value: string | undefined | null, width = 360, quality = 75) {
  if (!value) return "";
  let url;
  try { url = new URL(value); } catch { return value; }
  const mappings: Record<string, string> = {
    "global-public.realsee-cdn.com": "global-image-1.realsee-cdn.com",
    "vrlab-public.ljcdn.com": "vr-image-1.realsee-cdn.cn",
    "vrlab-static.ljcdn.com": "vr-image-1.realsee-cdn.cn",
    "vr-public.realsee-cdn.cn": "vr-image-1.realsee-cdn.cn",
  };
  const imageHost = /^(global-image-[1-4]\.realsee-cdn\.com|vr-image-[1-4]\.realsee-cdn\.cn|vrlab-image[1-4]\.ljcdn\.com)$/.test(url.hostname);
  if (!mappings[url.hostname] && !imageHost) return value;
  if (!/\.(jpe?g|png)$/i.test(url.pathname)) return value;
  url.hostname = mappings[url.hostname] || url.hostname;
  url.protocol = "https:";
  const parameters = url.search.slice(1).split("&").filter(item => item && !/^(imageMogr2|imageView2)(\/|=|$)/.test(item));
  parameters.push(`imageMogr2/thumbnail/${Math.round(width)}x/quality/${Math.round(quality)}`);
  url.search = parameters.join("&");
  return url.href;
}
