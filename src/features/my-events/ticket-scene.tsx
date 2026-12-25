import {
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from "framer-motion";
import { useId } from "react";
import { StarsBackground } from "@/components/ui/stars-background";
import pip from "./pip.svg";

// One continuous skyline across the ticket. Step on whole pixel boundaries.
function ridge(heights: number[]) {
  let path = "M0 88";
  for (let x = 0; x < 160; x++) {
    const position = (x * (heights.length - 1)) / 160,
      i = Math.floor(position);
    const start = heights[i] ?? 88;
    const y = start + ((heights[i + 1] ?? start) - start) * (position - i);
    path += `V${Math.round(y + Math.sin(x * 0.75) * 0.93 + Math.sin(x * 1.92) * 0.55)}h1`;
  }
  return `${path}V88Z`;
}
const hills = [
  ridge([85, 73, 78, 66, 71, 61, 66, 55, 61, 57, 62, 53, 59, 54, 40, 52, 45]),
  ridge([84, 85, 79, 72, 76, 66, 78, 70, 69, 62, 68, 60, 64, 59, 54, 60, 47]),
  ridge([87, 75, 82, 76, 85, 81, 74, 78, 74, 77, 70, 70, 67, 73, 60, 59, 55]),
  ridge([88, 88, 82, 85, 84, 82, 89, 81, 80, 83, 80, 76, 75, 71, 74, 67, 66]),
];
const sky = ["#cbb4ff", "#8f70d2", "#4c357d", "#211836"];
const ease = { stiffness: 110, damping: 21 };
export function TicketScene({ festival }: { festival: boolean }) {
  const reduced = useReducedMotion();
  const clip = useId();
  const x = useMotionValue(0);
  const drag = useSpring(x, ease);
  const back = useTransform(drag, (v) => -v * 0.28);
  return (
    <div
      className="pass-scene"
      aria-hidden="true"
      onPointerMove={(e) => {
        if (!reduced && e.pointerType === "mouse") {
          const box = e.currentTarget.getBoundingClientRect();
          x.set(24 * ((e.clientX - box.left) / box.width - 0.5));
        }
      }}
      onPointerLeave={() => x.set(0)}
    >
      {festival ? (
        <>
          <StarsBackground
            starDensity={0.00053}
            minTwinkleSpeed={0.8}
            starColor="#e1d6ff"
          />
          <motion.img
            className="pass-orbit"
            draggable={false}
            src="/media/infinia/saturn.webp"
            alt=""
            style={{ x: drag }}
            animate={reduced ? {} : { y: [0, -7, 0], rotate: [0, -3, 0] }}
            transition={{ duration: 4.4, ease: "easeInOut", repeat: reduced ? 0 : Infinity }}
          />
          <motion.svg
            viewBox="0 0 160 88"
            preserveAspectRatio="none"
            className="pass-peak"
            shapeRendering="crispEdges"
            style={{ x: back }}
          >
            {hills.map((d, i) => (
              <path key={sky[i]} fill={sky[i]} d={d} />
            ))}
          </motion.svg>
          <motion.img
            className="pass-pilot"
            draggable={false}
            alt=""
            src={pip}
            style={{ x: back }}
            animate={
              reduced
                ? {}
                : { y: [0, -19, 0, -6, 0], rotate: [0, -12, 0, 5, 0] }
            }
            transition={{ duration: 1.3, delay: 0.5, repeat: reduced ? 0 : Infinity, repeatDelay:3.6 }}
          />
        </>
      ) : (
        <>
          <svg
            className="pass-ripple"
            viewBox="0 0 480 310"
            preserveAspectRatio="xMidYMid slice"
          >
            <defs>
              <pattern
                id={clip}
                width="12"
                height="12"
                patternUnits="userSpaceOnUse"
              >
                <circle cx="2" cy="2" r="1" fill="white" opacity=".35" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill={`url(#${clip})`} />
            {Array.from({ length: 6 }, (_, i) => (
              <motion.circle
                key={i}
                cx="306"
                cy="242"
                r={74 + i * 30}
                fill="none"
                stroke="white"
                strokeOpacity={0.34 - i * 0.045}
                strokeDasharray="2 4"
                animate={reduced ? {} : { pathLength: [0, 1] }}
                transition={{ duration: 1.1, delay: i * 0.08 }}
              />
            ))}
          </svg>
          <motion.img
            src="/sahrdaya-campus.png"
            draggable={false}
            alt=""
            className="pass-campus"
            style={{ x: drag }}
          />
        </>
      )}
    </div>
  );
}
