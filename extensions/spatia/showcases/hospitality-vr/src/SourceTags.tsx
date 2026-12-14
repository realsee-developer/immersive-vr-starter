import { useState } from "react";
import { Tags as TagsIcon, ArrowUpRight } from "lucide-react";
import { Dialog } from "./ReferenceTools";
import type { SourceFeatures, SourceTag } from "./source-types";
import type { createViewer } from "./viewer";
import { safeSourceUrl } from "./source-data.ts";
import { PanoramaMedia } from "./PanoramaMedia";
import { imageUrl } from "./image-url.ts";
import { panoramaThumbnail } from "./tour-data.ts";
import type { RawWork } from "./viewer";
export function SourceTags({
  features,
  runtime,
  lang,
  selectedId,
  onSelect,
  onStop,
  work,
}: {
  features: SourceFeatures | null;
  runtime: ReturnType<typeof createViewer> | null;
  lang: string;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onStop: () => void;
  work: RawWork | null;
}) {
  const [list, setList] = useState(false);
  const [navigationError, setNavigationError] = useState(false);
  const tags = (
    features?.tags.state === "ready" ? features.tags.data.tagList ?? [] : []
  ).filter(tag => tag.enabled !== false) as SourceTag[];
  const selected = tags.find((tag) => String(tag.id) === selectedId);
  const say = (en: string, zh: string) => (lang === "en" ? en : zh);
  const url = selected
    ? safeSourceUrl(selected.data.targetUrl || selected.data.action?.url)
    : null;
  return (
    <>
      {runtime && (
        <button
          className="source-tags-toggle"
          onClick={() => {
            onStop();
            setList(true);
          }}
          aria-label={say("Source hotspot list", "源场景标签列表")}
        >
          <TagsIcon size={17} />
          {say("Hotspots", "热点")}
          <span>{tags.length}</span>
        </button>
      )}
      {list && (
        <Dialog
          title={say("Explore hotel hotspots", "酒店热点")}
          onClose={() => setList(false)}
        >
          <div className="source-tag-list">
            {tags.map((tag) => (
              <button
                key={tag.id}
                onClick={() => { void (async () => {
                  onStop();
                  setNavigationError(false);
                  setList(false);
                  if (tag.contentType === "PanoLink" && tag.data.initialState) {
                    try { await runtime?.focusState(tag.data.initialState); }
                    catch { onSelect(String(tag.id)); setNavigationError(true); }
                    return;
                  }
                  onSelect(String(tag.id));
                  const state = tag.fiveState;
                  if (state && Number.isInteger(state.panoIndex)) {
                    try { await runtime?.focusState(state); }
                    catch { setNavigationError(true); }
                  }
                })() }}
              >
                {(tag.data.mediaData?.[0] || (work && tag.data.initialState)) && (
                  <img className="source-tag-thumbnail" loading="lazy" alt="" src={imageUrl(safeSourceUrl(tag.data.mediaData?.[0]?.thumbnail || tag.data.mediaData?.[0]?.url || panoramaThumbnail(work!, tag.data.initialState!.panoIndex, 160)), 320) || undefined} />
                )}
                <span>{tag.data.title}</span>
                <small>
                  {tag.contentType === "PanoLink"
                    ? say("Room", "房型")
                    : tag.contentType === "Link"
                      ? say("Reservations", "预约")
                      : tag.contentType === "Panorama"
                        ? say("360° view", "360° 视图")
                        : say("Information", "信息")}
                </small>
              </button>
            ))}
          </div>
        </Dialog>
      )}
      {selected && (
        <Dialog
          title={selected.data.title || say("Hotel hotspot", "酒店热点")}
          fullscreen={selected.contentType === "Panorama"}
          size={selected.data.mediaData?.length ? "media" : "compact"}
          onClose={() => onSelect(null)}
        >
          {selected.data.description && <p>{selected.data.description}</p>}
          {navigationError && <p role="status">{say("This viewpoint could not open. The hotspot content is available below.", "该视点未能打开，仍可查看下方热点内容。")}</p>}
          {selected.contentType === "Panorama" &&
          selected.data.mediaData?.[0]?.url ? (
            <PanoramaMedia url={selected.data.mediaData[0].url} cube={selected.data.mediaData[0].cube} />
          ) : (
            selected.data.mediaData?.map((media, i) =>
              media.type === "Video" ? (
                <video
                  key={i}
                  controls
                  src={safeSourceUrl(media.url) ?? undefined}
                />
              ) : (
                <img
                  className="hotspot-media"
                  key={i}
                  src={imageUrl(safeSourceUrl(media.url), 1280, 80) || undefined}
                  loading="lazy"
                  decoding="async"
                  alt={selected.data.title}
                />
              ),
            )
          )}
          {selected.contentType === "PanoLink" &&
            selected.data.initialState && (
              <button
                className="solid-button"
                onClick={() => { void (async () => {
                  onStop();
                  const state = selected.data.initialState!;
                  try { await runtime?.focusState(state); onSelect(null); }
                  catch { setNavigationError(true); }
                })() }}
              >
                {say("Explore this room", "探索此房型")}
                <ArrowUpRight size={17} />
              </button>
            )}
          {url && (
            <a
              className="solid-button"
              href={url}
              target="_blank"
              rel="noreferrer"
            >
              {selected.data.title}
              <ArrowUpRight size={17} />
            </a>
          )}
        </Dialog>
      )}
    </>
  );
}
