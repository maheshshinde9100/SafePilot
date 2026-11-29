const TONES = {
  Normal: { pill: "pill-ok", dot: "bg-emerald-400", text: "text-emerald-300" },
  Warning: { pill: "pill-warn", dot: "bg-amber-400", text: "text-amber-300" },
  Critical: { pill: "pill-bad", dot: "bg-rose-400", text: "text-rose-300" },
};

export default function DriverStatusCard({ status = "Normal", message = "All systems nominal" }) {
  const tone = TONES[status] || TONES.Normal;

  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="eyebrow">Driver status</div>
          <div className="mt-3 flex items-center gap-2.5">
            <span className={`h-2 w-2 rounded-full ${tone.dot}`} />
            <span className={`text-[30px] font-medium leading-none tracking-tight ${tone.text}`}>{status}</span>
          </div>
          <div className="muted mt-2.5">{message}</div>
        </div>
        <span className={`pill ${tone.pill}`}>Live</span>
      </div>

      <div className="mt-5 grid grid-cols-3 divide-x divide-line border-t border-line pt-4">
        <div className="pr-3">
          <div className="text-[10px] uppercase tracking-[0.08em] text-ink-3">Detection</div>
          <div className="mt-1 text-[12px] text-ink-2">Continuous</div>
        </div>
        <div className="px-3">
          <div className="text-[10px] uppercase tracking-[0.08em] text-ink-3">Source</div>
          <div className="mt-1 text-[12px] text-ink-2">On-board sensors</div>
        </div>
        <div className="pl-3">
          <div className="text-[10px] uppercase tracking-[0.08em] text-ink-3">Response</div>
          <div className="mt-1 text-[12px] text-ink-2">Automatic</div>
        </div>
      </div>
    </div>
  );
}