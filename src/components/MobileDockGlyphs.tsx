/**
 * The dock's own icon set.
 *
 * The rest of the site uses thin line icons, but the dock sits next to the
 * pixel mascot and the Press Start 2P wordmark, so it gets solid two-tone
 * glyphs instead: they hold their shape at 20px on a tinted plate, and the
 * filled silhouette is a second signal that does not rely on colour.
 *
 * Every glyph is drawn on the same 24x24 grid as the line set, so the shared
 * 32px icon slot and the label baseline do not move.
 */
type GlyphProps = { className?: string };

const glyph = {
  viewBox: "0 0 24 24",
  fill: "currentColor",
  "aria-hidden": true,
  focusable: "false",
} as const;

export function DockHome({ className }: GlyphProps) {
  return (
    <svg {...glyph} className={className}>
      <path d="M12 2.6 21.2 10.4a1 1 0 0 1 .35.75V20a1.5 1.5 0 0 1-1.5 1.5h-4.9v-5.9H9.85v5.9h-4.9A1.5 1.5 0 0 1 3.45 20v-8.85a1 1 0 0 1 .35-.75Z" />
    </svg>
  );
}

export function DockEvents({ className }: GlyphProps) {
  return (
    <svg {...glyph} className={className}>
      <rect x="3.2" y="4.6" width="17.6" height="16.2" rx="3.2" />
      <rect x="7.4" y="2.2" width="1.9" height="3.6" rx=".9" />
      <rect x="14.7" y="2.2" width="1.9" height="3.6" rx=".9" />
      {/* Date cells are punched out of the body, so they read on any dock
          surface instead of relying on a second ink. */}
      <g fill="var(--calendar-cells, #fff)" opacity=".9">
        <rect x="6.8" y="10.4" width="2.8" height="2.4" rx=".7" />
        <rect x="11" y="10.4" width="2.8" height="2.4" rx=".7" />
        <rect x="15.2" y="10.4" width="2.8" height="2.4" rx=".7" />
        <rect x="6.8" y="14.6" width="2.8" height="2.4" rx=".7" />
        <rect x="11" y="14.6" width="2.8" height="2.4" rx=".7" />
      </g>
    </svg>
  );
}

export function DockSocieties({ className }: GlyphProps) {
  return (
    <svg {...glyph} className={className}>
      {/* The second figure is a tone, not a second colour. */}
      <g opacity=".42">
        <circle cx="17.4" cy="9.4" r="2.7" />
        <path d="M14.7 20.3c.3-3.3 2.1-5 4.6-5s4.2 1.7 4.5 5Z" />
      </g>
      <circle cx="8.9" cy="7.7" r="3.7" />
      <path d="M2.5 20.3c.4-4 2.8-6.1 6.4-6.1s6 2.1 6.4 6.1Z" />
    </svg>
  );
}
