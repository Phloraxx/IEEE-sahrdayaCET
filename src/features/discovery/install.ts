interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
}
let promptEvent: InstallPrompt | null = null;
let installedHere = false;
export function appInstalled() {
  return installedHere;
}
export function installReady() {
  return !!promptEvent;
}
function change(event: InstallPrompt | null) {
  promptEvent = event;
  window.dispatchEvent(new Event("branch:install"));
}
export async function install() {
  const event = promptEvent;
  change(null);
  await event?.prompt();
}
export function prepareInstall() {
  function available(event: Event) {
    event.preventDefault();
    installedHere = false;
    change(event as InstallPrompt);
  }
  function installed() {
    installedHere = true;
    change(null);
  }
  // Chrome can offer installation before even the first client module runs.
  const startup = window as Window & {
    __pendingInstall?: InstallPrompt;
    __holdInstall?: EventListener;
  };
  if (startup.__holdInstall)
    window.removeEventListener("beforeinstallprompt", startup.__holdInstall);
  if (startup.__pendingInstall) promptEvent = startup.__pendingInstall;
  delete startup.__pendingInstall;
  delete startup.__holdInstall;
  window.addEventListener("beforeinstallprompt", available);
  window.addEventListener("appinstalled", installed);
  // Register only for built sites. The Vite dev server must keep control of its own reloads.
  if (
    import.meta.env.PROD &&
    window.isSecureContext &&
    "serviceWorker" in navigator
  ) {
    void navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .catch(() => {
        /* Site remains usable when storage is disabled. */
      });
  }
  return () => {
    window.removeEventListener("beforeinstallprompt", available);
    window.removeEventListener("appinstalled", installed);
  };
}
