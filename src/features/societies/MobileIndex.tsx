import type { ReactElement, ReactNode } from "react";
import { List } from "lucide-react";
import { Popover } from "radix-ui";
import { motion, useReducedMotion } from "framer-motion";

export default function MobileIndex({
  title,
  indexLabel,
  open,
  onOpenChange,
  trigger,
  children,
}: {
  title: string;
  indexLabel: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: ReactElement;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          asChild
          align="end"
          sideOffset={14}
          collisionPadding={12}
          aria-label={title}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            const selected = (
              event.target as HTMLElement
            ).querySelector<HTMLElement>("[aria-current]");
            selected?.focus({ preventScroll: true });
            selected?.scrollIntoView({
              block: "center",
              behavior: "instant",
            });
          }}
        >
          <motion.div
            className="sb-index"
            initial={reduced ? false : { scale: 0.28, opacity: 0, y: -10 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 420, damping: 30 }}
          >
            <div className="sb-rail-title">
              <List size={15} /> On this page
            </div>
            <nav aria-label={indexLabel}>{children}</nav>
          </motion.div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
