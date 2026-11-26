/* PixelFreely — before/after example sliders + example tabs (static demo images).
   Drag with mouse or finger anywhere on the image, tap/click to jump, arrow keys to nudge. */
(function () {
  'use strict';
  function initSlider(ba) {
    if (ba.__pfInit) return; ba.__pfInit = true;
    var r = ba.querySelector('.ba-range');
    var dragging = false;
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
      e.preventDefault();
    });
    ba.addEventListener('pointermove', function (e) { if (dragging) { fromEvent(e); e.preventDefault(); } });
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

  /* Example tabs (home page) */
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
})();
