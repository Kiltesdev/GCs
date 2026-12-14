
// --- Org tenancy: auto-discover available orgs for each linked account ---
(function() {
  // Resolved by the discover-artifacts response (server-side login->ID
  // lookup). The reclaim flow starts from a login typed by a human, who
  // cannot know the numeric GitHub org ID the API requires.
  let discoveredOrgID = 0;
  const orgSelectDropdowns = document.querySelectorAll('[data-org-select]');
  const responseError = async (response, fallback) => {
    try {
      const body = await response.json();
      if (body && body.error) return body.error;
    } catch (_) { /* fallback */ }
    return fallback;
  };

  orgSelectDropdowns.forEach(async (select) => {
    const accountId = select.dataset.accountId;
    if (!accountId) return;
    try {
      const response = await fetch('/api/github/orgs/available?account_id=' + encodeURIComponent(accountId), {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) throw new Error(await responseError(response, 'Could not load organizations.'));
      const data = await response.json();
      const orgs = Array.isArray(data.organizations) ? data.organizations : [];
      select.replaceChildren();
      if (orgs.length === 0) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = 'No organizations found';
        select.appendChild(opt);
        return;
      }
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = 'Select an organization...';
      select.appendChild(placeholder);
      orgs.forEach((org) => {
        const opt = document.createElement('option');
        opt.value = JSON.stringify({ id: org.id, login: org.login });
        opt.textContent = org.login;
        select.appendChild(opt);
      });
    } catch (error) {
      select.replaceChildren();
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = error instanceof Error ? error.message : 'Could not load organizations.';
      select.appendChild(opt);
    }
  });

  // Handle org select button clicks
  document.querySelectorAll('[data-select-org-btn]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const accountId = btn.dataset.accountId;
      const select = document.querySelector('[data-org-select][data-account-id="' + accountId + '"]');
      if (!select || !select.value) {
        if (typeof window.gcsToast === 'function') window.gcsToast('Please select an organization first.');
        else window.alert('Please select an organization first.');
        return;
      }
      let parsed;
      try { parsed = JSON.parse(select.value); } catch (_) { return; }
      if (!parsed.id || !parsed.login) return;
      btn.disabled = true;
      btn.textContent = 'Selecting...';
      try {
        const response = await fetch('/api/github/orgs/select', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-CSRF-Token': (document.cookie.match(/(?:__Host-)?gcs_csrf=([^;]+)/) || [])[1] || '' },
          body: JSON.stringify({
            account_id: accountId,
            github_org_id: parsed.id,
            github_org_login: parsed.login,
            team_slug: '',
            make_active: true,
          }),
        });
        if (!response.ok) throw new Error(await responseError(response, 'Could not select organization.'));
        // Redirect with a server-rendered flash instead of toast+reload:
        // the reload discarded the toast before it could be read.
        window.location.href = '/dashboard?message=' + encodeURIComponent('Organization ' + parsed.login + ' selected and activated.');
        return;
      } catch (error) {
        btn.disabled = false;
        btn.textContent = 'Select';
        if (typeof window.gcsToast === 'function') window.gcsToast(error instanceof Error ? error.message : 'Could not select organization.');
        else window.alert(error instanceof Error ? error.message : 'Could not select organization.');
      }
    });
  });

  // Reprovision with confirmation dialog
  const reprovisionForm = document.querySelector('form[action="/api/github/orgs/reprovision"]');
  if (reprovisionForm) {
    reprovisionForm.addEventListener('submit', async function(e) {
      e.preventDefault();
      const orgLoginInput = document.getElementById('reprovision-org-login');
      const orgIdInput = document.getElementById('reprovision-org-id');
      const orgLogin = orgLoginInput ? orgLoginInput.value.trim() : '';
      const orgId = orgIdInput ? orgIdInput.value.trim() : '';
      if (!orgLogin) {
        if (typeof window.gcsToast === 'function') window.gcsToast('Enter an organization login first.');
        else window.alert('Enter an organization login first.');
        return;
      }
      const confirmed = await (typeof window.gcsConfirm === 'function'
        ? window.gcsConfirm({
            title: 'Wipe and reprovision',
            message: 'This will DELETE all GCS-related repositories in ' + orgLogin + ' and start fresh. This cannot be undone. Are you sure?',
            confirmText: 'Wipe and reprovision',
            cancelText: 'Cancel',
            danger: true,
          })
        : Promise.resolve(window.confirm('This will DELETE all GCS-related repositories in ' + orgLogin + ' and start fresh. This cannot be undone. Are you sure?')));
      if (!confirmed) return;
      const submitBtn = reprovisionForm.querySelector('button[type="submit"]');
      if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Reprovisioning...'; }
      try {
        const csrfToken = (document.cookie.match(/__Host-gcs_csrf=([^;]+)/) || [])[1] || '';
        const response = await fetch('/api/github/orgs/reprovision', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-CSRF-Token': csrfToken },
          body: JSON.stringify({
            github_org_id: orgId ? parseInt(orgId, 10) : 0,
            github_org_login: orgLogin,
            confirm_reprovision: true,
          }),
        });
        if (!response.ok) throw new Error(await responseError(response, 'Could not reprovision organization.'));
        const data = await response.json();
        const deleted = Array.isArray(data.deleted_repos) ? data.deleted_repos : [];
        window.location.href = '/settings?message=' + encodeURIComponent('Reprovisioned ' + orgLogin + '. Deleted ' + deleted.length + ' repos.');
        return;
      } catch (error) {
        if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Wipe and reprovision'; }
        if (typeof window.gcsToast === 'function') window.gcsToast(error instanceof Error ? error.message : 'Could not reprovision organization.');
        else window.alert(error instanceof Error ? error.message : 'Could not reprovision organization.');
      }
    });
  }

  // Re-claim organization handler
  const reclaimBtn = document.getElementById('reclaim-org-btn');
  if (reclaimBtn) {
    reclaimBtn.addEventListener('click', async () => {
      const orgLoginInput = document.getElementById('reclaim-org-login');
      const orgLogin = orgLoginInput ? orgLoginInput.value.trim() : '';
      if (!orgLogin) {
        if (typeof window.gcsToast === 'function') window.gcsToast('Enter an organization login first.');
        else window.alert('Enter an organization login first.');
        return;
      }
      const confirmed = await (typeof window.gcsConfirm === 'function'
        ? window.gcsConfirm({
            title: 'Re-claim organization',
            message: 'Re-claim ownership of ' + orgLogin + '? Existing data will remain accessible.',
            confirmText: 'Re-claim',
            cancelText: 'Cancel',
          })
        : Promise.resolve(window.confirm('Re-claim ownership of ' + orgLogin + '?')));
      if (!confirmed) return;
      reclaimBtn.disabled = true;
      reclaimBtn.textContent = 'Re-claiming...';
      try {
        const csrfToken = (document.cookie.match(/__Host-gcs_csrf=([^;]+)/) || [])[1] || '';
        const response = await fetch('/api/github/orgs/reclaim', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-CSRF-Token': csrfToken },
          body: JSON.stringify({
            github_org_id: discoveredOrgID || 0,
            github_org_login: orgLogin,
            team_slug: '',
          }),
        });
        if (!response.ok) throw new Error(await responseError(response, 'Could not re-claim organization.'));
        const data = await response.json().catch(() => ({}));
        // Redirect with a server-rendered flash (toast+reload lost the
        // confirmation). Activated orgs land on the dashboard; inactive
        // ones go back to Settings where "Set active" lives.
        if (data.activated) {
          window.location.href = '/dashboard?message=' + encodeURIComponent('Organization ' + orgLogin + ' re-claimed and set active.');
        } else {
          window.location.href = '/settings?message=' + encodeURIComponent('Organization ' + orgLogin + ' re-claimed. Use “Set active” in GitHub setup to switch to it.');
        }
        return;
      } catch (error) {
        reclaimBtn.disabled = false;
        reclaimBtn.textContent = 'Re-claim organization';
        if (typeof window.gcsToast === 'function') window.gcsToast(error instanceof Error ? error.message : 'Could not re-claim organization.');
        else window.alert(error instanceof Error ? error.message : 'Could not re-claim organization.');
      }
    });
  }

  // Discover artifacts for re-claim/reprovision
  const discoverBtn = document.getElementById('discover-artifacts-btn');
  if (discoverBtn) {
    discoverBtn.addEventListener('click', async () => {
      const loginInput = document.getElementById('reclaim-org-login');
      const orgLogin = loginInput ? loginInput.value.trim() : '';
      if (!orgLogin) {
        if (typeof window.gcsToast === 'function') window.gcsToast('Enter an organization login first.');
        else window.alert('Enter an organization login first.');
        return;
      }
      discoverBtn.disabled = true;
      discoverBtn.textContent = 'Discovering...';
      try {
        const response = await fetch('/api/github/orgs/artifacts?github_org_login=' + encodeURIComponent(orgLogin), {
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
        });
        if (!response.ok) throw new Error(await responseError(response, 'Could not discover artifacts.'));
        const data = await response.json();
        const artifacts = Array.isArray(data.artifacts) ? data.artifacts : [];
        const list = document.getElementById('artifact-list');
        if (list) {
          list.replaceChildren();
          if (artifacts.length === 0) {
            const li = document.createElement('li');
            li.textContent = 'No GCS-related repositories found.';
            list.appendChild(li);
          } else {
            artifacts.forEach((a) => {
              const li = document.createElement('li');
              li.textContent = a.type + ': ' + a.full_name;
              list.appendChild(li);
            });
          }
        }
        const panel = document.getElementById('reclaim-artifacts');
        if (panel) panel.classList.remove('hidden');
        const orgLoginInput = document.getElementById('reprovision-org-login');
        if (orgLoginInput) orgLoginInput.value = orgLogin;
        discoveredOrgID = Number(data.github_org_id) || 0;
        const orgIDInput = document.getElementById('reprovision-org-id');
        if (orgIDInput && discoveredOrgID) orgIDInput.value = String(discoveredOrgID);
        // Show reclaim button only when reclaiming changes something.
        // Reclaiming an already-active org is a no-op server-side (claim
        // re-asserted, status preserved); an inactive claimed org just
        // needs "Set active" in GitHub setup. Explain instead of offering.
        const reclaimBtn = document.getElementById('reclaim-org-btn');
        const reclaimNote = document.getElementById('reclaim-note');
        const ownershipStatus = data.ownership_status || '';
        if (reclaimNote) {
          reclaimNote.classList.add('hidden');
          reclaimNote.textContent = '';
        }
        if (reclaimBtn) {
          if (ownershipStatus === 'active') {
            reclaimBtn.classList.add('hidden');
            if (reclaimNote) {
              reclaimNote.textContent = 'This organization is already your active organization — there is nothing to reclaim. (Wipe and reprovision is blocked for the active org too.)';
              reclaimNote.classList.remove('hidden');
            }
          } else if (ownershipStatus === 'inactive') {
            reclaimBtn.classList.add('hidden');
            if (reclaimNote) {
              reclaimNote.textContent = 'This organization is already claimed by you and inactive — use “Set active” in GitHub setup above. Re-claiming would be a no-op.';
              reclaimNote.classList.remove('hidden');
            }
          } else {
            reclaimBtn.classList.remove('hidden');
          }
        }
      } catch (error) {
        if (typeof window.gcsToast === 'function') window.gcsToast(error instanceof Error ? error.message : 'Could not discover artifacts.');
        else window.alert(error instanceof Error ? error.message : 'Could not discover artifacts.');
      } finally {
        discoverBtn.disabled = false;
        discoverBtn.textContent = 'Discover artifacts';
      }
    });
  }

  // Quick-pick: a released organization the user previously owned. Fills
  // the login (and known ID), then runs discovery so the preview and the
  // Re-claim button appear without typing anything.
  document.querySelectorAll('[data-restore-org-login]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const login = btn.getAttribute('data-restore-org-login') || '';
      const loginInput = document.getElementById('reclaim-org-login');
      if (loginInput) loginInput.value = login;
      discoveredOrgID = Number(btn.getAttribute('data-restore-org-id')) || 0;
      const orgIDInput = document.getElementById('reprovision-org-id');
      if (orgIDInput && discoveredOrgID) orgIDInput.value = String(discoveredOrgID);
      const discoverBtn = document.getElementById('discover-artifacts-btn');
      if (discoverBtn) discoverBtn.click();
    });
  });
})();