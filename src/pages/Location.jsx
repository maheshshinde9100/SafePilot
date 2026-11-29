import { useEffect, useMemo, useState } from "react";
import { Navigation } from "lucide-react";
import { useSocket } from "../context/WebSocketContext";
import MapView from "../components/MapView";
import { getPath } from "../lib/dataService";

export default function LocationPage() {
  const { sensorData } = useSocket();
  const [path, setPath] = useState([]);

  useEffect(() => {
    (async () => {
      try {
        const p = await getPath(200);
        if (Array.isArray(p) && p.length) setPath(p);
      } catch (e) {
        console.warn("Failed to fetch path", e);
      }
    })();
  }, []);

  useEffect(() => {
    const loc = sensorData?.location;
    if (!loc || typeof loc.lat !== "number" || typeof loc.lng !== "number") return;
    setPath((prev) => {
      const last = prev[prev.length - 1];
      if (last && Math.abs(last.lat - loc.lat) < 1e-6 && Math.abs(last.lng - loc.lng) < 1e-6) return prev;
      const next = [...prev, loc];
      if (next.length > 300) next.shift();
      return next;
    });
  }, [sensorData]);

  const current = useMemo(() => sensorData?.location || path[path.length - 1], [sensorData, path]);

  return (
    <div className="page">
      <div>
        <div className="eyebrow">Telemetry</div>
        <h1 className="h1 mt-1.5">Vehicle location</h1>
        <p className="muted mt-1.5">Live position and the latest route of the selected rental vehicle.</p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_300px]">
        <MapView path={path} current={current} height={520} />

        <div className="space-y-4">
          <div className="card p-5">
            <div className="flex items-center justify-between">
              <span className="eyebrow">Current position</span>
              <Navigation size={13} className="text-accent-soft" />
            </div>
            <div className="mt-4 space-y-3">
              <div>
                <div className="text-[10px] uppercase tracking-[0.08em] text-ink-3">Latitude</div>
                <div className="mt-0.5 font-mono text-[14px] text-ink">
                  {typeof current?.lat === "number" ? current.lat.toFixed(6) : "—"}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-[0.08em] text-ink-3">Longitude</div>
                <div className="mt-0.5 font-mono text-[14px] text-ink">
                  {typeof current?.lng === "number" ? current.lng.toFixed(6) : "—"}
                </div>
              </div>
              <div className="flex items-center justify-between border-t border-line pt-3">
                <span className="text-[12px] text-ink-3">Route points</span>
                <span className="font-mono text-[13px] text-ink-2">{path.length}</span>
              </div>
            </div>
          </div>

          <div className="card p-5">
            <div className="eyebrow">Session</div>
            <div className="mt-3 space-y-2.5">
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-ink-3">Speed</span>
                <span className="tabular-nums text-ink-2">{sensorData?.speed ?? "—"} km/h</span>
              </div>
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-ink-3">Status</span>
                <span className="text-ink-2">{sensorData?.status || "Normal"}</span>
              </div>
            </div>
            <p className="mt-4 border-t border-line pt-3 text-[11px] leading-relaxed text-ink-3">
              The route retains the most recent 300 positions reported by the vehicle.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}