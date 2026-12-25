import "@fontsource-variable/hanken-grotesk";
import "@fontsource-variable/source-serif-4/opsz.css";
import "mathlive/fonts.css";
import "mathlive/static.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./store/settings"; // applies theme, text size and angle unit before first paint
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Dev-only handle for manual testing from the console (see TESTING.md).
if (import.meta.env.DEV) {
  void Promise.all([import("./store/notebook"), import("./editor/focus")]).then(([notebook, focus]) => {
    (window as unknown as Record<string, unknown>).__hypatia = { notebook, focus };
  });
}

// Offline support: cache the built app shell (production only).
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
  });
}
