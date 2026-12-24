const TRACK_SORT_MODES = [
  'manual',
  'added-desc',
  'added-asc',
  'title-asc',
  'title-desc',
  'album-asc',
  'album-desc',
  'plays-desc',
  'plays-asc',
  'duration-asc',
  'duration-desc'
];

function parsePlaysNumber(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (!raw) return 0;
  const s = String(raw).trim().toUpperCase().replace(/\s+/g, '');
  const m = s.match(/^([\d.,]+)([KMB])?$/);
  if (m) {
    const num = parseFloat(m[1].replace(/,/g, ''));
    if (!Number.isFinite(num)) return 0;
    if (m[2] === 'B') return Math.round(num * 1000000000);
    if (m[2] === 'M') return Math.round(num * 1000000);
    if (m[2] === 'K') return Math.round(num * 1000);
    return Math.round(num);
  }
  const digits = s.replace(/[^\d]/g, '');
  return digits ? parseInt(digits, 10) || 0 : 0;
}

function getTrackPlaysValue(t) {
  if (!t || typeof t !== 'object') return 0;
  let best = Math.max(
    Number(t.playCount || 0) || 0,
    Number(t.plays || 0) || 0,
    Number(t.listeners || 0) || 0
  );
  if (typeof window !== 'undefined' && window.globalPlayCountCache && typeof window.globalPlayCountCache.get === 'function') {
    const rawKey = ((t.artist || '') + ':::' + (t.title || '')).toLowerCase().trim();
    const rawCached = Number(window.globalPlayCountCache.get(rawKey) || 0) || 0;
    if (rawCached > best) best = rawCached;
    const cleanTitle = (t.title || '').replace(/\[.*?\]|\(.*?\)/g, '').replace(/official\s*(music)?\s*video|official\s*audio|lyrics|hd|4k|remastered|visualizer/gi, '').trim();
    const cleanArtist = (t.artist || '').replace(/\[.*?\]|\(.*?\)/g, '').replace(/- topic|vevo|records|official/gi, '').trim();
    const cleanKey = (cleanArtist + ':::' + cleanTitle).toLowerCase();
    const cleanCached = Number(window.globalPlayCountCache.get(cleanKey) || 0) || 0;
    if (cleanCached > best) best = cleanCached;
  }
  if (!best && (t.listenersText || t.playsText)) {
    best = parsePlaysNumber(t.listenersText || t.playsText);
  }
  return best;
}

function sortTracks(tracks, mode) {
  const list = Array.isArray(tracks) ? tracks.slice() : [];
  if (!mode || mode === 'manual' || !TRACK_SORT_MODES.includes(mode)) return list;

  if (mode === 'added-desc' || mode === 'added-asc') {
    const dir = mode === 'added-desc' ? -1 : 1;
    return list.sort((a, b) => {
      const at = a && typeof a.addedAt === 'number' ? a.addedAt : 0;
      const bt = b && typeof b.addedAt === 'number' ? b.addedAt : 0;
      if (at === bt) return 0;
      return at < bt ? -dir : dir;
    });
  }

  if (mode === 'title-asc' || mode === 'title-desc') {
    const dir = mode === 'title-asc' ? 1 : -1;
    return list.sort((a, b) => {
      const av = (a && a.title ? String(a.title) : '').trim();
      const bv = (b && b.title ? String(b.title) : '').trim();
      if (!av && !bv) return 0;
      if (!av) return 1;
      if (!bv) return -1;
      return av.localeCompare(bv, undefined, { sensitivity: 'base', numeric: true }) * dir;
    });
  }

  if (mode === 'album-asc' || mode === 'album-desc') {
    const dir = mode === 'album-asc' ? 1 : -1;
    return list.sort((a, b) => {
      const av = (a && a.album ? String(a.album) : '').trim();
      const bv = (b && b.album ? String(b.album) : '').trim();
      if (!av && !bv) return 0;
      if (!av) return 1;
      if (!bv) return -1;
      return av.localeCompare(bv, undefined, { sensitivity: 'base', numeric: true }) * dir;
    });
  }

  if (mode === 'plays-desc' || mode === 'plays-asc') {
    const dir = mode === 'plays-desc' ? -1 : 1;
    return list.sort((a, b) => {
      const av = getTrackPlaysValue(a);
      const bv = getTrackPlaysValue(b);
      if (av === bv) return 0;
      if (!av) return 1;
      if (!bv) return -1;
      return av < bv ? -dir : dir;
    });
  }

  if (mode === 'duration-asc' || mode === 'duration-desc') {
    const dir = mode === 'duration-asc' ? 1 : -1;
    return list.sort((a, b) => {
      const av = Number(a && a.duration) || 0;
      const bv = Number(b && b.duration) || 0;
      if (av === bv) return 0;
      if (!av) return 1;
      if (!bv) return -1;
      return av < bv ? -dir : dir;
    });
  }

  return list;
}

function backfillAddedAt(tracks, newestFirst) {
  if (!Array.isArray(tracks)) return tracks;
  const now = Date.now();
  let changed = false;
  const list = tracks.map((t, i) => {
    if (!t || typeof t.addedAt === 'number') return t;
    changed = true;
    return { ...t, addedAt: now - (newestFirst ? i : tracks.length - i) * 1000 };
  });
  return changed ? list : tracks;
}

function enableTrackSort(containerOrOpts, onReorderCb) {
  let container = null;
  let onReorder = null;
  let isFilterActive = null;
  let getSelectedIndices = null;
  let onBulkReorder = null;

  if (containerOrOpts && containerOrOpts.nodeType) {
    container = containerOrOpts;
    onReorder = onReorderCb;
  } else if (containerOrOpts && containerOrOpts.container) {
    container = containerOrOpts.container;
    onReorder = onReorderCb || containerOrOpts.onReorder || containerOrOpts.setOrder;
    isFilterActive = containerOrOpts.isFilterActive;
    getSelectedIndices = typeof containerOrOpts.getSelectedIndices === 'function' ? containerOrOpts.getSelectedIndices : null;
    onBulkReorder = typeof containerOrOpts.onBulkReorder === 'function' ? containerOrOpts.onBulkReorder : null;
  }
  if (!container) return;

  let draggedItem = null;
  let startX = 0;
  let startY = 0;
  let lastClientY = 0;
  let scrollEl = null;
  let activePointerId = null;
  let isDragging = false;
  let rafId = 0;
  let suppressClick = false;
  let fromIdx = -1;
  let toIdx = -1;
  let savedBaseTrackIdx = 0;
  let items = [];
  let originalOrder = [];
  let isMultiDrag = false;
  let multiSelectedIndices = [];
  let multiCompanions = [];
  let dragBadgeEl = null;

  const isPerfMode = () => typeof document !== 'undefined' && document.body && document.body.classList.contains('perf');

  const getRowTop = (row) => {
    const cTop = container.getBoundingClientRect().top;
    return cTop + (row.offsetTop - container.offsetTop);
  };

  const clearRowFlip = (el) => {
    if (!el) return;
    if (el._flipAnim) {
      try { el._flipAnim.cancel(); } catch (_) {}
      el._flipAnim = null;
    }
    el.style.removeProperty('transform');
    el.style.removeProperty('transition');
  };

  const animateRowSwap = (pairs) => {
    if (isPerfMode() || !Array.isArray(pairs) || pairs.length === 0) return;
    pairs.forEach(({ el, prevTop }) => {
      if (!el || typeof el.animate !== 'function') return;
      const deltaY = prevTop - el.getBoundingClientRect().top;
      if (Math.abs(deltaY) < 0.5) return;
      if (el._flipAnim) {
        try { el._flipAnim.cancel(); } catch (_) {}
        el._flipAnim = null;
      }
      el._flipAnim = el.animate(
        [
          { transform: `translate3d(0, ${deltaY}px, 0)` },
          { transform: 'translate3d(0, 0, 0)' }
        ],
        { duration: 185, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      );
      el._flipAnim.onfinish = () => { el._flipAnim = null; };
      el._flipAnim.oncancel = () => { el._flipAnim = null; };
    });
  };

  const refreshTrackNumbers = () => {
    const rows = container.querySelectorAll('.track-row');
    rows.forEach((r, i) => {
      r.dataset.trackIndex = String(savedBaseTrackIdx + i);
      const num = r.querySelector('.track-num-text, .track-row-index');
      if (num) num.textContent = String(savedBaseTrackIdx + i + 1);
    });
  };

  const stopAutoScroll = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  window.addEventListener('click', (e) => {
    if (suppressClick) {
      e.stopImmediatePropagation();
      e.preventDefault();
      suppressClick = false;
    }
  }, true);

  function swapInPlace() {
    if (!draggedItem || !isDragging || items.length <= 1) return;
    let curIdx = items.indexOf(draggedItem);
    if (curIdx === -1) return;

    const touched = new Map();
    const recordVisual = (el) => {
      if (!el || touched.has(el)) return;
      touched.set(el, el.getBoundingClientRect().top);
    };

    while (curIdx > 0) {
      const prevEl = items[curIdx - 1];
      const prevMid = getRowTop(prevEl) + (prevEl.offsetHeight / 2);
      if (lastClientY < prevMid) {
        recordVisual(draggedItem);
        recordVisual(prevEl);
        container.insertBefore(draggedItem, prevEl);
        items[curIdx] = prevEl;
        items[curIdx - 1] = draggedItem;
        curIdx--;
      } else {
        break;
      }
    }

    while (curIdx < items.length - 1) {
      const nextEl = items[curIdx + 1];
      const nextMid = getRowTop(nextEl) + (nextEl.offsetHeight / 2);
      if (lastClientY > nextMid) {
        recordVisual(draggedItem);
        recordVisual(nextEl);
        container.insertBefore(nextEl, draggedItem);
        items[curIdx] = nextEl;
        items[curIdx + 1] = draggedItem;
        curIdx++;
      } else {
        break;
      }
    }

    if (touched.size > 0) {
      const pairs = [];
      touched.forEach((prevTop, el) => {
        if (el._flipAnim) {
          try { el._flipAnim.cancel(); } catch (_) {}
          el._flipAnim = null;
        }
        pairs.push({ el, prevTop });
      });
      animateRowSwap(pairs);
    }

    if (curIdx !== toIdx) {
      toIdx = curIdx;
      refreshTrackNumbers();
    }
  }

  function autoScrollLoop() {
    if (!isDragging || !scrollEl) {
      rafId = 0;
      return;
    }
    if (typeof scrollEl.getBoundingClientRect === 'function') {
      const rect = scrollEl.getBoundingClientRect();
      const edge = 48;
      let speed = 0;
      if (lastClientY < rect.top + edge) {
        const factor = Math.max(0, Math.min(1, (rect.top + edge - lastClientY) / edge));
        speed = -Math.round(3 + factor * 12);
      } else if (lastClientY > rect.bottom - edge) {
        const factor = Math.max(0, Math.min(1, (lastClientY - (rect.bottom - edge)) / edge));
        speed = Math.round(3 + factor * 12);
      }
      if (speed !== 0) {
        const prev = scrollEl.scrollTop;
        scrollEl.scrollTop += speed;
        if (scrollEl.scrollTop !== prev) {
          swapInPlace();
        }
      }
    }
    rafId = requestAnimationFrame(autoScrollLoop);
  }

  function restoreOriginalOrder() {
    if (!originalOrder.length) return;
    const frag = document.createDocumentFragment();
    originalOrder.forEach(el => {
      if (el && el.parentElement === container) {
        clearRowFlip(el);
        frag.appendChild(el);
      }
    });
    container.appendChild(frag);
    refreshTrackNumbers();
  }

  function startDrag() {
    if (!draggedItem || isDragging) return;
    isDragging = true;
    suppressClick = true;

    scrollEl = container.closest('.content-view, .main-content, #main-content') || document.scrollingElement || document.documentElement;
    container.classList.add('cascade-done', 'no-enter-anim');
    container.dataset.isDraggingTrack = '1';
    container._isDraggingReorder = true;
    container.style.userSelect = 'none';
    container.style.cursor = 'grabbing';

    try {
      if (activePointerId !== null && draggedItem.setPointerCapture) {
        draggedItem.setPointerCapture(activePointerId);
      }
    } catch (_) {}

    items = Array.from(container.querySelectorAll('.track-row')).filter(el => el.parentElement === container);
    originalOrder = items.slice();
    const baseTrackIdx = items.length > 0 ? (parseInt(items[0].dataset.trackIndex, 10) || 0) : 0;
    savedBaseTrackIdx = baseTrackIdx;
    fromIdx = items.indexOf(draggedItem);
    toIdx = fromIdx;

    isMultiDrag = false;
    multiSelectedIndices = [];
    multiCompanions = [];
    if (dragBadgeEl && dragBadgeEl.parentNode) {
      dragBadgeEl.remove();
    }
    dragBadgeEl = null;

    const realStartIdx = savedBaseTrackIdx + fromIdx;
    if (getSelectedIndices && onBulkReorder) {
      const rawSel = getSelectedIndices();
      if (Array.isArray(rawSel) && rawSel.length > 1) {
        const uniqSorted = Array.from(new Set(rawSel.filter(n => typeof n === 'number' && n >= 0))).sort((a, b) => a - b);
        if (uniqSorted.length > 1 && uniqSorted.includes(realStartIdx)) {
          isMultiDrag = true;
          multiSelectedIndices = uniqSorted;
          const selSet = new Set(uniqSorted);
          items.forEach(el => {
            if (el === draggedItem) return;
            const rIdx = parseInt(el.dataset.trackIndex, 10);
            if (Number.isFinite(rIdx) && selSet.has(rIdx)) {
              multiCompanions.push(el);
            }
          });
        }
      }
    }

    rafId = requestAnimationFrame(autoScrollLoop);
  }

  function finishDrag(cancelled) {
    stopAutoScroll();
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
    window.removeEventListener('keydown', onKeyDown, true);

    delete container.dataset.isDraggingTrack;

    if (!draggedItem) return;

    const item = draggedItem;
    const currentActiveId = activePointerId;
    const wasDragging = isDragging;
    const startI = fromIdx;
    const endI = toIdx;
    const baseTrackIdx = savedBaseTrackIdx;
    const didMultiDrag = isMultiDrag;
    const draggedSelIndices = multiSelectedIndices.slice();

    draggedItem = null;
    activePointerId = null;
    isDragging = false;
    isMultiDrag = false;
    multiSelectedIndices = [];
    multiCompanions = [];

    try {
      if (currentActiveId !== null && item.hasPointerCapture && item.hasPointerCapture(currentActiveId)) {
        item.releasePointerCapture(currentActiveId);
      }
    } catch (_) {}

    if (dragBadgeEl && dragBadgeEl.parentNode) {
      dragBadgeEl.remove();
    }
    dragBadgeEl = null;

    if (wasDragging) {
      items.forEach(clearRowFlip);
      container.style.userSelect = '';
      container.style.cursor = '';

      if (cancelled) {
        restoreOriginalOrder();
      } else {
        container.classList.add('no-enter-anim');
        if (startI !== -1 && endI !== -1 && startI !== endI) {
          const realFromIdx = baseTrackIdx + startI;
          const realToIdx = baseTrackIdx + endI;
          if (didMultiDrag && typeof onBulkReorder === 'function') {
            restoreOriginalOrder();
            onBulkReorder(draggedSelIndices, realToIdx, realFromIdx);
          } else {
            refreshTrackNumbers();
            if (typeof onReorder === 'function') {
              onReorder(realFromIdx, realToIdx);
            }
          }
        } else {
          refreshTrackNumbers();
        }
      }

      container._isDraggingReorder = false;
      setTimeout(() => { suppressClick = false; }, 100);
    } else {
      container._isDraggingReorder = false;
      suppressClick = false;
    }

    items = [];
    originalOrder = [];
    fromIdx = -1;
    toIdx = -1;
  }

  function onPointerUp() {
    finishDrag(false);
  }

  function onPointerCancel() {
    finishDrag(true);
  }

  function onKeyDown(e) {
    if (e.key === 'Escape' && isDragging) {
      e.preventDefault();
      finishDrag(true);
    }
  }

  function onPointerDown(e) {
    if (e.button !== 0) return;
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (isFilterActive && isFilterActive()) return;

    const item = e.target.closest('.track-row');
    if (!item || item.parentElement !== container) return;

    if (e.target.closest('button, input, select, textarea, a, .tg-select-check, .btn-icon-pill, .track-fav, .track-download-btn, .btn-rename-p, .btn-delete-p, .row-menu-btn, .track-menu-btn, .track-row-menu-btn, .track-more-btn')) return;

    draggedItem = item;
    startX = e.clientX;
    startY = e.clientY;
    lastClientY = e.clientY;
    activePointerId = e.pointerId;
    isDragging = false;

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('keydown', onKeyDown, true);
  }

  function onPointerMove(e) {
    if (!draggedItem) return;
    lastClientY = e.clientY;

    if (!isDragging) {
      const dy = Math.abs(e.clientY - startY);
      const dx = Math.abs(e.clientX - startX);
      if (dy >= 5 && dy >= dx * 0.65) {
        startDrag();
      } else {
        return;
      }
    }

    swapInPlace();
  }

  container.addEventListener('pointerdown', onPointerDown);
}

const initTrackSort = enableTrackSort;

if (typeof window !== 'undefined') {
  window.TRACK_SORT_MODES = TRACK_SORT_MODES;
  window.sortTracks = sortTracks;
  window.backfillAddedAt = backfillAddedAt;
  window.enableTrackSort = enableTrackSort;
  window.initTrackSort = initTrackSort;
}

if (typeof module !== 'undefined') {
  module.exports = { TRACK_SORT_MODES, sortTracks, backfillAddedAt, enableTrackSort, initTrackSort };
}
