/* PixelFreely homepage: drop a photo, choose a tool, land on that tool with the photo ready. */
(function () {
  'use strict';
  var drop = PF.$('#drop'), input = PF.$('#file');
  var chooser = PF.$('#chooser'), chooserName = PF.$('#chooserName');
  var pending = null;

  PF.bindDropzone(drop, input, function (files) {
    var file = files[0];
    var err = PF.validate(file);
    if (err) { window.alert(err); return; }
    pending = file;
    chooserName.textContent = '“' + (file.name || 'this image') + '”';
    chooser.hidden = false;
    chooser.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, { paste: false });

  PF.$('[data-handoff]') && PF.$$('.chips a[data-handoff]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      if (!pending) return; // no photo chosen: just follow the link normally
      e.preventDefault();
      var href = a.getAttribute('href');
      PF.stashFile(pending).then(function () { window.location.href = href; });
    });
  });
})();
