/* GCS theme bootstrap.
   Loaded synchronously in <head> so the stored preference is applied before
   first paint — a deferred script would flash the wrong theme.
   Must stay tiny and side-effect-only. CSP allows it because it is served from
   'self' (an inline script would be blocked by script-src 'self'). */
(() => {
  const KEY = 'gcs-theme';
  let stored = null;
  try {
    stored = localStorage.getItem(KEY);
  } catch (_) {
    // Private mode / storage disabled: fall through to the system preference.
  }
  const valid = stored === 'light' || stored === 'dark' ? stored : null;
  const root = document.documentElement;
  if (valid) {
    root.setAttribute('data-theme', valid);
  } else {
    root.removeAttribute('data-theme');
  }
  // Signals to the toggle which state it should render as before CSS resolves.
  root.setAttribute('data-theme-source', valid || 'system');
  // Entrance motion has to be armed before first paint; ui.js disarms it.
  // Scroll reveals are armed here too; ui.js reveals each block as it enters the viewport.
  try {
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      root.classList.add('fx-enter');
      if ('IntersectionObserver' in window) root.classList.add('reveal-ready');
    }
  } catch (_) { /* no matchMedia: skip the motion */ }
})();
