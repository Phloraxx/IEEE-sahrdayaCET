import { prepareInstall } from "@/features/discovery/install";
import { startTransition, StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import { HydratedRouter } from "react-router/dom";

// Catch the one-shot browser prompt before React hydrates.
const stopInstall = prepareInstall();
if (import.meta.hot) import.meta.hot.dispose(stopInstall);

startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <HydratedRouter />
    </StrictMode>,
  );
});
