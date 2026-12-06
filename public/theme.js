// Sets the theme before the page is drawn, so the sign-in screen (shown before anyone is logged in) already has the right look.
// Poolside Dark is the default; the choice made in Settings is remembered on this device.
(function () {
  var t = 'poolside';
  try {
    var s = localStorage.getItem('ph-theme');
    if (s === 'light' || s === 'dark' || s === 'poolside') t = s;
    else if (s === 'auto') t = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  } catch (e) { /* no storage: the default look */ }
  document.documentElement.setAttribute('data-theme', t);
  var d = 'clean';
  try { if (localStorage.getItem('ph-design') === 'classic') d = 'classic'; } catch (e) { /* the clean design */ }
  document.documentElement.setAttribute('data-design', d);
})();

// invite links and the admin page are not for search engines
(function () {
  if (/^\/(invite|admin)(\/|$)/.test(location.pathname)) {
    var m = document.querySelector('meta[name="robots"]');
    if (m) m.setAttribute('content', 'noindex, nofollow');
  }
})();
