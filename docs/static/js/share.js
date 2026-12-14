/* GCS — shared page enhancement (~100 LoC).
   Self-initialises only when [data-share-id] exists. HTML-first: the server
   can render the share card directly; this layer adds dynamic folder
   navigation and copy-to-clipboard for the download link.
*/

(() => {
  const page = document.querySelector('.share-page[data-share-id]');
  if (!page) return;
  const id = page.dataset.shareId;
  const status = document.querySelector('#share-status');
  const error = document.querySelector('#share-error');
  const card = document.querySelector('#share-card');
  const icon = document.querySelector('#share-icon');
  const title = document.querySelector('#share-filename');
  const meta = document.querySelector('#share-meta');
  const pathLabel = document.querySelector('#share-path');
  const download = document.querySelector('#share-download');
  const folderList = document.querySelector('#share-folder-list');
  const currentPath = new URLSearchParams(window.location.search).get('path') || '';
  const apiBase = `/api/share/${encodeURIComponent(id)}`;

  const formatBytes = (value) => {
    const bytes = Number(value);
    if (!Number.isFinite(bytes) || bytes < 0) return '';
    if (bytes < 1024) return `${bytes} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let amount = bytes;
    let unit = -1;
    while (amount >= 1024 && unit < units.length - 1) { amount /= 1024; unit += 1; }
    return `${amount.toFixed(unit ? 1 : 0)} ${units[unit]}`;
  };

  const get = async (url) => {
    const response = await fetch(url, { headers: { Accept: 'application/json' } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'This share link is unavailable.');
    return data;
  };

  const showError = (message) => {
    if (status) status.classList.add('hidden');
    if (error) { error.textContent = message; error.classList.remove('hidden'); }
  };

  const renderFolder = (data, path) => {
    if (!folderList) return;
    folderList.replaceChildren();
    folderList.classList.remove('hidden');
    if (path) {
      const parent = document.createElement('a');
      parent.className = 'share-parent-link';
      parent.textContent = 'Back to parent folder';
      const parentPath = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
      parent.href = parentPath ? `/s/${encodeURIComponent(id)}?path=${encodeURIComponent(parentPath)}` : `/s/${encodeURIComponent(id)}`;
      folderList.appendChild(parent);
    }
    const listUrl = data.list_url || `${apiBase}/list`;
    get(`${listUrl}?path=${encodeURIComponent(path || '')}`).then((listing) => {
      if (!listing.entries || listing.entries.length === 0) {
        const empty = document.createElement('p');
        empty.textContent = 'This folder is empty.';
        folderList.appendChild(empty);
      } else {
        listing.entries.forEach((entry) => {
          const row = document.createElement('div');
          row.className = 'share-entry';
          const name = document.createElement('span');
          name.textContent = entry.name || entry.path;
          row.appendChild(name);
          if (entry.kind === 'file') {
            const link = document.createElement('a');
            link.textContent = 'Download';
            link.href = `${apiBase}/download?path=${encodeURIComponent(entry.path)}`;
            row.appendChild(link);
          } else {
            const link = document.createElement('a');
            link.textContent = 'Open';
            link.href = `/s/${encodeURIComponent(id)}?path=${encodeURIComponent(entry.path)}`;
            row.appendChild(link);
          }
          folderList.appendChild(row);
        });
      }
    }).catch((err) => showError(err instanceof Error ? err.message : 'Could not load folder.'));
  };

  const infoURL = currentPath ? `${apiBase}?path=${encodeURIComponent(currentPath)}` : apiBase;
  get(infoURL).then(async (data) => {
    const isFolder = data.kind === 'folder';
    if (icon) icon.src = isFolder ? '/static/icons/gcs-folder.svg' : '/static/icons/gcs-file.svg';
    if (title) title.textContent = data.name || data.filename || 'Shared item';
    if (meta) meta.textContent = isFolder ? 'Public read-only folder' : [data.content_type, formatBytes(data.size)].filter(Boolean).join(' · ');
    if (pathLabel) pathLabel.textContent = data.path || '';
    if (isFolder) {
      renderFolder(data, currentPath);
    } else {
      if (download) {
        download.href = data.download_url || `${apiBase}/download`;
        download.classList.remove('hidden');
      }
      if (folderList) folderList.hidden = true;
    }
    if (status) status.classList.add('hidden');
    if (card) card.classList.remove('hidden');
  }).catch((err) => showError(err instanceof Error ? err.message : 'This share link is unavailable.'));
})();
