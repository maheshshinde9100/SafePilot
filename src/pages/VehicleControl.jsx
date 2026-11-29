/* global Paho */
import { useState, useEffect, useRef, useCallback } from "react";
import {
  Activity,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Battery,
  Bluetooth,
  Gauge,
  Globe,
  OctagonX,
  Power,
  Target,
  Terminal,
  Thermometer,
  Timer,
  Wifi,
} from "lucide-react";
import ProtectedRoute from "../components/ProtectedRoute";

// MQTT Configuration from environment
const MQTT_CONFIG = {
  host: import.meta.env.VITE_HIVEMQ_HOST,
  port: parseInt(import.meta.env.VITE_HIVEMQ_WS_PORT),
  username: import.meta.env.VITE_HIVEMQ_USERNAME,
  password: import.meta.env.VITE_HIVEMQ_PASSWORD,
  clientId: "safepilot-" + Math.random().toString(16).substr(2, 8),
  topics: {
    command: import.meta.env.VITE_MQTT_COMMAND_TOPIC || "vehicle/control",
    status: import.meta.env.VITE_MQTT_STATUS_TOPIC || "vehicle/status",
  },
};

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

export default function VehicleControl() {
  const [isConnected, setIsConnected] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState("Disconnected");

  const [currentSpeed, setCurrentSpeed] = useState(0);
  const [driveStatus, setDriveStatus] = useState("STOPPED");
  const [steerStatus, setSteerStatus] = useState("CENTER");
  const [vehicleStatus, setVehicleStatus] = useState({
    uptime: 0,
    rssi: 0,
    temperature: 0,
    battery: 100,
  });

  const [logs, setLogs] = useState([]);
  const accelerateInterval = useRef(null);
  const clientRef = useRef(null);
  const reconnectTimeoutRef = useRef(null);
  const isConnectingRef = useRef(false);

  const MAX_SPEED = parseInt(import.meta.env.VITE_MAX_SPEED) || 1023;
  const ACCELERATION_RATE = parseInt(import.meta.env.VITE_ACCELERATION_RATE) || 50;

  const addLog = useCallback((message, type = "info") => {
    const timestamp = new Date().toLocaleTimeString();
    const logEntry = { id: Date.now() + Math.random(), timestamp, message, type };
    setLogs((prev) => [logEntry, ...prev.slice(0, 19)]);
  }, []);

  const connectMQTT = useCallback(async () => {
    if (isConnectingRef.current || isConnected) {
      console.log("Connection already in progress or established");
      return;
    }
    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = null;
    }
    isConnectingRef.current = true;

    try {
      addLog("Connecting to MQTT broker...", "info");
      setConnectionStatus("Connecting...");

      if (typeof Paho === "undefined") {
        throw new Error("Paho MQTT library not loaded");
      }

      const client = new Paho.MQTT.Client(MQTT_CONFIG.host, MQTT_CONFIG.port, MQTT_CONFIG.clientId);

      client.onConnectionLost = (responseObject) => {
        console.log("MQTT Connection lost:", responseObject);
        setIsConnected(false);
        setConnectionStatus("Disconnected");
        isConnectingRef.current = false;

        if (responseObject.errorCode !== 0) {
          addLog("Connection lost: " + responseObject.errorMessage, "error");
          addLog("Attempting to reconnect in 5 seconds...", "warning");
          reconnectTimeoutRef.current = setTimeout(() => {
            connectMQTT();
          }, 5000);
        } else {
          addLog("Disconnected from MQTT broker", "info");
        }
      };

      client.onMessageArrived = (message) => {
        try {
          const data = JSON.parse(message.payloadString);
          console.log("Message received:", data);
          if (data.type === "status") {
            updateVehicleStatus(data);
          }
        } catch (e) {
          console.error("Error parsing message:", e);
          addLog("Error parsing message: " + e.message, "error");
        }
      };

      const connectOptions = {
        onSuccess: () => {
          console.log("MQTT Connected successfully");
          isConnectingRef.current = false;
          setIsConnected(true);
          setConnectionStatus("Connected");

          try {
            client.subscribe(MQTT_CONFIG.topics.status);
            addLog("Connected to MQTT broker!", "success");
            addLog("Subscribed to: " + MQTT_CONFIG.topics.status, "success");

            const statusMsg = new Paho.MQTT.Message(JSON.stringify({ type: "status_request" }));
            statusMsg.destinationName = MQTT_CONFIG.topics.command;
            client.send(statusMsg);
          } catch (err) {
            console.error("Error subscribing:", err);
            addLog("Error subscribing to topics: " + err.message, "error");
          }
        },
        onFailure: (message) => {
          console.error("MQTT Connection failed:", message);
          isConnectingRef.current = false;
          setIsConnected(false);
          setConnectionStatus("Failed");
          addLog("Connection failed: " + message.errorMessage, "error");
          addLog("Retrying in 5 seconds...", "warning");
          reconnectTimeoutRef.current = setTimeout(() => {
            connectMQTT();
          }, 5000);
        },
        userName: MQTT_CONFIG.username,
        password: MQTT_CONFIG.password,
        useSSL: true,
        timeout: 15,
        keepAliveInterval: 30,
        cleanSession: false,
      };

      client.connect(connectOptions);
      clientRef.current = client;
    } catch (error) {
      console.error("Connection error:", error);
      isConnectingRef.current = false;
      addLog("Connection error: " + error.message, "error");
      setConnectionStatus("Error");
      addLog("Retrying in 5 seconds...", "warning");
      reconnectTimeoutRef.current = setTimeout(() => {
        connectMQTT();
      }, 5000);
    }
  }, [isConnected, addLog]);

  const sendCommand = useCallback(
    (command) => {
      if (!isConnected || !clientRef.current) {
        addLog("Not connected to MQTT", "error");
        return;
      }
      try {
        const message = new Paho.MQTT.Message(JSON.stringify(command));
        message.destinationName = MQTT_CONFIG.topics.command;
        clientRef.current.send(message);
        console.log("Command sent:", command);

        if (command.type !== "status_request") {
          addLog("Sent: " + JSON.stringify(command), "info");
        }
      } catch (error) {
        console.error("Error sending command:", error);
        addLog("Error sending command: " + error.message, "error");
      }
    },
    [isConnected, addLog]
  );

  const updateVehicleStatus = useCallback((data) => {
    if (data.drive) {
      const direction = data.drive.direction.toUpperCase();
      const speed = data.drive.speed;
      setDriveStatus(direction);
      setCurrentSpeed(speed);
    }
    if (data.steer) {
      setSteerStatus(data.steer.direction.toUpperCase());
    }
    if (data.uptime || data.rssi || data.temperature || data.battery) {
      setVehicleStatus((prev) => ({
        ...prev,
        uptime: data.uptime || prev.uptime,
        rssi: data.rssi || prev.rssi,
        temperature: data.temperature || prev.temperature,
        battery: data.battery || prev.battery,
      }));
    }
  }, []);

  const startAccelerate = useCallback(() => {
    stopDrive();
    accelerateInterval.current = setInterval(() => {
      setCurrentSpeed((prev) => {
        const newSpeed = Math.min(prev + ACCELERATION_RATE, MAX_SPEED);
        sendCommand({ type: "drive", direction: "forward", speed: newSpeed });
        return newSpeed;
      });
    }, 100);
  }, [sendCommand, addLog]);

  const startBrake = useCallback(() => {
    stopDrive();
    accelerateInterval.current = setInterval(() => {
      setCurrentSpeed((prev) => {
        const newSpeed = Math.min(prev + ACCELERATION_RATE, MAX_SPEED);
        sendCommand({ type: "drive", direction: "backward", speed: newSpeed });
        return newSpeed;
      });
    }, 100);
  }, [sendCommand, addLog]);

  const stopDrive = useCallback(() => {
    if (accelerateInterval.current) {
      clearInterval(accelerateInterval.current);
      accelerateInterval.current = null;
    }
    setCurrentSpeed(0);
    if (isConnected) {
      sendCommand({ type: "drive", direction: "stop", speed: 0 });
    }
  }, [isConnected, sendCommand]);

  const sendDriveCommand = useCallback(
    (direction) => {
      sendCommand({ type: "drive", direction: direction, speed: currentSpeed });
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

  const emergencyStop = useCallback(() => {
    sendCommand({ type: "emergency_stop" });
    addLog("EMERGENCY STOP activated!", "error");
    stopDrive();
    centerSteer();
  }, [sendCommand, addLog, stopDrive, centerSteer]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.target.tagName === "INPUT") return;
      switch (event.key.toLowerCase()) {
        case "arrowup":
        case "w":
          event.preventDefault();
          startAccelerate();
          break;
        case "arrowdown":
        case "s":
          event.preventDefault();
          startBrake();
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

    const handleKeyUp = (event) => {
      switch (event.key.toLowerCase()) {
        case "arrowup":
        case "w":
        case "arrowdown":
        case "s":
          event.preventDefault();
          stopDrive();
          break;
        case "arrowleft":
        case "a":
        case "arrowright":
        case "d":
          event.preventDefault();
          centerSteer();
          break;
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("keyup", handleKeyUp);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("keyup", handleKeyUp);
    };
  }, [startAccelerate, startBrake, steerLeft, steerRight, stopDrive, centerSteer, emergencyStop]);

  useEffect(() => {
    const timer = setTimeout(connectMQTT, 1000);
    return () => clearTimeout(timer);
  }, [connectMQTT]);

  useEffect(() => {
    return () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = null;
      }
      if (accelerateInterval.current) {
        clearInterval(accelerateInterval.current);
      }
      if (clientRef.current && isConnected) {
        try {
          clientRef.current.disconnect();
          console.log("MQTT client disconnected on unmount");
        } catch (e) {
          console.warn("Error disconnecting MQTT:", e);
        }
      }
      isConnectingRef.current = false;
    };
  }, [isConnected]);

  const formatUptime = (milliseconds) => {
    const seconds = Math.floor(milliseconds / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    return `${hours}h ${minutes % 60}m ${seconds % 60}s`;
  };

  const speedTone = currentSpeed === 0 ? "text-rose-300" : currentSpeed < 500 ? "text-amber-300" : "text-emerald-300";
  const signalTone = vehicleStatus.rssi > -50 ? "text-emerald-300" : vehicleStatus.rssi > -70 ? "text-amber-300" : "text-rose-300";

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
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="eyebrow">Control</div>
            <h1 className="h1 mt-1.5">Vehicle control</h1>
            <p className="muted mt-1.5">MQTT command channel for the ESP8266-connected vehicle.</p>
          </div>
          <div className="flex items-center gap-2 self-start sm:self-auto">
            <span className={`pill ${isConnected ? "pill-ok" : "pill-bad"}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${isConnected ? "animate-pulse bg-emerald-400" : "bg-rose-400"}`} />
              {connectionStatus}
            </span>
            {!isConnected && (
              <button onClick={connectMQTT} className="btn btn-sm">
                <Power size={12} />
                Connect
              </button>
            )}
          </div>
        </div>

        <div className="card flex flex-wrap items-center justify-between gap-3 px-5 py-3">
          <div className="flex items-center gap-2 text-[12px] text-ink-3">
            <Bluetooth size={13} />
            Broker
            <span className="text-ink-2">HiveMQ Cloud</span>
          </div>
          <div className="flex items-center gap-2 text-[12px] text-ink-3">
            Topic
            <span className="font-mono text-[11px] text-ink-2">{MQTT_CONFIG.topics.command}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="card p-5">
            <div className="flex items-center justify-between">
              <span className="h2">Drive control</span>
              <span className={`pill ${driveStatus === "FORWARD" ? "pill-ok" : driveStatus === "BACKWARD" ? "pill-info" : "pill-info"}`}>
                {driveStatus}
              </span>
            </div>

            <div className="mt-5 flex items-baseline gap-2">
              <span className={`text-[40px] font-medium leading-none tabular-nums ${speedTone}`}>{currentSpeed}</span>
              <span className="text-[12px] text-ink-3">PWM</span>
            </div>
            <div className="mt-1 text-[11px] text-ink-3">Current throttle</div>

            <div className="mt-5">
              <div className="mb-2 flex items-center justify-between text-[11px] text-ink-3">
                <span>Manual speed</span>
                <span className="font-mono text-ink-2">{currentSpeed} / {MAX_SPEED}</span>
              </div>
              <input
                type="range"
                min="0"
                max={MAX_SPEED}
                value={currentSpeed}
                onChange={(e) => setCurrentSpeed(parseInt(e.target.value))}
                className="slider w-full"
              />
              <div className="mt-1 flex justify-between text-[10px] text-ink-3">
                <span>0</span>
                <span>{Math.floor(MAX_SPEED / 2)}</span>
                <span>{MAX_SPEED}</span>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3">
              <button
                onMouseDown={startAccelerate}
                onMouseUp={stopDrive}
                onTouchStart={startAccelerate}
                onTouchEnd={stopDrive}
                className="flex h-24 flex-col items-center justify-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/[0.07] text-emerald-300 transition-colors hover:bg-emerald-500/[0.12] active:translate-y-px"
              >
                <ArrowUp size={20} />
                <span className="text-[11px] font-medium uppercase tracking-[0.1em]">Accelerate</span>
              </button>
              <button
                onMouseDown={startBrake}
                onMouseUp={stopDrive}
                onTouchStart={startBrake}
                onTouchEnd={stopDrive}
                className="flex h-24 flex-col items-center justify-center gap-1.5 rounded-md border border-rose-500/30 bg-rose-500/[0.07] text-rose-300 transition-colors hover:bg-rose-500/[0.12] active:translate-y-px"
              >
                <ArrowDown size={20} />
                <span className="text-[11px] font-medium uppercase tracking-[0.1em]">Brake / reverse</span>
              </button>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2">
              <button onClick={() => sendDriveCommand("forward")} className="btn btn-sm">
                <ArrowUp size={12} />
                Forward
              </button>
              <button onClick={stopDrive} className="btn btn-sm">
                Stop
              </button>
              <button onClick={() => sendDriveCommand("backward")} className="btn btn-sm">
                <ArrowDown size={12} />
                Reverse
              </button>
            </div>
          </div>

          <div className="card p-5">
            <div className="flex items-center justify-between">
              <span className="h2">Steering control</span>
              <span className="pill pill-info">{steerStatus}</span>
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

              <div className="mt-5 grid w-full grid-cols-2 gap-3">
                <button
                  onMouseDown={steerLeft}
                  onMouseUp={centerSteer}
                  onTouchStart={steerLeft}
                  onTouchEnd={centerSteer}
                  className="flex h-14 items-center justify-center rounded-md border border-line bg-white/[0.02] text-ink-2 transition-colors hover:bg-white/[0.05] hover:text-ink active:bg-accent/20"
                  aria-label="Steer left"
                >
                  <ArrowLeft size={20} />
                </button>
                <button
                  onMouseDown={steerRight}
                  onMouseUp={centerSteer}
                  onTouchStart={steerRight}
                  onTouchEnd={centerSteer}
                  className="flex h-14 items-center justify-center rounded-md border border-line bg-white/[0.02] text-ink-2 transition-colors hover:bg-white/[0.05] hover:text-ink active:bg-accent/20"
                  aria-label="Steer right"
                >
                  <ArrowRight size={20} />
                </button>
              </div>

              <div className="mt-3 grid w-full grid-cols-3 gap-2">
                <button onClick={steerLeft} className="btn btn-sm">
                  Left
                </button>
                <button onClick={centerSteer} className="btn btn-sm">
                  Center
                </button>
                <button onClick={steerRight} className="btn btn-sm">
                  Right
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="card flex flex-col items-center justify-between gap-3 border-rose-500/25 bg-rose-500/[0.04] p-4 sm:flex-row">
          <div className="text-[12px] text-rose-300/80">Immediately halts drive and centers steering.</div>
          <button onClick={emergencyStop} className="btn btn-danger w-full sm:w-auto">
            <OctagonX size={14} />
            Emergency stop
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="card p-5">
            <div className="flex items-center gap-2">
              <Gauge size={14} className="text-ink-3" />
              <span className="h2">Vehicle status</span>
            </div>
            <div className="mt-3">
              <Row icon={Activity} label="Drive" value={driveStatus} tone={driveStatus === "FORWARD" ? "text-emerald-300" : driveStatus === "BACKWARD" ? "text-sky-300" : "text-rose-300"} />
              <Row icon={Target} label="Steering" value={steerStatus} tone={steerStatus === "LEFT" ? "text-amber-300" : steerStatus === "RIGHT" ? "text-violet-300" : "text-sky-300"} />
              <Row icon={Gauge} label="Speed" value={`${currentSpeed} PWM`} tone={speedTone} />
              <Row icon={Globe} label="Connection" value={connectionStatus} tone={isConnected ? "text-emerald-300" : "text-rose-300"} />
              <Row icon={Timer} label="Uptime" value={formatUptime(vehicleStatus.uptime)} />
              <Row icon={Wifi} label="Signal" value={`${vehicleStatus.rssi} dBm`} tone={signalTone} />
              <Row icon={Battery} label="Battery" value={`${vehicleStatus.battery}%`} />
              <Row icon={Thermometer} label="Temperature" value={`${vehicleStatus.temperature} °C`} />
            </div>
          </div>

          <div className="card p-5">
            <div className="flex items-center gap-2">
              <Terminal size={14} className="text-ink-3" />
              <span className="h2">Control log</span>
            </div>
            <div className="mt-3 h-64 space-y-1.5 overflow-y-auto rounded-md border border-line bg-canvas p-2.5 font-mono text-[11px]">
              {logs.length === 0 ? (
                <div className="flex h-full items-center justify-center text-center text-ink-3">
                  No activity. Connect to the broker to begin.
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
            <KeyHint keys="W / ↑" label="Accelerate" />
            <KeyHint keys="S / ↓" label="Brake / reverse" />
            <KeyHint keys="A / ←" label="Steer left" />
            <KeyHint keys="D / →" label="Steer right" />
            <KeyHint keys="Space" label="Stop" />
            <KeyHint keys="C" label="Center steering" />
            <KeyHint keys="E" label="Emergency stop" />
            <KeyHint keys="Esc" label="Full stop" />
          </div>
        </div>
      </div>
    </ProtectedRoute>
  );
}

