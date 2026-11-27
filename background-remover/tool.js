/* Background Remover — runs fully in the browser (ONNX Runtime Web / WebAssembly). No upload, ever.
   Engine: ./engine.js (Person: ORMBG int8 + MODNet · Product/object: IS-Net int8), shared runtime ../app/ai.js.
   Speed-ups (27 Nov 2026): smaller int8 models (70 MB instead of 114 MB for Person), self-hosted
   multi-threaded runtime, models cached after first use, engine warms up while you pick a photo,
   and the full-size photo is processed once (no PNG encode → decode round-trips). */
import { mask, urlsFor } from "./engine.js";
import { warmOnIntent, tick, threads } from "../app/ai.js";

/* Scale the working-size mask to the photo's size on the GPU-accelerated canvas (fast even
   for 12-megapixel photos) and return it as a Uint8 alpha channel. */
function fullAlpha(m, W, H) {
  const c = document.createElement("canvas"); c.width = m.w; c.height = m.h;
  const x = c.getContext("2d"); const id = x.createImageData(m.w, m.h);
  for (let i = 0; i < m.alpha.length; i++) { const v = Math.round(m.alpha[i] * 255); id.data[i * 4] = v; id.data[i * 4 + 3] = 255; }
  x.putImageData(id, 0, 0);
  const big = document.createElement("canvas"); big.width = W; big.height = H;
  const bx = big.getContext("2d", { willReadFrequently: true }); bx.imageSmoothingEnabled = true; bx.imageSmoothingQuality = "high";
  bx.drawImage(c, 0, 0, W, H);
  const d = bx.getImageData(0, 0, W, H).data, a = new Uint8ClampedArray(W * H);
  for (let i = 0; i < a.length; i++) a[i] = d[i * 4];
  return a;
}

const $ = (s) => document.querySelector(s);
let state = null;
let cutoutBlob = null;      // transparent PNG from the model
let cutoutForModel = null;  // which model produced it
let running = false;


const segBg = PF.segmented($("#seg-bg"), () => { updateBgColourRow(); composite(); });
const segModel = PF.segmented($("#seg-model"), () => { if (state && state.img) run(); });
$("#bgColour").addEventListener("input", () => composite());

function updateBgColourRow() { $("#bgColourRow").hidden = segBg.get() !== "colour"; }

/* Edge clean-up ("colour decontamination"). The model's mask is right, but semi-transparent
   edge pixels (hair, soft edges) still carry the OLD background colour, which shows as a
   light/coloured halo on a new background. For every edge pixel we blend its colour toward the
   average colour of nearby solid subject pixels, in proportion to its transparency.
   Alpha is left untouched. Separable box filter, O(pixels), runs once per cut-out. */
function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const o = y * w; let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[o + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[o + x] = acc;
      acc += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}
function cleanEdges(id) {
  const w = id.width, h = id.height, d = id.data, n = w * h;
  const r = Math.max(3, Math.round(Math.max(w, h) / 120));
  const m = new Float32Array(n);
  let edge = 0;
  for (let i = 0; i < n; i++) { const a = d[i * 4 + 3]; m[i] = a > 242 ? 1 : 0; if (a > 0 && a <= 242) edge++; }
  if (!edge) return;
  const den = boxBlur(m, w, h, r);
  const chan = new Float32Array(n);
  for (let ch = 0; ch < 3; ch++) {
    for (let i = 0; i < n; i++) chan[i] = d[i * 4 + ch] * m[i];
    const num = boxBlur(chan, w, h, r);
    for (let i = 0; i < n; i++) {
      const a = d[i * 4 + 3];
      if (a === 0 || a > 242) continue;
      const cover = den[i] / ((2 * r + 1) * (2 * r + 1));
      if (cover < 0.15) continue;
      const f = num[i] / den[i], t = 1 - a / 255;
      d[i * 4 + ch] = Math.round(d[i * 4 + ch] * (1 - t) + f * t);
    }
  }
}

let cutoutCanvas = null;
async function run() {
  if (!state || !state.img || running) return;
  running = true;
  cutoutBlob = null; cutoutCanvas = null;
  const model = segModel.get() === "object" ? "object" : "person";
  const t0 = performance.now();
  state.setProgress(0, "Starting the AI…", true);
  try {
    let downloading = false;
    const m = await mask(state.img, model, (stage, f) => {
      if (stage === "download") {
        if (f < 1) downloading = true;
        if (downloading) state.setProgress(f * 60, "Downloading the AI model… " + Math.round(f * 100) + "% (first time only — then saved in your browser)");
      } else state.setProgress(60 + f * 32, "Removing background…");
    });
    state.setProgress(93, "Applying the cut-out at full size…"); await tick();
    const W = state.width, H = state.height;
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const ctx = c.getContext("2d", { willReadFrequently: true }); ctx.drawImage(state.img, 0, 0, W, H);
    const id = ctx.getImageData(0, 0, W, H), alpha = fullAlpha(m, W, H);
    for (let i = 0; i < alpha.length; i++) id.data[i * 4 + 3] = alpha[i];
    state.setProgress(96, "Cleaning the edges…"); await tick();
    try { cleanEdges(id); } catch (e2) { console.warn("edge clean skipped", e2); }
    ctx.putImageData(id, 0, 0);
    cutoutCanvas = c;
    cutoutBlob = await PF.canvasToBlob(c, "image/png");
    cutoutForModel = model;
    await composite();
    const secs = ((performance.now() - t0) / 1000).toFixed(1);
    state.doneProgress("Done in " + secs + " s" + (threads() > 1 ? " (" + threads() + " CPU threads)" : "") + ". Drag the slider to compare — download your PNG below.");
  } catch (e) {
    console.error(e);
    state.fail("Background removal failed. On low-memory phones the AI can run out of memory — try a smaller photo, or close other tabs and try again.");
  } finally {
    running = false;
  }
}

async function composite() {
  if (!state || !cutoutBlob) return;
  const mode = segBg.get();
  if (mode === "transparent") {
    state.setResult(cutoutBlob);
    state.showStat('<span class="chip">' + state.width + '×' + state.height + '</span>' +
      '<span class="chip">Transparent PNG · <b>' + PF.fmtBytes(cutoutBlob.size) + '</b></span>');
    return;
  }
  const c = document.createElement("canvas");
  c.width = state.width; c.height = state.height;
  const ctx = c.getContext("2d");
  ctx.fillStyle = mode === "white" ? "#ffffff" : $("#bgColour").value;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(cutoutCanvas, 0, 0, c.width, c.height);
  const blob = await PF.canvasToBlob(c, "image/png");
  state.setResult(blob);
  state.showStat('<span class="chip">' + state.width + '×' + state.height + '</span>' +
    '<span class="chip">PNG · <b>' + PF.fmtBytes(blob.size) + '</b></span>');
}

state = PF.wireSingleTool({
  onLoad: () => { updateBgColourRow(); },
  autoProcess: run,
  onDownload: (st) => ({ blob: st.resultBlob, filename: PF.baseName(st.file.name) + "-no-bg.png" })
});

warmOnIntent(document.querySelector("#drop"), () => urlsFor(segModel.get() === "object" ? "object" : "person"));
