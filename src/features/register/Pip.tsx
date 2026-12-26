import { motion, useReducedMotion } from "framer-motion";
import { useEffect, useState } from "react";

// Keep these short enough for two lines on a typical phone. Never shuffle
// instructions while someone is typing, or make a joke about a payment error.
export function flightLines(
  step: number,
  planet: number,
  member: boolean,
  price: number | null,
  invalid: boolean,
) {
  if (invalid) return "Check the highlighted fields.";
  switch (step) {
    case 0:
      return "Use the name on your photo ID.";
    case 1:
      return "Enter your current college and course.";
    case 2:
      return planet < 0
        ? "Choose one workshop for day two."
        : "You can switch until checkout.";
    case 3:
      return member
        ? "Bring your active IEEE membership card and photo ID for entry."
        : price
          ? `IEEE member? Enter your ID for the ₹${price} pass.`
          : "Both fields are optional.";
    default:
      return "Your workshop is final once you continue to payment.";
  }
}

export function Pip({ step, tip }: { step: number; tip: string | string[] }) {
  const quiet = useReducedMotion();
  const right = step % 2 === 1;
  const [variant, setVariant] = useState(0);
  const lines = typeof tip === "string" ? [tip] : tip;
  const line = lines[variant % lines.length];
  const interactive = lines.length > 1;
  // Pick once per visit, after hydration. Field edits must not reroll the tip.
  useEffect(() => {
    if (!interactive) return;
    const frame = requestAnimationFrame(() =>
      setVariant(Math.floor(Math.random() * lines.length)),
    );
    return () => cancelAnimationFrame(frame);
  }, [step, interactive, lines.length]);
  function shuffle() {
    const skip = 1 + Math.floor(Math.random() * (lines.length - 1));
    setVariant((v) => (v + skip) % lines.length);
  }
  return (
    <aside className="pipChat" data-right={right} aria-label="Pip">
      <motion.div
        className="pipDock"
        layout={quiet ? false : "position"}
        transition={{ layout: { duration: 0.47, ease: [0.45, 0, 0.2, 1] } }}
      >
        <motion.div
          className="pipPilot"
          key={step}
          aria-hidden="true"
          initial={quiet ? false : { y: 0, rotate: 0 }}
          animate={
            quiet
              ? {}
              : {
                  y: [0, -16, -4, 1, 0],
                  rotate: [0, right ? 15 : -15, 0, right ? -4 : 4, 0],
                }
          }
          transition={{ duration: 0.55, ease: "easeInOut" }}
        >
          <span className="pipSuit" key={line}>
            <img src="/media/infinia/3/pip.png" width="39" height="51" alt="" />
            <i />
            <i />
            <i />
          </span>
        </motion.div>
        {interactive && (
          <button
            type="button"
            className="pipTap"
            aria-label="Ask Pip for another tip"
            title="Ask Pip for another tip"
            onClick={shuffle}
          />
        )}
      </motion.div>
      <div className="pipVoice" aria-live="polite" aria-atomic="true">
        <motion.div
          className="pipBubble"
          key={step}
          initial={quiet ? false : { opacity: 0, scale: 0.9, y: 4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{
            duration: 0.23,
            delay: quiet ? 0 : 0.28,
            ease: [0.2, 0.8, 0.2, 1],
          }}
        >
          <motion.span
            key={line}
            initial={quiet ? false : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.19 }}
          >
            {line}
          </motion.span>
        </motion.div>
      </div>
    </aside>
  );
}
