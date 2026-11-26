/* PixelFreely vectorizer core (AGPL-3.0, part of PixelFreely).
   Pipeline: (already up-scaled) pixels -> exact palette detection (dominant flat colours,
   anti-alias blends rejected) -> optional edge smoothing -> nearest-colour mapping ->
   majority clean-up -> imagetracer.js (public domain) with that fixed palette.
   Works in a Web Worker (importScripts) and in Node (require) for testing. */
(function (root) {
  'use strict';

  function dist2(a, b) { // "redmean" weighted RGB distance, squared
    var rm = (a[0] + b[0]) / 2, dr = a[0] - b[0], dg = a[1] - b[1], db = a[2] - b[2];
    return (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
  }
  function segDist2(p, a, b) { // distance from p to segment a-b (plain RGB, squared)
    var ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
    var L = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
    var t = L ? (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / L : 0;
    if (t < 0.08 || t > 0.92) return 1e12; // near an end = not a blend, it's that colour
    var q = [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t];
    var d0 = p[0] - q[0], d1 = p[1] - q[1], d2 = p[2] - q[2];
    return d0 * d0 + d1 * d1 + d2 * d2;
  }

  /* Detect palette. mode: 'logo' | 'art' | 'photo'. Returns [{c:[r,g,b], n}] + transparent flag. */
  function detectPalette(data, w, h, maxColors, mode) {
    var N = w * h, step = N > 600000 ? 2 : 1;
    var bins = new Map(), opaque = 0, transp = 0;
    for (var y = 0; y < h; y += step) for (var x = 0; x < w; x += step) {
      var i = (y * w + x) * 4;
      if (data[i + 3] < 128) { transp++; continue; }
      opaque++;
      var key = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
      var b = bins.get(key);
      if (!b) { b = [0, 0, 0, 0]; bins.set(key, b); }
      b[0] += data[i]; b[1] += data[i + 1]; b[2] += data[i + 2]; b[3]++;
    }
    var list = [];
    bins.forEach(function (b) { list.push({ c: [b[0] / b[3], b[1] / b[3], b[2] / b[3]], n: b[3] }); });
    list.sort(function (a, b) { return b.n - a.n; });
    // merge each bin into neighbourhood so a flat colour split over 2 bins counts once
    var T = mode === 'photo' ? 20 : mode === 'art' ? 22 : 22;     // min separation (redmean units / 3)
    var T2 = T * T * 9, minN = opaque * (mode === 'photo' ? 0.0015 : mode === 'art' ? 0.002 : 0.003);
    var chosen = [];
    for (var k = 0; k < list.length && chosen.length < maxColors; k++) {
      var cand = list[k];
      if (cand.n < minN) break;
      var ok = true;
      for (var j = 0; j < chosen.length && ok; j++) if (dist2(cand.c, chosen[j].c) < T2) ok = false;
      if (ok && mode !== 'photo' && cand.n < opaque * 0.025) { // reject anti-alias blends between two chosen colours
        for (var a = 0; a < chosen.length && ok; a++) for (var bb = a + 1; bb < chosen.length && ok; bb++) {
          if (segDist2(cand.c, chosen[a].c, chosen[bb].c) < 18 * 18) ok = false;
        }
      }
      if (ok) chosen.push({ c: cand.c.slice(), n: cand.n });
    }
    if (!chosen.length) chosen.push({ c: [0, 0, 0], n: 1 });
    // refine: exact colour = mean of pixels very close to each entry (not blends)
    var R2 = (mode === 'photo' ? 40 : 22); R2 = R2 * R2 * 9;
    var acc = chosen.map(function () { return [0, 0, 0, 0]; });
    var iters = mode === 'photo' ? 3 : 1;
    for (var it = 0; it < iters; it++) {
      acc = chosen.map(function () { return [0, 0, 0, 0]; });
      for (var q = 0; q < list.length; q++) {
        var e = list[q], best = 0, bd = 1e18;
        for (var m = 0; m < chosen.length; m++) { var d = dist2(e.c, chosen[m].c); if (d < bd) { bd = d; best = m; } }
        if (mode === 'photo' || bd < R2) { var A = acc[best]; A[0] += e.c[0] * e.n; A[1] += e.c[1] * e.n; A[2] += e.c[2] * e.n; A[3] += e.n; }
      }
      for (m = 0; m < chosen.length; m++) if (acc[m][3]) {
        chosen[m].c = [acc[m][0] / acc[m][3], acc[m][1] / acc[m][3], acc[m][2] / acc[m][3]]; chosen[m].n = acc[m][3];
      }
    }
    chosen.forEach(function (p) { p.c = p.c.map(function (v) { return Math.round(v); }); });
    // snap near-black / near-white for crisp logos
    if (mode === 'logo') chosen.forEach(function (p) {
      var s = p.c[0] + p.c[1] + p.c[2];
      if (s < 40) p.c = [0, 0, 0]; else if (s > 745) p.c = [255, 255, 255];
    });
    return { colors: chosen, transparent: transp > (opaque + transp) * 0.004 };
  }

  function boxBlur(data, w, h, r) { // separable box blur, RGBA, 2 passes ~ gaussian
    if (r < 1) return data;
    var src = new Float32Array(data), tmp = new Float32Array(data.length), x, y, c, s, i;
    for (var pass = 0; pass < 2; pass++) {
      for (y = 0; y < h; y++) for (c = 0; c < 4; c++) { // horizontal
        s = 0; var row = y * w;
        for (x = -r; x <= r; x++) s += src[(row + Math.min(w - 1, Math.max(0, x))) * 4 + c];
        for (x = 0; x < w; x++) {
          tmp[(row + x) * 4 + c] = s / (2 * r + 1);
          s += src[(row + Math.min(w - 1, x + r + 1)) * 4 + c] - src[(row + Math.max(0, x - r)) * 4 + c];
        }
      }
      for (x = 0; x < w; x++) for (c = 0; c < 4; c++) { // vertical
        s = 0;
        for (y = -r; y <= r; y++) s += tmp[(Math.min(h - 1, Math.max(0, y)) * w + x) * 4 + c];
        for (y = 0; y < h; y++) {
          src[(y * w + x) * 4 + c] = s / (2 * r + 1);
          s += tmp[(Math.min(h - 1, y + r + 1) * w + x) * 4 + c] - tmp[(Math.max(0, y - r) * w + x) * 4 + c];
        }
      }
    }
    var out = new Uint8ClampedArray(data.length);
    for (i = 0; i < out.length; i++) out[i] = src[i];
    return out;
  }

  /* opts: {maxColors, mode, smooth(0-5), detail(1-10), specks(0-100), k(upscale factor)} */
  function vectorize(IT, img, opts) {
    var w = img.width, h = img.height, data = img.data, k = opts.k || 1;
    var pal = detectPalette(data, w, h, opts.maxColors, opts.mode);
    var cols = pal.colors.slice().sort(function (a, b) { return b.n - a.n; }); // biggest first = drawn underneath
    var r = Math.round(opts.smooth * Math.max(1, k) * 0.3);
    var src = r ? boxBlur(data, w, h, r) : data;
    var P = cols.length, lab = new Int16Array(w * h), TI = pal.transparent ? P : -1;
    var conf = new Uint8Array(w * h), CR = (opts.mode === 'photo' ? 1e18 : 16 * 16 * 9);
    for (var i = 0, p = 0; p < w * h; p++, i += 4) {
      if (TI >= 0 && src[i + 3] < 128) { lab[p] = TI; conf[p] = src[i + 3] < 40 ? 1 : 0; continue; }
      var px = [src[i], src[i + 1], src[i + 2]], best = 0, bd = 1e18;
      for (var m = 0; m < P; m++) { var d = dist2(px, cols[m].c); if (d < bd) { bd = d; best = m; } }
      lab[p] = best; conf[p] = (bd < CR && src[i + 3] > 215) ? 1 : 0;
    }
    // blended edge pixels: choose only between the clean colours that actually touch them
    if (opts.mode !== 'photo') {
      var rr = Math.max(2, Math.round(k * 2)), lab2 = new Int16Array(lab), cand = new Int16Array(16);
      for (var y0 = 0; y0 < h; y0++) for (var x0 = 0; x0 < w; x0++) {
        var o0 = y0 * w + x0; if (conf[o0]) continue;
        var nc = 0;
        for (var dy0 = -rr; dy0 <= rr; dy0 += (rr > 3 ? 2 : 1)) for (var dx0 = -rr; dx0 <= rr; dx0 += (rr > 3 ? 2 : 1)) {
          var yy = y0 + dy0, xx = x0 + dx0; if (yy < 0 || xx < 0 || yy >= h || xx >= w) continue;
          var q0 = yy * w + xx; if (!conf[q0]) continue;
          var L0 = lab[q0], seen = false; for (var z = 0; z < nc; z++) if (cand[z] === L0) { seen = true; break; }
          if (!seen && nc < 16) cand[nc++] = L0;
        }
        if (!nc) continue;
        var own = lab[o0], ownIn = false; for (z = 0; z < nc; z++) if (cand[z] === own) ownIn = true;
        if (ownIn) continue;
        var i0 = o0 * 4, a0 = src[i0 + 3], pp = [src[i0], src[i0 + 1], src[i0 + 2]], bl0 = cand[0], bd0 = 1e18;
        for (z = 0; z < nc; z++) {
          var Lz = cand[z], dz;
          if (Lz === TI) dz = a0 * a0 * 9; else { dz = dist2(pp, cols[Lz].c) + (255 - a0) * (255 - a0) * 9; }
          if (dz < bd0) { bd0 = dz; bl0 = Lz; }
        }
        lab2[o0] = bl0;
      }
      lab = lab2;
    }
    // majority clean-up (removes stray 1-px specks on edges)
    var L = P + 1, out = new Int16Array(lab), cnt = new Int32Array(L);
    for (var y = 1; y < h - 1; y++) for (var x = 1; x < w - 1; x++) {
      var o = y * w + x, me = lab[o], same = 0;
      for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) if (lab[o + dy * w + dx] === me) same++;
      if (same >= 3) continue;
      cnt.fill(0); var bl = me, bc = 0;
      for (dy = -1; dy <= 1; dy++) for (dx = -1; dx <= 1; dx++) { var v = lab[o + dy * w + dx]; cnt[v]++; if (cnt[v] > bc) { bc = cnt[v]; bl = v; } }
      out[o] = bl;
    }
    // layer order: blobby areas first, thin lines / small details last (on top) so outlines never get covered
    var area = new Float64Array(L), edge = new Float64Array(L);
    for (y = 0; y < h - 1; y++) for (x = 0; x < w - 1; x++) {
      var o3 = y * w + x, v3 = out[o3]; area[v3]++;
      if (out[o3 + 1] !== v3 || out[o3 + w] !== v3) edge[v3]++;
    }
    var order = [];
    for (m = 0; m < P; m++) order.push(m);
    order.sort(function (a, b) { return (edge[a] / (area[a] + 1)) - (edge[b] / (area[b] + 1)); });
    var remap = new Int16Array(L); order.forEach(function (oldI, newI) { remap[oldI] = newI; }); if (TI >= 0) remap[TI] = P;
    var palette = order.map(function (oi) { var c = cols[oi].c; return { r: c[0], g: c[1], b: c[2], a: 255 }; });
    if (TI >= 0) palette.push({ r: 0, g: 0, b: 0, a: 0 });
    var exact = new Uint8ClampedArray(w * h * 4);
    for (p = 0; p < w * h; p++) { var c = palette[remap[out[p]]]; exact[p * 4] = c.r; exact[p * 4 + 1] = c.g; exact[p * 4 + 2] = c.b; exact[p * 4 + 3] = c.a; }
    var detail = opts.detail, tol = 0.25 + (10 - detail) * 0.15;
    var o2 = {
      pal: palette, colorquantcycles: 1, blurradius: 0, mincolorratio: 0,
      ltres: tol, qtres: tol, pathomit: Math.round((opts.specks / 100) * 14 * Math.max(1, k)),
      rightangleenhance: !!opts.rae, linefilter: false,
      strokewidth: 0, roundcoords: 2, viewbox: true, desc: false, scale: 1 / k
    };
    var svg = IT.imagedataToSVG({ width: w, height: h, data: exact }, o2);
    // drop invisible (transparent) layers; add seam-hiding thin strokes per colour; real size attrs
    svg = svg.replace(/<path[^>]*opacity="0"[^>]*\/>/g, '');
    svg = svg.replace(/fill="rgb\((\d+),(\d+),(\d+)\)" stroke="[^"]*" stroke-width="0" opacity="1"/g, function (_, a, b, c) {
      return 'fill="rgb(' + a + ',' + b + ',' + c + ')" stroke="rgb(' + a + ',' + b + ',' + c + ')" stroke-width="' + (0.5 / 1).toFixed(2) + '" stroke-linejoin="round"';
    });
    var W = Math.round(w / k), H = Math.round(h / k);
    svg = svg.replace(/<svg [^>]*>/, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '">');
    return { svg: svg, colors: palette.filter(function (c) { return c.a; }).length, paths: (svg.match(/<path/g) || []).length };
  }

  var api = { vectorize: vectorize, detectPalette: detectPalette };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PFVec = api;
})(typeof self !== 'undefined' ? self : this);
