import { teamScene } from '../../../src/lib/showcase-scene.ts';
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Menu,
  X,
  Play,
  Pause,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Building2,
  BedDouble,
  CalendarDays,
  Coffee,
  Waves,
  Maximize,
  Minimize,
  Share2,
  Info,
  ArrowUpRight,
  Layers,
  Home,
  Box,
  ChevronUp,
  Phone,
  Check,
  Globe,
  MousePointer2,
} from "lucide-react";
import type { State } from "@realsee/five";
import {
  categories,
  hotel as demoHotel,
  scenes as templateScenes,
  type LocalText,
  type Scene,
} from "./tour-config";
import type { createViewer, RawWork } from "./viewer";
import { panoramaThumbnail, initialTourState, compactTourState } from "./tour-data.ts";
import { imageUrl } from "./image-url.ts";
import "./style.css";
import "./hilton.css";
import "./mpskin.css";
import { scenesFromGuide } from "./source-data.ts";
import type { SourceFeatures } from "./source-types";
import { SourceTags } from "./SourceTags";
import { ReferenceTools, HospitalityLinks } from "./ReferenceTools";

import { requestShowcaseData } from "../../../src/lib/showcase-client";

import { prefersReducedMotion, transitionDuration } from "./motion";
import { SceneGallery } from "./SceneGallery";

type Runtime = ReturnType<typeof createViewer>;
const linkCode = "gL99yPDL";


const presentation = JSON.parse(document.getElementById("tour-presentation")?.textContent || "{}") as { pictureUrl?: string };

const icons = {
  building: Building2,
  bed: BedDouble,
  calendar: CalendarDays,
  coffee: Coffee,
  waves: Waves,
};

export default function App() {
  const [lang, setLang] = useState<"en" | "zh">(
    new URLSearchParams(location.search).get("lang") === "zh" ? "zh" : "en",
  );
  const t = (text: LocalText) => text[lang];
  const say = (en: string, zh: string) => (lang === "en" ? en : zh);
  const sayRef = useRef(say);
  sayRef.current = say;
  const [coverUrl, setCoverUrl] = useState(presentation.pictureUrl || "");
  const [coverLoaded, setCoverLoaded] = useState(false);
  const [work, setWork] = useState<RawWork | null>(null);
  const [sourceInitial, setSourceInitial] = useState<Partial<State> | null>(null);
  const [features, setFeatures] = useState<SourceFeatures | null>(null);
  const hotel = useMemo(() => {
    if (!teamScene) return demoHotel;
    const floors: string[] = [];
    for (const point of work?.observers ?? []) {
      if (Number.isInteger(point.floor_index) && point.floor_index >= 0 && point.floor_index < 256) {
        floors[point.floor_index] = String(point.floor_index + 1);
      }
    }
    return { name: teamScene.name, subtitle: teamScene.name, phone: "", floors,
      description: { en: teamScene.name, zh: teamScene.name } };
  }, [work]);
  const fallbackScenes = useMemo(() => {
    if (!teamScene) return templateScenes;
    const points = work?.observers.filter(point => point.active !== false) ?? [];
    return (points.length ? points.map(point => point.index) : [0]).map((index) => ({
      id: "point-" + index, category: "key", panoIndex: index,
      title: { en: "View " + (index + 1), zh: "视点 " + (index + 1) },
      description: { en: "", zh: "" },
    }));
  }, [work]);
  const sourceScenes = useMemo(() =>
    features?.guide.state === "ready" && work
      ? scenesFromGuide(features.guide.data, work.observers)
      : fallbackScenes, [features, work, fallbackScenes]);
  const scenes: typeof templateScenes = sourceScenes.length ? sourceScenes : fallbackScenes;
  const scenesRef = useRef(scenes);
  scenesRef.current = scenes;
  const [entered, setEntered] = useState(
    new URLSearchParams(location.search).has("pano") || new URLSearchParams(location.search).has("s"),
  );
  const [menu, setMenu] = useState(false);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [pose, setPose] = useState<State | null>(null);
  const [active, setActive] = useState("arrival");
  const [busy, setBusy] = useState(false);
  const [ribbon, setRibbon] = useState(false);
  const [floors, setFloors] = useState(false);
  const [measuring, setMeasuring] = useState(false);
  const [modelFloor, setModelFloor] = useState<number | null>(null);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [info, setInfo] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareUrl, setShareUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [touring, setTouringState] = useState(false);
  const tourFrame = useRef(0);
  function setTouring(value: boolean) {
    if (!value) cancelAnimationFrame(tourFrame.current);
    setTouringState(value);
  }
  const [tourPanel, setTourPanel] = useState(false);
  const [tourElapsed, setTourElapsed] = useState(0);
  const tourElapsedRef = useRef(0);
  const tourCameraRef = useRef<{ longitude: number; latitude: number; fov: number } | null>(null);
  const [full, setFull] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const runtime = useRef<Runtime | null>(null);
  const scene = scenes.find((item) => item.panoIndex === pose?.panoIndex) ?? scenes.find((item) => item.id === active) ?? scenes[0];
  const floorIndex =
    (pose?.mode !== "Panorama" && modelFloor !== null ? modelFloor : work?.observers.find((item) => item.index === pose?.panoIndex)
      ?.floor_index ?? 0);
  const phone =
    features?.profile.state === "ready"
      ? features.profile.data.contact_info?.mobile || hotel.phone
      : hotel.phone;
  const tourIndex = scenes.findIndex(s => s.id === active);
  const customView = entered && !scenes.some((item) => item.panoIndex === pose?.panoIndex);
  const sceneTitle = customView
    ? `${say("Level", "楼层")} ${hotel.floors[floorIndex]} · ${say("View", "视点")} ${(pose?.panoIndex ?? 0) + 1}`
    : t(scene.title);

  useEffect(() => {
    const current = scenes.find(item => item.panoIndex === pose?.panoIndex);
    if (current && current.id !== active) setActive(current.id);
  }, [scenes, active, pose?.panoIndex]);

  useEffect(() => {
    document.documentElement.lang = lang === "en" ? "en" : "zh-CN";
  }, [lang]);
  useEffect(() => {
    const abort = new AbortController();
    if (teamScene || presentation.pictureUrl) return;
    requestShowcaseData<{ pictureUrl: string }>("hospitality-vr", "cover", abort.signal)
      .then(data => setCoverUrl(data.pictureUrl))
      .catch(() => { /* Full scene request supplies a fallback cover. */ });
    return () => abort.abort();
  }, [reload]);
  useEffect(() => {
    const abort = new AbortController();
    requestShowcaseData<SourceFeatures>("hospitality-vr", "features", abort.signal)
      .then((data) => {
        setFeatures(data);
        const unavailable = Object.values(data).some(value => value !== null && typeof value === "object" && "state" in value && value.state === "error");
        if (unavailable) setError(sayRef.current("Some hotel details are unavailable. You can continue exploring the tour.", "部分酒店资料暂不可用，你仍可继续漫游。"));
      })
      .catch((error) => {
        if (!abort.signal.aborted) setError(String(error));
      });
    return () => abort.abort();
  }, [reload]);
  useEffect(() => {
    const abort = new AbortController();
    setStatus("loading");
    requestShowcaseData<{ work: RawWork; initial: Partial<State> }>("hospitality-vr", "tour", abort.signal)
      .then((result) => {
        const data = result.work;
        if (!data.observers?.length || !data.panorama?.list?.length)
          throw new Error("Tour data is incomplete");
        setCoverUrl(current => current || data.picture_url);
        setSourceInitial(result.initial);
        setWork(data);
      })
      .catch((error) => {
        if (!abort.signal.aborted) {
          setError(String(error));
          setStatus("error");
        }
      });
    return () => abort.abort();
  }, [reload]);

  useEffect(() => {
    if (!entered || !work || !container.current) return;
    let mounted = true;
    setStatus("loading");
    const initial = initialTourState(location.search, { ...work, initial: sourceInitial ?? work.initial }, scenesRef.current);
    setModelFloor(work.observers.some(o => o.floor_index === initial.shownFloorIndex) ? initial.shownFloorIndex! : null);
    let instance: Runtime | undefined;
    void import("./viewer")
      .then(async ({ createViewer }) => {
        if (!mounted || !container.current) return;
        instance = createViewer(
          container.current,
          work,
          initial,
          (state) => {
            setPose({ ...state });
            const match = scenesRef.current.find(
              (scene) => scene.panoIndex === state.panoIndex,
            );
            setActive(match?.id ?? `point-${state.panoIndex}`);
          },
          (error) => {
            if (mounted) {
              setError(error.message);
            }
          },
          (tagId) => setSelectedTag(tagId),
          () => { setTouring(false); setRotating(false); setMeasuring(false); instance?.closeMeasure(); },
        );
        runtime.current = instance;
        await instance.ready;
        if (mounted) {
          setPose({ ...instance.five.state });
          setStatus("ready");
          teamScene?.ready();
        }
      })
      .catch(() => {
        if (mounted) {
          setError(sayRef.current("The tour could not be rendered. Please try again.", "全景加载失败，请重试。"));
          setStatus("error");
        }
      });
    return () => {
      mounted = false;
      runtime.current = null;
      instance?.dispose();
    };
  }, [entered, work, sourceInitial, reload]);
  useEffect(() => {
    if (features?.tags.state === "ready" && Array.isArray(features.tags.data.tagList) && status === "ready")
      void runtime.current
        ?.loadTags(features.tags.data)
        .catch((error) => setError(String(error)));
  }, [features, status, entered]);

  useEffect(() => {
    if (!rotating || status !== "ready" || !entered || prefersReducedMotion()) return;
    const timer = window.setInterval(() => {
      const five = runtime.current?.five;
      if (five)
        five.setState({ longitude: five.state.longitude + 0.006 }, true);
    }, 40);
    return () => clearInterval(timer);
  }, [rotating, status, entered]);

  useEffect(() => { if (touring) { setRibbon(true); setTourPanel(true); } }, [touring]);
  useEffect(() => {
    tourElapsedRef.current = 0;
    tourCameraRef.current = null;
    setTourElapsed(0);
  }, [active]);
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  useEffect(() => {
    if (!touring || status !== "ready" || busy) return;
    if (!scenes.some(item => item.id === active)) {
      void navigateRef.current(scenes[0], false);
      return;
    }
    const five = runtime.current?.five;
    if (!five || five.state.mode !== "Panorama") return;
    const camera = tourCameraRef.current ?? {
      longitude: five.state.longitude,
      latitude: five.state.latitude,
      fov: five.state.fov,
    };
    tourCameraRef.current = camera;
    const reduce = prefersReducedMotion();
    const start = performance.now() - tourElapsedRef.current;
    let frame = 0;
    let lastPaint = tourElapsedRef.current;
    const tick = (now: number) => {
      const elapsed = Math.min(8000, now - start);
      tourElapsedRef.current = elapsed;
      const ease = (1 - Math.cos(Math.PI * elapsed / 8000)) / 2;
      if (!reduce) five.setState({
        longitude: camera.longitude + Math.PI / 9 * ease,
        latitude: camera.latitude,
        fov: Math.max(45, camera.fov - 4 * ease),
      }, true, false);
      if (elapsed - lastPaint >= 100 || elapsed === 8000) {
        setTourElapsed(elapsed);
        lastPaint = elapsed;
      }
      if (elapsed >= 8000) {
        tourElapsedRef.current = 0;
        setTourElapsed(0);
        const index = scenes.findIndex(item => item.id === active);
        void navigateRef.current(scenes[(index + 1) % scenes.length], false);
      } else { frame = requestAnimationFrame(tick); tourFrame.current = frame; }
    };
    frame = requestAnimationFrame(tick);
    tourFrame.current = frame;
    return () => cancelAnimationFrame(frame);
  }, [touring, status, active, scenes, busy]);

  useEffect(() => {
    const change = () => setFull(Boolean(document.fullscreenElement));
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenu(false);
        setFloors(false);
        setInfo(false);
        setSharing(false);
      }
    };
    document.addEventListener("fullscreenchange", change);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("fullscreenchange", change);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  useEffect(() => {
    const modal = info || sharing;
    if (!modal) return;
    const previous = document.activeElement as HTMLElement | null;
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    dialog?.querySelector<HTMLElement>("button")?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const nodes = [
        ...(dialog?.querySelectorAll<HTMLElement>("button, a, input") ?? []),
      ];
      if (event.shiftKey && document.activeElement === nodes[0]) {
        event.preventDefault();
        nodes.at(-1)?.focus();
      } else if (!event.shiftKey && document.activeElement === nodes.at(-1)) {
        event.preventDefault();
        nodes[0]?.focus();
      }
    };
    document.addEventListener("keydown", trap);
    return () => {
      document.removeEventListener("keydown", trap);
      previous?.focus();
    };
  }, [info, sharing]);

  async function navigate(target: Scene, stop = true) {
    if (busy || status !== "ready" || !runtime.current) return;
    if (stop) {
      setTouring(false);
      setRotating(false);
    }
    cancelAnimationFrame(tourFrame.current);
    closeMeasurement();
    setBusy(true);
    tourCameraRef.current = null;
    tourElapsedRef.current = 0;
    setTourElapsed(0);
    try {
      const five = runtime.current.five;
      five.model.parameter.set("shownFloorIndex", -1);
      setModelFloor(null);
      if (five.state.mode !== "Panorama") {
        await five.changeMode("Panorama", {
          panoIndex: target.panoIndex,
          latitude: 0,
          fov: 80,
          ...target.initialState,
        }, prefersReducedMotion() ? 0 : undefined);
      } else if (five.state.panoIndex !== target.panoIndex) {
        await five.moveToPano(target.panoIndex, {
          effect: "fly",
          duration: transitionDuration(1200),
          latitude: 0,
          fov: 80,
          ...target.initialState,
        });
      }
      if (target.initialState) await five.updateCamera(target.initialState, transitionDuration(350), false);
      setActive(target.id);
      setMenu(false);
      setFloors(false);
    } catch (error) {
      setError(String(error));
    } finally {
      setBusy(false);
    }
  }
  async function goFloor(index: number) {
    stopMotion();
    closeMeasurement();
    const five = runtime.current?.five;
    if (five && ["Floorplan", "Topview"].includes(five.state.mode)) {
      five.model.parameter.set("shownFloorIndex", index);
      if (five.state.mode === "Topview") runtime.current?.fitFloor(index);
      setModelFloor(index);
      setFloors(false);
      five.refresh();
      return;
    }
    const target = work?.observers.find(
      (o) => o.floor_index === index && o.active !== false,
    );
    if (!target) return;
    await navigate({
      ...scenes[0],
      id: `floor-${index}`,
      panoIndex: target.index,
    });
  }
  async function toggleModel() {
    if (!runtime.current || busy) return;
    closeMeasurement();
    setTouring(false);
    setRotating(false);
    setBusy(true);
    try {
      await runtime.current.five.changeMode(
        pose?.mode === "Floorplan" ? "Panorama" : "Floorplan", undefined, prefersReducedMotion() ? 0 : undefined,
      );
    } catch (error) {
      setError(String(error));
    } finally {
      setBusy(false);
    }
  }
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else {
        await document.documentElement.requestFullscreen();
        if (!document.fullscreenElement) throw new Error("Fullscreen unavailable");
      }
    } catch {
      setError(
        say(
          "Fullscreen is unavailable in this browser.",
          "当前浏览器不支持全屏。",
        ),
      );
    }
  }
  function share() {
    stopMotion();
    closeMeasurement();
    const state = runtime.current?.five.getCurrentState() ?? pose;
    const url = new URL(location.href);
    url.search = "";
    url.hash = "";
    url.searchParams.set("s", compactTourState({ ...state, panoIndex: state?.panoIndex ?? 0, mode: state?.mode === "Topview" ? "Topview" : state?.mode === "Floorplan" ? "Floorplan" : "Panorama" }, modelFloor ?? -1));
    if (lang !== "en") url.searchParams.set("lang", lang);
    setShareUrl(url.href);
    setCopied(false);
    setSharing(true);
  }
  function closeMeasurement() {
    runtime.current?.closeMeasure();
    setMeasuring(false);
  }
  function toggleTour() {
    if (touring) { setTouring(false); return; }
    closeMeasurement();
    setRotating(false);
    setTourPanel(true);
    setTouring(true);
    if (runtime.current?.five.state.mode !== "Panorama") void navigate(scenes[Math.max(0, tourIndex)], false);
  }
  const playable = status === "ready" && !busy;
  const thumb = (target: Scene, width = 360) =>
    imageUrl(target.thumbnail || (work ? panoramaThumbnail(work, target.panoIndex, width) : ""), width);
  const stopMotion = () => {
    setRotating(false);
    setTouring(false);
  };

  return (
    <main
      className={`experience ${entered ? "is-entered" : "is-cover"} ${menu ? "menu-open" : ""} ${pose?.mode === "VRPanorama" ? "is-vr" : ""}`}
    >
      {coverUrl && <img className={`cover-image cover-preview${coverLoaded ? " is-loaded" : ""}`} src={imageUrl(coverUrl, 128, 65)} alt="" fetchPriority="high" />}
      {coverUrl && <img
        className={`cover-image cover-full${coverLoaded ? " is-loaded" : ""}`}
        onLoad={() => setCoverLoaded(true)}
        alt=""
        src={imageUrl(coverUrl, 1280, 80)}
        srcSet={[640, 1280, 1920].map(width => `${imageUrl(coverUrl, width, 80)} ${width}w`).join(", ")}
        sizes="100vw"
        fetchPriority="high"
        decoding="async"
      />}
      {entered && (
        <div
          ref={container}
          className="viewer"
          onPointerDown={stopMotion}
          onWheel={stopMotion}
          aria-label={say(
            "Interactive 360° tour. Drag to look around.",
            "360° 全景漫游，拖动环顾四周。",
          )}
        />
      )}
      <div className="vignette" />
      <header className="header">
        <button
          className="brand"
          onClick={() => {
            setEntered(false);
            stopMotion();
            setRibbon(false);
            if (!teamScene) history.replaceState(null, "", location.pathname);
          }}
          aria-label={say("Back to welcome", "返回欢迎页")}
        >
          {!teamScene && <img
            className="hilton-logo"
            src={`${import.meta.env.BASE_URL}brand/hilton-blue.png`}
            alt="Hilton Hotels & Resorts"
          />}
          <span className="brand-sub">{hotel.subtitle}</span>
        </button>
        <div className="header-actions">
          <button
            className="language"
            onClick={() => setLang(lang === "en" ? "zh" : "en")}
            aria-label={say("Switch to Chinese", "切换为英文")}
          >
            <Globe size={15} />
            {lang === "en" ? "EN" : "中文"}
          </button>
          <button
            className={`menu-toggle ${menu ? "selected" : ""}`}
            aria-expanded={menu}
            aria-controls="navigation"
            aria-label={say("Menu", "菜单")}
            onClick={() => { stopMotion(); setMenu(!menu); }}
          >
            {menu ? <X size={21} /> : <Menu size={21} />}
            <span>{say("MENU", "菜单")}</span>
          </button>
        </div>
      </header>

      {!entered && (
        <section className="welcome" aria-label={teamScene?.name ?? say("Welcome to Hilton Cairo Nile Maadi", "欢迎来到希尔顿开罗尼罗河马阿迪酒店")}>
          <div className="welcome-play">
            <button className="play-button" disabled={!work || status === "error"}
              onClick={() => {
                if (!teamScene) history.replaceState(null, "", `?lang=${lang}`);
                setActive(scenes.find(scene => scene.panoIndex === work?.initial?.panoIndex)?.id ?? "arrival");
                setEntered(true);
                setMenu(false);
                setTouring(!prefersReducedMotion());
              }} aria-label={say("Enter virtual experience", "开始 VR 体验")}>
              <Play size={28} fill="currentColor" /><span className="play-ring" />
            </button>

          </div>
        </section>
      )}

      {entered && status === "loading" && (
        <div className="load-screen" role="status">
          <div className="loader" />
          <span>{say("Preparing your experience", "正在准备 VR 场景")}</span>
          <small>{teamScene?.name ?? say("A moment closer to Cairo", "即将开启开罗之旅")}</small>
        </div>
      )}
      {status === "error" && (
        <div className="load-screen error-screen" role="alert">
          <Info size={32} />
          <h2>{say("The tour could not load", "场景加载失败")}</h2>
          <p>
            {say(
              "Check your connection and try again.",
              "请检查网络连接后重试。",
            )}
          </p>
          <small>{error}</small>
          <button
            className="solid-button"
            onClick={() => {
              setWork(null);
              setReload(reload + 1);
            }}
          >
            {say("Try again", "重新加载")}
          </button>
          {!teamScene && <a href={`https://realsee.ai/${linkCode}`} target="_blank" rel="noreferrer">
            {say("Open original tour", "打开原始场景")}{" "}
            <ArrowUpRight size={14} />
          </a>}
        </div>
      )}

      {menu && (
        <button
          className="menu-scrim"
          onClick={() => setMenu(false)}
          aria-label={say("Close menu", "关闭菜单")}
        />
      )}
      <aside
        id="navigation"
        className="navigation"
        aria-label={say("Hotel navigation", "酒店导览")}
        inert={!menu}
      >
        <div className="nav-intro">
          <span>Virtual Tour Experience</span>
          <h2>{hotel.name} - Virtual Tour Experience</h2>
        </div>
        <HospitalityLinks lang={lang} onStop={stopMotion} section="intro" tags={features?.tags.state === "ready" ? features.tags.data : undefined} />
        {categories.map((category) => {
          const Icon = icons[category.icon];
          const children = scenes.filter(
            (scene) => scene.category === category.id,
          );
          return (
            <div className="nav-category" key={category.id}>
              <button
                className="nav-row"
                aria-expanded={expanded.includes(category.id)}
                onClick={() =>
                  setExpanded(previous => previous.includes(category.id) ? previous.filter(id => id !== category.id) : [...previous, category.id])
                }
              >
                <Icon size={21} />
                <span>{t(category.title)}</span>
                <ChevronDown
                  size={18}
                  className={expanded.includes(category.id) ? "turn" : ""}
                />
              </button>
              {expanded.includes(category.id) && (
                <div className="nav-scenes">
                  {children.map((target) => (
                    <button
                      className={`nav-scene ${active === target.id && entered ? "active" : ""}`}
                      key={target.id}
                      disabled={entered ? !playable : !work}
                      onClick={() => {
                        if (!entered) {
                          setEntered(true);
                          if (!teamScene) history.replaceState(
                            null,
                            "",
                            `?pano=${target.panoIndex}&lang=${lang}`,
                          );
                          setActive(target.id);
                          setMenu(false);
                        } else void navigate(target);
                      }}
                    >
                      <img src={thumb(target, 180) || undefined} srcSet={`${thumb(target, 180)} 180w, ${thumb(target, 360)} 360w`} sizes="160px" loading="lazy" decoding="async" alt="" />
                      <span>
                        {t(target.title)}
                        <small>
                          360° <span>·</span> {say("Explore", "探索")}
                        </small>
                      </span>
                      <ChevronRight size={16} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        <HospitalityLinks
          section="footer"
          lang={lang}
          onStop={stopMotion}
          tags={
            features?.tags.state === "ready" ? features.tags.data : undefined
          }
        />
        <div className="nav-footer">
          <span>VIRTUAL EXPERIENCE</span>
          <span>Powered by Realsee</span>
        </div>
      </aside>

      {entered && status === "ready" && (
        <>
          <div className="home-jump">
            <button disabled={!playable} onClick={() => {
              const initial = work ? initialTourState("", work) : { panoIndex: scenes[0].panoIndex };
              void navigate({ ...scenes[0], panoIndex: initial.panoIndex ?? 0, initialState: { longitude: initial.longitude ?? 0, latitude: initial.latitude ?? 0, fov: initial.fov ?? 90 } });
            }}>
              <Home size={14} />
              {say("HOME", "主页")}
            </button>
          </div>
          <div className="control-zone">
            <div className="controls">
              <button
                aria-label={say("Scene gallery", "空间列表")}
                aria-expanded={ribbon && !measuring}
                className={ribbon && !measuring ? "is-on" : ""}
                onClick={() => { closeMeasurement(); setRibbon(measuring ? true : !ribbon); }}
              >
                <ChevronUp size={22} />
                <span>{say("Explore", "探索")}</span>
              </button>
              <span className="control-divider" />
              <button
                disabled={!playable}
                className={touring ? "is-on" : ""}
                onClick={toggleTour}
                data-tooltip={touring ? say("Pause guided tour", "暂停自动导览") : say("Start guided tour", "开始自动导览")}
                title={touring ? say("Pause guided tour", "暂停自动导览") : say("Start guided tour · visits a new space every 8 seconds", "开始自动导览 · 每 8 秒切换一个空间")}
                aria-label={say("Toggle guided tour", "切换自动导览")}
                aria-pressed={touring}
              >
                {touring ? <Pause size={19} /> : <Play size={19} />}
                <span>{say("Tour", "导览")}</span>
              </button>
              <button
                disabled={!playable}
                className={pose?.mode === "Floorplan" ? "is-on" : ""}
                onClick={() => void toggleModel()}
                aria-label={say("Toggle 3D model", "切换三维模型")}
              >
                <Box size={22} />
                <span>3D</span>
              </button>
              <div className="floor-dock">
                <button
                  className={floors ? "is-on" : ""}
                  disabled={!playable}
                  onClick={() => { stopMotion(); setFloors(!floors); }}
                  aria-expanded={floors}
                  aria-label={say("Select floor", "选择楼层")}
                >
                  <Layers size={22} />
                  <span>{pose?.mode !== "Panorama" && modelFloor === null ? say("All", "全部") : hotel.floors[floorIndex]}</span>
                </button>
                {floors && (
                  <div className="floor-popover">
                    <span className="eyebrow">
                      {say("SELECT A FLOOR", "选择楼层")}
                    </span>
                    {pose?.mode !== "Panorama" && <button disabled={!playable} onClick={() => { stopMotion(); closeMeasurement(); runtime.current?.five.model.parameter.set("shownFloorIndex", -1); setModelFloor(null); setFloors(false); if (pose?.mode === "Topview") runtime.current?.fitFloor(-1); runtime.current?.five.refresh(); }}>{say("All floors", "全部楼层")}</button>}
                    {hotel.floors.map((floor, index) => (
                      <button
                        key={floor}
                        disabled={!playable}
                        className={index === floorIndex && (pose?.mode === "Panorama" || modelFloor !== null) ? "current" : ""}
                        onClick={() => void goFloor(index)}
                      >
                        <span>
                          {floor === "G"
                            ? say("Ground floor", "地面层")
                            : `${say("Level", "楼层")} ${floor}`}
                        </span>
                        <small>
                          {
                            work?.observers.filter(
                              (o) => o.floor_index === index && o.active !== false,
                            ).length
                          }{" "}
                          {say("views", "视点")}
                        </small>
                        {index === floorIndex && (pose?.mode === "Panorama" || modelFloor !== null) && <Check size={14} />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <ReferenceTools
                runtime={runtime.current}
                lang={lang}
                disabled={!playable}
                onBusy={setBusy}
                measure={measuring}
                setMeasure={setMeasuring}
                previewImage={thumb(scene)}
                floorIndex={floorIndex}
                onStop={stopMotion}
                onError={setError}
                floorLabel={hotel.floors[floorIndex]}
                onFloorPlan={setModelFloor}
                onStep={(direction) =>
                  void navigate(
                    scenes[
                      (Math.max(
                        0,
                        scenes.findIndex((s) => s.id === active),
                      ) +
                        direction +
                        scenes.length) %
                        scenes.length
                    ],
                  )
                }
              />

              <span className="control-divider" />
              <button
                disabled={!playable || !!teamScene}
                onClick={share}
                aria-label={say("Share this view", "分享当前视角")}
              >
                <Share2 size={18} />
              </button>
              <button
                onClick={() => void toggleFullscreen()}
                aria-label={say("Toggle fullscreen", "切换全屏")}
                aria-pressed={full}
                title={full ? say("Exit fullscreen", "退出全屏") : say("Enter fullscreen", "进入全屏")}
              >
                {full ? <Minimize size={19} /> : <Maximize size={19} />}
              </button>
            </div>
            {ribbon && !measuring && (
              <SceneGallery lang={lang} active={active} label={say("Choose a space", "选择空间")} header={tourPanel && <div className="tour-strip" aria-label={say("Guided tour player", "自动导览播放器")}>
                  <div className="tour-strip-title"><span>{say("GUIDED TOUR", "自动导览")}</span><strong>{sceneTitle}</strong><span>{tourIndex < 0 ? "—" : tourIndex + 1} / {scenes.length}</span></div>
                  <div className="tour-strip-controls">
                    <button disabled={busy} aria-label={say("Previous tour stop", "上一站")} onClick={() => void navigate(scenes[(Math.max(0, tourIndex) - 1 + scenes.length) % scenes.length], false)}><ChevronLeft size={18}/></button>
                    <button className="tour-strip-play" disabled={busy} onClick={toggleTour} aria-label={touring ? say("Pause guided tour", "暂停导览") : say("Resume guided tour", "继续导览")}>{touring ? <Pause size={15}/> : <Play size={15}/>} {touring ? say("Pause", "暂停") : say("Resume", "继续")}</button>
                    <button disabled={busy} aria-label={say("Next tour stop", "下一站")} onClick={() => void navigate(scenes[(tourIndex + 1) % scenes.length], false)}><ChevronRight size={18}/></button>
                    <span className="tour-strip-countdown">{busy ? say("Moving…", "切换中…") : touring ? `${say("Next in", "距下一站")} ${Math.ceil((8000 - tourElapsed) / 1000)}s` : say("Paused", "已暂停")}</span>
                    <button aria-label={say("Close guided tour", "关闭导览")} onClick={() => { setTouring(false); setTourPanel(false); }}><X size={16}/></button>
                  </div>
                </div>}>
                {scenes.map((target) => (
                  <button
                    key={target.id}
                    aria-label={t(target.title)}
                    disabled={!playable}
                    className={target.id === active ? "current" : ""}
                    onClick={() => void navigate(target)}
                  >
                    <img src={thumb(target, 180) || undefined} srcSet={`${thumb(target, 180)} 180w, ${thumb(target, 360)} 360w`} sizes="160px" loading="lazy" decoding="async" alt="" />
                    <span>{t(target.title)}</span>
                    {target.id === active && <span className="gallery-dot" />}
                    {target.id === active && tourPanel && <progress className="scene-tour-progress" aria-label={say("Time at current stop", "本站播放进度")} value={tourElapsed} max={8000}/> }
                  </button>
                ))}
              </SceneGallery>
            )}
          </div>
          <div className="gesture-hint">
            <MousePointer2 size={14} />
            {say("Drag to look around · Click to move", "拖动环顾 · 点击移动")}
          </div>
          {busy && (
            <div className="transition-note" role="status">
              {say("Moving to your next view…", "正在切换视角…")}
            </div>
          )}
        </>
      )}

      {error && status === "ready" && <div className="runtime-error" role="alert"><span>{error}</span><button aria-label={say("Dismiss error", "关闭提示")} onClick={() => setError("")}><X size={18} /></button></div>}
      <SourceTags
        work={work}
        features={features}
        runtime={entered && status === "ready" ? runtime.current : null}
        lang={lang}
        selectedId={selectedTag}
        onSelect={setSelectedTag}
        onStop={stopMotion}
      />
      {(info || sharing) && (
        <div
          className="modal-backdrop"
          onClick={() => {
            setInfo(false);
            setSharing(false);
          }}
        >
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="dialog-title"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              className="modal-close"
              onClick={() => {
                setInfo(false);
                setSharing(false);
              }}
              aria-label={say("Close dialog", "关闭弹窗")}
            >
              <X size={21} />
            </button>
            {sharing ? (
              <>
                <span className="eyebrow">
                  {say("SEND A LITTLE INSPIRATION", "分享你的发现")}
                </span>
                <h2 id="dialog-title">
                  {say("Share this view", "分享当前视角")}
                </h2>
                <p>
                  {say(
                    "The link opens at your current location and camera angle.",
                    "链接将还原你当前的位置与镜头角度。",
                  )}
                </p>
                <label className="share-field">
                  {say("Tour link", "场景链接")}
                  <input
                    value={shareUrl}
                    readOnly
                    onFocus={(event) => event.currentTarget.select()}
                  />
                </label>
                <button
                  className="solid-button"
                  onClick={() => { void (async () => {
                    try {
                      await navigator.clipboard.writeText(shareUrl);
                      setCopied(true);
                    } catch {
                      setCopied(false);
                      setError(
                        say(
                          "Select the link and copy it manually.",
                          "请选择链接并手动复制。",
                        ),
                      );
                    }
                  })() }}
                >
                  {copied ? <Check size={17} /> : <Share2 size={17} />}
                  {copied
                    ? say("Copied", "已复制")
                    : say("Copy link", "复制链接")}
                </button>
              </>
            ) : (
              <>
                <span className="eyebrow">
                  {say("WELCOME TO CAIRO", "欢迎来到开罗")}
                </span>
                <h2 id="dialog-title">{hotel.name}</h2>
                <p>
                  {features?.introduction.state === "ready"
                    ? features.introduction.data.introduction
                    : t(hotel.description)}
                </p>
                <p>
                  {say(
                    "The original tour introduces 255 rooms and suites, Nile and city views, meeting and event facilities, dining, and Eforea spa.",
                    "原始场景介绍了 255 间客房与套房、尼罗河及城市景观、会议活动设施、餐饮与 Eforea 水疗。",
                  )}
                </p>
                {entered && (
                  <div className="detail-box">
                    <small>{say("THIS SPACE", "当前空间")}</small>
                    <h3>{sceneTitle}</h3>
                    <p>
                      {customView
                        ? say(
                            "Explore this floor using the panorama markers.",
                            "通过全景中的移动标记探索这一楼层。",
                          )
                        : t(scene.description)}
                    </p>
                  </div>
                )}
                {phone && <a
                  className="solid-button"
                  href={`tel:${phone.replaceAll(" ", "")}`}
                >
                  <Phone size={17} />
                  {phone}
                  <ArrowUpRight size={17} />
                </a>}
                {!teamScene && <a
                  className="original-link"
                  href={`https://realsee.ai/${linkCode}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {say(
                    "View the original Realsee tour",
                    "查看原始如视 VR 场景",
                  )}
                  <ArrowUpRight size={15} />
                </a>}
              </>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
