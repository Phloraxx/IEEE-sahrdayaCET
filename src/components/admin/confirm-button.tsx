import { useRef } from "react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTrigger,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";

interface ConfirmButtonProps {
  label: string;
  /**
   * Accessible name for the icon-only form.
   *
   * An icon is not an accessible name: `label=""` with only an `icon` renders a
   * button that axe reports as `button-name` (critical), and a screen reader
   * announces nothing. Required whenever `label` is empty.
   */
  ariaLabel?: string;
  confirmMessage?: string;
  onConfirm?: () => boolean | undefined;
  variant?: "outline" | "destructive";
  className?: string;
  disabled?: boolean;
  icon?: React.ReactNode;
}

export function ConfirmButton({
  label,
  ariaLabel,
  confirmMessage = "Are you sure?",
  onConfirm,
  variant = "outline",
  className = "",
  disabled = false,
  icon,
}: ConfirmButtonProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          ref={trigger}
          disabled={disabled}
          title={label || ariaLabel}
          aria-label={label ? undefined : ariaLabel}
          className={cn(
            "min-h-9",
            variant === "destructive" &&
              "border-danger/30 text-danger hover:bg-danger/8",
            className,
          )}
        >
          {icon}
          {label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {label || ariaLabel || "Confirm action"}
          </AlertDialogTitle>
          <AlertDialogDescription>{confirmMessage}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>
            {label === "Cancel registration" ? "Keep registration" : "Cancel"}
          </AlertDialogCancel>
          <AlertDialogAction
            variant={variant === "destructive" ? "destructive" : "default"}
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              if (onConfirm) onConfirm();
              else trigger.current?.form?.requestSubmit();
            }}
          >
            {label === "Cancel registration"
              ? "Cancel registration"
              : "Confirm"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
