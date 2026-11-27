/* PixelFreely — shared helpers: dropzone, compare slider, downloads, validation.
   Everything runs locally in the visitor's browser. No image ever leaves the device. */
(function () {
  'use strict';
  var PF = {};
  PF.MAX_BYTES = 25 * 1024 * 1024; // 25 MB, as stated on the drop zones
  PF.TYPES = ['image/jpeg', 'image/png', 'image/webp'];

  PF.$ = function (sel, root) { return (root || document).querySelector(sel); };
  PF.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  PF.fmtBytes = function (n) {
    if (n == null || isNaN(n)) return '—';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1).replace(/\.0$/, '') + ' KB';
    return (n / (1024 * 1024)).toFixed(2).replace(/\.00$/, '') + ' MB';
  };

  PF.extOf = function (name) {
    var m = /\.([a-z0-9]+)$/i.exec(name || '');
    return m ? m[1].toLowerCase() : '';
  };
  PF.baseName = function (name) { return (name || 'image').replace(/\.[a-z0-9]+$/i, ''); };

  /* Validate a picked file. Returns an error string, or null when fine. */
  PF.validate = function (file, opts) {
    opts = opts || {};
    var types = opts.types || PF.TYPES;
    if (!file) return 'No file was selected.';
    var okType = types.indexOf(file.type) !== -1 ||
      (file.type === '' && types.some(function (t) { return PF.extOf(file.name) === t.split('/')[1]; }));
    if (!okType) return 'That file is not a supported image. Please choose a JPG, PNG or WEBP file.';
    var max = opts.maxBytes || PF.MAX_BYTES;
    if (file.size > max) return 'That image is larger than ' + PF.fmtBytes(max) + '. Please choose a smaller file.';
    return null;
  };

  /* Load a File into an HTMLImageElement + object URL. */
  PF.loadImage = function (file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        resolve({ img: img, url: url, width: img.naturalWidth, height: img.naturalHeight, file: file });
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('That file could not be read as an image.')); };
      img.src = url;
    });
  };

  PF.loadImageURL = function (url) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = reject;
      img.src = url;
    });
  };

  PF.canvasToBlob = function (canvas, type, quality) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (b) { b ? resolve(b) : reject(new Error('Export failed.')); }, type, quality);
    });
  };

  PF.download = function (blob, filename) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  };

  /* Draw an image onto a canvas at exact size with high-quality smoothing.
     For large reductions, step down in halves first (much sharper result). */
  PF.drawResized = function (img, w, h) {
    var sw = img.naturalWidth || img.width, sh = img.naturalHeight || img.height;
    var cur = document.createElement('canvas'); cur.width = sw; cur.height = sh;
    cur.getContext('2d').drawImage(img, 0, 0);
    while (cur.width / 2 >= w * 1.0 && cur.height / 2 >= h * 1.0 && cur.width > w * 2) {
      var half = document.createElement('canvas');
      half.width = Math.max(w, Math.floor(cur.width / 2));
      half.height = Math.max(h, Math.floor(cur.height / 2));
      var hctx = half.getContext('2d');
      hctx.imageSmoothingEnabled = true; hctx.imageSmoothingQuality = 'high';
      hctx.drawImage(cur, 0, 0, half.width, half.height);
      cur = half;
      if (cur.width === w && cur.height === h) break;
    }
    if (cur.width !== w || cur.height !== h) {
      var out = document.createElement('canvas'); out.width = w; out.height = h;
      var octx = out.getContext('2d');
      octx.imageSmoothingEnabled = true; octx.imageSmoothingQuality = 'high';
      octx.drawImage(cur, 0, 0, w, h);
      return out;
    }
    return cur;
  };

  /* --- Dropzone -------------------------------------------------------------
     bindDropzone(dropEl, inputEl, onFiles) — click, drag/drop, and (optionally)
     document paste. onFiles receives an array of File objects. */
  PF.bindDropzone = function (dropEl, inputEl, onFiles, opts) {
    opts = opts || {};
    dropEl.addEventListener('click', function (e) {
      if (e.target.closest('a,button:not(.dz-btn)')) return;
      inputEl.click();
    });
    dropEl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputEl.click(); }
    });
    inputEl.addEventListener('change', function () {
      if (inputEl.files && inputEl.files.length) onFiles(Array.prototype.slice.call(inputEl.files));
      inputEl.value = '';
    });
    ['dragenter', 'dragover'].forEach(function (ev) {
      dropEl.addEventListener(ev, function (e) { e.preventDefault(); dropEl.classList.add('is-over'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      dropEl.addEventListener(ev, function (e) { e.preventDefault(); dropEl.classList.remove('is-over'); });
    });
    dropEl.addEventListener('drop', function (e) {
      var files = e.dataTransfer && e.dataTransfer.files;
      if (files && files.length) onFiles(Array.prototype.slice.call(files));
    });
    if (opts.paste !== false) {
      document.addEventListener('paste', function (e) {
        if (dropEl.offsetParent === null && !opts.alwaysPaste) return; // hidden right now
        var items = (e.clipboardData || {}).items || [];
        for (var i = 0; i < items.length; i++) {
          if (items[i].type.indexOf('image/') === 0) {
            var f = items[i].getAsFile();
            if (f) { onFiles([f]); e.preventDefault(); }
            break;
          }
        }
      });
    }
  };

  /* --- Compare slider ---------------------------------------------------------
     Markup: .compare > img.half.before + img.half.after + .lbl x2 + .handle + .knob
     Mouse, touch (pointer events) and keyboard (arrows on the knob) all work. */
  PF.initCompare = function (root) {
    var before = PF.$('.before', root), after = PF.$('.after', root);
    var handle = PF.$('.handle', root), knob = PF.$('.knob', root);
    if (!before || !after || !knob) return null;
    var pos = 50;
    function setPos(p) {
      pos = Math.max(0, Math.min(100, p));
      before.style.clipPath = 'inset(0 ' + (100 - pos) + '% 0 0)';
      after.style.clipPath = 'inset(0 0 0 ' + pos + '%)';
      if (handle) handle.style.left = pos + '%';
      knob.style.left = pos + '%';
      knob.setAttribute('aria-valuenow', String(Math.round(pos)));
    }
    function fromEvent(e) {
      var r = root.getBoundingClientRect();
      return ((e.clientX - r.left) / r.width) * 100;
    }
    root.addEventListener('pointerdown', function (e) {
      if (e.button > 0) return;
      root.setPointerCapture(e.pointerId);
      if (root.__pfLens) root.__pfLens.hide();
      setPos(fromEvent(e));
      var move = function (ev) { if (root.__pfLens && root.__pfLens.active && root.__pfLens.touch) return; setPos(fromEvent(ev)); };
      var up = function () {
        root.removeEventListener('pointermove', move);
        root.removeEventListener('pointerup', up);
        root.removeEventListener('pointercancel', up);
      };
      root.addEventListener('pointermove', move);
      root.addEventListener('pointerup', up);
      root.addEventListener('pointercancel', up);
    });
    knob.addEventListener('keydown', function (e) {
      var step = e.shiftKey ? 10 : 2;
      if (e.key === 'ArrowLeft') { setPos(pos - step); e.preventDefault(); }
      else if (e.key === 'ArrowRight') { setPos(pos + step); e.preventDefault(); }
      else if (e.key === 'Home') { setPos(0); e.preventDefault(); }
      else if (e.key === 'End') { setPos(100); e.preventDefault(); }
    });
    setPos(50);
    return { setPos: setPos, getPos: function () { return pos; } };
  };

  /* Segmented control: .seg > button[data-value]; returns get/set + onChange. */
  PF.segmented = function (el, onChange) {
    var btns = PF.$$('button', el);
    function value() { var on = PF.$('button.on', el); return on ? on.getAttribute('data-value') : null; }
    function set(v) {
      btns.forEach(function (b) {
        var on = b.getAttribute('data-value') === v;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    btns.forEach(function (b) {
      b.addEventListener('click', function () { set(b.getAttribute('data-value')); if (onChange) onChange(value()); });
    });
    return { get: value, set: set };
  };

  /* Error box inside a panel: showError(panel, msg, retryFn) */
  PF.showError = function (box, msg, retryFn) {
    box.hidden = false;
    PF.$('.error-msg', box).textContent = msg;
    var btn = PF.$('.error-retry', box);
    if (btn) {
      btn.onclick = function () { box.hidden = true; if (retryFn) retryFn(); };
    }
  };
  PF.hideError = function (box) { box.hidden = true; };

  /* Homepage hand-off: stash a dropped file so a tool page can pick it up.
     Uses the Cache API (same origin, this device only). */
  PF.HANDOFF_KEY = 'pf-handoff-v1';
  PF.stashFile = function (file) {
    if (!('caches' in window)) return Promise.resolve(false);
    return caches.open(PF.HANDOFF_KEY).then(function (c) {
      return c.put('/__handoff__', new Response(file, { headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-Name': encodeURIComponent(file.name || 'pasted-image.png') } }));
    }).then(function () { return true; }).catch(function () { return false; });
  };
  PF.takeStashedFile = function () {
    if (!('caches' in window)) return Promise.resolve(null);
    return caches.open(PF.HANDOFF_KEY).then(function (c) {
      return c.match('/__handoff__').then(function (res) {
        if (!res) return null;
        return c.delete('/__handoff__').then(function () { return res.blob(); }).then(function (blob) {
          var name = 'pasted-image.png';
          try { name = decodeURIComponent(res.headers.get('X-Name') || name); } catch (e) {}
          return new File([blob], name, { type: blob.type });
        });
      });
    }).catch(function () { return null; });
  };

  window.PF = PF;
})();

/* --- Single-image tool scaffold ---------------------------------------------
   Wires the standard panel (dropzone → compare → options → download/reset)
   and hands processing to the tool's own code.
   config: {
     onLoad(state),            // after an image is loaded
     onDownload(state),        // must return {blob, filename} or a Promise of it
     autoProcess: fn(state)    // optional, called after load
   }
   state: { file, img, url, width, height, resultBlob, resultURL, els }        */
PF.wireSingleTool = function (config) {
  var els = {
    drop: PF.$('#drop'), input: PF.$('#file'), compare: PF.$('#compare'),
    before: PF.$('#imgBefore'), after: PF.$('#imgAfter'), hint: PF.$('#compareHint'),
    progress: PF.$('#progress'), bar: PF.$('#progressBar'), status: PF.$('#status'),
    opts: PF.$('#opts'), stat: PF.$('#stat'), error: PF.$('#error'),
    actions: PF.$('#actions'), download: PF.$('#download'), reset: PF.$('#reset')
  };
  var state = { els: els, file: null, img: null, url: null, width: 0, height: 0, resultBlob: null, resultURL: null, busy: false };
  if (els.compare) PF.initCompare(els.compare);

  state.setProgress = function (pct, text, indet) {
    if (!els.progress) return;
    els.progress.hidden = false;
    els.progress.classList.toggle('indet', !!indet);
    if (pct != null) { els.bar.style.width = pct + '%'; els.progress.setAttribute('aria-valuenow', String(Math.round(pct))); }
    if (text != null && els.status) { els.status.hidden = false; els.status.textContent = text; }
  };
  state.doneProgress = function (text) {
    if (els.progress) { els.progress.classList.remove('indet'); els.bar.style.width = '100%'; els.progress.setAttribute('aria-valuenow', '100'); }
    if (text != null && els.status) { els.status.hidden = false; els.status.textContent = text; }
  };
  state.hideProgress = function () { if (els.progress) els.progress.hidden = true; if (els.status) els.status.hidden = true; };
  state.setResult = function (blob) {
    if (state.resultURL) URL.revokeObjectURL(state.resultURL);
    state.resultBlob = blob;
    state.resultURL = URL.createObjectURL(blob);
    if (els.after) els.after.src = state.resultURL;
  };
  state.showStat = function (htmlStr) { if (els.stat) { els.stat.innerHTML = htmlStr; els.stat.hidden = false; } };
  state.fail = function (msg) {
    state.hideProgress();
    PF.showError(els.error, msg, function () { if (config.autoProcess) config.autoProcess(state); });
  };

  function showWorkspace() {
    els.drop.hidden = true;
    if (els.compare) { els.compare.hidden = false; els.compare.style.aspectRatio = state.width + ' / ' + state.height; }
    if (els.hint) els.hint.hidden = false;
    if (els.opts) els.opts.hidden = false;
    if (els.actions) els.actions.hidden = false;
  }
  state.showWorkspace = showWorkspace;

  function accept(file) {
    var err = PF.validate(file);
    if (err) { PF.showError(els.error, err); return; }
    PF.hideError(els.error);
    PF.loadImage(file).then(function (loaded) {
      if (state.url) URL.revokeObjectURL(state.url);
      state.file = file; state.img = loaded.img; state.url = loaded.url;
      state.width = loaded.width; state.height = loaded.height;
      if (els.before) els.before.src = loaded.url;
      if (els.after) els.after.src = loaded.url;
      showWorkspace();
      if (config.onLoad) config.onLoad(state);
      if (config.autoProcess) config.autoProcess(state);
    }).catch(function (e) { PF.showError(els.error, e.message || 'That file could not be read as an image.'); });
  }
  state.accept = accept;

  PF.bindDropzone(els.drop, els.input, function (files) { accept(files[0]); });
  // A photo dropped on the homepage arrives via the Cache API hand-off.
  // Tool pages that switch on multi-threaded AI reload once on the very first visit;
  // wait for that before taking a photo handed over from the homepage, so it isn't lost.
  var takeStash = function () { PF.takeStashedFile().then(function (f) { if (f) accept(f); }); };
  if (window.__pfCoiPending) window.addEventListener('pf-coi-giveup', takeStash, { once: true }); else takeStash();

  if (els.reset) els.reset.addEventListener('click', function () { window.location.reload(); });
  if (els.download) els.download.addEventListener('click', function () {
    Promise.resolve(config.onDownload(state)).then(function (r) {
      if (r && r.blob) PF.download(r.blob, r.filename);
    }).catch(function (e) { PF.showError(els.error, e.message || 'Download failed.'); });
  });
  return state;
};
