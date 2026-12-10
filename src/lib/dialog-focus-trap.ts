import type { KeyboardEvent } from "react";

/**
 * Keep Tab cycling inside a native <dialog>. showModal() makes the rest of
 * the page inert, but Chrome's sequential focus navigation still stops on
 * <body> between the dialog's last and first controls instead of wrapping
 * straight back in — so an explicit cycle is needed at the edges. Middle
 * Tabs are left to the browser.
 */
export function trapDialogTab(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== "Tab") return;
  const root = event.currentTarget;
  const focusables = [...root.querySelectorAll<HTMLElement>(
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )].filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0);
  if (focusables.length === 0) return;
  const first = focusables[0]!;
  const last = focusables[focusables.length - 1]!;
  const active = document.activeElement;
  if (event.shiftKey) {
    if (active === first || active === root) {
      event.preventDefault();
      last.focus();
    }
  } else if (active === last || active === root) {
    event.preventDefault();
    first.focus();
  }
}
