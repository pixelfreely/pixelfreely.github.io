/* Image to SVG — tracing worker (keeps the page responsive). Engine: imagetracer.js (Unlicense / public domain). */
importScripts('../vendor/imagetracer/imagetracer_v1.2.6.js');
self.onmessage = function (e) {
  var d = e.data;
  try {
    var svg = self.ImageTracer.imagedataToSVG({ width: d.width, height: d.height, data: d.data }, d.options);
    self.postMessage({ id: d.id, svg: svg });
  } catch (err) {
    self.postMessage({ id: d.id, error: (err && err.message) || 'Tracing failed.' });
  }
};
