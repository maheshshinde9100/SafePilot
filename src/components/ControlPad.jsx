import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Lock, Minus, OctagonX, Plus } from "lucide-react";
import { useSocket } from "../context/WebSocketContext";

const padBtn =
  "flex h-14 w-full items-center justify-center rounded-md border border-line bg-white/[0.02] text-ink-2 transition-colors duration-150 hover:bg-white/[0.05] hover:text-ink active:bg-accent/20 disabled:opacity-40";

export default function ControlPad({ disabled = false }) {
  const { sendCommand } = useSocket();
  const [speed, setSpeed] = useState(0);
  const pressedRef = useRef(new Set());

  const start = useCallback(
    (cmd) => () => {
      if (disabled) return;
      sendCommand(cmd, { speed });
    },
    [sendCommand, speed, disabled]
  );

  const stop = useCallback(() => {
    if (disabled) return;
    sendCommand("stop");
  }, [sendCommand, disabled]);

  function adjustSpeed(delta) {
    if (disabled) return;
    setSpeed((s) => Math.min(30, Math.max(0, s + delta)));
  }

  useEffect(() => {
    function onKeyDown(e) {
      if (disabled) return;
      const key = e.key.toLowerCase();
      if (pressedRef.current.has(key)) return;
      let cmd = null;
      if (key === "arrowup" || key === "w") cmd = "move_forward";
      else if (key === "arrowdown" || key === "s") cmd = "move_backward";
      else if (key === "arrowleft" || key === "a") cmd = "turn_left";
      else if (key === "arrowright" || key === "d") cmd = "turn_right";
      if (cmd) {
        pressedRef.current.add(key);
        sendCommand(cmd, { speed });
        e.preventDefault();
      }
      if (key === "+") adjustSpeed(5);
      if (key === "-") adjustSpeed(-5);
    }
    function onKeyUp(e) {
      if (disabled) return;
      const key = e.key.toLowerCase();
      if (pressedRef.current.has(key)) {
        pressedRef.current.delete(key);
        stop();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [sendCommand, stop, speed, disabled]);

  return (
    <div className="relative rounded-md border border-line bg-surface p-5">
      {disabled && (
        <div className="absolute inset-0 z-10 flex items-center justify-center rounded-md bg-canvas/80 backdrop-blur-[2px]">
          <div className="text-center">
            <Lock size={16} className="mx-auto mb-2 text-ink-3" />
            <div className="text-[13px] text-ink-2">Remote control is disabled</div>
            <div className="mt-0.5 text-[11px] text-ink-3">Enabled automatically on critical events</div>
          </div>
        </div>
      )}

      <div className="mx-auto grid max-w-[260px] grid-cols-3 gap-2">
        <span />
        <button
          onMouseDown={start("move_forward")}
          onMouseUp={stop}
          onTouchStart={start("move_forward")}
          onTouchEnd={stop}
          className={padBtn}
          disabled={disabled}
          aria-label="Move forward"
        >
          <ChevronUp size={22} />
        </button>
        <span />

        <button
          onMouseDown={start("turn_left")}
          onMouseUp={stop}
          onTouchStart={start("turn_left")}
          onTouchEnd={stop}
          className={padBtn}
          disabled={disabled}
          aria-label="Turn left"
        >
          <ChevronLeft size={22} />
        </button>
        <button
          onClick={() => !disabled && sendCommand("emergency_stop")}
          className="flex h-14 w-full flex-col items-center justify-center gap-0.5 rounded-md border border-rose-500/40 bg-rose-500/10 text-rose-300 transition-colors duration-150 hover:bg-rose-500/20 disabled:opacity-40"
          disabled={disabled}
        >
          <OctagonX size={18} />
          <span className="text-[8px] font-medium uppercase tracking-[0.1em]">Stop</span>
        </button>
        <button
          onMouseDown={start("turn_right")}
          onMouseUp={stop}
          onTouchStart={start("turn_right")}
          onTouchEnd={stop}
          className={padBtn}
          disabled={disabled}
          aria-label="Turn right"
        >
          <ChevronRight size={22} />
        </button>

        <span />
        <button
          onMouseDown={start("move_backward")}
          onMouseUp={stop}
          onTouchStart={start("move_backward")}
          onTouchEnd={stop}
          className={padBtn}
          disabled={disabled}
          aria-label="Move backward"
        >
          <ChevronDown size={22} />
        </button>
        <span />
      </div>

      <div className="mt-5 flex items-center justify-center gap-3 border-t border-line pt-4">
        <button onClick={() => adjustSpeed(-5)} className="btn btn-sm h-7 w-7 px-0" disabled={disabled} aria-label="Decrease speed">
          <Minus size={12} />
        </button>
        <span className="w-24 text-center text-[12px] text-ink-3">
          Speed <span className="font-mono text-[13px] text-ink">{speed}</span> / 30
        </span>
        <button onClick={() => adjustSpeed(5)} className="btn btn-sm h-7 w-7 px-0" disabled={disabled} aria-label="Increase speed">
          <Plus size={12} />
        </button>
      </div>
    </div>
  );
}