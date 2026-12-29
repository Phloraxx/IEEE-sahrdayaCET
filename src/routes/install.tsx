import { useEffect, useState } from "react";
import { Link } from "react-router";
import Navbar from "@/components/Navbar";
import { Download } from "lucide-react";
import {
  appInstalled,
  install,
  installReady,
} from "@/features/discovery/install";
import "@/features/ticket/journey.css";
export const meta = () => [
  { title: "Install IEEE Sahrdaya" },
  { name: "robots", content: "noindex" },
];
export default function InstallPage() {
  const [guide, showGuide] = useState(false);
  const [ios, setIos] = useState(false);
  const [state, set] = useState("manual");
  useEffect(() => {
    setIos(
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1),
    );
    const mode = matchMedia("(display-mode: standalone)");
    const check = () =>
      set(
        appInstalled() ||
          mode.matches ||
          (navigator as Navigator & { standalone?: boolean }).standalone
          ? "installed"
          : installReady()
            ? "ready"
            : "manual",
      );
    check();
    window.addEventListener("branch:install", check);
    mode.addEventListener("change", check);
    return () => {
      window.removeEventListener("branch:install", check);
      mode.removeEventListener("change", check);
    };
  }, []);
  return (
    <>
      <Navbar />
      <main className="journey-paper grid min-h-dvh place-items-center px-4 py-28">
        <article className="journey-sheet max-w-xl">
          <div className="p-7 sm:p-11">
            <img
              src="/app-192.png"
              className="rounded-2xl bg-white shadow-sm ring-1 ring-sky-100"
              alt=""
              width="66"
              height="66"
            />
            <h1 className="my-5 text-4xl font-semibold leading-none tracking-tighter sm:text-5xl">
              Install IEEE Sahrdaya.
            </h1>
            <p className="leading-6 text-slate-600">
              Open events, passes and certificates straight from your device.
              Sign-in and live ticket checks still need a connection.
            </p>
            {state === "installed" ? (
              <p role="status" className="mt-5 font-bold">
                IEEE Sahrdaya is installed on this device.
              </p>
            ) : (
              <>
                <button
                  type="button"
                  className="mt-5 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-ieee-blue px-4 font-bold text-white hover:bg-sky-800"
                  aria-controls="install-guide"
                  aria-expanded={state === "ready" ? undefined : guide}
                  onClick={() => {
                    if (!installReady()) {
                      showGuide(true);
                      return;
                    }
                    void install()
                      .then(() => showGuide(!appInstalled()))
                      .catch(() => showGuide(true));
                  }}
                >
                  <Download size={18} aria-hidden="true" />
                  {state !== "ready" && ios
                    ? "Add to Home Screen"
                    : state==="ready"? "Install app" : "Show install steps"}
                </button>
                <p className="mt-2 text-center text-xs text-slate-600">
                  {state === "ready"
                    ? "Confirm in your browser to finish."
                    : "Opens installation instructions for your device."}
                </p>
                <details
                  id="install-guide"
                  className="mt-5 space-y-3 border-t border-dashed border-slate-300 pt-4 text-sm leading-6"
                  open={guide}
                  onToggle={(e) => showGuide(e.currentTarget.open)}
                >
                  <summary className="cursor-pointer font-semibold">
                    How to install manually
                  </summary>
                  <div className="flex flex-col gap-3">
                    <p className={ios ? "order-first" : ""}>
                      <strong>iPhone or iPad</strong> · In Safari, tap Share →
                      Add to Home Screen. Choose Open as Web App if offered,
                      then Add.
                    </p>
                    <p className={ios ? "" : "order-first"}>
                      <strong>Android or desktop</strong> · In Chrome or Edge,
                      open the browser menu and choose Install app or Add to
                      Home screen. In Safari on Mac, choose File → Add to Dock.
                    </p>
                    <p>
                      If your browser doesn’t offer installation, open this page
                      outside private browsing or save a bookmark.
                    </p>
                  </div>
                </details>
              </>
            )}
            <Link
              to="/my-events"
              viewTransition
              className="mt-5 inline-flex min-h-11 items-center font-semibold text-ieee-blue"
            >
              Open My Events ↗
            </Link>
          </div>
          <div aria-hidden="true" className="branch-skyline" />
        </article>
      </main>
    </>
  );
}
