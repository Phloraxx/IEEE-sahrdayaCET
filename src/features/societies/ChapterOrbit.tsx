import { memo } from "react";
import { motion, useReducedMotion, useSpring } from "framer-motion";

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
// On the people side, connect the same perimeter points in two offset loops.
const lace = threads.map(({ x, y }, i) => {
  const a = (i * Math.PI * 2) / threads.length;
  const end = a + Math.PI + 0.76 * Math.sin(a * 4);
  return `M${x} ${y} C${polar(a + 1.08, 210)} ${polar(end - 1.08, 210)} ${polar(end, 245)}`;
});
export const ChapterOrbit = memo(function ChapterOrbit({
  labels,
  woven = false,
}: {
  labels: string[];
  woven?: boolean;
}) {
  const reduced = useReducedMotion();
  const swivel = useSpring(0, { stiffness: 74, damping: 16 });
  const spread = useSpring(1, { stiffness: 94, damping: 15 });
  return (
    <svg
      className="sb-orbit"
      viewBox="-320 -320 640 640"
      aria-hidden="true"
      onPointerMove={
        woven && !reduced
          ? (event) => {
              if (event.pointerType !== "mouse") return;
              const box = event.currentTarget.getBoundingClientRect();
              const x = (event.clientX - box.left) / box.width - 0.5;
              const y = (event.clientY - box.top) / box.height - 0.5;
              swivel.set(62 * x);
              spread.set(1.045 - Math.hypot(x, y) * 0.16);
            }
          : undefined
      }
      onPointerLeave={
        woven
          ? () => {
              swivel.set(0);
              spread.set(1);
            }
          : undefined
      }
    >
      <defs>
        <radialGradient id="sb-light">
          <stop stopColor="white" stopOpacity=".86" />
          <stop offset="1" stopColor="#99efff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <motion.g style={{ rotate: swivel, scale: spread }}>
        <g className="sb-fibres">
          {threads.map(({ d, x, y }, i) => (
            <g key={i}>
              <path
                d={woven ? lace[i] : d}
                fill="none"
                stroke="#cceeff"
                strokeWidth=".65"
                opacity={i % 4 === 0 ? 0.64 : 0.29}
              />
              <circle cx={x} cy={y} r={i % 6 === 0 ? 2.4 : 1.5} fill="white" />
              {i % 7 === 0 && (
                <path
                  className="sb-pulse"
                  d={woven ? lace[i] : d}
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
      </motion.g>
      {woven && (
        <g className="sb-halo" fill="none" stroke="#9ddaff" strokeWidth=".9">
          <circle r="68" strokeDasharray="1 5" />
          <circle r="90" opacity=".4" />
          {[0, 120, 240].map((angle) => (
            <circle
              key={angle}
              transform={`rotate(${angle})`}
              cx="90"
              r="3.2"
              fill="white"
            />
          ))}
        </g>
      )}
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
