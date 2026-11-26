/* Image to SVG Vectorizer — client-side tracing with imagetracer.js in a Web Worker.
   Presets set the sliders; any slider change re-traces (debounced). */
(function () {
  'use strict';
  var MAX_SIDE = 1600, MIN_SIDE = 1200; // small images are traced at 2× for smoother curves
  var PRESETS = {
    logo:  { colors: 6,  detail: 6, smooth: 5, specks: 80 },
    art:   { colors: 16, detail: 7, smooth: 2, specks: 12 },
    photo: { colors: 24, detail: 6, smooth: 3, specks: 8 }
  };
  var state, segPreset, worker = null, jobId = 0, svgText = null, timer = null, pixels = null;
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
    var detail = +R.detail.value;              // 1 (simple) … 10 (very detailed)
    var tol = Math.max(0.2, (11 - detail) * 0.4); // line / curve tolerance (in traced pixels)
    var smooth = +R.smooth.value;
    return {
      numberofcolors: +R.colors.value, colorsampling: 0, colorquantcycles: 3, mincolorratio: 0,
      ltres: tol, qtres: tol, pathomit: +R.specks.value, rightangleenhance: false, linefilter: smooth > 0,
      blurradius: smooth, blurdelta: smooth ? 256 : 20,
      strokewidth: 1, roundcoords: 1, viewbox: true, desc: false, scale: 1
    };
  }
  function getPixels() {
    if (pixels) return pixels;
    var img = state.img, w = state.width, h = state.height;
    var m = Math.max(w, h);
    var k = m > MAX_SIDE ? MAX_SIDE / m : (m < MIN_SIDE ? Math.min(2, MIN_SIDE / m) : 1);
    var cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
    var c = document.createElement('canvas'); c.width = cw; c.height = ch;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, cw, ch);
    pixels = { width: cw, height: ch, scaled: k !== 1, data: ctx.getImageData(0, 0, cw, ch).data };
    return pixels;
  }
  function onResult(m) {
    if (m.id !== jobId) return; // stale result
    if (m.error) { state.fail(m.error); return; }
    svgText = m.svg;
    var blob = new Blob([svgText], { type: 'image/svg+xml' });
    state.setResult(blob);
    var paths = (svgText.match(/<path/g) || []).length;
    var px = getPixels();
    state.doneProgress('Done — vector ready.');
    state.showStat('<span class="chip"><b>' + R.colors.value + '</b> colours</span>' +
      '<span class="chip"><b>' + paths + '</b> shapes</span>' +
      '<span class="chip">SVG · <b>' + PF.fmtBytes(blob.size) + '</b></span>' +
      (px.scaled ? '<span class="chip">Traced at ' + px.width + ' × ' + px.height + ' px</span>' : ''));
  }
  /* Fallback: trace on the main thread if Web Workers are unavailable. */
  var mainTracer = null;
  function traceOnMainThread(msg) {
    var run = function () {
      setTimeout(function () {
        try { onResult({ id: msg.id, svg: window.ImageTracer.imagedataToSVG({ width: msg.width, height: msg.height, data: msg.data }, msg.options) }); }
        catch (err) { onResult({ id: msg.id, error: (err && err.message) || 'Tracing failed.' }); }
      }, 30);
    };
    if (window.ImageTracer) return run();
    if (!mainTracer) {
      mainTracer = new Promise(function (res, rej) {
        var sc = document.createElement('script');
        sc.src = '../vendor/imagetracer/imagetracer_v1.2.6.js';
        sc.onload = res; sc.onerror = function () { rej(new Error('Could not load the tracer.')); };
        document.head.appendChild(sc);
      });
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

  segPreset = PF.segmented(PF.$('#seg-preset'), function (v) { applyPreset(v); process(); });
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
