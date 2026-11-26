/* Background Remover — @imgly/background-removal 1.7.0 (AGPL-3.0), pinned on jsDelivr.
   Runs fully in the browser (ONNX Runtime Web / WebAssembly). No upload, ever. */
import { removeBackground } from "https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm";

const $ = (s) => document.querySelector(s);
let state = null;
let cutoutBlob = null;      // transparent PNG from the model
let cutoutForModel = null;  // which model produced it
let running = false;

const MODELS = { fast: "isnet_quint8", best: "isnet_fp16" };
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

async function run() {
  if (!state || !state.img || running) return;
  running = true;
  cutoutBlob = null;
  const model = MODELS[segModel.get()] || MODELS.best;
  state.setProgress(0, "Starting…", true);
  try {
    const blob = await removeBackground(state.file, {
      progress: progress,
      output: { format: "image/png", quality: 1 },
      model: model
    });
    cutoutBlob = blob;
    cutoutForModel = model;
    await composite();
    state.doneProgress("Done. Drag the slider to compare — download your PNG below.");
  } catch (e) {
    console.error(e);
    state.fail("Background removal failed. On low-memory phones the Best model can run out of memory — try the Fast model, or a smaller photo.");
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
