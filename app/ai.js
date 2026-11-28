/* PixelFreely — shared in-browser AI runtime (AGPL-3.0, part of PixelFreely).
   • ONNX Runtime Web 1.20.1 (MIT) is self-hosted in /vendor/ort/ (same origin = no CDN hop).
   • Phones/tablets ALWAYS run single-threaded (28 Nov 2026 fix): multi-threaded WebAssembly
     could hang forever on Android Chrome. Desktop uses up to 4 threads when the page is
     cross-origin isolated (coi-serviceworker, MIT); otherwise one thread.
   • Watchdog: if the engine doesn't start within ~25 s after the files are downloaded, a fresh
     single-threaded engine is started and tried once more; after that a clear error with
     "Try again" is shown — never an endless spinner.
   • The runtime (.wasm) and model files are downloaded once with a visible % and kept in the
     browser's Cache Storage, so every later use starts instantly.
   • Nothing you open is uploaded: only the runtime/model files are fetched. */

const BASE = new URL("../vendor/ort/", import.meta.url).href;
const WASM = BASE + "ort-wasm-simd-threaded.wasm", WASM_BYTES = 11246032;
const CACHE = "pf-models-v2";
const INIT_TIMEOUT = 25000;

export const isMobile = () => !!(self.__pfMobile ||
  /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
  (navigator.userAgentData && navigator.userAgentData.mobile) ||
  (self.matchMedia && matchMedia("(pointer:coarse)").matches && !matchMedia("(pointer:fine)").matches));

let forceSingle = false;
export function threads() {
  if (forceSingle || isMobile() || !self.crossOriginIsolated) return 1;
  const hc = navigator.hardwareConcurrency || 4;
  return Math.max(1, Math.min(4, hc - 1 || 1));
}

function withTimeout(p, ms, msg) {
  let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(msg)), ms); })]).finally(() => clearTimeout(t));
}

export async function isCached(url) {
  try { const c = await caches.open(CACHE); return !!(await c.match(url)); } catch (e) { return false; }
}

const inflight = {};
/* Download once (with progress), keep in Cache Storage. `expect` = real file size, used when
   the server sends gzip (Content-Length is then the compressed size). */
export function fetchModel(url, onProgress, expect) {
  onProgress = onProgress || (() => {});
  if (inflight[url]) { inflight[url].listeners.push(onProgress); onProgress(inflight[url].last || 0); return inflight[url].p; }
  const entry = { listeners: [onProgress], last: 0 };
  const tell = (f) => { entry.last = f; entry.listeners.forEach((l) => { try { l(f); } catch (e) {} }); };
  entry.p = (async () => {
    let cache = null;
    try {
      cache = await caches.open(CACHE);
      const hit = await cache.match(url);
      if (hit) { const b = new Uint8Array(await hit.arrayBuffer()); tell(1); return b; }
    } catch (e) { cache = null; }
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
    const res = await fetch(url, { mode: "cors" });
    if (!res.ok) throw new Error("Download failed (" + res.status + ")");
    const enc = res.headers.get("content-encoding");
    const total = (!enc || enc === "identity") ? (+res.headers.get("content-length") || expect || 0) : (expect || 0);
    const reader = res.body.getReader(); const parts = []; let got = 0;
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      parts.push(value); got += value.length; if (total) tell(Math.min(0.99, got / total));
    }
    const buf = new Uint8Array(got); let o = 0; for (const p of parts) { buf.set(p, o); o += p.length; }
    if (cache) { try { await cache.put(url, new Response(buf, { headers: { "content-type": "application/octet-stream" } })); } catch (e) { /* storage full: still works */ } }
    tell(1);
    return buf;
  })();
  inflight[url] = entry;
  entry.p.then(() => { delete inflight[url]; }, () => { delete inflight[url]; });
  return entry.p;
}
const follow = (url, cb) => { if (inflight[url]) fetchModel(url, cb).catch(() => {}); };

/* Runtime: the .wasm is fetched by us (visible progress + cached) and handed to ORT. A retry
   imports a FRESH copy of the module (different URL = new instance), single-threaded. */
let ortP = null, gen = 0;
function loadOrt(onProgress) {
  if (!ortP) {
    const g = gen;
    ortP = Promise.all([
      import(BASE + "ort.wasm.min.mjs" + (g ? "?r=" + g : "")),
      fetchModel(WASM, onProgress, WASM_BYTES)
    ]).then(([ort, wasm]) => {
      ort.env.wasm.wasmPaths = BASE;
      ort.env.wasm.wasmBinary = wasm;
      ort.env.wasm.numThreads = threads();
      ort.env.wasm.proxy = false;
      return ort;
    });
    ortP.catch(() => { ortP = null; });
  } else if (onProgress) follow(WASM, onProgress);
  return ortP;
}
export function getOrt(onProgress) { return loadOrt(onProgress); }

const sessions = {};
function resetEngine() {
  forceSingle = true; gen++; ortP = null;
  for (const k of Object.keys(sessions)) delete sessions[k];
}
const opts = { executionProviders: ["wasm"], graphOptimizationLevel: "all" };

/* onProgress(f) gets the COMBINED download progress of runtime + model (0..1). */
export function getSession(url, onProgress, expect) {
  const prog = onProgress || (() => {});
  const mb = expect || 4.6e6; let fw = 0, fm = 0;
  const tellAll = () => prog((fw * WASM_BYTES + fm * mb) / (WASM_BYTES + mb));
  const pw = (f) => { fw = f; tellAll(); }, pm = (f) => { fm = f; tellAll(); };
  if (!sessions[url]) {
    const start = async (msg) => {
      const [ort, buf] = await Promise.all([loadOrt(pw), fetchModel(url, pm, expect)]);
      return withTimeout(ort.InferenceSession.create(buf, opts), INIT_TIMEOUT, msg);
    };
    sessions[url] = start("init-timeout").catch((e) => {
      /* Hung or failed start → fresh single-threaded engine, one retry. */
      console.warn("AI engine start failed (" + (e && e.message) + ") — retrying single-threaded");
      resetEngine();
      return start("The AI engine could not start on this device.");
    });
    sessions[url].catch(() => { delete sessions[url]; });
  } else if (onProgress) {
    /* already starting: follow any download still running, else report done */
    if (inflight[WASM] || inflight[url]) { if (!inflight[WASM]) fw = 1; if (!inflight[url]) fm = 1; follow(WASM, pw); follow(url, pm); }
    else prog(1);
  }
  return sessions[url];
}

/* Run with a time limit, so a stuck run shows an error instead of spinning forever. */
export function runWithTimeout(sess, feeds, ms) {
  return withTimeout(sess.run(feeds), ms || 90000, "The AI took too long on this device.");
}

/* Let the browser paint (progress bar, status) between heavy steps. */
export const tick = () => new Promise((r) => setTimeout(r, 0));

/* Warm the engine as soon as the user shows intent (tap/drag on the upload box), so the
   download/initialisation overlaps with choosing the photo. If the files are already
   cached, warm up quietly when the page is idle (no data used). */
export function warmOnIntent(dropEl, urlsFn) {
  let started = false;
  const go = () => { if (started) return; started = true; urlsFn().forEach((u) => getSession(u).catch(() => {})); };
  if (dropEl) ["pointerdown", "dragenter", "focusin", "touchstart"].forEach((ev) => dropEl.addEventListener(ev, go, { passive: true, once: true }));
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 1500));
  idle(async () => { const urls = urlsFn(); const all = await Promise.all(urls.concat([WASM]).map(isCached)); if (all.every(Boolean)) go(); });
  return go;
}
