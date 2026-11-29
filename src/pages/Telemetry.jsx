import { useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import {
  Bell,
  Car,
  ChevronRight,
  FileClock,
  Gauge,
  HeartPulse,
  MapPin,
  Radar,
  ScanLine,
  ShieldCheck,
  SlidersHorizontal,
  UserRound,
  Users,
  Wine,
} from "lucide-react";
import DriverStatusCard from "../components/DriverStatusCard";
import AlertsFeed from "../components/AlertsFeed";
import Sparkline from "../components/Sparkline";
import { useSocket } from "../context/WebSocketContext";
import { useAuth } from "../context/AuthContext";
import { getLatestSensor, getRecentAlerts } from "../lib/dataService";

function Metric({ label, value, unit, icon: Icon, children }) {
  return (
    <div className="card p-4">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-medium uppercase tracking-[0.1em] text-ink-3">{label}</span>
        <Icon size={13} className="text-ink-3" />
      </div>
      <div className="mt-3">
        <span className="metric">{value ?? "—"}</span>
        <span className="ml-1.5 text-[11px] text-ink-3">{unit}</span>
      </div>
      <div className="mt-3">{children}</div>
    </div>
  );
}

function StatusTile({ label, value, tone, detail }) {
  const toneCls = tone === "ok" ? "text-emerald-300" : tone === "bad" ? "text-rose-300" : "text-ink-2";
  const dotCls = tone === "ok" ? "bg-emerald-400" : tone === "bad" ? "bg-rose-400" : "bg-ink-3";
  return (
    <div className="card p-4">
      <div className="text-[10px] font-medium uppercase tracking-[0.1em] text-ink-3">{label}</div>
      <div className={`mt-2.5 flex items-center gap-2 text-[15px] font-medium ${toneCls}`}>
        <span className={`h-1.5 w-1.5 rounded-full ${dotCls}`} />
        {value}
      </div>
      {detail && <div className="mt-1 truncate text-[11px] text-ink-3">{detail}</div>}
    </div>
  );
}

const SHORTCUTS = {
  admin: [
    { to: "/adas", label: "ADAS perception", icon: Radar },
    { to: "/admin", label: "Admin center", icon: ShieldCheck },
    { to: "/users", label: "Users", icon: Users },
    { to: "/location", label: "Locations", icon: MapPin },
    { to: "/controls", label: "Remote controls", icon: SlidersHorizontal },
    { to: "/vehicle-control", label: "Vehicle control", icon: Gauge },
  ],
  owner: [
    { to: "/adas", label: "ADAS perception", icon: Radar },
    { to: "/garage", label: "Garage", icon: Car },
    { to: "/owner-drivers", label: "Drivers", icon: Users },
    { to: "/location", label: "Locations", icon: MapPin },
    { to: "/controls", label: "Remote controls", icon: SlidersHorizontal },
    { to: "/vehicle-control", label: "Vehicle control", icon: Gauge },
  ],
  driver: [
    { to: "/records", label: "My records", icon: FileClock },
    { to: "/profile", label: "Profile", icon: UserRound },
    { to: "/alerts", label: "Alerts", icon: Bell },
  ],
};

export default function Telemetry() {
  const { role, user } = useAuth();
  const { sensorData, setSensorData, setAlerts, history, connected, ignition, remoteControl, authEvent } = useSocket();

  const status = useMemo(() => {
    if (sensorData.alcoholLevel >= 60) return "Critical";
    if (sensorData.alcoholLevel > 0 || sensorData.drowsiness > 60 || sensorData.proximity < 20) return "Warning";
    return "Normal";
  }, [sensorData]);

  useEffect(() => {
    (async () => {
      try {
        const [latest, alerts] = await Promise.all([
          getLatestSensor().catch(() => null),
          getRecentAlerts(50).catch(() => []),
        ]);
        if (latest) setSensorData((prev) => ({ ...prev, ...latest }));
        if (alerts?.length) {
          setAlerts(alerts.map((a) => ({ id: a.$id, ts: a.ts, level: a.level, title: a.title, description: a.description })));
        }
      } catch (e) {
        console.warn("Prefetch failed", e);
      }
    })();
  }, [setSensorData, setAlerts]);

  const shortcuts = SHORTCUTS[role] || [];

  return (
    <div className="page">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="eyebrow">Telemetry</div>
          <h1 className="h1 mt-1.5">Driver &amp; vehicle signals</h1>
          <p className="muted mt-1.5">
            {user?.name ? `Signed in as ${user.name}. ` : ""}
            Sensor state, driver condition and incidents across your rental fleet.
          </p>
        </div>
        {typeof Notification !== "undefined" && Notification.permission !== "granted" && (
          <button onClick={() => Notification.requestPermission()} className="btn">
            <Bell size={14} />
            Enable notifications
          </button>
        )}
      </div>

      {sensorData.alcoholLevel >= 60 && (
        <div className="card flex flex-col gap-3 border-rose-500/30 bg-rose-500/[0.06] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-[13px] font-medium text-rose-200">Critical: high alcohol level detected</div>
            <div className="mt-0.5 text-[12px] text-rose-300/80">
              Immediate intervention recommended. Switch to the cockpit to take remote control.
            </div>
          </div>
          <Link to="/dashboard" className="btn btn-danger btn-sm self-start sm:self-auto">
            Open cockpit
          </Link>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Heart rate" value={sensorData.heartRate} unit="bpm" icon={HeartPulse}>
          <Sparkline data={history.heartRate} color="#9fa3fc" />
        </Metric>
        <Metric label="Alcohol" value={sensorData.alcoholLevel} unit="%" icon={Wine}>
          <Sparkline data={history.alcoholLevel} color="#f0abfc" />
        </Metric>
        <Metric label="Speed" value={sensorData.speed} unit="km/h" icon={Gauge}>
          <Sparkline data={history.proximity} color="#86efac" />
        </Metric>
        <Metric label="Proximity" value={sensorData.proximity} unit="cm" icon={ScanLine}>
          <Sparkline data={history.proximity} color="#7dd3fc" />
        </Metric>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatusTile label="Connection" value={connected ? "Connected" : "Disconnected"} tone={connected ? "ok" : "bad"} detail="Socket.IO link" />
        <StatusTile
          label="Ignition"
          value={ignition?.ready ? "Ready" : "Blocked"}
          tone={ignition?.ready ? "ok" : "bad"}
          detail={ignition?.reason || "Awaiting verification"}
        />
        <StatusTile
          label="Remote control"
          value={remoteControl?.enabled ? "Enabled" : "Disabled"}
          tone={remoteControl?.enabled ? "ok" : "neutral"}
          detail={remoteControl?.reason || "Standby"}
        />
        <StatusTile
          label="Driver verification"
          value={authEvent?.verified ? "Verified" : "Pending"}
          tone={authEvent?.verified ? "ok" : "neutral"}
          detail={authEvent?.method || "No authentication event"}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <DriverStatusCard
            status={status}
            message={
              status === "Normal"
                ? "All sensors nominal"
                : status === "Warning"
                  ? "Potential risk detected"
                  : "Immediate attention required"
            }
          />

          {shortcuts.length > 0 && (
            <div className="card">
              <div className="card-head">
                <span className="h2">Shortcuts</span>
                <span className="eyebrow">{role}</span>
              </div>
              <div className="grid grid-cols-1 gap-px bg-line/60 sm:grid-cols-2">
                {shortcuts.map((s) => (
                  <Link key={s.to} to={s.to} className="row-hover flex items-center gap-3 bg-surface px-5 py-3.5">
                    <s.icon size={15} className="text-ink-3" />
                    <span className="flex-1 text-[13px] text-ink-2">{s.label}</span>
                    <ChevronRight size={14} className="text-ink-3" />
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>

        <AlertsFeed />
      </div>
    </div>
  );
}