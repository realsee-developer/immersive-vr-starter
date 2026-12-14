import { teamScene } from '../../../src/lib/showcase-scene.ts';
import { prefersReducedMotion } from "./motion";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Ruler,
  Glasses,
  Map,
  ChevronLeft,
  ChevronRight,
  X,
  Undo2,
  Trash2,
  Video,
  ArrowUpRight,
  MapPin,
  HelpCircle,
  Compass,
  Plus,
  Check,
  Settings,
  UserRound,
} from "lucide-react";
import type { createViewer } from "./viewer";
import { reservationLinks } from "./source-data.ts";
import { hotel } from "./tour-config";
type Runtime = ReturnType<typeof createViewer>;
export function Dialog({
  title,
  onClose,
  children,
  fullscreen = false,
  size = "standard",
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  fullscreen?: boolean;
  size?: "standard" | "compact" | "media";
}) {
  const panel = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    panel.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
      if (e.key === "Tab") {
        const nodes = Array.from(
          panel.current?.querySelectorAll<HTMLElement>(
            "button,a,input,iframe,select",
          ) ?? [],
        );
        if (e.shiftKey && document.activeElement === nodes[0]) {
          e.preventDefault();
          nodes.at(-1)?.focus();
        } else if (!e.shiftKey && document.activeElement === nodes.at(-1)) {
          e.preventDefault();
          nodes[0]?.focus();
        }
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      previous?.focus();
    };
  }, []);
  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <section
        ref={panel}
        className={`modal reference-modal dialog-${size} ${fullscreen ? "panorama-fullscreen" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          className="modal-close"
          onClick={onClose}
          aria-label="Close dialog"
        >
          <X size={21} />
        </button>
        <h2>{title}</h2>
        {children}
      </section>
    </div>,
    document.body,
  );
}
export function ReferenceTools({
  runtime,
  lang,
  onStop,
  onError,
  onStep,
  onFloorPlan,
  floorLabel,
  floorIndex,
  disabled,
  onBusy,
  measure,
  setMeasure,
  previewImage,
}: {
  runtime: Runtime | null;
  lang: string;
  onStop: () => void;
  onError: (error: string) => void;
  onStep: (direction: number) => void;
  onFloorPlan: (floor: number | null) => void;
  floorLabel: string;
  floorIndex: number;
  disabled: boolean;
  onBusy: (value: boolean) => void;
  measure: boolean;
  setMeasure: (value: boolean) => void;
  previewImage: string;
}) {
  const say = (en: string, zh: string) => (lang === "en" ? en : zh);
  const [drawing, setDrawing] = useState(false),
    [unit, setUnit] = useState<"m" | "ft">("m"),
    [vr, setVr] = useState(false),
    [help, setHelp] = useState(false),
    [vrPrompt, setVrPrompt] = useState(false),
    [measureSettings, setMeasureSettings] = useState(false);
  useEffect(
    () => () => {
      runtime?.closeMeasure();
    },
    [runtime],
  );
  useEffect(() => {
    if (!measure) { runtime?.closeMeasure(); setDrawing(false); setMeasureSettings(false); }
  }, [measure, runtime]);
  const blocked = disabled;
  const mode = async (target: "Topview" | "Panorama" | "VRPanorama") => {
    if (blocked || !runtime) return;
    onBusy(true);
    onStop();
    runtime?.closeMeasure();
    setMeasure(false);
    try {
      if (target === "Topview" && runtime) {
        const floor = floorIndex;
        runtime.five.model.parameter.set("shownFloorIndex", floor);
        onFloorPlan(floor);
      }
      if (target !== "Topview") { runtime.five.model.parameter.set("shownFloorIndex", -1); onFloorPlan(null); }
      if (target === "VRPanorama") {
        await Promise.race([runtime?.five.changeMode(target, undefined, prefersReducedMotion() ? 0 : undefined), new Promise((_, reject) => window.setTimeout(() => reject(new Error("VR mode unavailable")), 4000))]);
        if (runtime?.five.state.mode !== target) throw new Error("VR mode unavailable");
      } else await runtime?.five.changeMode(target, undefined, prefersReducedMotion() ? 0 : undefined);
      if (target === "Topview" && runtime) {
        const floor = floorIndex;
        runtime.fitFloor(floor);
      }
      setVr(target === "VRPanorama");
    } catch (error) {
      setVr(false);
      if (target === "VRPanorama") {
        runtime?.five.setState({ mode: "Panorama" });
        onError(say("VR requires a browser and device with motion permission. You can continue exploring normally.", "VR 模式需要浏览器与设备允许方向感应。你可以继续普通漫游。"));
      } else onError(String(error));
    } finally { onBusy(false); }
  };
  return (
    <>
      <button
        disabled={blocked}
        onClick={() => onStep(-1)}
        aria-label={say("Previous highlight", "上一精选视点")}
      >
        <ChevronLeft size={18} />
      </button>
      <button
        disabled={blocked}
        onClick={() => onStep(1)}
        aria-label={say("Next highlight", "下一精选视点")}
      >
        <ChevronRight size={18} />
      </button>
      <button
        disabled={blocked}
        onClick={() =>
          void mode(
            runtime?.five.state.mode === "Topview" ? "Panorama" : "Topview",
          )
        }
        aria-label={say("View floor plan", "查看平面图")}
        aria-pressed={runtime?.five.state.mode === "Topview"}
      >
        <Map size={18} />
      </button>
      <button
        disabled={blocked}
        className={measure ? "is-on" : ""}
        onClick={() => {
          onStop();
          if (measure) {
            runtime?.closeMeasure();
            setDrawing(false);
          }
          setMeasure(!measure);
        }}
        aria-label={say("Measurement mode", "测量模式")}
        aria-pressed={measure}
      >
        <Ruler size={18} />
      </button>
      <button
        disabled={blocked}
        onClick={() => { onStop(); runtime?.closeMeasure(); setMeasure(false); setVrPrompt(true); }}
        aria-label={say("View in VR", "VR 双目模式")}
      >
        <Glasses size={19} />
      </button>
      <button
        disabled={blocked}
        onClick={() => { onStop(); setHelp(true); }}
        aria-label={say("Help", "使用帮助")}
      >
        <HelpCircle size={18} />
      </button>
      {measure &&
        createPortal(
          <div className="measurement-panel" aria-label={say("Measurement tools", "测量工具")}>
            <div className="measurement-floor"><strong>{floorLabel}</strong><span>{say("Measurement", "测量")}</span></div>
            <div className="measurement-actions">
              <button title={say("Measurement settings", "测量设置")} aria-label="Measurement settings" aria-expanded={measureSettings} onClick={() => setMeasureSettings(!measureSettings)}><Settings size={19}/></button>
              <button title={say("Measurement help", "测量帮助")} aria-label="Measurement help" onClick={() => { onStop(); setHelp(true); }}><HelpCircle size={19}/></button>
              <button title={say("Close measurement", "关闭测量")} aria-label="Close measurement" onClick={() => { runtime?.closeMeasure(); setMeasure(false); setDrawing(false); setMeasureSettings(false); }}><X size={23}/></button>
            </div>
            {measureSettings && <div className="measurement-settings">
              <label>{say("Units", "单位")}<select aria-label={say("Measurement unit", "测量单位")} value={unit} onChange={e => { const next = e.target.value as "m" | "ft"; setUnit(next); runtime?.updateMeasureUnit(next); }}><option value="m">Metres</option><option value="ft">Feet</option></select></label>
              <button onClick={() => runtime?.undoMeasure()} aria-label="Undo measurement"><Undo2 size={18}/>{say("Undo", "撤销")}</button>
              <button onClick={() => runtime?.clearMeasures()} aria-label="Clear measurements"><Trash2 size={18}/>{say("Clear measurements", "清空测量")}</button>
            </div>}
            {drawing && <div className="measurement-instruction">{say("Click to add points. Finish to save your measurement.", "点击添加测量点，完成后保存测量。")}</div>}
            <button className="measurement-add" title={drawing ? say("Finish measurement", "完成测量") : say("Add measurement", "新增测量")} aria-label={drawing ? "Finish" : "Start measuring"} onClick={() => { if (drawing) { runtime?.finishMeasure(); setDrawing(false); } else { runtime?.startMeasure(unit, () => setDrawing(false)); setDrawing(true); } }}>{drawing ? <Check size={32}/> : <Plus size={32}/>}</button>
          </div>,
          document.body,
        )}
      {vr &&
        createPortal(
          <button className="exit-vr" onClick={() => void mode("Panorama")}>
            {say("Exit VR", "退出 VR")}
          </button>,
          document.body,
        )}
      {vrPrompt && <Dialog title={say("Experience with Google Cardboard", "搭配 Google Cardboard 体验")} onClose={() => setVrPrompt(false)}>
        <div className="cardboard-setup">
          <div className="cardboard-demo" role="img" aria-label={say("Demonstration: a phone with two eye views is placed into a Google Cardboard viewer", "演示：双目画面的横屏手机放入 Google Cardboard 眼镜")}>
            <span className="cardboard-demo-label">{say("SETUP DEMONSTRATION", "佩戴演示")}</span>
            <div className="cardboard-phone"><div className="cardboard-screen">{[0, 1].map(eye => <div className="cardboard-eye" key={eye}>{previewImage && <img src={previewImage} alt="" />}<span>+</span></div>)}</div></div>
            <svg className="cardboard-viewer" viewBox="0 0 440 210" aria-hidden="true">
              <path d="M56 66 92 20h256l36 46-26 116H82Z" fill="#cba775" stroke="#96744e" strokeWidth="3"/>
              <path d="M56 66h328l-26 116H82Z" fill="#d9b888" stroke="#96744e" strokeWidth="3"/>
              <path d="m92 20 15 46m241-46-15 46M220 66v58l-23 58m23-58 23 58" fill="none" stroke="#96744e" strokeWidth="2"/>
              <circle cx="143" cy="119" r="35" fill="#163754" stroke="#a38359" strokeWidth="8"/><circle cx="297" cy="119" r="35" fill="#163754" stroke="#a38359" strokeWidth="8"/>
              <circle cx="136" cy="111" r="12" fill="#ffffff26"/><circle cx="290" cy="111" r="12" fill="#ffffff26"/>
              <text x="220" y="201" textAnchor="middle" fill="currentColor" fontSize="14">Google Cardboard</text>
            </svg>
            <span className="cardboard-demo-note">{say("Illustration of the split-eye display", "双目显示示意")}</span>
          </div>
          <div className="cardboard-instructions">
            <span className="cardboard-requirement">{say("PHONE + CARDBOARD VIEWER REQUIRED", "需要手机 + CARDBOARD 眼镜")}</span>
            <p>{say("Use your phone with a Google Cardboard or compatible viewer to experience this tour in VR.", "请搭配 Google Cardboard 或兼容眼镜，在手机上体验 VR 双目漫游。")}</p>
            <ol>
              <li><strong>{say("Turn your phone sideways", "将手机横屏")}</strong><span>{say("Open this tour in a compatible mobile browser.", "在兼容的手机浏览器中打开此漫游。")}</span></li>
              <li><strong>{say("Start Cardboard VR", "启动 Cardboard VR")}</strong><span>{say("Allow motion access if your browser asks.", "如果浏览器询问，请允许方向感应。")}</span></li>
              <li><strong>{say("Place your phone in the viewer", "将手机放入眼镜")}</strong><span>{say("Align the screen centre with the viewer, then look around.", "对齐屏幕中线与眼镜中心，佩戴后转头查看。")}</span></li>
            </ol>
            <button className="solid-button" disabled={blocked} onClick={() => { setVrPrompt(false); void mode("VRPanorama"); }}>{say("Start Cardboard VR", "启动 Cardboard VR")}</button>
            <a className="cardboard-guide" href="https://support.google.com/cardboard/answer/6295046?hl=en" target="_blank" rel="noreferrer">{say("Google Cardboard setup guide", "Google Cardboard 使用说明")} <ArrowUpRight size={14}/></a>
          </div>
        </div>
        <p className="cardboard-compatibility">{say("The preview above is a setup illustration. Live VR requires a compatible phone, browser and motion sensor. Use Exit VR to return to the tour.", "上方为佩戴与双目画面示意。实际 VR 需要兼容的手机、浏览器与方向传感器；点击“退出 VR”可返回普通漫游。")}</p>
      </Dialog>}
      {help && (
        <Dialog
          title={say("Explore at your own pace", "自在探索")}
          onClose={() => setHelp(false)}
        >
          <p>
            {say(
              "Drag to look around. Click the floor markers to walk. Use the menu or highlights to jump to a space.",
              "拖动环顾四周，点击地面标记移动。通过菜单或精选视点跳转空间。",
            )}
          </p>
          <p>
            {say(
              "3D shows the dollhouse. Floor plan shows the model from above. Measurement uses the scanned model; select two points, then finish.",
              "3D 显示空间模型，平面图显示模型俯视图。测量基于扫描模型：选择两个点，然后完成。",
            )}
          </p>
          <p>
            {say(
              "VR mode provides a split-screen Cardboard view. Device motion and headset support depend on your browser.",
              "VR 模式提供 Cardboard 双屏视图。设备运动与头显支持取决于浏览器。",
            )}
          </p>
        </Dialog>
      )}
    </>
  );
}
export function HospitalityLinks({
  lang,
  onStop,
  tags,
  section = "all",
}: {
  section?: "all" | "intro" | "footer";
  lang: string;
  onStop: () => void;
  tags?: unknown;
}) {
  const say = (en: string, zh: string) => (lang === "en" ? en : zh);
  const [video, setVideo] = useState(false);
  const reservations = reservationLinks(tags);
  if (teamScene) return section === "footer" ? null : <>{reservations.map(({title,url}) =>
    <a key={url} href={url} target="_blank" rel="noreferrer">{title || url}</a>)}</>;
  const external = (label: string, path: string) => (
    <a
      href={new URL(path, hotel.officialUrl).href}
      target="_blank"
      rel="noreferrer"
    >
      {label}
      <ArrowUpRight size={15} />
    </a>
  );
  return (
    <div className={`hospitality-links hospitality-${section}`}>
      <button
        className="nav-row video-row"
        onClick={() => {
          onStop();
          setVideo(true);
        }}
      >
        <Video size={21} />
        <span>{say("Maadi Events Experience Video", "Maadi 酒店体验视频")}</span>
        <ArrowUpRight size={17} />
      </button>
      <details className="discover-links">
        <summary><Compass size={21} />{say("Discover More", "了解更多")}<ChevronRight size={18} /></summary>
        {external(say("Hotel website & reservations", "酒店官网与预订"), "")}
        {external(say("Dining & reservations", "餐饮与预订"), "dining/")}
        {reservations.map((link) => (
          <a key={link.url} href={link.url} target="_blank" rel="noreferrer">
            {link.title}
            <ArrowUpRight size={15} />
          </a>
        ))}
        {external(say("Meetings & events", "会议与活动"), "events/")}
      </details>
      <details className="social-links" open>
        <summary><UserRound size={21} />{say("Social Pages", "社交主页")}</summary>
        <div className="social-icons">
          <a href={hotel.linkedinUrl} target="_blank" rel="noreferrer" aria-label="Hilton Cairo Nile Maadi on LinkedIn"><span className="linkedin-mark">in</span></a>
        </div>
      </details>
      <details className="address-links" open>
        <summary><MapPin size={21} />{say("Address", "地址")}</summary>
        <p>
          <MapPin size={15} />
          {hotel.address}
        </p>
        <iframe
          title="Hilton Cairo Nile Maadi location"
          loading="lazy"
          src={`https://maps.google.com/maps?q=${encodeURIComponent(hotel.name + " " + hotel.address)}&output=embed`}
          referrerPolicy="no-referrer-when-downgrade"
        />
        <a
          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(hotel.name + " " + hotel.address)}`}
          target="_blank"
          rel="noreferrer"
        >
          {say("Open in Maps", "在地图中打开")}
          <ArrowUpRight size={15} />
        </a>
        <a href={`mailto:${hotel.email}`}>{hotel.email}</a>
      </details>
      {video && (
        <Dialog
          title={say(
            "Hilton Cairo Nile Maadi · Opening film",
            "Hilton Cairo Nile Maadi · 开业短片",
          )}
          onClose={() => setVideo(false)}
        >
          <iframe
            className="hotel-film"
            src={`${hotel.videoUrl}?autoplay=1&rel=0`}
            title="Maadi opening film by NAV3D"
            allow="autoplay; fullscreen; picture-in-picture"
            allowFullScreen
          />
          <p>{say("Opening film by NAV3D.", "NAV3D 发布的酒店开业短片。")}</p>
          <a
            className="original-link"
            href={hotel.videoWatchUrl}
            target="_blank"
            rel="noreferrer"
          >
            {say("Watch on YouTube", "在 YouTube 观看")}
            <ArrowUpRight size={15} />
          </a>
        </Dialog>
      )}
    </div>
  );
}
