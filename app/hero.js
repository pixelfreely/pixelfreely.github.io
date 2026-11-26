/* PixelFreely homepage hero: example thumbnails switch the big before/after panel. */
(function () {
  'use strict';
  var EX = {
    woman: { b: 'assets/ex/bg-woman-before.webp', a: 'assets/ex/bg-woman-after.webp', l1: 'Before', l2: 'After', name: 'portrait.jpg · background removed', link: 'background-remover/', ab: 'Original portrait photo', aa: 'Same portrait with the background removed' },
    shoe:  { b: 'assets/ex/bg-shoe-before.webp', a: 'assets/ex/bg-shoe-after.webp', l1: 'Before', l2: 'After', name: 'sneakers.jpg · background removed', link: 'background-remover/', ab: 'Product photo of sneakers on red fabric', aa: 'Sneakers cut out on a transparent background' },
    badge: { b: 'assets/ex/vec-badge-before.webp', a: 'assets/ex/vec-badge-after.svg', l1: 'JPG', l2: 'SVG', name: 'badge.jpg → badge.svg', link: 'image-to-svg/', ab: 'Small, blurry raster logo badge', aa: 'Same badge traced into a crisp SVG vector' },
    face:  { b: 'assets/ex/up-face-before.webp', a: 'assets/ex/up-face-after.webp', l1: 'Small', l2: 'Upscaled', name: 'face.jpg · AI upscaled', link: 'image-upscaler/', ab: 'Small, pixelated portrait', aa: 'Same portrait, sharp and detailed' },
    lake:  { b: 'assets/ex/enh-lake-before.webp', a: 'assets/ex/enh-lake-after.webp', l1: 'Before', l2: 'Enhanced', name: 'lake.jpg · photo enhanced', link: 'photo-enhancer/', ab: 'Dull, washed-out lake photo', aa: 'Same lake photo with rich colour' }
  };
  var ba = document.getElementById('heroBa');
  if (!ba) return;
  var $ = function (id) { return document.getElementById(id); };
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.v5-thumbs [data-ex]'));
  function show(key) {
    var e = EX[key]; if (!e) return;
    $('heroBefore').src = e.b; $('heroBefore').alt = e.ab;
    $('heroAfter').src = e.a; $('heroAfter').alt = e.aa;
    $('heroL1').textContent = e.l1; $('heroL2').textContent = e.l2;
    $('heroName').textContent = e.name; $('heroLink').href = e.link;
    ba.style.setProperty('--p', '50%');
    var r = ba.querySelector('.ba-range'); if (r) r.value = 50;
    tabs.forEach(function (t) { t.setAttribute('aria-selected', t.getAttribute('data-ex') === key ? 'true' : 'false'); });
  }
  tabs.forEach(function (t) { t.addEventListener('click', function () { show(t.getAttribute('data-ex')); }); });
  // gentle intro: sweep the slider once so visitors see it is interactive
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    var t0 = null, touched = false;
    ba.addEventListener('pointerdown', function () { touched = true; });
    var step = function (ts) {
      if (touched) return;
      if (!t0) t0 = ts;
      var k = (ts - t0) / 2200; if (k > 1) { ba.style.setProperty('--p', '50%'); return; }
      ba.style.setProperty('--p', (50 + 30 * Math.sin(k * Math.PI * 2)) + '%');
      requestAnimationFrame(step);
    };
    setTimeout(function () { requestAnimationFrame(step); }, 900);
  }
})();
