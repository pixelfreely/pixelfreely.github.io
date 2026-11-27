/* PixelFreely — shared in-browser AI runtime (AGPL-3.0, part of PixelFreely).
   • ONNX Runtime Web 1.20.1 (MIT) is self-hosted in /vendor/ort/ (same origin = no CDN hop,
     and its worker threads can start).
   • Multi-threaded WebAssembly when the page is cross-origin isolated (the tool pages enable
     that with coi-serviceworker, MIT); otherwise it falls back to one thread automatically.
   • Model files are downloaded once and kept in the browser's Cache Storage, so the second
     use (and every later visit) starts instantly — no re-download.
   • Nothing you open is uploaded: only the model files are fetched. */

const BASE = new URL("../vendor/ort/", import.meta.url).href;
const CACHE = "pf-models-v2";
let ortP = null;

export function threads() {
  if (!self.crossOriginIsolated) return 1;
  const hc = navigator.hardwareConcurrency || 4;
  return Math.max(1, Math.min(4, hc - 1 || 1));
}

export function getOrt() {
  if (!ortP) {
    ortP = import(BASE + "ort.wasm.min.mjs").then((ort) => {
      ort.env.wasm.wasmPaths = BASE;
      ort.env.wasm.numThreads = threads();
      return ort;
    });
    ortP.catch(() => { ortP = null; });
  }
  return ortP;
}

export async function isCached(url) {
  try { const c = await caches.open(CACHE); return !!(await c.match(url)); } catch (e) { return false; }
}

const inflight = {};
export function fetchModel(url, onProgress) {
  onProgress = onProgress || (() => {});
  if (inflight[url]) { inflight[url].listeners.push(onProgress); return inflight[url].p; }
  const entry = { listeners: [onProgress] };
  const tell = (f) => entry.listeners.forEach((l) => { try { l(f); } catch (e) {} });
  entry.p = (async () => {
    let cache = null;
    try {
      cache = await caches.open(CACHE);
      const hit = await cache.match(url);
      if (hit) { tell(1); return new Uint8Array(await hit.arrayBuffer()); }
    } catch (e) { cache = null; }
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
    const res = await fetch(url, { mode: "cors" });
    if (!res.ok) throw new Error("Model download failed (" + res.status + ")");
    const total = +res.headers.get("content-length") || 0;
    const reader = res.body.getReader(); const parts = []; let got = 0;
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      parts.push(value); got += value.length; if (total) tell(Math.min(0.999, got / total));
    }
    const buf = new Uint8Array(got); let o = 0; for (const p of parts) { buf.set(p, o); o += p.length; }
    if (cache) { try { await cache.put(url, new Response(buf, { headers: { "content-type": "application/octet-stream" } })); } catch (e) { /* storage full: still works, just not cached */ } }
    tell(1);
    return buf;
  })();
  inflight[url] = entry;
  entry.p.then(() => { delete inflight[url]; }, () => { delete inflight[url]; });
  return entry.p;
}

const sessions = {};
export function getSession(url, onProgress) {
  if (!sessions[url]) {
    sessions[url] = Promise.all([getOrt(), fetchModel(url, onProgress)]).then(([ort, buf]) =>
      ort.InferenceSession.create(buf, { executionProviders: ["wasm"], graphOptimizationLevel: "all" }));
    sessions[url].catch(() => { delete sessions[url]; });
  } else if (onProgress) onProgress(1);
  return sessions[url];
}

/* Let the browser paint (progress bar, status) between heavy steps. */
export const tick = () => new Promise((r) => setTimeout(r, 0));

/* Warm the engine as soon as the user shows intent (tap/drag on the upload box), so the
   download/initialisation overlaps with choosing the photo. If the models are already
   cached, warm up quietly when the page is idle (no data used). */
export function warmOnIntent(dropEl, urlsFn) {
  let started = false;
  const go = () => { if (started) return; started = true; urlsFn().forEach((u) => getSession(u).catch(() => {})); };
  if (dropEl) ["pointerdown", "dragenter", "focusin", "touchstart"].forEach((ev) => dropEl.addEventListener(ev, go, { passive: true, once: true }));
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 1500));
  idle(async () => { const urls = urlsFn(); const all = await Promise.all(urls.map(isCached)); if (all.every(Boolean)) go(); });
  return go;
}
