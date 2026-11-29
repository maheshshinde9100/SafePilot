import { useState, useEffect, useRef, useCallback } from "react";
import {
  Activity,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Gauge,
  Globe,
  Network,
  OctagonX,
  Target,
  Terminal,
  Timer,
  Zap,
} from "lucide-react";
import ProtectedRoute from "../components/ProtectedRoute";

function Row({ icon: Icon, label, value, tone = "text-ink-2" }) {
  return (
    <div className="flex items-center justify-between border-b border-white/[0.04] py-2.5 last:border-0">
      <span className="flex items-center gap-2 text-[12px] text-ink-3">
        <Icon size={13} />
        {label}
      </span>
      <span className={`text-[12px] font-medium ${tone}`}>{value}</span>
    </div>
  );
}

function KeyHint({ keys, label }) {
  return (
    <div className="flex items-center justify-between py-1.5">
      <span className="text-[12px] text-ink-3">{label}</span>
      <span className="kbd">{keys}</span>
    </div>
  );
}

export default function RemoteControl() {
  const [isConnected, setIsConnected] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState("Disconnected");
  const [espIP, setEspIP] = useState("");

  const [currentSpeed, setCurrentSpeed] = useState(0);
  const [driveStatus, setDriveStatus] = useState("Unknown");
  const [steerStatus, setSteerStatus] = useState("Unknown");
  const [vehicleStatus, setVehicleStatus] = useState({ uptime: 0, ip: "Unknown" });

  const [logs, setLogs] = useState([]);
  const wsRef = useRef(null);
  const reconnectTimeoutRef = useRef(null);

  const addLog = useCallback((message, type = "info") => {
    const timestamp = new Date().toLocaleTimeString();
    const logEntry = { id: Date.now() + Math.random(), timestamp, message, type };
    setLogs((prev) => [logEntry, ...prev.slice(0, 19)]);
  }, []);

  const connectWebSocket = useCallback(() => {
    const ip = espIP.trim();
    if (!ip) {
      addLog("Please enter ESP8266 IP address", "error");
      return;
    }
    if (wsRef.current) {
      wsRef.current.close();
    }

    try {
      addLog(`Connecting to ws://${ip}:81...`, "info");
      setConnectionStatus("Connecting...");

      const ws = new WebSocket(`ws://${ip}:81`);

      ws.onopen = () => {
        setIsConnected(true);
        setConnectionStatus(`Connected to ${ip}`);
        addLog("WebSocket connected successfully", "success");
        localStorage.setItem("esp8266_ip", ip);
      };

      ws.onclose = () => {
        setIsConnected(false);
        setConnectionStatus("Disconnected");
        addLog("WebSocket disconnected", "error");
        reconnectTimeoutRef.current = setTimeout(() => {
          addLog("Attempting to reconnect...", "warning");
          connectWebSocket();
        }, 5000);
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === "status") {
            updateVehicleStatus(data);
          }
        } catch {
          addLog("Received: " + event.data, "info");
        }
      };

      ws.onerror = () => {
        addLog("WebSocket error occurred", "error");
      };

      wsRef.current = ws;
    } catch (error) {
      addLog("Connection failed: " + error.message, "error");
      setConnectionStatus("Failed");
    }
  }, [espIP, addLog]);

  const sendCommand = useCallback(
    (command) => {
      if (!isConnected || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        addLog("Not connected to ESP8266", "error");
        return;
      }
      try {
        wsRef.current.send(JSON.stringify(command));
        console.log("Command sent:", command);
      } catch (error) {
        addLog("Error sending command: " + error.message, "error");
      }
    },
    [isConnected, addLog]
  );

  const updateVehicleStatus = useCallback((data) => {
    if (data.drive) {
      const direction = data.drive.direction;
      const pwmSpeed = data.drive.speed;
      const speedKmh = (pwmSpeed / 1023) * 20;
      setDriveStatus(direction.charAt(0).toUpperCase() + direction.slice(1));
      setCurrentSpeed(speedKmh);
    }
    if (data.steer) {
      setSteerStatus(data.steer.direction.charAt(0).toUpperCase() + data.steer.direction.slice(1));
    }
    if (data.ip) {
      setVehicleStatus((prev) => ({ ...prev, ip: data.ip }));
    }
    if (data.uptime) {
      setVehicleStatus((prev) => ({ ...prev, uptime: data.uptime }));
    }
  }, []);

  const sendDriveCommand = useCallback(
    (direction) => {
      const pwmSpeed = Math.round((currentSpeed / 20) * 1023);
      sendCommand({ type: "drive", direction: direction, speed: pwmSpeed });
      addLog(`${direction} at ${currentSpeed.toFixed(1)} km/h`, "info");
    },
    [currentSpeed, sendCommand, addLog]
  );

  const steerLeft = useCallback(() => {
    sendCommand({ type: "steer", direction: "left" });
    addLog("Steering LEFT", "info");
  }, [sendCommand, addLog]);

  const steerRight = useCallback(() => {
    sendCommand({ type: "steer", direction: "right" });
    addLog("Steering RIGHT", "info");
  }, [sendCommand, addLog]);

  const centerSteer = useCallback(() => {
    sendCommand({ type: "steer", direction: "center" });
    addLog("Steering CENTERED", "info");
  }, [sendCommand, addLog]);

  const stopDrive = useCallback(() => {
    sendCommand({ type: "drive", direction: "stop", speed: 0 });
    addLog("Vehicle STOPPED", "info");
  }, [sendCommand, addLog]);

  const emergencyStop = useCallback(() => {
    sendCommand({ type: "drive", direction: "stop", speed: 0 });
    sendCommand({ type: "steer", direction: "center" });
    addLog("EMERGENCY STOP activated!", "error");
  }, [sendCommand, addLog]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.target.tagName === "INPUT") return;
      switch (event.key.toLowerCase()) {
        case "arrowup":
        case "w":
          event.preventDefault();
          sendDriveCommand("forward");
          break;
        case "arrowdown":
        case "s":
          event.preventDefault();
          sendDriveCommand("backward");
          break;
        case "arrowleft":
        case "a":
          event.preventDefault();
          steerLeft();
          break;
        case "arrowright":
        case "d":
          event.preventDefault();
          steerRight();
          break;
        case " ":
        case "escape":
          event.preventDefault();
          stopDrive();
          centerSteer();
          break;
        case "c":
          event.preventDefault();
          centerSteer();
          break;
        case "e":
          event.preventDefault();
          emergencyStop();
          break;
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [sendDriveCommand, steerLeft, steerRight, stopDrive, centerSteer, emergencyStop]);

  useEffect(() => {
    const savedIP = localStorage.getItem("esp8266_ip");
    if (savedIP) {
      setEspIP(savedIP);
      addLog("Loaded saved IP: " + savedIP, "info");
    }
    addLog("System ready. Enter ESP8266 IP and connect.", "success");
  }, [addLog]);

  useEffect(() => {
    return () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, []);

  const formatUptime = (milliseconds) => {
    const seconds = Math.floor(milliseconds / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    return `${hours}h ${minutes % 60}m ${seconds % 60}s`;
  };

  const speedTone = currentSpeed === 0 ? "text-rose-300" : currentSpeed < 10 ? "text-amber-300" : "text-emerald-300";
  const logTone = (type) =>
    type === "error"
      ? "border-rose-500/50 bg-rose-500/[0.06] text-rose-300"
      : type === "success"
        ? "border-emerald-500/50 bg-emerald-500/[0.06] text-emerald-300"
        : type === "warning"
          ? "border-amber-500/50 bg-amber-500/[0.06] text-amber-300"
          : "border-sky-500/50 bg-sky-500/[0.06] text-sky-300";

  return (
    <ProtectedRoute allowedRoles={["admin", "owner"]}>
      <div className="page">
        <div>
          <div className="eyebrow">Control</div>
          <h1 className="h1 mt-1.5">Direct control</h1>
          <p className="muted mt-1.5">Peer-to-peer WebSocket link to the ESP8266 on your local network.</p>
        </div>

        <div className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2.5">
            <span className={`h-2 w-2 rounded-full ${isConnected ? "animate-pulse bg-emerald-400" : "bg-rose-400"}`} />
            <span className="text-[12px] text-ink-2">{connectionStatus}</span>
          </div>
          <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:justify-end">
            <div className="relative sm:max-w-[300px] sm:flex-1">
              <Network size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
              <input
                type="text"
                value={espIP}
                onChange={(e) => setEspIP(e.target.value)}
                placeholder="ESP8266 IP · 192.168.1.100"
                className="input pl-8"
                disabled={isConnected}
              />
            </div>
            <button
              onClick={connectWebSocket}
              disabled={isConnected}
              className={`btn ${isConnected ? "" : "btn-primary"}`}
            >
              <Zap size={13} />
              {isConnected ? "Connected" : "Connect"}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="card p-5">
            <div className="flex items-center justify-between">
              <span className="h2">Drive control</span>
              <span className="pill pill-info">BTS7960</span>
            </div>

            <div className="mt-5 flex items-baseline gap-2">
              <span className={`text-[40px] font-medium leading-none tabular-nums ${speedTone}`}>{currentSpeed.toFixed(1)}</span>
              <span className="text-[12px] text-ink-3">km/h</span>
            </div>
            <div className="mt-1 text-[11px] text-ink-3">Current speed</div>

            <div className="mt-5">
              <div className="mb-2 flex items-center justify-between text-[11px] text-ink-3">
                <span>Target speed</span>
                <span className="font-mono text-ink-2">{currentSpeed.toFixed(1)} km/h</span>
              </div>
              <input
                type="range"
                min="0"
                max="20"
                step="0.5"
                value={currentSpeed}
                onChange={(e) => setCurrentSpeed(parseFloat(e.target.value))}
                className="slider w-full"
              />
              <div className="mt-1 flex justify-between text-[10px] text-ink-3">
                <span>0</span>
                <span>10</span>
                <span>20 km/h</span>
              </div>
            </div>

            <div className="mt-5 space-y-2">
              <button
                onClick={() => sendDriveCommand("forward")}
                className="flex h-14 w-full items-center justify-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/[0.07] text-[12px] font-medium uppercase tracking-[0.1em] text-emerald-300 transition-colors hover:bg-emerald-500/[0.12]"
              >
                <ArrowUp size={16} />
                Forward
              </button>
              <button onClick={stopDrive} className="btn w-full">
                Stop
              </button>
              <button
                onClick={() => sendDriveCommand("backward")}
                className="flex h-14 w-full items-center justify-center gap-2 rounded-md border border-sky-500/30 bg-sky-500/[0.07] text-[12px] font-medium uppercase tracking-[0.1em] text-sky-300 transition-colors hover:bg-sky-500/[0.12]"
              >
                <ArrowDown size={16} />
                Backward
              </button>
            </div>
          </div>

          <div className="card p-5">
            <div className="flex items-center justify-between">
              <span className="h2">Steering control</span>
              <span className="pill pill-info">L298N</span>
            </div>

            <div className="mt-6 flex flex-col items-center">
              <button
                onClick={centerSteer}
                className="flex h-28 w-28 items-center justify-center rounded-full border border-line bg-white/[0.02] text-ink-2 transition-colors hover:border-accent-soft/50 hover:text-ink active:scale-[0.98]"
                aria-label="Center steering"
              >
                <Target size={26} strokeWidth={1.5} />
              </button>
              <div className="mt-3 text-[11px] text-ink-3">Click to center</div>

              <div className="mt-6 grid w-full grid-cols-3 gap-2">
                <button onClick={steerLeft} className="btn btn-sm h-11">
                  <ArrowLeft size={14} />
                  Left
                </button>
                <button onClick={centerSteer} className="btn btn-sm h-11">
                  Center
                </button>
                <button onClick={steerRight} className="btn btn-sm h-11">
                  Right
                  <ArrowRight size={14} />
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="card flex flex-col items-center justify-between gap-3 border-rose-500/25 bg-rose-500/[0.04] p-4 sm:flex-row">
          <div className="text-[12px] text-rose-300/80">Stops the vehicle and centers steering immediately.</div>
          <button onClick={emergencyStop} className="btn btn-danger w-full sm:w-auto">
            <OctagonX size={14} />
            Emergency stop
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="card p-5">
            <div className="flex items-center gap-2">
              <Gauge size={14} className="text-ink-3" />
              <span className="h2">Current status</span>
            </div>
            <div className="mt-3">
              <Row icon={Activity} label="Drive" value={driveStatus} tone={driveStatus.toLowerCase() === "forward" ? "text-emerald-300" : driveStatus.toLowerCase() === "backward" ? "text-sky-300" : driveStatus.toLowerCase() === "stop" ? "text-rose-300" : "text-ink-2"} />
              <Row icon={Target} label="Steering" value={steerStatus} tone={steerStatus.toLowerCase() === "left" ? "text-amber-300" : steerStatus.toLowerCase() === "right" ? "text-violet-300" : "text-sky-300"} />
              <Row icon={Gauge} label="Speed" value={`${currentSpeed.toFixed(1)} km/h`} tone={speedTone} />
              <Row icon={Globe} label="Connection" value={connectionStatus} tone={isConnected ? "text-emerald-300" : "text-rose-300"} />
              <Row icon={Network} label="IP address" value={vehicleStatus.ip} />
              <Row icon={Timer} label="Uptime" value={formatUptime(vehicleStatus.uptime)} />
            </div>
          </div>

          <div className="card p-5">
            <div className="flex items-center gap-2">
              <Terminal size={14} className="text-ink-3" />
              <span className="h2">System log</span>
            </div>
            <div className="mt-3 h-64 space-y-1.5 overflow-y-auto rounded-md border border-line bg-canvas p-2.5 font-mono text-[11px]">
              {logs.length === 0 ? (
                <div className="flex h-full items-center justify-center text-center text-ink-3">
                  No activity. Connect to the ESP8266 to begin.
                </div>
              ) : (
                logs.map((log) => (
                  <div key={log.id} className={`rounded-[4px] border-l-2 px-2 py-1.5 ${logTone(log.type)}`}>
                    <span className="text-ink-3">[{log.timestamp}]</span> {log.message}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <div className="card p-5">
          <div className="flex items-center gap-2">
            <Globe size={14} className="text-ink-3" />
            <span className="h2">Keyboard shortcuts</span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-x-8 md:grid-cols-4">
            <KeyHint keys="W / ↑" label="Forward" />
            <KeyHint keys="S / ↓" label="Backward" />
            <KeyHint keys="A / ←" label="Steer left" />
            <KeyHint keys="D / →" label="Steer right" />
            <KeyHint keys="Space" label="Stop all" />
            <KeyHint keys="C" label="Center steering" />
            <KeyHint keys="E" label="Emergency stop" />
            <KeyHint keys="Esc" label="Full stop" />
          </div>
        </div>
      </div>
    </ProtectedRoute>
  );
}