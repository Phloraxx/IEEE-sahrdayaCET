import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { trapDialogTab } from '@/lib/dialog-focus-trap';
import GoogleLoginButton from './GoogleLoginButton';
import { MASCOT_BODY_PEEK, MASCOT_HEAD, PixelGrid } from './mascot';
interface LoginModalProps { isOpen: boolean; onClose: () => void; message?: string; returnFocus?: () => HTMLElement | null; }
// Native <dialog>: this used Radix Dialog, which pulled the shared Radix
// chunk into every public page through the navbar. showModal gives the same
// trap, Esc and backdrop; focus return stays explicit (see onClose below).
export default function LoginModal({ isOpen, onClose, message, returnFocus }: LoginModalProps) {
  const opener = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) dialog.showModal();
    // Native modal focus starts on the dialog element itself; a Tab from
    // there can leave the trap in some engines. Move focus to the first
    // control explicitly (Radix focused the first focusable descendant).
    dialog.querySelector<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')?.focus();
  }, [isOpen]);
  if (!isOpen) return null;
  const closeWithFocusReturn = () => {
    const explicitTarget = returnFocus?.();
    const target = explicitTarget || (opener.current?.isConnected && opener.current.tagName !== 'BODY' ? opener.current : document.querySelector<HTMLElement>('button[aria-label="Open more navigation"]'));
    onClose();
    if (target) target.focus();
  };
  return (
    /* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- backdrop click is a pointer enhancement; Esc (cancel) and the labelled close button are the keyboard paths */
    <dialog
      ref={dialogRef}
      aria-labelledby="login-modal-title"
      aria-describedby="login-modal-description"
      onClose={closeWithFocusReturn}
      onKeyDown={trapDialogTab}
      onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
      className="fixed left-1/2 top-1/2 z-[131] m-0 max-h-[calc(100dvh-2rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-gray-200 bg-white p-0 shadow-2xl backdrop:bg-black/50 backdrop:backdrop-blur-xs focus:outline-none"
    >
      <div className="h-1 bg-linear-to-r from-ieee-blue via-ieee-light-blue to-ieee-blue" />
      <button type="button" onClick={() => dialogRef.current?.close()} aria-label="Close sign in dialog" className="absolute right-3 top-3 grid h-11 w-11 place-items-center rounded-full text-gray-500 hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-ieee-blue"><X size={18} aria-hidden="true" /></button>
      <div className="relative px-6 pb-7 pt-8 text-center sm:px-8">
        <div aria-hidden="true" className="absolute left-6 top-0" style={{ imageRendering: 'pixelated' }}><PixelGrid grid={MASCOT_HEAD} size={5} /><PixelGrid grid={MASCOT_BODY_PEEK} size={5} /></div>
        <h2 id="login-modal-title" className="mb-4 mt-12 font-pixel text-lg tracking-tight text-gray-900">SIGN IN</h2>
        <p id="login-modal-description" className="mb-7 text-sm leading-relaxed text-gray-600">{message || 'Sign in to register, view tickets and manage your events.'}</p>
        <GoogleLoginButton variant="full-width" />
        <p className="mt-5 text-xs leading-5 text-gray-500">Continue securely with your Google account.</p>
      </div>
    </dialog>
  );
}
