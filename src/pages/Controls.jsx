import { AlertTriangle, KeyRound, SlidersHorizontal, Wifi } from "lucide-react";
import ControlPad from "../components/ControlPad";
import ProtectedRoute from "../components/ProtectedRoute";
import VideoFeed from "../components/VideoFeed";
import ESP32Camera from "../components/ESP32Camera";
import { useSocket } from "../context/WebSocketContext";

function StatusCard({ icon: Icon, label, value, ok, detail }) {
  return (
    <div className="card p-4">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-medium uppercase tracking-[0.1em] text-ink-3">{label}</span>
        <Icon size={13} className="text-ink-3" />
      </div>
      <div className={`mt-2.5 flex items-center gap-2 text-[15px] font-medium ${ok ? "text-emerald-300" : "text-ink-2"}`}>
        <span className={`h-1.5 w-1.5 rounded-full ${ok ? "bg-emerald-400" : "bg-ink-3"}`} />
        {value}
      </div>
      {detail && <div className="mt-1 truncate text-[11px] text-ink-3">{detail}</div>}
    </div>
  );
}

export default function ControlsPage() {
  const { ignition, remoteControl, authEvent, lastEmergency } = useSocket();

  return (
    <ProtectedRoute allowedRoles={["admin", "owner"]}>
      <div className="page">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="eyebrow">Override</div>
            <h1 className="h1 mt-1.5">Remote controls</h1>
            <p className="muted mt-1.5">Live feeds from the vehicle with manual override when authorized.</p>
          </div>
          <span className="pill pill-info self-start sm:self-auto">Camera · ESP32_QC_01</span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <StatusCard icon={Wifi} label="Ignition" value={ignition?.ready ? "Ready" : "Blocked"} ok={!!ignition?.ready} detail={ignition?.reason} />
          <StatusCard icon={SlidersHorizontal} label="Remote control" value={remoteControl?.enabled ? "Enabled" : "Disabled"} ok={!!remoteControl?.enabled} detail={remoteControl?.reason} />
          <StatusCard icon={KeyRound} label="Driver verification" value={authEvent?.verified ? "Verified" : "Pending"} ok={!!authEvent?.verified} detail={authEvent?.method ? `Method: ${authEvent.method}` : null} />
        </div>

        {lastEmergency && (
          <div className="card flex items-start gap-3 border-rose-500/30 bg-rose-500/[0.06] p-4">
            <AlertTriangle size={16} className="mt-0.5 shrink-0 text-rose-300" />
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-rose-200">Emergency event detected</div>
              <div className="mt-0.5 text-[12px] text-rose-300/80">
                Alcohol {lastEmergency.alcoholLevel}% · Heart {lastEmergency.heartRate} bpm ·{" "}
                {lastEmergency.location?.lat?.toFixed?.(4)}, {lastEmergency.location?.lng?.toFixed?.(4)}
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <ESP32Camera />
          </div>
          <div className="grid grid-rows-2 gap-4">
            <VideoFeed title="Rear view" height="100%" />
            <VideoFeed title="Driver cam" height="100%" />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <ControlPad disabled={!remoteControl?.enabled} />
          </div>
          <div className="card p-5">
            <div className="eyebrow">Keyboard</div>
            <div className="mt-3 space-y-2 text-[12px] text-ink-3">
              <div className="flex items-center justify-between"><span>Move forward</span><span className="kbd">W</span></div>
              <div className="flex items-center justify-between"><span>Move backward</span><span className="kbd">S</span></div>
              <div className="flex items-center justify-between"><span>Turn left</span><span className="kbd">A</span></div>
              <div className="flex items-center justify-between"><span>Turn right</span><span className="kbd">D</span></div>
              <div className="flex items-center justify-between"><span>Speed</span><span className="kbd">+ / −</span></div>
            </div>
            <p className="mt-4 border-t border-line pt-3 text-[11px] leading-relaxed text-ink-3">
              Controls engage automatically only after a critical event is confirmed.
            </p>
          </div>
        </div>
      </div>
    </ProtectedRoute>
  );
}