/* PixelFreely homepage: dropping a photo starts the Background Remover right away
   (the file is handed to the tool page, which removes the background automatically). */
(function () {
  'use strict';
  var drop = PF.$('#drop'), input = PF.$('#file'), go = PF.$('#heroGo');
  PF.bindDropzone(drop, input, function (files) {
    var file = files[0];
    var err = PF.validate(file);
    if (err) { window.alert(err); return; }
    if (go) go.hidden = false;
    drop.classList.add('is-busy');
    PF.stashFile(file).then(function () { window.location.href = 'background-remover/?auto=1'; },
      function () { window.location.href = 'background-remover/'; });
  }, { paste: true });
})();
