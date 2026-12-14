export type LocalText = { en: string; zh: string };
export type Scene = {
  id: string;
  title: LocalText;
  category: string;
  panoIndex: number;
  description: LocalText;
  thumbnail?: string;
  initialState?: { longitude: number; latitude: number; fov: number };
};
export const hotel = {
  name: "Hilton Cairo Nile Maadi",
  subtitle: "CAIRO NILE MAADI",
  officialUrl:
    "https://www.hilton.com/en/hotels/cainmhi-hilton-cairo-nile-maadi/",
  videoUrl: "https://www.youtube-nocookie.com/embed/RmhnleW0zKI",
  videoWatchUrl: "https://www.youtube.com/watch?v=RmhnleW0zKI",
  linkedinUrl: "https://www.linkedin.com/company/hilton-cairo-nile-maadi",
  address: "47-B Nile Corniche, Maadi, Cairo, Egypt",
  email: "cainm_reservations@hilton.com",
  phone: "+20 2 2122 7666",
  description: {
    en: "A new perspective on Cairo. Discover rooms, gathering spaces and moments by the Nile, from wherever you are.",
    zh: "换一个视角，发现开罗。在线探索尼罗河畔的客房、聚会空间与休闲时光。",
  },
  floors: ["G", "1", "2", "3", "8", "19", "21"],
};
export const categories = [
  {
    id: "key",
    icon: "building",
    title: { en: "Key Locations", zh: "主要空间" },
  },
  {
    id: "rooms",
    icon: "bed",
    title: { en: "Rooms & Suites", zh: "客房与套房" },
  },
  {
    id: "events",
    icon: "calendar",
    title: { en: "Meetings & Events", zh: "会议与活动" },
  },
  {
    id: "dining",
    icon: "coffee",
    title: { en: "Dining & Drinks", zh: "餐饮空间" },
  },
  {
    id: "lounge",
    icon: "coffee",
    title: { en: "Executive Lounge", zh: "行政酒廊" },
  },
  {
    id: "relax",
    icon: "waves",
    title: { en: "Pool, GYM & SPA", zh: "泳池、健身与水疗" },
  },
] as const;
// Descriptive labels were checked against the public panorama images. These are
// template labels, not claims about official room names or hotel inventory.
export const scenes: Scene[] = [
  {
    id: "arrival",
    category: "key",
    panoIndex: 0,
    title: { en: "Welcome to Hilton", zh: "抵达 Hilton" },
    description: {
      en: "Your journey begins at the hotel entrance. Drag to look around, then follow the markers to explore.",
      zh: "从酒店入口开始探索。拖动环顾四周，点击地面标记继续漫游。",
    },
  },
  {
    id: "guest-room",
    category: "rooms",
    panoIndex: 436,
    title: { en: "A place to unwind", zh: "舒适客房" },
    description: {
      en: "Step inside a guest room and take a closer look at the space, furnishings and details.",
      zh: "走进真实客房，查看空间布局、陈设与细节。",
    },
  },
  {
    id: "upper-room",
    category: "rooms",
    panoIndex: 315,
    title: { en: "Stay above the city", zh: "高层客房" },
    description: {
      en: "Explore a room on level 19, with generous windows and a comfortable sitting area.",
      zh: "探索 19 层的客房、宽敞窗景与休息区域。",
    },
  },
  {
    id: "suite",
    category: "rooms",
    panoIndex: 360,
    title: { en: "Room to slow down", zh: "高层休息空间" },
    description: {
      en: "Discover the seating area on level 21, then continue through the surrounding spaces.",
      zh: "查看 21 层的休息区域，继续探索周围空间。",
    },
  },
  {
    id: "gather",
    category: "events",
    panoIndex: 99,
    title: { en: "Gather beautifully", zh: "宴会空间" },
    description: {
      en: "Walk through a banquet setup on level 1 and explore the event space in 360°.",
      zh: "进入 1 层的宴会布置空间，360° 查看场地。",
    },
  },
  {
    id: "dining",
    category: "dining",
    panoIndex: 482,
    title: { en: "A taste of Cairo", zh: "用餐空间" },
    description: {
      en: "Take a seat in the dining space on level 2 and discover its warm, intimate setting.",
      zh: "探索 2 层温暖、雅致的用餐环境。",
    },
  },
  {
    id: "pool",
    category: "relax",
    panoIndex: 60,
    title: { en: "Days by the pool", zh: "泳池时光" },
    description: {
      en: "Explore the outdoor pool, sun loungers and the open-air spaces around the hotel.",
      zh: "探索户外泳池、躺椅与酒店周围的露天空间。",
    },
  },
  {
    id: "terrace",
    category: "relax",
    panoIndex: 386,
    title: { en: "The Nile, from above", zh: "高处的尼罗河" },
    description: {
      en: "Step onto the balcony on level 21 for a new perspective on the river and the city.",
      zh: "走上 21 层阳台，从高处欣赏河流与城市。",
    },
  },
];

export const chapters = [
  {
    sceneId: "terrace",
    label: { en: "River views", zh: "河景" },
    title: { en: "A little perspective.", zh: "换个角度，看世界。" },
    caption: {
      en: "The Nile has a way of putting things in perspective.",
      zh: "从高处看尼罗河，让视野再宽一点。",
    },
  },
  {
    sceneId: "pool",
    label: { en: "Poolside", zh: "泳池" },
    title: { en: "Take the slow lane.", zh: "让时间，慢下来。" },
    caption: {
      en: "Room for a little doing nothing.",
      zh: "留一点时间，什么也不做。",
    },
  },
  {
    sceneId: "guest-room",
    label: { en: "Your room", zh: "客房" },
    title: { en: "Make yourself at home.", zh: "找到你的自在。" },
    caption: {
      en: "Get to know your own little corner of Cairo.",
      zh: "看看开罗里，属于你的那一角。",
    },
  },
];
