/* Image to SVG Vectorizer — client-side tracing with imagetracer.js in a Web Worker.
   Presets set the sliders; any slider change re-traces (debounced). */
(function () {
  'use strict';
  var MAX_SIDE = 1600, MIN_SIDE = 1200; // small images are up-scaled (up to 4×) before tracing for smooth curves
  var PRESETS = {
    logo:  { colors: 8,  detail: 5, smooth: 2, specks: 30 },
    art:   { colors: 16, detail: 6, smooth: 1, specks: 20 },
    photo: { colors: 24, detail: 6, smooth: 1, specks: 15 }
  };
  var state, segPreset, mode = 'logo', worker = null, jobId = 0, svgText = null, timer = null, pixels = null;
  var R = {
    colors: PF.$('#rng-colors'), detail: PF.$('#rng-detail'),
    smooth: PF.$('#rng-smooth'), specks: PF.$('#rng-specks')
  };
  function showVals() {
    Object.keys(R).forEach(function (k) { PF.$('#val-' + k).textContent = R[k].value; });
  }
  function applyPreset(name) {
    var p = PRESETS[name] || PRESETS.logo;
    Object.keys(R).forEach(function (k) { R[k].value = p[k]; });
    showVals();
  }
  function options() {
    return { maxColors: +R.colors.value, mode: mode, detail: +R.detail.value, smooth: +R.smooth.value,
      specks: +R.specks.value, k: getPixels().k };
  }
  function getPixels() {
    if (pixels) return pixels;
    var img = state.img, w = state.width, h = state.height;
    var m = Math.max(w, h);
    var k = m > MAX_SIDE ? MAX_SIDE / m : (m < MIN_SIDE ? Math.min(4, MIN_SIDE / m) : 1);
    var cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
    var c = document.createElement('canvas'); c.width = cw; c.height = ch;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, cw, ch);
    pixels = { width: cw, height: ch, k: cw / w, scaled: k !== 1, data: ctx.getImageData(0, 0, cw, ch).data };
    return pixels;
  }
  function onResult(m) {
    if (m.id !== jobId) return; // stale result
    if (m.error) { state.fail(m.error); return; }
    svgText = m.svg;
    var blob = new Blob([svgText], { type: 'image/svg+xml' });
    state.setResult(blob);
    var paths = m.paths || (svgText.match(/<path/g) || []).length;
    var px = getPixels();
    state.doneProgress('Done — vector ready.');
    state.showStat('<span class="chip"><b>' + (m.colors || R.colors.value) + '</b> colours found</span>' +
      '<span class="chip"><b>' + paths + '</b> shapes</span>' +
      '<span class="chip">SVG · <b>' + PF.fmtBytes(blob.size) + '</b></span>' +
      (px.k > 1.05 ? '<span class="chip">Up-scaled ' + px.k.toFixed(1) + '× for smooth curves</span>' : ''));
  }
  /* Fallback: trace on the main thread if Web Workers are unavailable. */
  var mainTracer = null;
  function traceOnMainThread(msg) {
    var run = function () {
      setTimeout(function () {
        try { var r = window.PFVec.vectorize(window.ImageTracer, { width: msg.width, height: msg.height, data: msg.data }, msg.options); onResult({ id: msg.id, svg: r.svg, colors: r.colors, paths: r.paths }); }
        catch (err) { onResult({ id: msg.id, error: (err && err.message) || 'Tracing failed.' }); }
      }, 30);
    };
    if (window.ImageTracer && window.PFVec) return run();
    if (!mainTracer) {
      var load = function (src) { return new Promise(function (res, rej) {
        var sc = document.createElement('script'); sc.src = src;
        sc.onload = res; sc.onerror = function () { rej(new Error('Could not load the tracer.')); };
        document.head.appendChild(sc);
      }); };
      mainTracer = load('../vendor/imagetracer/imagetracer_v1.2.6.js').then(function () { return load('pfvec.js'); });
    }
    mainTracer.then(run, function (e) { state.fail(e.message); });
  }
  var workerBroken = false;
  function send(msg) {
    if (!workerBroken && !worker) {
      try {
        worker = new Worker('worker.js');
        worker.onmessage = function (e) { onResult(e.data); };
        worker.onerror = function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); workerBroken = true; worker = null; traceOnMainThread(msg); };
      } catch (e) { workerBroken = true; worker = null; }
    }
    if (worker) worker.postMessage(msg); else traceOnMainThread(msg);
  }
  function process() {
    if (!state.img) return;
    clearTimeout(timer);
    timer = setTimeout(function () {
      var px = getPixels();
      jobId += 1;
      state.setProgress(null, 'Tracing your image… (big or detailed images can take a few seconds)', true);
      var copy = new Uint8ClampedArray(px.data); // keep the original for re-traces
      send({ id: jobId, width: px.width, height: px.height, data: copy, options: options() });
    }, 180);
  }
  function svgToPng() {
    return new Promise(function (resolve, reject) {
      var px = getPixels();
      var scale = Math.min(4, Math.max(1, 3000 / Math.max(px.width, px.height)));
      var ow = state.width, oh = state.height; if (Math.max(ow, oh) * 2 > Math.max(px.width, px.height) * scale) { scale = Math.max(ow, oh) * 2 / Math.max(px.width, px.height); }
      var img = new Image();
      var url = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml' }));
      img.onload = function () {
        var c = document.createElement('canvas');
        c.width = Math.round(px.width * scale); c.height = Math.round(px.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        PF.canvasToBlob(c, 'image/png').then(resolve, reject);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('PNG export failed.')); };
      img.src = url;
    });
  }

  segPreset = PF.segmented(PF.$('#seg-preset'), function (v) { mode = v; applyPreset(v); process(); });
  applyPreset('logo');
  state = PF.wireSingleTool({
    onLoad: function () { pixels = null; svgText = null; },
    autoProcess: process,
    onDownload: function (st) {
      if (!svgText) throw new Error('The vector is not ready yet.');
      return { blob: new Blob([svgText], { type: 'image/svg+xml' }), filename: PF.baseName(st.file.name) + '.svg' };
    }
  });
  Object.keys(R).forEach(function (k) {
    R[k].addEventListener('input', function () { showVals(); process(); });
  });
  PF.$('#downloadPng').addEventListener('click', function () {
    if (!svgText) return;
    svgToPng().then(function (b) { PF.download(b, PF.baseName(state.file.name) + '-vector.png'); })
      .catch(function (e) { PF.showError(state.els.error, e.message); });
  });
})();
