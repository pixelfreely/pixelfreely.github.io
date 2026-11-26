/* Background Remover — runs fully in the browser (ONNX Runtime Web / WebAssembly). No upload, ever.
   Person  : ORMBG + MODNet (both Apache-2.0) via people.js — keeps clothes, hands and legs.
   Object  : @imgly/background-removal 1.7.0 (AGPL-3.0), IS-Net fp16 (same result as full precision).
   Engines are loaded only when first needed. */
const ORT_URL = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/ort.wasm.min.mjs";
const ORT_WASM = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/";
let ortP = null, imglyP = null, peopleP = null;
function getOrt() { if (!ortP) ortP = import(ORT_URL).then((ort) => { ort.env.wasm.wasmPaths = ORT_WASM; return ort; }); return ortP; }
function getPeople() { if (!peopleP) peopleP = import("./people.js"); return peopleP; }
function getImgly() { if (!imglyP) imglyP = import("https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm"); return imglyP; }

async function personCutout(file) {
  const [ort, people] = await Promise.all([getOrt(), getPeople()]);
  const img = await PF.loadImageURL(URL.createObjectURL(file));
  const alpha = await people.personMask(ort, img, { progress: (stage, f) => {
    if (stage === "download") state.setProgress(f * 70, "Downloading the AI models… " + Math.round(f * 100) + "% (first use only — then saved in your browser)");
    else state.setProgress(70 + f * 29, "Removing background…");
  } });
  const w = img.naturalWidth, h = img.naturalHeight, c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true }); ctx.drawImage(img, 0, 0);
  const id = ctx.getImageData(0, 0, w, h), d = id.data;
  for (let i = 0; i < w * h; i++) d[i * 4 + 3] = Math.round(alpha[i] * 255);
  ctx.putImageData(id, 0, 0);
  return PF.canvasToBlob(c, "image/png");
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

function progress(key, current, total) {
  if (!state) return;
  const pct = total > 0 ? Math.round((current / total) * 100) : 0;
  if (String(key).indexOf("fetch") === 0) {
    state.setProgress(pct * 0.7, "Downloading the AI model… " + pct + "% (first use only — it is then saved in your browser)");
  } else {
    state.setProgress(70 + pct * 0.3, "Removing background… " + pct + "%");
  }
}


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
async function cleanEdges(blob) {
  const img = await PF.loadImageURL(URL.createObjectURL(blob));
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const id = ctx.getImageData(0, 0, w, h), d = id.data, n = w * h;
  const r = Math.max(3, Math.round(Math.max(w, h) / 120));
  const m = new Float32Array(n);
  let edge = 0;
  for (let i = 0; i < n; i++) { const a = d[i * 4 + 3]; m[i] = a > 242 ? 1 : 0; if (a > 0 && a <= 242) edge++; }
  if (!edge) return blob;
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
  ctx.putImageData(id, 0, 0);
  return PF.canvasToBlob(c, "image/png");
}

async function run() {
  if (!state || !state.img || running) return;
  running = true;
  cutoutBlob = null;
  const model = segModel.get() === "object" ? "object" : "person";
  state.setProgress(0, "Starting…", true);
  try {
    let blob;
    if (model === "person") blob = await personCutout(state.file);
    else {
      const { removeBackground } = await getImgly();
      blob = await removeBackground(state.file, { progress: progress, output: { format: "image/png", quality: 1 }, model: "isnet_fp16" });
    }
    state.setProgress(99, "Cleaning the edges…");
    try { cutoutBlob = await cleanEdges(blob); } catch (e2) { console.warn("edge clean skipped", e2); cutoutBlob = blob; }
    cutoutForModel = model;
    await composite();
    state.doneProgress("Done. Drag the slider to compare — download your PNG below.");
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
  const img = await PF.loadImageURL(URL.createObjectURL(cutoutBlob));
  const c = document.createElement("canvas");
  c.width = state.width; c.height = state.height;
  const ctx = c.getContext("2d");
  ctx.fillStyle = mode === "white" ? "#ffffff" : $("#bgColour").value;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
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
