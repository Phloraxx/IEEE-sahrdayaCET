import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { trapDialogTab } from '@/lib/dialog-focus-trap';
import GoogleLoginButton from './GoogleLoginButton';
import { IeeeMark } from './IeeeMark';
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
    if (dialog.open) return;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      dialog.animate([
        { transform: 'scale(.78)', opacity: 0 },
        { transform: 'scale(1)', opacity: 1 },
      ], { duration: 340, easing: 'cubic-bezier(.2,.9,.25,1)' });
      dialog.querySelectorAll('[data-reveal]').forEach((child, index) => child.animate([
        { opacity: 0, transform: 'translateY(6px)' },
        { opacity: 1, transform: 'none' },
      ], { duration: 220, delay: 55 + index * 40, easing: 'ease-out', fill: 'backwards' }));
    }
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
  const dismiss = () => {
    const dialog = dialogRef.current;
    if (!dialog?.open || dialog.dataset.closing) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      dialog.close();
      return;
    }
    dialog.dataset.closing = 'true';
    const exit = dialog.animate({ opacity: 0, scale: '0.92' }, { duration: 150, easing: 'ease-in', fill: 'forwards' });
    exit.onfinish = () => dialog.close();
  };
  return (
    /* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- backdrop click is a pointer enhancement; Esc (cancel) and the labelled close button are the keyboard paths */
    <dialog
      ref={dialogRef}
      aria-labelledby="login-modal-title"
      aria-describedby="login-modal-description"
      onClose={closeWithFocusReturn}
      onCancel={event => { event.preventDefault(); dismiss(); }}
      onKeyDown={trapDialogTab}
      onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}
      className="login-surface fixed inset-0 z-[131] m-auto max-h-[calc(100dvh-2rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-[28px] border-0 bg-white p-0 shadow-2xl backdrop:bg-neutral-950/40 backdrop:backdrop-blur-xs focus:outline-none"
    >
      <div className="relative isolate overflow-hidden px-6 pb-7 pt-9 text-center sm:px-8">
        <div aria-hidden="true" className="absolute inset-x-0 top-0 -z-10 h-36 bg-[#f1f1f1] [mask-image:linear-gradient(black,transparent)]"
          style={{ backgroundImage: 'radial-gradient(#00000029 1px, transparent 1px)', backgroundSize: '12px 12px' }} />
        <button type="button" onClick={dismiss} aria-label="Close sign in dialog"
          className="absolute right-2 top-2 grid size-11 place-items-center rounded-full text-neutral-600 hover:bg-white/80 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-black">
          <X size={18} aria-hidden="true" />
        </button>
        <div data-reveal className="mx-auto grid size-16 place-items-center rounded-[20px] bg-white text-[#000000] shadow-[0_6px_20px_#00000014] ring-1 ring-black/5">
          <IeeeMark className="size-10" />
        </div>
        <div data-reveal>
          <p className="mt-5 text-[10px] font-bold uppercase tracking-[.16em] text-[#000000]">IEEE Sahrdaya SB</p>
          <h2 id="login-modal-title" aria-label="SIGN IN" className="mt-1 text-[28px] font-bold tracking-tight text-neutral-950">Sign in</h2>
          <p id="login-modal-description" className="mx-auto mt-2 max-w-[17rem] text-sm leading-5 text-neutral-600">{message || 'Sign in to register, view tickets and manage your events.'}</p>
        </div>
        <div data-reveal className="mt-6">
          <GoogleLoginButton variant="modal" />
        </div>
      </div>
    </dialog>
  );
}
