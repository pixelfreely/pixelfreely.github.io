/* PixelFreely — before/after sliders, magnifier lens and example tabs.
   Slider: drag anywhere (mouse/finger), click/tap to jump, arrow keys via the hidden range.
   Lens:   mouse — hover to magnify; touch — press and hold, then move your finger.
   Works on .ba (static examples) and .compare (live tool results). */
(function () {
  'use strict';
  var ZOOM = 3;

  /* ---------- magnifier lens ---------- */
  function attachLens(root) {
    if (root.__pfLens) return root.__pfLens;
    var lens = document.createElement('div');
    lens.className = 'pf-lens'; lens.setAttribute('aria-hidden', 'true');
    var inner = document.createElement('div'); inner.className = 'pf-lens-in';
    lens.appendChild(inner); root.appendChild(lens);
    var hint = document.createElement('span');
    hint.className = 'pf-lens-hint';
    hint.textContent = matchMedia('(hover: hover)').matches ? 'Hover to zoom' : 'Hold to zoom';
    root.appendChild(hint);
    var api = { active: false };
    function srcImgs() {
      return Array.prototype.filter.call(root.querySelectorAll(':scope > img'), function (i) { return i.getAttribute('src'); });
    }
    function build() {
      inner.textContent = '';
      srcImgs().forEach(function (img) {
        var c = img.cloneNode(false);
        c.removeAttribute('id'); c.removeAttribute('loading'); c.alt = '';
        inner.appendChild(c);
      });
    }
    api.show = function (clientX, clientY) {
      var r = root.getBoundingClientRect();
      var x = clientX - r.left, y = clientY - r.top;
      if (x < 0 || y < 0 || x > r.width || y > r.height) { api.hide(); return; }
      if (!api.active) { build(); api.active = true; root.classList.add('lens-on'); }
      var L = lens.offsetWidth || 170;
      // keep the lens inside the box where possible, offset up a little so a finger does not cover it
      var lx = x - L / 2, ly = y - L / 2 - (api.touch ? L * 0.75 : 0);
      lens.style.transform = 'translate(' + lx + 'px,' + ly + 'px)';
      inner.style.width = r.width * ZOOM + 'px';
      inner.style.height = r.height * ZOOM + 'px';
      inner.style.transform = 'translate(' + (L / 2 - x * ZOOM) + 'px,' + (L / 2 - y * ZOOM) + 'px)';
      // live tool compare uses inline clip-paths — mirror them
      var src = srcImgs(), cl = inner.children;
      for (var i = 0; i < cl.length && i < src.length; i++) {
        if (src[i].style.clipPath) cl[i].style.clipPath = src[i].style.clipPath;
        if (cl[i].getAttribute('src') !== src[i].getAttribute('src')) cl[i].src = src[i].src;
      }
    };
    api.hide = function () {
      if (!api.active) return;
      api.active = false; api.touch = false; root.classList.remove('lens-on');
    };
    // mouse hover
    root.addEventListener('pointermove', function (e) {
      if (e.pointerType === 'mouse' && !root.classList.contains('is-drag') && e.buttons === 0) api.show(e.clientX, e.clientY);
      else if (api.active && api.touch) { api.show(e.clientX, e.clientY); e.preventDefault(); }
      else if (e.pointerType === 'mouse' && api.active) api.hide();
    });
    root.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') api.hide(); });
    // touch / pen: press and hold
    var timer = null, sx = 0, sy = 0;
    root.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse') { api.hide(); return; }
      sx = e.clientX; sy = e.clientY;
      clearTimeout(timer);
      timer = setTimeout(function () { api.touch = true; api.show(sx, sy); }, 320);
    });
    root.addEventListener('pointermove', function (e) {
      if (timer && e.pointerType !== 'mouse' && !api.active) {
        if (Math.abs(e.clientX - sx) > 8 || Math.abs(e.clientY - sy) > 8) { clearTimeout(timer); timer = null; }
      }
    }, true);
    var stop = function () { clearTimeout(timer); timer = null; if (api.touch) api.hide(); };
    root.addEventListener('pointerup', stop);
    root.addEventListener('pointercancel', stop);
    root.addEventListener('contextmenu', function (e) { if (api.active || timer) e.preventDefault(); });
    root.__pfLens = api;
    return api;
  }
  window.PFLens = attachLens;

  /* ---------- drag slider for static examples ---------- */
  function initSlider(ba) {
    if (ba.__pfInit) return; ba.__pfInit = true;
    var r = ba.querySelector('.ba-range');
    var dragging = false;
    var lens = attachLens(ba);
    var setP = function (p) {
      p = Math.max(0, Math.min(100, p));
      ba.style.setProperty('--p', p + '%');
      if (r) r.value = Math.round(p);
    };
    var fromEvent = function (e) {
      var rect = ba.getBoundingClientRect();
      if (!rect.width) return;
      setP(((e.clientX - rect.left) / rect.width) * 100);
    };
    ba.addEventListener('pointerdown', function (e) {
      if (e.button !== undefined && e.button > 0) return;
      dragging = true;
      try { ba.setPointerCapture(e.pointerId); } catch (_) {}
      ba.classList.add('is-drag');
      fromEvent(e);
      if (e.pointerType === 'mouse') e.preventDefault();
    });
    ba.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      if (lens.active && lens.touch) return; // holding = magnifier, not slider
      fromEvent(e); e.preventDefault();
    });
    var end = function () { dragging = false; ba.classList.remove('is-drag'); };
    ba.addEventListener('pointerup', end);
    ba.addEventListener('pointercancel', end);
    ba.addEventListener('lostpointercapture', end);
    if (r) {
      r.addEventListener('input', function () { setP(+r.value); });
      setP(+r.value || 50);
    }
  }
  document.querySelectorAll('.ba').forEach(initSlider);
  /* live tool compare boxes (built by common.js) get the lens too */
  document.querySelectorAll('.compare').forEach(attachLens);

  /* ---------- example tabs ---------- */
  document.querySelectorAll('[data-ex-tabs]').forEach(function (box) {
    var tabs = Array.prototype.slice.call(box.querySelectorAll('[role="tab"]'));
    var show = function (tab) {
      tabs.forEach(function (t) {
        var on = t === tab;
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        t.tabIndex = on ? 0 : -1;
        var panel = document.getElementById(t.getAttribute('aria-controls'));
        if (panel) panel.hidden = !on;
      });
    };
    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { show(t); });
      t.addEventListener('keydown', function (e) {
        var n = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!n) return;
        var next = tabs[(i + n + tabs.length) % tabs.length];
        next.focus(); show(next); e.preventDefault();
      });
    });
  });

  /* "Try it" buttons that jump back up to the drop zone on tool pages */
  document.querySelectorAll('[data-scroll-drop]').forEach(function (b) {
    b.addEventListener('click', function (e) {
      var d = document.getElementById('drop');
      if (!d) return;
      e.preventDefault();
      d.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(function () { try { d.focus({ preventScroll: true }); } catch (_) {} }, 400);
    });
  });
})();
