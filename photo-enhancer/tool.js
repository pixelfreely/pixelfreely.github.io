/* Photo Enhancer — AI restoration in the browser, then optional light/colour/sharpen finishing.
   AI: Real-ESRGAN "realesr-general-x4v3" + "realesr-general-wdn-x4v3" (BSD-3-Clause, Xintao Wang),
   converted to ONNX and bundled in /assets/models (4.9 MB each). "Natural" blends the two weights
   50/50 (Real-ESRGAN's own denoise-strength method); "Strong clean-up" is x4v3 alone.
   Runs on ONNX Runtime Web (MIT), multi-threaded when the page is cross-origin isolated.
   The photo is processed tile by tile so phones don't run out of memory. Nothing is uploaded. */
import { getOrt, getSession, warmOnIntent, tick, threads } from "../app/ai.js";

const MODEL = {
  natural: new URL("../assets/models/enh_natural.onnx", import.meta.url).href,
  strong: new URL("../assets/models/enh_strong.onnx", import.meta.url).href
};
/* input = long side the AI works on; output is 4× that, capped. */
const QUALITY = { fast: { input: 512, cap: 2048 }, best: { input: 768, cap: 3072 } };
const TILE = 192, PAD = 16;

const $ = (s) => document.querySelector(s);
const byId = (id) => document.getElementById(id);
let state = null, running = false, pending = false;
let base = null, baseKey = "";   // AI result, reused while only the finishing sliders change

const segAi = PF.segmented($("#seg-ai"), () => runAll());
const segQ = PF.segmented($("#seg-q"), () => runAll());

/* ---------- AI pass (tiled, 4×) ---------- */
async function aiEnhance(img, styleKey, qKey, onProg) {
  const q = QUALITY[qKey] || QUALITY.fast;
  const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
  const k = Math.min(1, q.input / Math.max(W, H));
  const w = Math.max(8, Math.round(W * k)), h = Math.max(8, Math.round(H * k));
  const src = document.createElement("canvas"); src.width = w; src.height = h;
  const sx = src.getContext("2d", { willReadFrequently: true }); sx.imageSmoothingQuality = "high"; sx.drawImage(img, 0, 0, w, h);
  const sd = sx.getImageData(0, 0, w, h).data;

  const sess = await getSession(MODEL[styleKey], (f) => onProg("download", f), 4.9e6);
  const ort = await getOrt(); /* same engine instance as the session */
  const OW = w * 4, OH = h * 4;
  const out = new ImageData(OW, OH), od = out.data;
  const tiles = [];
  for (let ty = 0; ty < h; ty += TILE) for (let tx = 0; tx < w; tx += TILE) tiles.push([tx, ty]);
  let done = 0;
  onProg("run", 0);
  for (const [tx, ty] of tiles) {
    const tw = Math.min(TILE, w - tx), th = Math.min(TILE, h - ty);
    const x0 = Math.max(0, tx - PAD), y0 = Math.max(0, ty - PAD);
    const x1 = Math.min(w, tx + tw + PAD), y1 = Math.min(h, ty + th + PAD);
    const iw = x1 - x0, ih = y1 - y0, n = iw * ih, t = new Float32Array(3 * n);
    for (let y = 0; y < ih; y++) for (let x = 0; x < iw; x++) {
      const si = ((y0 + y) * w + (x0 + x)) * 4, di = y * iw + x;
      t[di] = sd[si] / 255; t[n + di] = sd[si + 1] / 255; t[2 * n + di] = sd[si + 2] / 255;
    }
    const feeds = {}; feeds[sess.inputNames[0]] = new ort.Tensor("float32", t, [1, 3, ih, iw]);
    const r = (await sess.run(feeds))[sess.outputNames[0]].data;
    const rw = iw * 4, rn = rw * ih * 4, ox = (tx - x0) * 4, oy = (ty - y0) * 4;
    for (let y = 0; y < th * 4; y++) {
      const row = (oy + y) * rw, orow = (ty * 4 + y) * OW;
      for (let x = 0; x < tw * 4; x++) {
        const s = row + ox + x, d = (orow + tx * 4 + x) * 4;
        od[d] = r[s] * 255 + 0.5; od[d + 1] = r[rn + s] * 255 + 0.5; od[d + 2] = r[2 * rn + s] * 255 + 0.5; od[d + 3] = 255;
      }
    }
    done++; onProg("run", done / tiles.length); await tick();
  }
  const big = document.createElement("canvas"); big.width = OW; big.height = OH; big.getContext("2d").putImageData(out, 0, 0);
  const fk = Math.min(1, q.cap / Math.max(OW, OH));
  if (fk >= 1) return big;
  const fin = document.createElement("canvas"); fin.width = Math.round(OW * fk); fin.height = Math.round(OH * fk);
  const fx = fin.getContext("2d"); fx.imageSmoothingQuality = "high"; fx.drawImage(big, 0, 0, fin.width, fin.height);
  return fin;
}

/* ---------- finishing: auto light & contrast, saturation, sharpen ---------- */
function finish(srcCanvas) {
  const amount = +byId("rng-amount").value / 100, sat = +byId("rng-sat").value / 100, sharp = +byId("rng-sharp").value / 100;
  byId("val-amount").textContent = byId("rng-amount").value + "%";
  byId("val-sat").textContent = byId("rng-sat").value;
  byId("val-sharp").textContent = byId("rng-sharp").value + "%";
  const w = srcCanvas.width, h = srcCanvas.height;
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true }); ctx.drawImage(srcCanvas, 0, 0);
  if (amount === 0 && sat === 0 && sharp === 0) return c;
  const sample = document.createElement("canvas"), sw = Math.min(256, w), sh = Math.max(1, Math.round(sw * h / w));
  sample.width = sw; sample.height = sh;
  const sc = sample.getContext("2d", { willReadFrequently: true }); sc.drawImage(c, 0, 0, sw, sh);
  const sdata = sc.getImageData(0, 0, sw, sh).data, hist = new Uint32Array(256), total = sw * sh;
  for (let i = 0; i < sdata.length; i += 4) hist[Math.round(0.2126 * sdata[i] + 0.7152 * sdata[i + 1] + 0.0722 * sdata[i + 2])]++;
  const pct = (p) => { let acc = 0; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= total * p) return v; } return 255; };
  let lo = pct(0.01), hi = pct(0.995); if (hi - lo < 24) { lo = 0; hi = 255; }
  const black = lo * amount, white = 255 - (255 - hi) * amount, range = Math.max(1, white - black);
  let blur = null;
  if (sharp > 0) {
    const b = document.createElement("canvas"); b.width = w; b.height = h;
    const bx = b.getContext("2d", { willReadFrequently: true }); bx.filter = "blur(1.5px)"; bx.drawImage(c, 0, 0); bx.filter = "none";
    blur = bx.getImageData(0, 0, w, h).data;
  }
  const id = ctx.getImageData(0, 0, w, h), d = id.data, satF = 1 + sat;
  for (let j = 0; j < d.length; j += 4) {
    for (let ch = 0; ch < 3; ch++) {
      let v = (d[j + ch] - black) * 255 / range;
      if (blur) v += (v - ((blur[j + ch] - black) * 255 / range)) * sharp * 1.2;
      d[j + ch] = v;
    }
    const lum = 0.2126 * d[j] + 0.7152 * d[j + 1] + 0.0722 * d[j + 2];
    d[j] = lum + (d[j] - lum) * satF; d[j + 1] = lum + (d[j + 1] - lum) * satF; d[j + 2] = lum + (d[j + 2] - lum) * satF;
  }
  ctx.putImageData(id, 0, 0);
  return c;
}

async function output(t0) {
  const c = finish(base);
  const type = state.file.type === "image/png" ? "image/png" : "image/jpeg";
  const blob = await PF.canvasToBlob(c, type, 0.93);
  state.setResult(blob);
  state.showStat('<span class="chip">' + state.width + "×" + state.height + "</span>" +
    '<span class="chip">→ <b>' + c.width + "×" + c.height + "</b></span>" +
    '<span class="chip">' + (type === "image/png" ? "PNG" : "JPG") + " · " + PF.fmtBytes(blob.size) + "</span>");
  if (t0) state.doneProgress("Enhanced in " + ((performance.now() - t0) / 1000).toFixed(1) + " s" + (threads() > 1 ? " (" + threads() + " CPU threads)" : "") + ". Drag the slider to compare, fine-tune below, then download.");
  else state.doneProgress("Updated. Drag the slider to compare, then download.");
}

async function runAll() {
  if (!state || !state.img) return;
  if (running) { pending = true; return; }
  running = true; pending = false;
  const style = segAi.get(), q = segQ.get(), key = style + "|" + q + "|" + state.url;
  const t0 = performance.now();
  try {
    if (style === "off") {
      if (key !== baseKey) {
        base = document.createElement("canvas"); base.width = state.width; base.height = state.height;
        base.getContext("2d").drawImage(state.img, 0, 0); baseKey = key;
      }
      state.setProgress(null, "Applying…", true); await tick();
      await output(null);
    } else if (key !== baseKey) {
      state.setProgress(0, "Starting the AI…", true);
      let downloading = false;
      base = await aiEnhance(state.img, style, q, (stage, f) => {
        if (stage === "download") { if (f < 1) downloading = true; if (downloading) state.setProgress(f * 15, "Downloading the AI model… " + Math.round(f * 100) + "% (5 MB, first time only)"); }
        else state.setProgress(15 + f * 80, "Restoring details… " + Math.round(f * 100) + "% — on your device, nothing is uploaded");
      });
      baseKey = key;
      state.setProgress(97, "Finishing…"); await tick();
      await output(t0);
    } else {
      await output(null);
    }
  } catch (e) {
    console.error(e); baseKey = "";
    state.fail("Enhancing failed on this device — it may have run out of memory. Choose Fast, try a smaller photo, or close other tabs.");
  } finally {
    running = false;
    if (pending) runAll();
  }
}

let timer = null;
function sliders() { clearTimeout(timer); timer = setTimeout(() => { if (base && !running) output(null); else runAll(); }, 200); }
["rng-amount", "rng-sat", "rng-sharp"].forEach((id) => byId(id).addEventListener("input", sliders));
byId("btnAuto").addEventListener("click", () => {
  byId("rng-amount").value = 40; byId("rng-sat").value = 10; byId("rng-sharp").value = 0;
  segAi.set("natural"); segQ.set("fast"); runAll();
});

state = PF.wireSingleTool({
  onLoad: () => { baseKey = ""; },
  autoProcess: runAll,
  onDownload: (st) => {
    const ext = st.resultBlob && st.resultBlob.type === "image/png" ? "png" : "jpg";
    return { blob: st.resultBlob, filename: PF.baseName(st.file.name) + "-enhanced." + ext };
  }
});
warmOnIntent(byId("drop"), () => segAi.get() === "off" ? [] : [MODEL[segAi.get()]]);
