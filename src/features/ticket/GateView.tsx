import "@/features/infinia/qr.css";
import { useState } from "react";
import { Maximize } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

/** No animation on the code itself. Keep the printed identifier accessible even if the image fails. */
export function GateView({
  id,
  festival = false,
  name, track,
}: {
  id: string;
  festival?: boolean;
  name?: string;
  track?: string | null;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <Dialog onOpenChange={() => setFailed(false)}>
      <DialogTrigger className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#0c1522] px-4 font-semibold text-white">
        <Maximize size={16} />
        {festival ? "Entry QR" : "Enlarge QR"}
      </DialogTrigger>
      <DialogContent
        className={
          festival
            ? "entryViewer grid h-dvh max-h-dvh w-screen max-w-none place-content-center justify-items-center rounded-none border-none bg-[#080611] p-2 text-center text-white motion-reduce:animate-none sm:max-w-none"
            : "grid h-dvh max-h-dvh w-screen max-w-none place-content-center justify-items-center rounded-none border-none bg-white p-2 text-center text-slate-950 data-[state=open]:animate-none sm:max-w-none"
        }
      >
        <DialogTitle>
          {festival ? (
            <img
              alt="INFINIA 3.0"
              src="/media/infinia/3/wordmark.svg"
              width="140"
            />
          ) : (
            "Event check-in"
          )}
        </DialogTitle>
        {name && <strong className="max-w-[90vw] truncate">{name}</strong>}
        {track && <span className="max-w-[90vw] text-sm">{track}</span>}
        {failed ? (
          <p role="alert">Code unavailable. Show the ID below to staff.</p>
        ) : (
          <span className={festival ? "orbitCode" : undefined}>
            <img
              src={`/ticket/${encodeURIComponent(id)}/qr.png`}
              alt="Admission QR"
              width="420"
              height="420"
              className="w-[min(86vw,54dvh,540px)]"
              onError={() => setFailed(true)}
            />
          </span>
        )}
        <DialogDescription
          className={
            festival
              ? "max-w-[90vw] break-all text-[#dcc7ff]"
              : "max-w-[90vw] break-all font-mono text-slate-900"
          }
        >
          {id}
        </DialogDescription>
      </DialogContent>
    </Dialog>
  );
}
