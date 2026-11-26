/* PixelFreely — "Person" background removal (AGPL-3.0, part of PixelFreely).
   Two open models run in the browser with ONNX Runtime Web (MIT):
     • ORMBG  (Apache-2.0, schirrmacher/ormbg — IS-Net fine-tuned on people) → main mask
     • MODNet (Apache-2.0, ZHKKKe/MODNet — portrait matting)                → restores clothes,
       arms and legs ORMBG is unsure about, but only next to the person ORMBG found
       (so MODNet can never add far-away walls or furniture).
   Alpha rules: nothing is eroded or thresholded away — the final alpha is max(ORMBG, gated MODNet).
   No image ever leaves the device; only the model files are downloaded (then cached). */

export const MODELS = {
  ormbg: { url: "https://huggingface.co/onnx-community/ormbg-ONNX/resolve/main/onnx/model_fp16.onnx", mb: 88 },
  modnet: { url: "https://huggingface.co/Xenova/modnet/resolve/main/onnx/model.onnx", mb: 26 }
};
const CACHE = "pf-models-v1";

async function fetchModel(url, onProgress) {
  let cache = null;
  try { cache = await caches.open(CACHE); const hit = await cache.match(url); if (hit) { onProgress(1); return new Uint8Array(await hit.arrayBuffer()); } } catch (e) { cache = null; }
  const res = await fetch(url, { mode: "cors" });
  if (!res.ok) throw new Error("Model download failed (" + res.status + ")");
  const total = +res.headers.get("content-length") || 0;
  const reader = res.body.getReader(); const parts = []; let got = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; if (total) onProgress(got / total); }
  const buf = new Uint8Array(got); let o = 0; for (const p of parts) { buf.set(p, o); o += p.length; }
  if (cache) { try { await cache.put(url, new Response(buf, { headers: { "content-type": "application/octet-stream" } })); } catch (e) { /* quota: fine */ } }
  onProgress(1);
  return buf;
}

const sessions = {};
async function session(ort, name, models, onProgress) {
  if (!sessions[name]) {
    sessions[name] = fetchModel(models[name].url, onProgress).then((buf) =>
      ort.InferenceSession.create(buf, { executionProviders: ["wasm"], graphOptimizationLevel: "all" }));
    sessions[name].catch(() => { delete sessions[name]; });
  } else onProgress(1);
  return sessions[name];
}

function pixels(img, w, h) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const x = c.getContext("2d", { willReadFrequently: true });
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high";
  x.drawImage(img, 0, 0, w, h);
  return x.getImageData(0, 0, w, h).data;
}
function toTensor(ort, data, w, h, norm) { // norm: v => normalised value (0-255 in)
  const n = w * h, t = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) { t[i] = norm(data[i * 4]); t[n + i] = norm(data[i * 4 + 1]); t[2 * n + i] = norm(data[i * 4 + 2]); }
  return new ort.Tensor("float32", t, [1, 3, h, w]);
}
async function run(sess, tensor) {
  const feeds = {}; feeds[sess.inputNames[0]] = tensor;
  const out = await sess.run(feeds);
  const o = out[sess.outputNames[0]];
  const d = o.data, n = d.length, m = new Float32Array(n);
  for (let i = 0; i < n; i++) { const v = d[i]; m[i] = v < 0 ? 0 : v > 1 ? 1 : v; }
  return { m, w: o.dims[3], h: o.dims[2] };
}
/* bilinear resize of a float mask */
function resize(src, sw, sh, dw, dh) {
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
function boxMax(src, w, h, r) { // separable dilation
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

/* Returns a Float32Array alpha (0..1) at the image's full size. */
export async function personMask(ort, img, opts = {}) {
  const models = opts.models || MODELS, prog = opts.progress || (() => {});
  const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
  const totalMB = models.ormbg.mb + models.modnet.mb;
  let dl = { ormbg: 0, modnet: 0 };
  const dlp = (k) => (f) => { dl[k] = f; prog("download", (dl.ormbg * models.ormbg.mb + dl.modnet * models.modnet.mb) / totalMB); };
  const [sA, sB] = await Promise.all([session(ort, "ormbg", models, dlp("ormbg")), session(ort, "modnet", models, dlp("modnet"))]);
  prog("run", 0.05);
  // ORMBG: 1024×1024, 0..1 input (no mean/std)
  const a = await run(sA, toTensor(ort, pixels(img, 1024, 1024), 1024, 1024, (v) => v / 255));
  prog("run", 0.6);
  // MODNet: short side 512 → multiple of 32, (v/255-0.5)/0.5
  const s = 512 / Math.min(W, H);
  const mw = Math.max(32, Math.round(W * s / 32) * 32), mh = Math.max(32, Math.round(H * s / 32) * 32);
  const b = await run(sB, toTensor(ort, pixels(img, mw, mh), mw, mh, (v) => v / 127.5 - 1));
  prog("run", 0.9);
  // fuse at a working size (long side 1024) then scale to full size
  const k = 1024 / Math.max(W, H), ww = Math.max(1, Math.round(W * Math.min(1, k))), wh = Math.max(1, Math.round(H * Math.min(1, k)));
  const A = resize(a.m, a.w, a.h, ww, wh), B = resize(b.m, b.w, b.h, ww, wh);
  const seed = new Float32Array(ww * wh); for (let i = 0; i < seed.length; i++) seed[i] = A[i] > 0.08 ? 1 : 0;
  const r = Math.max(2, Math.round(Math.max(ww, wh) * 0.01));
  const gate = boxBlur(boxMax(seed, ww, wh, r), ww, wh, Math.max(1, r >> 1));
  const F = new Float32Array(ww * wh);
  for (let i = 0; i < F.length; i++) { const g = B[i] < gate[i] ? B[i] : gate[i]; F[i] = A[i] > g ? A[i] : g; }
  prog("run", 1);
  return (ww === W && wh === H) ? F : resize(F, ww, wh, W, H);
}
