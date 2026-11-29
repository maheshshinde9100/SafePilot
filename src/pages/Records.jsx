import { useEffect, useMemo, useState } from "react";
import { HeartPulse, Moon, ScanLine, Wine } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { getAlerts } from "../lib/dataService";
import { useSocket } from "../context/WebSocketContext";

function Stat({ label, value, unit, icon: Icon }) {
  return (
    <div className="card p-4">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-medium uppercase tracking-[0.1em] text-ink-3">{label}</span>
        <Icon size={13} className="text-ink-3" />
      </div>
      <div className="mt-2.5">
        <span className="metric">{value ?? "—"}</span>
        <span className="ml-1.5 text-[11px] text-ink-3">{unit}</span>
      </div>
    </div>
  );
}

function fmt(ts) {
  try {
    return new Date(ts).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return "—";
  }
}

export default function Records() {
  const { user } = useAuth();
  const { history } = useSocket();
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const docs = await getAlerts({ limit: 100 });
        setAlerts(docs);
      } catch (e) {
        console.warn("Failed to fetch records", e);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const myName = useMemo(() => user?.name || user?.email || "Driver", [user]);

  return (
    <div className="page">
      <div>
        <div className="eyebrow">Account</div>
        <h1 className="h1 mt-1.5">{myName}&apos;s records</h1>
        <p className="muted mt-1.5">Recent alerts and live session statistics.</p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Heart rate" value={history.heartRate.at(-1)} unit="bpm" icon={HeartPulse} />
        <Stat label="Drowsiness" value={history.drowsiness.at(-1)} unit="%" icon={Moon} />
        <Stat label="Alcohol" value={history.alcoholLevel.at(-1)} unit="%" icon={Wine} />
        <Stat label="Proximity" value={history.proximity.at(-1)} unit="cm" icon={ScanLine} />
      </div>

      <div className="card overflow-hidden">
        <div className="card-head">
          <span className="h2">Recent alerts</span>
          <span className="pill pill-info">{alerts.length}</span>
        </div>

        {loading ? (
          <div className="px-5 py-10 text-center text-[13px] text-ink-3">Loading records…</div>
        ) : alerts.length === 0 ? (
          <div className="px-5 py-10 text-center text-[13px] text-ink-3">No records found.</div>
        ) : (
          <ul className="divide-y divide-white/[0.04]">
            {alerts.map((a) => {
              const critical = a.level === "critical";
              const warning = a.level === "warning";
              return (
                <li key={a.$id} className="flex items-start gap-3 px-5 py-3.5">
                  <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${critical ? "bg-rose-400" : warning ? "bg-amber-400" : "bg-sky-400"}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[13px] text-ink">{a.title || "Alert"}</span>
                      <span className="text-[10px] tabular-nums text-ink-3">{fmt(a.ts)}</span>
                    </div>
                    {a.description && <div className="mt-0.5 text-[12px] text-ink-3">{a.description}</div>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}