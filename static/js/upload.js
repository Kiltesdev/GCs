/* GCS — chunked upload (~500 LoC).
   Self-initialises only when [data-upload-form] exists. HTML-first: the
   server renders the upload form and conflict dialog; this layer adds
   chunked indexed upload, SHA-256 verification, conflict resolution, and
   progress toast.
*/

(() => {
  const csrfToken = () => {
    const match = document.cookie.match(/(?:^|;\s*)(?:__Host-)?gcs_csrf=([^;]*)/);
    return match ? decodeURIComponent(match[1]) : '';
  };

  const randomIdempotencyKey = () => (
    window.crypto && window.crypto.randomUUID
      ? window.crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`
  );

  const uploadPath = (directory, filename) => {
    const cleanDirectory = String(directory || '').replaceAll('\\', '/').replace(/^\/+|\/+$/g, '');
    const cleanFilename = String(filename || '').replaceAll('\\', '/').split('/').pop();
    return cleanDirectory ? `${cleanDirectory}/${cleanFilename}` : cleanFilename;
  };

  const responseError = async (response, fallback) => {
    try {
      const body = await response.json();
      if (body && body.error) return body.error;
    } catch (_) { /* fallback */ }
    return fallback;
  };

  const uploadToast = (form) => form.closest('.file-folder-view')?.querySelector('[data-upload-toast]');

  const showUploadToast = (form, file) => {
    const toast = uploadToast(form);
    if (!toast) return;
    toast.hidden = false;
    const name = toast.querySelector('[data-upload-name]');
    const count = toast.querySelector('[data-upload-count]');
    if (name) name.textContent = file?.name || 'Preparing file…';
    if (count) count.textContent = '0 / 1';
    setUploadProgress(form, 0);
  };

  const setStatus = (form, message, isError = false) => {
    const toast = uploadToast(form);
    const status = form.querySelector('[data-upload-status]') || toast?.querySelector('[data-upload-status]');
    if (status) status.textContent = message;
    if (toast) toast.dataset.state = isError ? 'error' : 'normal';
  };

  const setUploadProgress = (form, percent) => {
    const value = Math.max(0, Math.min(100, percent));
    const progress = form.querySelector('[data-upload-progress]');
    if (progress) progress.value = value;
    const toast = uploadToast(form);
    if (!toast) return;
    const bar = toast.querySelector('[data-upload-progress-bar]');
    const label = toast.querySelector('[data-upload-percent]');
    if (bar) bar.style.transform = `scaleX(${value / 100})`;
    if (label) label.textContent = `${Math.round(value)}%`;
  };

  const sha256Hex = async (blob) => {
    if (blob.size > 8 * 1024 * 1024 && typeof blob.stream === 'function' && window.crypto.subtle) {
      const reader = blob.stream().getReader();
      const chunks = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        total += value.length;
      }
      const combined = new Uint8Array(total);
      let offset = 0;
      for (const c of chunks) { combined.set(c, offset); offset += c.length; }
      const digest = await window.crypto.subtle.digest('SHA-256', combined);
      return Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join('');
    }
    const digest = await window.crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join('');
  };

  class UploadConflictError extends Error {
    constructor(path) { super(`"${path}" already exists.`); this.path = path; }
  }
  class UploadCancelError extends Error {}

  const askConflict = (filename) => new Promise((resolve) => {
    const dialog = document.querySelector('[data-upload-conflict]');
    if (!dialog) { resolve('overwrite'); return; }
    const page = document.querySelector('.page-shell');
    const nameEl = dialog.querySelector('[data-conflict-name]');
    const renameWrap = dialog.querySelector('[data-conflict-rename-wrap]');
    const renameInput = dialog.querySelector('[data-conflict-rename]');
    const menu = dialog.querySelector('[data-conflict-menu]');
    const renameActions = dialog.querySelector('[data-conflict-rename-actions]');
    if (nameEl) nameEl.textContent = filename;
    const showMenu = (renaming) => {
      if (renameWrap) renameWrap.hidden = !renaming;
      if (menu) menu.hidden = !!renaming;
      if (renameActions) renameActions.hidden = !renaming;
      if (renaming && renameInput) {
        renameInput.value = filename;
        window.setTimeout(() => { try { renameInput.focus(); renameInput.select(); } catch (_) {} }, 50);
      }
    };
    const done = (value) => {
      if (typeof dialog.close === 'function') { try { dialog.close(); } catch (_) {} }
      else dialog.removeAttribute('open');
      if (page) page.inert = false;
      showMenu(false);
      resolve(value);
    };
    const on = (sel, fn) => { const b = dialog.querySelector(sel); if (b) b.onclick = fn; };
    on('[data-conflict-skip]', () => done('skip'));
    on('[data-conflict-overwrite]', () => done('overwrite'));
    on('[data-conflict-cancel]', () => done('cancel'));
    on('[data-conflict-rename-open]', () => showMenu(true));
    on('[data-conflict-rename-back]', () => showMenu(false));
    on('[data-conflict-rename-go]', () => {
      const next = String(renameInput?.value || '').trim();
      if (!next || next === filename) return;
      done({ rename: next });
    });
    showMenu(false);
    if (typeof dialog.showModal === 'function') { try { dialog.showModal(); } catch (_) {} }
    else dialog.setAttribute('open', 'open');
    if (page) page.inert = true;
  });

  const indexedUpload = async (form, file, configuredChunkSize, opts = {}) => {
    const repositoryID = form.querySelector('input[name="repository_id"]')?.value || '';
    const directory = form.querySelector('input[name="directory"]')?.value || '';
    const idempotencyField = form.querySelector('input[name="idempotency_key"]');
    const idempotencyKey = idempotencyField?.value || randomIdempotencyKey();
    if (idempotencyField) idempotencyField.value = idempotencyKey;

    showUploadToast(form, file);
    setStatus(form, 'Preparing parallel upload…');

    const beginHeaders = { Accept: 'application/json', 'Content-Type': 'application/json' };
    if (opts.ifNoneMatch !== false) beginHeaders['If-None-Match'] = '*';
    const beginResponse = await fetch('/api/uploads/indexed', {
      method: 'POST',
      credentials: 'same-origin',
      headers: beginHeaders,
      body: JSON.stringify({
        repository_id: repositoryID,
        path: uploadPath(directory, file.name),
        original_filename: file.name,
        content_type: file.type || 'application/octet-stream',
        total_size: file.size,
        idempotency_key: idempotencyKey,
      }),
    });
    if (beginResponse.status === 412) throw new UploadConflictError(uploadPath(directory, file.name));
    if (!beginResponse.ok) throw new Error(await responseError(beginResponse, 'Could not start the upload.'));
    const beginResult = await beginResponse.json();
    const sessionID = beginResult.session && beginResult.session.ID;
    if (!sessionID) throw new Error('The server returned an invalid indexed upload session.');
    const chunkSize = Number(beginResult.chunk_size || (beginResult.session && beginResult.session.ChunkSize) || configuredChunkSize);
    if (!Number.isFinite(chunkSize) || chunkSize <= 0) throw new Error('The server returned an invalid chunk size.');

    const cancelSession = async () => {
      try {
        await fetch(`/api/uploads/${encodeURIComponent(sessionID)}/indexed-cancel`, {
          method: 'POST', credentials: 'same-origin', headers: { Accept: 'application/json' },
        });
      } catch (_) {}
    };
    try {
      const statusResponse = await fetch(`/api/uploads/${encodeURIComponent(sessionID)}/indexed-status`, {
        credentials: 'same-origin', headers: { Accept: 'application/json' },
      });
      if (!statusResponse.ok) throw new Error(await responseError(statusResponse, 'Could not read upload status.'));
      const status = await statusResponse.json();
      const totalChunks = Number(status.total_chunks);
      const missing = [];
      for (const range of status.missing || []) {
        for (let index = Number(range[0]); index <= Number(range[1]); index += 1) missing.push(index);
      }
      let completed = Number(status.completed_chunks || 0);
      const workerCount = Math.max(1, Math.min(4, Number(form.dataset.uploadConcurrency || 1)));
      const queue = [...missing];
      let activeCompleted = completed;

      const waitForChunk = async (index, maxWaitMs = 120000) => {
        const start = Date.now();
        let delay = 250;
        while (true) {
          if (Date.now() - start > maxWaitMs) throw new Error(`Chunk ${index} still pending after ${maxWaitMs / 1000}s`);
          const response = await fetch(`/api/uploads/${encodeURIComponent(sessionID)}/indexed-status`, {
            credentials: 'same-origin', headers: { Accept: 'application/json' },
          });
          if (!response.ok) throw new Error(await responseError(response, 'Could not read upload status.'));
          const current = await response.json();
          const stillMissing = (current.missing || []).some((range) => index >= Number(range[0]) && index <= Number(range[1]));
          const inProgress = (current.in_progress || []).some((item) => Number(item) === index);
          if (!stillMissing && !inProgress) return;
          const retryAfter = Number(response.headers.get('Retry-After') || 0);
          const sleep = retryAfter > 0 ? retryAfter * 1000 : delay;
          await new Promise((resolve) => window.setTimeout(resolve, sleep));
          delay = Math.min(delay * 1.5, 1500);
        }
      };

      const pendingConfirms = new Set();
      const uploadChunk = async (index) => {
        const start = index * chunkSize;
        const endExclusive = Math.min(start + chunkSize, file.size);
        const blob = file.slice(start, endExclusive);
        const checksum = await sha256Hex(blob);
        let lastErr;
        for (let attempt = 1; attempt <= 3; attempt += 1) {
          try {
            const outcome = await new Promise((resolve, reject) => {
              const xhr = new XMLHttpRequest();
              xhr.open('PUT', `/api/uploads/${encodeURIComponent(sessionID)}/chunks/${index}`, true);
              xhr.withCredentials = true;
              xhr.setRequestHeader('Accept', 'application/json');
              xhr.setRequestHeader('Content-Type', 'application/octet-stream');
              xhr.setRequestHeader('Content-Range', `bytes ${start}-${endExclusive - 1}/${file.size}`);
              xhr.setRequestHeader('X-Chunk-SHA256', checksum);
              const chunkCsrf = csrfToken();
              if (chunkCsrf) xhr.setRequestHeader('X-CSRF-Token', chunkCsrf);
              xhr.upload.onprogress = (event) => {
                if (event.lengthComputable) {
                  const chunkProgress = (event.loaded / event.total) * 100;
                  const overallProgress = totalChunks ? ((activeCompleted + chunkProgress / 100) / totalChunks) * 100 : 100;
                  setUploadProgress(form, overallProgress);
                  setStatus(form, `Uploading chunk ${index + 1}/${totalChunks}… ${Math.round(chunkProgress)}% (attempt ${attempt}/3)`);
                }
              };
              xhr.onload = () => {
                if (xhr.status === 202) { resolve('accepted'); }
                else if (xhr.status === 409 && /already in progress/i.test(xhr.responseText || '')) { resolve('accepted'); }
                else if (xhr.status >= 200 && xhr.status < 300) { resolve('durable'); }
                else { reject(new Error(`HTTP ${xhr.status}: ${xhr.responseText}`)); }
              };
              xhr.onerror = () => reject(new Error('Network error'));
              xhr.ontimeout = () => reject(new Error('Upload timeout'));
              xhr.timeout = 300000;
              xhr.send(blob);
            });
            return outcome;
          } catch (err) {
            lastErr = err;
            if (attempt < 3) {
              setStatus(form, `Retrying chunk ${index + 1}/${totalChunks}… attempt ${attempt + 1}/3`);
              await new Promise((r) => window.setTimeout(r, 500 * attempt));
              continue;
            }
            throw lastErr;
          }
        }
      };

      const worker = async () => {
        while (true) {
          const index = queue.shift();
          if (index === undefined) break;
          const outcome = await uploadChunk(index);
          if (outcome === 'accepted') pendingConfirms.add(index);
          activeCompleted += 1;
          completed += 1;
          setUploadProgress(form, totalChunks === 0 ? 100 : (completed / totalChunks) * 100);
          setStatus(form, `Uploading files… ${completed} / ${totalChunks} chunks sent`);
        }
      };
      const workers = Math.min(workerCount, Math.max(1, queue.length));
      await Promise.all(Array.from({ length: workers }, worker));

      if (pendingConfirms.size > 0) {
        setStatus(form, 'Confirming uploaded chunks…');
        const confirmQueue = [...pendingConfirms];
        pendingConfirms.clear();
        const confirmTries = new Map();
        while (confirmQueue.length > 0) {
          const index = confirmQueue.shift();
          const tries = (confirmTries.get(index) || 0) + 1;
          confirmTries.set(index, tries);
          try {
            await waitForChunk(index);
          } catch (err) {
            if (tries >= 3) throw err;
            setStatus(form, `Re-sending chunk ${index + 1}/${totalChunks}… attempt ${tries + 1}/3`);
            const outcome = await uploadChunk(index);
            if (outcome === 'accepted') confirmQueue.push(index);
          }
        }
        setStatus(form, `Uploading files… ${completed} / ${totalChunks} chunks verified`);
      }

      setStatus(form, 'Publishing file metadata…');
      const completeResponse = await fetch(`/api/uploads/${encodeURIComponent(sessionID)}/indexed-complete`, {
        method: 'POST', credentials: 'same-origin', headers: { Accept: 'application/json' },
      });
      if (!completeResponse.ok) throw new Error(await responseError(completeResponse, 'The upload could not be finalized.'));

      // Poll with a short initial interval doubling to 2s: small files
      // publish in well under a second server-side, and a fixed 2s first
      // wait added a full poll interval of pure latency to every upload.
      const publishDeadline = Date.now() + 120000;
      let pollDelay = 250;
      while (true) {
        const finalStatusResponse = await fetch(`/api/uploads/${encodeURIComponent(sessionID)}/indexed-status`, {
          credentials: 'same-origin', headers: { Accept: 'application/json' },
        });
        if (!finalStatusResponse.ok) throw new Error(await responseError(finalStatusResponse, 'Could not read final upload status.'));
        const finalStatus = await finalStatusResponse.json();
        const published = finalStatus.published === true
          || (finalStatus.published === undefined && finalStatus.status === 'completed');
        if (published) break;
        if (finalStatus.publish_error) throw new Error(`The server failed while publishing the uploaded file: ${finalStatus.publish_error}`);
        if (finalStatus.status === 'failed') throw new Error('The server failed while publishing the uploaded file.');
        if (Date.now() > publishDeadline) throw new Error('Publishing timed out after 2 minutes');
        setStatus(form, 'Publishing file metadata…');
        await new Promise((resolve) => window.setTimeout(resolve, pollDelay));
        pollDelay = Math.min(pollDelay * 2, 2000);
      }
    } catch (err) {
      await cancelSession();
      throw err;
    }
    setUploadProgress(form, 100);
    setStatus(form, 'Upload complete.');
    try {
      const countEl = form.closest('.file-folder-view')?.querySelector('[data-upload-count]') || document.querySelector('[data-upload-count]');
      if (countEl) countEl.textContent = `${totalChunks} / ${totalChunks}`;
    } catch (_) {}
    if (opts.skipRedirect) {
      const toastEl = uploadToast(form);
      if (toastEl) toastEl.dataset.state = 'success';
      return;
    }
    const repositoryURL = new URL(window.location.href);
    repositoryURL.searchParams.set('repo', repositoryID);
    const baseMessage = opts.bulkCount ? `${opts.bulkCount} file(s) uploaded successfully.` : 'File uploaded successfully.';
    const redirectMessage = opts.tally && opts.tally.skipped > 0
      ? `${opts.tally.done} uploaded, ${opts.tally.skipped} skipped (already existed).`
      : baseMessage;
    repositoryURL.searchParams.set('message', redirectMessage);
    repositoryURL.searchParams.set('_', Date.now().toString());
    const toastEl = uploadToast(form);
    if (toastEl) toastEl.dataset.state = 'success';
    window.setTimeout(() => {
      try { window.location.assign(repositoryURL.toString()); }
      catch (_) { window.location.href = repositoryURL.toString(); }
      window.setTimeout(() => { if (window.location.href !== repositoryURL.toString()) window.location.reload(); }, 1000);
      if (toastEl) window.setTimeout(() => { toastEl.hidden = true; }, 800);
    }, 450);
  };

  const activeUploads = new WeakSet();
  document.querySelectorAll('[data-upload-form]').forEach((form) => {
    const field = form.querySelector('input[name="idempotency_key"]');
    const fileInput = form.querySelector('input[type="file"]');
    if (field && !field.value) field.value = randomIdempotencyKey();

    const startUpload = async () => {
      const files = fileInput && fileInput.files ? Array.from(fileInput.files) : [];
      const chunkSize = Number(form.dataset.chunkSize || 0);
      if (!files.length || activeUploads.has(form)) return;
      if (!Number.isFinite(chunkSize) || chunkSize <= 0) {
        setStatus(form, 'The upload configuration is unavailable.', true);
        return;
      }
      activeUploads.add(form);
      const tally = { done: 0, skipped: 0, total: files.length };
      const uploadWithConflict = async (file, opts) => {
        try {
          await indexedUpload(form, file, chunkSize, { ...opts, ifNoneMatch: true, tally });
          tally.done += 1;
        } catch (error) {
          if (!(error instanceof UploadConflictError)) throw error;
          const choice = await askConflict(file.name);
          if (choice === 'skip') {
            tally.skipped += 1;
            setStatus(form, `Skipped ${file.name} (already exists).`);
            return;
          }
          if (choice === 'cancel') throw new UploadCancelError();
          if (field) field.value = randomIdempotencyKey();
          if (choice === 'overwrite') {
            await indexedUpload(form, file, chunkSize, { ...opts, ifNoneMatch: false, tally });
            tally.done += 1;
            return;
          }
          const renamed = new File([file], choice.rename, { type: file.type, lastModified: file.lastModified });
          await indexedUpload(form, renamed, chunkSize, { ...opts, ifNoneMatch: true, tally });
          tally.done += 1;
        }
      };
      try {
        for (let idx = 0; idx < files.length; idx++) {
          const file = files[idx];
          if (file.size === 0) {
            setStatus(form, `Skipping empty file ${file.name}`, true);
            continue;
          }
          if (field) field.value = randomIdempotencyKey();
          showUploadToast(form, file);
          if (files.length > 1) setStatus(form, `Uploading ${idx + 1}/${files.length}: ${file.name}…`);
          await uploadWithConflict(file, { skipRedirect: idx !== files.length - 1, bulkCount: files.length > 1 ? files.length : 0 });
        }
      } catch (error) {
        if (error instanceof UploadCancelError) {
          setStatus(form, 'Uploads cancelled.', true);
        } else {
          setStatus(form, error instanceof Error ? error.message : 'The upload failed.', true);
        }
        const toast = uploadToast(form);
        if (toast) toast.dataset.state = 'error';
      } finally {
        activeUploads.delete(form);
        if (fileInput) fileInput.value = '';
      }
    };

    fileInput?.addEventListener('change', startUpload);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      startUpload();
    });
  });

  // ---------------------------------------------------------------- drag & drop upload
  (() => {
    const dropzones = document.querySelectorAll('[data-upload-dropzone]');
    if (!dropzones.length) return;
    dropzones.forEach((dropzone) => {
      const targetForm = dropzone.closest('form') || document.querySelector('[data-upload-form]');
      const fileInput = targetForm?.querySelector('input[type="file"]') || document.querySelector('[data-upload-form] input[type="file"]');
      if (!fileInput) return;
      let dragCounter = 0;
      ['dragenter', 'dragover'].forEach((evt) => dropzone.addEventListener(evt, (e) => {
        const types = e.dataTransfer?.types;
        const isFileDrag = !types || Array.from(types).includes('Files');
        if (!isFileDrag) return;
        e.preventDefault(); dragCounter++; dropzone.classList.add('is-dragging');
      }));
      ['dragleave', 'drop'].forEach((evt) => dropzone.addEventListener(evt, () => {
        dragCounter = Math.max(0, dragCounter - 1);
        if (dragCounter === 0) dropzone.classList.remove('is-dragging');
      }));
      dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dragCounter = 0;
        dropzone.classList.remove('is-dragging');
        const files = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
        if (!files.length) return;
        try {
          const dt = new DataTransfer();
          for (const f of files) dt.items.add(f);
          fileInput.files = dt.files;
        } catch (_) {
          try { fileInput.files = e.dataTransfer.files; } catch (_) {}
        }
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      });
    });
    ['dragover', 'drop'].forEach((evt) => window.addEventListener(evt, (e) => e.preventDefault()));
  })();
})();
