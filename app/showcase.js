/* PixelFreely — before/after example sliders (static demo images). */
(function () {
  'use strict';
  document.querySelectorAll('.ba').forEach(function (ba) {
    var r = ba.querySelector('.ba-range');
    if (!r) return;
    var set = function () { ba.style.setProperty('--p', r.value + '%'); };
    r.addEventListener('input', set); set();
  });
})();
