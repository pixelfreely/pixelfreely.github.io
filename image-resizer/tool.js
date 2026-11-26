/* Image Resizer — pixels or percent, aspect lock, presets, step-down scaling. */
(function () {
  'use strict';
  var state;
  var segMode;
  var inW = PF.$('#inW'), inH = PF.$('#inH'), inPct = PF.$('#inPct'), chkLock = PF.$('#chkLock');

  function targetSize() {
    if (!state.img) return null;
    if (segMode.get() === 'pct') {
      var p = Math.max(1, +inPct.value || 50) / 100;
      return { w: Math.max(1, Math.round(state.width * p)), h: Math.max(1, Math.round(state.height * p)) };
    }
    var w = Math.max(1, Math.min(12000, Math.round(+inW.value || state.width)));
    var h = Math.max(1, Math.min(12000, Math.round(+inH.value || state.height)));
    return { w: w, h: h };
  }

  var timer = null;
  function process() {
    if (!state.img || state.busy) return;
    clearTimeout(timer);
    timer = setTimeout(function () {
      var t = targetSize();
      if (!t) return;
      PF.$('#valPct').textContent = inPct.value + '%';
      var canvas = PF.drawResized(state.img, t.w, t.h);
      var type = state.file.type || 'image/jpeg';
      PF.canvasToBlob(canvas, type, 0.92).then(function (blob) {
        state.setResult(blob);
        state.doneProgress('Resized to ' + t.w + '×' + t.h + '.');
        state.showStat('<span class="chip">' + state.width + '×' + state.height + ' · ' + PF.fmtBytes(state.file.size) + '</span>' +
          '<span class="chip">→ <b>' + t.w + '×' + t.h + '</b> · ' + PF.fmtBytes(blob.size) + '</span>');
        state.els.compare.style.aspectRatio = t.w + ' / ' + t.h;
      });
    }, 200);
  }

  function syncFromWidth() {
    if (chkLock.checked && state.img) inH.value = Math.max(1, Math.round(+inW.value * state.height / state.width));
  }
  function syncFromHeight() {
    if (chkLock.checked && state.img) inW.value = Math.max(1, Math.round(+inH.value * state.width / state.height));
  }

  segMode = PF.segmented(PF.$('#seg-mode'), function (v) {
    PF.$('#pxRow').hidden = v !== 'px';
    PF.$('#pctRow').hidden = v !== 'pct';
    process();
  });

  state = PF.wireSingleTool({
    onLoad: function (st) { inW.value = st.width; inH.value = st.height; },
    autoProcess: process,
    onDownload: function (st) {
      var ext = (st.file.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
      var t = targetSize();
      return { blob: st.resultBlob, filename: PF.baseName(st.file.name) + '-' + t.w + 'x' + t.h + '.' + ext };
    }
  });

  inW.addEventListener('input', function () { syncFromWidth(); process(); });
  inH.addEventListener('input', function () { syncFromHeight(); process(); });
  inPct.addEventListener('input', process);
  PF.$$('.presets button').forEach(function (b) {
    b.addEventListener('click', function () {
      var parts = b.getAttribute('data-preset').split('x');
      segMode.set('px');
      PF.$('#pxRow').hidden = false; PF.$('#pctRow').hidden = true;
      chkLock.checked = false; // presets are exact sizes by definition
      inW.value = parts[0]; inH.value = parts[1];
      process();
    });
  });
})();
