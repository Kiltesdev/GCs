/* GCS — settings enhancements.
   Copy-to-clipboard buttons ([data-copy-target]) are registered
   unconditionally: they serve WebDAV as well as S3, and previously sat
   behind the S3 early-return, leaving WebDAV's Copy button dead whenever
   S3 was disabled. The S3 key management below only initialises when
   [data-s3-settings] exists. */

(() => {
  // Copy buttons (all settings sections).
  document.querySelectorAll('[data-copy-target]').forEach((button) => {
    button.addEventListener('click', async () => {
      const target = document.getElementById(button.getAttribute('data-copy-target') || '');
      if (!target) return;
      const original = button.textContent;
      const value = target.value || target.textContent || '';
      try {
        if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(value);
        else {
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
    });
  });

  const settings = document.querySelector('[data-s3-settings]');
  if (!settings) return;
  const list = settings.querySelector('[data-s3-key-list]');
  const status = settings.querySelector('[data-s3-key-status]');
  const createForm = settings.querySelector('[data-s3-create-form]');
  const created = settings.querySelector('[data-s3-created]');

  const responseError = async (response, fallback) => {
    try {
      const body = await response.json();
      if (body && body.error) return body.error;
    } catch (_) { /* fallback */ }
    return fallback;
  };

  const formatDate = (value) => {
    if (!value) return 'unknown';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'unknown' : date.toLocaleString();
  };

  const load = async () => {
    if (!list) return;
    if (status) status.textContent = 'Loading S3 keys…';
    try {
      const response = await fetch('/api/s3/access-keys', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) throw new Error(await responseError(response, 'Could not load S3 keys.'));
      const keys = await response.json();
      list.replaceChildren();
      if (!Array.isArray(keys) || keys.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'muted';
        empty.textContent = 'No S3 access keys created.';
        list.appendChild(empty);
        if (status) status.textContent = '';
        return;
      }
      if (status) status.textContent = '';
      keys.forEach((key) => {
        const row = document.createElement('article');
        row.className = 'account-row';
        const details = document.createElement('div');
        const identifier = document.createElement('strong');
        identifier.textContent = key.access_key_id || 'Unknown key';
        const state = document.createElement('span');
        state.className = 'status-pill';
        state.textContent = key.status || 'unknown';
        const description = document.createElement('p');
        description.className = 'muted';
        description.textContent = `${key.description || 'No description'} · created ${formatDate(key.created_at)}${key.last_used_at ? ` · last used ${formatDate(key.last_used_at)}` : ''}`;
        details.append(identifier, document.createTextNode(' '), state, description);
        row.appendChild(details);
        if (key.status === 'active') {
          const revoke = document.createElement('button');
          revoke.type = 'button';
          revoke.className = 'button button-secondary';
          revoke.textContent = 'Revoke';
          revoke.addEventListener('click', async () => {
            if (revoke.dataset.busy === '1') return;
            const ok = await (window.gcsConfirm ? window.gcsConfirm({
              title: 'Revoke S3 access key',
              message: `Revoke S3 key ${key.access_key_id}? Existing clients using it will stop working.`,
              confirmText: 'Revoke',
              cancelText: 'Cancel',
              danger: true,
            }) : Promise.resolve(window.confirm(`Revoke S3 key ${key.access_key_id}? Existing clients using it will stop working.`)));
            if (!ok) return;
            revoke.dataset.busy = '1';
            revoke.disabled = true;
            try {
              const response = await fetch(`/api/s3/access-keys/${encodeURIComponent(key.access_key_id)}`, {
                method: 'DELETE',
                credentials: 'same-origin',
                headers: { Accept: 'application/json' },
              });
              if (!response.ok) throw new Error(await responseError(response, 'Could not revoke the S3 key.'));
              await load();
              if (typeof window.gcsToast === 'function') window.gcsToast('S3 key revoked.');
            } catch (error) {
              revoke.disabled = false;
              delete revoke.dataset.busy;
              if (typeof window.gcsToast === 'function') window.gcsToast(error instanceof Error ? error.message : 'Could not revoke the S3 key.');
              else window.alert(error instanceof Error ? error.message : 'Could not revoke the S3 key.');
            }
          });
          row.appendChild(revoke);
        }
        list.appendChild(row);
      });
    } catch (error) {
      if (status) status.textContent = error instanceof Error ? error.message : 'Could not load S3 keys.';
    }
  };

  // Lazy load S3 keys only when the settings section is visible
  if ('IntersectionObserver' in window) {
    const obs = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { obs.disconnect(); load(); }
    });
    obs.observe(settings);
  } else {
    load();
  }

  createForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = createForm.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    try {
      const description = createForm.querySelector('input[name="description"]')?.value || '';
      const scope = 'read-write';
      const response = await fetch('/api/s3/access-keys', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ description, scope }),
      });
      if (!response.ok) throw new Error(await responseError(response, 'Could not create the S3 key.'));
      const key = await response.json();
      const access = settings.querySelector('#s3-created-access-key');
      const secret = settings.querySelector('#s3-created-secret-key');
      const bucket = settings.querySelector('[data-s3-created-bucket]');
      if (access) access.value = key.access_key_id || '';
      if (secret) secret.value = key.secret_access_key || '';
      if (bucket) bucket.textContent = key.bucket || settings.dataset.s3Bucket || '';
      if (created) created.hidden = false;
      createForm.reset();
      await load();
      if (typeof window.gcsToast === 'function') window.gcsToast('S3 access key created.');
    } catch (error) {
      if (typeof window.gcsToast === 'function') window.gcsToast(error instanceof Error ? error.message : 'Could not create the S3 key.');
      else window.alert(error instanceof Error ? error.message : 'Could not create the S3 key.');
    } finally {
      if (button) button.disabled = false;
    }
  });
})();

/* Recovery key: status, create/rotate (private key shown once), bundle sync. */
(() => {
  const card = document.querySelector('[data-recovery]');
  if (!card) return;
  const statusEl = card.querySelector('[data-recovery-status]');
  const createBtn = card.querySelector('[data-recovery-create]');
  const rotateBtn = card.querySelector('[data-recovery-rotate]');
  const syncBtn = card.querySelector('[data-recovery-sync]');
  const createdBox = card.querySelector('[data-recovery-created]');
  const privateInput = card.querySelector('#recovery-private-key');
  const fingerprintEl = card.querySelector('[data-recovery-fingerprint]');

  const csrfToken = () => {
    const match = document.cookie.match(/(?:^|;\s*)(?:__Host-)?gcs_csrf=([^;]*)/);
    return match ? decodeURIComponent(match[1]) : '';
  };
  const responseError = async (response, fallback) => {
    try {
      const body = await response.json();
      if (body && body.error) return body.error;
    } catch (_) { /* fallback */ }
    return fallback;
  };
  const toast = (msg) => {
    if (typeof window.gcsToast === 'function') window.gcsToast(msg);
    else window.alert(msg);
  };

  const applyStatus = (data) => {
    if (!data.available) {
      if (statusEl) statusEl.textContent = 'Recovery keys are unavailable on this deployment (content encryption is disabled).';
      [createBtn, rotateBtn, syncBtn].forEach((b) => { if (b) b.disabled = true; });
      return;
    }
    if (data.configured) {
      if (statusEl) statusEl.textContent = 'Recovery key active · fingerprint ' + String(data.fingerprint || '').slice(0, 16) + '…';
      if (createBtn) createBtn.classList.add('hidden');
      if (rotateBtn) rotateBtn.classList.remove('hidden');
      if (syncBtn) syncBtn.classList.remove('hidden');
    } else {
      if (statusEl) statusEl.textContent = 'No recovery key yet — encrypted files cannot be restored from GitHub backups alone.';
      if (createBtn) createBtn.classList.remove('hidden');
      if (rotateBtn) rotateBtn.classList.add('hidden');
      if (syncBtn) syncBtn.classList.add('hidden');
    }
  };

  const load = async () => {
    try {
      const response = await fetch('/api/settings/recovery-key', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(await responseError(response, 'Could not load recovery key status.'));
      applyStatus(await response.json());
    } catch (error) {
      if (statusEl) statusEl.textContent = error instanceof Error ? error.message : 'Could not load recovery key status.';
    }
  };

  const issue = async (rotate) => {
    if (rotate) {
      const ok = await (window.gcsConfirm ? window.gcsConfirm({
        title: 'Rotate recovery key',
        message: 'Create a new recovery key? The new private key is shown once. Existing GitHub backups stay decryptable with their original keys — keep every private key you are issued.',
        confirmText: 'Rotate key',
        cancelText: 'Cancel',
      }) : Promise.resolve(window.confirm('Rotate recovery key? The new private key is shown once.')));
      if (!ok) return;
    }
    try {
      const response = await fetch('/api/settings/recovery-key', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
        body: JSON.stringify({}),
      });
      if (!response.ok) throw new Error(await responseError(response, 'Could not create recovery key.'));
      const data = await response.json();
      if (privateInput) privateInput.value = data.private_key_pem || '';
      if (fingerprintEl) fingerprintEl.textContent = data.fingerprint || '';
      if (createdBox) createdBox.hidden = false;
      toast('Recovery key created — save the private key now, it is shown once.');
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not create recovery key.');
    }
  };

  createBtn?.addEventListener('click', () => issue(false));
  rotateBtn?.addEventListener('click', () => issue(true));
  syncBtn?.addEventListener('click', async () => {
    syncBtn.disabled = true;
    try {
      const response = await fetch('/api/settings/recovery-key/sync', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
        body: JSON.stringify({}),
      });
      if (!response.ok) throw new Error(await responseError(response, 'Could not sync recovery bundle.'));
      toast('Recovery bundle synced to GitHub.');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not sync recovery bundle.');
    } finally {
      syncBtn.disabled = false;
    }
  });
  card.querySelector('[data-recovery-download]')?.addEventListener('click', () => {
    const value = privateInput?.value || '';
    if (!value) return;
    const url = URL.createObjectURL(new Blob([value], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'gcs-recovery-key.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  });

  load();
})();
