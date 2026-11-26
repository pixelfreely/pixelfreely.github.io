/* Image to SVG — tracing worker (keeps the page responsive).
   Engine: PixelFreely palette + edge clean-up (pfvec.js) feeding imagetracer.js (Unlicense / public domain). */
importScripts('../vendor/imagetracer/imagetracer_v1.2.6.js', 'pfvec.js');
self.onmessage = function (e) {
  var d = e.data;
  try {
    var r = self.PFVec.vectorize(self.ImageTracer, { width: d.width, height: d.height, data: d.data }, d.options);
    self.postMessage({ id: d.id, svg: r.svg, colors: r.colors, paths: r.paths });
  } catch (err) {
    self.postMessage({ id: d.id, error: (err && err.message) || 'Tracing failed.' });
  }
};
