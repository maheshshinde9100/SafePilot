import { Bell } from "lucide-react";
import { useSocket } from "../context/WebSocketContext";

const LEVEL = {
  critical: { dot: "bg-rose-400", text: "text-rose-300", label: "Critical" },
  warning: { dot: "bg-amber-400", text: "text-amber-300", label: "Warning" },
  info: { dot: "bg-sky-400", text: "text-sky-300", label: "Info" },
};

function fmt(ts) {
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "—";
  }
}

export default function AlertsFeed() {
  const { alerts } = useSocket();

  return (
    <div className="card flex flex-col">
      <div className="card-head">
        <div className="flex items-center gap-2">
          <Bell size={14} className="text-ink-3" />
          <span className="h2">Active alerts</span>
        </div>
        <span className="pill pill-info">{alerts.length}</span>
      </div>

      <div className="max-h-[420px] flex-1 divide-y divide-white/[0.04] overflow-auto">
        {alerts.length === 0 && (
          <div className="px-5 py-8 text-center text-[13px] text-ink-3">No active alerts.</div>
        )}
        {alerts.map((a) => {
          const tone = LEVEL[a.level] || LEVEL.info;
          return (
            <div key={a.id} className="px-5 py-3.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />
                  <span className={`text-[10px] font-medium uppercase tracking-[0.08em] ${tone.text}`}>
                    {tone.label}
                  </span>
                </div>
                <span className="text-[10px] text-ink-3">{fmt(a.ts)}</span>
              </div>
              <div className="mt-1.5 text-[13px] text-ink">{a.title || "Alert"}</div>
              {a.description && <div className="mt-0.5 text-[12px] leading-relaxed text-ink-3">{a.description}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}