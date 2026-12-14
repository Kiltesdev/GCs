(() => {
  // Global CSRF: double-submit - echo readable gcs_csrf cookie back as
  // X-CSRF-Token on same-origin mutating fetch calls, and inject hidden
  // csrf_token into POST forms lacking one.
  const csrfToken = () => {
    const match = document.cookie.match(/(?:^|;\s*)(?:__Host-)?gcs_csrf=([^;]*)/);
    return match ? decodeURIComponent(match[1]) : '';
  };
  if (window.fetch) {
    const origFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const method = String((init && init.method) || (typeof input !== 'string' && input && input.method) || 'GET').toUpperCase();
      if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS' && method !== 'TRACE') {
        let url = '';
        if (typeof input === 'string') url = input;
        else if (input && input.url) url = input.url;
        let sameOrigin = true;
        if (url && !url.startsWith('/') && !url.startsWith('#')) {
          try {
            sameOrigin = new URL(url, window.location.href).origin === window.location.origin;
          } catch (_) {
            sameOrigin = false;
          }
        }
        if (sameOrigin) {
          const token = csrfToken();
          if (token) {
            if (typeof input === 'string' || !input || typeof input.clone !== 'function') {
              init = init || {};
              init.headers = init.headers || {};
              if (init.headers instanceof Headers) {
                if (!init.headers.has('X-CSRF-Token')) init.headers.set('X-CSRF-Token', token);
              } else if (Array.isArray(init.headers)) {
                if (!init.headers.some(([k]) => String(k).toLowerCase() === 'x-csrf-token')) init.headers.push(['X-CSRF-Token', token]);
              } else if (!init.headers['X-CSRF-Token'] && !init.headers['x-csrf-token']) {
                init.headers['X-CSRF-Token'] = token;
              }
            } else {
              const req = input;
              if (!req.headers.has('X-CSRF-Token')) {
                input = new Request(req, { headers: (() => { const h = new Headers(req.headers); h.set('X-CSRF-Token', token); return h; })() });
              }
            }
          }
        }
      }
      return origFetch(input, init);
    };
  }
  document.addEventListener('submit', (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    if (String(form.method || 'get').toLowerCase() !== 'post') return;
    if (form.querySelector('input[name="csrf_token"]')) return;
    const token = csrfToken();
    if (!token) return;
    const hidden = document.createElement('input');
    hidden.type = 'hidden';
    hidden.name = 'csrf_token';
    hidden.value = token;
    form.insertBefore(hidden, form.firstChild);
  });
})();

// Global page behaviors not owned by feature-specific modules (ui.js, file-list.js, upload.js, settings.js, share.js).
(() => {
  // Create-folder dialog
  document.querySelectorAll('[data-create-folder-dialog]').forEach((dialog) => {
    const page = document.querySelector('.page-shell');
    const open = () => {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', 'open');
      if (page) page.inert = true;
      dialog.querySelector('input[name="name"]')?.focus();
    };
    const close = () => {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
      if (page) page.inert = false;
      const input = dialog.querySelector('input[name="name"]');
      if (input) input.value = '';
    };
    document.querySelectorAll('[data-create-folder-open]').forEach((button) => button.addEventListener('click', open));
    dialog.querySelector('[data-create-folder-cancel]')?.addEventListener('click', close);
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) close();
    });
    dialog.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') close();
    });
  });

  // App sidebar drawer (mobile)
  (() => {
    const toggle = document.querySelector('[data-nav-toggle]');
    const sidebar = document.querySelector('[data-sidebar]');
    if (!toggle || !sidebar) return;
    const close = () => {
      document.body.classList.remove('nav-open');
      toggle.setAttribute('aria-expanded', 'false');
    };
    toggle.addEventListener('click', () => {
      const open = document.body.classList.toggle('nav-open');
      toggle.setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('click', (event) => {
      if (!document.body.classList.contains('nav-open')) return;
      if (sidebar.contains(event.target) || toggle.contains(event.target)) return;
      close();
    });
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); });
    window.addEventListener('resize', () => { if (window.innerWidth > 1024) close(); });
    sidebar.addEventListener('click', (event) => { if (event.target.closest && event.target.closest('a')) close(); });
  })();

  // Password show/hide toggle (UI only: wraps each password input, never changes its attributes)
  (() => {
    document.querySelectorAll('input[type="password"]').forEach((input) => {
      if (input.closest('.password-wrap')) return;
      const wrap = document.createElement('span');
      wrap.className = 'password-wrap';
      input.parentNode.insertBefore(wrap, input);
      wrap.appendChild(input);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'password-toggle';
      btn.textContent = 'Show';
      btn.setAttribute('aria-pressed', 'false');
      btn.setAttribute('aria-label', 'Show password');
      btn.addEventListener('click', () => {
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.textContent = show ? 'Hide' : 'Show';
        btn.setAttribute('aria-pressed', String(show));
        btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
        input.focus({ preventScroll: true });
      });
      wrap.appendChild(btn);
      // Restore the masked state before submit so browsers save it as a password.
      input.form?.addEventListener('submit', () => { input.type = 'password'; });
    });
  })();

  // Settings: highlight the section currently in view in the sub-navigation
  (() => {
    const nav = document.querySelector('.settings-nav');
    if (!nav) return;
    const links = Array.from(nav.querySelectorAll('a[href^="#"]'));
    const byId = new Map();
    links.forEach((link) => {
      const section = document.getElementById(link.getAttribute('href').slice(1));
      if (section) byId.set(section, link);
    });
    if (!byId.size) return;
    const sections = Array.from(byId.keys());
    let current = null;
    const mark = (link) => {
      if (link === current) return;
      current = link;
      links.forEach((l) => l.removeAttribute('aria-current'));
      if (!link) return;
      link.setAttribute('aria-current', 'true');
      if (nav.scrollWidth > nav.clientWidth) {
        nav.scrollTo({ left: link.offsetLeft - nav.clientWidth / 2 + link.offsetWidth / 2, behavior: 'smooth' });
      }
    };
    // The active section is the last one whose top has passed a line just below the sticky bars.
    const update = () => {
      const line = nav.getBoundingClientRect().bottom + 24;
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      let active = sections[0];
      if (atBottom) active = sections[sections.length - 1];
      else sections.forEach((section) => { if (section.getBoundingClientRect().top <= Math.max(line, window.innerHeight * 0.32)) active = section; });
      mark(byId.get(active));
    };
    let queued = false;
    window.addEventListener('scroll', () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; update(); });
    }, { passive: true });
    window.addEventListener('resize', update);
    update();
  })();

  // Chunk-size "Custom" option (settings)
  (() => {
    const sel = document.querySelector('[data-chunk-size-select]');
    const wrap = document.querySelector('[data-custom-chunk-wrap]');
    const input = wrap?.querySelector('input');
    if (!sel || !wrap || !input) return;
    const sync = () => {
      const custom = sel.value === 'custom';
      wrap.hidden = !custom;
      input.disabled = !custom;
      input.required = custom;
      if (custom) {
        sel.removeAttribute('name');
        input.setAttribute('name', 'chunk_size');
      } else {
        sel.setAttribute('name', 'chunk_size');
        input.removeAttribute('name');
      }
    };
    sel.addEventListener('change', sync);
    sync();
  })();

  // Plain single-confirm forms (exclude delete actions handled by file-list module).
  document.querySelectorAll('form[data-confirm]:not([action*="/files/delete"]):not([action*="/folders/delete"]):not([action$="/delete"])').forEach((form) => {
    let submitting = false;
    form.addEventListener('submit', async (event) => {
      if (submitting) return;
      if (form.dataset.confirmed === '1') {
        form.dataset.confirmed = '';
        return;
      }
      event.preventDefault();
      const message = form.getAttribute('data-confirm') || 'Are you sure?';
      const ok = await (window.gcsConfirm ? window.gcsConfirm({
        title: 'Confirm action',
        message,
        confirmText: 'Continue',
        cancelText: 'Cancel',
        danger: true,
      }) : Promise.resolve(window.confirm(message)));
      if (!ok) return;
      submitting = true;
      form.dataset.confirmed = '1';
      const btn = form.querySelector('button[type="submit"]');
      if (btn) btn.disabled = true;
      if (typeof form.requestSubmit === 'function') form.requestSubmit(btn || undefined);
      else form.submit();
    });
  });

  // Copy buttons with data-copy attribute
  const copyWithFallback = async (value, button) => {
    const original = button.textContent;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(value);
      } else {
        const ta = document.createElement('textarea');
        ta.value = value;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      button.textContent = 'Copied';
      window.setTimeout(() => { button.textContent = original; }, 1400);
    } catch (_) {
      button.textContent = 'Copy unavailable';
      window.setTimeout(() => { button.textContent = original; }, 1400);
    }
  };
  document.querySelectorAll('[data-copy]').forEach((button) => {
    button.addEventListener('click', async () => {
      const value = button.getAttribute('data-copy') || '';
      await copyWithFallback(value, button);
    });
  });
})();

// Shares management list (shares page)
(() => {
  const list = document.querySelector('[data-share-list]');
  const empty = document.querySelector('[data-share-empty]');
  const refreshButton = document.querySelector('[data-share-refresh]');
  if (!list || !empty) return;
  const responseError = async (response, fallback) => {
    try { const body = await response.json(); if (body && body.error) return body.error; } catch (_) { /* fallback */ }
    return fallback;
  };
  const formatDate = (value) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'unknown expiry' : date.toLocaleString();
  };
  const load = async () => {
    if (refreshButton) refreshButton.disabled = true;
    try {
      const response = await fetch('/api/shares', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(await responseError(response, 'Could not load public links.'));
      const shares = await response.json();
      list.replaceChildren();
      const activeShares = Array.isArray(shares) ? shares.filter((share) => share && share.active !== false) : [];
      if (activeShares.length === 0) {
        list.hidden = true; empty.hidden = false; return;
      }
      empty.hidden = true; list.hidden = false;
      activeShares.forEach((share) => {
        const row = document.createElement('article'); row.className = 'share-manager-row';
        const details = document.createElement('div'); details.className = 'share-manager-details';
        const title = document.createElement('strong'); title.textContent = `${share.kind === 'folder' ? 'Folder' : 'File'}: ${share.path || share.root_name || 'root'}`;
        const expiry = document.createElement('span'); expiry.className = 'muted'; expiry.textContent = `Active - expires ${formatDate(share.expires_at)}`;
        details.append(title, expiry); row.appendChild(details);
        const revoke = document.createElement('button'); revoke.type = 'button'; revoke.className = 'button button-danger'; revoke.textContent = 'Revoke';
        revoke.addEventListener('click', async () => {
          const ok = await (window.gcsConfirm ? window.gcsConfirm({
            title: 'Revoke share link',
            message: 'Revoke this public link? Anyone using it will lose access.',
            confirmText: 'Revoke',
            cancelText: 'Cancel',
            danger: true,
          }) : Promise.resolve(window.confirm('Revoke this public link? Anyone using it will lose access.')));
          if (!ok) return;
          if (revoke.dataset.busy === '1') return;
          revoke.dataset.busy = '1';
          revoke.disabled = true;
          const result = await fetch(`/api/shares/${encodeURIComponent(share.id)}`, { method: 'DELETE', credentials: 'same-origin', headers: { Accept: 'application/json' } });
          if (!result.ok) {
            revoke.disabled = false; delete revoke.dataset.busy;
            const msg = await responseError(result, 'Could not revoke the link.');
            if (typeof window.gcsToast === 'function') window.gcsToast(msg); else window.alert(msg);
            return;
          }
          if (typeof window.gcsToast === 'function') window.gcsToast('Share link revoked.');
          load();
        });
        row.appendChild(revoke);
        list.appendChild(row);
      });
    } catch (error) {
      list.replaceChildren(); list.hidden = false; empty.hidden = false;
      empty.textContent = error instanceof Error ? error.message : 'Could not load public links.';
    } finally { if (refreshButton) refreshButton.disabled = false; }
  };
  refreshButton?.addEventListener('click', load);
  window.addEventListener('gcs-shares-changed', load);
  load();
})();

// GitHub App installation status banner (settings)
(() => {
  const installStatus = document.querySelector('[data-app-install-status]');
  if (!installStatus) return;
  fetch('/api/github/app/status', { credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (!data || !data.organization) return;
      installStatus.classList.remove('hidden');
      if (data.installed) {
        installStatus.className = 'flash flash-success';
        installStatus.textContent = 'GitHub App installed in ' + data.organization + (data.team ? ' / ' + data.team : '') + ' - ready.';
        return;
      }
      installStatus.className = 'flash flash-warn';
      installStatus.textContent = '';
      const strong = document.createElement('strong');
      strong.textContent = 'GitHub App not installed in ' + (data.organization || 'unknown') + ' - admin rights required. ';
      installStatus.appendChild(strong);
      const link = document.createElement('a');
      link.href = data.install_url || 'https://github.com/apps/sparkyplunge/installations/new';
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = 'Install SparkyPlunge';
      installStatus.appendChild(link);
      const hint = document.createElement('span');
      hint.className = 'muted';
      hint.textContent = (data.message ? ' ' + data.message + ' ' : '') + '(after installing, refresh this page).';
      installStatus.appendChild(hint);
    })
    .catch(() => {});
})();
