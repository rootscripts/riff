'use strict';

(function () {
  const LAST_DEVICE_KEY = 'riff_lan_last_device';
  const ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-width="1.5" class="solar solar-monitor-smartphone-bold"><path d="M14 2H10C6.22876 2 4.34315 2 3.17157 3.17157C2 4.34315 2 6.22876 2 10V11C2 11.5516 2 12.0494 2.00652 12.5H12.6017C12.7054 11.8207 12.9376 11.1127 13.5251 10.5251C14.1432 9.90708 14.8946 9.68219 15.6056 9.5866C16.2512 9.4998 17.0449 9.49989 17.9105 9.49999H18.0895C18.9551 9.49989 19.7488 9.4998 20.3944 9.5866C20.9315 9.65881 21.4917 9.80481 22 10.1383V10C22 6.22876 22 4.34315 20.8284 3.17157C19.6569 2 17.7712 2 14 2Z" fill="currentColor"/><path d="M2.87868 16.1213C3.75736 17 5.17157 17 8 17H11.25V21H8C7.58579 21 7.25 21.3358 7.25 21.75C7.25 22.1642 7.58579 22.5 8 22.5H13.5505L13.5251 22.4749C12.9071 21.8568 12.6822 21.1054 12.5866 20.3944C12.4998 19.7488 12.4999 18.9551 12.5 18.0895V14.9105C12.4999 14.4116 12.4999 13.9365 12.5165 13.5H2.03835C2.10893 14.7579 2.30938 15.552 2.87868 16.1213Z" fill="currentColor"/><path d="M22 15V18C22 19.8856 22 20.8284 21.4142 21.4142C20.8284 22 19.8856 22 18 22C16.1144 22 15.1716 22 14.5858 21.4142C14 20.8284 14 19.8856 14 18V15C14 13.1144 14 12.1716 14.5858 11.5858C15.1716 11 16.1144 11 18 11C19.8856 11 20.8284 11 21.4142 11.5858C22 12.1716 22 13.1144 22 15ZM16.25 20C16.25 19.5858 16.5858 19.25 17 19.25H19C19.4142 19.25 19.75 19.5858 19.75 20C19.75 20.4142 19.4142 20.75 19 20.75H17C16.5858 20.75 16.25 20.4142 16.25 20Z" fill-rule="evenodd" clip-rule="evenodd" fill="currentColor"/></svg>';
  const PHONE_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" clip-rule="evenodd" d="M8 2C6.11438 2 5.17157 2 4.58579 2.58579C4 3.17157 4 4.11438 4 6V18C4 19.8856 4 20.8284 4.58579 21.4142C5.17157 22 6.11438 22 8 22H16C17.8856 22 18.8284 22 19.4142 21.4142C20 20.8284 20 19.8856 20 18V6C20 4.11438 20 3.17157 19.4142 2.58579C18.8284 2 17.8856 2 16 2H8ZM10 18.25C9.58579 18.25 9.25 18.5858 9.25 19C9.25 19.4142 9.58579 19.75 10 19.75H14C14.4142 19.75 14.75 19.4142 14.75 19C14.75 18.5858 14.4142 18.25 14 18.25H10Z"/></svg>';
  const DESKTOP_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M2 8C2 5.17157 2 3.75736 2.87868 2.87868C3.75736 2 5.17157 2 8 2H16C18.8284 2 20.2426 2 21.1213 2.87868C22 3.75736 22 5.17157 22 8V11C22 13.8284 22 15.2426 21.1213 16.1213C20.2426 17 18.8284 17 16 17H12.75V20.5H16C16.4142 20.5 16.75 20.8358 16.75 21.25C16.75 21.6642 16.4142 22 16 22H8C7.58579 22 7.25 21.6642 7.25 21.25C7.25 20.8358 7.58579 20.5 8 20.5H11.25V17H8C5.17157 17 3.75736 17 2.87868 16.1213C2 15.2426 2 13.8284 2 11V8Z"/></svg>';
  const SPINNER_SVG = '<svg class="riff-g-spinner sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" pathLength="100" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>';
  const ERROR_ICON_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" clip-rule="evenodd" d="M12 22C17.5228 22 22 17.5228 22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 17.5228 6.47715 22 12 22ZM12 7.25C12.4142 7.25 12.75 7.58579 12.75 8V12.5C12.75 12.9142 12.4142 13.25 12 13.25C11.5858 13.25 11.25 12.9142 11.25 12.5V8C11.25 7.58579 11.5858 7.25 12 7.25ZM12 17C12.5523 17 13 16.5523 13 16C13 15.4477 12.5523 15 12 15C11.4477 15 11 15.4477 11 16C11 16.5523 11.4477 17 12 17Z"/></svg>';
  const SUCCESS_ICON_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" clip-rule="evenodd" d="M12 22C17.5228 22 22 17.5228 22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 17.5228 6.47715 22 12 22ZM16.0303 9.53033C16.3232 9.23744 16.3232 8.76256 16.0303 8.46967C15.7374 8.17678 15.2626 8.17678 14.9697 8.46967L10.75 12.6893L9.03033 10.9697C8.73744 10.6768 8.26256 10.6768 7.96967 10.9697C7.67678 11.2626 7.67678 11.7374 7.96967 12.0303L10.2197 14.2803C10.5126 14.5732 10.9874 14.5732 11.2803 14.2803L16.0303 9.53033Z"/></svg>';

  let initialized = false;
  let popupOpen = false;
  let isScanning = false;
  let isMerging = false;
  let lanStatus = 'idle';
  let localInfo = { ip: '127.0.0.1', ips: [], port: 48321, name: 'Desktop' };
  let devices = [];
  let activeDevice = null;

  function tr(text) {
    return typeof t === 'function' ? t(text) : text;
  }

  function esc(str) {
    if (typeof escapeHtml === 'function') return escapeHtml(String(str || ''));
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function loadSavedDevice() {
    try {
      const raw = localStorage.getItem(LAST_DEVICE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.ip) return parsed;
    } catch (_) {}
    return null;
  }

  function saveLastDevice(dev) {
    if (!dev || !dev.ip) return;
    try {
      localStorage.setItem(LAST_DEVICE_KEY, JSON.stringify({
        id: dev.id || `${dev.ip}:${dev.port || 48321}`,
        name: dev.name || dev.ip,
        ip: dev.ip,
        port: Number(dev.port) || 48321,
        platform: dev.platform || 'mobile'
      }));
    } catch (_) {}
  }

  function setStatus(nextStatus) {
    lanStatus = nextStatus === 'connected' || nextStatus === 'error' ? nextStatus : 'idle';
    const btn = document.getElementById('btn-lan-sync');
    if (btn) btn.setAttribute('data-lan-status', lanStatus);
    const accIcon = document.getElementById('lan-sync-acc-icon');
    if (accIcon) accIcon.setAttribute('data-lan-status', lanStatus);
  }

  function normalizeIncomingTrack(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const copy = Object.assign({}, raw);
    if (!copy.id && copy.videoId) copy.id = String(copy.videoId);
    if (!copy.videoId && copy.id && /^[a-zA-Z0-9_-]{11}$/.test(String(copy.id))) copy.videoId = String(copy.id);
    if (!copy.url && copy.id && /^[a-zA-Z0-9_-]{11}$/.test(String(copy.id))) {
      copy.url = `https://www.youtube.com/watch?v=${copy.id}`;
    }
    if (!copy.thumbnail && copy.cover) copy.thumbnail = copy.cover;
    if (!copy.cover && copy.thumbnail) copy.cover = copy.thumbnail;
    if (!copy.title && !copy.id && !copy.url) return null;
    if (!copy.title) copy.title = 'Untitled';
    if (!copy.artist) copy.artist = 'Unknown Artist';
    if (!copy.platform) copy.platform = 'ytmusic';
    if (typeof copy.addedAt !== 'number') copy.addedAt = Date.now();
    return copy;
  }

  function getTrackDedupKeys(track) {
    const keys = [];
    if (!track || typeof track !== 'object') return keys;
    const add = (val) => {
      const s = String(val || '').trim();
      if (s) keys.push(s);
    };
    if (typeof getTrackCanonicalId === 'function') {
      const cid = getTrackCanonicalId(track);
      if (cid) add(`cid:${cid}`);
    }
    if (track.id) add(`id:${String(track.id).trim()}`);
    if (track.videoId) add(`id:${String(track.videoId).trim()}`);
    if (track.resolvedYtId) add(`id:${String(track.resolvedYtId).trim()}`);
    if (typeof getTrackNormalizedKey === 'function' && track.title) {
      const nk = getTrackNormalizedKey(track.artist || '', track.title || '');
      if (nk && nk !== '::') add(`nk:${nk}`);
    } else if (track.title) {
      const fallback = `${String(track.artist || '').trim().toLowerCase()}::${String(track.title || '').trim().toLowerCase()}`;
      if (fallback !== '::') add(`nk:${fallback}`);
    }
    return keys;
  }

  function mergeAccountData(remoteFavorites, remotePlaylists) {
    if (!Array.isArray(state.favorites)) state.favorites = [];
    if (!Array.isArray(state.playlists)) state.playlists = [];

    let addedTracks = 0;
    let addedPlaylists = 0;

    const favKeySet = new Set();
    for (const f of state.favorites) {
      for (const k of getTrackDedupKeys(f)) favKeySet.add(k);
    }

    let favChanged = false;
    if (Array.isArray(remoteFavorites)) {
      for (const rawTrack of remoteFavorites) {
        const normalized = normalizeIncomingTrack(rawTrack);
        if (!normalized) continue;
        const keys = getTrackDedupKeys(normalized);
        if (keys.length === 0) continue;
        if (keys.some((k) => favKeySet.has(k))) continue;
        state.favorites.push(normalized);
        if (typeof window.invalidateFavoritesIndex === 'function') window.invalidateFavoritesIndex();
        for (const k of keys) favKeySet.add(k);
        addedTracks++;
        favChanged = true;
      }
    }

    if (favChanged) {
      try { localStorage.setItem('devsize_favorites', JSON.stringify(state.favorites)); } catch (_) {}
    }

    const byId = new Map();
    const byName = new Map();
    for (const pl of state.playlists) {
      if (!pl || typeof pl !== 'object') continue;
      if (!Array.isArray(pl.tracks)) pl.tracks = [];
      if (pl.id) byId.set(String(pl.id), pl);
      const lower = String(pl.name || '').trim().toLowerCase();
      if (lower && !byName.has(lower)) byName.set(lower, pl);
    }

    let playlistsChanged = false;
    if (Array.isArray(remotePlaylists)) {
      for (const rawPl of remotePlaylists) {
        if (!rawPl || typeof rawPl !== 'object') continue;
        const plName = String(rawPl.name || '').trim();
        if (!plName && !rawPl.id) continue;
        const lowerName = plName.toLowerCase();
        const remoteId = rawPl.id ? String(rawPl.id) : '';
        const existingPl = (remoteId && byId.get(remoteId)) || (lowerName && byName.get(lowerName)) || null;
        const rawTracks = Array.isArray(rawPl.tracks) ? rawPl.tracks : [];

        if (existingPl) {
          const trackKeys = new Set();
          for (const tr of existingPl.tracks) {
            for (const k of getTrackDedupKeys(tr)) trackKeys.add(k);
          }
          let plMutated = false;
          if (!existingPl.cover && rawPl.cover && typeof rawPl.cover === 'string') {
            existingPl.cover = rawPl.cover;
            plMutated = true;
          }
          for (const rawTrack of rawTracks) {
            const normalized = normalizeIncomingTrack(rawTrack);
            if (!normalized) continue;
            const keys = getTrackDedupKeys(normalized);
            if (keys.length === 0) continue;
            if (keys.some((k) => trackKeys.has(k))) continue;
            existingPl.tracks.push(normalized);
            for (const k of keys) trackKeys.add(k);
            addedTracks++;
            plMutated = true;
          }
          if (plMutated) playlistsChanged = true;
        } else {
          const dedupedTracks = [];
          const trackKeys = new Set();
          for (const rawTrack of rawTracks) {
            const normalized = normalizeIncomingTrack(rawTrack);
            if (!normalized) continue;
            const keys = getTrackDedupKeys(normalized);
            if (keys.length === 0) continue;
            if (keys.some((k) => trackKeys.has(k))) continue;
            dedupedTracks.push(normalized);
            for (const k of keys) trackKeys.add(k);
          }
          const newId = remoteId || (`pl_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`);
          const newPl = {
            id: newId,
            name: plName || 'Playlist',
            tracks: dedupedTracks
          };
          if (rawPl.cover && typeof rawPl.cover === 'string') newPl.cover = rawPl.cover;
          if (rawPl.description && typeof rawPl.description === 'string') newPl.description = rawPl.description;
          state.playlists.push(newPl);
          byId.set(String(newPl.id), newPl);
          if (lowerName && !byName.has(lowerName)) byName.set(lowerName, newPl);
          addedPlaylists++;
          addedTracks += dedupedTracks.length;
          playlistsChanged = true;
        }
      }
    }

    if (playlistsChanged) {
      try { localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists)); } catch (_) {}
    }

    if (favChanged || playlistsChanged) {
      if (typeof window.flushSync === 'function') {
        try { window.flushSync(); } catch (_) {}
      }
      if (typeof updateFavoritesBadge === 'function') updateFavoritesBadge();
      if (typeof updateFavoriteIcon === 'function') updateFavoriteIcon();
      if (typeof renderPlaylistsList === 'function') renderPlaylistsList();
      if (typeof renderSidebarLibraryFeed === 'function') renderSidebarLibraryFeed(false);
      if (state.currentView === 'favorites' && typeof renderFavoritesView === 'function') renderFavoritesView();
      if (state.currentView === 'playlist-detail' && state.currentPlaylistId && typeof openPlaylistDetail === 'function') {
        openPlaylistDetail(state.currentPlaylistId);
      }
      if (state.currentView === 'library' && typeof renderUnifiedLibraryView === 'function') {
        renderUnifiedLibraryView();
      }
    }

    return {
      favorites: state.favorites,
      playlists: state.playlists,
      addedTracks,
      addedPlaylists
    };
  }

  function sanitizeTrackForTransfer(track) {
    if (!track || typeof track !== 'object') return null;
    return {
      id: track.id || track.resolvedYtId || track.videoId || '',
      videoId: track.resolvedYtId || track.videoId || track.id || '',
      title: track.title || '',
      artist: track.artist || '',
      album: track.album || '',
      duration: Number(track.duration) || 0,
      url: track.url || '',
      thumbnail: track.thumbnail || track.cover || '',
      cover: track.cover || track.thumbnail || '',
      platform: track.platform || 'ytmusic'
    };
  }

  function buildPlaybackSnapshot() {
    const audio = el && el.nativeAudio ? el.nativeAudio : null;
    const curTime = audio && Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
    const q = Array.isArray(state && state.queue) ? state.queue.slice(0, 60).map(sanitizeTrackForTransfer).filter(Boolean) : [];
    return {
      track: state && state.currentTrack ? sanitizeTrackForTransfer(state.currentTrack) : null,
      currentTime: curTime,
      isPlaying: Boolean(state && state.isPlaying && audio && !audio.paused),
      queue: q,
      queueIndex: typeof (state && state.queueIndex) === 'number' ? state.queueIndex : -1,
      updatedAt: Date.now()
    };
  }

  function pushPlaybackSnapshotToMain() {
    if (!window.electronAPI || !window.electronAPI.lanSync || !window.electronAPI.lanSync.updatePlaybackState) return;
    window.electronAPI.lanSync.updatePlaybackState(buildPlaybackSnapshot());
  }

  function applyRemotePlaybackState(payload, sourceLabel) {
    if (!payload || typeof payload !== 'object') return;
    if (payload.ip) {
      activeDevice = {
        id: payload.id || `${payload.ip}:${payload.port || 48321}`,
        name: payload.deviceName || payload.name || payload.ip,
        ip: payload.ip,
        port: Number(payload.port) || 48321,
        platform: payload.platform || 'mobile',
        status: 'online'
      };
      saveLastDevice(activeDevice);
      setStatus('connected');
    }

    const action = String(payload.action || '').toLowerCase();
    if (!payload.track) {
      if (action === 'pause' && typeof pauseSmooth === 'function') pauseSmooth();
      else if (action === 'play' && typeof playSmooth === 'function') playSmooth();
      else if (action === 'toggle' && typeof togglePlayPause === 'function') togglePlayPause();
      else if (action === 'next' && typeof playNext === 'function') playNext();
      else if (action === 'prev' && typeof playPrev === 'function') playPrev();
      else if (action === 'seek' && el && el.nativeAudio && Number.isFinite(Number(payload.currentTime))) {
        el.nativeAudio.currentTime = Math.max(0, Number(payload.currentTime));
      }
      return;
    }

    const incomingTrack = normalizeIncomingTrack(payload.track);
    if (!incomingTrack || typeof playTrack !== 'function') return;

    const rawQueue = Array.isArray(payload.queue) && payload.queue.length
      ? payload.queue.map(normalizeIncomingTrack).filter(Boolean)
      : [incomingTrack];
    let qIdx = typeof payload.queueIndex === 'number' && payload.queueIndex >= 0 && payload.queueIndex < rawQueue.length
      ? payload.queueIndex
      : rawQueue.findIndex((item) => item && ((item.id && incomingTrack.id && item.id === incomingTrack.id) || (typeof isSameTrack === 'function' && isSameTrack(item, incomingTrack))));
    if (qIdx < 0) {
      rawQueue.unshift(incomingTrack);
      qIdx = 0;
    }

    const targetTime = Number(payload.currentTime) || 0;
    const shouldPlay = payload.isPlaying !== false;
    const seekAfterLoad = () => {
      if (!el || !el.nativeAudio) return;
      const applyPos = () => {
        if (targetTime > 1 && Number.isFinite(targetTime)) {
          try { el.nativeAudio.currentTime = targetTime; } catch (_) {}
        }
        if (!shouldPlay && typeof pauseSmooth === 'function') {
          pauseSmooth();
        }
      };
      if (el.nativeAudio.readyState >= 1) {
        applyPos();
      } else {
        el.nativeAudio.addEventListener('loadedmetadata', applyPos, { once: true });
      }
    };

    Promise.resolve(playTrack(rawQueue[qIdx], rawQueue, qIdx, 'queue')).then(seekAfterLoad).catch(() => {});
    if (typeof showToast === 'function' && sourceLabel) {
      showToast(`${tr('Synced from')} ${sourceLabel}`, 'info');
    }
  }

  function formatMergeSummary(addedTracks, addedPlaylists) {
    if (addedTracks === 0 && addedPlaylists === 0) {
      return tr('Already up to date');
    }
    const parts = [];
    if (addedTracks > 0) parts.push(`+${addedTracks} ${addedTracks === 1 ? 'track' : 'tracks'}`);
    if (addedPlaylists > 0) parts.push(`+${addedPlaylists} ${addedPlaylists === 1 ? 'playlist' : 'playlists'}`);
    return `${parts.join(', ')} ${tr('merged')}`;
  }

  function setButtonLoading(elTarget, loading) {
    if (!elTarget) return;
    elTarget.classList.toggle('is-loading', Boolean(loading));
    elTarget.setAttribute('aria-busy', loading ? 'true' : 'false');
    if (elTarget.tagName === 'BUTTON') {
      elTarget.disabled = Boolean(loading);
    }
  }

  function showFeedbackRow(rowEl, kind, message) {
    if (!rowEl) return;
    if (rowEl._hideTimer) {
      clearTimeout(rowEl._hideTimer);
      rowEl._hideTimer = null;
    }
    const iconEl = rowEl.querySelector('.lan-sync-feedback-icon');
    const textEl = rowEl.querySelector('.lan-sync-feedback-text');
    if (!kind || !message) {
      rowEl.classList.remove('visible');
      return;
    }
    const isErr = kind === 'error';
    rowEl.classList.toggle('is-error', isErr);
    rowEl.classList.toggle('is-success', !isErr);
    if (iconEl) iconEl.innerHTML = isErr ? ERROR_ICON_SVG : SUCCESS_ICON_SVG;
    if (textEl) textEl.textContent = String(message);
    rowEl.classList.remove('visible');
    void rowEl.offsetWidth;
    rowEl.classList.add('visible');
  }

  function initLanSync() {
    if (initialized) return;
    if (!window.electronAPI || !window.electronAPI.lanSync) return;
    initialized = true;

    const api = window.electronAPI.lanSync;
    const btnPlaybar = document.getElementById('btn-lan-sync');
    const accIpEl = document.getElementById('lan-sync-acc-ip');
    const accFeedbackEl = document.getElementById('lan-sync-acc-feedback');
    const btnAccMerge = document.getElementById('btn-acc-lan-merge');

    const saved = loadSavedDevice();
    if (saved) activeDevice = saved;

    const popup = document.createElement('div');
    popup.id = 'lan-sync-popup';
    popup.className = 'lan-sync-popup';
    popup.setAttribute('role', 'dialog');
    popup.setAttribute('aria-label', 'Connect to a device');
    popup.innerHTML = `
      <div class="lan-sync-popup-head">
        <div class="lan-sync-popup-title-row">
          <span class="lan-sync-popup-icon">${ICON_SVG}</span>
          <div class="lan-sync-popup-title-wrap">
            <span class="lan-sync-popup-title">${esc(tr('Connect to a device'))}</span>
            <span class="lan-sync-ip-pill" id="lan-sync-popup-ip">...</span>
          </div>
        </div>
        <button type="button" class="btn-icon-pill lan-sync-refresh-btn" id="btn-lan-sync-refresh" data-tooltip="Refresh" aria-label="Refresh">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>
        </button>
      </div>
      <div class="lan-sync-scanning hidden" id="lan-sync-scanning">
        ${SPINNER_SVG}
        <span class="lan-sync-shimmer-text">${esc(tr('Searching for devices...'))}</span>
      </div>
      <div class="lan-sync-feedback-row" id="lan-sync-popup-feedback" aria-live="polite">
        <span class="lan-sync-feedback-icon" aria-hidden="true"></span>
        <span class="lan-sync-feedback-text"></span>
      </div>
      <div class="lan-sync-devices-list" id="lan-sync-devices-list"></div>
      <div class="lan-sync-manual-wrap">
        <button type="button" class="lan-sync-manual-toggle" id="btn-lan-manual-toggle">${esc(tr('Connect by IP'))}</button>
        <div class="lan-sync-manual-row hidden" id="lan-sync-manual-row">
          <input type="text" class="lan-sync-ip-input" id="lan-sync-ip-input" placeholder="192.168.x.x" autocomplete="off" spellcheck="false" />
          <button type="button" class="btn-pill-primary lan-sync-ip-connect lan-sync-action-btn" id="btn-lan-ip-connect">
            <span class="lan-btn-spinner-wrap" aria-hidden="true">${SPINNER_SVG}</span>
            <span class="lan-btn-label">${esc(tr('Connect'))}</span>
          </button>
        </div>
      </div>
    `;
    document.body.appendChild(popup);

    const popupIpEl = popup.querySelector('#lan-sync-popup-ip');
    const scanningEl = popup.querySelector('#lan-sync-scanning');
    const popupFeedbackEl = popup.querySelector('#lan-sync-popup-feedback');
    const listEl = popup.querySelector('#lan-sync-devices-list');
    const btnRefresh = popup.querySelector('#btn-lan-sync-refresh');
    const btnManualToggle = popup.querySelector('#btn-lan-manual-toggle');
    const manualRow = popup.querySelector('#lan-sync-manual-row');
    const manualInput = popup.querySelector('#lan-sync-ip-input');
    const btnManualConnect = popup.querySelector('#btn-lan-ip-connect');

    const updateLocalIpLabels = () => {
      const port = localInfo.port || 48321;
      const ips = Array.isArray(localInfo.ips) && localInfo.ips.length > 0
        ? localInfo.ips
        : [localInfo.ip || '127.0.0.1'];
      const fullList = ips.map((ip) => `${ip}:${port}`);
      const label = fullList.join(' · ');
      if (popupIpEl) {
        popupIpEl.textContent = label;
        popupIpEl.setAttribute('data-tooltip', fullList.join(' / '));
      }
      if (accIpEl) {
        accIpEl.textContent = label;
        accIpEl.setAttribute('data-tooltip', fullList.join(' / '));
      }
    };

    const positionPopup = () => {
      if (!btnPlaybar) return;
      const rect = btnPlaybar.getBoundingClientRect();
      const popupW = popup.offsetWidth || 344;
      const margin = 12;
      let left = rect.right - popupW;
      if (left < margin) left = margin;
      if (left + popupW > window.innerWidth - margin) {
        left = Math.max(margin, window.innerWidth - popupW - margin);
      }
      const bottom = Math.max(margin, window.innerHeight - rect.top + 12);
      popup.style.left = `${Math.round(left)}px`;
      popup.style.bottom = `${Math.round(bottom)}px`;
    };

    const isSameDevice = (a, b) => Boolean(a && b && ((a.id && b.id && a.id === b.id) || (a.ip === b.ip && Number(a.port || 48321) === Number(b.port || 48321))));

    const renderDevices = () => {
      if (!listEl) return;
      listEl.innerHTML = '';
      if (!devices.length) {
        if (!isScanning) {
          const empty = document.createElement('div');
          empty.className = 'lan-sync-empty';
          empty.textContent = tr('No devices found on this Wi-Fi');
          listEl.appendChild(empty);
        }
        return;
      }

      devices.forEach((dev, idx) => {
        const isCurrent = isSameDevice(dev, activeDevice);
        const isMobile = String(dev.platform || '').toLowerCase() !== 'desktop';
        const row = document.createElement('div');
        row.className = 'lan-sync-device-row' + (isCurrent ? ' active' : '');
        row.style.animationDelay = `${Math.min(idx * 45, 220)}ms`;

        const npTitle = dev.nowPlaying && dev.nowPlaying.title ? dev.nowPlaying.title : '';
        const statusText = dev.status === 'offline'
          ? tr('Offline')
          : (npTitle ? npTitle : (isCurrent ? tr('Connected') : tr('Available')));

        row.innerHTML = `
          <div class="lan-sync-device-icon">${isMobile ? PHONE_SVG : DESKTOP_SVG}</div>
          <div class="lan-sync-device-info">
            <span class="lan-sync-device-name">${esc(dev.name || dev.ip)}</span>
            <span class="lan-sync-device-sub">${esc(dev.ip)} · ${esc(statusText)}</span>
          </div>
          <div class="lan-sync-device-actions">
            <span class="lan-row-spinner-wrap" aria-hidden="true">${SPINNER_SVG}</span>
            <button type="button" class="lan-sync-action-pill lan-sync-action-btn" data-action="pull" data-tooltip="Pull playback from this device">
              <span class="lan-btn-spinner-wrap" aria-hidden="true">${SPINNER_SVG}</span>
              <span class="lan-btn-label">${esc(tr('Pull'))}</span>
            </button>
          </div>
        `;

        row.addEventListener('click', async (e) => {
          if (row.classList.contains('is-loading')) return;
          const pullBtn = e.target.closest('[data-action="pull"]');
          if (pullBtn) {
            e.stopPropagation();
            if (pullBtn.classList.contains('is-loading')) return;
            await handlePullFromDevice(dev, pullBtn);
            return;
          }
          if (state && state.currentTrack) {
            await handlePushToDevice(dev, row);
          } else {
            await handlePullFromDevice(dev, row);
          }
        });

        listEl.appendChild(row);
      });
    };

    const handlePushToDevice = async (dev, loadingTarget) => {
      setButtonLoading(loadingTarget, true);
      showFeedbackRow(popupFeedbackEl, '', '');
      try {
        const snapshot = buildPlaybackSnapshot();
        const res = await api.handoffToDevice({
          ip: dev.ip,
          port: dev.port || 48321,
          track: snapshot.track,
          currentTime: snapshot.currentTime,
          isPlaying: true,
          queue: snapshot.queue,
          queueIndex: snapshot.queueIndex
        });
        if (res && res.ok) {
          activeDevice = dev;
          saveLastDevice(dev);
          setStatus('connected');
          if (state && state.isPlaying && typeof pauseSmooth === 'function') {
            pauseSmooth();
          }
          renderDevices();
          const msg = `${tr('Transferred playback to')} ${dev.name || dev.ip}`;
          showFeedbackRow(popupFeedbackEl, 'success', msg);
          if (typeof showToast === 'function') showToast(msg, 'success');
        } else {
          setStatus('error');
          const errMsg = (res && res.error) || tr('Could not transfer playback');
          showFeedbackRow(popupFeedbackEl, 'error', errMsg);
        }
      } catch (_) {
        setStatus('error');
        showFeedbackRow(popupFeedbackEl, 'error', tr('Could not transfer playback'));
      } finally {
        setButtonLoading(loadingTarget, false);
      }
    };

    const handlePullFromDevice = async (dev, loadingTarget) => {
      setButtonLoading(loadingTarget, true);
      showFeedbackRow(popupFeedbackEl, '', '');
      try {
        const res = await api.pullFromDevice({ ip: dev.ip, port: dev.port || 48321 });
        if (res && res.ok && res.state) {
          activeDevice = dev;
          saveLastDevice(dev);
          setStatus('connected');
          if (res.state.track) {
            applyRemotePlaybackState({ ...res.state, ip: dev.ip, port: dev.port || 48321, deviceName: dev.name || dev.ip }, dev.name || dev.ip);
            showFeedbackRow(popupFeedbackEl, 'success', `${tr('Synced from')} ${dev.name || dev.ip}`);
          } else {
            showFeedbackRow(popupFeedbackEl, 'success', `${tr('Connected to')} ${dev.name || dev.ip}`);
          }
          renderDevices();
        } else {
          setStatus('error');
          showFeedbackRow(popupFeedbackEl, 'error', (res && res.error) || tr('Could not reach device'));
        }
      } catch (_) {
        setStatus('error');
        showFeedbackRow(popupFeedbackEl, 'error', tr('Could not reach device'));
      } finally {
        setButtonLoading(loadingTarget, false);
      }
    };

    const runScan = async () => {
      if (isScanning) return;
      isScanning = true;
      showFeedbackRow(popupFeedbackEl, '', '');
      if (scanningEl) scanningEl.classList.remove('hidden');
      if (btnRefresh) btnRefresh.classList.add('spinning');
      renderDevices();
      try {
        const res = await api.scanDevices();
        if (res && res.localIp) {
          localInfo.ip = res.localIp;
          localInfo.ips = Array.isArray(res.localIps) && res.localIps.length > 0 ? res.localIps : [res.localIp];
          localInfo.port = res.port || 48321;
          updateLocalIpLabels();
        }
        devices = Array.isArray(res && res.devices) ? res.devices : [];
        if (activeDevice) {
          const matched = devices.find((d) => isSameDevice(d, activeDevice));
          if (matched && matched.status !== 'offline') {
            activeDevice = matched;
            setStatus('connected');
          }
        }
      } catch (_) {
        setStatus('error');
        showFeedbackRow(popupFeedbackEl, 'error', tr('Could not scan local network'));
      } finally {
        isScanning = false;
        if (scanningEl) scanningEl.classList.add('hidden');
        if (btnRefresh) btnRefresh.classList.remove('spinning');
        renderDevices();
      }
    };

    const setPopupOpen = (open) => {
      popupOpen = Boolean(open);
      popup.classList.toggle('open', popupOpen);
      if (btnPlaybar) btnPlaybar.classList.toggle('active', popupOpen);
      if (popupOpen) {
        showFeedbackRow(popupFeedbackEl, '', '');
        positionPopup();
        runScan();
      }
    };

    if (btnPlaybar) {
      btnPlaybar.addEventListener('click', (e) => {
        e.stopPropagation();
        setPopupOpen(!popupOpen);
      });
    }

    if (btnRefresh) {
      btnRefresh.addEventListener('click', (e) => {
        e.stopPropagation();
        runScan();
      });
    }

    if (btnManualToggle && manualRow) {
      btnManualToggle.addEventListener('click', () => {
        const nextHidden = manualRow.classList.toggle('hidden');
        if (!nextHidden && manualInput) manualInput.focus();
      });
    }

    const doManualConnect = async () => {
      if (!manualInput) return;
      const val = manualInput.value.trim();
      if (!val) {
        setStatus('error');
        showFeedbackRow(popupFeedbackEl, 'error', tr('Enter a valid IP address'));
        return;
      }
      showFeedbackRow(popupFeedbackEl, '', '');
      setButtonLoading(btnManualConnect, true);
      try {
        const res = await api.connectIp(val);
        if (res && res.ok && res.device) {
          activeDevice = res.device;
          saveLastDevice(res.device);
          devices = Array.isArray(res.devices) ? res.devices : [res.device];
          setStatus('connected');
          manualInput.value = '';
          renderDevices();
          const msg = `${tr('Connected to')} ${res.device.name || res.device.ip}`;
          showFeedbackRow(popupFeedbackEl, 'success', msg);
          if (typeof showToast === 'function') showToast(msg, 'success');
        } else {
          setStatus('error');
          showFeedbackRow(popupFeedbackEl, 'error', (res && res.error) || tr('Could not connect to device'));
        }
      } catch (_) {
        setStatus('error');
        showFeedbackRow(popupFeedbackEl, 'error', tr('Could not connect to device'));
      } finally {
        setButtonLoading(btnManualConnect, false);
      }
    };

    if (btnManualConnect) btnManualConnect.addEventListener('click', doManualConnect);
    if (manualInput) {
      manualInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          doManualConnect();
        }
      });
      manualInput.addEventListener('input', () => {
        showFeedbackRow(popupFeedbackEl, '', '');
      });
    }

    document.addEventListener('click', (e) => {
      if (!popupOpen) return;
      if (popup.contains(e.target)) return;
      if (btnPlaybar && btnPlaybar.contains(e.target)) return;
      setPopupOpen(false);
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && popupOpen) setPopupOpen(false);
    });

    window.addEventListener('resize', () => {
      if (popupOpen) positionPopup();
    });

    if (btnAccMerge) {
      btnAccMerge.addEventListener('click', async () => {
        if (isMerging) return;
        isMerging = true;
        setButtonLoading(btnAccMerge, true);
        showFeedbackRow(accFeedbackEl, '', '');
        try {
          let target = activeDevice;
          if (!target) {
            const scanRes = await api.scanDevices();
            const found = Array.isArray(scanRes && scanRes.devices) ? scanRes.devices.filter((d) => d.status !== 'offline') : [];
            if (found.length > 0) target = found[0];
          }
          if (!target || !target.ip) {
            setStatus('error');
            showFeedbackRow(accFeedbackEl, 'error', tr('No device found on Wi-Fi. Open Connect in playbar to pair.'));
            return;
          }
          const res = await api.mergeWithDevice({
            ip: target.ip,
            port: target.port || 48321,
            favorites: Array.isArray(state.favorites) ? state.favorites : [],
            playlists: Array.isArray(state.playlists) ? state.playlists : []
          });
          if (!res || !res.ok) {
            setStatus('error');
            showFeedbackRow(accFeedbackEl, 'error', (res && res.error) || tr('Could not sync with device'));
            return;
          }
          activeDevice = target;
          saveLastDevice(target);
          setStatus('connected');
          const localMerged = mergeAccountData(res.favorites, res.playlists);
          const totalTracks = Math.max(localMerged.addedTracks, Number(res.addedTracks) || 0);
          const totalPlaylists = Math.max(localMerged.addedPlaylists, Number(res.addedPlaylists) || 0);
          const summary = formatMergeSummary(totalTracks, totalPlaylists);
          showFeedbackRow(accFeedbackEl, 'success', summary);
          if (typeof showToast === 'function') showToast(summary, 'success');
        } catch (_) {
          setStatus('error');
          showFeedbackRow(accFeedbackEl, 'error', tr('Sync failed'));
        } finally {
          isMerging = false;
          setButtonLoading(btnAccMerge, false);
        }
      });
    }

    api.onStateRequest((req) => {
      if (!req || !req.requestId) return;
      api.replyState(req.requestId, buildPlaybackSnapshot());
    });

    api.onRemoteHandoff((payload) => {
      const label = (payload && (payload.deviceName || payload.name || payload.ip)) || 'Device';
      applyRemotePlaybackState(payload, label);
    });

    api.onMergeRequest((req) => {
      if (!req || !req.requestId) return;
      const result = mergeAccountData(req.favorites, req.playlists);
      if (req.sourceDevice && req.sourceDevice.ip) {
        activeDevice = req.sourceDevice;
        saveLastDevice(activeDevice);
      }
      setStatus('connected');
      const summary = formatMergeSummary(result.addedTracks, result.addedPlaylists);
      showFeedbackRow(accFeedbackEl, 'success', summary);
      api.replyMerge(req.requestId, result);
      if (typeof showToast === 'function') {
        showToast(`LAN Sync: ${summary}`, 'success');
      }
    });

    if (el && el.nativeAudio) {
      el.nativeAudio.addEventListener('play', pushPlaybackSnapshotToMain);
      el.nativeAudio.addEventListener('pause', pushPlaybackSnapshotToMain);
      el.nativeAudio.addEventListener('seeked', pushPlaybackSnapshotToMain);
      el.nativeAudio.addEventListener('loadedmetadata', pushPlaybackSnapshotToMain);
    }

    setInterval(() => {
      if (state && state.isPlaying) pushPlaybackSnapshotToMain();
    }, 2000);

    api.getInfo().then((info) => {
      if (info && info.ip) {
        localInfo = info;
        updateLocalIpLabels();
      }
      if (info && Array.isArray(info.devices) && info.devices.length > 0) {
        devices = info.devices;
      }
      if (activeDevice && activeDevice.ip) {
        api.connectIp(`${activeDevice.ip}:${activeDevice.port || 48321}`).then((r) => {
          if (r && r.ok && r.device) {
            activeDevice = r.device;
            devices = Array.isArray(r.devices) ? r.devices : devices;
            setStatus('connected');
          }
        }).catch(() => {});
      }
      pushPlaybackSnapshotToMain();
    }).catch(() => {});
  }

  window.initLanSync = initLanSync;
})();
