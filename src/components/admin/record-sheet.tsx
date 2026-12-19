import { useRef, useState, type ReactNode } from "react";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";

// Radix keeps the portal mounted through the exit animation. Keep the final
// record inside it too, even after the loader has removed the detail parameter.
function LastFrame({ children }: { children: ReactNode }) {
  const [frame, setFrame] = useState(children);
  if (children && children !== frame) setFrame(children);
  return children || frame;
}

export function RecordSheet({
  children,
  onClose,
  className,
  title,
  icon,
  registrationId,
}: {
  children: ReactNode;
  title: string;
  icon: ReactNode;
  onClose: () => void;
  className?: string;
  registrationId?: string;
}) {
  const opener = useRef<HTMLElement | null>(null);
  const rowId = useRef<string | undefined>(undefined);
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <Sheet
      open={!!children}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        className={`record-sheet ${className ?? ""}`}
        aria-describedby={undefined}
        onEscapeKeyDown={(event) => {
          // During the alert's first frame Radix may still be registering its
          // layer. Never let that key dismiss the record behind the alert.
          const alert = document.querySelector('[role="alertdialog"]');
          if (!alert) return;
          event.preventDefault();
          if (alert.getAttribute("data-state") === "open") {
            alert
              .querySelector<HTMLButtonElement>(
                '[data-slot="alert-dialog-cancel"]',
              )
              ?.click();
          }
        }}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          rowId.current = registrationId;
          opener.current =
            document.activeElement instanceof HTMLElement
              ? document.activeElement
              : null;
          heading.current?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          if (document.querySelector('[role="dialog"][data-state="open"]'))
            return;
          const row =
            rowId.current &&
            document.querySelector<HTMLElement>(
              `[data-registration-row="${CSS.escape(rowId.current)}"]`,
            );
          const trigger = opener.current;
          const target =
            trigger?.isConnected &&
            trigger !== document.body &&
            !trigger.matches("main")
              ? trigger
              : row ||
                document.querySelector<HTMLElement>("main[data-page-content]");
          target?.focus({ preventScroll: true });
        }}
      >
        <div className="record-head">
          {icon}
          <SheetTitle ref={heading} tabIndex={-1}>
            {title}
          </SheetTitle>
        </div>
        <div className="record-body">
          <LastFrame>{children}</LastFrame>
        </div>
      </SheetContent>
    </Sheet>
  );
}
