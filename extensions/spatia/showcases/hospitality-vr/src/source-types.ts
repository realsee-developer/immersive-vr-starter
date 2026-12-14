import type { Tags, Tag } from "@realsee/dnalogel/libs/PanoTagPlugin";
export type SourceTag = Tag & {
  data: {
    title?: string;
    description?: string;
    targetUrl?: string;
    action?: { type: string; url: string };
    initialState?: {
      panoIndex: number;
      longitude: number;
      latitude: number;
      fov: number;
    };
    mediaData?: { type: string; url: string; thumbnail?: string; cube?: { right: string; left: string; up: string; down: string; front: string; back: string } }[];
  };
};
type Feature<T> = { state: "ready"; data: T } | { state: "error" };
export type SourceFeatures = {
  resourceCode: string;
  guide: Feature<{ can_play: boolean; list: unknown[] }>;
  tags: Feature<Tags>;
  profile: Feature<{
    contact_info: { name: string; mobile: string; introduction: string };
  }>;
  floorplan: Feature<{ format_floorplan_url: string }>;
  rulers: Feature<{ list: unknown[] }>;
  videos: Feature<{ list: unknown[] }>;
  groups: Feature<{ list: unknown[] }>;
  introduction: Feature<{ introduction: string }>;
};
