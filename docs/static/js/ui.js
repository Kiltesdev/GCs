(() => {
  /* GCS — shared UI primitives (~200 LoC).
     Self-initialises only when its target DOM exists, so pages that don't use
     a feature load zero bytes for it. HTML-first: everything here is an
     enhancement over working server-rendered markup.
  */

  // ---------------------------------------------------------------- theme
  // theme.js (blocking in <head>) already applied the stored preference.
  // This only wires the click handler and keeps the three states in sync:
  // light -> dark -> follow system.
  const THEME_KEY = 'gcs-theme';
  const root = document.documentElement;
  const systemDark = () => window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const currentTheme = () => root.getAttribute('data-theme') || (systemDark() ? 'dark' : 'light');
  const readStored = () => { try { return localStorage.getItem(THEME_KEY); } catch (_) { return null; } };
  const writeStored = (v) => { try { if (v) localStorage.setItem(THEME_KEY, v); else localStorage.removeItem(THEME_KEY); } catch (_) { /* storage disabled */ } };

  const refreshToggle = (button) => {
    const now = currentTheme();
    button.setAttribute('aria-label', `Switch colour theme (now ${now})`);
    button.setAttribute('title', `Colour theme: ${now}. Click to change.`);
  };

  document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
    button.addEventListener('click', () => {
      const stored = readStored();
      let next;
      if (stored === 'light') next = 'dark';
      else if (stored === 'dark') next = null;
      else next = currentTheme() === 'dark' ? 'light' : 'dark';
      if (next) root.setAttribute('data-theme', next);
      else root.removeAttribute('data-theme');
      writeStored(next);
      refreshToggle(button);
    });
    refreshToggle(button);
  });

  // ---------------------------------------------------------------- flash dismiss
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-flash-dismiss]');
    if (!button) return;
    const flash = button.closest('.flash, .alert');
    if (flash) flash.remove();
  });

  // ---------------------------------------------------------------- generic dialog
  // Opens/closes a <dialog>, toggles inert on the page shell, manages focus.
  const dialogOpeners = new WeakMap();
  const openDialog = (dialog, opener) => {
    if (!dialog) return;
    dialogOpeners.set(dialog, opener || document.activeElement);
    const page = document.querySelector('.page-shell, body');
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', 'open');
    if (page) page.inert = true;
    const firstFocusable = dialog.querySelector('input, button, select, textarea, [href], [tabindex]:not([tabindex="-1"])');
    if (firstFocusable) window.setTimeout(() => { try { firstFocusable.focus(); } catch (_) {} }, 50);
  };
  const closeDialog = (dialog) => {
    if (!dialog) return;
    const page = document.querySelector('.page-shell, body');
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
    if (page) page.inert = false;
    const opener = dialogOpeners.get(dialog);
    if (opener && typeof opener.focus === 'function') {
      try { opener.focus(); } catch (_) {}
    }
  };

  document.querySelectorAll('[data-dialog-open]').forEach((button) => {
    const dialog = document.getElementById(button.getAttribute('data-dialog-open'));
    if (!dialog) return;
    button.addEventListener('click', () => openDialog(dialog, button));
  });

  document.querySelectorAll('[data-dialog-close]').forEach((button) => {
    const dialog = button.closest('dialog');
    if (!dialog) return;
    button.addEventListener('click', () => closeDialog(dialog));
  });

  document.addEventListener('click', (event) => {
    const dialog = event.target.closest('dialog[open], dialog:not([hidden])');
    if (!dialog) return;
    if (event.target === dialog) closeDialog(dialog);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const open = document.querySelector('dialog[open], dialog:not([hidden])');
    if (open) closeDialog(open);
  });

  // ---------------------------------------------------------------- toast
  // Lightweight confirmation toast for non-upload actions (rename saved,
  // settings updated, share revoked, etc.). Callers: other modules.
  // Styling lives in CSS (.gcs-toast, .gcs-toast.show).
  window.gcsToast = (message) => {
    let toast = document.querySelector('.gcs-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.className = 'gcs-toast';
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add('show');
    window.setTimeout(() => { toast.classList.remove('show'); }, 2500);
  };

  // ---------------------------------------------------------------- confirm/prompt dialogs (#168)
  window.gcsConfirm = (opts = {}) => {
    const dialog = document.getElementById('gcs-confirm-dialog');
    if (!dialog || typeof dialog.showModal !== 'function') {
      return Promise.resolve(window.confirm(opts.message || opts.title || 'Are you sure?'));
    }
    const titleEl = dialog.querySelector('[data-gcs-confirm-title]');
    const msgEl = dialog.querySelector('[data-gcs-confirm-message]');
    const okBtn = dialog.querySelector('[data-gcs-confirm-ok]');
    const cancelBtn = dialog.querySelector('[data-gcs-confirm-cancel]');
    if (titleEl) titleEl.textContent = opts.title || 'Confirm action';
    if (msgEl) msgEl.textContent = opts.message || '';
    if (okBtn) {
      okBtn.textContent = opts.confirmText || 'Confirm';
      okBtn.className = `button ${opts.danger === false ? 'button-primary' : 'button-danger'}`;
    }
    if (cancelBtn) cancelBtn.textContent = opts.cancelText || 'Cancel';
    return new Promise((resolve) => {
      let settled = false;
      const cleanup = () => {
        okBtn && okBtn.removeEventListener('click', onOk);
        cancelBtn && cancelBtn.removeEventListener('click', onCancel);
        dialog.removeEventListener('cancel', onCancelEvent);
        dialog.removeEventListener('close', onClose);
      };
      const finish = (value) => {
        if (settled) return;
        settled = true;
        cleanup();
        closeDialog(dialog);
        resolve(value);
      };
      const onOk = () => finish(true);
      const onCancel = () => finish(false);
      const onCancelEvent = (e) => { e.preventDefault(); finish(false); };
      const onClose = () => { if (!settled) finish(false); };
      okBtn && okBtn.addEventListener('click', onOk);
      cancelBtn && cancelBtn.addEventListener('click', onCancel);
      dialog.addEventListener('cancel', onCancelEvent);
      dialog.addEventListener('close', onClose);
      openDialog(dialog, document.activeElement);
      window.setTimeout(() => { try { (opts.danger === false ? okBtn : cancelBtn || okBtn)?.focus(); } catch (_) {} }, 50);
    });
  };

  window.gcsPrompt = (opts = {}) => {
    const dialog = document.getElementById('gcs-prompt-dialog');
    const form = dialog?.querySelector('[data-gcs-prompt-form]');
    const input = dialog?.querySelector('[data-gcs-prompt-input]');
    if (!dialog || !form || !input || typeof dialog.showModal !== 'function') {
      const val = window.prompt(opts.message || opts.title || 'Enter value', opts.value ?? '');
      return Promise.resolve(val);
    }
    const titleEl = dialog.querySelector('[data-gcs-prompt-title]');
    const msgEl = dialog.querySelector('[data-gcs-prompt-message]');
    const labelEl = dialog.querySelector('[data-gcs-prompt-label]');
    const okBtn = dialog.querySelector('[data-gcs-prompt-ok]');
    const cancelBtn = dialog.querySelector('[data-gcs-prompt-cancel]');
    if (titleEl) titleEl.textContent = opts.title || 'Enter value';
    if (msgEl) msgEl.textContent = opts.message || '';
    if (labelEl) labelEl.textContent = opts.label || 'Value';
    if (okBtn) okBtn.textContent = opts.confirmText || 'Continue';
    if (cancelBtn) cancelBtn.textContent = opts.cancelText || 'Cancel';
    input.value = opts.value ?? '';
    input.placeholder = opts.placeholder ?? '';
    input.required = !!opts.required;
    return new Promise((resolve) => {
      let settled = false;
      const cleanup = () => {
        form.removeEventListener('submit', onSubmit);
        cancelBtn && cancelBtn.removeEventListener('click', onCancel);
        dialog.removeEventListener('cancel', onCancelEvent);
        dialog.removeEventListener('close', onClose);
      };
      const finish = (value) => {
        if (settled) return;
        settled = true;
        cleanup();
        closeDialog(dialog);
        resolve(value);
      };
      const onSubmit = (e) => {
        e.preventDefault();
        const v = String(input.value ?? '');
        if (opts.required && !v.trim()) { try { input.focus(); } catch (_) {} return; }
        finish(v);
      };
      const onCancel = () => finish(null);
      const onCancelEvent = (e) => { e.preventDefault(); finish(null); };
      const onClose = () => { if (!settled) finish(null); };
      form.addEventListener('submit', onSubmit);
      cancelBtn && cancelBtn.addEventListener('click', onCancel);
      dialog.addEventListener('cancel', onCancelEvent);
      dialog.addEventListener('close', onClose);
      openDialog(dialog, document.activeElement);
      window.setTimeout(() => { try { input.focus(); input.select(); } catch (_) {} }, 50);
    });
  };
})();

/* GCS — motion & touch layer.
   Makes the filing cabinet react like a native app: ink ripples from the press
   point, a desk-lamp light that follows the cursor, magnetic and tilting
   controls, sliding nav highlights, a trailing cursor ring, long-press to
   select, swipe gestures, and view transitions between states and pages.
   Pure enhancement: it never touches data-* hooks, ids, names or form fields,
   every control works without it, and it backs off under reduced motion.
   Visuals live in site.css §18. */
(() => {
  const root = document.documentElement;
  const media = (q) => (window.matchMedia ? window.matchMedia(q) : { matches: false });
  const fine = media('(hover: hover) and (pointer: fine)');
  const still = media('(prefers-reduced-motion: reduce)');
  const phone = media('(max-width: 480px)');
  const calm = () => still.matches;
  const now = () => performance.now();
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const buzz = (ms) => { try { if (!calm() && navigator.vibrate) navigator.vibrate(ms); } catch (_) { /* unsupported */ } };
  const near = (el, sel) => (el && el.closest ? el.closest(sel) : null);
  const typingIn = (el) => !!near(el, 'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea, [contenteditable=""], [contenteditable="true"]');

  // Entrance motion was armed by theme.js before first paint.
  window.setTimeout(() => root.classList.remove('fx-enter'), 1600);

  // iOS Safari only paints :active once a touchstart listener exists.
  document.addEventListener('touchstart', () => {}, { passive: true });

  const INK = [
    '.button', '.file-action', '.row-menu-trigger', '.row-menu-item', '.side-nav a:not([aria-current="page"])', '.side-link',
    '.tab-bar a', '.view-toggle-btn', '.theme-toggle', '.nav-toggle', '.settings-nav a', '.header-link', '.folder-back-link',
    '.file-row', '.radio', '.toc-card a', '.password-toggle', '.flash-close', '.advanced-details summary', '.share-entry',
  ].join(', ');
  const LAMP = '.file-row, .card, .account-row, .share-manager-row, .radio, .auth-card, .no-linked-account-state, .empty-folders-state, .empty-folder-state';
  const MAGNET = '.button-primary, .theme-toggle, .nav-toggle, .file-folder-primary .button, .content-heading > .button';
  const TILT = '.file-list[data-view="grid"] > .file-row, .feature-card';
  const STICKY = '.theme-toggle, .nav-toggle, .row-menu-trigger, .view-toggle-btn, .flash-close, .password-toggle';
  const HOT = 'a, button, summary, label, select, [role="button"], [role="menuitem"], [data-file-row]';
  const ROW_CONTROLS = '.file-check, .file-actions, input, select, textarea, button';

  // ---------------------------------------------------------------- ink ripple
  const ink = (el, x, y, mode) => {
    if (!el || !el.isConnected) return;
    const r = el.getBoundingClientRect();
    const lx = clamp(x - r.left, 0, r.width);
    const ly = clamp(y - r.top, 0, r.height);
    const reach = Math.hypot(Math.max(lx, r.width - lx), Math.max(ly, r.height - ly));
    el.style.setProperty('--ink-x', `${lx.toFixed(1)}px`);
    el.style.setProperty('--ink-y', `${ly.toFixed(1)}px`);
    el.style.setProperty('--ink-max', `${Math.ceil(reach + 6)}px`);
    const next = mode === 'hold' ? 'ink-hold' : (el.classList.contains('ink-a') ? 'ink-b' : 'ink-a');
    el.classList.remove('ink-a', 'ink-b', 'ink-hold', 'ink-out');
    el.classList.add(next);
  };
  const inkOut = (el) => {
    if (!el) return;
    el.classList.remove('ink-hold');
    el.classList.add('ink-out');
  };

  // ---------------------------------------------------------------- press, long-press, selection mode
  let press = null; // the pointer currently pressing an ink target
  let held = null; // { row, until }: swallow the click that follows a long-press
  let lastPointer = 'mouse';

  const toggleRow = (row) => {
    const box = row.querySelector('[data-file-select]');
    if (!box) return false;
    box.checked = !box.checked;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  };
  const pick = (row) => {
    row.classList.remove('is-picked');
    void row.offsetWidth;
    row.classList.add('is-picked');
  };
  const fireHold = () => {
    if (!press || !press.row || press.fired) return;
    press.fired = true;
    const row = press.row;
    if (!toggleRow(row)) {
      const trigger = row.querySelector('[data-row-menu-toggle]');
      if (trigger) trigger.click(); // folders have no checkbox: long-press opens their menu
    }
    held = { row, until: now() + 1200 };
    buzz(12);
    pick(row);
    inkOut(row);
  };
  const startPress = () => {
    if (!press || press.started) return;
    press.started = true;
    press.el.classList.add('is-pressed');
    if (press.row) {
      ink(press.el, press.x, press.y, 'hold');
      press.holdTimer = window.setTimeout(fireHold, 430);
    } else {
      ink(press.el, press.x, press.y);
    }
  };
  const endPress = (cancelled) => {
    if (!press) return;
    const p = press;
    press = null;
    window.clearTimeout(p.timer);
    window.clearTimeout(p.holdTimer);
    if (!p.started && !cancelled) {
      // A quick tap released before the intent delay still gets its ripple.
      p.el.classList.add('is-pressed');
      ink(p.el, p.x, p.y);
    } else if (p.row && p.started && !p.fired) {
      inkOut(p.el);
    }
    if (p.restoreDrag) p.row.setAttribute('draggable', 'true');
    window.setTimeout(() => p.el.classList.remove('is-pressed'), p.type === 'mouse' ? 0 : 110);
  };

  document.addEventListener('pointerdown', (e) => {
    lastPointer = e.pointerType || 'mouse';
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (press) endPress(true);
    const el = near(e.target, INK);
    if (!el || el.matches(':disabled, [aria-disabled="true"]')) return;
    const touchy = e.pointerType !== 'mouse';
    const row = touchy && el.matches('.file-row') && !near(e.target, ROW_CONTROLS) ? el : null;
    press = { el, row, id: e.pointerId, x: e.clientX, y: e.clientY, type: e.pointerType, started: false, fired: false };
    // A touch hold on a draggable row must select it, not start a native drag.
    if (row && row.getAttribute('draggable') === 'true') { row.setAttribute('draggable', 'false'); press.restoreDrag = true; }
    if (touchy) press.timer = window.setTimeout(startPress, 60); // wait for scroll intent
    else startPress();
  }, { passive: true });
  document.addEventListener('pointermove', (e) => {
    if (!press || e.pointerId !== press.id || press.type === 'mouse') return;
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) endPress(true);
  }, { passive: true });
  document.addEventListener('pointerup', (e) => { if (press && e.pointerId === press.id) endPress(false); }, { passive: true });
  document.addEventListener('pointercancel', (e) => { if (press && e.pointerId === press.id) endPress(true); }, { passive: true });

  window.addEventListener('contextmenu', (e) => {
    const holding = press && press.row && press.type !== 'mouse';
    const justHeld = held && now() < held.until && held.row.contains(e.target);
    if (holding || justHeld) e.preventDefault();
  }, true);

  window.addEventListener('click', (e) => {
    if (held) {
      const h = held;
      held = null;
      if (now() < h.until && h.row.contains(e.target)) { e.preventDefault(); e.stopPropagation(); return; }
    }
    // Touch selection mode: once something is selected, taps select instead of opening.
    if (lastPointer === 'mouse' || !e.isTrusted) return;
    const row = near(e.target, '[data-file-row]');
    if (!row || near(e.target, ROW_CONTROLS) || near(e.target, '.file-action')) return;
    if (!row.querySelector('[data-file-select]') || !document.querySelector('[data-file-select]:checked')) return;
    e.preventDefault();
    e.stopPropagation();
    toggleRow(row);
    pick(row);
    buzz(6);
  }, true);

  // ---------------------------------------------------------------- cursor ring
  const ring = (() => {
    let el = null;
    let x = 0; let y = 0; let w = 26; let h = 26;
    let tx = 0; let ty = 0; let tw = 26; let th = 26;
    let running = false;
    const step = () => {
      x += (tx - x) * 0.26; y += (ty - y) * 0.26;
      w += (tw - w) * 0.3; h += (th - h) * 0.3;
      el.style.translate = `${(x - w / 2).toFixed(1)}px ${(y - h / 2).toFixed(1)}px`;
      el.style.width = `${w.toFixed(1)}px`;
      el.style.height = `${h.toFixed(1)}px`;
      if (Math.abs(tx - x) + Math.abs(ty - y) + Math.abs(tw - w) + Math.abs(th - h) > 0.4) window.requestAnimationFrame(step);
      else running = false;
    };
    return {
      move(px, py, t) {
        if (!fine.matches || calm() || !document.body) return;
        if (!el) {
          el = document.createElement('div');
          el.className = 'cursor-ring';
          el.setAttribute('aria-hidden', 'true');
          document.body.appendChild(el);
          x = tx = px; y = ty = py;
        }
        const sticky = near(t, STICKY);
        const hot = near(t, HOT);
        if (sticky && sticky.offsetParent !== null) {
          const r = sticky.getBoundingClientRect();
          tx = r.left + r.width / 2; ty = r.top + r.height / 2; tw = r.width + 10; th = r.height + 10;
          const radius = parseFloat(window.getComputedStyle(sticky).borderTopLeftRadius) || 6;
          el.style.borderRadius = `${Math.min(radius + 5, 24)}px`;
        } else {
          tx = px; ty = py; tw = th = hot ? 40 : 26;
          el.style.borderRadius = '';
        }
        el.classList.toggle('is-stuck', !!sticky);
        el.classList.toggle('is-hot', !!hot && !sticky);
        el.classList.toggle('is-field', typingIn(t));
        el.classList.add('is-on');
        if (!running) { running = true; window.requestAnimationFrame(step); }
      },
      down(on) { if (el) el.classList.toggle('is-down', on); },
      hide() { if (el) el.classList.remove('is-on'); },
    };
  })();

  // ---------------------------------------------------------------- lamp, magnet, tilt, parallax (one frame per move)
  const hero = document.querySelector('.hero-section');
  let lastMove = null;
  let frameReq = 0;
  let lit = new Set();
  let magnetEl = null;
  let tiltEl = null;
  const resetMagnet = () => {
    if (!magnetEl) return;
    magnetEl.style.setProperty('--mag-x', '0px');
    magnetEl.style.setProperty('--mag-y', '0px');
    magnetEl = null;
  };
  const resetTilt = () => {
    if (!tiltEl) return;
    tiltEl.classList.remove('is-tilting');
    tiltEl.style.setProperty('--tilt-x', '0deg');
    tiltEl.style.setProperty('--tilt-y', '0deg');
    tiltEl = null;
  };
  const settle = () => {
    lit.forEach((el) => el.classList.remove('is-lit'));
    lit = new Set();
    resetMagnet();
    resetTilt();
    if (hero) { hero.style.setProperty('--hx', '0'); hero.style.setProperty('--hy', '0'); }
    ring.hide();
  };
  const frame = () => {
    frameReq = 0;
    if (!lastMove) return;
    const { x, y } = lastMove;
    const t = document.elementFromPoint(x, y);
    const next = new Set();
    let s = near(t, LAMP);
    while (s) {
      const r = s.getBoundingClientRect();
      s.style.setProperty('--px', `${(x - r.left).toFixed(1)}px`);
      s.style.setProperty('--py', `${(y - r.top).toFixed(1)}px`);
      next.add(s);
      s = s.parentElement ? s.parentElement.closest(LAMP) : null;
    }
    lit.forEach((el) => { if (!next.has(el)) el.classList.remove('is-lit'); });
    next.forEach((el) => el.classList.add('is-lit'));
    lit = next;
    if (!calm()) {
      const m = near(t, MAGNET);
      if (m !== magnetEl) resetMagnet();
      if (m && !m.matches(':disabled')) {
        magnetEl = m;
        const r = m.getBoundingClientRect();
        m.style.setProperty('--mag-x', `${clamp((x - (r.left + r.width / 2)) * 0.22, -6, 6).toFixed(2)}px`);
        m.style.setProperty('--mag-y', `${clamp((y - (r.top + r.height / 2)) * 0.3, -4, 4).toFixed(2)}px`);
      }
      const c = near(t, TILT);
      if (c !== tiltEl) resetTilt();
      if (c) {
        tiltEl = c;
        c.classList.add('is-tilting');
        const r = c.getBoundingClientRect();
        const px = (x - r.left) / r.width - 0.5;
        const py = (y - r.top) / r.height - 0.5;
        c.style.setProperty('--tilt-x', `${(-py * 7).toFixed(2)}deg`);
        c.style.setProperty('--tilt-y', `${(px * 9).toFixed(2)}deg`);
      }
      if (hero) {
        const r = hero.getBoundingClientRect();
        const inside = y >= r.top && y <= r.bottom;
        hero.style.setProperty('--hx', inside ? clamp((x - (r.left + r.width / 2)) / (r.width / 2), -1, 1).toFixed(3) : '0');
        hero.style.setProperty('--hy', inside ? clamp((y - (r.top + r.height / 2)) / (r.height / 2), -1, 1).toFixed(3) : '0');
      }
    }
    ring.move(x, y, t);
  };
  const schedule = () => { if (!frameReq) frameReq = window.requestAnimationFrame(frame); };
  document.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    lastMove = { x: e.clientX, y: e.clientY };
    schedule();
  }, { passive: true });
  window.addEventListener('scroll', () => { if (lastMove) schedule(); }, { passive: true });
  document.addEventListener('pointerout', (e) => {
    if (e.relatedTarget || e.pointerType === 'touch') return;
    lastMove = null;
    settle();
  });
  document.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') ring.down(true); }, { passive: true });
  document.addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse') ring.down(false); }, { passive: true });
  window.addEventListener('blur', settle);

  // ---------------------------------------------------------------- gliders
  const glider = (box, { follow = true, home = () => null } = {}) => {
    if (!box || box.querySelector(':scope > .glider')) return null;
    const g = document.createElement('span');
    g.className = 'glider';
    g.setAttribute('aria-hidden', 'true');
    box.insertBefore(g, box.firstChild);
    box.classList.add('has-glider');
    let fresh = true;
    const place = (item) => {
      if (!item || item.offsetParent === null) { g.classList.remove('is-on'); return; }
      g.style.setProperty('--g-x', `${item.offsetLeft}px`);
      g.style.setProperty('--g-y', `${item.offsetTop}px`);
      g.style.setProperty('--g-w', `${item.offsetWidth}px`);
      g.style.setProperty('--g-h', `${item.offsetHeight}px`);
      if (fresh) {
        g.classList.add('no-anim');
        void g.offsetWidth;
        window.requestAnimationFrame(() => g.classList.remove('no-anim'));
        fresh = false;
      }
      g.classList.add('is-on');
    };
    const rest = () => place(home());
    if (follow) {
      box.addEventListener('pointerover', (e) => { const a = near(e.target, 'a, button'); if (a && box.contains(a)) place(a); });
      box.addEventListener('pointerleave', rest);
      box.addEventListener('focusin', (e) => { const a = near(e.target, 'a, button'); if (a) place(a); });
      box.addEventListener('focusout', () => window.setTimeout(() => { if (!box.contains(document.activeElement)) rest(); }, 0));
    }
    window.addEventListener('resize', () => { fresh = true; rest(); });
    window.requestAnimationFrame(rest);
    return { rest, box };
  };
  const watch = (g, filter) => {
    if (!g || !window.MutationObserver) return;
    new MutationObserver(() => { if (!g.box.matches(':hover')) g.rest(); })
      .observe(g.box, { subtree: true, attributes: true, attributeFilter: filter });
  };
  glider(document.querySelector('.side-nav'));
  const settingsNav = document.querySelector('.settings-nav');
  watch(glider(settingsNav, { home: () => settingsNav.querySelector('a[aria-current="true"]') }), ['aria-current']);
  document.querySelectorAll('.view-toggle').forEach((box) => {
    watch(glider(box, { follow: false, home: () => box.querySelector('[aria-pressed="true"]') }), ['aria-pressed', 'hidden']);
  });

  // ---------------------------------------------------------------- drag gestures
  const drag = (el, { axis = 'x', canStart = () => true, move, end }) => {
    let s = null;
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (!canStart(e)) return;
      s = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false, d: 0, v: 0, t: now() };
    });
    el.addEventListener('pointermove', (e) => {
      if (!s || e.pointerId !== s.id) return;
      const dx = e.clientX - s.x;
      const dy = e.clientY - s.y;
      const main = axis === 'x' ? dx : dy;
      const cross = axis === 'x' ? dy : dx;
      if (!s.on) {
        if (Math.abs(main) < 8) return;
        if (Math.abs(cross) > Math.abs(main)) { s = null; return; }
        s.on = true;
        el.classList.add('fx-dragging');
        try { el.setPointerCapture(e.pointerId); } catch (_) { /* already released */ }
        if (press && press.id === e.pointerId) endPress(true);
      }
      const t = now();
      s.v = s.v * 0.4 + ((main - s.d) / Math.max(1, t - s.t)) * 0.6;
      s.d = main;
      s.t = t;
      move(main);
    });
    // Own the gesture along our axis: cancelling those touchmoves stops the browser
    // from starting a scroll + fling, whose cancel would eat the user's next tap.
    el.addEventListener('touchmove', (e) => {
      if (!s || !e.cancelable || !e.touches[0]) return;
      const dx = e.touches[0].clientX - s.x;
      const dy = e.touches[0].clientY - s.y;
      const main = Math.abs(axis === 'x' ? dx : dy);
      const cross = Math.abs(axis === 'x' ? dy : dx);
      if (s.on || (main > 2 && main >= cross)) e.preventDefault();
    }, { passive: false });
    let swallowUntil = 0;
    const stop = (e) => {
      if (!s || e.pointerId !== s.id) return;
      const was = s;
      s = null;
      if (!was.on) return;
      el.classList.remove('fx-dragging');
      swallowUntil = now() + 400; // a drag is not a tap on whatever sat under the finger
      end(was.d, was.v);
    };
    el.addEventListener('pointerup', stop);
    el.addEventListener('pointercancel', stop);
    el.addEventListener('click', (e) => {
      if (e.isTrusted && now() < swallowUntil) { swallowUntil = 0; e.preventDefault(); e.stopPropagation(); }
    }, true);
  };
  const springBack = (el, props) => {
    el.style.transition = props.map((p) => `${p} 320ms cubic-bezier(0.34, 1.4, 0.64, 1)`).join(', ');
    props.forEach((p) => { el.style[p] = ''; });
    window.setTimeout(() => { el.style.transition = ''; }, 340);
  };

  // Drawer: swipe left to close.
  const sidebar = document.querySelector('[data-sidebar]');
  const navToggle = document.querySelector('[data-nav-toggle]');
  if (sidebar && navToggle) {
    drag(sidebar, {
      axis: 'x',
      canStart: () => document.body.classList.contains('nav-open'),
      move: (dx) => { sidebar.style.translate = `${dx < 0 ? dx : dx * 0.15}px 0`; },
      end: (dx, v) => {
        if (dx < -70 || v < -0.5) {
          buzz(6);
          navToggle.click();
          window.setTimeout(() => { sidebar.style.translate = ''; }, 380);
        } else {
          sidebar.style.translate = '';
        }
      },
    });
  }

  // Bottom sheets: drag the handle or heading down to dismiss (phones).
  const CANCEL = '[data-create-folder-cancel], [data-gcs-confirm-cancel], [data-gcs-prompt-cancel], [data-dialog-close]';
  document.querySelectorAll('dialog.dialog-base').forEach((dialog) => {
    const cancel = dialog.querySelector(CANCEL);
    const form = dialog.querySelector('.dialog-form');
    if (!cancel || !form) return;
    const handle = document.createElement('div');
    handle.className = 'sheet-handle';
    handle.setAttribute('aria-hidden', 'true');
    form.insertBefore(handle, form.firstChild);
    dialog.classList.add('has-handle');
    drag(dialog, {
      axis: 'y',
      canStart: (e) => phone.matches && !!near(e.target, '.sheet-handle, .dialog-heading'),
      move: (dy) => { dialog.style.translate = `0 ${(dy > 0 ? dy : dy * 0.2).toFixed(1)}px`; },
      end: (dy, v) => {
        if (dy > 110 || v > 0.65) {
          buzz(8);
          dialog.style.transition = 'translate 200ms cubic-bezier(0.4, 0, 1, 1)';
          dialog.style.translate = '0 110%';
          window.setTimeout(() => { cancel.click(); dialog.style.transition = ''; dialog.style.translate = ''; }, 190);
        } else {
          springBack(dialog, ['translate']);
        }
      },
    });
  });

  // Toasts: swipe sideways to dismiss; success toasts also leave on their own.
  document.querySelectorAll('body > .flash').forEach((toast) => {
    const dismiss = () => {
      const close = toast.querySelector('[data-flash-dismiss]');
      if (close) close.click(); else toast.remove();
    };
    drag(toast, {
      axis: 'x',
      move: (dx) => { toast.style.translate = `${dx}px 0`; toast.style.opacity = String(clamp(1 - Math.abs(dx) / 260, 0.2, 1)); },
      end: (dx, v) => {
        if (Math.abs(dx) > 90 || Math.abs(v) > 0.6) {
          toast.style.transition = 'translate 200ms ease-in, opacity 200ms ease-in';
          toast.style.translate = `${dx > 0 ? 110 : -110}vw 0`;
          toast.style.opacity = '0';
          window.setTimeout(dismiss, 200);
        } else {
          springBack(toast, ['translate', 'opacity']);
        }
      },
    });
    if (toast.classList.contains('flash-success')) {
      const leave = () => { toast.classList.add('is-leaving'); window.setTimeout(dismiss, 220); };
      let timer = window.setTimeout(leave, 6000);
      toast.addEventListener('pointerenter', () => window.clearTimeout(timer));
      toast.addEventListener('pointerleave', () => { timer = window.setTimeout(leave, 2500); });
    }
  });

  // ---------------------------------------------------------------- view transitions (same page)
  const canMorph = () => typeof document.startViewTransition === 'function' && !calm();
  const nameRows = (list) => {
    const rows = Array.from(list.querySelectorAll('[data-file-row]')).filter((r) => r.offsetParent !== null).slice(0, 80);
    rows.forEach((r, i) => r.style.setProperty('view-transition-name', `fx-row-${i}`));
    return rows;
  };
  const morph = (update) => {
    const list = document.querySelector('[data-file-list]');
    if (!list) { update(); return; }
    const rows = nameRows(list);
    root.classList.add('vt-morph');
    const vt = document.startViewTransition(update);
    vt.finished.finally(() => {
      rows.forEach((r) => r.style.removeProperty('view-transition-name'));
      root.classList.remove('vt-morph');
    });
  };
  let internal = false;
  const replay = (fn) => { internal = true; try { fn(); } finally { internal = false; } };

  window.addEventListener('click', (e) => {
    if (internal) return;
    // Theme: the new palette sweeps out from the toggle as a circle.
    const themeBtn = near(e.target, '[data-theme-toggle]');
    if (themeBtn && canMorph()) {
      e.stopImmediatePropagation();
      const r = themeBtn.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const radius = Math.hypot(Math.max(cx, window.innerWidth - cx), Math.max(cy, window.innerHeight - cy));
      root.classList.add('vt-theme');
      const vt = document.startViewTransition(() => replay(() => themeBtn.click()));
      vt.ready.then(() => {
        root.animate(
          { clipPath: [`circle(0px at ${cx}px ${cy}px)`, `circle(${radius}px at ${cx}px ${cy}px)`] },
          { duration: 560, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', pseudoElement: '::view-transition-new(root)' },
        );
      }).catch(() => {});
      vt.finished.finally(() => root.classList.remove('vt-theme'));
      return;
    }
    // List <-> grid: every row morphs into its card.
    const viewBtn = near(e.target, '[data-view-toggle]');
    if (viewBtn && canMorph() && viewBtn.getAttribute('aria-pressed') !== 'true') {
      e.stopImmediatePropagation();
      buzz(5);
      morph(() => replay(() => viewBtn.click()));
    }
  }, true);

  // Sorting: rows glide to their new places.
  window.addEventListener('change', (e) => {
    if (internal || !canMorph() || !(e.target instanceof Element) || !e.target.matches('[data-sort]')) return;
    e.stopImmediatePropagation();
    const sel = e.target;
    morph(() => replay(() => sel.dispatchEvent(new Event('change', { bubbles: true }))));
  }, true);

  // ---------------------------------------------------------------- feedback & keyboard
  // Submit buttons show a spinner while the server works (skipped when JS handles the form).
  document.addEventListener('submit', (e) => {
    const form = e.target;
    if (!(form instanceof HTMLFormElement) || (form.getAttribute('method') || '').toLowerCase() === 'dialog') return;
    const submitter = e.submitter && e.submitter.matches('.button') ? e.submitter : form.querySelector('.button[type="submit"]');
    window.setTimeout(() => {
      if (e.defaultPrevented || !submitter || !submitter.isConnected) return;
      submitter.classList.add('is-busy');
      submitter.setAttribute('aria-busy', 'true');
    }, 0);
  });
  window.addEventListener('pageshow', () => {
    document.querySelectorAll('.is-busy').forEach((b) => { b.classList.remove('is-busy'); b.removeAttribute('aria-busy'); });
  });

  // The header lifts once the sheet scrolls under it.
  let scrolled = null;
  const onScroll = () => {
    const s = window.scrollY > 4;
    if (s !== scrolled && document.body) { scrolled = s; document.body.classList.toggle('is-scrolled', s); }
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // "/" jumps to the filter; Esc clears it; arrow keys walk the rows.
  if (fine.matches) {
    document.querySelectorAll('.search-field').forEach((field) => {
      if (field.querySelector('.search-kbd')) return;
      const k = document.createElement('kbd');
      k.className = 'search-kbd';
      k.textContent = '/';
      k.setAttribute('aria-hidden', 'true');
      field.appendChild(k);
      field.classList.add('has-kbd');
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.target;
    if (e.key === '/' && !typingIn(t) && !near(t, 'select') && !document.querySelector('dialog[open]')) {
      const search = document.querySelector('[data-file-search]');
      if (search && search.offsetParent !== null) { e.preventDefault(); search.focus(); search.select(); }
      return;
    }
    if (e.key === 'Escape' && t instanceof HTMLInputElement && t.matches('[data-file-search]') && t.value) {
      e.preventDefault();
      t.value = '';
      t.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && near(t, '[data-file-list]') && !near(t, '[data-row-menu-panel]') && !typingIn(t)) {
      const list = near(t, '[data-file-list]');
      const rows = Array.from(list.querySelectorAll('[data-file-row]')).filter((r) => r.offsetParent !== null);
      const i = rows.indexOf(near(t, '[data-file-row]'));
      const target = rows[clamp(i + (e.key === 'ArrowDown' ? 1 : -1), 0, rows.length - 1)];
      const link = target && target.querySelector('.file-name');
      if (link) { e.preventDefault(); link.focus(); link.scrollIntoView({ block: 'nearest' }); }
    }
  });
})();

/* GCS — scroll reveals.
   Blocks marked [data-reveal] rise in as they enter the viewport. theme.js arms
   this before first paint (html.reveal-ready); without it everything is visible. */
(() => {
  const items = document.querySelectorAll('[data-reveal]');
  if (!items.length) return;
  const show = (el) => el.classList.add('is-in');
  if (!document.documentElement.classList.contains('reveal-ready') || !('IntersectionObserver' in window)) {
    items.forEach(show);
    return;
  }
  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      show(entry.target);
      io.unobserve(entry.target);
    });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.06 });
  items.forEach((el) => io.observe(el));
})();

/* GCS — the signature thread.
   One continuous yellow line drawn through the page as you scroll. It starts as
   the underline of the highlighted word ([data-thread-start]), weaves down the
   empty side of each section ([data-thread-lane="left|right"], measured from its
   [data-thread-body]), crosses the page only in the whitespace between sections,
   and ends by circling the final call to action ([data-thread-end]).
   The path is generated from the real layout, so it adapts to any content height
   and viewport, and is rebuilt when the layout or fonts change. Drawing progress
   is tied to scroll position (scrolling up retracts it); a refresh mid-page lands
   on the right length. Reduced motion shows the whole line, static. */
(() => {
  const host = document.querySelector('[data-thread]');
  if (!host || !document.createElementNS) return;
  const NS = 'http://www.w3.org/2000/svg';
  const reduced = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'thread');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('class', 'thread-path');
  const dot = document.createElementNS(NS, 'circle');
  dot.setAttribute('class', 'thread-dot is-off');
  dot.setAttribute('r', '6');
  svg.append(path, dot);
  host.insertBefore(svg, host.firstChild);

  // Layout box relative to the host. Offsets ignore transforms, so reveal motion can't skew the line.
  const box = (el) => {
    let x = 0;
    let y = 0;
    let n = el;
    while (n && n !== host) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
    return n === host ? { x, y, w: el.offsetWidth, h: el.offsetHeight } : null;
  };
  const f = (v) => v.toFixed(1);

  let length = 0;
  let ys = null; // running max of y along the path, sampled evenly by length
  let hostTop = 0;
  let shown = 0;
  let target = 0;
  let raf = 0;
  let intro = true;
  let floor = 0; // length of the opening underline

  const build = () => {
    const W = host.clientWidth;
    const H = host.offsetHeight;
    if (!W || !H) return false;
    const small = W < 720;
    const edge = small ? 9 : 22;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    dot.setAttribute('r', small ? '4.5' : '6.5');

    // Lanes: the free band beside each section's content.
    const lanes = [];
    host.querySelectorAll('[data-thread-lane]').forEach((sec) => {
      if (sec.offsetParent === null) return;
      const b = box(sec.querySelector('[data-thread-body]') || sec);
      if (!b || !b.h) return;
      const left = sec.getAttribute('data-thread-lane') === 'left';
      const lo = left ? edge : b.x + b.w + 28;
      const hi = left ? b.x - 28 : W - edge;
      const room = hi - lo;
      let x;
      let amp = 0;
      if (room >= 28) {
        const reach = Math.min(room / 2, 150); // stay close to the content it accompanies
        x = left ? hi - reach : lo + reach;
        amp = Math.max(0, Math.min(small ? 5 : 42, room / 2 - 10));
      } else {
        x = left ? edge : W - edge;
      }
      lanes.push({ x, amp, top: b.y, bottom: b.y + b.h });
    });
    if (!lanes.length) return false;

    // A gentle wave down a lane: vertical tangents at every joint keep it smooth.
    const wave = (lane, from, to) => {
      const span = to - from;
      if (span < 2) return '';
      const n = Math.max(1, Math.round(span / (small ? 240 : 330)));
      let out = '';
      let prev = 0;
      for (let k = 1; k <= n; k++) {
        const y0 = from + (span * (k - 1)) / n;
        const y1 = from + (span * k) / n;
        const a = k === n ? 0 : (k % 2 ? lane.amp : -lane.amp);
        const h = (y1 - y0) / 2;
        out += ` C ${f(lane.x + prev)} ${f(y0 + h)} ${f(lane.x + a)} ${f(y1 - h)} ${f(lane.x + a)} ${f(y1)}`;
        prev = a;
      }
      return out;
    };
    // An S-curve from one lane to the next, through the gap between sections.
    const cross = (x0, y0, x1, y1) => {
      const g = Math.max(48, y1 - y0);
      const k = g * 0.56;
      return ` C ${f(x0)} ${f(y0 + k)} ${f(x1)} ${f(y0 + g - k)} ${f(x1)} ${f(y0 + g)}`;
    };

    let d = '';
    let px;
    let py;
    const start = host.querySelector('[data-thread-start]');
    const s = start && start.offsetParent !== null ? box(start) : null;
    const first = lanes[0];
    if (s) {
      // Begin as the underline of the highlighted word, then sweep out toward the first lane.
      const uy = s.y + s.h * 0.92;
      const x0 = s.x - s.h * 0.03;
      const x1 = s.x + s.w + s.h * 0.1;
      d = `M ${f(x0)} ${f(uy + s.h * 0.02)} C ${f(x0 + s.w * 0.3)} ${f(uy + s.h * 0.07)} ${f(x0 + s.w * 0.72)} ${f(uy - s.h * 0.03)} ${f(x1)} ${f(uy)}`;
      const ty = Math.max(first.top, uy + 60);
      d += ` C ${f(x1 + (first.x - x1) * 0.8)} ${f(uy)} ${f(first.x)} ${f(uy + (ty - uy) * 0.25)} ${f(first.x)} ${f(ty)}`;
      px = first.x;
      py = ty;
    } else {
      px = first.x;
      py = Math.max(0, first.top - 40);
      d = `M ${f(px)} ${f(py)}`;
    }

    const end = host.querySelector('[data-thread-end]');
    const e = end && end.offsetParent !== null ? box(end) : null;
    lanes.forEach((lane, i) => {
      if (i > 0) {
        const ny = Math.max(lane.top, py + 48);
        d += cross(px, py, lane.x, ny);
        px = lane.x;
        py = ny;
      }
      const last = i === lanes.length - 1;
      // The last lane stops above the closing button so the line can circle it.
      const stop = last && e ? Math.max(py, e.y - (small ? 28 : 56)) : Math.max(py, lane.bottom);
      d += wave(lane, py, stop);
      py = stop;
    });

    if (e) {
      // The finale: a hand-drawn loop around the call to action, overshooting its own start.
      const rx = e.w / 2 + (small ? 12 : 28);
      const ry = e.h / 2 + (small ? 13 : 22);
      const ox = e.x + e.w / 2;
      const oy = e.y + e.h / 2;
      const L = ox - rx;
      const k = 0.5523;
      d += cross(px, py, L, oy);
      d += ` C ${f(L)} ${f(oy + k * ry)} ${f(ox - k * rx)} ${f(oy + ry)} ${f(ox)} ${f(oy + ry)}`;
      d += ` C ${f(ox + k * rx)} ${f(oy + ry)} ${f(ox + rx)} ${f(oy + k * ry)} ${f(ox + rx)} ${f(oy)}`;
      d += ` C ${f(ox + rx)} ${f(oy - k * ry)} ${f(ox + k * rx)} ${f(oy - ry)} ${f(ox)} ${f(oy - ry)}`;
      d += ` C ${f(ox - k * rx * 1.08)} ${f(oy - ry)} ${f(L - rx * 0.07)} ${f(oy - k * ry * 0.85)} ${f(L - rx * 0.015)} ${f(oy + ry * 0.24)}`;
    } else {
      // No call to action: finish with a small inward curl.
      const dir = px < W / 2 ? 1 : -1;
      d += ` C ${f(px)} ${f(py + 60)} ${f(px + dir * 50)} ${f(py + 90)} ${f(px + dir * 90)} ${f(py + 70)}`;
    }

    path.setAttribute('d', d);
    length = path.getTotalLength();
    // The opening underline is always drawn, even before the reader scrolls.
    floor = 0;
    if (s) {
      const probe = document.createElementNS(NS, 'path');
      probe.setAttribute('d', d.slice(0, d.indexOf(' C ', d.indexOf(' C ') + 3)));
      svg.appendChild(probe);
      floor = probe.getTotalLength();
      probe.remove();
    }
    path.style.strokeDasharray = `${f(length)} ${f(length)}`;
    const n = Math.min(1600, Math.max(80, Math.ceil(length / 7)));
    ys = new Float32Array(n + 1);
    let maxY = -Infinity;
    for (let i = 0; i <= n; i++) {
      maxY = Math.max(maxY, path.getPointAtLength((length * i) / n).y);
      ys[i] = maxY;
    }
    hostTop = host.getBoundingClientRect().top + window.scrollY;
    host.classList.add('is-threaded');
    return true;
  };

  // How much of the line is drawn: up to where the path first reaches the reading position.
  const lengthAt = (y) => {
    if (!ys) return 0;
    const n = ys.length - 1;
    if (y <= ys[0]) return 0;
    if (y >= ys[n]) return length;
    let lo = 1;
    let hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ys[mid] < y) lo = mid + 1; else hi = mid;
    }
    const t = (y - ys[lo - 1]) / Math.max(1e-6, ys[lo] - ys[lo - 1]);
    return length * ((lo - 1 + t) / n);
  };
  const goal = () => {
    const bottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
    return bottom ? length : Math.max(floor, lengthAt(window.scrollY + window.innerHeight * 0.62 - hostTop));
  };
  const paint = (len) => {
    path.style.strokeDashoffset = f(Math.max(0, length - len));
    if (len < 1) { dot.classList.add('is-off'); return; }
    const p = path.getPointAtLength(len);
    dot.setAttribute('cx', f(p.x));
    dot.setAttribute('cy', f(p.y));
    dot.classList.remove('is-off');
  };
  const tick = () => {
    raf = 0;
    const diff = target - shown;
    shown = Math.abs(diff) < 0.75 ? target : shown + diff * (intro ? 0.07 : 0.16);
    paint(shown);
    if (shown !== target) raf = window.requestAnimationFrame(tick);
    else intro = false;
  };
  const update = () => {
    if (!length) return;
    if (reduced.matches) { target = shown = length; paint(length); return; }
    target = goal();
    if (!raf) raf = window.requestAnimationFrame(tick);
  };
  const rebuild = () => {
    if (!build()) return;
    if (reduced.matches) { target = shown = length; paint(length); return; }
    if (intro && window.scrollY < 40) { update(); return; } // first draw eases in from the start
    intro = false; // opened or refreshed mid-page: appear already drawn to here
    target = shown = goal(); // layout changed: jump straight to the right place
    paint(shown);
  };

  let pending = 0;
  const schedule = () => {
    if (pending) return;
    pending = window.requestAnimationFrame(() => { pending = 0; rebuild(); });
  };
  rebuild();
  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', () => { hostTop = host.getBoundingClientRect().top + window.scrollY; update(); });
  window.addEventListener('load', schedule);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule);
  if ('ResizeObserver' in window) new ResizeObserver(schedule).observe(host);
  if (reduced.addEventListener) reduced.addEventListener('change', schedule);
})();
