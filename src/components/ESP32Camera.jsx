import { useRef, useState } from "react";
import { Camera, ExternalLink, Maximize, RefreshCw } from "lucide-react";
import { loadCameraUrl, saveCameraUrl } from "../lib/deviceSettings";

export default function ESP32Camera({ title = "Front camera", className = "" }) {
  const [applied, setApplied] = useState(loadCameraUrl);
  const [draft, setDraft] = useState(loadCameraUrl);
  const [frameKey, setFrameKey] = useState(0);
  const [error, setError] = useState(false);
  const shellRef = useRef(null);

  function apply() {
    const url = saveCameraUrl(draft);
    if (!url) return;
    setApplied(url);
    setDraft(url);
    setError(false);
    setFrameKey((k) => k + 1);
  }

  function reload() {
    setError(false);
    setFrameKey((k) => k + 1);
  }

  function fullscreen() {
    shellRef.current?.requestFullscreen?.().catch(() => {});
  }

  return (
    <div ref={shellRef} className={`card overflow-hidden bg-black ${className}`}>
      <div className="flex items-center justify-between gap-2 border-b border-line bg-surface px-3 py-2">
        <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-ink-2">
          <Camera size={12} className="shrink-0 text-ink-3" />
          <span className="truncate">{title}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="flex items-center gap-1.5">
            <span className={`h-1.5 w-1.5 rounded-full ${error ? "bg-rose-400" : "animate-pulse bg-emerald-400"}`} />
            <span className="text-[10px] uppercase tracking-[0.08em] text-ink-3">{error ? "No signal" : "Live"}</span>
          </span>
          <button onClick={reload} className="text-ink-3 transition-colors hover:text-ink" title="Reload feed" aria-label="Reload feed">
            <RefreshCw size={12} />
          </button>
          <button onClick={fullscreen} className="text-ink-3 transition-colors hover:text-ink" title="Fullscreen" aria-label="Fullscreen">
            <Maximize size={13} />
          </button>
          <a
            href={applied}
            target="_blank"
            rel="noopener noreferrer"
            className="text-ink-3 transition-colors hover:text-ink"
            title="Open feed in a new tab"
          >
            <ExternalLink size={13} />
          </a>
        </div>
      </div>

      <div className="flex items-center gap-1.5 border-b border-line bg-surface px-3 py-1.5">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && apply()}
          placeholder="Camera IP · 192.168.233.18"
          className="input h-7 flex-1 border-white/10 bg-canvas/70 px-2 font-mono text-[11px]"
          aria-label="Camera URL"
        />
        <button onClick={apply} className="btn btn-sm h-7 px-2.5 text-[11px]">
          Apply
        </button>
      </div>

      <div className="relative aspect-video w-full bg-black">
        {!error ? (
          <iframe
            key={`${applied}-${frameKey}`}
            src={applied}
            title={`${title} feed`}
            className="h-full w-full border-0"
            scrolling="no"
            onError={() => setError(true)}
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
            <div className="text-[13px] text-ink-2">Camera unreachable</div>
            <p className="max-w-[280px] text-[11px] leading-relaxed text-ink-3">
              Check that the camera is powered, on the same network as this dashboard, and that the IP is correct.
            </p>
            <button onClick={reload} className="btn btn-sm mt-1">
              <RefreshCw size={12} />
              Retry
            </button>
          </div>
        )}
      </div>
    </div>
  );
}