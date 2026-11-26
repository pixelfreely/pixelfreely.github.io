/* AI Image Upscaler — UpscalerJS 1.0.0 + @upscalerjs/esrgan-medium 1.0.0 (both MIT),
   pinned on jsDelivr via importmap. patchSize 64 / padding 4 per the project brief —
   keeps memory bounded on phones. Runs locally with TensorFlow.js; no upload. */
import Upscaler from "upscaler";
import x2 from "model2x";
import x4 from "model4x";

const $ = (s) => document.querySelector(s);
let state = null;
let running = false;
const upscalers = {}; // scale -> Upscaler instance (model loads once, then cached)

const LIMITS = { "2": 1500, "4": 1000 };
const segScale = PF.segmented($("#seg-scale"), () => { if (state && state.img) run(); });

function getUpscaler(scale) {
  if (!upscalers[scale]) upscalers[scale] = new Upscaler({ model: scale === "4" ? x4 : x2 });
  return upscalers[scale];
}

async function run() {
  if (!state || !state.img || running) return;
  const scale = segScale.get();
  const longest = Math.max(state.width, state.height);
  if (longest > LIMITS[scale]) {
    state.fail("This photo is " + state.width + "×" + state.height + " — for " + scale + "× the longest side must be " +
      LIMITS[scale] + "px or less on this device-safe tool. Resize it first (Image Resizer), or choose " +
      (scale === "4" ? "2×" : "a smaller photo") + ".");
    return;
  }
  running = true;
  state.setProgress(0, "Loading the AI model… (first use downloads about 30–50 MB, then it is cached)", true);
  try {
    const upscaler = getUpscaler(scale);
    await upscaler.ready;
    state.setProgress(2, "Upscaling… 0%");
    const dataUrl = await upscaler.upscale(state.img, {
      patchSize: 64,
      padding: 4,
      outputFormat: "png",
      progress: (ratio) => {
        const pct = Math.max(2, Math.round(ratio * 100));
        state.setProgress(pct, "Upscaling… " + pct + "% (patch by patch — large photos take a while)");
      }
    });
    const blob = await (await fetch(dataUrl)).blob();
    state.setResult(blob);
    const outW = state.width * parseInt(scale, 10), outH = state.height * parseInt(scale, 10);
    state.doneProgress("Done — " + outW + "×" + outH + ". Drag the slider to compare.");
    state.showStat('<span class="chip">' + state.width + '×' + state.height + '</span>' +
      '<span class="chip">→ <b>' + outW + '×' + outH + '</b></span>' +
      '<span class="chip">PNG · ' + PF.fmtBytes(blob.size) + '</span>');
  } catch (e) {
    console.error(e);
    state.fail("Upscaling failed. This can happen on low-memory devices with big photos — try 2× or a smaller image.");
  } finally {
    running = false;
  }
}

state = PF.wireSingleTool({
  onLoad: () => {},
  autoProcess: run,
  onDownload: (st) => ({
    blob: st.resultBlob,
    filename: PF.baseName(st.file.name) + "-upscaled-" + segScale.get() + "x.png"
  })
});
