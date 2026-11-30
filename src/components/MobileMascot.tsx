import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { useHydratedReducedMotion } from "@/lib/use-hydrated-reduced-motion";
import { MASCOT_BODY, MASCOT_HEAD, PixelGrid } from "./mascot";

type IdleAction = "idle" | "jumping" | "looking" | "crouching" | "headBob";

const IDLE_ACTIONS: IdleAction[] = ["idle", "jumping", "looking", "crouching", "headBob"];
const IDLE_WEIGHTS = [30, 12, 20, 10, 28];

/** Same idle register as the desktop mascot, minus walking: the dock glyph
 *  stays put in its tab so the bottom bar never changes width or reflows. */
function pickIdle(): IdleAction {
  const total = IDLE_WEIGHTS.reduce((sum, weight) => sum + weight, 0);
  let roll = Math.random() * total;
  for (let i = 0; i < IDLE_ACTIONS.length; i += 1) {
    roll -= IDLE_WEIGHTS[i]!;
    if (roll <= 0) return IDLE_ACTIONS[i]!;
  }
  return "idle";
}

export function MobileMascot({
  pixel = 3,
  placement,
}: {
  pixel?: number;
  placement: "dock" | "sheet";
}) {
  const reduceMotion = useHydratedReducedMotion();
  const [action, setAction] = useState<IdleAction>("idle");
  const [isBlinking, setIsBlinking] = useState(false);
  const [lookDir, setLookDir] = useState<"left" | "right" | "center">("center");
  const sectionSize = pixel * 8;
  const animate = placement === "dock" && !reduceMotion;

  useEffect(() => {
    if (!animate) return;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const after = (fn: () => void, delay: number) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        fn();
      }, delay);
      timers.add(timer);
    };
    const schedule = () => after(() => {
      setIsBlinking(true);
      after(() => setIsBlinking(false), 120);
      schedule();
    }, 2500 + Math.random() * 3000);
    schedule();
    return () => timers.forEach(clearTimeout);
  }, [animate]);

  useEffect(() => {
    if (!animate) return;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const after = (fn: () => void, delay: number) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        fn();
      }, delay);
      timers.add(timer);
    };
    const schedule = () => after(() => {
      const next = pickIdle();
      setAction(next);
      if (next === "looking") setLookDir(Math.random() > 0.5 ? "left" : "right");
      const hold = next === "jumping" ? 600 : next === "crouching" ? 800 : next === "looking" ? 1600 : 1000;
      after(() => {
        setAction("idle");
        setLookDir("center");
      }, hold);
      schedule();
    }, 1200 + Math.random() * 2600);
    schedule();
    return () => timers.forEach(clearTimeout);
  }, [animate]);

  const head = MASCOT_HEAD.map((row) => [...row]);
  if (isBlinking) {
    const eyes = head[3]!;
    eyes[2] = "#f5d5b8";
    eyes[3] = "#f5d5b8";
    eyes[4] = "#f5d5b8";
    eyes[5] = "#f5d5b8";
  } else if (lookDir === "left") {
    const eyes = head[3]!;
    eyes[2] = "#0099D6";
    eyes[3] = "#ffffff";
    eyes[4] = "#0099D6";
    eyes[5] = "#ffffff";
  } else if (lookDir === "right") {
    const eyes = head[3]!;
    eyes[2] = "#ffffff";
    eyes[3] = "#0099D6";
    eyes[4] = "#ffffff";
    eyes[5] = "#0099D6";
  }

  const headGrid = <PixelGrid grid={head} size={pixel} />;
  const bodyGrid = <PixelGrid grid={MASCOT_BODY} size={pixel} />;

  return (
    <span
      aria-hidden="true"
      data-mobile-mascot={placement}
      className="relative block shrink-0"
      style={{ width: sectionSize, height: sectionSize * 2 }}
    >
      <motion.span
        className="absolute inset-x-0 top-0 block"
        animate={
          placement === "dock" && !reduceMotion
            ? {
                y: action === "jumping" ? -4 : action === "crouching" ? 1 : 0,
                x: action === "looking" ? (lookDir === "left" ? -2 : lookDir === "right" ? 2 : 0) : 0,
              }
            : {}
        }
        transition={
          action === "jumping"
            ? { type: "spring", stiffness: 500, damping: 14 }
            : { type: "spring", stiffness: 300, damping: 20 }
        }
      >
        <motion.span
          className="block"
          animate={
            placement === "dock" && !reduceMotion && action === "headBob"
              ? { rotate: [0, -10, 10, -6, 0] }
              : {}
          }
          transition={{ duration: 0.9, ease: "easeInOut" }}
        >
          {headGrid}
        </motion.span>
      </motion.span>
      <motion.span
        className="absolute block"
        style={{ top: sectionSize, originY: 1 }}
        animate={
          placement === "dock" && !reduceMotion
            ? { scaleY: action === "crouching" ? 0.8 : 1, y: action === "jumping" ? -4 : 0 }
            : {}
        }
        transition={{ type: "spring", stiffness: 300, damping: 20 }}
      >
        {/* Arms are drawn separately from the 8x8 body, the same way the
            desktop mascot draws them: blue sleeve, then a skin-coloured hand. */}
        <motion.span
          className="absolute"
          style={{ left: -pixel * 1.5, top: 0, transformOrigin: "top center" }}
          animate={
            placement === "dock" && !reduceMotion
              ? { rotate: action === "jumping" ? -26 : action === "crouching" ? 12 : 0 }
              : {}
          }
          transition={{ duration: reduceMotion ? 0 : 0.15 }}
        >
          {[0, 1, 2, 3].map((row) => (
            <span
              key={row}
              className="block"
              style={{ width: pixel * 1.5, height: pixel, backgroundColor: row < 2 ? "#00629B" : "#f5d5b8" }}
            />
          ))}
        </motion.span>
        <motion.span
          className="absolute"
          style={{ right: -pixel * 1.5, top: 0, transformOrigin: "top center" }}
          animate={
            placement === "dock" && !reduceMotion
              ? { rotate: action === "jumping" ? 26 : action === "crouching" ? -12 : 0 }
              : {}
          }
          transition={{ duration: reduceMotion ? 0 : 0.15 }}
        >
          {[0, 1, 2, 3].map((row) => (
            <span
              key={row}
              className="block"
              style={{ width: pixel * 1.5, height: pixel, backgroundColor: row < 2 ? "#00629B" : "#f5d5b8" }}
            />
          ))}
        </motion.span>
        {bodyGrid}
      </motion.span>
    </span>
  );
}
