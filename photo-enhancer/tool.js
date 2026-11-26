/* Photo Enhancer — canvas processing: auto-levels, saturation, unsharp mask,
   optional light denoise. Not AI, and the page says so. */
(function () {
  'use strict';
  var canvas = document.createElement('canvas');
  var blurCanvas = document.createElement('canvas');
  var state;

  function $(id) { return document.getElementById(id); }

  function process() {
    if (!state || !state.img || state.busy) return;
    state.busy = true;
    var amount = +$('rng-amount').value / 100;      // 0..1 auto-levels strength
    var sat = +$('rng-sat').value / 100;            // -0.5..1 saturation shift
    var sharp = +$('rng-sharp').value / 100;        // 0..1 unsharp strength
    var denoise = $('chkDenoise').checked;
    $('val-amount').textContent = $('rng-amount').value + '%';
    $('val-sat').textContent = $('rng-sat').value;
    $('val-sharp').textContent = $('rng-sharp').value + '%';
    state.setProgress(null, 'Enhancing…', true);

    // Let the status paint before the heavy pixel work starts.
    setTimeout(function () {
      try {
        var img = state.img, w = state.width, h = state.height;
        canvas.width = w; canvas.height = h;
        var ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);

        if (denoise) {
          // Light denoise: blend a softly blurred copy over the original.
          blurCanvas.width = w; blurCanvas.height = h;
          var bctx = blurCanvas.getContext('2d');
          bctx.filter = 'blur(1.2px)';
          bctx.drawImage(img, 0, 0);
          bctx.filter = 'none';
          ctx.globalAlpha = 0.45;
          ctx.drawImage(blurCanvas, 0, 0);
          ctx.globalAlpha = 1;
        }

        // Sample histogram for auto-levels (on a downscaled copy for speed).
        var sample = document.createElement('canvas');
        var sw = Math.min(256, w), sh = Math.max(1, Math.round(sw * h / w));
        sample.width = sw; sample.height = sh;
        var sctx = sample.getContext('2d', { willReadFrequently: true });
        sctx.drawImage(canvas, 0, 0, sw, sh);
        var sdata = sctx.getImageData(0, 0, sw, sh).data;
        var hist = new Uint32Array(256), total = sw * sh;
        for (var i = 0; i < sdata.length; i += 4) {
          hist[Math.round(0.2126 * sdata[i] + 0.7152 * sdata[i + 1] + 0.0722 * sdata[i + 2])]++;
        }
        function pct(p) {
          var target = total * p, acc = 0;
          for (var v = 0; v < 256; v++) { acc += hist[v]; if (acc >= target) return v; }
          return 255;
        }
        var lo = pct(0.01), hi = pct(0.995);
        if (hi - lo < 24) { lo = 0; hi = 255; } // already well-exposed: leave levels alone
        var black = lo * amount, white = 255 - (255 - hi) * amount;
        var range = Math.max(1, white - black);

        // Blurred copy for the unsharp mask.
        blurCanvas.width = w; blurCanvas.height = h;
        var uctx = blurCanvas.getContext('2d', { willReadFrequently: true });
        uctx.filter = 'blur(2px)';
        uctx.drawImage(canvas, 0, 0);
        uctx.filter = 'none';
        var blurData = uctx.getImageData(0, 0, w, h).data;

        var imageData = ctx.getImageData(0, 0, w, h);
        var d = imageData.data;
        var satF = 1 + sat;
        for (var j = 0; j < d.length; j += 4) {
          for (var c = 0; c < 3; c++) {
            var v = d[j + c];
            v = (v - black) * 255 / range;                    // auto-levels
            v = v + (v - blurData[j + c]) * sharp * 1.6;      // unsharp mask
            d[j + c] = v;
          }
          var lum = 0.2126 * d[j] + 0.7152 * d[j + 1] + 0.0722 * d[j + 2];
          d[j] = lum + (d[j] - lum) * satF;
          d[j + 1] = lum + (d[j + 1] - lum) * satF;
          d[j + 2] = lum + (d[j + 2] - lum) * satF;
        }
        ctx.putImageData(imageData, 0, 0);
        PF.canvasToBlob(canvas, state.file.type || 'image/jpeg', 0.92).then(function (blob) {
          state.setResult(blob);
          state.doneProgress('Enhanced. Drag the slider to compare, or download below.');
          state.showStat('<span class="chip">Size <b>' + state.width + '×' + state.height + '</b></span>' +
            '<span class="chip">Format <b>' + (blob.type.split('/')[1] || '').toUpperCase() + '</b></span>' +
            '<span class="chip">' + PF.fmtBytes(state.file.size) + ' → <b>' + PF.fmtBytes(blob.size) + '</b></span>');
          state.busy = false;
        });
      } catch (e) {
        state.busy = false;
        state.fail('Enhancing failed on this device — the image may be too large. Try a smaller copy.');
      }
    }, 30);
  }

  var timer = null;
  function schedule() { clearTimeout(timer); timer = setTimeout(process, 180); }

  state = PF.wireSingleTool({
    onLoad: function () {},
    autoProcess: process,
    onDownload: function (st) {
      var ext = (st.resultBlob && st.resultBlob.type.split('/')[1]) || 'jpg';
      return { blob: st.resultBlob, filename: PF.baseName(st.file.name) + '-enhanced.' + (ext === 'jpeg' ? 'jpg' : ext) };
    }
  });

  ['rng-amount', 'rng-sat', 'rng-sharp'].forEach(function (id) { $(id).addEventListener('input', schedule); });
  $('chkDenoise').addEventListener('change', schedule);
  $('btnAuto').addEventListener('click', function () {
    $('rng-amount').value = 60; $('rng-sat').value = 15; $('rng-sharp').value = 35; $('chkDenoise').checked = false;
    schedule();
  });
})();
