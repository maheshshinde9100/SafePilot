export default function Sparkline({
  data = [],
  color = "#9fa3fc",
  height = 48,
  strokeWidth = 1.75,
}) {
  if (!Array.isArray(data) || data.length === 0) {
    return <div className="text-[11px] text-ink-3">No samples yet</div>;
  }

  const width = 200;
  const max = Math.max(...data);
  const min = Math.min(...data);
  const range = max - min || 1;
  const dx = width / Math.max(1, data.length - 1);
  const y = (v) => height - 4 - ((v - min) / range) * (height - 8);
  const points = data.map((v, i) => `${(i * dx).toFixed(2)},${y(v).toFixed(2)}`).join(" ");
  const area = `0,${height} ${points} ${width},${height}`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="h-12 w-full"
      aria-hidden="true"
    >
      <polygon points={area} fill={color} fillOpacity="0.08" />
      <polyline
        points={points}
        fill="none"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}