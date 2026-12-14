// Preview only, not part of the site. This static copy has no server, so
// signing in, registering and logging out move between the sample pages.
(function () {
  'use strict';
  var next = {
    '/api/auth/login': 'folders.html',
    '/api/auth/register': 'folders.html',
    '/api/auth/logout': 'index.html',
  };
  document.addEventListener('submit', function (event) {
    var to = next[event.target.getAttribute('action')];
    if (!to) return;
    event.preventDefault();
    window.location.href = to;
  }, true);
})();
