// If the app's script or styles fail to load (an update is still rolling out, or the browser kept a bad copy),
// download that file afresh and reload the page, once. A separate file because the security policy bans inline scripts.
(function () {
  function recover(url) {
    if (navigator.onLine === false) return;
    try {
      var last = Number(sessionStorage.getItem('wr:reloaded') || 0);
      if (Date.now() - last < 60000) return; // already tried: do not loop
      sessionStorage.setItem('wr:reloaded', String(Date.now()));
    } catch (e) { return; }
    setTimeout(function () {
      var again = url ? fetch(url, { cache: 'reload' }).catch(function () {}) : Promise.resolve();
      again.then(function () { location.reload(); });
    }, 1500);
  }
  addEventListener('error', function (e) {
    var el = e.target;
    var url = el && el.tagName === 'SCRIPT' ? el.src : el && el.tagName === 'LINK' && el.rel === 'stylesheet' ? el.href : '';
    if (url && url.indexOf('/assets/') >= 0) recover(url);
  }, true);
  addEventListener('vite:preloadError', function () { recover(''); });
})();
