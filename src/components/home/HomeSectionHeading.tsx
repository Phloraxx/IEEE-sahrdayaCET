import type { ReactNode } from "react";

interface HomeSectionHeadingProps {
  index?: string;
  label: string;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  inverse?: boolean;
}

export function HomeSectionHeading({
  index,
  label,
  title,
  description,
  action,
  inverse = false,
}: HomeSectionHeadingProps) {
  const muted = inverse ? "text-white/50" : "text-gray-500";
  const rule = inverse ? "border-white/15" : "border-gray-200";

  return (
    <div className={`grid gap-4 border-t ${rule} pt-5 md:grid-cols-12 md:items-start md:gap-8`}>
      <div className="md:col-span-7 xl:col-span-8">
        <div className="flex items-center gap-3">
          {index ? <span className={`font-pixel text-[10px] ${inverse ? "text-[#58c6ff]" : "text-ieee-blue"}`}>{index}</span> : null}
          <span className={`font-mono text-[9px] font-semibold uppercase tracking-[0.2em] ${muted}`}>{label}</span>
        </div>
        <h2 className={`mt-5 max-w-4xl text-4xl font-bold leading-[0.98] tracking-[-0.045em] sm:text-5xl lg:text-6xl ${inverse ? "text-white" : "text-gray-950"}`}>
          {title}
        </h2>
      </div>
      {(description || action) && (
        <div className="flex flex-col items-start gap-2 md:col-span-5 md:pt-7 xl:col-span-4">
          {description ? <div className={`max-w-[46ch] text-[0.9375rem] leading-6 lg:text-base lg:leading-7 ${muted}`}>{description}</div> : null}
          {action}
        </div>
      )}
    </div>
  );
}
