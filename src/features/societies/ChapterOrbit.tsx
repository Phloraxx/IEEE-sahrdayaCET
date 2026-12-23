import { memo } from "react";

// Whole units keep the 132 decorative paths compact in SSR and match on hydration.
function polar(angle: number, radius: number) {
  return [
    Math.round(Math.cos(angle) * radius),
    Math.round(Math.sin(angle) * radius),
  ] as const;
}
const threads = Array.from({ length: 132 }, (_, i) => {
  const a = (i * Math.PI * 2) / 132;
  const [x, y] = polar(a, 245);
  const bend = Math.sin(i * 2.33);
  return {
    x,
    y,
    d: `M0 0 C${polar(a + bend * 1.45, 97)} ${polar(a - bend * 0.44, 184)} ${x} ${y}`,
  };
});
export const ChapterOrbit = memo(function ChapterOrbit({
  labels,
}: {
  labels: string[];
}) {
  return (
    <svg className="sb-orbit" viewBox="-320 -320 640 640" aria-hidden="true">
      <defs>
        <radialGradient id="sb-light">
          <stop stopColor="white" stopOpacity=".86" />
          <stop offset="1" stopColor="#99efff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g className="sb-fibres">
        {threads.map(({ d, x, y }, i) => (
          <g key={i}>
            <path
              d={d}
              fill="none"
              stroke="#cceeff"
              strokeWidth=".65"
              opacity={i % 4 === 0 ? 0.64 : 0.29}
            />
            <circle cx={x} cy={y} r={i % 6 === 0 ? 2.4 : 1.5} fill="white" />
            {i % 7 === 0 && (
              <path
                className="sb-pulse"
                d={d}
                pathLength="100"
                fill="none"
                stroke="white"
                strokeDasharray="3 97"
                style={{ animationDelay: `-${i * 0.17}s` }}
              />
            )}
          </g>
        ))}
      </g>
      <circle r="30" fill="url(#sb-light)" />
      <circle r="3" fill="white" />
      {labels.map((label, i) => {
        const [x, y] = polar(
          (i * Math.PI * 2) / labels.length - Math.PI / 2,
          282,
        );
        return (
          <text
            key={label}
            x={x}
            y={y}
            fill="white"
            textAnchor="middle"
            dominantBaseline="central"
          >
            {label}
          </text>
        );
      })}
    </svg>
  );
});
