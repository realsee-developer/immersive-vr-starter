import type { SourceTag } from "./source-types";
import { prefersReducedMotion, transitionDuration } from "./motion";
import type { SharedTourState } from "./tour-data.ts";
import { Box3, Vector3 } from "three";
import { MeasurePlugin } from "@realsee/dnalogel/libs/MeasurePlugin";
import { PanoTagPlugin } from "@realsee/dnalogel/libs/PanoTagPlugin";
import type { Tags } from "@realsee/dnalogel/libs/PanoTagPlugin";
import { Five, parseWork, type LooseWork, type State } from "@realsee/five";

export type RawWork = Omit<LooseWork, "observers" | "panorama"> & {
  resource_code: string;
  picture_url: string;
  base_url: string;
  observers: {
    index: number;
    floor_index: number;
    active?: boolean;
    position: number[];
  }[];
  panorama: {
    list: { index: number; hash?: string; front?: string }[];
    pattern?: { front: string };
  };
};

/** Matches Muse's ownership pattern: one canvas, ResizeObserver and state
 * subscription; dispose waits for the SDK's non-abortable load to settle. */
export function createViewer(
  container: HTMLElement,
  work: RawWork,
  initial: SharedTourState,
  onState: (state: State) => void,
  onError: (error: Error) => void,
  onTag: (sceneId: string) => void,
  onInteraction: () => void,
) {
  const five = new Five({
    panorama: {
      minFov: 40,
      maxFov: 120,
      minLatitude: -Math.PI / 4,
      maxLatitude: Math.PI / 4,
      adjustPanoCircleMeshPositionBasedOnModel: true,
    },
    floorplan: { minLatitude: 0, maxLatitude: Math.PI / 2, defaultFov: 80 },
    imageOptions: { size: 512, format: "jpg" },
    textureOptions: { format: "jpg", autoResize: true },
    backgroundColor: 0x081c40,
    onlyRenderIfNeeds: true,
    poweredByRealsee: false,
    webgl2: true,
  });
  let disposed = false;
  let measure: ReturnType<typeof MeasurePlugin> | undefined;
  let tags: ReturnType<typeof PanoTagPlugin> | undefined;
  container.style.position = "absolute";
  container.style.background = "transparent";
  five.appendTo(container);
  const removeState = five.on("state.change", () => {
    if (!disposed) onState(five.state);
  });
  const removeError = five.on("error", (error) => {
    if (!disposed) onError(error);
  });
  const resize = new ResizeObserver(() => {
    if (!disposed) five.refresh();
  });
  resize.observe(container);
  const { shownFloorIndex, offset, ...initialPose } = initial;
  const ready = five.load(parseWork(work, { workCode: work.resource_code }), {
    ...initialPose,
    ...(offset ? { offset: new Vector3(offset.x, offset.y, offset.z) } : {}),
    workCode: work.resource_code,
  }).then(() => {
    if (shownFloorIndex !== undefined && ["Topview", "Floorplan"].includes(five.state.mode)) {
      const floor = work.observers.some(o => o.floor_index === shownFloorIndex) ? shownFloorIndex : -1;
      five.model.parameter.set("shownFloorIndex", floor);
      five.refresh();
    }
  });
  return {
    five,
    ready,
    async focusState(state: Partial<State>) {
      if (state.panoIndex === undefined) return;
      if (five.state.mode !== "Panorama")
        await five.changeMode("Panorama", state, prefersReducedMotion() ? 0 : undefined);
      else if (five.state.panoIndex === state.panoIndex) await five.updateCamera(state, transitionDuration(500));
      else
        await five.moveToPano(state.panoIndex, {
          duration: transitionDuration(500),
          longitude: state.longitude,
          latitude: state.latitude,
          fov: state.fov,
        });
    },
    async loadTags(data: Tags) {
      await ready;
      if (disposed) return;
      if (!tags) {
        tags = PanoTagPlugin(five, { containerZIndex: 2 });
        tags.appendTo(container);
        tags.hooks.on("click", ({ tag: sourceTag, target }) => {
          const tag = sourceTag as SourceTag;
          onInteraction();
          if (tag.contentType === "PanoLink" && tag.data.initialState) {
            void this.focusState(tag.data.initialState).catch(onError);
            return;
          }
          if (tag.contentType === "Text" && target === "TagPoint" && tag.id !== undefined) {
            const state = tag.state as { unfolded?: boolean } | undefined;
            tags?.changeUnfoldedById(tag.id, !state?.unfolded);
            return;
          }
          if (target !== "TagPoint" || tag.contentType === "Panorama" || tag.contentType === "Link") {
            if (tag.id) onTag(String(tag.id));
          }
        });
      }
      const normalized = structuredClone(data) as Omit<Tags, "tagList"> & { tagList: SourceTag[] };
      normalized.globalConfig = {
        ...normalized.globalConfig,
        initialState: { unfolded: false },
        unfoldedConfig: { autoUnfold: { enable: false } },
        renderType: "Mesh",
        visibleConfig: {
          ...normalized.globalConfig?.visibleConfig,
          visibleFiveMode: (tag) => tag.fiveState?.mode ?? "Panorama",
        },
        popoverConfig: { enabled: true, beforeOpen: () => matchMedia("(min-width: 761px)").matches, viewMoreText: "View more" },
      };
      normalized.contentTypeConfig = {
        ...normalized.contentTypeConfig,
        "2DPoint-Text": { popoverConfig: { enabled: false }, unfoldedConfig: { autoUnfold: { enable: false } } },
        "2DPoint-Panorama": { popoverConfig: { enabled: false }, unfoldedConfig: { keep: "folded" } },
      };
      normalized.tagList = normalized.tagList
        .filter((tag) => tag.enabled !== false)
        .map((tag) => {
          if (tag.contentType === "Panorama") {
            tag.data.mediaData?.forEach((media: { url?: string }) => {
              if (!media.url) return;
              const url = new URL(media.url);
              url.searchParams.set("id", String(tag.id));
              media.url = url.href;
            });
          } else {
            delete tag.enu_position;
          }
          return ({
          ...tag,
          style: {
            ...tag.style,
            point: { ...tag.style?.point, ...(tag.extraData as { style?: { point?: object } } | undefined)?.style?.point },
          },
        });
        });
      await tags.load(normalized);
    },
    fitFloor(floor: number) {
      const points = work.observers.filter(o => (floor === -1 || o.floor_index === floor) && o.active !== false).map(o => new Vector3(...o.position as [number, number, number]));
      if (!points.length) return;
      const bounds = new Box3().setFromPoints(points);
      const center = bounds.getCenter(new Vector3());
      const size = bounds.getSize(new Vector3());
      const aspect = container.clientWidth / container.clientHeight;
      const distance = Math.max(size.z, size.x / aspect, 8) / (2 * Math.tan(Math.PI / 6)) * 1.35;
      five.setState({ offset: center, distance, longitude: 0, latitude: Math.PI / 2, fov: 60 });
    },
    startMeasure(unit: "m" | "ft", onEnd: () => void) {
      measure ??= MeasurePlugin(five, { unit });
      measure.setUnit(unit);
      measure.off("measureEnd");
      measure.on("measureEnd", () => onEnd());
      measure.measure();
    },
    updateMeasureUnit(unit: "m" | "ft") { measure?.setUnit(unit); },
    finishMeasure() {
      measure?.endMeasure();
    },
    undoMeasure() {
      measure?.undo();
    },
    clearMeasures() {
      measure?.clear();
    },
    closeMeasure() {
      measure?.endMeasure();
      measure?.dispose();
      measure = undefined;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      measure?.dispose();
      tags?.dispose();
      resize.disconnect();
      removeState();
      removeError();
      five.getElement()?.remove();
      void ready
        .catch(() => {})
        .finally(() => {
          five.pause();
          five.dispose();
        });
    },
  };
}
