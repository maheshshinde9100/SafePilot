import { useEffect, useMemo, useState } from "react";
import { Check, Filter } from "lucide-react";
import { useSocket } from "../context/WebSocketContext";
import { getAlerts, resolveAlert } from "../lib/dataService";

const LEVELS = {
  critical: { pill: "pill-bad", dot: "bg-rose-400", text: "text-rose-300" },
  warning: { pill: "pill-warn", dot: "bg-amber-400", text: "text-amber-300" },
  info: { pill: "pill-info", dot: "bg-sky-400", text: "text-sky-300" },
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

export default function Alerts() {
  const { alerts, setAlerts } = useSocket();
  const [filter, setFilter] = useState("all");
  const [resolvedFilter, setResolvedFilter] = useState("active");

  const filtered = useMemo(
    () => alerts.filter((a) => (filter === "all" ? true : a.level === filter)),
    [alerts, filter]
  );

  useEffect(() => {
    (async () => {
      try {
        const resolved = resolvedFilter === "all" ? undefined : resolvedFilter === "resolved" ? true : false;
        const docs = await getAlerts({ limit: 100, resolved });
        if (docs) {
          setAlerts(
            docs.map((a) => ({
              id: a.$id,
              ts: a.ts,
              level: a.level,
              title: a.title,
              description: a.description,
              resolved: !!a.resolved,
            }))
          );
        }
      } catch (e) {
        console.warn("Failed to fetch alerts", e);
      }
    })();
  }, [setAlerts, resolvedFilter]);

  async function toggleResolve(a) {
    try {
      await resolveAlert(a.id, !a.resolved);
      setAlerts((prev) => prev.map((x) => (x.id === a.id ? { ...x, resolved: !a.resolved } : x)));
    } catch (e) {
      console.warn("Failed to update alert", e);
    }
  }

  return (
    <div className="page">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="eyebrow">Signals</div>
          <h1 className="h1 mt-1.5">Alerts</h1>
          <p className="muted mt-1.5">Risky driving events across your rental fleet — review, filter and resolve.</p>
        </div>
        <div className="flex items-center gap-2">
          <Filter size={14} className="text-ink-3" />
          <select value={resolvedFilter} onChange={(e) => setResolvedFilter(e.target.value)} className="select">
            <option value="active">Active</option>
            <option value="resolved">Resolved</option>
            <option value="all">All</option>
          </select>
          <select value={filter} onChange={(e) => setFilter(e.target.value)} className="select">
            <option value="all">All levels</option>
            <option value="critical">Critical</option>
            <option value="warning">Warning</option>
            <option value="info">Info</option>
          </select>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="card-head">
          <span className="h2">Alert log</span>
          <span className="pill pill-info">{filtered.length} records</span>
        </div>

        {filtered.length === 0 ? (
          <div className="px-5 py-14 text-center">
            <div className="text-[13px] text-ink-2">No alerts for this filter</div>
            <div className="mt-1 text-[12px] text-ink-3">Try switching the level or resolution filter.</div>
          </div>
        ) : (
          <ul className="divide-y divide-white/[0.04]">
            {filtered.map((a) => {
              const tone = LEVELS[a.level] || LEVELS.info;
              return (
                <li key={a.id} className="row-hover flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${tone.dot}`} />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-medium text-ink">{a.title || "Alert"}</span>
                        <span className={`pill ${tone.pill}`}>{a.level || "info"}</span>
                        {a.resolved && <span className="pill pill-ok">Resolved</span>}
                      </div>
                      {a.description && (
                        <div className="mt-1 text-[12px] leading-relaxed text-ink-3">{a.description}</div>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 pl-5 sm:pl-0">
                    <span className="text-[11px] tabular-nums text-ink-3">{fmt(a.ts)}</span>
                    <button onClick={() => toggleResolve(a)} className={`btn btn-sm ${a.resolved ? "" : "btn-primary"}`}>
                      <Check size={12} />
                      {a.resolved ? "Reopen" : "Resolve"}
                    </button>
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