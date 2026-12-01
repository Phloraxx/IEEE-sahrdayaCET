/**
 * The IEEE diamond on its own — the mark half of the `/Ieee.svg` lockup, which
 * ships as one flat image (mark + "IEEE" + "SAHRDAYA SB").
 *
 * The mobile nav needs the two parts separate: the mark stays a crisp square at
 * 24px while the branch name is set as type, at a size that is still readable on
 * a phone. Extracted from the same source SVG so the geometry cannot drift.
 */
export function IeeeMark({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="114 126 84 84"
      fill="currentColor"
      role="presentation"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path d="M114.012 167.446L155.459 126L161.115 131.657L119.669 173.103L114.012 167.446Z" />
      <path d="M119.985 161.51L161.504 203.029L155.519 209.014L114 167.495L119.985 161.51Z" />
      <path d="M149.551 202.992L191 161.544L196.973 167.517L155.525 208.965L149.551 202.992Z" />
      <path d="M148.534 184.015L164.308 168.241L171.317 175.25L155.542 191.024L148.534 184.015Z" />
      <path d="M131.547 167.041L141.043 157.545L155.012 171.514L145.516 181.01L131.547 167.041Z" />
      <path d="M148.534 184.007L154.518 178.022L151.505 175.009L145.521 180.993L148.534 184.007Z" />
      <path d="M164.006 134.528L196.992 167.514L189.03 175.476L156.044 142.49L164.006 134.528Z" />
      <path d="M148.536 141.016L167.055 159.536L158.054 168.538L139.534 150.018L148.536 141.016Z" />
      <path d="M166.895 159.387L176.993 169.485L170.993 175.486L160.895 165.387L166.895 159.387Z" />
    </svg>
  );
}
