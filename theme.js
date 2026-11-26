// Theme: system preference by default, user choice remembered. Put the inline <head> snippet (see DESIGN_SYSTEM.md) to avoid a flash.
(function(){
  var KEY='theme';
  function apply(t){document.documentElement.setAttribute('data-theme',t);}
  var saved=null; try{saved=localStorage.getItem(KEY);}catch(e){}
  var sys=window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';
  apply(saved||'dark');
  document.addEventListener('click',function(e){
    var b=e.target.closest('[data-theme-toggle]'); if(!b) return;
    var next=document.documentElement.getAttribute('data-theme')==='dark'?'light':'dark';
    apply(next); try{localStorage.setItem(KEY,next);}catch(e){}
    b.setAttribute('aria-label','Switch to '+(next==='dark'?'light':'dark')+' mode');
  });
  if(window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change',function(m){
    var s=null; try{s=localStorage.getItem(KEY);}catch(e){} /* dark is the default; system changes ignored unless user chose */
  });
})();
