/* Image Cropper — Cropper.js 1.6.2 (UMD global) with ratios, rotate and flip.
   The compare slider below the editor previews the current crop vs the original. */
(function () {
  'use strict';
  var cropper = null, flipH = 1, flipV = 1, resultTimer = null;
  var els = {
    drop: PF.$('#drop'), input: PF.$('#file'), cropbox: PF.$('#cropbox'), cropImg: PF.$('#cropImg'),
    compare: PF.$('#compare'), before: PF.$('#imgBefore'), after: PF.$('#imgAfter'), hint: PF.$('#compareHint'),
    opts: PF.$('#opts'), stat: PF.$('#stat'), error: PF.$('#error'),
    actions: PF.$('#actions'), download: PF.$('#download'), reset: PF.$('#reset')
  };
  PF.initCompare(els.compare);
  var segRatio = PF.segmented(PF.$('#seg-ratio'), function (v) {
    if (!cropper) return;
    cropper.setAspectRatio(v === 'free' ? NaN : parseFloat(v));
  });

  var state = { file: null, imgURL: null, resultBlob: null, type: 'image/jpeg' };

  function updateResult() {
    if (!cropper) return;
    clearTimeout(resultTimer);
    resultTimer = setTimeout(function () {
      var canvas = cropper.getCroppedCanvas({ imageSmoothingEnabled: true, imageSmoothingQuality: 'high' });
      if (!canvas) return;
      PF.canvasToBlob(canvas, state.type, 0.92).then(function (blob) {
        state.resultBlob = blob;
        els.after.src = URL.createObjectURL(blob);
        els.compare.hidden = false; els.hint.hidden = false;
        els.compare.style.aspectRatio = canvas.width + ' / ' + canvas.height;
        els.stat.innerHTML = '<span class="chip">Crop <b>' + canvas.width + '×' + canvas.height + '</b></span>' +
          '<span class="chip">' + PF.fmtBytes(state.file.size) + ' → <b>' + PF.fmtBytes(blob.size) + '</b></span>';
        els.stat.hidden = false;
      });
    }, 250);
  }

  function accept(file) {
    var err = PF.validate(file);
    if (err) { PF.showError(els.error, err); return; }
    PF.hideError(els.error);
    state.file = file;
    state.type = file.type || 'image/jpeg';
    if (state.imgURL) URL.revokeObjectURL(state.imgURL);
    state.imgURL = URL.createObjectURL(file);
    els.before.src = state.imgURL;
    els.after.src = state.imgURL;
    els.drop.hidden = true;
    els.cropbox.hidden = false;
    els.opts.hidden = false;
    els.actions.hidden = false;
    els.cropImg.src = state.imgURL;
    if (cropper) cropper.destroy();
    flipH = 1; flipV = 1;
    if (typeof Cropper === 'undefined') {
      PF.showError(els.error, 'The cropper library could not be loaded. Check your connection and try again.');
      return;
    }
    cropper = new Cropper(els.cropImg, {
      viewMode: 1, autoCropArea: 0.9, background: false,
      aspectRatio: segRatio.get() === 'free' ? NaN : parseFloat(segRatio.get()),
      cropend: updateResult, ready: updateResult
    });
  }

  PF.bindDropzone(els.drop, els.input, function (files) { accept(files[0]); });
  PF.takeStashedFile().then(function (f) { if (f) accept(f); });

  PF.$('#btnRotL').addEventListener('click', function () { if (cropper) { cropper.rotate(-45); updateResult(); } });
  PF.$('#btnRotR').addEventListener('click', function () { if (cropper) { cropper.rotate(45); updateResult(); } });
  PF.$('#btnFlipH').addEventListener('click', function () { if (cropper) { flipH = -flipH; cropper.scaleX(flipH); updateResult(); } });
  PF.$('#btnFlipV').addEventListener('click', function () { if (cropper) { flipV = -flipV; cropper.scaleY(flipV); updateResult(); } });
  els.reset.addEventListener('click', function () { window.location.reload(); });
  els.download.addEventListener('click', function () {
    if (!cropper) return;
    var canvas = cropper.getCroppedCanvas({ imageSmoothingEnabled: true, imageSmoothingQuality: 'high' });
    PF.canvasToBlob(canvas, state.type, 0.92).then(function (blob) {
      var ext = state.type.split('/')[1].replace('jpeg', 'jpg');
      PF.download(blob, PF.baseName(state.file.name) + '-cropped.' + ext);
    });
  });
})();
