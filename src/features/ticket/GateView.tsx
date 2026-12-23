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
export function GateView({ id }: { id: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <Dialog onOpenChange={() => setFailed(false)}>
      <DialogTrigger className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#0c1522] px-4 font-semibold text-white">
        <Maximize size={16} />
        Enlarge QR
      </DialogTrigger>
      <DialogContent className="grid h-dvh max-h-dvh w-screen max-w-none place-content-center justify-items-center rounded-none border-none bg-white p-2 text-center text-slate-950 data-[state=open]:animate-none sm:max-w-none">
        <DialogTitle>Event check-in</DialogTitle>
        {failed ? (
          <p role="alert">Code unavailable. Show the ID below to staff.</p>
        ) : (
          <img
            src={`/ticket/${encodeURIComponent(id)}/qr.png`}
            alt="Admission QR"
            width="420"
            height="420"
            className="w-[min(94vw,63dvh,540px)]"
            onError={() => setFailed(true)}
          />
        )}
        <DialogDescription className="max-w-[90vw] break-all font-mono text-slate-900">
          {id}
        </DialogDescription>
      </DialogContent>
    </Dialog>
  );
}
