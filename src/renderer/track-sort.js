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
  let startScrollTop = 0;
  let scrollEl = null;
  let activePointerId = null;
  let isDragging = false;
  let pressTimer = null;
  let rafId = null;
  let suppressClick = false;
  let fromIdx = -1;
  let toIdx = -1;
  let savedBaseTrackIdx = 0;
  let itemMetrics = [];
  let items = [];
  let draggedHeight = 0;
  let draggedStartTop = 0;
  let isMultiDrag = false;
  let multiSelectedIndices = [];
  let multiCompanions = [];
  let dragBadgeEl = null;

  window.addEventListener('click', (e) => {
    if (suppressClick) {
      e.stopImmediatePropagation();
      e.preventDefault();
      suppressClick = false;
    }
  }, true);

  function autoScrollLoop() {
    if (!isDragging || !scrollEl) return;
    if (typeof scrollEl.getBoundingClientRect === 'function') {
      const rect = scrollEl.getBoundingClientRect();
      const edge = 70;
      let speed = 0;
      if (lastClientY < rect.top + edge) {
        const factor = Math.max(0, Math.min(1, (rect.top + edge - lastClientY) / edge));
        speed = -Math.round(3 + factor * 15);
      } else if (lastClientY > rect.bottom - edge) {
        const factor = Math.max(0, Math.min(1, (lastClientY - (rect.bottom - edge)) / edge));
        speed = Math.round(3 + factor * 15);
      }
      if (speed !== 0) {
        scrollEl.scrollTop += speed;
        updatePosition();
      }
    }
    rafId = requestAnimationFrame(autoScrollLoop);
  }

  function updatePosition() {
    if (!draggedItem || !isDragging) return;
    const currentScroll = scrollEl ? scrollEl.scrollTop : 0;
    const dy = (lastClientY - startY) + (currentScroll - startScrollTop);
    draggedItem.style.setProperty('transform', `translate3d(0, ${dy}px, 0) scale(1.02)`, 'important');

    if (itemMetrics.length <= 1) return;

    const currentCenter = draggedStartTop + (draggedHeight / 2) + dy;
    let newTarget = 0;
    for (let i = 0; i < itemMetrics.length; i++) {
      const m = itemMetrics[i];
      const mid = m.top + (m.height / 2);
      if (currentCenter > mid) {
        newTarget = i;
      }
    }
    newTarget = Math.max(0, Math.min(newTarget, itemMetrics.length - 1));

    if (newTarget !== toIdx) {
      toIdx = newTarget;
      const shiftDistance = (itemMetrics.length > 1 && Math.abs(itemMetrics[1].top - itemMetrics[0].top) > 0)
        ? Math.abs(itemMetrics[1].top - itemMetrics[0].top)
        : draggedHeight;

      const isPerf = typeof document !== 'undefined' && document.body && document.body.classList.contains('perf');
      itemMetrics.forEach(metric => {
        if (metric.el === draggedItem) return;
        if (fromIdx < toIdx) {
          if (metric.index > fromIdx && metric.index <= toIdx) {
            metric.el.style.setProperty('transform', `translate3d(0, -${shiftDistance}px, 0)`, 'important');
            metric.el.style.transition = isPerf ? '' : 'transform 180ms cubic-bezier(0.2, 0, 0, 1)';
          } else {
            metric.el.style.removeProperty('transform');
            metric.el.style.transition = isPerf ? '' : 'transform 180ms cubic-bezier(0.2, 0, 0, 1)';
          }
        } else if (fromIdx > toIdx) {
          if (metric.index >= toIdx && metric.index < fromIdx) {
            metric.el.style.setProperty('transform', `translate3d(0, ${shiftDistance}px, 0)`, 'important');
            metric.el.style.transition = isPerf ? '' : 'transform 180ms cubic-bezier(0.2, 0, 0, 1)';
          } else {
            metric.el.style.removeProperty('transform');
            metric.el.style.transition = isPerf ? '' : 'transform 180ms cubic-bezier(0.2, 0, 0, 1)';
          }
        } else {
          metric.el.style.removeProperty('transform');
          metric.el.style.transition = isPerf ? '' : 'transform 180ms cubic-bezier(0.2, 0, 0, 1)';
        }
      });
    }
  }

  function onScroll() {
    if (!isDragging) return;
    updatePosition();
  }

  function startDrag() {
    if (!draggedItem || isDragging) return;
    isDragging = true;
    suppressClick = true;

    scrollEl = container.closest('.content-view, .main-content, #main-content') || document.scrollingElement || document.documentElement;
    startScrollTop = scrollEl ? scrollEl.scrollTop : 0;

    container.dataset.isDraggingTrack = '1';
    container._isDraggingReorder = true;
    container.style.userSelect = 'none';
    draggedItem.classList.add('is-dragging');

    try {
      if (activePointerId !== null && draggedItem.setPointerCapture) {
        draggedItem.setPointerCapture(activePointerId);
      }
    } catch (_) {}

    items = Array.from(container.querySelectorAll('.track-row'));
    const baseTrackIdx = items.length > 0 ? (parseInt(items[0].dataset.trackIndex, 10) || 0) : 0;
    savedBaseTrackIdx = baseTrackIdx;
    fromIdx = items.indexOf(draggedItem);
    toIdx = fromIdx;
    draggedHeight = draggedItem.offsetHeight;
    draggedStartTop = draggedItem.offsetTop;

    itemMetrics = items.map((el, i) => ({
      el,
      index: i,
      top: el.offsetTop,
      height: el.offsetHeight
    }));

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
          draggedItem.classList.add('is-multi-dragging');
          dragBadgeEl = document.createElement('span');
          dragBadgeEl.className = 'track-drag-count-badge';
          dragBadgeEl.textContent = String(uniqSorted.length);
          draggedItem.appendChild(dragBadgeEl);
          items.forEach(el => {
            if (el === draggedItem) return;
            const rIdx = parseInt(el.dataset.trackIndex, 10);
            if (Number.isFinite(rIdx) && selSet.has(rIdx)) {
              el.classList.add('is-multi-drag-companion');
              multiCompanions.push(el);
            }
          });
        }
      }
    }

    if (scrollEl) {
      scrollEl.addEventListener('scroll', onScroll, { passive: true });
    }
    rafId = requestAnimationFrame(autoScrollLoop);
  }

  function onPointerDown(e) {
    if (e.button !== 0) return;
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (isFilterActive && isFilterActive()) return;

    const item = e.target.closest('.track-row');
    if (!item || item.parentElement !== container) return;

    if (e.target.closest('button, input, select, textarea, a, .tg-select-check, .btn-icon-pill, .track-fav, .track-download-btn, .btn-rename-p, .btn-delete-p')) return;

    draggedItem = item;
    startX = e.clientX;
    startY = e.clientY;
    lastClientY = e.clientY;
    activePointerId = e.pointerId;
    isDragging = false;

    pressTimer = setTimeout(() => {
      startDrag();
    }, 250);

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  }

  function onPointerMove(e) {
    if (!draggedItem) return;
    lastClientY = e.clientY;

    if (!isDragging) {
      const dist = Math.hypot(e.clientX - startX, e.clientY - startY);
      if (dist > 7) {
        clearTimeout(pressTimer);
        startDrag();
      } else {
        return;
      }
    }

    updatePosition();
  }

  function onPointerUp() {
    clearTimeout(pressTimer);
    if (rafId) cancelAnimationFrame(rafId);
    if (scrollEl) {
      scrollEl.removeEventListener('scroll', onScroll);
    }
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);

    delete container.dataset.isDraggingTrack;

    if (!draggedItem) return;

    const item = draggedItem;
    const currentActiveId = activePointerId;
    draggedItem = null;
    activePointerId = null;

    try {
      if (currentActiveId !== null && item.hasPointerCapture && item.hasPointerCapture(currentActiveId)) {
        item.releasePointerCapture(currentActiveId);
      }
    } catch (_) {}

    if (isDragging) {
      const isPerf = typeof document !== 'undefined' && document.body && document.body.classList.contains('perf');
      let targetSlotDy = 0;
      if (toIdx >= 0 && toIdx < itemMetrics.length && toIdx !== fromIdx) {
        targetSlotDy = itemMetrics[toIdx].top - draggedStartTop;
      }

      if (!isPerf) {
        item.style.transition = 'transform 160ms cubic-bezier(0.2, 0, 0, 1)';
      }
      item.style.setProperty('transform', `translate3d(0, ${targetSlotDy}px, 0) scale(1)`, 'important');

      setTimeout(() => {
        item.classList.remove('is-dragging', 'is-multi-dragging');
        item.style.removeProperty('transform');
        item.style.transition = '';
        item.style.willChange = '';

        if (dragBadgeEl && dragBadgeEl.parentNode) {
          dragBadgeEl.remove();
        }
        dragBadgeEl = null;
        multiCompanions.forEach(el => el.classList.remove('is-multi-drag-companion'));
        multiCompanions = [];

        items.forEach(el => {
          el.style.removeProperty('transform');
          el.style.transition = '';
        });

        container.style.userSelect = '';
        container.classList.add('no-enter-anim');

        const baseTrackIdx = savedBaseTrackIdx;
        const didMultiDrag = isMultiDrag;
        const draggedSelIndices = multiSelectedIndices.slice();
        isMultiDrag = false;
        multiSelectedIndices = [];

        if (fromIdx !== -1 && toIdx !== -1 && fromIdx !== toIdx) {
          const realFromIdx = baseTrackIdx + fromIdx;
          const realToIdx = baseTrackIdx + toIdx;
          if (didMultiDrag && typeof onBulkReorder === 'function') {
            onBulkReorder(draggedSelIndices, realToIdx, realFromIdx);
          } else {
            const currentChildren = Array.from(container.querySelectorAll('.track-row'));
            if (toIdx > fromIdx) {
              const targetEl = currentChildren[toIdx];
              if (targetEl) {
                container.insertBefore(item, targetEl.nextSibling);
              }
            } else {
              const targetEl = currentChildren[toIdx];
              if (targetEl) {
                container.insertBefore(item, targetEl);
              }
            }

            container.querySelectorAll('.track-row').forEach((r, i) => {
              r.dataset.trackIndex = String(baseTrackIdx + i);
              const num = r.querySelector('.track-num-text, .track-row-index');
              if (num) num.textContent = String(baseTrackIdx + i + 1);
            });

            if (typeof onReorder === 'function') {
              onReorder(realFromIdx, realToIdx);
            }
          }
        }

        container._isDraggingReorder = false;
        setTimeout(() => { suppressClick = false; }, 80);
      }, isPerf ? 0 : 160);
    } else {
      isMultiDrag = false;
      multiSelectedIndices = [];
      container._isDraggingReorder = false;
      suppressClick = false;
    }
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
