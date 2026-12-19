import { useState } from "react";

// Infinia's nav swaps in a pink second face. On display type the two faces
// share a pivot behind the baseline so the word never shifts in layout.
export function HeroTitle() {
  const [run, replay] = useState(0);
  return (
    <h1 aria-label="Events">
      <button
        type="button"
        aria-label="Replay Events animation"
        onPointerEnter={(e) => {
          if (e.pointerType === "mouse") replay((v) => v + 1);
        }}
        onClick={() => replay((v) => v + 1)}
      >
        <span key={run} className="ev-word" aria-hidden="true">
          {Array.from("Events", (letter) => (
            <span key={letter} className="ev-glyph" data-face={letter}>
              <span>{letter}</span>
            </span>
          ))}
        </span>
        <span className="ev-period" aria-hidden="true">
          .
        </span>
      </button>
    </h1>
  );
}
