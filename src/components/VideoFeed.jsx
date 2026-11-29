import { Camera } from "lucide-react";

export default function VideoFeed({ title, src, height }) {
  return (
    <div className="card flex h-full flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b border-line px-3 py-2">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-ink-2">
          <Camera size={12} className="text-ink-3" />
          {title}
        </div>
        <span className="pill pill-info">Offline</span>
      </div>
      <div
        className={`flex w-full items-center justify-center bg-canvas ${height ? "" : "aspect-video"}`}
        style={height ? { height } : undefined}
      >
        {src ? (
          <img src={src} alt={title} className="h-full w-full object-cover" />
        ) : (
          <span className="text-[11px] uppercase tracking-[0.08em] text-ink-3">No signal</span>
        )}
      </div>
    </div>
  );
}