/**
 * coi-serviceworker.js
 * Enables Cross-Origin Isolation (COOP + COEP) on static hosts like GitHub Pages
 * so SharedArrayBuffer and WebAssembly threads work for CheerpX, v86, and DOSBox-Wasm.
 */
if (typeof window === "undefined") {
  // ---- Service Worker Context ----
  self.addEventListener("install", () => self.skipWaiting());
  self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

  self.addEventListener("fetch", (event) => {
    const req = event.request;
    if (req.cache === "only-if-cached" && req.mode !== "same-origin") return;

    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.status === 0) return res;
          const headers = new Headers(res.headers);
          // credentialless lets cross-origin images (GitHub avatars) load without breaking COEP!
          headers.set("Cross-Origin-Embedder-Policy", "credentialless");
          headers.set("Cross-Origin-Opener-Policy", "same-origin");
          headers.set("Cross-Origin-Resource-Policy", "cross-origin");
          return new Response(res.body, {
            status: res.status,
            statusText: res.statusText,
            headers,
          });
        })
        .catch((err) => {
          console.error("[coi-serviceworker] fetch failed:", err);
          throw err;
        })
    );
  });
} else {
  // ---- Window Context ----
  (() => {
    if (window.crossOriginIsolated || !("serviceWorker" in navigator)) return;

    const reloadedKey = "cw-coi-reloaded";
    navigator.serviceWorker
      .register(new URL("./coi-serviceworker.js", window.location.href).href)
      .then((reg) => {
        reg.addEventListener("updatefound", () => {
          if (!sessionStorage.getItem(reloadedKey)) {
            sessionStorage.setItem(reloadedKey, "1");
            window.location.reload();
          }
        });
        if (reg.active && !navigator.serviceWorker.controller && !sessionStorage.getItem(reloadedKey)) {
          sessionStorage.setItem(reloadedKey, "1");
          window.location.reload();
        }
      })
      .catch((err) => console.warn("[coi-serviceworker] registration skipped:", err));
  })();
}
