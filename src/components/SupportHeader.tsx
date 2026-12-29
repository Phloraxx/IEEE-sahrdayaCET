import type { ReactNode } from "react";
import { Link } from "react-router";
import { ArrowLeft } from "lucide-react";
export function SupportHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="rounded-[1.5rem] border border-blue-100 bg-linear-to-br from-[#f4faff] to-[#e4f1fe] px-5 pb-7 pt-3 text-[#092747] sm:px-10 sm:pb-10 sm:pt-6">
      <Link
        to="/"
        className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-ieee-blue hover:underline"
      >
        <ArrowLeft size={16} />
        IEEE Sahrdaya
      </Link>
      <h1 className="mt-3 text-[clamp(2.05rem,5vw,3.8rem)] font-semibold leading-[1.08] tracking-[-.055em]">
        {title}
      </h1>
      {children}
    </header>
  );
}
