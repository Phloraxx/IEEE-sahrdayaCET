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
  if (invalid)
    return [
      "My scanner spotted a gap. Check the fields in pink.",
      "Tiny detour! Check the bits I marked in pink.",
      "One little hiccup. The pink text has the clues.",
    ];
  switch (step) {
    case 0:
      return [
        "Hi, I’m Pip! What name goes on your space pass?",
        "I’m Pip. You’re…? I need a name for the ticket.",
        "Pip here! Real name, please. “Captain Cool” was taken.",
      ];
    case 1:
      return [
        "Where do you study? I went to the School of Hard Rocks.",
        "Which college? Mine was online. Terrible Wi-Fi on Mars.",
        "Your college? I majored in space. Lots of room to grow.",
      ];
    case 2:
      return planet < 0
        ? [
            "Six planets, one workshop. Where shall we land?",
            "Pick one workshop. My cloning machine’s still in beta.",
            "Each planet is a workshop. Tap one for a closer look.",
          ]
        : [
            [
              "Nice rings. No commitment yet! You can still switch.",
              "Blue looks good on you. Still free to switch planets!",
              "Toasty pick. Want to switch? Tap another planet.",
              "Gold rings! You can still change your orbit.",
              "Minty fresh. You can still pick a different planet.",
              "Pink skies it is! You can still change your mind.",
            ][planet] ?? "You can still switch planets before payment.",
            "Want to switch? Tap another planet. I’ll steer.",
            "I’ll pencil that in. You can switch before checkout.",
          ];
    case 3:
      return member
        ? [
            "Pack active IEEE proof for check-in. I’ll pack snacks.",
            "Bring active IEEE proof to check-in. Jetpack optional.",
            "Active IEEE proof at check-in, please. No moon rocks.",
          ]
        : [
            `IEEE member? Your ID gets you the ₹${price} pass.`,
            `Tiny digits, big perk. IEEE ID for a ₹${price} pass.`,
            `IEEE ID for ₹${price}. No ID? Fly right past this bit.`,
          ];
    default:
      return [
        "Last orbit! Your workshop locks when you go to payment.",
        "Final check! No switching workshops once payment starts.",
        "Happy with your planet? Going to payment locks it in.",
      ];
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
