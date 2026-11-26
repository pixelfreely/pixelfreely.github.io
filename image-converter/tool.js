/* Image Format Converter — JPG ⇄ PNG ⇄ WEBP on canvas.
   Detects real transparency and asks for a background colour before JPG export. */
(function () {
  'use strict';
  var state;
  var segFmt;
  var hasTransparency = false;

  function detectTransparency(img) {
    var s = document.createElement('canvas');
    var w = Math.min(160, img.naturalWidth), h = Math.max(1, Math.round(w * img.naturalHeight / img.naturalWidth));
    s.width = w; s.height = h;
    var ctx = s.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    var d = ctx.getImageData(0, 0, w, h).data;
    for (var i = 3; i < d.length; i += 4) { if (d[i] < 250) return true; }
    return false;
  }

  function process() {
    if (!state.img) return;
    var fmt = segFmt.get();
    var type = 'image/' + fmt;
    var needsBg = fmt === 'jpeg' && hasTransparency;
    PF.$('#bgRow').hidden = !needsBg;
    var c = document.createElement('canvas');
    c.width = state.width; c.height = state.height;
    var ctx = c.getContext('2d');
    if (fmt === 'jpeg') {
      ctx.fillStyle = needsBg ? PF.$('#bgColour').value : '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
    }
    ctx.drawImage(state.img, 0, 0);
    var q = +PF.$('#rng-quality').value / 100;
    PF.$('#val-quality').textContent = PF.$('#rng-quality').value + '%';
    PF.canvasToBlob(c, type, fmt === 'png' ? undefined : q).then(function (blob) {
      state.setResult(blob);
      var fromFmt = (state.file.type.split('/')[1] || '?').toUpperCase().replace('JPEG', 'JPG');
      var toFmt = fmt.toUpperCase().replace('JPEG', 'JPG');
      var diff = Math.round((blob.size / state.file.size - 1) * 100);
      state.doneProgress('Converted to ' + toFmt + '.');
      state.showStat('<span class="chip">' + fromFmt + ' · ' + PF.fmtBytes(state.file.size) + '</span>' +
        '<span class="chip">→ <b>' + toFmt + '</b> · ' + PF.fmtBytes(blob.size) + ' (' + (diff >= 0 ? '+' : '') + diff + '%)</span>' +
        (hasTransparency ? '<span class="chip">Transparency detected</span>' : ''));
      state.els.download.textContent = 'Download ' + toFmt;
    });
  }

  segFmt = PF.segmented(PF.$('#seg-fmt'), process);
  state = PF.wireSingleTool({
    onLoad: function (st) {
      hasTransparency = detectTransparency(st.img);
      // Sensible default: convert to the "other" common format.
      if (st.file.type === 'image/png') segFmt.set('jpeg');
      else segFmt.set('png');
    },
    autoProcess: process,
    onDownload: function (st) {
      var fmt = segFmt.get();
      return { blob: st.resultBlob, filename: PF.baseName(st.file.name) + '.' + (fmt === 'jpeg' ? 'jpg' : fmt) };
    }
  });
  PF.$('#rng-quality').addEventListener('input', process);
  PF.$('#bgColour').addEventListener('input', process);
})();
