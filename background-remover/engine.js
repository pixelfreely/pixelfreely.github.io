/* PixelFreely — background-removal engine (AGPL-3.0, part of PixelFreely).
   Runs fully in the browser with ONNX Runtime Web (MIT) via ../app/ai.js. No image is uploaded.

   Fast mode (default): U²-Net small (u2netp, Apache-2.0, 4.6 MB, bundled) at 320×320 — a few seconds.
   HQ Person   : ORMBG (Apache-2.0, schirrmacher/ormbg — IS-Net fine-tuned on people), int8
                 + MODNet (Apache-2.0, ZHKKKe/MODNet — portrait matting) restores clothes, arms
                 and legs ORMBG is unsure about, but only next to the person ORMBG found.
   HQ Product  : IS-Net general (DIS, packaged by IMG.LY / onnx-community, AGPL-3.0), int8.

   Speed note (measured): the int8 ORMBG gives the same mask as full precision (mean difference
   0.0005, no pixel off by more than 10%) at half the download of the old fp16 file, and runs
   ~40% faster — fp16 has no fast path in WebAssembly. */
import { getOrt, getSession, tick, runWithTimeout } from "../app/ai.js";

const HF = self.PF_HF_BASE || "https://huggingface.co/";
export const MODELS = {
  u2netp: { url: new URL("../assets/models/u2netp.onnx", import.meta.url).href, mb: 4.6 },
  ormbg:  { url: HF + "onnx-community/ormbg-ONNX/resolve/main/onnx/model_quantized.onnx", mb: 44 },
  modnet: { url: HF + "Xenova/modnet/resolve/main/onnx/model.onnx", mb: 26 },
  isnet:  { url: HF + "onnx-community/ISNet-ONNX/resolve/main/onnx/model_quantized.onnx", mb: 44 }
};
export const urlsFor = (mode) => mode === "fast" ? [MODELS.u2netp.url] : mode === "object" ? [MODELS.isnet.url] : [MODELS.ormbg.url, MODELS.modnet.url];

function pixels(img, w, h) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const x = c.getContext("2d", { willReadFrequently: true });
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high";
  x.drawImage(img, 0, 0, w, h);
  return x.getImageData(0, 0, w, h).data;
}
function toTensor(ort, data, w, h, norm) {
  const n = w * h, t = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) { t[i] = norm(data[i * 4]); t[n + i] = norm(data[i * 4 + 1]); t[2 * n + i] = norm(data[i * 4 + 2]); }
  return new ort.Tensor("float32", t, [1, 3, h, w]);
}
async function run(sess, tensor) {
  const feeds = {}; feeds[sess.inputNames[0]] = tensor;
  const out = await runWithTimeout(sess, feeds, 240000);
  const o = out[sess.outputNames[0]];
  const d = o.data, n = d.length, m = new Float32Array(n);
  for (let i = 0; i < n; i++) { const v = d[i]; m[i] = v < 0 ? 0 : v > 1 ? 1 : v; }
  return { m, w: o.dims[3], h: o.dims[2] };
}
export function resize(src, sw, sh, dw, dh) {
  const out = new Float32Array(dw * dh), fx = sw / dw, fy = sh / dh;
  for (let y = 0; y < dh; y++) {
    const sy = Math.min(sh - 1, Math.max(0, (y + 0.5) * fy - 0.5)), y0 = Math.floor(sy), y1 = Math.min(sh - 1, y0 + 1), wy = sy - y0;
    for (let x = 0; x < dw; x++) {
      const sx = Math.min(sw - 1, Math.max(0, (x + 0.5) * fx - 0.5)), x0 = Math.floor(sx), x1 = Math.min(sw - 1, x0 + 1), wx = sx - x0;
      out[y * dw + x] = (src[y0 * sw + x0] * (1 - wx) + src[y0 * sw + x1] * wx) * (1 - wy) + (src[y1 * sw + x0] * (1 - wx) + src[y1 * sw + x1] * wx) * wy;
    }
  }
  return out;
}
function boxMax(src, w, h, r) {
  const t = new Float32Array(w * h), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = 0; for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) if (src[y * w + k] > m) m = src[y * w + k]; t[y * w + x] = m; }
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) { let m = 0; for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) if (t[k * w + x] > m) m = t[k * w + x]; o[y * w + x] = m; }
  return o;
}
function boxBlur(src, w, h, r) {
  const t = new Float32Array(w * h), o = new Float32Array(w * h), d = 2 * r + 1;
  for (let y = 0; y < h; y++) { let a = 0; for (let x = -r; x <= r; x++) a += src[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) { t[y * w + x] = a / d; a += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)]; } }
  for (let x = 0; x < w; x++) { let a = 0; for (let y = -r; y <= r; y++) a += t[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) { o[y * w + x] = a / d; a += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; } }
  return o;
}

/* Returns { alpha: Float32Array 0..1, w, h } at a working size (long side ≤ 1024).
   The caller scales it to the photo's full size — the AI never needs more than 1024 px. */
export async function mask(img, mode, prog) {
  prog = prog || (() => {});
  const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
  const k = Math.min(1, 1024 / Math.max(W, H)), ww = Math.max(1, Math.round(W * k)), wh = Math.max(1, Math.round(H * k));
  if (mode === "fast") {
    /* Fast mode (default): U²-Net small (u2netp, Apache-2.0, 4.6 MB) at 320×320 — a few seconds
       even on phones. The mask is scaled up and the edges are cleaned at full size. */
    const s = await getSession(MODELS.u2netp.url, (f) => prog("download", f), 4574861);
    const ort = await getOrt(); /* same engine instance as the session (matters after a retry) */
    prog("run", 0.05); await tick();
    const px = pixels(img, 320, 320), n = 320 * 320, t = new Float32Array(3 * n);
    const mean = [0.485, 0.456, 0.406], sd = [0.229, 0.224, 0.225];
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) t[c * n + i] = (px[i * 4 + c] / 255 - mean[c]) / sd[c];
    const feeds = {}; feeds[s.inputNames[0]] = new ort.Tensor("float32", t, [1, 3, 320, 320]);
    const out = await runWithTimeout(s, feeds, 60000); const d = out[s.outputNames[0]].data;
    let lo = Infinity, hi = -Infinity; for (let i = 0; i < n; i++) { if (d[i] < lo) lo = d[i]; if (d[i] > hi) hi = d[i]; }
    const m = new Float32Array(n), sc = 1 / ((hi - lo) || 1);
    /* gentle contrast curve so the upscaled 320 px mask gives firm, not foggy, edges */
    for (let i = 0; i < n; i++) { let v = (d[i] - lo) * sc; v = (v - 0.5) * 1.6 + 0.5; m[i] = v < 0 ? 0 : v > 1 ? 1 : v; }
    prog("run", 1);
    return { alpha: resize(m, 320, 320, ww, wh), w: ww, h: wh };
  }

  if (mode === "object") {
    const s = await getSession(MODELS.isnet.url, (f) => prog("download", f), 44e6);
    const ort = await getOrt();
    prog("run", 0.05); await tick();
    const a = await run(s, toTensor(ort, pixels(img, 1024, 1024), 1024, 1024, (v) => (v - 128) / 256));
    prog("run", 1);
    return { alpha: resize(a.m, a.w, a.h, ww, wh), w: ww, h: wh };
  }

  const total = MODELS.ormbg.mb + MODELS.modnet.mb, dl = { ormbg: 0, modnet: 0 };
  const dlp = (key) => (f) => { dl[key] = f; prog("download", (dl.ormbg * MODELS.ormbg.mb + dl.modnet * MODELS.modnet.mb) / total); };
  const [sA, sB] = await Promise.all([getSession(MODELS.ormbg.url, dlp("ormbg"), 44e6), getSession(MODELS.modnet.url, dlp("modnet"), 26e6)]);
  const ort = await getOrt();
  prog("run", 0.05); await tick();
  const a = await run(sA, toTensor(ort, pixels(img, 1024, 1024), 1024, 1024, (v) => v / 255));
  prog("run", 0.75); await tick();
  const s = 512 / Math.min(W, H);
  const mw = Math.max(32, Math.round(W * s / 32) * 32), mh = Math.max(32, Math.round(H * s / 32) * 32);
  const b = await run(sB, toTensor(ort, pixels(img, mw, mh), mw, mh, (v) => v / 127.5 - 1));
  prog("run", 0.95);
  const A = resize(a.m, a.w, a.h, ww, wh), B = resize(b.m, b.w, b.h, ww, wh);
  const seed = new Float32Array(ww * wh); for (let i = 0; i < seed.length; i++) seed[i] = A[i] > 0.08 ? 1 : 0;
  const r = Math.max(2, Math.round(Math.max(ww, wh) * 0.01));
  const gate = boxBlur(boxMax(seed, ww, wh, r), ww, wh, Math.max(1, r >> 1));
  const F = new Float32Array(ww * wh);
  for (let i = 0; i < F.length; i++) { const g = B[i] < gate[i] ? B[i] : gate[i]; F[i] = A[i] > g ? A[i] : g; }
  prog("run", 1);
  return { alpha: F, w: ww, h: wh };
}
