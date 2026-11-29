import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  Camera,
  ExternalLink,
  Gauge,
  Layers3,
  Maximize,
  Pause,
  Play,
  Radar,
  RotateCcw,
  Ruler,
  SkipForward,
  SlidersHorizontal,
  Timer,
  Upload,
  Video,
  WifiOff,
} from "lucide-react";
import ProtectedRoute from "../components/ProtectedRoute";
import Sparkline from "../components/Sparkline";
import { ADAS_STANDALONE, adasGet, adasPost, adasUpload, adasUrl } from "../lib/adasApi";
import { loadCameraUrl, saveCameraUrl } from "../lib/deviceSettings";

const RISK = {
  CRITICAL: { text: "text-rose-300", dot: "bg-rose-400", pill: "pill-bad" },
  WARNING: { text: "text-amber-300", dot: "bg-amber-400", pill: "pill-warn" },
  CAUTION: { text: "text-sky-300", dot: "bg-sky-400", pill: "pill-info" },
  SAFE: { text: "text-emerald-300", dot: "bg-emerald-400", pill: "pill-ok" },
};

const EVENT_TONE = {
  CRITICAL: "text-rose-300",
  WARNING: "text-amber-300",
  LANE: "text-sky-300",
  ERROR: "text-rose-300",
  INFO: "text-ink-3",
};

const PRESETS = {
  performance: { process_size: 640, depth_interval: 4, jpeg_quality: 70 },
  balanced: { process_size: 960, depth_interval: 2, jpeg_quality: 80 },
  quality: { process_size: 1280, depth_interval: 1, jpeg_quality: 90 },
};

function fmtSeconds(sec) {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function Kpi({ label, value, unit, icon: Icon }) {
  return (
    <div className="card p-4">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-medium uppercase tracking-[0.1em] text-ink-3">{label}</span>
        <Icon size={12} className="text-ink-3" />
      </div>
      <div className="mt-2.5">
        <span className="text-[20px] font-medium leading-none tabular-nums text-ink">{value}</span>
        {unit && <span className="ml-1 text-[10px] text-ink-3">{unit}</span>}
      </div>
    </div>
  );
}

export default function AdasPage() {
  const [online, setOnline] = useState(false);
  const [checking, setChecking] = useState(true);
  const [state, setState] = useState(null);
  const [tel, setTel] = useState(null);
  const [events, setEvents] = useState([]);
  const [sources, setSources] = useState({ samples: [], uploads: [] });
  const [sourcePick, setSourcePick] = useState("");
  const [camIndex, setCamIndex] = useState("0");
  const [rtsp, setRtsp] = useState("");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [fpsHist, setFpsHist] = useState([]);
  const [frameStamp, setFrameStamp] = useState(Date.now());
  const [seek, setSeek] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [view, setView] = useState("perception");
  const [cameraUrl, setCameraUrl] = useState(loadCameraUrl);
  const [cameraDraft, setCameraDraft] = useState(loadCameraUrl);
  const [cameraFrame, setCameraFrame] = useState(0);

  const esRef = useRef(null);
  const fileRef = useRef(null);
  const videoRef = useRef(null);

  const loadSources = useCallback(async () => {
    try {
      const res = await adasGet("/api/samples");
      setSources({ samples: res.samples || [], uploads: res.uploads || [] });
    } catch {
      /* service offline — the banner already covers it */
    }
  }, []);

  const connect = useCallback(() => {
    esRef.current?.close();
    setChecking(true);

    adasGet("/api/state")
      .then((s) => {
        setState(s);
        setEvents(s.events || []);
        setOnline(true);
      })
      .catch(() => setOnline(false))
      .finally(() => setChecking(false));

    const es = new EventSource(adasUrl("/api/stream"));
    es.onopen = () => {
      setOnline(true);
      setError(null);
    };
    es.onerror = () => setOnline(false);
    es.onmessage = (e) => {
      try {
        const payload = JSON.parse(e.data);
        if (payload.tel) setTel(payload.tel);
        if (payload.state) setState(payload.state);
        if (payload.events?.length) {
          setEvents((prev) => [...prev, ...payload.events].slice(-120));
        }
        setOnline(true);
      } catch {
        /* ignore malformed frames */
      }
    };
    esRef.current = es;
  }, []);

  useEffect(() => {
    connect();
    loadSources();
    const t = setInterval(() => setFrameStamp(Date.now()), 1000);
    return () => {
      esRef.current?.close();
      clearInterval(t);
    };
  }, [connect, loadSources]);

  useEffect(() => {
    if (typeof tel?.fps === "number") {
      setFpsHist((prev) => [...prev, tel.fps].slice(-60));
    }
  }, [tel]);

  useEffect(() => {
    if (state && !dragging) setSeek(state.progress || 0);
  }, [state, dragging]);

  async function control(action, extra = {}) {
    try {
      const s = await adasPost("/api/control", { action, ...extra });
      if (s?.source !== undefined) setState(s);
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }

  async function selectObject(id) {
    const next = state?.selected === id ? null : id;
    try {
      const res = await adasPost("/api/select", { id: next });
      setState((prev) => (prev ? { ...prev, selected: res.selected } : prev));
    } catch (e) {
      setError(e.message);
    }
  }

  async function applySource(payload) {
    setBusy(true);
    try {
      const res = await adasPost("/api/source", payload);
      if (res.state) setState(res.state);
      setError(null);
      loadSources();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  function applyPickedSource() {
    if (!sourcePick) return;
    const [type, ...rest] = sourcePick.split(":");
    applySource({ type, name: rest.join(":") });
  }

  async function onUpload(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      await adasUpload(file);
      const s = await adasGet("/api/state");
      setState(s);
      setError(null);
      loadSources();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function applyCameraFeed() {
    const url = saveCameraUrl(cameraDraft);
    if (!url) return;
    setCameraUrl(url);
    setCameraDraft(url);
    setCameraFrame((k) => k + 1);
  }

  async function runAdasOnCamera() {
    const url = saveCameraUrl(cameraDraft);
    if (!url) return;
    setCameraUrl(url);
    setCameraDraft(url);
    await applySource({ type: "rtsp", url });
    setView("perception");
  }

  async function updateSetting(key, value) {
    setState((prev) => (prev ? { ...prev, settings: { ...prev.settings, [key]: value } } : prev));
    try {
      const settings = await adasPost("/api/settings", { [key]: value });
      setState((prev) => (prev ? { ...prev, settings } : prev));
    } catch (e) {
      setError(e.message);
    }
  }

  async function applyPreset(name) {
    const preset = PRESETS[name];
    try {
      const settings = await adasPost("/api/settings", preset);
      setState((prev) => (prev ? { ...prev, settings } : prev));
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }

  async function toggleRecording() {
    try {
      const res = await adasPost("/api/record", { on: !state?.recording });
      setState((prev) => (prev ? { ...prev, recording: res.recording } : prev));
    } catch (e) {
      setError(e.message);
    }
  }

  function fullscreen() {
    videoRef.current?.requestFullscreen?.();
  }

  const settings = state?.settings;
  const totalSec = state?.src_fps ? (state.total_frames || 0) / state.src_fps : 0;
  const currentSec = totalSec * seek;
  const worst = tel?.worst || "SAFE";
  const risk = RISK[worst] || RISK.SAFE;
  const counts = tel?.risk_counts || { CRITICAL: 0, WARNING: 0, CAUTION: 0, SAFE: 0 };
  const objects = tel?.objects || [];
  const uniqueCount = tel?.total_unique ? Object.values(tel.total_unique).reduce((a, b) => a + b, 0) : 0;

  return (
    <ProtectedRoute allowedRoles={["admin", "owner"]}>
      <div className="page">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="eyebrow">ADAS</div>
            <h1 className="h1 mt-1.5">Perception console</h1>
            <p className="muted mt-1.5">
              YOLOv8 tracking, monocular depth, lane detection and time-to-collision risk — running on the ADAS engine.
            </p>
          </div>
          <div className="flex items-center gap-2 self-start sm:self-auto">
            <span className={`pill ${online ? "pill-ok" : "pill-bad"}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${online ? "animate-pulse bg-emerald-400" : "bg-rose-400"}`} />
              {online ? "Engine online" : "Offline"}
            </span>
            <span className="pill pill-info">{tel?.device || state?.device || "—"}</span>
            <a href={ADAS_STANDALONE} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm" title="Open the standalone dashboard">
              <ExternalLink size={13} />
            </a>
          </div>
        </div>

        {!online && (
          <div className="card flex flex-col gap-3 border-amber-500/25 bg-amber-500/[0.04] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <WifiOff size={16} className="mt-0.5 shrink-0 text-amber-300" />
              <div>
                <div className="text-[13px] font-medium text-amber-200">ADAS service not reachable</div>
                <div className="mt-0.5 text-[12px] text-ink-3">
                  Start it with <code className="rounded bg-white/[0.06] px-1 py-0.5 font-mono text-[11px] text-ink-2">adas-dashboard\run.bat</code>{" "}
                  (or <code className="rounded bg-white/[0.06] px-1 py-0.5 font-mono text-[11px] text-ink-2">python adas-dashboard/app.py</code>) and retry.
                </div>
              </div>
            </div>
            <button onClick={connect} className="btn btn-sm self-start sm:self-auto">
              <RotateCcw size={12} />
              Retry
            </button>
          </div>
        )}

        {error && (
          <div className="card border-rose-500/30 bg-rose-500/[0.06] px-4 py-3 text-[12px] text-rose-300">{error}</div>
        )}

        <div className="card p-5">
          <div className="flex items-center gap-2">
            <Video size={14} className="text-ink-3" />
            <span className="h2">Source</span>
            <span className="ml-auto text-[11px] text-ink-3">{state?.source?.name || "No source"}</span>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-4">
            <div>
              <label className="label">Video library</label>
              <div className="flex gap-2">
                <select value={sourcePick} onChange={(e) => setSourcePick(e.target.value)} className="select h-9 min-w-0 flex-1">
                  <option value="">Select a video…</option>
                  {sources.samples.map((s) => (
                    <option key={`samples:${s.name}`} value={`samples:${s.name}`}>Sample · {s.name}</option>
                  ))}
                  {sources.uploads.map((s) => (
                    <option key={`uploads:${s.name}`} value={`uploads:${s.name}`}>Upload · {s.name}</option>
                  ))}
                </select>
                <button onClick={applyPickedSource} disabled={busy || !sourcePick} className="btn btn-sm">
                  Load
                </button>
              </div>
            </div>

            <div>
              <label className="label">Upload a clip</label>
              <input ref={fileRef} type="file" accept="video/*" className="hidden" onChange={onUpload} />
              <button onClick={() => fileRef.current?.click()} disabled={busy} className="btn w-full">
                <Upload size={13} />
                Choose file
              </button>
            </div>

            <div>
              <label className="label">Local camera</label>
              <div className="flex gap-2">
                <input value={camIndex} onChange={(e) => setCamIndex(e.target.value)} className="input h-9 w-20" inputMode="numeric" />
                <button onClick={() => applySource({ type: "camera", index: Number(camIndex) || 0 })} disabled={busy} className="btn btn-sm flex-1">
                  Connect
                </button>
              </div>
            </div>

            <div>
              <label className="label">Network stream</label>
              <div className="flex gap-2">
                <input value={rtsp} onChange={(e) => setRtsp(e.target.value)} placeholder="rtsp://…" className="input h-9 min-w-0 flex-1" />
                <button onClick={() => rtsp.trim() && applySource({ type: "rtsp", url: rtsp.trim() })} disabled={busy || !rtsp.trim()} className="btn btn-sm">
                  Open
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-4">
            <div className="card overflow-hidden">
              <div className="card-head flex-wrap">
                <div className="flex min-w-0 items-center gap-2">
                  <span className={`h-1.5 w-1.5 rounded-full ${online ? "animate-pulse bg-rose-400" : "bg-ink-3"}`} />
                  <span className="truncate text-[12px] font-medium text-ink-2">
                    {state?.source?.name || "Live feed"}
                  </span>
                  {state?.source?.width ? (
                    <span className="hidden text-[10px] text-ink-3 sm:inline">
                      {state.source.width}×{state.source.height} · {state.source.fps ?? "—"} fps
                    </span>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center rounded-[4px] border border-line p-0.5" role="tablist" aria-label="Feed view">
                    {[
                      ["perception", "Perception"],
                      ["camera", "Camera"],
                    ].map(([key, label]) => (
                      <button
                        key={key}
                        role="tab"
                        aria-selected={view === key}
                        onClick={() => setView(key)}
                        className={`rounded-[3px] px-2 py-1 text-[10px] font-medium uppercase tracking-[0.06em] transition-colors ${
                          view === key ? "bg-white/[0.08] text-ink" : "text-ink-3 hover:text-ink"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {state?.recording && <span className="pill pill-bad">Recording</span>}
                  <span className="pill pill-info">{tel ? `${tel.fps?.toFixed?.(1) ?? "—"} fps` : "—"}</span>
                </div>
              </div>

              {view === "camera" && (
                <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-3 py-2">
                  <input
                    value={cameraDraft}
                    onChange={(e) => setCameraDraft(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && applyCameraFeed()}
                    placeholder="Camera IP · 192.168.233.18"
                    className="input h-7 min-w-0 flex-1 border-white/10 bg-canvas/70 px-2 font-mono text-[11px]"
                    aria-label="Vehicle camera URL"
                  />
                  <button onClick={applyCameraFeed} className="btn btn-sm h-7 px-2.5 text-[11px]">
                    Apply
                  </button>
                  <button
                    onClick={runAdasOnCamera}
                    disabled={busy || !online}
                    className="btn btn-sm h-7 px-2.5 text-[11px]"
                    title="Restart the ADAS engine on this camera stream"
                  >
                    Run ADAS
                  </button>
                  <a
                    href={cameraUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-ghost btn-sm h-7 w-7 px-0"
                    title="Open camera feed in a new tab"
                  >
                    <ExternalLink size={12} />
                  </a>
                  <button onClick={fullscreen} className="btn btn-ghost btn-sm h-7 w-7 px-0" title="Fullscreen">
                    <Maximize size={12} />
                  </button>
                </div>
              )}

              <div ref={videoRef} className="relative aspect-video w-full bg-black">
                {view === "perception" ? (
                  <>
                    <img
                      src={adasUrl("/video_feed")}
                      alt="ADAS annotated video"
                      className="h-full w-full object-contain"
                      onError={() => setOnline(false)}
                    />
                    {!online && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 px-6 text-center">
                        <Radar size={22} className="text-ink-3" />
                        <div className="text-[12px] text-ink-2">
                          {checking ? "Connecting to ADAS engine…" : "Engine offline"}
                        </div>
                      </div>
                    )}
                    {tel && online && (
                      <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-1.5">
                        <span className={`pill ${risk.pill}`}>{worst}</span>
                        <span className="pill pill-info">{tel.obj_count} objects</span>
                        <span className="pill pill-info">Lane {tel.lane?.state}</span>
                      </div>
                    )}
                  </>
                ) : (
                  <iframe
                    key={`${cameraUrl}-${cameraFrame}`}
                    src={cameraUrl}
                    title="Vehicle camera live feed"
                    className="h-full w-full border-0"
                    scrolling="no"
                  />
                )}
              </div>

              {view === "perception" && (
              <div className="border-t border-line px-4 py-3">
                <div className="flex items-center gap-3">
                  <span className="w-10 text-right font-mono text-[10px] tabular-nums text-ink-3">{fmtSeconds(currentSec)}</span>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.001"
                    value={seek}
                    disabled={!state?.source?.seekable}
                    onChange={(e) => {
                      setDragging(true);
                      setSeek(parseFloat(e.target.value));
                    }}
                    onMouseUp={() => {
                      setDragging(false);
                      control("seek", { pos: seek });
                    }}
                    onTouchEnd={() => {
                      setDragging(false);
                      control("seek", { pos: seek });
                    }}
                    className="slider w-full disabled:opacity-40"
                  />
                  <span className="w-10 font-mono text-[10px] tabular-nums text-ink-3">{fmtSeconds(totalSec)}</span>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button onClick={() => control(state?.paused ? "play" : "pause")} className="btn btn-sm">
                    {state?.paused ? <Play size={13} /> : <Pause size={13} />}
                    {state?.paused ? "Play" : "Pause"}
                  </button>
                  <button onClick={() => control("step")} className="btn btn-sm" title="Step one frame">
                    <SkipForward size={13} />
                  </button>
                  <button onClick={() => control("restart")} className="btn btn-sm" title="Restart">
                    <RotateCcw size={13} />
                  </button>
                  <button onClick={toggleRecording} className={`btn btn-sm ${state?.recording ? "btn-danger" : ""}`}>
                    <Camera size={13} />
                    {state?.recording ? "Stop recording" : "Record"}
                  </button>
                  <a href={adasUrl("/api/snapshot")} className="btn btn-sm">
                    Snapshot
                  </a>
                  <button onClick={fullscreen} className="btn btn-sm" title="Fullscreen">
                    <Maximize size={13} />
                  </button>
                  <span className="ml-auto text-[11px] text-ink-3">
                    {state?.paused ? "Paused" : state?.ended ? "Ended" : "Playing"}
                    {tel ? ` · ${tel.latency_ms} ms` : ""}
                  </span>
                </div>
              </div>
              )}
            </div>

            <div className="card overflow-hidden">
              <div className="card-head">
                <span className="h2">Detected objects</span>
                <span className="pill pill-info">{objects.length}</span>
              </div>
              <div className="max-h-[320px] overflow-auto">
                <table className="table">
                  <thead className="sticky top-0 bg-surface">
                    <tr>
                      <th className="th">ID</th>
                      <th className="th">Class</th>
                      <th className="th">Distance</th>
                      <th className="th">TTC</th>
                      <th className="th">Risk</th>
                      <th className="th">Conf.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {objects.map((o) => {
                      const tone = RISK[o.risk] || RISK.SAFE;
                      const selected = state?.selected === o.id;
                      return (
                        <tr
                          key={o.id}
                          onClick={() => selectObject(o.id)}
                          className={`row-hover cursor-pointer ${selected ? "bg-accent/10" : ""}`}
                        >
                          <td className="td font-mono text-[11px] text-ink-3">#{o.id}</td>
                          <td className="td text-ink">{o.cls}</td>
                          <td className="td tabular-nums">{o.dist?.toFixed?.(1)} m</td>
                          <td className="td tabular-nums">{o.ttc ? `${o.ttc.toFixed(1)} s` : "—"}</td>
                          <td className="td">
                            <span className="inline-flex items-center gap-1.5">
                              <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />
                              <span className={`text-[10px] font-medium uppercase tracking-[0.08em] ${tone.text}`}>{o.risk}</span>
                            </span>
                          </td>
                          <td className="td tabular-nums">{Math.round((o.conf || 0) * 100)}%</td>
                        </tr>
                      );
                    })}
                    {objects.length === 0 && (
                      <tr>
                        <td className="px-4 py-10 text-center text-[12px] text-ink-3" colSpan={6}>
                          {online ? "No objects in the current frame." : "Waiting for the engine."}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {[
                { title: "Depth map", src: adasUrl(`/api/depth.jpg?t=${frameStamp}`), icon: Layers3 },
                { title: "Point cloud", src: adasUrl(`/api/pointcloud.jpg?t=${frameStamp}`), icon: Radar },
              ].map((view) => (
                <div key={view.title} className="card overflow-hidden">
                  <div className="flex items-center gap-1.5 border-b border-line px-3 py-2 text-[11px] font-medium text-ink-2">
                    <view.icon size={12} className="text-ink-3" />
                    {view.title}
                    <span className="ml-auto text-[10px] text-ink-3">{tel?.depth?.mode || "—"}</span>
                  </div>
                  <div className="aspect-video w-full bg-black">
                    {online ? (
                      <img src={view.src} alt={view.title} className="h-full w-full object-contain" />
                    ) : (
                      <div className="flex h-full items-center justify-center text-[11px] text-ink-3">No data</div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <div className="card p-5">
              <div className="eyebrow">Threat level</div>
              <div className="mt-3 flex items-center gap-2.5">
                <span className={`h-2 w-2 rounded-full ${risk.dot}`} />
                <span className={`text-[26px] font-medium leading-none tracking-tight ${risk.text}`}>{worst}</span>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2">
                {["CRITICAL", "WARNING", "CAUTION", "SAFE"].map((k) => (
                  <div key={k} className="rounded-[4px] border border-line/70 bg-canvas px-2.5 py-2">
                    <div className="flex items-center gap-1.5">
                      <span className={`h-1.5 w-1.5 rounded-full ${RISK[k].dot}`} />
                      <span className="text-[9px] uppercase tracking-[0.08em] text-ink-3">{k}</span>
                    </div>
                    <div className="mt-0.5 text-[15px] tabular-nums text-ink">{counts[k] ?? 0}</div>
                  </div>
                ))}
              </div>
              <div className="mt-4 space-y-2 border-t border-line pt-3 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-ink-3">Lane</span>
                  <span className={tel?.lane?.state?.includes("DEP") ? "text-rose-300" : "text-ink-2"}>{tel?.lane?.state || "—"}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-ink-3">Depth</span>
                  <span className="text-ink-2">{tel?.depth?.ready ? "MiDaS" : tel?.depth?.on ? "Loading" : "Geometric"}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-ink-3">Device</span>
                  <span className="text-ink-2">{tel?.device || "—"}</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Kpi label="Objects" value={tel?.obj_count ?? "—"} icon={Activity} />
              <Kpi label="Nearest" value={tel?.nearest_m ? tel.nearest_m.toFixed(1) : "—"} unit="m" icon={Ruler} />
              <Kpi label="Min TTC" value={tel?.min_ttc ? tel.min_ttc.toFixed(1) : "—"} unit="s" icon={Timer} />
              <Kpi label="Tracked" value={uniqueCount || "—"} icon={Gauge} />
            </div>

            <div className="card p-4">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-medium uppercase tracking-[0.1em] text-ink-3">Pipeline</span>
                <span className="font-mono text-[11px] text-ink-2">{tel?.fps?.toFixed?.(1) ?? "—"} fps · {tel?.latency_ms ?? "—"} ms</span>
              </div>
              <div className="mt-2">
                <Sparkline data={fpsHist} color="#9fa3fc" height={40} />
              </div>
            </div>

            <div className="card overflow-hidden">
              <div className="card-head">
                <span className="h2">Event log</span>
                <span className="pill pill-info">{events.length}</span>
              </div>
              <div className="max-h-[300px] overflow-auto">
                {events.length === 0 ? (
                  <div className="px-4 py-8 text-center text-[12px] text-ink-3">No events yet.</div>
                ) : (
                  <ul className="divide-y divide-white/[0.04]">
                    {[...events].reverse().map((ev) => (
                      <li key={ev.id} className="flex items-start gap-2.5 px-4 py-2.5">
                        <span className="mt-0.5 font-mono text-[10px] tabular-nums text-ink-3">{ev.time}</span>
                        <span className={`text-[10px] font-medium uppercase tracking-[0.06em] ${EVENT_TONE[ev.level] || "text-ink-3"} w-16 shrink-0`}>
                          {ev.level}
                        </span>
                        <span className="min-w-0 flex-1 text-[11px] leading-relaxed text-ink-2">{ev.msg}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <details className="card overflow-hidden" open>
              <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-3.5">
                <span className="flex items-center gap-2">
                  <SlidersHorizontal size={13} className="text-ink-3" />
                  <span className="h2">Perception settings</span>
                </span>
                <span className="text-[10px] uppercase tracking-[0.08em] text-ink-3">Advanced</span>
              </summary>

              {settings ? (
                <div className="space-y-4 border-t border-line px-5 py-4">
                  <div>
                    <div className="label">Preset</div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {Object.keys(PRESETS).map((p) => (
                        <button key={p} onClick={() => applyPreset(p)} className="btn btn-sm capitalize">
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                    {[
                      ["show_boxes", "Boxes"],
                      ["show_info", "Labels"],
                      ["show_trails", "Trails"],
                      ["show_lanes", "Lanes"],
                      ["show_seg", "Segmentation"],
                      ["show_hud", "HUD"],
                      ["depth_enabled", "Depth"],
                      ["lane_enabled", "Lane module"],
                      ["seg_enabled", "Seg module"],
                      ["realtime_sync", "Real-time"],
                      ["loop", "Loop video"],
                    ].map(([key, label]) => (
                      <label key={key} className="flex cursor-pointer items-center justify-between py-1">
                        <span className="text-[11px] text-ink-3">{label}</span>
                        <input
                          type="checkbox"
                          checked={!!settings[key]}
                          onChange={(e) => updateSetting(key, e.target.checked)}
                          className="h-3.5 w-3.5 accent-[#3444DA]"
                        />
                      </label>
                    ))}
                  </div>

                  <div className="space-y-3 border-t border-line pt-3">
                    {[
                      ["yolo_conf", "Confidence", 0.1, 0.9, 0.05, (v) => v.toFixed(2)],
                      ["ttc_warn", "Warning TTC", 1, 8, 0.5, (v) => `${v}s`],
                      ["ttc_caution", "Caution TTC", 2, 12, 0.5, (v) => `${v}s`],
                      ["speed", "Playback speed", 0.25, 2, 0.25, (v) => `${v}×`],
                    ].map(([key, label, min, max, step, fmt]) => (
                      <div key={key}>
                        <div className="mb-1 flex items-center justify-between text-[10px] uppercase tracking-[0.08em] text-ink-3">
                          <span>{label}</span>
                          <span className="font-mono text-ink-2">{fmt(Number(settings[key]))}</span>
                        </div>
                        <input
                          type="range"
                          min={min}
                          max={max}
                          step={step}
                          value={settings[key]}
                          onChange={(e) => updateSetting(key, parseFloat(e.target.value))}
                          className="slider w-full"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="border-t border-line px-5 py-6 text-center text-[12px] text-ink-3">
                  Settings load when the engine connects.
                </div>
              )}
            </details>
          </div>
        </div>
      </div>
    </ProtectedRoute>
  );
}