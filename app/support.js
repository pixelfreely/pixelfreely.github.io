/* Support PixelFreely via bKash.
   >>> To go live, put the real bKash personal number here (one edit), e.g. "01XXXXXXXXX".
   While empty, the card shows a placeholder and the Copy button stays disabled. */
var BKASH_NUMBER = "";

(function () {
  var num = String(BKASH_NUMBER || "").replace(/\D/g, "");
  var real = /^01\d{9}$/.test(num);
  document.querySelectorAll("[data-bkash]").forEach(function (box) {
    var out = box.querySelector(".bk-num"), btn = box.querySelector(".bk-copy"), note = box.querySelector(".bk-note");
    if (real) {
      out.textContent = num.slice(0, 5) + "-" + num.slice(5);
      if (note) note.hidden = true;
      btn.disabled = false;
      btn.addEventListener("click", function () {
        var done = function () { btn.textContent = "Copied ✓"; setTimeout(function () { btn.textContent = "Copy"; }, 1800); };
        if (navigator.clipboard) navigator.clipboard.writeText(num).then(done, done); else done();
      });
    } else {
      out.textContent = "01XXX-XXXXXX";
      btn.disabled = true; btn.title = "Number coming soon";
      if (note) note.hidden = false;
    }
  });
})();
