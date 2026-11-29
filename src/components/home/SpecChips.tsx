/**
 * Branch figures, in two registers.
 *
 * Phones keep the quiet spec chips: a pixel numeral with a mono uppercase
 * label on a light rounded fill, the way mistral.ai lists model figures
 * (`1.05T`, `52 ACTIVE`). From `md` up the same figures become the hairline
 * ledger the branch has always used: three columns ruled top and bottom,
 * divided by 1px lines, a large pixel numeral with a small tracked label
 * underneath. Still metadata, never hero numbers.
 *
 * Shared by the homepage figure rows so the pattern has one definition.
 */
export interface SpecChipItem {
  value: string | number;
  label: string;
  /** Tighter wording for the phone chip row when the full label is long. */
  shortLabel?: string;
}

const formatValue = (value: string | number) =>
  typeof value === "number" ? String(value).padStart(2, "0") : value;

export function SpecChips({ items, className = "" }: { items: readonly SpecChipItem[]; className?: string }) {
  return (
    <div className={className}>
      <div className="flex flex-wrap justify-center gap-1.5 md:hidden">
        {items.map((item) => (
          <span key={item.label} className="inline-flex items-baseline gap-1.5 rounded-md bg-gray-100 px-2 py-1.5">
            <strong className="font-pixel text-[11px] leading-none text-gray-900">{formatValue(item.value)}</strong>
            <span className="font-mono text-[9px] font-semibold uppercase leading-none tracking-[0.08em] text-gray-600">
              {item.shortLabel ?? item.label}
            </span>
          </span>
        ))}
      </div>

      <dl className="hidden border-y border-gray-200 md:grid md:grid-cols-3">
        {items.map((item, index) => (
          <div
            key={item.label}
            className={`flex flex-col-reverse items-center py-6 text-center lg:py-7 ${index > 0 ? "border-l border-gray-200" : ""}`}
          >
            <dt className="m-0 mt-3 font-mono text-[10px] font-semibold uppercase leading-none tracking-[0.2em] text-gray-500">
              {item.label}
            </dt>
            <dd className="m-0 font-pixel text-3xl leading-none tracking-tight text-gray-900 lg:text-4xl">
              {formatValue(item.value)}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
