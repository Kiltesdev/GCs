/* GCS — file list enhancement (~450 LoC).
   Self-initialises only when [data-file-list] exists. HTML-first: the
   server renders the full list; this layer adds client-side search, sort,
   row menus, bulk actions, load-more, and drag-and-drop move.
*/

// ---------------------------------------------------------------- list / grid view toggle (UI only)
// Stores the choice in localStorage and mirrors it as [data-view] on the list,
// so rows appended later (load more, uploads) pick up the layout from CSS.
(() => {
  const VIEW_KEY = 'gcs-view';
  const toggles = Array.from(document.querySelectorAll('[data-view-toggle]'));
  if (!toggles.length) return;
  const list = document.querySelector('[data-file-list]');
  if (!list) {
    toggles.forEach((btn) => { const group = btn.closest('.view-toggle'); if (group) group.hidden = true; });
    return;
  }
  const apply = (view) => {
    const mode = view === 'grid' ? 'grid' : 'list';
    list.dataset.view = mode;
    toggles.forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.viewToggle === mode)));
  };
  let saved = null;
  try { saved = window.localStorage.getItem(VIEW_KEY); } catch (_) { /* private mode */ }
  apply(saved);
  toggles.forEach((btn) => {
    btn.addEventListener('click', () => {
      apply(btn.dataset.viewToggle);
      try { window.localStorage.setItem(VIEW_KEY, list.dataset.view); } catch (_) { /* private mode */ }
    });
  });
})();

(() => {
  const list = document.querySelector('[data-file-list]');
  if (!list) return;

  // ---------------------------------------------------------------- search
  const search = document.querySelector('[data-file-search]');
  const resultCount = document.querySelector('[data-result-count]');
  const emptySearch = document.querySelector('[data-no-search-results]');
  const rows = Array.from(list.querySelectorAll('[data-file-row]'));

  const doRefreshFilter = () => {
    const query = String(search?.value || '').trim().toLowerCase();
    let visible = 0;
    rows.forEach((row) => {
      const haystack = `${row.dataset.fileName || ''} ${row.dataset.filePath || ''}`.toLowerCase();
      const matches = !query || haystack.includes(query);
      row.classList.toggle('is-hidden', !matches);
      if (matches) visible += 1;
    });
    if (resultCount) resultCount.textContent = String(visible);
    if (emptySearch) emptySearch.hidden = visible !== 0 || rows.length === 0;
  };
  const debounce = (fn, ms) => {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  };
  if (search) {
    search.addEventListener('input', debounce(doRefreshFilter, 150));
  }
  doRefreshFilter();

  // ---------------------------------------------------------------- sort
  const sortSel = document.querySelector('[data-sort]');
  const SORT_KEY = 'gcs_sort';
  const formatBytes = (n) => {
    if (!Number.isFinite(n) || n <= 0) return '';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0;
    while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
    return `${Math.round(n * 10) / 10} ${units[i]}`;
  };
  const rowSize = (row) => Number(row.dataset.fileSize || 0) || 0;
  const rowName = (row) => String(row.dataset.fileName || '').toLocaleLowerCase();
  const rowIsDir = (row) => {
    const t = String(row.dataset.fileType || '').toLowerCase();
    return t === 'dir' || t === 'repo';
  };
  const decorateSizes = () => {
    rows.forEach((row) => {
      if (row.dataset.sized || rowIsDir(row)) return;
      const label = formatBytes(rowSize(row));
      if (!label) return;
      const meta = row.querySelector('.file-meta');
      if (meta) meta.textContent = `${meta.textContent} · ${label}`;
      row.dataset.sized = '1';
    });
  };
  const sortRows = (mode) => {
    if (!rows.length) return;
    const bySize = mode === 'size-asc' || mode === 'size-desc';
    const dir = mode === 'name-desc' ? -1 : 1;
    const sdir = mode === 'size-asc' ? 1 : -1;
    const sorted = [...rows].sort((a, b) => {
      const da = rowIsDir(a) ? 0 : 1;
      const db = rowIsDir(b) ? 0 : 1;
      if (da !== db) return da - db;
      if (bySize) {
        const sa = rowSize(a);
        const sb = rowSize(b);
        if (sa !== sb) return (sa - sb) * sdir;
      }
      const na = rowName(a);
      const nb = rowName(b);
      const cmp = na < nb ? -1 : na > nb ? 1 : 0;
      return bySize ? cmp : cmp * dir;
    });
    sorted.forEach((r) => list.appendChild(r));
    rows.splice(0, rows.length, ...sorted);
    doRefreshFilter();
  };
  if (sortSel && list) {
    let saved = null;
    try { saved = window.localStorage.getItem(SORT_KEY); } catch (_) { /* private mode */ }
    const hasOption = (v) => Array.from(sortSel.options).some((o) => o.value === v);
    if (saved && hasOption(saved)) sortSel.value = saved;
    sortSel.addEventListener('change', () => {
      try { window.localStorage.setItem(SORT_KEY, sortSel.value); } catch (_) { /* private mode */ }
      sortRows(sortSel.value);
    });
    decorateSizes();
    if (sortSel.value !== 'name-asc') sortRows(sortSel.value);
    document.addEventListener('gcs-rows-appended', () => { decorateSizes(); sortRows(sortSel.value); });
  } else {
    decorateSizes();
  }

  // ---------------------------------------------------------------- selection
  const selectAll = document.querySelector('[data-select-all]');
  const bulkDelete = document.querySelector('[data-bulk-delete]');
  const repositoryIDForBulk = document.querySelector('input[name="repository_id"]')?.value || '';
  const selections = () => Array.from(document.querySelectorAll('[data-file-select]'));

  const refreshSelectionState = () => {
    const boxes = selections();
    const checked = boxes.filter((box) => box.checked);
    if (selectAll) {
      selectAll.checked = boxes.length > 0 && checked.length === boxes.length;
      selectAll.indeterminate = checked.length > 0 && checked.length < boxes.length;
    }
    if (bulkDelete) {
      bulkDelete.hidden = checked.length === 0;
      bulkDelete.textContent = checked.length <= 1 ? 'Delete selected' : `Delete selected (${checked.length})`;
    }
  };
  selectAll?.addEventListener('change', () => {
    const visibleBoxes = selections().filter((box) => !box.closest('[data-file-row]')?.classList.contains('is-hidden'));
    const target = visibleBoxes.length ? visibleBoxes : selections();
    target.forEach((box) => { box.checked = selectAll.checked; });
    refreshSelectionState();
  });
  document.addEventListener('change', (event) => {
    if (event.target && event.target.matches && event.target.matches('[data-file-select]')) {
      refreshSelectionState();
    }
  });
  refreshSelectionState();

  // ---------------------------------------------------------------- bulk delete (fetch + soft reload)
  bulkDelete?.addEventListener('click', async () => {
    const checked = selections().filter((box) => box.checked);
    if (!checked.length || !repositoryIDForBulk) return;
    const items = checked.map((box) => {
      const row = box.closest('[data-file-row]');
      return {
        path: row?.dataset.filePath || '',
        isDir: (row?.dataset.fileType || '').toLowerCase() === 'dir',
        name: row?.dataset.fileName || 'item',
      };
    }).filter((item) => item.path);
    if (!items.length) return;
    const okDelete = await (window.gcsConfirm ? window.gcsConfirm({
      title: 'Delete selected items',
      message: items.length === 1
        ? `Delete ${items[0].name} permanently? This cannot be undone.`
        : `Delete ${items.length} selected items permanently? This cannot be undone.`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      danger: true,
    }) : Promise.resolve(window.confirm(items.length === 1
      ? `Delete ${items[0].name} permanently? This cannot be undone.`
      : `Delete ${items.length} selected items permanently? This cannot be undone.`)));
    if (!okDelete) return;
    const originalBulkLabel = bulkDelete.textContent;
    bulkDelete.disabled = true;
    const failures = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      bulkDelete.textContent = `Deleting ${i + 1}/${items.length}...`;
      const endpoint = item.isDir
        ? `/api/repos/${encodeURIComponent(repositoryIDForBulk)}/folders/delete`
        : `/api/repos/${encodeURIComponent(repositoryIDForBulk)}/files/delete`;
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ path: item.path }),
        });
        if (!response.ok) failures.push(`${item.name}: HTTP ${response.status}`);
      } catch (error) {
        failures.push(`${item.name}: ${error instanceof Error ? error.message : 'request failed'}`);
      }
    }
    bulkDelete.disabled = false;
    bulkDelete.textContent = originalBulkLabel || 'Delete selected';
    if (failures.length) {
      if (typeof window.gcsToast === 'function') window.gcsToast(`Deleted ${items.length - failures.length}/${items.length}; ${failures.length} failed.`);
      const details = `Some items could not be deleted:\n${failures.join('\n')}`;
      if (window.gcsPrompt) {
        await window.gcsPrompt({
          title: 'Bulk delete completed with errors',
          message: 'Review the failed items below.',
          label: 'Details',
          value: failures.join('\n'),
          confirmText: 'Close',
          cancelText: 'Dismiss',
          required: false,
        });
      } else {
        window.alert(details);
      }
    } else {
      if (typeof window.gcsToast === 'function') window.gcsToast(`Deleted ${items.length} item${items.length === 1 ? '' : 's'}.`);
      window.setTimeout(() => window.location.reload(), 350);
    }
  });

  // ---------------------------------------------------------------- load more
  const loadMoreBtn = document.querySelector('[data-load-more]');
  if (loadMoreBtn) {
    loadMoreBtn.addEventListener('click', async () => {
      if (loadMoreBtn.dataset.busy === '1') return;
      loadMoreBtn.dataset.busy = '1';
      loadMoreBtn.disabled = true;
      try {
        const url = new URL(window.location.href);
        const repo = url.searchParams.get('repo') || repositoryIDForBulk;
        const curPath = url.searchParams.get('path') || document.querySelector('input[name="directory"]')?.value || '';
        const offset = document.querySelectorAll('[data-file-row]').length;
        const resp = await fetch(`/api/repos/${encodeURIComponent(repo)}/entries?path=${encodeURIComponent(curPath)}&limit=500&offset=${offset}`, {
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
        });
        if (!resp.ok) throw new Error(await (async () => { try { const b = await resp.json(); return b.error || 'Could not load more entries'; } catch (_) { return 'Could not load more entries'; } })());
        const data = await resp.json();
        const fileList = document.querySelector('[data-file-list]');
        if (fileList && Array.isArray(data.entries)) {
          const repoID = repo;
          const ICON_SVG = {
            share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="17.5" cy="6" r="2.5"/><circle cx="6.5" cy="12" r="2.5"/><circle cx="17.5" cy="18" r="2.5"/><path d="m8.8 10.8 6.4-3.4M8.8 13.2l6.4 3.4"/></svg>',
            rename: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4l10-10a2.5 2.5 0 0 0-3.5-3.5L4.5 16.5 4 20Z"/></svg>',
            move: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4l2 2.5h9A1.5 1.5 0 0 1 21 10v7.5A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5Z"/></svg>',
            trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9.5 7V5.5A1.5 1.5 0 0 1 11 4h2a1.5 1.5 0 0 1 1.5 1.5V7M6.5 7l.8 12a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4L17.5 7"/></svg>',
            more: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5.5" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="12" cy="18.5" r="1.7"/></svg>',
          };
          const appendIcon = (el, svg) => { el.insertAdjacentHTML('afterbegin', svg); };
          const mkMenuItem = (action, path, iconKey, label, extra = {}) => {
            const btn = document.createElement('button');
            btn.className = 'row-menu-item';
            btn.type = 'button';
            btn.setAttribute('role', 'menuitem');
            btn.dataset.itemAction = action;
            btn.dataset.itemPath = path;
            if (extra.name != null) btn.dataset.itemName = extra.name;
            appendIcon(btn, ICON_SVG[iconKey]);
            btn.append(document.createTextNode(label));
            return btn;
          };
          data.entries.forEach((entry) => {
            const name = entry.Name || entry.name || '';
            const p = entry.Path || entry.path || '';
            const type = (entry.Type || entry.type || 'file').toLowerCase();
            const isDir = type === 'dir';
            const row = document.createElement('article');
            row.className = 'file-row';
            row.dataset.fileName = name;
            row.dataset.filePath = p;
            row.dataset.fileType = isDir ? 'dir' : 'file';
            row.dataset.fileSize = Number(entry.Size ?? entry.size ?? 0) || 0;

            const icon = isDir ? '/static/icons/gcs-folder.svg' : '/static/icons/gcs-file.svg';
            const link = isDir ? `/dashboard?repo=${encodeURIComponent(repoID)}&path=${encodeURIComponent(p)}` : `/api/repos/${encodeURIComponent(repoID)}/download?path=${encodeURIComponent(p)}`;

            const label = document.createElement('label');
            label.className = 'file-check';
            label.setAttribute('aria-label', `Select ${name}`);
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.setAttribute('data-file-select', '');
            cb.dataset.fileSelect = '';
            const cbSpan = document.createElement('span');
            label.append(cb, cbSpan);

            const typeIcon = document.createElement('span');
            typeIcon.className = `file-type-icon${isDir ? ' folder-icon' : ''}`;
            typeIcon.setAttribute('aria-hidden', 'true');
            const img = document.createElement('img');
            img.src = icon;
            img.alt = '';
            img.width = 19;
            img.height = 19;
            typeIcon.appendChild(img);

            const main = document.createElement('div');
            main.className = 'file-main';
            const nameLink = document.createElement('a');
            nameLink.className = 'file-name';
            nameLink.href = link;
            nameLink.textContent = name;
            const meta = document.createElement('p');
            meta.className = 'file-meta';
            meta.textContent = isDir ? 'Folder' : 'File';
            main.append(nameLink, meta);

            const actions = document.createElement('div');
            actions.className = 'file-actions';
            const primary = document.createElement('a');
            primary.className = 'file-action file-action-primary';
            primary.href = link;
            primary.textContent = isDir ? 'Open' : 'Download';
            actions.appendChild(primary);

            const menu = document.createElement('div');
            menu.className = 'row-menu';
            menu.setAttribute('data-row-menu', '');
            menu.dataset.rowMenu = '';
            const trigger = document.createElement('button');
            trigger.className = 'row-menu-trigger';
            trigger.type = 'button';
            trigger.setAttribute('data-row-menu-toggle', '');
            trigger.dataset.rowMenuToggle = '';
            trigger.setAttribute('aria-haspopup', 'true');
            trigger.setAttribute('aria-expanded', 'false');
            trigger.setAttribute('aria-label', `More actions for ${name}`);
            trigger.title = 'More actions';
            appendIcon(trigger, ICON_SVG.more);

            const panel = document.createElement('div');
            panel.className = 'row-menu-panel';
            panel.setAttribute('data-row-menu-panel', '');
            panel.dataset.rowMenuPanel = '';
            panel.hidden = true;
            panel.setAttribute('role', 'menu');

            const shareAction = isDir ? 'share-folder' : 'share-file';
            const renameAction = isDir ? 'rename-folder' : 'rename-file';
            const moveAction = isDir ? 'move-folder' : 'move-file';
            panel.appendChild(mkMenuItem(shareAction, p, 'share', 'Share'));
            panel.appendChild(mkMenuItem(renameAction, p, 'rename', 'Rename', { name }));
            panel.appendChild(mkMenuItem(moveAction, p, 'move', 'Move', { name }));

            const sep = document.createElement('div');
            sep.className = 'row-menu-sep';
            sep.setAttribute('role', 'separator');
            panel.appendChild(sep);

            const form = document.createElement('form');
            form.method = 'post';
            form.action = isDir ? `/api/repos/${encodeURIComponent(repoID)}/folders/delete` : `/api/repos/${encodeURIComponent(repoID)}/files/delete`;
            form.setAttribute('data-confirm', isDir ? `Delete folder ${p} and all of its files? This cannot be undone.` : `Delete ${name} permanently?`);
            const hiddenPath = document.createElement('input');
            hiddenPath.type = 'hidden';
            hiddenPath.name = 'path';
            hiddenPath.value = p;
            const delBtn = document.createElement('button');
            delBtn.className = 'row-menu-item row-menu-item-danger';
            delBtn.type = 'submit';
            delBtn.setAttribute('role', 'menuitem');
            appendIcon(delBtn, ICON_SVG.trash);
            delBtn.append(document.createTextNode(isDir ? 'Delete folder' : 'Delete'));
            form.append(hiddenPath, delBtn);
            panel.appendChild(form);

            menu.append(trigger, panel);
            actions.appendChild(menu);
            row.append(label, typeIcon, main, actions);
            fileList.appendChild(row);
          });
          loadMoreBtn.dataset.offset = String(offset + data.entries.length);
          if (data.entries.length < 500 || offset + data.entries.length >= (data.total || Infinity)) {
            loadMoreBtn.hidden = true;
          } else {
            const total = data.total || loadMoreBtn.dataset.total;
            loadMoreBtn.textContent = `Load more — ${offset + data.entries.length} of ${total}`;
          }
          loadMoreBtn.disabled = false;
          delete loadMoreBtn.dataset.busy;
          window.dispatchEvent(new CustomEvent('gcs-entries-loaded'));
          document.dispatchEvent(new Event('gcs-rows-appended'));
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Load more failed';
        if (typeof window.gcsToast === 'function') window.gcsToast(msg); else window.alert(msg);
        loadMoreBtn.disabled = false; delete loadMoreBtn.dataset.busy;
      }
    });
  }

  // ---------------------------------------------------------------- row menus (delegated, keyboard accessible)
  let openMenu = null;
  const menuItems = (menu) => menu ? Array.from(menu.querySelectorAll('[data-row-menu-panel] .row-menu-item, [data-row-menu-panel] button, [data-row-menu-panel] [role="menuitem"]')).filter((el) => !el.disabled && el.offsetParent !== null) : [];
  const focusMenuItem = (menu, index) => {
    const items = menuItems(menu);
    if (!items.length) return;
    const i = ((index % items.length) + items.length) % items.length;
    try { items[i].focus(); } catch (_) {}
  };
  const closeMenu = (menu, restoreFocus = false) => {
    if (!menu) return;
    const panel = menu.querySelector('[data-row-menu-panel]');
    const trigger = menu.querySelector('[data-row-menu-toggle]');
    if (panel) panel.hidden = true;
    if (trigger) {
      trigger.setAttribute('aria-expanded', 'false');
      if (restoreFocus && typeof trigger.focus === 'function') {
        try { trigger.focus(); } catch (_) {}
      }
    }
    menu.removeAttribute('data-open');
    if (openMenu === menu) openMenu = null;
  };
  const closeAllMenus = (except, restoreFocus = false) => {
    document.querySelectorAll('[data-row-menu][data-open="true"]').forEach((menu) => {
      if (menu !== except) closeMenu(menu, restoreFocus && menu === openMenu);
    });
  };
  const openMenuPanel = (menu, trigger) => {
    const panel = menu.querySelector('[data-row-menu-panel]');
    if (!panel) return;
    closeAllMenus(menu);
    panel.hidden = false;
    menu.setAttribute('data-open', 'true');
    trigger.setAttribute('aria-expanded', 'true');
    openMenu = menu;
    focusMenuItem(menu, 0);
  };

  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-row-menu-toggle]');
    if (trigger) {
      const menu = trigger.closest('[data-row-menu]');
      if (!menu) return;
      const panel = menu.querySelector('[data-row-menu-panel]');
      if (!panel) return;
      event.preventDefault();
      event.stopPropagation();
      const isOpen = !panel.hidden;
      if (isOpen) { closeMenu(menu, true); return; }
      openMenuPanel(menu, trigger);
      return;
    }
    if (!event.target.closest('[data-row-menu]')) closeAllMenus(null);
  });

  document.addEventListener('keydown', (event) => {
    if (!openMenu) return;
    const key = event.key;
    if (key === 'Escape') {
      event.preventDefault();
      closeMenu(openMenu, true);
      return;
    }
    if (!openMenu.contains(event.target)) return;
    const items = menuItems(openMenu);
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if (key === 'ArrowDown') {
      event.preventDefault();
      focusMenuItem(openMenu, (idx < 0 ? 0 : idx + 1));
    } else if (key === 'ArrowUp') {
      event.preventDefault();
      focusMenuItem(openMenu, (idx < 0 ? items.length - 1 : idx - 1));
    } else if (key === 'Home') {
      event.preventDefault();
      focusMenuItem(openMenu, 0);
    } else if (key === 'End') {
      event.preventDefault();
      focusMenuItem(openMenu, items.length - 1);
    } else if (key === 'Tab') {
      // Close on tab-out to avoid focus getting lost behind hidden content
      closeMenu(openMenu, false);
    }
  });

  document.addEventListener('click', (event) => {
    const item = event.target.closest('[data-row-menu-panel] .row-menu-item, [data-row-menu-panel] form');
    if (!item) return;
    const menu = item.closest('[data-row-menu]');
    if (menu) window.setTimeout(() => closeMenu(menu, false), 0);
  });

  // ---------------------------------------------------------------- drag & drop move
  (() => {
    const rowOf = (target) => (target && target.closest ? target.closest('[data-file-row]') : null);
    const listOf = (target) => (target && target.closest ? target.closest('[data-file-list][data-upload-dropzone]') : null);
    const pathOf = (row) => String((row && row.dataset.filePath) || '').trim();
    const isDirRow = (row) => String((row && row.dataset.fileType) || '').toLowerCase() === 'dir';
    let source = null;

    const clearMarks = () => {
      document.querySelectorAll('.is-dragging, .is-drop-target').forEach((el) => {
        el.classList.remove('is-dragging');
        el.classList.remove('is-drop-target');
      });
    };
    const canDropInto = (targetRow) => {
      if (!source || !targetRow) return false;
      const from = pathOf(source);
      const into = pathOf(targetRow);
      if (!from || !into) return false;
      if (!isDirRow(targetRow)) return false;
      if (isDirRow(source) && (into === from || into.startsWith(from + '/'))) return false;
      return true;
    };

    const markDraggable = () => {
      document.querySelectorAll('[data-file-list][data-upload-dropzone] [data-file-row]').forEach((row) => {
        row.draggable = Boolean(pathOf(row));
      });
    };
    markDraggable();
    window.addEventListener('gcs-entries-loaded', markDraggable);
    window.addEventListener('gcs-rows-appended', markDraggable);

    document.addEventListener('dragstart', (event) => {
      const row = rowOf(event.target);
      if (!row || !listOf(event.target) || !pathOf(row)) return;
      source = row;
      row.classList.add('is-dragging');
      const transfer = event.dataTransfer;
      if (!transfer) return;
      transfer.effectAllowed = 'move';
      try { transfer.setData('text/plain', pathOf(row)); } catch (_) { /* ignore */ }
    });

    document.addEventListener('dragover', (event) => {
      if (!source || !listOf(event.target)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      const row = rowOf(event.target);
      document.querySelectorAll('.is-drop-target').forEach((el) => el.classList.remove('is-drop-target'));
      if (canDropInto(row)) row.classList.add('is-drop-target');
    });

    document.addEventListener('dragleave', (event) => {
      if (!source) return;
      if (!listOf(event.relatedTarget)) document.querySelectorAll('.is-drop-target').forEach((el) => el.classList.remove('is-drop-target'));
    });

    document.addEventListener('drop', async (event) => {
      if (!source || !listOf(event.target)) return;
      event.preventDefault();
      const from = pathOf(source);
      const sourceIsDir = isDirRow(source);
      const row = rowOf(event.target);
      const into = canDropInto(row) ? pathOf(row) : '';
      clearMarks();
      source = null;
      if (!from) return;
      const destination = into ? `${into}/${from.split('/').pop()}` : from.split('/').pop();
      if (!destination || destination === from) return;
      const kind = sourceIsDir ? 'folders' : 'files';
      const body = new URLSearchParams({ path: from, new_path: destination });
      try {
        const repoID = document.querySelector('input[name="repository_id"]')?.value || '';
        const response = await fetch(`/api/repos/${encodeURIComponent(repoID)}/${kind}/move`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
          body,
        });
        if (!response.ok) throw new Error('That item could not be moved.');
        window.location.reload();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Move failed';
        if (typeof window.gcsToast === 'function') window.gcsToast(msg); else window.alert(msg);
      }
    });

    document.addEventListener('dragend', () => {
      clearMarks();
      source = null;
    });
  })();

  // ---------------------------------------------------------------- delete forms (fetch + reload)
  document.addEventListener('submit', async (e) => {
    const form = e.target.closest('form[data-confirm],form[data-confirm-name]');
    if (!form || e.defaultPrevented) return;
    const action = form.getAttribute('action') || '';
    if (!action.includes('/files/delete') && !action.includes('/folders/delete') && !action.includes('/delete')) return;
    e.preventDefault();
    if (form.dataset.busy === '1') return;
    form.dataset.busy = '1';
    const btn = form.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    const resetForm = () => { form.dataset.busy = ''; if (btn) btn.disabled = false; };
    const typedName = form.getAttribute('data-confirm-name');
    if (typedName) {
      const answer = await (window.gcsPrompt ? window.gcsPrompt({
        title: 'Confirm permanent delete',
        message: `To permanently delete "${typedName}" and all of its files, type its exact name to confirm.`,
        label: 'Folder name',
        value: '',
        confirmText: 'Delete permanently',
        cancelText: 'Cancel',
        required: true,
      }) : Promise.resolve(window.prompt(`To permanently delete "${typedName}" and all of its files, type its exact name to confirm.`)));
      if (answer === null || String(answer).trim() !== typedName) { resetForm(); return; }
    } else {
      const message = form.getAttribute('data-confirm') || 'Are you sure?';
      const ok = await (window.gcsConfirm ? window.gcsConfirm({
        title: 'Confirm delete',
        message,
        confirmText: 'Delete',
        cancelText: 'Cancel',
        danger: true,
      }) : Promise.resolve(window.confirm(message)));
      if (!ok) { resetForm(); return; }
    }
    try {
      const fd = new FormData(form);
      const body = new URLSearchParams(fd);
      const resp = await fetch(action, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data.error || 'Delete failed');
      window.location.reload();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Delete failed';
      if (typeof window.gcsToast === 'function') window.gcsToast(msg); else window.alert(msg);
      resetForm();
    }
  });
})();

  // Item actions: share / rename / move (delegated, survives DOM replacement)
  (() => {
    const repoFromPage = () => document.querySelector('input[name="repository_id"]')?.value || new URL(window.location.href).searchParams.get('repo') || '';
    const responseError = async (response, fallback) => {
      try { const body = await response.json(); if (body && body.error) return body.error; } catch (_) { /* fallback */ }
      return fallback;
    };
    const baseName = (value) => String(value || '').split('/').pop() || '';
    const softReload = async () => {
      const url = new URL(window.location.href);
      url.searchParams.set('_', Date.now().toString());
      try {
        const resp = await fetch(url.toString(), { credentials: 'same-origin', headers: { Accept: 'text/html' } });
        if (!resp.ok) throw new Error('soft reload failed');
        window.location.reload();
      } catch (_) {
        window.location.reload();
      }
    };

    const createShare = async (button) => {
      if (button.dataset.busy === "1") return;
      const repository = button.dataset.itemRepository || repoFromPage();
      const kind = (button.dataset.itemAction || "").endsWith("folder") ? "folder" : "file";
      const itemPath = button.dataset.itemPath || "";
      button.dataset.busy = "1";
      try {
      const rawDays = await (window.gcsPrompt ? window.gcsPrompt({
        title: 'Create share link',
        message: 'Choose how long the public link should remain active.',
        label: 'Expiration (days, 1-90)',
        value: '30',
        confirmText: 'Create link',
        cancelText: 'Cancel',
        required: true,
      }) : Promise.resolve(window.prompt("Link expiration in days (1-90):", "30")));
      if (rawDays === null) return;
      const days = Number(rawDays);
      if (!Number.isInteger(days) || days < 1 || days > 90) { if (typeof window.gcsToast === 'function') window.gcsToast('Enter a whole number from 1 to 90.'); else window.alert('Enter a whole number from 1 to 90.'); return; }
      button.disabled = true;
      try {
        const response = await fetch(`/api/repos/${encodeURIComponent(repository)}/shares`, {
          method: "POST", credentials: "same-origin",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          body: JSON.stringify({ kind, path: itemPath, ttl_seconds: days * 86400 }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "The share link could not be created.");
        const absolute = new URL(data.url, window.location.origin).href;
        try {
          if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(absolute);
          else { const ta=document.createElement("textarea"); ta.value=absolute; ta.style.position="fixed"; ta.style.opacity="0"; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); }
          if (typeof window.gcsToast === 'function') window.gcsToast('Share link copied.'); else window.alert(`Share link copied:\n${absolute}`);
        } catch (_) {
          if (window.gcsPrompt) {
            await window.gcsPrompt({
              title: 'Copy share link',
              message: 'Clipboard access is unavailable. Copy the link below:',
              label: 'Share link',
              value: absolute,
              confirmText: 'Done',
              cancelText: 'Close',
              required: false,
            });
          } else {
            window.prompt("Copy this share link:", absolute);
          }
        }
        window.dispatchEvent(new Event("gcs-shares-changed"));
      } catch (error) {
        const msg = error instanceof Error ? error.message : "The share link could not be created.";
        if (typeof window.gcsToast === 'function') window.gcsToast(msg); else window.alert(msg);
      } finally { button.disabled = false; }
      } catch (error) {
        const msg = error instanceof Error ? error.message : "The share link could not be created.";
        if (typeof window.gcsToast === 'function') window.gcsToast(msg); else window.alert(msg);
      } finally { delete button.dataset.busy; }
    };

    const mutation = async (button, action, itemPath) => {
      if (button.dataset.busy === "1") return;
      const repositoryID = repoFromPage();
      if (!repositoryID) return;
      const isRename = action.startsWith('rename');
      const isFolder = action.startsWith("rename-folder") || action.startsWith("move-folder");
      const endpointType = isFolder ? "folders" : "files";
      const endpointAction = isRename ? 'rename' : 'move';
      const endpoint = `/api/repos/${encodeURIComponent(repositoryID)}/${endpointType}/${endpointAction}`;
      const promptLabel = isRename ? `New name for ${baseName(itemPath)}` : `New full path for ${itemPath}`;
      const value = await (window.gcsPrompt ? window.gcsPrompt({
        title: isRename ? 'Rename item' : 'Move item',
        message: promptLabel,
        label: isRename ? 'New name' : 'New path',
        value: isRename ? baseName(itemPath) : itemPath,
        confirmText: 'Continue',
        cancelText: 'Cancel',
        required: true,
      }) : Promise.resolve(window.prompt(promptLabel + ':', isRename ? baseName(itemPath) : itemPath)));
      if (value === null || !String(value).trim()) return;
      const ok = await (window.gcsConfirm ? window.gcsConfirm({
        title: isRename ? 'Confirm rename' : 'Confirm move',
        message: isRename ? `Rename ${itemPath} to ${String(value).trim()}?` : `Move ${itemPath} to ${String(value).trim()}?`,
        confirmText: isRename ? 'Rename' : 'Move',
        cancelText: 'Cancel',
        danger: false,
      }) : Promise.resolve(window.confirm(isRename ? `Rename ${itemPath} to ${String(value).trim()}?` : `Move ${itemPath} to ${String(value).trim()}?`)));
      if (!ok) return;
      button.dataset.busy = "1";
      button.disabled = true;
      const body = new URLSearchParams({ path: itemPath });
      body.set(isRename ? 'new_name' : 'new_path', String(value).trim());
      try {
        const response = await fetch(endpoint, { method: "POST", credentials: "same-origin", headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" }, body });
        if (!response.ok) throw new Error(await responseError(response, "The item could not be changed."));
        softReload();
      } catch (error) {
        button.disabled = false; delete button.dataset.busy;
        const msg = error instanceof Error ? error.message : "The item could not be changed.";
        if (typeof window.gcsToast === 'function') window.gcsToast(msg); else window.alert(msg);
      }
    };

    document.addEventListener("click", (e) => {
      const button = e.target.closest("[data-item-action]");
      if (!button) return;
      const action = button.dataset.itemAction || "";
      if (action === "rename-root-folder") {
        (async () => {
          try {
            const currentName = button.dataset.itemName || "";
            const repository = button.dataset.itemRepository || repoFromPage();
            const newName = await (window.gcsPrompt ? window.gcsPrompt({
              title: 'Rename folder',
              message: `New name for ${currentName}`,
              label: 'New name',
              value: currentName,
              confirmText: 'Continue',
              cancelText: 'Cancel',
              required: true,
            }) : Promise.resolve(window.prompt(`New name for ${currentName}:`, currentName)));
            if (newName === null || !String(newName).trim()) return;
            const okRename = await (window.gcsConfirm ? window.gcsConfirm({
              title: 'Confirm rename',
              message: `Rename ${currentName} to ${String(newName).trim()}?`,
              confirmText: 'Rename',
              cancelText: 'Cancel',
              danger: false,
            }) : Promise.resolve(window.confirm(`Rename ${currentName} to ${String(newName).trim()}?`)));
            if (!okRename) return;
            if (button.dataset.busy === "1") return;
            button.dataset.busy = "1";
            button.disabled = true;
            const body = new URLSearchParams({ new_name: String(newName).trim() });
            try {
              const response = await fetch(`/api/repos/${encodeURIComponent(repository)}/folders/rename`, { method: "POST", credentials: "same-origin", headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" }, body });
              if (!response.ok) throw new Error(await responseError(response, "The folder could not be renamed."));
              softReload();
            } catch (error) {
              button.disabled = false; delete button.dataset.busy;
              const msg = error instanceof Error ? error.message : "The folder could not be renamed.";
              if (typeof window.gcsToast === 'function') window.gcsToast(msg); else window.alert(msg);
            }
          } catch (error) {
            delete button.dataset.busy;
            button.disabled = false;
            const msg = error instanceof Error ? error.message : "The folder could not be renamed.";
            if (typeof window.gcsToast === 'function') window.gcsToast(msg); else window.alert(msg);
          }
        })();
        return;
      }
      if (action === "share-file" || action === "share-folder") { void createShare(button).catch((error) => { const msg = error instanceof Error ? error.message : "The share link could not be created."; if (typeof window.gcsToast === 'function') window.gcsToast(msg); else window.alert(msg); }); return; }
      if (action === "rename-file" || action === "rename-folder" || action === "move-file" || action === "move-folder") {
        void mutation(button, action, button.dataset.itemPath || "").catch((error) => { const msg = error instanceof Error ? error.message : "The item could not be changed."; if (typeof window.gcsToast === 'function') window.gcsToast(msg); else window.alert(msg); });
      }
    });
  })();
