/* Image Compressor — canvas toBlob with a quality slider; batch up to 20; JSZip download. */
(function () {
  'use strict';
  var MAX_FILES = 20;
  var entries = []; // {file, name, blob, outName, outSize, error}
  var els = {
    drop: PF.$('#drop'), input: PF.$('#file'), compare: PF.$('#compare'),
    before: PF.$('#imgBefore'), after: PF.$('#imgAfter'), hint: PF.$('#compareHint'),
    opts: PF.$('#opts'), list: PF.$('#filelist'), stat: PF.$('#stat'),
    error: PF.$('#error'), actions: PF.$('#actions'),
    downloadAll: PF.$('#downloadAll'), reset: PF.$('#reset')
  };
  PF.initCompare(els.compare);
  var segFmt = PF.segmented(PF.$('#seg-fmt'), reprocessAll);
  var quality = PF.$('#rng-quality');
  quality.addEventListener('input', function () {
    PF.$('#val-quality').textContent = quality.value + '%';
    reprocessAll();
  });

  function targetType(file) {
    var f = segFmt.get();
    if (f === 'keep') return file.type || 'image/jpeg';
    return f === 'jpeg' ? 'image/jpeg' : 'image/webp';
  }

  function compressOne(entry) {
    return PF.loadImage(entry.file).then(function (loaded) {
      var type = targetType(entry.file);
      var c = document.createElement('canvas');
      c.width = loaded.width; c.height = loaded.height;
      var ctx = c.getContext('2d');
      if (type === 'image/jpeg') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height); }
      ctx.drawImage(loaded.img, 0, 0);
      URL.revokeObjectURL(loaded.url);
      var q = type === 'image/png' ? undefined : +quality.value / 100;
      return PF.canvasToBlob(c, type, q).then(function (blob) {
        entry.blob = blob; entry.outSize = blob.size; entry.error = null;
        var ext = type === 'image/jpeg' ? 'jpg' : type.split('/')[1];
        entry.outName = PF.baseName(entry.file.name) + '-compressed.' + ext;
        entry.width = loaded.width; entry.height = loaded.height;
      });
    }).catch(function () { entry.error = 'Could not be read as an image.'; });
  }

  function renderList() {
    els.list.innerHTML = '';
    var totalIn = 0, totalOut = 0, done = 0;
    entries.forEach(function (e, idx) {
      totalIn += e.file.size;
      var row = document.createElement('div');
      row.className = 'frow';
      var right;
      if (e.error) right = '<span class="sz" style="color:var(--danger)">' + e.error + '</span>';
      else if (e.blob) {
        done++; totalOut += e.outSize;
        var pctSaved = Math.round((1 - e.outSize / e.file.size) * 100);
        var saved = pctSaved > 0
          ? '<span class="good">−' + pctSaved + '%</span>'
          : '<span>+' + Math.abs(pctSaved) + '% (no saving)</span>';
        right = '<span class="sz">' + PF.fmtBytes(e.file.size) + ' → <b>' + PF.fmtBytes(e.outSize) + '</b> ' + saved + '</span>' +
          '<button class="btn" type="button">Download</button>';
      } else right = '<span class="sz">Working…</span>';
      row.innerHTML = '<span class="nm" title="' + e.name.replace(/"/g, '&quot;') + '">' + e.name.replace(/</g, '&lt;') + '</span>' + right;
      var btn = row.querySelector('button');
      if (btn) btn.addEventListener('click', function () { PF.download(e.blob, e.outName); });
      els.list.appendChild(row);
      void idx;
    });
    if (done) {
      var pct = Math.round((1 - totalOut / totalIn) * 100);
      els.stat.innerHTML = '<span class="chip">' + done + ' of ' + entries.length + ' files</span>' +
        '<span class="chip">Total ' + PF.fmtBytes(totalIn) + ' → <b>' + PF.fmtBytes(totalOut) + '</b></span>' +
        (pct > 0 ? '<span class="chip"><span class="good">Saved ' + pct + '%</span></span>' : '<span class="chip">No saving at these settings</span>');
      els.stat.hidden = false;
      els.actions.hidden = false;
    }
    // Compare preview: first successfully compressed file
    var first = entries.filter(function (e) { return e.blob; })[0];
    if (first) {
      els.compare.hidden = false; els.hint.hidden = false;
      els.before.src = URL.createObjectURL(first.file);
      els.after.src = URL.createObjectURL(first.blob);
      els.compare.style.aspectRatio = first.width + ' / ' + first.height;
    }
  }

  var queue = Promise.resolve();
  function reprocessAll() {
    if (!entries.length) return;
    entries.forEach(function (e) { e.blob = null; });
    renderList();
    queue = queue.then(function () {
      return entries.reduce(function (p, e) { return p.then(function () { return compressOne(e).then(renderList); }); }, Promise.resolve());
    });
  }

  function addFiles(files) {
    PF.hideError(els.error);
    var room = MAX_FILES - entries.length;
    if (room <= 0) { PF.showError(els.error, 'You can add up to ' + MAX_FILES + ' files at a time.'); return; }
    var added = 0;
    files.slice(0, room).forEach(function (f) {
      var err = PF.validate(f);
      if (err) { PF.showError(els.error, err); return; }
      entries.push({ file: f, name: f.name || 'pasted-image.png', blob: null });
      added++;
    });
    if (files.length > room) PF.showError(els.error, 'Only the first ' + room + ' files were added — the batch limit is ' + MAX_FILES + '.');
    if (!added) return;
    els.drop.hidden = entries.length > 0;
    els.opts.hidden = false;
    renderList();
    queue = queue.then(function () {
      return entries.filter(function (e) { return !e.blob && !e.error; })
        .reduce(function (p, e) { return p.then(function () { return compressOne(e).then(renderList); }); }, Promise.resolve());
    });
  }

  PF.bindDropzone(els.drop, els.input, addFiles);
  PF.takeStashedFile().then(function (f) { if (f) addFiles([f]); });
  els.reset.addEventListener('click', function () { window.location.reload(); });
  els.downloadAll.addEventListener('click', function () {
    var ready = entries.filter(function (e) { return e.blob; });
    if (!ready.length) return;
    if (ready.length === 1) { PF.download(ready[0].blob, ready[0].outName); return; }
    if (typeof JSZip === 'undefined') { PF.showError(els.error, 'The ZIP library did not load. Please download the files one by one.'); return; }
    var zip = new JSZip();
    ready.forEach(function (e) { zip.file(e.outName, e.blob); });
    zip.generateAsync({ type: 'blob' }).then(function (blob) { PF.download(blob, 'pixelfree-compressed.zip'); });
  });
})();
