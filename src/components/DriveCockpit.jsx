import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  Maximize,
  Minus,
  Plus,
  Square,
  Target,
  Wifi,
} from "lucide-react";
import { adasPost, adasUrl } from "../lib/adasApi";
import {
  CAMERA_URL_KEY,
  loadCameraUrl,
  loadControlIp,
  loadTargetSpeed,
  saveCameraUrl,
  saveControlIp,
  saveTargetSpeed,
} from "../lib/deviceSettings";

const PWM_MAX = 1023;
const MAX_KMH = 20;
const pwmFor = (kmh) => Math.round((kmh / MAX_KMH) * PWM_MAX);

const RISK = {
  CRITICAL: { text: "text-rose-300", dot: "bg-rose-400" },
  WARNING: { text: "text-amber-300", dot: "bg-amber-400" },
  CAUTION: { text: "text-sky-300", dot: "bg-sky-400" },
  SAFE: { text: "text-emerald-300", dot: "bg-emerald-400" },
};

function RailStat({ label, value, unit, tone = "text-ink" }) {
  return (
    <div className="rounded-md border border-line bg-canvas px-2.5 py-2">
      <div className="text-[9px] font-medium uppercase tracking-[0.1em] text-ink-3">{label}</div>
      <div className="mt-0.5 truncate">
        <span className={`text-[15px] font-medium tabular-nums ${tone}`}>{value}</span>
        {unit && <span className="ml-1 text-[9px] text-ink-3">{unit}</span>}
      </div>
    </div>
  );
}

export default function DriveCockpit() {
  const [ipDraft, setIpDraft] = useState(loadControlIp);
  const [ip, setIp] = useState(loadControlIp);
  const [link, setLink] = useState("idle");
  const [speed, setSpeed] = useState(loadTargetSpeed);
  const [moving, setMoving] = useState("stop");
  const [steer, setSteer] = useState("center");
  const [liveSpeed, setLiveSpeed] = useState(null);

  const [cameraUrl, setCameraUrl] = useState(loadCameraUrl);
  const [cameraDraft, setCameraDraft] = useState(loadCameraUrl);
  const [adas, setAdas] = useState("idle");
  const [tel, setTel] = useState(null);
  const [events, setEvents] = useState([]);

  const wsRef = useRef(null);
  const retryRef = useRef(null);
  const wantedRef = useRef("");
  const mountedRef = useRef(false);
  const esRef = useRef(null);
  const feedRef = useRef(null);

  const connect = useCallback((raw) => {
    const target = saveControlIp(raw);
    if (!target) return;

    wantedRef.current = target;
    clearTimeout(retryRef.current);
    try {
      wsRef.current?.close();
    } catch {
      /* already closed */
    }

    setLink("connecting");
    let ws;
    try {
      ws = new WebSocket(`ws://${target}:81`);
    } catch {
      setLink("closed");
      return;
    }

    ws.onopen = () => {
      if (wsRef.current !== ws) return;
      setLink("open");
      setIp(target);
      setIpDraft(target);
    };
    ws.onclose = () => {
      if (wsRef.current !== ws) return;
      setLink("closed");
      setMoving("stop");
      setLiveSpeed(null);
      if (!mountedRef.current || wantedRef.current !== target) return;
      retryRef.current = setTimeout(() => connect(target), 4000);
    };
    ws.onerror = () => {};
    ws.onmessage = (event) => {
      let data;
      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }
      if (data?.type !== "status") return;
      if (data.drive?.direction) setMoving(data.drive.direction);
      if (data.drive?.direction === "stop") setLiveSpeed(null);
      else if (typeof data.drive?.speed === "number") setLiveSpeed((data.drive.speed / PWM_MAX) * MAX_KMH);
      if (data.steer?.direction) setSteer(data.steer.direction);
    };
    wsRef.current = ws;
  }, []);

  const openAdasStream = useCallback(() => {
    esRef.current?.close();
    const es = new EventSource(adasUrl("/api/stream"));
    es.onopen = () => setAdas("live");
    es.onerror = () => setAdas("offline");
    es.onmessage = (event) => {
      let payload;
      try {
        payload = JSON.parse(event.data);
      } catch {
        return;
      }
      if (payload.tel) setTel(payload.tel);
      if (payload.events?.length) setEvents((prev) => [...prev, ...payload.events].slice(-40));
    };
    esRef.current = es;
  }, []);

  const startAdas = useCallback(
    async (url) => {
      esRef.current?.close();
      esRef.current = null;
      setAdas("linking");
      setTel(null);
      setEvents([]);
      try {
        const res = await adasPost("/api/source", { type: "rtsp", url });
        if (!res?.ok) throw new Error(res?.error || "source rejected");
        openAdasStream();
      } catch {
        setAdas("offline");
      }
    },
    [openAdasStream]
  );

  useEffect(() => {
    mountedRef.current = true;
    const saved = loadControlIp();
    if (saved) connect(saved);
    let savedCamera = null;
    try {
      savedCamera = localStorage.getItem(CAMERA_URL_KEY);
    } catch {
      /* private mode */
    }
    if (savedCamera) startAdas(savedCamera);
    return () => {
      mountedRef.current = false;
      clearTimeout(retryRef.current);
      wantedRef.current = "";
      esRef.current?.close();
      esRef.current = null;
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: "drive", direction: "stop", speed: 0 }));
          ws.send(JSON.stringify({ type: "steer", direction: "center" }));
        } catch {
          /* closing anyway */
        }
      }
      try {
        ws?.close();
      } catch {
        /* already closed */
      }
      wsRef.current = null;
    };
  }, [connect, startAdas]);

  const send = useCallback((payload) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(payload));
    return true;
  }, []);

  const stopAll = useCallback(() => {
    send({ type: "drive", direction: "stop", speed: 0 });
    send({ type: "steer", direction: "center" });
    setMoving("stop");
    setSteer("center");
    setLiveSpeed(null);
  }, [send]);

  function drive(direction) {
    let target = speed;
    if (target <= 0) {
      target = 5;
      setSpeed(target);
      saveTargetSpeed(target);
    }
    if (send({ type: "drive", direction, speed: pwmFor(target) })) setMoving(direction);
  }

  function changeSpeed(delta) {
    const next = Math.min(MAX_KMH, Math.max(0, Math.round((speed + delta) * 2) / 2));
    setSpeed(next);
    saveTargetSpeed(next);
    if (moving !== "stop") send({ type: "drive", direction: moving, speed: pwmFor(next) });
  }

  const holdSteer = (direction) => () => {
    if (send({ type: "steer", direction })) setSteer(direction);
  };

  const releaseSteer = () => {
    if (send({ type: "steer", direction: "center" })) setSteer("center");
  };

  function applyCamera() {
    const url = saveCameraUrl(cameraDraft);
    if (!url) return;
    setCameraUrl(url);
    setCameraDraft(url);
    startAdas(url);
  }

  function fullscreen() {
    feedRef.current?.requestFullscreen?.().catch(() => {});
  }

  const linkOk = link === "open";
  const linkDot = linkOk ? "bg-emerald-400" : link === "connecting" ? "animate-pulse bg-amber-400" : "bg-rose-400";

  const counts = tel?.risk_counts || { CRITICAL: 0, WARNING: 0, CAUTION: 0, SAFE: 0 };
  const worst = tel?.worst || null;
  const riskTone = worst ? RISK[worst] || RISK.SAFE : null;
  const nearest = tel?.nearest_m != null ? tel.nearest_m.toFixed(1) : "—";
  const minTtc = tel?.min_ttc != null ? tel.min_ttc.toFixed(1) : "—";
  const objects = tel?.obj_count ?? "—";
  const lane = tel?.lane?.state || "—";
  const lastEvent = events.at(-1);

  const driveBtn = (direction, Icon, label, tone, active) => (
    <button
      onClick={() => drive(direction)}
      disabled={!linkOk}
      className={`flex h-10 items-center justify-center gap-1.5 rounded-md border text-[11px] font-medium uppercase tracking-[0.06em] transition-colors disabled:pointer-events-none disabled:opacity-40 ${
        active ? tone.active : `${tone.idle} hover:bg-white/[0.05]`
      }`}
      aria-label={label}
    >
      <Icon size={14} />
      {label}
    </button>
  );

  return (
    <div className="grid grid-cols-1 gap-3 xl:grid-cols-[196px_minmax(0,1fr)_216px] xl:items-start">
      <div className="order-2 grid grid-cols-2 gap-2.5 xl:order-1 xl:grid-cols-1">
        <div className="card p-3">
          <div className="text-[9px] font-medium uppercase tracking-[0.1em] text-ink-3">Threat</div>
          <div className="mt-1.5 flex items-center gap-2">
            <span className={`h-2 w-2 rounded-full ${riskTone?.dot || "bg-ink-3"}`} />
            <span className={`text-[19px] font-medium leading-none tracking-tight ${riskTone?.text || "text-ink-3"}`}>
              {worst || "—"}
            </span>
          </div>
          <div className="mt-3 space-y-1.5">
            {["CRITICAL", "WARNING", "CAUTION", "SAFE"].map((k) => (
              <div key={k} className="flex items-center justify-between text-[10px]">
                <span className="flex items-center gap-1.5 text-ink-3">
                  <span className={`h-1 w-1 rounded-full ${RISK[k].dot}`} />
                  {k}
                </span>
                <span className="tabular-nums text-ink-2">{counts[k] ?? 0}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="card p-3">
          <div className="text-[9px] font-medium uppercase tracking-[0.1em] text-ink-3">Lane</div>
          <div className={`mt-1 text-[12px] font-medium ${lane.includes("DEP") ? "text-rose-300" : "text-ink-2"}`}>{lane}</div>
          <div className="mt-2 text-[9px] font-medium uppercase tracking-[0.1em] text-ink-3">Depth</div>
          <div className="mt-0.5 text-[12px] text-ink-2">
            {tel?.depth?.ready ? "MiDaS" : tel?.depth?.on ? "Loading" : "Geometric"}
          </div>
        </div>
      </div>

      <div className="order-1 space-y-3 xl:order-2">
        <div className="card overflow-hidden">
          <div className="flex items-center gap-1.5 border-b border-line px-2.5 py-1.5">
            <Camera size={12} className="shrink-0 text-ink-3" />
            <input
              value={cameraDraft}
              onChange={(e) => setCameraDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && applyCamera()}
              placeholder="Camera IP or stream URL"
              className="input h-7 min-w-0 flex-1 border-white/10 bg-canvas/70 px-2 font-mono text-[11px]"
              aria-label="Camera URL"
            />
            <button onClick={applyCamera} className="btn btn-sm h-7 px-2.5 text-[11px]">
              Apply
            </button>
            <button onClick={fullscreen} className="btn btn-ghost btn-sm h-7 w-7 px-0" title="Fullscreen" aria-label="Fullscreen">
              <Maximize size={12} />
            </button>
          </div>

          <div ref={feedRef} className="relative mx-auto aspect-video max-h-[44vh] w-full max-w-[620px] bg-black">
            {adas === "live" ? (
              <img
                src={adasUrl("/video_feed")}
                alt="ADAS camera view"
                className="h-full w-full object-contain"
                onError={() => {
                  setAdas("offline");
                  esRef.current?.close();
                  esRef.current = null;
                }}
              />
            ) : (
              <iframe
                key={cameraUrl}
                src={cameraUrl}
                title="Vehicle camera"
                className="h-full w-full border-0"
                scrolling="no"
              />
            )}
            {adas === "live" && (
              <span className="pointer-events-none absolute left-2 top-2 rounded-[3px] border border-white/15 bg-black/60 px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.1em] text-ink-2">
                ADAS
              </span>
            )}
          </div>
        </div>

        <div className="card p-3">
          <div className="flex items-center gap-2">
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${linkDot}`} title={linkOk ? "Car link active" : "Car link idle"} />
            <Wifi size={12} className="shrink-0 text-ink-3" />
            <input
              value={ipDraft}
              onChange={(e) => setIpDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && connect(ipDraft)}
              placeholder="Car IP · 192.168.1.50"
              className="input h-8 min-w-0 flex-1 font-mono text-[12px]"
              aria-label="Car WebSocket IP"
            />
            <button onClick={() => connect(ipDraft)} className="btn btn-sm h-8">
              {ip && ipDraft.trim() !== ip ? "Update" : "Link"}
            </button>
          </div>

          <div className="mt-2.5 grid grid-cols-3 gap-2">
            {driveBtn("forward", ArrowUp, "Forward", {
              idle: "border-emerald-500/25 bg-emerald-500/[0.06] text-emerald-300",
              active: "border-emerald-400/60 bg-emerald-500/20 text-emerald-200",
            }, moving === "forward")}
            <button
              onClick={stopAll}
              disabled={!linkOk}
              className="flex h-10 items-center justify-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-500/15 text-[11px] font-medium uppercase tracking-[0.06em] text-rose-200 transition-colors hover:bg-rose-500/25 disabled:pointer-events-none disabled:opacity-40"
              aria-label="Stop vehicle"
            >
              <Square size={13} />
              Stop
            </button>
            {driveBtn("backward", ArrowDown, "Back", {
              idle: "border-sky-500/25 bg-sky-500/[0.06] text-sky-300",
              active: "border-sky-400/60 bg-sky-500/20 text-sky-200",
            }, moving === "backward")}
          </div>

          <div className="mt-2 grid grid-cols-3 gap-2">
            <button
              onPointerDown={holdSteer("left")}
              onPointerUp={releaseSteer}
              onPointerLeave={releaseSteer}
              onPointerCancel={releaseSteer}
              onContextMenu={(e) => e.preventDefault()}
              disabled={!linkOk}
              className={`flex h-10 touch-none select-none items-center justify-center gap-1.5 rounded-md border text-[11px] font-medium uppercase tracking-[0.06em] transition-colors disabled:pointer-events-none disabled:opacity-40 ${
                steer === "left"
                  ? "border-amber-400/60 bg-amber-500/20 text-amber-200"
                  : "border-amber-500/25 bg-amber-500/[0.06] text-amber-300 hover:bg-white/[0.05]"
              }`}
              aria-label="Steer left"
            >
              <ArrowLeft size={14} />
              Left
            </button>
            <button
              onClick={releaseSteer}
              disabled={!linkOk}
              className={`flex h-10 items-center justify-center gap-1.5 rounded-md border text-[11px] font-medium uppercase tracking-[0.06em] transition-colors disabled:pointer-events-none disabled:opacity-40 ${
                steer === "center"
                  ? "border-line bg-white/[0.07] text-ink"
                  : "border-line bg-white/[0.02] text-ink-2 hover:bg-white/[0.05]"
              }`}
              aria-label="Center steering"
            >
              <Target size={13} />
              Center
            </button>
            <button
              onPointerDown={holdSteer("right")}
              onPointerUp={releaseSteer}
              onPointerLeave={releaseSteer}
              onPointerCancel={releaseSteer}
              onContextMenu={(e) => e.preventDefault()}
              disabled={!linkOk}
              className={`flex h-10 touch-none select-none items-center justify-center gap-1.5 rounded-md border text-[11px] font-medium uppercase tracking-[0.06em] transition-colors disabled:pointer-events-none disabled:opacity-40 ${
                steer === "right"
                  ? "border-sky-400/60 bg-sky-500/20 text-sky-200"
                  : "border-sky-500/25 bg-sky-500/[0.06] text-sky-300 hover:bg-white/[0.05]"
              }`}
              aria-label="Steer right"
            >
              Right
              <ArrowRight size={14} />
            </button>
          </div>

          <div className="mt-2 flex items-center justify-between gap-3 rounded-md border border-line bg-canvas px-3 py-1.5">
            <span className="text-[9px] font-medium uppercase tracking-[0.1em] text-ink-3">Speed</span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => changeSpeed(-0.5)}
                disabled={speed <= 0}
                className="flex h-7 w-7 items-center justify-center rounded-md border border-line text-ink-2 transition-colors hover:bg-white/[0.05] disabled:pointer-events-none disabled:opacity-30"
                aria-label="Decrease speed"
              >
                <Minus size={13} />
              </button>
              <div className="w-24 text-center">
                <span className="text-[17px] font-medium leading-none tabular-nums text-ink">{speed.toFixed(1)}</span>
                <span className="ml-1 text-[10px] text-ink-3">km/h</span>
              </div>
              <button
                onClick={() => changeSpeed(0.5)}
                disabled={speed >= MAX_KMH}
                className="flex h-7 w-7 items-center justify-center rounded-md border border-line text-ink-2 transition-colors hover:bg-white/[0.05] disabled:pointer-events-none disabled:opacity-30"
                aria-label="Increase speed"
              >
                <Plus size={13} />
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="order-3 grid grid-cols-2 gap-2.5 xl:grid-cols-1">
        <RailStat label="Nearest" value={nearest} unit={nearest === "—" ? "" : "m"} />
        <RailStat label="Min TTC" value={minTtc} unit={minTtc === "—" ? "" : "s"} />
        <RailStat label="Objects" value={objects} />
        <RailStat label="Vehicle" value={liveSpeed != null ? liveSpeed.toFixed(1) : "—"} unit={liveSpeed != null ? "km/h" : ""} />
        <div className="col-span-2 rounded-md border border-line bg-canvas px-2.5 py-2 xl:col-span-1">
          <div className="flex items-center justify-between">
            <span className="text-[9px] font-medium uppercase tracking-[0.1em] text-ink-3">Perception</span>
            <span className="text-[10px] tabular-nums text-ink-2">
              {tel?.fps != null ? `${tel.fps.toFixed(1)} fps` : "—"} · {tel?.latency_ms != null ? `${tel.latency_ms} ms` : "—"}
            </span>
          </div>
          <div className="mt-1 truncate text-[10px] text-ink-3" title={lastEvent?.msg}>
            {adas === "live"
              ? lastEvent
                ? `${lastEvent.time} ${lastEvent.msg}`
                : "Monitoring"
              : adas === "linking"
                ? "Starting perception…"
                : "ADAS not running on this feed"}
          </div>
        </div>
      </div>
    </div>
  );
}