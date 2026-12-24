
'use strict';

  function createWavyProgress(container) {
    const W = 240, H = 12, WL = 16; let d = `M0 ${H/2}`;
    for (let x = 0; x < W; x += WL) d += ` q ${WL/4} ${-H/2} ${WL/2} 0 t ${WL/2} 0`;
    container.innerHTML = `<svg class="wavy" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><path class="wavy-track" pathLength="100" d="${d}"/><path class="wavy-fill" pathLength="100" d="${d}"/></svg>`;
    const fill = container.querySelector('.wavy-fill'); fill.style.strokeDasharray = '100'; fill.style.strokeDashoffset = '100';
    return { set(p) { fill.style.strokeDashoffset = String(100 - Math.max(0, Math.min(100, p))); } };
  }
  window.createWavyProgress = createWavyProgress;

  async function pool(items, n, fn) {
    const results = new Array(items.length);
    let idx = 0;
    async function worker() {
      while (idx < items.length) {
        const cur = idx++;
        results[cur] = await fn(items[cur], cur);
      }
    }
    const workers = Array.from({ length: Math.min(n, items.length) }, () => worker());
    await Promise.all(workers);
    return results;
  }

  function normalizeImportText(str) {
    if (!str) return '';
    return str
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s*[\(\[](?:feat|ft)\.?\s+[^)\]]+[)\]]/gi, '')
      .replace(/\s*-\s*remaster(?:ed)?\b.*/gi, '')
      .replace(/[\(\[][^)\]]*remaster(?:ed)?[^)\]]*[)\]]/gi, '')
      .replace(/[^\p{L}\p{N}\s]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function toSeconds(dur) {
    if (typeof dur === 'string') {
      const trimmed = dur.trim();
      if (/^\d+(:\d{1,2}){1,2}$/.test(trimmed)) {
        return trimmed.split(':').map(Number).reduce((acc, n) => acc * 60 + n, 0);
      }
      const num = Number(trimmed);
      if (!Number.isNaN(num) && num > 0) {
        return num > 1000 ? Math.round(num / 1000) : Math.round(num);
      }
      return 0;
    }
    if (typeof dur === 'number' && dur > 0) {
      return dur > 1000 ? Math.round(dur / 1000) : Math.round(dur);
    }
    return 0;
  }

  function splitArtists(artistStr) {
    if (!artistStr) return [];
    const clean = String(artistStr).replace(/\u00a0/g, ' ');
    return clean
      .split(/[,;&]|(?:\bfeat\.?\b)|(?:\bft\.?\b)|(?:\s+[xX]\s+)/i)
      .map(a => normalizeImportText(a))
      .filter(Boolean);
  }

  var CYR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', і: 'i', ї: 'yi', є: 'ye', ґ: 'g' };
  function normalizeForMatch(s) {
    return String(s || '').toLowerCase()
      .replace(/\(.*?\)|\[.*?\]/g, ' ')
      .replace(/\b(feat|ft|remaster(ed)?|remix|version|official|audio|video|lyrics?)\b.*$/g, ' ')
      .split('').map((c) => (CYR[c] !== undefined ? CYR[c] : c)).join('')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function tokenSimilarity(a, b) {
    const A = new Set(normalizeForMatch(a).split(' ').filter(Boolean));
    const B = new Set(normalizeForMatch(b).split(' ').filter(Boolean));
    if (!A.size || !B.size) return 0;
    let hit = 0;
    A.forEach((t) => { if (B.has(t)) hit++; });
    return hit / Math.max(A.size, B.size);
  }
  function pickBestMatch(sp, results) {
    let best = null;
    let bestScore = 0;
    for (const r of results) {
      const text = tokenSimilarity(`${sp.title} ${sp.artist}`, `${r.title} ${r.artist}`);
      const titleSim = tokenSimilarity(sp.title, r.title);
      const dDiff = sp.duration && r.duration ? Math.abs(sp.duration - r.duration) : 99;
      const durationOk = dDiff <= 3;
      const score = text + (durationOk ? 0.6 : 0) + titleSim * 0.3;
      const accept = (durationOk && text >= 0.2) || titleSim >= 0.6 || text >= 0.55;
      if (accept && score > bestScore) { best = r; bestScore = score; }
    }
    return best;
  }

  var activeImportToast = null;
  var IMPORT_SPINNER_SVG = '<svg class="riff-g-spinner sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" pathLength="100" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>';
  var IMPORT_CHECKMARK_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><polyline points="5 12.5 10 17.5 19 7.5"/></svg>';

  function setImportToastText(toastEl, nextMsg, extraFn) {
    if (!toastEl) return;
    const textSpan = toastEl.querySelector('.toast-text');
    const applyUpdate = () => {
      if (typeof extraFn === 'function') extraFn();
      if (textSpan && typeof nextMsg === 'string') textSpan.textContent = nextMsg;
    };
    if (typeof window.animateToastWidth === 'function') {
      window.animateToastWidth(toastEl, applyUpdate);
    } else {
      applyUpdate();
    }
  }

  function showImportSpinnerToast(msg = 'Importing playlist...') {
    const container = document.getElementById('toast-container');
    if (!container) return null;
    if (activeImportToast && activeImportToast.parentNode === container) {
      setImportToastText(activeImportToast, msg, () => {
        const iconSpan = activeImportToast.querySelector('.toast-icon');
        if (iconSpan && !iconSpan.querySelector('.riff-g-spinner')) {
          iconSpan.innerHTML = IMPORT_SPINNER_SVG;
        }
      });
      return activeImportToast;
    }
    const toast = document.createElement('div');
    toast.className = 'riff-toast info wide';
    toast.innerHTML = `<div class="toast-row info"><span class="toast-icon">${IMPORT_SPINNER_SVG}</span><span class="toast-text">${escapeHtml(msg)}</span></div>`;
    container.appendChild(toast);
    activeImportToast = toast;
    return toast;
  }

  function dismissImportSpinnerToast() {
    if (activeImportToast && activeImportToast.parentNode) {
      activeImportToast.remove();
    }
    activeImportToast = null;
  }

  function hydrateMissingPlaylistCovers() {}

  async function matchSpotifyTracks(rawTracks, playlistName = 'Playlist', onProgress, options = {}) {
    if (el && el.linkImportModal) closeModal(el.linkImportModal);
    if (typeof playlistName === 'function') {
      const origProg = playlistName;
      if (typeof onProgress === 'object' && onProgress !== null) {
        options = onProgress;
      }
      onProgress = origProg;
      playlistName = options.playlistName || options.name || 'Playlist';
    } else if (typeof playlistName === 'object' && playlistName !== null) {
      options = playlistName;
      playlistName = options.playlistName || options.name || 'Playlist';
    }
    if (!options || typeof options !== 'object') options = {};
    if (!playlistName || typeof playlistName !== 'string') playlistName = options.playlistName || options.name || 'Playlist';

    const list = Array.isArray(rawTracks) ? rawTracks : [];
    const total = list.length;

    const isSilent = Boolean(options && (options.silent || options.isSilent));
    const container = isSilent ? null : document.getElementById('toast-container');
    let toast = null;
    let iconSpan = null;

    if (!isSilent) {
      if (activeImportToast && activeImportToast.parentNode === container) {
        toast = activeImportToast;
        iconSpan = toast.querySelector('.toast-icon');
        setImportToastText(toast, `Importing playlist... 0/${total}`, () => {
          if (iconSpan && !iconSpan.querySelector('.riff-g-spinner')) {
            iconSpan.innerHTML = IMPORT_SPINNER_SVG;
          }
        });
      } else if (container) {
        toast = document.createElement('div');
        toast.className = 'riff-toast info wide';
        toast.innerHTML = `<div class="toast-row info"><span class="toast-icon">${IMPORT_SPINNER_SVG}</span><span class="toast-text">Importing playlist... 0/${total}</span></div>`;
        container.appendChild(toast);
        iconSpan = toast.querySelector('.toast-icon');
        activeImportToast = toast;
      }
    }

    const stepSize = total <= 30 ? 1 : Math.max(1, Math.ceil(total / 30));
    const stepDelay = total <= 1 ? 0 : Math.max(10, Math.min(28, Math.floor(420 / Math.max(1, Math.ceil(total / stepSize)))));
    const converted = [];
    let processed = 0;

    for (let i = 0; i < total; i += stepSize) {
      const chunk = list.slice(i, i + stepSize);
      for (const t of chunk) {
        if (!t) continue;
        if (isStaticTikTokTrack(t)) {
          const tid = String(t.id || '').startsWith('tt_') ? String(t.id) : ('tt_' + String(t.id || Date.now()));
          converted.push({
            ...t,
            id: tid,
            isCached: true,
            isTikTok: true,
            staticAudio: true,
            platform: 'tiktok',
            url: 'http://127.0.0.1:' + state.serverPort + '/api/local-track?id=' + encodeURIComponent(cleanTrackId(tid)),
            addedAt: Date.now()
          });
          continue;
        }
        if (!t.title && t.name) t.title = t.name;
        if (!t.artist && t.artists) t.artist = t.artists;
        const title = String(t.title || t.name || '').trim();
        const artist = String(t.artist || t.artists || 'Unknown Artist').trim();
        const thumb = String(
          t.thumbnail || t.cover || t.image || t.artwork ||
          t.album?.images?.[0]?.url || t.albumCover ||
          (t.id && !/^(cand_|dz_|it_|sp_|ym_)/i.test(t.id) ? 'https://i.ytimg.com/vi/' + t.id + '/hqdefault.jpg' : '') ||
          ''
        ).trim();

        const albumArtist = '';
        const album = {};
        const cleanTitleNoFeat = String(t.title || '').replace(/\s*[\(\[]\s*(?:feat\.?|ft\.?|prod\.?|featuring)[^)]*[\)\]]/gi, '').trim();
        const cleanArtistMain = String(t.artist || albumArtist || album.artist || '').split(/[,;&\/]|feat\.?|ft\.?/i)[0].trim();

        const srcPlat = (t.platform === 'youtube' || t.platform === 'ytmusic' || t.platform === 'soundcloud')
          ? t.platform
          : (options.sourcePlatform === 'youtube' || options.sourcePlatform === 'ytmusic' || options.sourcePlatform === 'soundcloud' ? options.sourcePlatform : '');

        if (srcPlat) {
          converted.push({
            id: t.id ? String(t.id) : ('cand_' + Math.random().toString(36).slice(2, 10)),
            title,
            artist,
            duration: Number(t.duration) || 0,
            thumbnail: thumb,
            cover: thumb,
            url: t.url || '',
            searchQuery: `${cleanArtistMain} ${cleanTitleNoFeat}`.trim(),
            platform: srcPlat,
            addedAt: Date.now(),
            isUnavailable: Boolean(t.isUnavailable || t._unavailNotice),
            _unavailNotice: Boolean(t.isUnavailable || t._unavailNotice)
          });
        } else {
          const hasDirectUrl = t.url && /^https?:\/\//i.test(t.url);
          const hasRealId = t.id && !/^(cand_|dz_|it_|sp_|ym_)/i.test(String(t.id)) && hasDirectUrl;
          const spotifyId = /^[A-Za-z0-9]{22}$/.test(String(t.spotifyId || t.id || ''))
            ? String(t.spotifyId || t.id)
            : '';
          converted.push({
            id: hasRealId ? String(t.id) : (spotifyId ? `sp_${spotifyId}` : 'sp_' + Math.random().toString(36).slice(2, 10)),
            spotifyId,
            spotifyUrl: t.spotifyUrl || (spotifyId ? `https://open.spotify.com/track/${spotifyId}` : ''),
            title,
            artist,
            duration: Number(t.duration) || 0,
            thumbnail: thumb,
            cover: thumb,
            url: hasDirectUrl ? t.url : '',
            searchQuery: `${cleanArtistMain} ${cleanTitleNoFeat}`.trim(),
            platform: 'ytmusic',
            addedAt: Date.now(),
            isUnavailable: Boolean(t.isUnavailable || t._unavailNotice),
            _unavailNotice: Boolean(t.isUnavailable || t._unavailNotice)
          });
        }
      }
      processed = Math.min(i + stepSize, total);
      if (toast) {
        setImportToastText(toast, `Importing playlist... ${processed}/${total}`);
      }
      if (typeof onProgress === 'function') {
        onProgress(processed, total);
      }
      if (stepDelay > 0 && processed < total) {
        await new Promise(r => setTimeout(r, stepDelay));
      }
    }

    const validTracks = converted.filter(t => t && t.title);
    const failedCount = total - validTracks.length;
    validTracks.failStats = {
      errors: 0,
      nomatch: failedCount,
      commonError: ''
    };

    if (toast && !isSilent) {
      setImportToastText(toast, `Imported ${validTracks.length} tracks${failedCount > 0 ? ' (' + failedCount + ' not found)' : ''}`, () => {
        toast.className = 'riff-toast success wide';
        const row = toast.querySelector('.toast-row');
        if (row) row.className = 'toast-row success';
        if (iconSpan) iconSpan.innerHTML = IMPORT_CHECKMARK_SVG;
      });
      if (activeImportToast === toast) activeImportToast = null;
      setTimeout(() => {
        toast.classList.add('leaving');
        setTimeout(() => { if (toast.parentNode) toast.remove(); }, 320);
      }, 4500);
    }

    return validTracks;
  }

  var spotifyModal = document.getElementById('spotify-import-modal');
  var btnOpenSpotifyImport = document.getElementById('btn-open-spotify-import');
  var btnCancelSpotifyImport = document.getElementById('btn-cancel-spotify-import');
  var btnConfirmSpotifyImport = document.getElementById('btn-confirm-spotify-import');
  var spotifyImportUrl = document.getElementById('spotify-import-url');
  var spotifyImportTarget = document.getElementById('spotify-import-target');
  var spotifyTargetDropdown = document.getElementById('spotify-target-picker');
  var spotifyTargetTrigger = document.getElementById('spotify-target-trigger');
  var spotifyTargetLabel = document.getElementById('spotify-target-label');
  var spotifyTargetMenu = document.getElementById('spotify-target-list');
  var spotifyProgressWrap = document.getElementById('spotify-import-progress-wrap');
  var spotifyWavyContainer = document.getElementById('spotify-import-wavy-container');
  var spotifyProgressLabel = document.getElementById('spotify-import-progress-label');
  var spotifyStatus = document.getElementById('spotify-import-status');
  var spotifyLinkError = document.getElementById('spotify-link-error');
  var spotifyBtnIcon = document.getElementById('spotify-import-btn-icon');
  var spotifyBtnText = document.getElementById('spotify-import-btn-text');

  var spModesContainer = document.getElementById('sp-modes');
  var btnSpPickFiles = document.getElementById('btn-sp-pick-files');
  var spFileInput = document.getElementById('sp-file-input');
  var spFileInfo = document.getElementById('sp-file-info');
  var spChkLikes = document.getElementById('sp-chk-likes');
  var spChkPlaylists = document.getElementById('sp-chk-playlists');
  var spClientIdInput = document.getElementById('sp-client-id');
  var btnSpLogin = document.getElementById('btn-sp-login');
  var spRedirectUri = document.getElementById('sp-redirect-uri');
  var spLoginStatus = document.getElementById('sp-login-status');
  var spChkLikes2 = document.getElementById('sp-chk-likes-2');
  var spChkPlaylists2 = document.getElementById('sp-chk-playlists-2');
  var currentSpotifyImportMode = 'link';
  var parsedSpotifyExport = { likes: [], playlists: [] };
  var spLoginPollTimer = null;
  var spotifyConnected = false;
  var spotifyHeaders = { 'X-Riff-Token': window.electronAPI?.serverToken || '' };

  async function checkSpotifyAuthStatus() {
    try {
      const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/spotify-status`, { headers: spotifyHeaders });
      const data = await res.json();
      spotifyConnected = !!data.connected;
      if (spLoginStatus) {
        if (spotifyConnected) {
          spLoginStatus.textContent = data.error ? `Connected · ${data.error}` : 'Connected';
          spLoginStatus.style.color = 'var(--md-sys-color-primary, #6750A4)';
        } else if (data.error) {
          spLoginStatus.textContent = data.error;
          spLoginStatus.style.color = 'var(--md-sys-color-error, #ba1a1a)';
        } else {
          spLoginStatus.textContent = 'Not connected';
          spLoginStatus.style.color = 'var(--md-sys-color-outline)';
        }
      }
      if (currentSpotifyImportMode === 'login' && btnConfirmSpotifyImport && btnConfirmSpotifyImport.dataset.action !== 'done') {
        btnConfirmSpotifyImport.disabled = !spotifyConnected;
      }
    } catch (e) {}
  }

  function classifyImportError(provider, statusOrError, body) {
    let status = typeof statusOrError === 'number' ? statusOrError : 0;
    let rawMsg = '';
    if (statusOrError instanceof Error) {
      rawMsg = statusOrError.message || String(statusOrError);
    }
    if (typeof body === 'string') {
      rawMsg = rawMsg ? `${rawMsg} ${body}` : body;
    } else if (body && typeof body === 'object') {
      if (body.status && !status) status = Number(body.status);
      if (body.error) rawMsg = rawMsg ? `${rawMsg} ${body.error}` : String(body.error);
    }
    const msg = (rawMsg || '').toLowerCase();

    const lockIcon = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`;
    const searchIcon = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`;
    const clockIcon = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`;
    const networkIcon = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="1" y1="1" x2="23" y2="23"/><path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55"/><path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39"/><path d="M10.71 5.05A16 16 0 0 1 22.58 9"/><path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><line x1="12" y1="20" x2="12.01" y2="20"/></svg>`;
    const restrictedIcon = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>`;
    const unknownIcon = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`;

    if (body && typeof body === 'object') {
      if (body.code === 'spotify_forbidden' || (provider === 'spotify' && status === 403)) {
        return { code: 'spotify_forbidden', title: 'Spotify refused the request from your network (403). Try again later, use a VPN, or use the Export files tab.', hint: '', icon: restrictedIcon };
      }
      if (body.code === 'spotify_rate_limited' || (provider === 'spotify' && status === 429)) {
        return { code: 'spotify_rate_limited', title: 'Spotify is rate limiting requests. Wait a minute and try again.', hint: '', icon: clockIcon };
      }
      if (body.code === 'spotify_not_found' || (provider === 'spotify' && status === 404)) {
        return { code: 'spotify_not_found', title: 'Playlist not found. Is it public?', hint: '', icon: searchIcon };
      }
    }

    if (!navigator.onLine || msg.includes('network') || msg.includes('fetch') || msg.includes('dns') || msg.includes('econnrefused') || msg.includes('timeout') || msg.includes('offline') || msg.includes('etimedout')) {
      return { code: 'network', title: "Can't reach the service", hint: 'Check your connection', icon: networkIcon };
    }
    if (status === 429 || msg.includes('429') || msg.includes('too many requests')) {
      let hint = 'Try again in a minute';
      const mRetry = msg.match(/retry-after:?\s*(\d+)/i) || msg.match(/try again in\s*(\d+)/i);
      if (mRetry) hint = `Try again in ${mRetry[1]}s`;
      return { code: 'rate_limit', title: 'Too many requests', hint, icon: clockIcon };
    }
    if (status === 404 || msg.includes('404') || msg.includes('not found') || msg.includes('deleted') || msg.includes('does not exist') || msg.includes('incomplete youtube id') || msg.includes('unsupported link') || msg.includes('invalid spotify playlist url') || msg.includes('invalid apple music playlist url')) {
      return { code: 'not_found', title: 'Playlist not found', hint: 'Check the link', icon: searchIcon };
    }
    if (msg.includes('private') || msg.includes('isprivate') || msg.includes('sign in') || msg.includes('signin') || status === 401 || (provider !== 'spotify' && (status === 403 || msg.includes('403')))) {
      return { code: 'private', title: 'Your playlist is private', hint: 'Make it public and try again', icon: lockIcon };
    }
    if (status === 403 || msg.includes('403') || msg.includes('forbidden') || msg.includes('restricted') || msg.includes('refused')) {
      return { code: 'restricted', title: "Spotify doesn't allow reading this playlist", hint: 'Try the Export files method', icon: restrictedIcon };
    }
    return { code: 'unknown', title: "Couldn't read this playlist", hint: (provider === 'spotify' || provider === 'apple') ? 'Try the Export files method' : 'Check the link', icon: unknownIcon };
  }

  function showImportError(containerEl, errInfo) {
    if (!containerEl) return;
    containerEl.innerHTML = `
      <div class="import-error-icon">${errInfo.icon}</div>
      <div class="import-error-content">
        <div class="import-error-title">${escapeHtml(errInfo.title)}</div>
        <div class="import-error-hint">${escapeHtml(errInfo.hint)}</div>
      </div>
    `;
    containerEl.classList.remove('hidden');
  }

  function clearImportError(containerEl) {
    if (!containerEl) return;
    containerEl.innerHTML = '';
    containerEl.classList.add('hidden');
  }

  function setSpotifyImportMode(mode) {
    currentSpotifyImportMode = mode || 'link';
    if (spModesContainer) {
      spModesContainer.querySelectorAll('button').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.mode === currentSpotifyImportMode);
      });
    }
    clearImportError(spotifyLinkError);
    if (spotifyModal) {
      spotifyModal.querySelectorAll('.sp-pane').forEach(pane => {
        pane.classList.toggle('hidden', pane.dataset.mode !== currentSpotifyImportMode);
      });
    }
    if (spotifyStatus) {
      spotifyStatus.classList.add('hidden');
      spotifyStatus.textContent = '';
      spotifyStatus.style.color = '';
    }
    if (currentSpotifyImportMode === 'login') {
      checkSpotifyAuthStatus();
    } else {
      if (btnConfirmSpotifyImport && btnConfirmSpotifyImport.dataset.action !== 'done') {
        btnConfirmSpotifyImport.disabled = false;
      }
    }
  }

  if (spModesContainer) {
    spModesContainer.querySelectorAll('button').forEach(btn => {
      btn.addEventListener('click', () => {
        setSpotifyImportMode(btn.dataset.mode);
      });
    });
  }

  if (spClientIdInput) {
    const savedId = localStorage.getItem('riff_spotify_client_id') || '';
    spClientIdInput.value = savedId;
    if (btnSpLogin) {
      btnSpLogin.disabled = !/^[a-f0-9]{32}$/i.test(savedId.trim());
    }
    spClientIdInput.addEventListener('input', () => {
      const val = spClientIdInput.value.trim();
      localStorage.setItem('riff_spotify_client_id', val);
      if (btnSpLogin) {
        btnSpLogin.disabled = !/^[a-f0-9]{32}$/i.test(val);
      }
    });
  }

  if (btnSpLogin) {
    btnSpLogin.addEventListener('click', async () => {
      const clientId = spClientIdInput ? spClientIdInput.value.trim() : '';
      if (!/^[a-f0-9]{32}$/i.test(clientId)) {
        if (spLoginStatus) {
          spLoginStatus.textContent = 'Invalid Client ID';
          spLoginStatus.style.color = 'var(--md-sys-color-error, #ba1a1a)';
        }
        return;
      }

      if (spLoginStatus) {
        spLoginStatus.textContent = 'Starting login...';
        spLoginStatus.style.color = 'var(--md-sys-color-on-surface-variant)';
      }

      try {
        const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/spotify-auth-start?clientId=${encodeURIComponent(clientId)}`, { headers: spotifyHeaders });
        const data = await res.json();
        if (!data.success) {
          if (spLoginStatus) {
            spLoginStatus.textContent = data.error || 'Failed to start auth';
            spLoginStatus.style.color = 'var(--md-sys-color-error, #ba1a1a)';
          }
          return;
        }

        if (spRedirectUri && data.redirectUri) {
          spRedirectUri.textContent = data.redirectUri;
        }

        if (window.electronAPI && typeof window.electronAPI.openExternal === 'function') {
          window.electronAPI.openExternal(data.url);
        } else {
          window.open(data.url, '_blank');
        }

        if (spLoginStatus) {
          spLoginStatus.textContent = 'Waiting for login in browser...';
          spLoginStatus.style.color = 'var(--md-sys-color-on-surface-variant)';
        }

        if (spLoginPollTimer) clearInterval(spLoginPollTimer);
        let elapsed = 0;
        spLoginPollTimer = setInterval(async () => {
          elapsed += 2000;
          if (elapsed > 180000) {
            clearInterval(spLoginPollTimer);
            spLoginPollTimer = null;
            if (spLoginStatus) {
              spLoginStatus.textContent = 'Login timed out';
              spLoginStatus.style.color = 'var(--md-sys-color-error, #ba1a1a)';
            }
            return;
          }
          try {
            const sRes = await fetch(`http://127.0.0.1:${state.serverPort}/api/spotify-status`, { headers: spotifyHeaders });
            const sData = await sRes.json();
            if (sData.connected) {
              clearInterval(spLoginPollTimer);
              spLoginPollTimer = null;
              spotifyConnected = true;
              if (spLoginStatus) {
                spLoginStatus.textContent = sData.error ? `Connected · ${sData.error}` : 'Connected';
                spLoginStatus.style.color = 'var(--md-sys-color-primary, #6750A4)';
              }
              if (currentSpotifyImportMode === 'login' && btnConfirmSpotifyImport) {
                btnConfirmSpotifyImport.disabled = false;
              }
            } else if (sData.error) {
              clearInterval(spLoginPollTimer);
              spLoginPollTimer = null;
              if (spLoginStatus) {
                spLoginStatus.textContent = sData.error;
                spLoginStatus.style.color = 'var(--md-sys-color-error, #ba1a1a)';
              }
              return;
            }
          } catch (e) {}
        }, 2000);
      } catch (err) {
        if (spLoginStatus) {
          spLoginStatus.textContent = err.message || 'Error connecting to server';
          spLoginStatus.style.color = 'var(--md-sys-color-error, #ba1a1a)';
        }
      }
    });
  }

  if (btnSpPickFiles && spFileInput) {
    btnSpPickFiles.addEventListener('click', () => spFileInput.click());
    spFileInput.addEventListener('change', async () => {
      parsedSpotifyExport = { likes: [], playlists: [] };
      const files = Array.from(spFileInput.files || []);
      if (!files.length) {
        if (spFileInfo) spFileInfo.textContent = 'No files selected';
        return;
      }
      const names = [];
      for (const file of files) {
        names.push(file.name);
        try {
          const text = await file.text();
          const json = JSON.parse(text);
          const rawTracks = Array.isArray(json?.tracks) ? json.tracks : (Array.isArray(json) ? json : null);
          if (rawTracks) {
            for (const item of rawTracks) {
              const title = item.track || item.trackName;
              const artist = item.artist || item.artistName;
              const durMs = item.durationMs || item.duration_ms || item.msPlayed;
              const duration = durMs ? Math.round(durMs / 1000) : undefined;
              if (title && artist) {
                parsedSpotifyExport.likes.push({ title: String(title).trim(), artist: String(artist).trim(), duration });
              }
            }
          }
          const rawPlaylists = Array.isArray(json?.playlists) ? json.playlists : (Array.isArray(json) && json[0]?.items ? json : null);
          if (rawPlaylists) {
            for (const pl of rawPlaylists) {
              const plName = pl.name || 'Imported Playlist';
              const plTracks = [];
              const items = Array.isArray(pl.items) ? pl.items : [];
              for (const it of items) {
                if (!it || !it.track) continue;
                const title = it.track.trackName || it.track.track;
                const artist = it.track.artistName || it.track.artist;
                const durMs = it.track.durationMs || it.track.duration_ms;
                const duration = durMs ? Math.round(durMs / 1000) : undefined;
                if (title && artist) {
                  plTracks.push({ title: String(title).trim(), artist: String(artist).trim(), duration });
                }
              }
              if (plTracks.length) {
                parsedSpotifyExport.playlists.push({ name: plName, tracks: plTracks });
              }
            }
          }
        } catch (e) {}
      }
      if (spFileInfo) spFileInfo.textContent = names.join(', ');
    });
  }

  var TARGET_PLUS_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';
  var TARGET_HEART_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 20.6C11.15 20.6 10.22 19.9 9.15 19.04C6.15 16.66 2.25 14.08 2.25 9.25C2.25 5.95 4.85 3.5 7.95 3.5C9.78 3.5 11.22 4.38 12 5.65C12.78 4.38 14.22 3.5 16.05 3.5C19.15 3.5 21.75 5.95 21.75 9.25C21.75 14.08 17.85 16.66 14.85 19.04C13.78 19.9 12.85 20.6 12 20.6Z"/></svg>';
  var TARGET_MUSIC_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
  var TARGET_CHECK_SVG = '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="5 12.5 10 17.5 19 7.5"/></svg>';

  function getImportPlaylistCoverUrl(playlist) {
    if (!playlist) return '';
    if (playlist.cover && typeof playlist.cover === 'string' && playlist.cover.trim()) {
      return playlist.cover.trim();
    }
    if (Array.isArray(playlist.tracks) && playlist.tracks.length > 0) {
      for (let i = 0; i < Math.min(playlist.tracks.length, 4); i++) {
        const tr = playlist.tracks[i];
        if (!tr) continue;
        const thumb = typeof getTrackThumbUrl === 'function'
          ? getTrackThumbUrl(tr)
          : (tr.thumbnail || tr.cover || tr.image || tr.artwork || '');
        if (thumb && typeof thumb.trim === 'function' && thumb.trim()) return thumb.trim();
      }
    }
    return '';
  }

  function renderImportTargetThumbHtml(item) {
    if (!item) return TARGET_PLUS_SVG;
    if (item.kind === 'new') return TARGET_PLUS_SVG;
    if (item.kind === 'favorites') return TARGET_HEART_SVG;
    if (item.cover) {
      return `${TARGET_MUSIC_SVG}<img class="cpm-target-cover" src="${escapeHtml(item.cover)}" alt="" loading="lazy" onerror="this.style.display='none'">`;
    }
    return TARGET_MUSIC_SVG;
  }

  function renderImportTriggerThumbHtml(item) {
    if (!item) return TARGET_PLUS_SVG;
    if (item.kind === 'new') return TARGET_PLUS_SVG;
    if (item.kind === 'favorites') return TARGET_HEART_SVG;
    if (item.cover) {
      return `<img src="${escapeHtml(item.cover)}" alt="" onerror="this.style.display='none'">`;
    }
    return TARGET_MUSIC_SVG;
  }

  function populateTargetPicker(selectId, triggerId, pickerId, listId, labelId, thumbId, options = {}) {
    const sel = document.getElementById(selectId);
    const trig = document.getElementById(triggerId);
    const picker = document.getElementById(pickerId);
    const listEl = document.getElementById(listId);
    const lbl = document.getElementById(labelId);
    const thumbEl = thumbId ? document.getElementById(thumbId) : null;
    if (!sel || !listEl) return;

    const newValue = options.newValue !== undefined ? options.newValue : '__new__';
    const newLabel = options.newLabel || 'New playlist';
    const includeFavorites = options.includeFavorites !== false;

    const items = [{ value: newValue, label: newLabel, kind: 'new', cover: '' }];
    if (includeFavorites) {
      items.push({ value: '__favorites__', label: 'Favorites', kind: 'favorites', cover: '' });
    }
    (state.playlists || []).forEach(p => {
      items.push({
        value: p.id,
        label: p.name || 'untitled',
        kind: 'playlist',
        cover: getImportPlaylistCoverUrl(p)
      });
    });

    sel.innerHTML = '';
    listEl.innerHTML = '';

    const setSelectedItem = (selectedItem) => {
      if (!selectedItem) return;
      sel.value = selectedItem.value;
      if (lbl) lbl.textContent = selectedItem.label;
      if (thumbEl) thumbEl.innerHTML = renderImportTriggerThumbHtml(selectedItem);
      listEl.querySelectorAll('.cpm-target-row').forEach(r => {
        const isSel = r.dataset.value === String(selectedItem.value);
        r.classList.toggle('selected', isSel);
        r.setAttribute('aria-selected', isSel ? 'true' : 'false');
      });
    };

    items.forEach((item, index) => {
      const opt = document.createElement('option');
      opt.value = item.value;
      opt.textContent = item.label;
      sel.appendChild(opt);

      const row = document.createElement('button');
      row.type = 'button';
      row.className = `cpm-target-row${index === 0 ? ' selected' : ''}`;
      row.dataset.value = String(item.value);
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', index === 0 ? 'true' : 'false');
      row.innerHTML = `
        <span class="cpm-target-thumb">${renderImportTargetThumbHtml(item)}</span>
        <span class="cpm-target-name">${escapeHtml(item.label)}</span>
        <span class="cpm-target-check" aria-hidden="true">${TARGET_CHECK_SVG}</span>
      `;
      row.addEventListener('click', (e) => {
        e.stopPropagation();
        setSelectedItem(item);
        if (picker && picker._collapseTimer) {
          clearTimeout(picker._collapseTimer);
          picker._collapseTimer = null;
        }
        if (picker) {
          picker._collapseTimer = setTimeout(() => {
            picker._collapseTimer = null;
            picker.classList.remove('open');
            if (trig) trig.setAttribute('aria-expanded', 'false');
          }, 180);
        }
      });
      listEl.appendChild(row);
    });

    setSelectedItem(items[0]);
    if (picker) {
      if (picker._collapseTimer) {
        clearTimeout(picker._collapseTimer);
        picker._collapseTimer = null;
      }
      picker.classList.remove('open');
    }
    if (trig) trig.setAttribute('aria-expanded', 'false');

    if (trig && picker && !trig._pickerBound) {
      trig._pickerBound = true;
      trig.addEventListener('click', (e) => {
        e.stopPropagation();
        if (picker._collapseTimer) {
          clearTimeout(picker._collapseTimer);
          picker._collapseTimer = null;
        }
        const isOpen = picker.classList.toggle('open');
        trig.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      });
    }
  }

  function openSpotifyImportModal() {
    if (!spotifyModal) return;
    if (spLoginPollTimer) { clearInterval(spLoginPollTimer); spLoginPollTimer = null; }
    setSpotifyImportMode('link');
    parsedSpotifyExport = { likes: [], playlists: [] };
    if (spFileInput) spFileInput.value = '';
    if (spFileInfo) spFileInfo.textContent = 'No files selected';
    if (spChkLikes) { spChkLikes.checked = true; spChkLikes.disabled = false; }
    if (spChkPlaylists) { spChkPlaylists.checked = true; spChkPlaylists.disabled = false; }
    if (spChkLikes2) { spChkLikes2.checked = true; spChkLikes2.disabled = false; }
    if (spChkPlaylists2) { spChkPlaylists2.checked = true; spChkPlaylists2.disabled = false; }
    if (btnSpPickFiles) btnSpPickFiles.disabled = false;
    const savedId = localStorage.getItem('riff_spotify_client_id') || '';
    if (spClientIdInput) spClientIdInput.value = savedId;
    if (btnSpLogin) btnSpLogin.disabled = !/^[a-f0-9]{32}$/i.test(savedId.trim());
    if (spRedirectUri) spRedirectUri.textContent = `http://127.0.0.1:${state.serverPort || 38472}/api/spotify-callback`;
    if (spotifyImportUrl) {
      spotifyImportUrl.value = '';
      spotifyImportUrl.disabled = false;
      updateDetectedPlatformBadge(spotifyImportUrl, document.getElementById('spotify-url-icon'), null);
    }
    clearImportError(spotifyLinkError);
    if (spotifyTargetTrigger) spotifyTargetTrigger.disabled = false;
    if (spotifyImportTarget) spotifyImportTarget.disabled = false;
    populateTargetPicker(
      'spotify-import-target',
      'spotify-target-trigger',
      'spotify-target-picker',
      'spotify-target-list',
      'spotify-target-label',
      'spotify-target-thumb',
      { newValue: 'new', newLabel: 'New playlist', includeFavorites: true }
    );
    if (spotifyProgressWrap) spotifyProgressWrap.classList.add('hidden');
    if (spotifyWavyContainer) spotifyWavyContainer.innerHTML = '';
    if (spotifyStatus) {
      spotifyStatus.classList.add('hidden');
      spotifyStatus.textContent = '';
      spotifyStatus.style.color = '';
    }
    if (btnConfirmSpotifyImport) {
      btnConfirmSpotifyImport.disabled = false;
      if (spotifyBtnIcon) spotifyBtnIcon.classList.remove('hidden');
      if (spotifyBtnText) spotifyBtnText.textContent = 'Import from Spotify';
      btnConfirmSpotifyImport.dataset.action = 'import';
    }
    if (btnCancelSpotifyImport) btnCancelSpotifyImport.disabled = false;
    openModal(spotifyModal);
    if (spotifyImportUrl) spotifyImportUrl.focus();
  }

  function closeSpotifyImportModal() {
    if (spLoginPollTimer) { clearInterval(spLoginPollTimer); spLoginPollTimer = null; }
    if (spotifyModal) closeModal(spotifyModal);
  }

  async function runSpotifyImport({ likes = [], playlists = [], skippedPlaylists = [] }) {
    const likesToImport = likes || [];
    const playlistsToImport = playlists || [];
    const totalItemsCount = likesToImport.length + playlistsToImport.reduce((acc, p) => acc + (p.tracks ? p.tracks.length : 0), 0);

    if (totalItemsCount === 0) {
      if (spotifyStatus) {
        spotifyStatus.textContent = 'No tracks found to import';
        spotifyStatus.style.color = 'var(--md-sys-color-error, #ba1a1a)';
        spotifyStatus.classList.remove('hidden');
      }
      return;
    }

    closeSpotifyImportModal();
    showImportSpinnerToast('Importing Spotify library...');

    const hasBusy = typeof beginBusy === 'function';
    if (hasBusy) beginBusy('import');

    let globalCompleted = 0;
    let totalFoundCount = 0;
    try {
      if (likesToImport.length > 0) {
        const foundLikes = await matchSpotifyTracks(likesToImport, 'Liked Songs');
        globalCompleted += likesToImport.length;
        totalFoundCount += foundLikes.length;
        let addedFav = false;
        for (const track of foundLikes) {
          if (!state.favorites.some(f => isSameTrack(f, track))) {
            state.favorites.push(stampAddedAt(track));
            if (typeof window.invalidateFavoritesIndex === 'function') window.invalidateFavoritesIndex();
            addedFav = true;
          }
        }
        if (addedFav) {
          localStorage.setItem('devsize_favorites', JSON.stringify(state.favorites));
          updateFavoritesBadge();
          updateFavoriteIcon();
          if (state.currentView === 'favorites') renderFavoritesView();
          hydrateMissingPlaylistCovers(state.favorites);
        }
      }

      if (playlistsToImport.length > 0) {
        for (const pl of playlistsToImport) {
          const found = await matchSpotifyTracks(pl.tracks || [], pl.name || 'Playlist');
          globalCompleted += (pl.tracks || []).length;
          createPlaylist(pl.name, found, pl.cover || '', {
            importedPlatform: 'spotify',
            importedAt: Date.now()
          });
        }
      }
    } catch (err) {
      dismissImportSpinnerToast();
      showToast(err.message || 'Failed to import tracks', 'error');
    } finally {
      if (btnConfirmSpotifyImport) btnConfirmSpotifyImport.disabled = false;
      if (btnCancelSpotifyImport) btnCancelSpotifyImport.disabled = false;
      if (btnSpPickFiles) btnSpPickFiles.disabled = false;
      if (btnSpLogin && spClientIdInput) btnSpLogin.disabled = !/^[a-f0-9]{32}$/i.test(spClientIdInput.value.trim());
      if (spChkLikes) spChkLikes.disabled = false;
      if (spChkPlaylists) spChkPlaylists.disabled = false;
      if (spChkLikes2) spChkLikes2.disabled = false;
      if (spChkPlaylists2) spChkPlaylists2.disabled = false;
      if (hasBusy && typeof endBusy === 'function') endBusy('import');
    }
  }

  async function handleSpotifyFileImport() {
    const doLikes = !!(spChkLikes && spChkLikes.checked);
    const doPlaylists = !!(spChkPlaylists && spChkPlaylists.checked);

    if (!doLikes && !doPlaylists) {
      if (spotifyStatus) {
        spotifyStatus.textContent = 'Select at least Liked songs or Playlists';
        spotifyStatus.style.color = 'var(--md-sys-color-error, #ba1a1a)';
        spotifyStatus.classList.remove('hidden');
      }
      return;
    }

    const likesToImport = doLikes ? (parsedSpotifyExport.likes || []) : [];
    const playlistsToImport = doPlaylists ? (parsedSpotifyExport.playlists || []) : [];
    if (!likesToImport.length && !playlistsToImport.length) {
      if (spotifyStatus) {
        spotifyStatus.textContent = 'No tracks found in the selected files';
        spotifyStatus.style.color = 'var(--md-sys-color-error, #ba1a1a)';
        spotifyStatus.classList.remove('hidden');
      }
      return;
    }
    await runSpotifyImport({ likes: likesToImport, playlists: playlistsToImport });
  }

  async function handleSpotifyLoginImport() {
    const doLikes = !!(spChkLikes2 && spChkLikes2.checked);
    const doPlaylists = !!(spChkPlaylists2 && spChkPlaylists2.checked);

    if (!doLikes && !doPlaylists) {
      if (spotifyStatus) {
        spotifyStatus.textContent = 'Select at least Liked songs or Playlists';
        spotifyStatus.style.color = 'var(--md-sys-color-error, #ba1a1a)';
        spotifyStatus.classList.remove('hidden');
      }
      return;
    }

    closeSpotifyImportModal();
    showImportSpinnerToast('Fetching Spotify library...');

    try {
      const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/spotify-library?likes=${doLikes ? 1 : 0}&playlists=${doPlaylists ? 1 : 0}`, { headers: spotifyHeaders });
      const data = await res.json();
      if (!data.success) {
        dismissImportSpinnerToast();
        showToast(data.error || 'Failed to fetch Spotify library', 'error');
        return;
      }

      if (!(data.likes?.length || data.playlists?.some(pl => pl.tracks?.length))) {
        dismissImportSpinnerToast();
        showToast('No tracks found in your Spotify library', 'warning');
        return;
      }

      const skippedPlaylists = Array.isArray(data.skippedPlaylists) ? data.skippedPlaylists : [];
      if (skippedPlaylists.length > 0) {
        const skippedDetails = skippedPlaylists
          .map(playlist => `${playlist.name || 'Untitled playlist'}: ${playlist.error || 'Unavailable'}`)
          .join('\n');
        const shouldContinue = window.confirm(
          `Some Spotify playlists could not be loaded:\n\n${skippedDetails}\n\nImport the tracks that are available?`
        );
        if (!shouldContinue) {
          dismissImportSpinnerToast();
          return;
        }
      }

      await runSpotifyImport({ likes: data.likes || [], playlists: data.playlists || [], skippedPlaylists: data.skippedPlaylists || [] });
    } catch (err) {
      dismissImportSpinnerToast();
      showToast(err.message || 'Failed to fetch Spotify library', 'error');
    }
  }

  async function handleSpotifyImportAction() {
    if (currentSpotifyImportMode === 'file') {
      return handleSpotifyFileImport();
    }

    if (currentSpotifyImportMode === 'login') {
      return handleSpotifyLoginImport();
    }

    const url = spotifyImportUrl ? spotifyImportUrl.value.trim() : '';
    if (!url) {
      const errInfo = classifyImportError('spotify', 404, 'invalid spotify playlist url');
      showImportError(spotifyLinkError, errInfo);
      return;
    }

    clearImportError(spotifyLinkError);
    const targetVal = spotifyImportTarget ? spotifyImportTarget.value : 'new';
    const doSync = !!document.getElementById('chk-sp-sync-playlist')?.checked;
    closeSpotifyImportModal();
    showImportSpinnerToast('Importing playlist...');

    try {
      const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/spotify-import?url=${encodeURIComponent(url)}`, { headers: spotifyHeaders });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || !Array.isArray(data.tracks) || data.tracks.length === 0) {
        dismissImportSpinnerToast();
        const errInfo = classifyImportError('spotify', res.status, data);
        showToast(errInfo.userMessage || 'Failed to import Spotify playlist', 'error');
        return;
      }

      const tracks = data.tracks;
      const foundTracks = await matchSpotifyTracks(tracks, data.name || 'Spotify Playlist', null, { playlistCover: '' });

      if (targetVal === '__favorites__') {
        const existingMap = new Set(state.favorites.map(f => getTrackCanonicalId(f) || f.id));
        const newFavs = foundTracks.filter(t => !existingMap.has(getTrackCanonicalId(t) || t.id));
        state.favorites.push(...newFavs.map(stampAddedAt));
        if (typeof window.invalidateFavoritesIndex === 'function') window.invalidateFavoritesIndex();
        localStorage.setItem('devsize_favorites', JSON.stringify(state.favorites));
        if (typeof updateFavoritesBadge === 'function') updateFavoritesBadge();
        if (typeof updateFavoriteIcon === 'function') updateFavoriteIcon();
        if (state.currentView === 'favorites' && typeof renderFavoritesView === 'function') renderFavoritesView();
        hydrateMissingPlaylistCovers(state.favorites);
      } else if (targetVal !== 'new' && targetVal !== '__new__') {
        const pl = state.playlists.find(p => p.id === targetVal);
        if (pl) {
          if (!pl.cover && data.cover) pl.cover = data.cover;
          const normImportText = (v) => String(v || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
          const normImportUrl = (v) => String(v || '').trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
          const trackDedupKeys = (t) => {
            const ks = [];
            if (!t || typeof t !== 'object') return ks;
            const cid = typeof getTrackCanonicalId === 'function' ? String(getTrackCanonicalId(t) || '').trim().toLowerCase() : '';
            if (cid) ks.push('cid:' + cid);
            if (t.id !== undefined && t.id !== null && String(t.id).trim()) ks.push('id:' + String(t.id).trim().toLowerCase());
            const u = normImportUrl(t.originalUrl || t.webpage_url || t.sourceUrl || t.url || '');
            if (u) ks.push('url:' + u);
            const nt = normImportText(t.title);
            const na = normImportText(t.artist);
            if (nt) ks.push('ta:' + na + '::' + nt);
            return ks;
          };
          const existingKeys = new Set();
          (pl.tracks || []).forEach(t => trackDedupKeys(t).forEach(k => existingKeys.add(k)));
          const newTracks = [];
          foundTracks.forEach(t => {
            const ks = trackDedupKeys(t);
            if (ks.length === 0 || ks.some(k => existingKeys.has(k))) return;
            ks.forEach(k => existingKeys.add(k));
            newTracks.push(stampAddedAt(t));
          });
          pl.tracks.push(...newTracks);
          localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists));
          renderPlaylistsList();
          if (state.currentView === 'playlist-detail' && state.currentPlaylistId === targetVal) {
            openPlaylistDetail(targetVal);
          }
          hydrateMissingPlaylistCovers(pl);
        } else {
          createPlaylist(data.name || 'Spotify Playlist', foundTracks, data.cover || '', {
            syncEnabled: doSync,
            syncUrl: doSync ? url : '',
            syncPlatform: doSync ? 'spotify' : '',
            importedPlatform: 'spotify',
            importedAt: Date.now(),
            lastSyncedAt: Date.now()
          });
        }
      } else {
        createPlaylist(data.name || 'Spotify Playlist', foundTracks, data.cover || '', {
          syncEnabled: doSync,
          syncUrl: doSync ? url : '',
          syncPlatform: doSync ? 'spotify' : '',
          importedPlatform: 'spotify',
          importedAt: Date.now(),
          lastSyncedAt: Date.now()
        });
      }
    } catch (err) {
      dismissImportSpinnerToast();
      const errInfo = classifyImportError('spotify', err, err.message);
      showToast(errInfo.userMessage || 'Failed to import Spotify playlist', 'error');
    }
  }

  if (btnOpenSpotifyImport) btnOpenSpotifyImport.addEventListener('click', openSpotifyImportModal);
  var btnCpmSpotify = document.getElementById('btn-cpm-spotify');
  if (btnCpmSpotify) btnCpmSpotify.addEventListener('click', () => {
    document.getElementById('create-playlist-modal')?.classList.add('hidden');
    openSpotifyImportModal();
    const card = document.querySelector('#spotify-import-modal .dialog-card');
    if (card) {
      card.classList.remove('cpm-slide-from-right');
      void card.offsetWidth;
      card.classList.add('cpm-slide-from-right');
      setTimeout(() => card.classList.remove('cpm-slide-from-right'), 250);
    }
  });
  var btnCpmApple = document.getElementById('btn-cpm-apple');
  if (btnCpmApple) btnCpmApple.addEventListener('click', () => {
    document.getElementById('create-playlist-modal')?.classList.add('hidden');
    openAppleImportModal();
    const card = document.querySelector('#apple-import-modal .dialog-card');
    if (card) {
      card.classList.remove('cpm-slide-from-right');
      void card.offsetWidth;
      card.classList.add('cpm-slide-from-right');
      setTimeout(() => card.classList.remove('cpm-slide-from-right'), 250);
    }
  });
  if (btnCancelSpotifyImport) btnCancelSpotifyImport.addEventListener('click', closeSpotifyImportModal);
  if (btnConfirmSpotifyImport) btnConfirmSpotifyImport.addEventListener('click', handleSpotifyImportAction);
  if (spotifyImportUrl) {
    spotifyImportUrl.addEventListener('input', () => clearImportError(spotifyLinkError));
    spotifyImportUrl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleSpotifyImportAction();
      }
    });
  }

  var appleModal = document.getElementById('apple-import-modal');

  var btnOpenAppleImport = document.getElementById('btn-open-apple-import');
  var btnCancelAppleImport = document.getElementById('btn-cancel-apple-import');
  var btnConfirmAppleImport = document.getElementById('btn-confirm-apple-import');
  var appleImportUrl = document.getElementById('apple-import-url');
  var appleLinkError = document.getElementById('apple-link-error');
  var appleImportTarget = document.getElementById('apple-import-target');
  var appleTargetDropdown = document.getElementById('apple-target-picker');
  var appleTargetTrigger = document.getElementById('apple-target-trigger');
  var appleTargetLabel = document.getElementById('apple-target-label');
  var appleTargetMenu = document.getElementById('apple-target-list');
  var appleModesContainer = document.getElementById('apple-modes');
  var btnApplePickFiles = document.getElementById('btn-apple-pick-files');
  var appleFileInput = document.getElementById('apple-file-input');
  var appleFileInfo = document.getElementById('apple-file-info');
  var appleChkContainer = document.getElementById('apple-chk-container');
  var appleChkLikes = document.getElementById('apple-chk-likes');
  var appleChkPlaylists = document.getElementById('apple-chk-playlists');
  var appleFileSummary = document.getElementById('apple-file-summary');
  var appleProgressWrap = document.getElementById('apple-import-progress-wrap');
  var appleWavyContainer = document.getElementById('apple-import-wavy-container');
  var appleProgressLabel = document.getElementById('apple-import-progress-label');
  var appleStatus = document.getElementById('apple-import-status');
  var appleBtnIcon = document.getElementById('apple-import-btn-icon');
  var appleBtnText = document.getElementById('apple-import-btn-text');

  var currentAppleImportMode = 'link';
  var parsedAppleExport = { likes: [], playlists: [] };

  function parseAppleDuration(val) {
    if (val == null) return undefined;
    const s = String(val).trim();
    if (!s) return undefined;
    if (s.includes(':')) {
      const parts = s.split(':').map(Number);
      if (parts.some(isNaN)) return undefined;
      if (parts.length === 2) return parts[0] * 60 + parts[1];
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    const n = Number(s);
    if (!isNaN(n)) return n > 1000 ? Math.round(n / 1000) : Math.round(n);
    return undefined;
  }

  function parseAppleCSV(text) {
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (!lines.length) return { headers: [], rows: [] };
    const delim = lines[0].includes('\t') ? '\t' : (lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',');
    function splitRow(row) {
      const res = [];
      let cur = '';
      let inQuotes = false;
      for (let i = 0; i < row.length; i++) {
        const c = row[i];
        if (c === '"') {
          if (inQuotes && row[i + 1] === '"') { cur += '"'; i++; }
          else inQuotes = !inQuotes;
        } else if (c === delim && !inQuotes) {
          res.push(cur.trim());
          cur = '';
        } else cur += c;
      }
      res.push(cur.trim());
      return res;
    }
    const headers = splitRow(lines[0]).map(h => h.toLowerCase().replace(/['"]/g, ''));
    const rows = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = splitRow(lines[i]);
      const row = {};
      for (let j = 0; j < headers.length; j++) row[headers[j]] = cols[j] || '';
      rows.push(row);
    }
    return { headers, rows };
  }

  function parseAppleExportCSV(text) {
    const { headers, rows } = parseAppleCSV(text);
    const titleCol = headers.find(h => /^(title|name|track\s*name|song(\s*name)?|track\s*description)$/i.test(h)) || headers.find(h => /(title|song|track)/i.test(h));
    const artistCol = headers.find(h => /^(artist(\s*name)?|artist\(s\)|creator|uploader)$/i.test(h)) || headers.find(h => /artist/i.test(h));
    const durCol = headers.find(h => /(duration|time|length)/i.test(h));
    const plCol = headers.find(h => /(playlist(\s*name)?|container(\s*description|\s*name)?)/i.test(h));

    const likes = [];
    const playlistsMap = new Map();

    for (const r of rows) {
      const title = titleCol ? r[titleCol] : '';
      const artist = artistCol ? r[artistCol] : '';
      if (!title || !artist) continue;
      const dur = durCol ? parseAppleDuration(r[durCol]) : undefined;
      const pl = plCol ? r[plCol].trim() : '';
      const track = { title: title.trim(), artist: artist.trim(), duration: dur };
      if (pl) {
        if (!playlistsMap.has(pl)) playlistsMap.set(pl, []);
        playlistsMap.get(pl).push(track);
      } else {
        likes.push(track);
      }
    }
    const playlists = [];
    for (const [name, tracks] of playlistsMap.entries()) playlists.push({ name, tracks });
    return { likes, playlists };
  }

  function parseAppleExportJSON(json) {
    const likes = [];
    const playlistsMap = new Map();

    function walk(node, currentPl = '') {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        for (const item of node) walk(item, currentPl);
        return;
      }

      let pl = currentPl;
      if (node.playlistName || node.playlist || node['playlist name']) {
        pl = node.playlistName || node.playlist || node['playlist name'];
      }

      if (Array.isArray(node.tracks) && (node.name || node.title)) {
        const pName = node.name || node.title;
        for (const t of node.tracks) walk(t, pName);
        return;
      }
      if (Array.isArray(node.items) && (node.name || node.title)) {
        const pName = node.name || node.title;
        for (const t of node.items) walk(t, pName);
        return;
      }

      const title = String(node.title || node.name || node.trackName || node.song || node['track name'] || node['song name'] || '').trim();
      const artist = String(node.artistName || node.artist || node.artist_name || node['artist name'] || '').trim();
      const durRaw = node.durationInMillis || node.duration || node.duration_ms || node.time || node.trackDuration;
      const duration = parseAppleDuration(durRaw);

      if (title && artist && (node.type === 'song' || node.type === 'songs' || duration || pl || node.contentDescriptor)) {
        const track = { title, artist, duration };
        if (pl) {
          if (!playlistsMap.has(pl)) playlistsMap.set(pl, []);
          playlistsMap.get(pl).push(track);
        } else {
          likes.push(track);
        }
        return;
      }

      for (const k of Object.keys(node)) {
        walk(node[k], pl);
      }
    }

    walk(json);
    const playlists = [];
    for (const [name, tracks] of playlistsMap.entries()) playlists.push({ name, tracks });
    return { likes, playlists };
  }

  function setAppleImportMode(mode) {
    currentAppleImportMode = mode || 'link';
    if (appleModesContainer) {
      appleModesContainer.querySelectorAll('button').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.mode === currentAppleImportMode);
      });
    }
    clearImportError(appleLinkError);
    if (appleModal) {
      appleModal.querySelectorAll('.sp-pane').forEach(pane => {
        pane.classList.toggle('hidden', pane.dataset.mode !== currentAppleImportMode);
      });
    }
    if (appleStatus) {
      appleStatus.classList.add('hidden');
      appleStatus.textContent = '';
      appleStatus.style.color = '';
    }
    if (btnConfirmAppleImport && btnConfirmAppleImport.dataset.action !== 'done') {
      btnConfirmAppleImport.disabled = false;
    }
  }

  if (appleModesContainer) {
    appleModesContainer.querySelectorAll('button').forEach(btn => {
      btn.addEventListener('click', () => {
        setAppleImportMode(btn.dataset.mode);
      });
    });
  }

  if (btnApplePickFiles && appleFileInput) {
    btnApplePickFiles.addEventListener('click', () => {
      appleFileInput.click();
    });

    appleFileInput.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      if (!files.length) return;
      parsedAppleExport = { likes: [], playlists: [] };
      const names = [];
      for (const file of files) {
        names.push(file.name);
        try {
          const text = await file.text();
          if (file.name.toLowerCase().endsWith('.json')) {
            const json = JSON.parse(text);
            const res = parseAppleExportJSON(json);
            parsedAppleExport.likes.push(...res.likes);
            parsedAppleExport.playlists.push(...res.playlists);
          } else {
            const res = parseAppleExportCSV(text);
            parsedAppleExport.likes.push(...res.likes);
            parsedAppleExport.playlists.push(...res.playlists);
          }
        } catch (err) {}
      }
      if (appleFileInfo) appleFileInfo.textContent = names.join(', ');

      const hasLikes = parsedAppleExport.likes.length > 0;
      const hasPlaylists = parsedAppleExport.playlists.length > 0;

      if (hasLikes && hasPlaylists) {
        if (appleChkContainer) appleChkContainer.classList.remove('hidden');
        if (appleChkLikes) { appleChkLikes.checked = true; appleChkLikes.disabled = false; }
        if (appleChkPlaylists) { appleChkPlaylists.checked = true; appleChkPlaylists.disabled = false; }
        if (appleFileSummary) {
          appleFileSummary.classList.remove('hidden');
          appleFileSummary.textContent = `Found ${parsedAppleExport.likes.length} liked songs and ${parsedAppleExport.playlists.length} playlists`;
        }
      } else {
        if (appleChkContainer) appleChkContainer.classList.add('hidden');
        if (appleFileSummary) {
          appleFileSummary.classList.remove('hidden');
          if (hasPlaylists) {
            const totalTracks = parsedAppleExport.playlists.reduce((acc, p) => acc + (p.tracks ? p.tracks.length : 0), 0);
            appleFileSummary.textContent = `Found ${parsedAppleExport.playlists.length} playlists (${totalTracks} tracks)`;
          } else if (hasLikes) {
            appleFileSummary.textContent = `Found ${parsedAppleExport.likes.length} liked tracks`;
          } else {
            appleFileSummary.textContent = 'No tracks found in selected files';
          }
        }
      }
    });
  }

  function openAppleImportModal() {
    if (!appleModal) return;
    setAppleImportMode('link');
    parsedAppleExport = { likes: [], playlists: [] };
    if (appleFileInput) appleFileInput.value = '';
    if (appleFileInfo) appleFileInfo.textContent = 'No files selected';
    if (appleChkContainer) appleChkContainer.classList.add('hidden');
    if (appleChkLikes) { appleChkLikes.checked = true; appleChkLikes.disabled = false; }
    if (appleChkPlaylists) { appleChkPlaylists.checked = true; appleChkPlaylists.disabled = false; }
    if (appleFileSummary) { appleFileSummary.classList.add('hidden'); appleFileSummary.textContent = ''; }
    if (btnApplePickFiles) btnApplePickFiles.disabled = false;
    if (appleImportUrl) {
      appleImportUrl.value = '';
      appleImportUrl.disabled = false;
      updateDetectedPlatformBadge(appleImportUrl, document.getElementById('apple-url-icon'), null);
    }
    clearImportError(appleLinkError);
    if (appleTargetTrigger) appleTargetTrigger.disabled = false;
    if (appleImportTarget) appleImportTarget.disabled = false;
    populateTargetPicker(
      'apple-import-target',
      'apple-target-trigger',
      'apple-target-picker',
      'apple-target-list',
      'apple-target-label',
      'apple-target-thumb',
      { newValue: 'new', newLabel: 'New playlist', includeFavorites: true }
    );
    if (appleProgressWrap) appleProgressWrap.classList.add('hidden');
    if (appleWavyContainer) appleWavyContainer.innerHTML = '';
    if (appleStatus) {
      appleStatus.classList.add('hidden');
      appleStatus.textContent = '';
      appleStatus.style.color = '';
    }
    if (btnConfirmAppleImport) {
      btnConfirmAppleImport.disabled = false;
      if (appleBtnIcon) appleBtnIcon.classList.remove('hidden');
      if (appleBtnText) appleBtnText.textContent = 'Import from Apple Music';
      btnConfirmAppleImport.dataset.action = 'import';
    }
    if (btnCancelAppleImport) btnCancelAppleImport.disabled = false;
    openModal(appleModal);
    if (appleImportUrl) appleImportUrl.focus();
  }

  function closeAppleImportModal() {
    if (appleModal) closeModal(appleModal);
  }

  async function handleAppleImportAction() {
    if (currentAppleImportMode === 'file') {
      const hasLikes = parsedAppleExport.likes.length > 0;
      const hasPlaylists = parsedAppleExport.playlists.length > 0;
      let likesToImport = [];
      let playlistsToImport = [];

      if (hasLikes && hasPlaylists) {
        if (appleChkLikes && appleChkLikes.checked) likesToImport = parsedAppleExport.likes;
        if (appleChkPlaylists && appleChkPlaylists.checked) playlistsToImport = parsedAppleExport.playlists;
      } else if (hasPlaylists) {
        playlistsToImport = parsedAppleExport.playlists;
      } else if (hasLikes) {
        likesToImport = parsedAppleExport.likes;
      }

      const totalItemsCount = likesToImport.length + playlistsToImport.reduce((acc, p) => acc + (p.tracks ? p.tracks.length : 0), 0);
      if (totalItemsCount === 0) {
        if (appleStatus) {
          appleStatus.textContent = 'No tracks selected or found to import';
          appleStatus.style.color = 'var(--md-sys-color-error, #ba1a1a)';
          appleStatus.classList.remove('hidden');
        }
        return;
      }

      closeAppleImportModal();
      showImportSpinnerToast('Importing Apple Music files...');

      const hasBusy = typeof beginBusy === 'function';
      if (hasBusy) beginBusy('import');

      try {
        if (likesToImport.length > 0) {
          const foundLikes = await matchSpotifyTracks(likesToImport, 'Liked Songs');
          let addedFav = false;
          for (const track of foundLikes) {
            if (!state.favorites.some(f => isSameTrack(f, track))) {
              state.favorites.push(stampAddedAt(track));
              if (typeof window.invalidateFavoritesIndex === 'function') window.invalidateFavoritesIndex();
              addedFav = true;
            }
          }
          if (addedFav) {
            localStorage.setItem('devsize_favorites', JSON.stringify(state.favorites));
            updateFavoritesBadge();
            updateFavoriteIcon();
            if (state.currentView === 'favorites') renderFavoritesView();
            hydrateMissingPlaylistCovers(state.favorites);
          }
        }

          for (const pl of playlistsToImport) {
            const found = await matchSpotifyTracks(pl.tracks || [], pl.name || 'Playlist');
            createPlaylist(pl.name, found, pl.cover || '', {
              importedPlatform: 'apple',
              importedAt: Date.now()
            });
          }
      } catch (err) {
        dismissImportSpinnerToast();
        showToast(err.message || 'Failed to import tracks', 'error');
      } finally {
        if (btnConfirmAppleImport) btnConfirmAppleImport.disabled = false;
        if (btnCancelAppleImport) btnCancelAppleImport.disabled = false;
        if (btnApplePickFiles) btnApplePickFiles.disabled = false;
        if (appleChkLikes) appleChkLikes.disabled = false;
        if (appleChkPlaylists) appleChkPlaylists.disabled = false;
        if (hasBusy && typeof endBusy === 'function') endBusy('import');
      }
      return;
    }

    const url = appleImportUrl ? appleImportUrl.value.trim() : '';
    if (!url) {
      const errInfo = classifyImportError('apple', 404, 'invalid apple music playlist url');
      showImportError(appleLinkError, errInfo);
      return;
    }

    clearImportError(appleLinkError);
    const targetVal = appleImportTarget ? appleImportTarget.value : 'new';
    closeAppleImportModal();
    showImportSpinnerToast('Importing playlist...');

    try {
      const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/apple-import?url=${encodeURIComponent(url)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || !Array.isArray(data.tracks) || data.tracks.length === 0) {
        dismissImportSpinnerToast();
        const errInfo = classifyImportError('apple', res.status, data);
        showToast(errInfo.userMessage || 'Failed to import Apple Music playlist', 'error');
        return;
      }

      const tracks = data.tracks;
      const foundTracks = await matchSpotifyTracks(tracks, data.name || 'Apple Music Playlist', null, { playlistCover: '' });

      if (targetVal === '__favorites__') {
        const existingMap = new Set(state.favorites.map(f => getTrackCanonicalId(f) || f.id));
        const newFavs = foundTracks.filter(t => !existingMap.has(getTrackCanonicalId(t) || t.id));
        state.favorites.push(...newFavs.map(stampAddedAt));
        if (typeof window.invalidateFavoritesIndex === 'function') window.invalidateFavoritesIndex();
        localStorage.setItem('devsize_favorites', JSON.stringify(state.favorites));
        if (typeof updateFavoritesBadge === 'function') updateFavoritesBadge();
        if (typeof updateFavoriteIcon === 'function') updateFavoriteIcon();
        if (state.currentView === 'favorites' && typeof renderFavoritesView === 'function') renderFavoritesView();
        hydrateMissingPlaylistCovers(state.favorites);
      } else if (targetVal === 'new' || targetVal === '__new__') {
        createPlaylist(data.name || 'Apple Music Playlist', foundTracks, data.cover || '', {
          syncUrl: url,
          syncPlatform: 'apple',
          importedPlatform: 'apple',
          importedAt: Date.now()
        });
      } else {
        const pl = state.playlists.find(p => p.id === targetVal);
        if (pl) {
          if (!pl.cover && data.cover) pl.cover = data.cover;
          const normImportText = (v) => String(v || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
          const normImportUrl = (v) => String(v || '').trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
          const trackDedupKeys = (t) => {
            const ks = [];
            if (!t || typeof t !== 'object') return ks;
            const cid = typeof getTrackCanonicalId === 'function' ? String(getTrackCanonicalId(t) || '').trim().toLowerCase() : '';
            if (cid) ks.push('cid:' + cid);
            if (t.id !== undefined && t.id !== null && String(t.id).trim()) ks.push('id:' + String(t.id).trim().toLowerCase());
            const u = normImportUrl(t.originalUrl || t.webpage_url || t.sourceUrl || t.url || '');
            if (u) ks.push('url:' + u);
            const nt = normImportText(t.title);
            const na = normImportText(t.artist);
            if (nt) ks.push('ta:' + na + '::' + nt);
            return ks;
          };
          const existingKeys = new Set();
          (pl.tracks || []).forEach(t => trackDedupKeys(t).forEach(k => existingKeys.add(k)));
          const newTracks = [];
          foundTracks.forEach(t => {
            const ks = trackDedupKeys(t);
            if (ks.length === 0 || ks.some(k => existingKeys.has(k))) return;
            ks.forEach(k => existingKeys.add(k));
            newTracks.push(stampAddedAt(t));
          });
          pl.tracks.push(...newTracks);
          localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists));
          renderPlaylistsList();
          hydrateMissingPlaylistCovers(pl);
        }
      }
    } catch (err) {
      dismissImportSpinnerToast();
      const errInfo = classifyImportError('apple', err, err.message);
      showToast(errInfo.userMessage || 'Failed to import Apple Music playlist', 'error');
    }
  }

  if (btnOpenAppleImport) btnOpenAppleImport.addEventListener('click', openAppleImportModal);
  if (btnCancelAppleImport) btnCancelAppleImport.addEventListener('click', closeAppleImportModal);
  if (btnConfirmAppleImport) btnConfirmAppleImport.addEventListener('click', handleAppleImportAction);
  if (appleImportUrl) {
    appleImportUrl.addEventListener('input', () => clearImportError(appleLinkError));
    appleImportUrl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleAppleImportAction();
      }
    });
  }


  var linkImportModal = document.getElementById('link-import-modal');
  var btnOpenLinkImport = document.getElementById('btn-open-link-import');
  var btnCancelLinkImport = document.getElementById('btn-cancel-link-import');
  var btnConfirmLinkImport = document.getElementById('btn-confirm-link-import');
  var linkImportUrl = document.getElementById('link-import-url');
  var linkImportStatus = document.getElementById('link-import-status');
  var linkImportError = document.getElementById('link-import-error');

  var googleConnected = false;
  var googleUser = null;
  var currentLinkImportMode = 'link';
  var currentLinkImportPlatform = 'youtube';

  var linkModesContainer = document.getElementById('link-modes');
  var btnGoogleLogin = document.getElementById('btn-google-login');
  var btnGoogleLogout = document.getElementById('btn-google-logout');
  var googleLoginStatus = document.getElementById('google-login-status');
  var googleChkLikes = document.getElementById('google-chk-likes');
  var googleChkPlaylists = document.getElementById('google-chk-playlists');
  var linkImportProgressWrap = document.getElementById('link-import-progress-wrap');
  var linkImportProgressLabel = document.getElementById('link-import-progress-label');
  var linkImportWavyContainer = document.getElementById('link-import-wavy-container');
  var linkImportBtnText = document.getElementById('link-import-btn-text');

  async function checkGoogleAuthStatus() {
    try {
      if (window.electronAPI && window.electronAPI.googleAuthStatus) {
        const res = await window.electronAPI.googleAuthStatus();
        googleConnected = !!(res && res.loggedIn);
        googleUser = (res && res.user) ? res.user : null;
      } else {
        googleConnected = false;
        googleUser = null;
      }
    } catch (e) {
      googleConnected = false;
      googleUser = null;
    }
    updateGoogleAuthUI();
  }

  function openGoogleLoginFallback() {
    const url = 'https://accounts.google.com/ServiceLogin?service=youtube';
    if (window.electronAPI && typeof window.electronAPI.openExternal === 'function') {
      window.electronAPI.openExternal(url);
    } else {
      window.open(url, '_blank');
    }
  }

  function ensureGoogleLoginFallbackButtons() {
    let btnGoogleFallback = document.getElementById('btn-google-fallback-login');
    if (!btnGoogleFallback && btnGoogleLogin && btnGoogleLogin.parentNode) {
      btnGoogleFallback = document.createElement('button');
      btnGoogleFallback.type = 'button';
      btnGoogleFallback.id = 'btn-google-fallback-login';
      btnGoogleFallback.className = 'btn-outline-pill hidden';
      btnGoogleFallback.textContent = 'Open in browser';
      btnGoogleFallback.setAttribute('data-tooltip', 'Open Google sign-in in your default browser');
      btnGoogleFallback.addEventListener('click', () => {
        openGoogleLoginFallback();
      });
      btnGoogleLogin.parentNode.insertBefore(btnGoogleFallback, googleLoginStatus);
    }

    let btnAdvYtFallback = document.getElementById('btn-adv-yt-fallback-login');
    const advLogin = document.getElementById('btn-adv-yt-login');
    if (!btnAdvYtFallback && advLogin && advLogin.parentNode) {
      btnAdvYtFallback = document.createElement('button');
      btnAdvYtFallback.type = 'button';
      btnAdvYtFallback.id = 'btn-adv-yt-fallback-login';
      btnAdvYtFallback.className = 'btn-outline-pill hidden';
      btnAdvYtFallback.style.height = '32px';
      btnAdvYtFallback.style.padding = '0 12px';
      btnAdvYtFallback.style.fontSize = '12.5px';
      btnAdvYtFallback.textContent = 'Open in browser';
      btnAdvYtFallback.setAttribute('data-tooltip', 'Open Google sign-in in your default browser');
      btnAdvYtFallback.addEventListener('click', () => {
        openGoogleLoginFallback();
      });
      advLogin.parentNode.appendChild(btnAdvYtFallback);
    }

    let btnYtPlaybackFallback = document.getElementById('btn-yt-playback-fallback-login');
    if (!btnYtPlaybackFallback && btnYoutubePlaybackLogin && btnYoutubePlaybackLogin.parentNode) {
      btnYtPlaybackFallback = document.createElement('button');
      btnYtPlaybackFallback.type = 'button';
      btnYtPlaybackFallback.id = 'btn-yt-playback-fallback-login';
      btnYtPlaybackFallback.className = 'btn-outline-pill hidden';
      btnYtPlaybackFallback.textContent = 'Open in browser';
      btnYtPlaybackFallback.setAttribute('data-tooltip', 'Open Google sign-in in your default browser');
      btnYtPlaybackFallback.addEventListener('click', () => {
        openGoogleLoginFallback();
      });
      btnYoutubePlaybackLogin.parentNode.appendChild(btnYtPlaybackFallback);
    }
  }

  function updateGoogleAuthUI() {
    ensureGoogleLoginFallbackButtons();
    const btnGoogleFallback = document.getElementById('btn-google-fallback-login');
    const btnAdvYtFallback = document.getElementById('btn-adv-yt-fallback-login');
    if (googleConnected) {
      if (btnGoogleFallback) btnGoogleFallback.classList.add('hidden');
      if (btnAdvYtFallback) btnAdvYtFallback.classList.add('hidden');
    }
    if (googleLoginStatus) {
      if (googleConnected) {
        const u = googleUser;
        const avatar = u ? (u.avatar || u.avatarUrl) : '';
        const name = u ? (u.name || u.handle) : '';
        const handle = u && u.handle && u.name && u.handle !== u.name ? u.handle : '';
        if (name) {
          googleLoginStatus.innerHTML = `
            <span class="yt-auth-user-badge">
              ${avatar ? `<img class="yt-auth-avatar" src="${escapeHtml(avatar)}" alt="" onerror="this.style.display='none'">` : ''}
              <span class="yt-auth-user-text">
                <span class="yt-auth-user-name">${escapeHtml(name)}</span>
                ${handle ? `<span class="yt-auth-user-handle">${escapeHtml(handle)}</span>` : ''}
              </span>
            </span>
          `;
          googleLoginStatus.style.color = 'var(--md-sys-color-primary, #6750A4)';
        } else {
          googleLoginStatus.textContent = 'Connected';
          googleLoginStatus.style.color = 'var(--md-sys-color-primary, #6750A4)';
        }
      } else {
        googleLoginStatus.textContent = 'Not connected';
        googleLoginStatus.style.color = 'var(--md-sys-color-outline)';
      }
    }
    if (btnGoogleLogin) {
      btnGoogleLogin.textContent = googleConnected ? 'Switch account' : 'Log in with Google';
    }
    if (btnGoogleLogout) {
      btnGoogleLogout.classList.toggle('hidden', !googleConnected);
    }
    if (currentLinkImportMode === 'login' && btnConfirmLinkImport && btnConfirmLinkImport.dataset.action !== 'done') {
      btnConfirmLinkImport.disabled = !googleConnected;
    }
    const advStatus = document.getElementById('adv-yt-auth-status');
    const btnAdvLogin = document.getElementById('btn-adv-yt-login');
    const btnAdvLogout = document.getElementById('btn-adv-yt-logout');
    if (advStatus) {
      if (googleConnected) {
        const u = googleUser;
        const avatar = u ? (u.avatar || u.avatarUrl) : '';
        const name = u ? (u.name || u.handle) : '';
        const handle = u && u.handle && u.name && u.handle !== u.name ? u.handle : '';
        if (name) {
          advStatus.innerHTML = `
            <span class="yt-auth-user-badge">
              ${avatar ? `<img class="yt-auth-avatar" src="${escapeHtml(avatar)}" alt="" onerror="this.style.display='none'">` : ''}
              <span class="yt-auth-user-text">
                <span>Connected as <strong style="color: var(--md-sys-color-primary);">${escapeHtml(name)}</strong>${handle ? ` (${escapeHtml(handle)})` : ''}</span>
              </span>
            </span>
          `;
          advStatus.style.color = 'var(--md-sys-color-primary)';
        } else {
          advStatus.textContent = 'Connected to import your YouTube library';
          advStatus.style.color = 'var(--md-sys-color-primary)';
        }
      } else {
        advStatus.textContent = 'Sign in to import your YouTube library';
        advStatus.style.color = '';
      }
    }
    if (btnAdvLogin) {
      btnAdvLogin.textContent = googleConnected ? 'Switch account' : 'Sign in';
    }
    if (btnAdvLogout) {
      btnAdvLogout.classList.toggle('hidden', !googleConnected);
    }
  }

  var btnYoutubePlaybackLogin = document.getElementById('btn-yt-playback-login');
  var btnYoutubePlaybackLogout = document.getElementById('btn-yt-playback-logout');
  var youtubePlaybackAuthStatus = document.getElementById('yt-playback-auth-status');

  function updateYoutubePlaybackAuthUI(loggedIn) {
    ensureGoogleLoginFallbackButtons();
    const btnYtPlaybackFallback = document.getElementById('btn-yt-playback-fallback-login');
    if (loggedIn && btnYtPlaybackFallback) {
      btnYtPlaybackFallback.classList.add('hidden');
    }
    if (youtubePlaybackAuthStatus) {
      youtubePlaybackAuthStatus.textContent = loggedIn
        ? 'YouTube session saved locally'
        : 'Sign in to reduce YouTube stream delays';
      youtubePlaybackAuthStatus.style.color = loggedIn ? 'var(--md-sys-color-primary)' : '';
    }
    if (btnYoutubePlaybackLogin) btnYoutubePlaybackLogin.classList.toggle('hidden', !!loggedIn);
    if (btnYoutubePlaybackLogout) btnYoutubePlaybackLogout.classList.toggle('hidden', !loggedIn);
  }

  async function checkYoutubePlaybackAuthStatus() {
    if (!window.electronAPI || !window.electronAPI.youtubePlaybackStatus) return;
    try {
      const result = await window.electronAPI.youtubePlaybackStatus();
      updateYoutubePlaybackAuthUI(!!(result && result.loggedIn));
    } catch (error) {
      showToast(`Could not check YouTube playback sign-in: ${error.message || error}`, 'error');
    }
  }

  if (window.electronAPI && window.electronAPI.onYoutubePlaybackAuth) {
    window.electronAPI.onYoutubePlaybackAuth((result) => {
      const loggedIn = !!(result && result.success && result.loggedIn);
      updateYoutubePlaybackAuthUI(loggedIn);
      checkGoogleAuthStatus();
      if (loggedIn) showToast('YouTube playback sign-in saved.', 'success');
      else showToast((result && result.error) || 'YouTube playback sign-in was not completed.', 'error');
    });
  }
  checkYoutubePlaybackAuthStatus();

  function setLinkImportMode(mode) {
    currentLinkImportMode = mode || 'link';
    if (linkModesContainer) {
      linkModesContainer.querySelectorAll('button').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.mode === currentLinkImportMode);
      });
    }
    clearImportError(linkImportError);
    if (linkImportModal) {
      linkImportModal.querySelectorAll('.link-pane').forEach(pane => {
        pane.classList.toggle('hidden', pane.dataset.mode !== currentLinkImportMode);
      });
    }
    if (linkImportStatus) {
      linkImportStatus.classList.add('hidden');
      linkImportStatus.textContent = '';
      linkImportStatus.style.color = '';
    }
    if (btnConfirmLinkImport && btnConfirmLinkImport.dataset.action !== 'done') {
      btnConfirmLinkImport.disabled = currentLinkImportMode === 'login' ? !googleConnected : false;
      if (linkImportBtnText) linkImportBtnText.textContent = 'Import';
    }
    if (currentLinkImportMode === 'login') {
      checkGoogleAuthStatus();
    }
  }

  function syncCpmTabSlider(instant = false) {
    const tabs = document.getElementById('cpm-tabs');
    const slider = document.getElementById('cpm-tab-slider');
    if (!tabs || !slider) return;
    const activeBtn = tabs.querySelector('button.active') || tabs.querySelector('button');
    if (!activeBtn) return;
    const left = activeBtn.offsetLeft;
    const width = activeBtn.offsetWidth;
    if (width <= 0) return;
    if (instant) {
      slider.style.transition = 'none';
    }
    slider.style.width = `${width}px`;
    slider.style.transform = `translateX(${left}px)`;
    slider.classList.add('ready');
    if (instant) {
      void slider.offsetWidth;
      slider.style.transition = '';
    }
  }
  window.syncCpmTabSlider = syncCpmTabSlider;

  function initCpmTabsSlider() {
    const tabs = document.getElementById('cpm-tabs');
    const modal = document.getElementById('create-playlist-modal');
    if (!tabs || tabs._sliderInitialized) return;
    tabs._sliderInitialized = true;

    tabs.addEventListener('click', () => {
      requestAnimationFrame(() => syncCpmTabSlider(false));
    });

    const tabsObserver = new MutationObserver(() => {
      requestAnimationFrame(() => syncCpmTabSlider(false));
    });
    tabsObserver.observe(tabs, { subtree: true, attributes: true, attributeFilter: ['class'] });

    if (modal) {
      const modalObserver = new MutationObserver(() => {
        if (!modal.classList.contains('hidden')) {
          requestAnimationFrame(() => syncCpmTabSlider(true));
          setTimeout(() => syncCpmTabSlider(false), 60);
        }
      });
      modalObserver.observe(modal, { attributes: true, attributeFilter: ['class'] });
    }

    window.addEventListener('resize', () => {
      if (modal && !modal.classList.contains('hidden')) {
        syncCpmTabSlider(true);
      }
    });
  }

  if (linkModesContainer) {
    linkModesContainer.querySelectorAll('button').forEach(btn => {
      btn.addEventListener('click', () => {
        setLinkImportMode(btn.dataset.mode);
      });
    });
  }

  async function performGoogleLogin() {
    if (window.electronAPI && window.electronAPI.googleLogin) {
      if (googleLoginStatus) {
        googleLoginStatus.textContent = 'Signing in...';
        googleLoginStatus.style.color = 'var(--md-sys-color-primary, #6750A4)';
      }
      const advStatus = document.getElementById('adv-yt-auth-status');
      if (advStatus) {
        advStatus.textContent = 'Signing in...';
        advStatus.style.color = 'var(--md-sys-color-primary, #6750A4)';
      }
      try {
        const res = await window.electronAPI.googleLogin();
        if (res && res.loggedIn) {
          googleConnected = true;
          googleUser = res.user || null;
          updateGoogleAuthUI();
          updateYoutubePlaybackAuthUI(true);
          showToast('Signed in to YouTube!', 'success');
          return;
        }
      } catch (err) {
        console.warn('Google login error:', err);
      }
      await checkGoogleAuthStatus();
      checkYoutubePlaybackAuthStatus();
    } else {
      openGoogleLoginFallback();
    }
  }

  if (btnGoogleLogin) {
    btnGoogleLogin.addEventListener('click', performGoogleLogin);
  }

  if (btnGoogleLogout) {
    btnGoogleLogout.addEventListener('click', async () => {
      try {
        if (window.electronAPI && window.electronAPI.googleLogout) {
          const result = await window.electronAPI.googleLogout();
          if (result && result.warning) showToast(result.warning, 'warning');
        }
      } catch (e) {}
      googleConnected = false;
      googleUser = null;
      updateGoogleAuthUI();
      checkYoutubePlaybackAuthStatus();
    });
  }

  var btnAdvYtLogin = document.getElementById('btn-adv-yt-login');
  var btnAdvYtLogout = document.getElementById('btn-adv-yt-logout');
  if (btnAdvYtLogin) {
    btnAdvYtLogin.addEventListener('click', performGoogleLogin);
  }
  if (btnAdvYtLogout) {
    btnAdvYtLogout.addEventListener('click', async () => {
      try {
        if (window.electronAPI && window.electronAPI.googleLogout) {
          const result = await window.electronAPI.googleLogout();
          if (result && result.warning) showToast(result.warning, 'warning');
        }
      } catch (_) {}
      googleConnected = false;
      googleUser = null;
      updateGoogleAuthUI();
      checkYoutubePlaybackAuthStatus();
    });
  }

  if (btnYoutubePlaybackLogin) {
    btnYoutubePlaybackLogin.addEventListener('click', performGoogleLogin);
  }

  if (btnYoutubePlaybackLogout) {
    btnYoutubePlaybackLogout.addEventListener('click', async () => {
      if (!window.electronAPI || !window.electronAPI.youtubePlaybackLogout) return;
      btnYoutubePlaybackLogout.disabled = true;
      try {
        const result = await window.electronAPI.youtubePlaybackLogout();
        if (result && result.success) {
          updateYoutubePlaybackAuthUI(false);
          checkGoogleAuthStatus();
        } else {
          showToast((result && result.error) || 'Could not sign out of YouTube playback.', 'error');
        }
      } catch (error) {
        showToast(`Could not sign out of YouTube playback: ${error.message || error}`, 'error');
      } finally {
        btnYoutubePlaybackLogout.disabled = false;
      }
    });
  }
  checkGoogleAuthStatus();

  var DETECTED_PLATFORM_META = {
    spotify: { label: 'Spotify', icon: '<img src="https://cdn.simpleicons.org/spotify/1ED760" width="18" height="18" alt="" />' },
    ytm: { label: 'YouTube Music', icon: '<img src="https://cdn.simpleicons.org/youtubemusic/FF0000" width="18" height="18" alt="" />' },
    ytmusic: { label: 'YouTube Music', icon: '<img src="https://cdn.simpleicons.org/youtubemusic/FF0000" width="18" height="18" alt="" />' },
    youtube: { label: 'YouTube', icon: '<img src="https://cdn.simpleicons.org/youtube/FF0000" width="18" height="18" alt="" />' },
    soundcloud: { label: 'SoundCloud', icon: '<img src="https://cdn.simpleicons.org/soundcloud/FF5500" width="18" height="18" alt="" />' },
    vk: { label: 'VK Music', icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="#0077FF"><path d="M15.684 0H8.316C1.592 0 0 1.592 0 8.316v7.368C0 22.408 1.592 24 8.316 24h7.368C22.408 24 24 22.408 24 15.684V8.316C24 1.592 22.408 0 15.684 0zm3.692 16.945h-1.668c-.63 0-.824-.5-1.957-1.636-1-.986-1.443-1.113-1.689-1.113-.346 0-.444.1-.444.577v1.547c0 .414-.133.625-1.23.625-1.815 0-3.83-1.101-5.253-3.155-2.14-3.033-2.73-5.319-2.73-5.787 0-.256.1-.495.59-.495h1.668c.444 0 .61.205.78.69.854 2.476 2.28 4.646 2.872 4.646.222 0 .324-.102.324-.662V9.827c-.07-.946-.554-1.026-.554-1.365 0-.166.138-.33.364-.33h2.3c.312 0 .424.164.424.536v3.29c0 .354.156.495.259.495.223 0 .408-.141.818-.55 1.254-1.405 2.148-3.565 2.148-3.565.118-.256.326-.406.77-.406h1.668c.501 0 .607.256.499.614-.205.952-2.186 3.73-2.287 3.883-.242.36-.337.52 0 .967.238.32 1.026.997 1.554 1.611.968 1.121 1.705 2.062 1.902 2.712.197.64-.108.971-.74.971z"/></svg>' },
    yandex: { label: 'Yandex Music', icon: '<img src="https://www.vectorlogo.zone/logos/yandex/yandex-icon.svg" width="18" height="18" alt="" />' },
    apple: { label: 'Apple Music', icon: '<img src="https://cdn.simpleicons.org/applemusic/FA243C" width="18" height="18" alt="" />' },
    deezer: { label: 'Deezer', icon: '<img src="https://cdn.simpleicons.org/deezer/A238FF" width="18" height="18" alt="" />' },
    tiktok: { label: 'TikTok', icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.24 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"/></svg>' }
  };

  function detectImportPlatformFromUrl(rawUrl) {
    const str = String(rawUrl || '').trim();
    if (!str) return '';
    if (/^spotify:(?:playlist|track|album):/i.test(str)) return 'spotify';
    let host = '';
    try {
      const withProto = /^https?:\/\//i.test(str) ? str : 'https://' + str;
      const u = new URL(withProto);
      host = (u.hostname || '').toLowerCase().replace(/^www\./, '');
    } catch (_) {
      const lower = str.toLowerCase();
      if (lower.includes('open.spotify.com') || lower.includes('spotify.com')) return 'spotify';
      if (lower.includes('music.youtube.com')) return 'ytm';
      if (lower.includes('youtube.com') || lower.includes('youtu.be')) return 'youtube';
      if (lower.includes('soundcloud.com') || lower.includes('on.soundcloud.com')) return 'soundcloud';
      if (lower.includes('vk.com') || lower.includes('vk.ru')) return 'vk';
      if (lower.includes('music.yandex.')) return 'yandex';
      if (lower.includes('music.apple.com')) return 'apple';
      if (lower.includes('deezer.com') || lower.includes('deezer.page.link')) return 'deezer';
      if (lower.includes('tiktok.com') || lower.includes('vm.tiktok.com') || lower.includes('vt.tiktok.com')) return 'tiktok';
      return '';
    }
    if (host === 'open.spotify.com' || host === 'spotify.com' || host.endsWith('.spotify.com') || host === 'spotify.link') return 'spotify';
    if (host === 'music.youtube.com') return 'ytm';
    if (host === 'youtube.com' || host === 'youtu.be' || host.endsWith('.youtube.com')) return 'youtube';
    if (host === 'soundcloud.com' || host === 'on.soundcloud.com' || host.endsWith('.soundcloud.com') || host === 'soundcloud.app.goo.gl') return 'soundcloud';
    if (host === 'vk.com' || host === 'vk.ru' || host.endsWith('.vk.com') || host.endsWith('.vk.ru')) return 'vk';
    if (host === 'music.yandex.ru' || host === 'music.yandex.com' || host === 'music.yandex.by' || host === 'music.yandex.kz' || host.startsWith('music.yandex.')) return 'yandex';
    if (host === 'music.apple.com' || host.endsWith('.music.apple.com')) return 'apple';
    if (host === 'deezer.com' || host === 'deezer.page.link' || host.endsWith('.deezer.com')) return 'deezer';
    if (host === 'tiktok.com' || host === 'vm.tiktok.com' || host === 'vt.tiktok.com' || host.endsWith('.tiktok.com')) return 'tiktok';
    return '';
  }
  window.detectImportPlatformFromUrl = detectImportPlatformFromUrl;

  function updateUrlInputFadeMask(inputEl) {
    if (!inputEl) return;
    const hasVal = Boolean(inputEl.value && inputEl.value.length > 0);
    const overflows = hasVal && (inputEl.scrollWidth > inputEl.clientWidth + 1);
    inputEl.classList.toggle('has-overflow', overflows);
  }

  function updateDetectedPlatformBadge(inputEl, iconEl, vkTextEl) {
    if (!inputEl) return '';
    const detected = detectImportPlatformFromUrl(inputEl.value);
    const meta = detected ? DETECTED_PLATFORM_META[detected] : null;
    const wrapEl = inputEl.closest('.import-url-input-wrap');
    const targetIcon = iconEl || (wrapEl ? wrapEl.querySelector('.import-url-icon') : null);
    if (targetIcon) {
      const platSlot = targetIcon.querySelector('.import-url-icon-platform');
      if (meta) {
        if (platSlot && targetIcon.dataset.platform !== detected) {
          platSlot.innerHTML = meta.icon;
        }
        targetIcon.dataset.platform = detected;
        targetIcon.classList.add('has-platform');
        inputEl.classList.add('has-detected-platform');
        if (wrapEl) wrapEl.classList.add('has-detected-platform');
      } else {
        delete targetIcon.dataset.platform;
        targetIcon.classList.remove('has-platform');
        inputEl.classList.remove('has-detected-platform');
        if (wrapEl) wrapEl.classList.remove('has-detected-platform');
      }
    }
    updateUrlInputFadeMask(inputEl);
    requestAnimationFrame(() => updateUrlInputFadeMask(inputEl));
    if (vkTextEl) {
      const hasVkText = Boolean(vkTextEl.value && vkTextEl.value.trim());
      if (detected === 'vk' || hasVkText) {
        vkTextEl.classList.remove('hidden');
      } else if (currentLinkImportPlatform !== 'vk') {
        vkTextEl.classList.add('hidden');
      }
    }
    return detected;
  }

  function commitImportedTracksToTarget(foundTracks, targetPlId, playlistName, coverUrl, syncMeta) {
    if (targetPlId === '__favorites__') {
      const existingMap = new Set(state.favorites.map(f => getTrackCanonicalId(f) || f.id));
      const newFavs = foundTracks.filter(t => !existingMap.has(getTrackCanonicalId(t) || t.id));
      state.favorites.push(...newFavs.map(stampAddedAt));
      if (typeof window.invalidateFavoritesIndex === 'function') window.invalidateFavoritesIndex();
      localStorage.setItem('devsize_favorites', JSON.stringify(state.favorites));
      if (typeof updateFavoritesBadge === 'function') updateFavoritesBadge();
      if (typeof updateFavoriteIcon === 'function') updateFavoriteIcon();
      if (state.currentView === 'favorites' && typeof renderFavoritesView === 'function') renderFavoritesView();
      hydrateMissingPlaylistCovers(state.favorites);
      return;
    }
    if (targetPlId && targetPlId !== '__new__' && targetPlId !== 'new') {
      const targetPl = state.playlists.find(p => p.id === targetPlId);
      if (targetPl) {
        if (!targetPl.cover && coverUrl) targetPl.cover = coverUrl;
        const existingIds = new Set(targetPl.tracks.map(t => t.id));
        const newTracks = foundTracks.filter(t => !existingIds.has(t.id));
        targetPl.tracks.push(...newTracks.map(stampAddedAt));
        localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists));
        renderPlaylistsList();
        if (state.currentView === 'playlist-detail' && state.currentPlaylistId === targetPlId) {
          openPlaylistDetail(targetPlId);
        }
        hydrateMissingPlaylistCovers(targetPl);
        return;
      }
    }
    createPlaylist(playlistName || 'Playlist', foundTracks, coverUrl || '', syncMeta);
  }

  async function executeUnifiedUrlImport({ url, vkText = '', targetPlId = '__new__', doSync = true, errorEl = null, closeFn = null }) {
    clearImportError(errorEl);
    const cleanUrl = String(url || '').trim();
    const cleanVkText = String(vkText || '').trim();
    const detected = detectImportPlatformFromUrl(cleanUrl) || (cleanVkText ? 'vk' : '');

    if (!cleanUrl && !cleanVkText) {
      const errInfo = classifyImportError('link', 404, 'unsupported link');
      showImportError(errorEl, errInfo);
      return false;
    }
    if (cleanUrl && !detected && !cleanVkText) {
      const errInfo = classifyImportError('link', 404, 'unsupported link');
      showImportError(errorEl, errInfo);
      return false;
    }

    currentLinkImportPlatform = detected === 'ytm' ? 'ytmusic' : (detected || 'youtube');
    if (typeof closeFn === 'function') closeFn();
    showImportSpinnerToast('Importing playlist...');

    const hasBusy = typeof beginBusy === 'function';
    if (hasBusy) beginBusy('import');

    try {
      if (detected === 'spotify') {
        const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/spotify-import?url=${encodeURIComponent(cleanUrl)}&platform=spotify`, { headers: spotifyHeaders });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success || !Array.isArray(data.tracks) || data.tracks.length === 0) {
          dismissImportSpinnerToast();
          const errInfo = classifyImportError('spotify', res.status, data);
          showToast(errInfo.userMessage || errInfo.title || 'Failed to import Spotify playlist', 'error');
          return false;
        }
        const foundTracks = await matchSpotifyTracks(data.tracks, data.name || 'Spotify Playlist', null, { playlistCover: data.cover || '' });
        commitImportedTracksToTarget(foundTracks, targetPlId, data.name || 'Spotify Playlist', data.cover || '', {
          syncEnabled: doSync,
          syncUrl: doSync ? cleanUrl : '',
          syncPlatform: doSync ? 'spotify' : '',
          importedPlatform: 'spotify',
          importedAt: Date.now(),
          lastSyncedAt: doSync ? Date.now() : 0
        });
        return true;
      }

      if (detected === 'apple') {
        const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/apple-import?url=${encodeURIComponent(cleanUrl)}&platform=apple`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success || !Array.isArray(data.tracks) || data.tracks.length === 0) {
          dismissImportSpinnerToast();
          const errInfo = classifyImportError('apple', res.status, data);
          showToast(errInfo.userMessage || errInfo.title || 'Failed to import Apple Music playlist', 'error');
          return false;
        }
        const foundTracks = await matchSpotifyTracks(data.tracks, data.name || 'Apple Music Playlist', null, { playlistCover: data.cover || '' });
        commitImportedTracksToTarget(foundTracks, targetPlId, data.name || 'Apple Music Playlist', data.cover || '', {
          syncEnabled: doSync,
          syncUrl: doSync ? cleanUrl : '',
          syncPlatform: doSync ? 'apple' : '',
          importedPlatform: 'apple',
          importedAt: Date.now(),
          lastSyncedAt: doSync ? Date.now() : 0
        });
        return true;
      }

      if (detected === 'tiktok') {
        const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/tiktok-import?url=${encodeURIComponent(cleanUrl)}&platform=tiktok`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success || !Array.isArray(data.tracks) || data.tracks.length === 0) {
          dismissImportSpinnerToast();
          const errInfo = classifyImportError('link', res.status, data);
          showToast(errInfo.userMessage || errInfo.title || 'Failed to import TikTok track', 'error');
          return false;
        }
        const foundTracks = await matchSpotifyTracks(data.tracks, data.name || 'TikTok Track', null, { playlistCover: data.cover || '' });
        commitImportedTracksToTarget(foundTracks, targetPlId, data.name || 'TikTok Track', data.cover || '', {
          syncEnabled: doSync,
          syncUrl: doSync ? cleanUrl : '',
          syncPlatform: doSync ? 'tiktok' : '',
          importedPlatform: 'tiktok',
          importedAt: Date.now(),
          lastSyncedAt: doSync ? Date.now() : 0
        });
        return true;
      }

      if (detected === 'vk') {
        const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/vk-import`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: cleanUrl, text: cleanVkText, platform: 'vk' })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success || !Array.isArray(data.tracks) || data.tracks.length === 0) {
          dismissImportSpinnerToast();
          const errInfo = classifyImportError('link', res.status, data);
          showToast(errInfo.userMessage || errInfo.title || 'Failed to import VK Music', 'error');
          return false;
        }
        const foundTracks = await matchSpotifyTracks(data.tracks, data.name || 'VK Music', null, { playlistCover: data.cover || '' });
        commitImportedTracksToTarget(foundTracks, targetPlId, data.name || 'VK Music', data.cover || '', {
          syncEnabled: doSync,
          syncUrl: cleanUrl,
          syncPlatform: 'vk',
          importedPlatform: 'vk',
          importedAt: Date.now(),
          lastSyncedAt: doSync ? Date.now() : 0
        });
        return true;
      }

      if (detected === 'yandex') {
        const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/yandex-import?url=${encodeURIComponent(cleanUrl)}&platform=yandex`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success || !Array.isArray(data.tracks) || data.tracks.length === 0) {
          dismissImportSpinnerToast();
          const errInfo = classifyImportError('link', res.status, data);
          showToast(errInfo.userMessage || errInfo.title || 'Failed to import playlist', 'error');
          return false;
        }
        const foundTracks = await matchSpotifyTracks(data.tracks, data.name || 'Yandex Music Playlist', null, { playlistCover: data.cover || '' });
        commitImportedTracksToTarget(foundTracks, targetPlId, data.name || 'Yandex Music Playlist', data.cover || '', {
          syncEnabled: doSync,
          syncUrl: doSync ? cleanUrl : '',
          syncPlatform: doSync ? 'yandex' : '',
          importedPlatform: 'yandex',
          importedAt: Date.now(),
          lastSyncedAt: doSync ? Date.now() : 0
        });
        return true;
      }

      const normPlat = detected === 'ytm' ? 'ytmusic' : (detected || 'youtube');
      if (normPlat === 'soundcloud') setPlatform('soundcloud', false);
      else if (normPlat === 'ytmusic') setPlatform('ytmusic', false);
      else if (normPlat === 'youtube') setPlatform('youtube', false);

      const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/playlist-import?url=${encodeURIComponent(cleanUrl)}&platform=${encodeURIComponent(detected || normPlat)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data || !data.success || !Array.isArray(data.tracks) || data.tracks.length === 0) {
        dismissImportSpinnerToast();
        const errInfo = classifyImportError('link', res.status, data);
        showToast(errInfo.userMessage || errInfo.title || 'Failed to import playlist', 'error');
        return false;
      }

      const foundTracks = await matchSpotifyTracks(data.tracks || [], data.name || 'Playlist', null, { playlistCover: data.cover || '', sourcePlatform: normPlat });
      commitImportedTracksToTarget(foundTracks, targetPlId, data.name || 'Playlist', data.cover || '', {
        syncEnabled: doSync,
        syncUrl: doSync ? cleanUrl : '',
        syncPlatform: doSync ? normPlat : '',
        importedPlatform: normPlat,
        importedAt: Date.now(),
        lastSyncedAt: doSync ? Date.now() : 0
      });
      return true;
    } catch (err) {
      dismissImportSpinnerToast();
      const errInfo = classifyImportError(detected || 'link', err, err.message);
      showToast(errInfo.userMessage || errInfo.title || 'Failed to import playlist', 'error');
      return false;
    } finally {
      if (hasBusy && typeof endBusy === 'function') {
        endBusy('import');
      }
    }
  }

  function prepareCpmImportPane() {
    const cpmUrl = document.getElementById('cpm-import-url');
    const cpmIcon = document.getElementById('cpm-url-icon');
    const cpmVkText = document.getElementById('cpm-vk-import-text');
    const cpmErr = document.getElementById('cpm-import-error');
    clearImportError(cpmErr);
    if (cpmUrl) {
      cpmUrl.disabled = false;
      cpmUrl.placeholder = 'Paste playlist or track link...';
      updateDetectedPlatformBadge(cpmUrl, cpmIcon, cpmVkText);
    }
    populateTargetPicker(
      'cpm-import-target',
      'cpm-target-trigger',
      'cpm-target-picker',
      'cpm-target-list',
      'cpm-target-label',
      'cpm-target-thumb',
      { newValue: '__new__', newLabel: 'New playlist', includeFavorites: true }
    );
    requestAnimationFrame(() => syncCpmTabSlider(false));
  }
  window.prepareCpmImportPane = prepareCpmImportPane;

  function openLinkImportModal(platform = '') {
    if (!linkImportModal) return;
    currentLinkImportPlatform = platform || '';
    clearImportError(linkImportError);

    const titleEl = document.getElementById('link-import-title');
    if (titleEl) {
      titleEl.textContent = 'Import playlist';
    }

    if (linkModesContainer) {
      if (platform === 'youtube' || platform === 'ytmusic') {
        linkModesContainer.classList.remove('hidden');
      } else {
        linkModesContainer.classList.add('hidden');
      }
    }

    const vkTextEl = document.getElementById('vk-import-text');
    if (vkTextEl) {
      if (platform === 'vk') {
        vkTextEl.classList.remove('hidden');
        vkTextEl.value = '';
      } else {
        vkTextEl.classList.add('hidden');
        vkTextEl.value = '';
      }
    }

    setLinkImportMode('link');

    const linkIconEl = document.getElementById('link-url-icon');
    if (linkImportUrl) {
      linkImportUrl.value = '';
      linkImportUrl.disabled = false;
      linkImportUrl.placeholder = 'Paste playlist or track link...';
      updateDetectedPlatformBadge(linkImportUrl, linkIconEl, vkTextEl);
    }

    populateTargetPicker(
      'link-import-target',
      'link-target-trigger',
      'link-target-picker',
      'link-target-list',
      'link-target-label',
      'link-target-thumb',
      { newValue: '__new__', newLabel: 'New playlist', includeFavorites: true }
    );
    populateTargetPicker(
      'google-import-target',
      'google-target-trigger',
      'google-target-picker',
      'google-target-list',
      'google-target-label',
      'google-target-thumb',
      { newValue: 'new', newLabel: 'Separate playlists', includeFavorites: false }
    );

    if (linkImportProgressWrap) linkImportProgressWrap.classList.add('hidden');
    if (linkImportWavyContainer) linkImportWavyContainer.innerHTML = '';

    if (linkImportStatus) {
      linkImportStatus.classList.add('hidden');
      linkImportStatus.textContent = '';
      linkImportStatus.style.color = '';
    }

    if (btnConfirmLinkImport) {
      btnConfirmLinkImport.disabled = false;
      btnConfirmLinkImport.dataset.action = 'import';
      if (linkImportBtnText) linkImportBtnText.textContent = 'Import';
    }
    if (btnCancelLinkImport) btnCancelLinkImport.disabled = false;

    checkGoogleAuthStatus();
    openModal(linkImportModal);
    if (linkImportUrl) setTimeout(() => linkImportUrl.focus(), 20);
  }

  function closeLinkImportModal() {
    if (linkImportModal) closeModal(linkImportModal);
  }

  async function handleLinkImportAction() {
    if (btnConfirmLinkImport && btnConfirmLinkImport.dataset.action === 'done') {
      closeLinkImportModal();
      return;
    }

    if (currentLinkImportMode === 'login') {
      await handleGoogleLoginImport();
      return;
    }

    const url = linkImportUrl ? linkImportUrl.value.trim() : '';
    const vkText = (document.getElementById('vk-import-text')?.value || '').trim();
    const targetSel = document.getElementById('link-import-target');
    const targetPlId = targetSel ? targetSel.value : '__new__';
    const doSync = !!document.getElementById('chk-link-sync-playlist')?.checked;

    await executeUnifiedUrlImport({
      url,
      vkText,
      targetPlId,
      doSync,
      errorEl: linkImportError,
      closeFn: closeLinkImportModal
    });
  }

  async function handleCpmImportAction() {
    const cpmUrlEl = document.getElementById('cpm-import-url');
    const cpmVkTextEl = document.getElementById('cpm-vk-import-text');
    const cpmTargetSel = document.getElementById('cpm-import-target');
    const cpmErrorEl = document.getElementById('cpm-import-error');
    const doSync = !!document.getElementById('chk-cpm-sync-playlist')?.checked;
    const url = cpmUrlEl ? cpmUrlEl.value.trim() : '';
    const vkText = cpmVkTextEl ? cpmVkTextEl.value.trim() : '';
    const targetPlId = cpmTargetSel ? cpmTargetSel.value : '__new__';

    const ok = await executeUnifiedUrlImport({
      url,
      vkText,
      targetPlId,
      doSync,
      errorEl: cpmErrorEl,
      closeFn: () => {
        const cpm = document.getElementById('create-playlist-modal');
        if (cpm) closeModal(cpm);
      }
    });
    if (ok) {
      if (cpmUrlEl) cpmUrlEl.value = '';
      if (cpmVkTextEl) cpmVkTextEl.value = '';
      updateDetectedPlatformBadge(cpmUrlEl, document.getElementById('cpm-url-icon'), cpmVkTextEl);
    }
  }

  (function bindUnifiedImportInputs() {
    initCpmTabsSlider();

    const bindFadeEvents = (inputEl) => {
      if (!inputEl || inputEl._riffFadeBound) return;
      inputEl._riffFadeBound = true;
      const syncFade = () => updateUrlInputFadeMask(inputEl);
      inputEl.addEventListener('scroll', syncFade, { passive: true });
      inputEl.addEventListener('focus', syncFade);
      inputEl.addEventListener('blur', syncFade);
    };

    const cpmUrlEl = document.getElementById('cpm-import-url');
    const cpmIconEl = document.getElementById('cpm-url-icon');
    const cpmVkTextEl = document.getElementById('cpm-vk-import-text');
    const cpmErrEl = document.getElementById('cpm-import-error');
    const btnConfirmCpm = document.getElementById('btn-confirm-cpm-import');
    const btnCancelCpm = document.getElementById('btn-cancel-cpm-import');

    if (cpmUrlEl && !cpmUrlEl._riffUnifiedBound) {
      cpmUrlEl._riffUnifiedBound = true;
      bindFadeEvents(cpmUrlEl);
      cpmUrlEl.addEventListener('input', () => {
        clearImportError(cpmErrEl);
        updateDetectedPlatformBadge(cpmUrlEl, cpmIconEl, cpmVkTextEl);
      });
      cpmUrlEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          handleCpmImportAction();
        } else if (e.key === 'Escape') {
          const cpm = document.getElementById('create-playlist-modal');
          if (cpm) closeModal(cpm);
        }
      });
    }
    if (btnConfirmCpm && !btnConfirmCpm._riffUnifiedBound) {
      btnConfirmCpm._riffUnifiedBound = true;
      btnConfirmCpm.addEventListener('click', handleCpmImportAction);
    }
    if (btnCancelCpm && !btnCancelCpm._riffUnifiedBound) {
      btnCancelCpm._riffUnifiedBound = true;
      btnCancelCpm.addEventListener('click', () => {
        const cpm = document.getElementById('create-playlist-modal');
        if (cpm) closeModal(cpm);
      });
    }

    const linkIconEl = document.getElementById('link-url-icon');
    const vkTextEl = document.getElementById('vk-import-text');
    if (linkImportUrl && !linkImportUrl._riffUnifiedBadgeBound) {
      linkImportUrl._riffUnifiedBadgeBound = true;
      bindFadeEvents(linkImportUrl);
      linkImportUrl.addEventListener('input', () => {
        clearImportError(linkImportError);
        updateDetectedPlatformBadge(linkImportUrl, linkIconEl, vkTextEl);
      });
      linkImportUrl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          handleLinkImportAction();
        }
      });
    }
    if (btnConfirmLinkImport && !btnConfirmLinkImport._riffUnifiedBound) {
      btnConfirmLinkImport._riffUnifiedBound = true;
      btnConfirmLinkImport.addEventListener('click', handleLinkImportAction);
    }
    if (btnCancelLinkImport && !btnCancelLinkImport._riffUnifiedBound) {
      btnCancelLinkImport._riffUnifiedBound = true;
      btnCancelLinkImport.addEventListener('click', closeLinkImportModal);
    }
    document.querySelectorAll('.btn-open-link-import').forEach(btn => {
      if (btn._riffUnifiedOpenBound) return;
      btn._riffUnifiedOpenBound = true;
      btn.addEventListener('click', () => {
        openLinkImportModal(btn.dataset.platform || '');
      });
    });

    const spIconEl = document.getElementById('spotify-url-icon');
    if (spotifyImportUrl && !spotifyImportUrl._riffUnifiedBadgeBound) {
      spotifyImportUrl._riffUnifiedBadgeBound = true;
      bindFadeEvents(spotifyImportUrl);
      spotifyImportUrl.addEventListener('input', () => {
        updateDetectedPlatformBadge(spotifyImportUrl, spIconEl, null);
      });
    }
    const apIconEl = document.getElementById('apple-url-icon');
    if (appleImportUrl && !appleImportUrl._riffUnifiedBadgeBound) {
      appleImportUrl._riffUnifiedBadgeBound = true;
      bindFadeEvents(appleImportUrl);
      appleImportUrl.addEventListener('input', () => {
        updateDetectedPlatformBadge(appleImportUrl, apIconEl, null);
      });
    }
  })();

  async function handleGoogleLoginImport() {
    clearImportError(linkImportError);
    const doLikes = !!(googleChkLikes && googleChkLikes.checked);
    const doPlaylists = !!(googleChkPlaylists && googleChkPlaylists.checked);

    if (!doLikes && !doPlaylists) {
      if (linkImportStatus) {
        linkImportStatus.textContent = 'Select at least Liked songs or Playlists';
        linkImportStatus.style.color = 'var(--md-sys-color-error, #ba1a1a)';
        linkImportStatus.classList.remove('hidden');
      }
      return;
    }

    closeLinkImportModal();
    showImportSpinnerToast('Fetching Google library...');

    const hasBusy = typeof beginBusy === 'function';
    if (hasBusy) beginBusy('import');

    try {
      const res = await window.electronAPI.googleImportLibrary({
        platform: currentLinkImportPlatform,
        doLikes,
        doPlaylists
      });

      if (!res || !res.success) {
        dismissImportSpinnerToast();
        if (res && res.error) {
          showToast(res.error, 'error');
          return;
        }
        const errInfo = classifyImportError(currentLinkImportPlatform, 403, res || {});
        showToast(errInfo.userMessage || errInfo.title || 'Failed to import Google library', 'error');
        return;
      }

      const likes = res.likes || [];
      const playlists = res.playlists || [];
      const totalTracks = likes.length + playlists.reduce((acc, p) => acc + (p.tracks ? p.tracks.length : 0), 0);

      if (totalTracks === 0) {
        dismissImportSpinnerToast();
        showToast('No tracks found to import', 'warning');
        return;
      }

      showImportSpinnerToast(`Importing playlist... 0/${totalTracks}`);

      const targetSel = document.getElementById('google-import-target');
      const targetPlId = targetSel ? targetSel.value : 'new';

      let importedCount = 0;
      const updateProgress = (count) => {
        if (activeImportToast) {
          setImportToastText(activeImportToast, `Importing playlist... ${count}/${totalTracks}`);
        }
      };

      if (likes.length > 0) {
        let addedFav = false;
        for (const track of likes) {
          const alreadyFav = typeof isTrackFavorited === 'function'
            ? isTrackFavorited(track)
            : state.favorites.some(f => isSameTrack(f, track));
          if (!alreadyFav) {
            state.favorites.push(stampAddedAt(track));
            if (typeof window.invalidateFavoritesIndex === 'function') window.invalidateFavoritesIndex();
            addedFav = true;
          }
          importedCount++;
          updateProgress(importedCount);
        }
        if (addedFav) {
          localStorage.setItem('devsize_favorites', JSON.stringify(state.favorites));
          updateFavoritesBadge();
          updateFavoriteIcon();
          if (state.currentView === 'favorites') renderFavoritesView();
        }
        hydrateMissingPlaylistCovers(state.favorites);
      }

      if (playlists.length > 0) {
        for (const pl of playlists) {
          const plTracks = pl.tracks || [];
          if (targetPlId !== 'new') {
            const targetPl = state.playlists.find(p => p.id === targetPlId);
            if (targetPl) {
              for (const t of plTracks) {
                targetPl.tracks.push(stampAddedAt(t));
                importedCount++;
                updateProgress(importedCount);
              }
              localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists));
              renderPlaylistsList();
              if (state.currentView === 'playlist-detail' && state.currentPlaylistId === targetPlId) {
                openPlaylistDetail(targetPlId);
              }
              hydrateMissingPlaylistCovers(targetPl);
            }
          } else {
            createPlaylist(pl.name, plTracks, pl.cover || '', {
              importedPlatform: 'youtube',
              importedAt: Date.now()
            });
            importedCount += plTracks.length;
            updateProgress(importedCount);
          }
        }
      }

      const finishMsg = res.warning
        ? `Imported ${totalTracks} tracks. ${res.warning}`
        : `Imported ${totalTracks} tracks`;
      if (activeImportToast) {
        const toast = activeImportToast;
        const iconSpan = toast.querySelector('.toast-icon');
        const textSpan = toast.querySelector('.toast-text');
        const checkmarkSvg = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><polyline points="5 12.5 10 17.5 19 7.5"/></svg>';
        toast.className = 'riff-toast success wide';
        const row = toast.querySelector('.toast-row');
        if (row) row.className = 'toast-row success';
        if (iconSpan) iconSpan.innerHTML = checkmarkSvg;
        if (textSpan) textSpan.textContent = finishMsg;
        activeImportToast = null;
        setTimeout(() => {
          toast.classList.add('leaving');
          setTimeout(() => { if (toast.parentNode) toast.remove(); }, 4000);
        }, 4000);
      } else {
        showToast(finishMsg, 'success');
      }
    } catch (err) {
      dismissImportSpinnerToast();
      const errInfo = classifyImportError(currentLinkImportPlatform, err, err.message);
      showToast(errInfo.userMessage || errInfo.title || 'Failed to import Google library', 'error');
    } finally {
      if (hasBusy && typeof endBusy === 'function') endBusy('import');
    }
  }


  function formatTrackForExport(t) {
    if (!t) return null;
    const isLocal = t.platform === 'local' || t.source === 'local' || (typeof t.id === 'string' && t.id.startsWith('local_')) || (typeof t.url === 'string' && t.url.startsWith('file:'));
    function toBasename(val) {
      if (!val || typeof val !== 'string') return '';
      const clean = val.replace(/^file:\/\//i, '').replace(/\\/g, '/');
      const parts = clean.split('/').filter(Boolean);
      return parts.length ? parts[parts.length - 1] : val;
    }
    const id = isLocal ? toBasename(t.id) : String(t.id || '');
    const url = isLocal ? toBasename(t.url) : String(t.url || (id && (t.platform === 'ytmusic' || t.platform === 'youtube') ? `https://music.youtube.com/watch?v=${id}` : ''));
    let cover = String(t.cover || t.thumbnail || t.image || t.artworkUrl || '');
    if (cover.startsWith('file:') || cover.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(cover)) {
      cover = toBasename(cover);
    }
    const thumb = String(t.thumbnail || cover);
    return {
      title: t.title || '',
      artist: t.artist || '',
      album: t.album || '',
      duration: (typeof t.duration === 'number' && Number.isFinite(t.duration))
        ? t.duration
        : (t.duration ? Number(t.duration) : (t.durationMs ? Math.round(t.durationMs / 1000) : null)),
      source: t.source || t.platform || (isLocal ? 'local' : 'unknown'),
      platform: t.platform || t.source || (isLocal ? 'local' : 'unknown'),
      id,
      url,
      cover,
      thumbnail: thumb
    };
  }

  async function exportPlaylistsAsJson(playlistsList, defaultFilename = 'playlists.json') {
    const list = Array.isArray(playlistsList) ? playlistsList : [playlistsList];
    const valid = list.filter(Boolean);
    if (!valid.length) {
      if (typeof showToast === 'function') showToast('No playlists to export', 'error');
      return;
    }
    let appVer = '0.8.2';
    try {
      if (window.electronAPI && window.electronAPI.getAppVersion) {
        const v = await window.electronAPI.getAppVersion();
        if (v) appVer = v;
      }
    } catch (e) {}

    const payload = {
      app: 'Riff',
      appVersion: appVer,
      exportedAt: new Date().toISOString(),
      playlists: valid.map(pl => ({
        name: pl.name || 'untitled',
        description: pl.description || '',
        tracks: Array.isArray(pl.tracks) ? pl.tracks.map(formatTrackForExport).filter(Boolean) : []
      }))
    };

    if (window.electronAPI && window.electronAPI.savePlaylistsJson) {
      const res = await window.electronAPI.savePlaylistsJson({
        content: JSON.stringify(payload, null, 2),
        defaultName: defaultFilename
      });
      if (res && res.success) {
        const count = valid.length;
        if (typeof showToast === 'function') {
          showToast(`Exported ${count} playlist${count === 1 ? '' : 's'}`, 'success');
        }
      }
    }
  }

  async function exportSinglePlaylist(playlistId) {
    const pl = state.playlists.find(p => p.id === playlistId);
    if (!pl) return;
    const safeName = (pl.name || 'playlist').replace(/[/\\?%*:|"<>]/g, '_');
    await exportPlaylistsAsJson([pl], `${safeName}.json`);
  }

  async function exportAllPlaylists() {
    await exportPlaylistsAsJson(state.playlists, 'riff-playlists.json');
  }

  var btnExportPl = document.getElementById('btn-export-playlist');
  if (btnExportPl) {
    btnExportPl.addEventListener('click', () => {
      if (state.currentPlaylistId) {
        exportSinglePlaylist(state.currentPlaylistId);
      }
    });
  }

  var btnExportAllPl = document.getElementById('btn-export-all-playlists');
  if (btnExportAllPl) {
    btnExportAllPl.addEventListener('click', () => {
      exportAllPlaylists();
    });
  }

  function parseJsonPlaylists(text) {
    if (!text || typeof text !== 'string') return [];
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      return [];
    }
    const result = [];
    if (!parsed) return result;

    let rawList = [];
    if (Array.isArray(parsed)) {
      if (parsed.length > 0 && (parsed[0].tracks || parsed[0].name)) {
        rawList = parsed;
      } else if (parsed.length > 0 && (parsed[0].title || parsed[0].id)) {
        rawList = [{ name: 'Imported Playlist', tracks: parsed }];
      }
    } else if (typeof parsed === 'object') {
      if (Array.isArray(parsed.playlists)) {
        rawList = parsed.playlists;
      } else if (Array.isArray(parsed.tracks)) {
        rawList = [{ name: parsed.name || 'Imported Playlist', tracks: parsed.tracks, cover: parsed.cover || '' }];
      } else if (parsed.name) {
        rawList = [parsed];
      }
    }

    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const name = (item.name || item.title || 'Imported Playlist').trim();
      const rawTracks = Array.isArray(item.tracks) ? item.tracks : [];
      const tracks = rawTracks.map(t => {
        if (!t || typeof t !== 'object') return null;
        const plat = (t.platform === 'soundcloud' || t.source === 'soundcloud')
          ? 'soundcloud'
          : (t.platform === 'local' || t.source === 'local' || Boolean(t.isLocal))
            ? 'local'
            : (t.platform === 'youtube' || t.source === 'youtube')
              ? 'youtube'
              : (t.platform || t.source || 'ytmusic');
        const hasUrl = typeof t.url === 'string' && t.url.trim().length > 0;
        const hasId = t.id !== undefined && t.id !== null && String(t.id).trim().length > 0;
        let trackId = '';
        if (hasId) {
          trackId = String(t.id).trim();
        } else if (hasUrl) {
          trackId = String(t.url).trim();
        } else {
          trackId = 'sp_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
        }
        const resolvedCover = t.cover || t.thumbnail || '';
        const resolvedThumb = t.thumbnail || t.cover || '';
        const isLoc = plat === 'local' || Boolean(t.isLocal);
        const resolvedPath = t.path || t.filePath || (isLoc && hasUrl && t.url.startsWith('file://') ? t.url : '');
        return {
          id: trackId,
          title: t.title || '',
          artist: t.artist || '',
          album: t.album || '',
          duration: Number(t.duration) || 0,
          url: hasUrl ? t.url : (trackId && (plat === 'ytmusic' || plat === 'youtube') && !trackId.startsWith('sp_') ? `https://music.youtube.com/watch?v=${trackId}` : (resolvedPath || '')),
          path: resolvedPath,
          filePath: t.filePath || t.path || '',
          thumbnail: resolvedThumb,
          cover: resolvedCover,
          platform: plat,
          source: t.source || plat,
          isLocal: isLoc,
          searchQuery: ((t.artist ? t.artist + ' - ' : '') + (t.title || '')).trim()
        };
      }).filter(Boolean);
      const cover = item.cover || '';
      result.push({ name, tracks, cover });
    }

    return result;
  }

  async function extractAudioTracksFromZip(file) {
    if (!file) return [];
    try {
      const buffer = await file.arrayBuffer();
      const view = new DataView(buffer);
      const bytes = new Uint8Array(buffer);
      const tracks = [];
      const AUDIO_EXTS = new Set(['mp3', 'flac', 'wav', 'ogg', 'm4a', 'aac', 'opus', 'wma']);
      let offset = 0;
      const len = buffer.byteLength;

      while (offset + 30 <= len) {
        if (view.getUint32(offset, true) !== 0x04034b50) {
          offset++;
          continue;
        }
        const compression = view.getUint16(offset + 8, true);
        const compressedSize = view.getUint32(offset + 18, true);
        const fileNameLen = view.getUint16(offset + 26, true);
        const extraFieldLen = view.getUint16(offset + 28, true);
        const fileNameBytes = bytes.subarray(offset + 30, offset + 30 + fileNameLen);
        const fileName = new TextDecoder('utf-8').decode(fileNameBytes);
        const dataOffset = offset + 30 + fileNameLen + extraFieldLen;

        const extMatch = fileName.toLowerCase().match(/\.([a-z0-9]+)$/);
        const ext = extMatch ? extMatch[1] : '';

        if (AUDIO_EXTS.has(ext) && compressedSize > 0 && dataOffset + compressedSize <= len) {
          try {
            let rawData = null;
            if (compression === 0) {
              rawData = bytes.subarray(dataOffset, dataOffset + compressedSize);
            } else if (compression === 8 && typeof DecompressionStream !== 'undefined') {
              const compressedData = bytes.subarray(dataOffset, dataOffset + compressedSize);
              const ds = new DecompressionStream('deflate-raw');
              const decompressedStream = new Response(compressedData).body.pipeThrough(ds);
              const decompressedBuf = await new Response(decompressedStream).arrayBuffer();
              rawData = new Uint8Array(decompressedBuf);
            }
            if (rawData) {
              const mimeTypes = {
                mp3: 'audio/mpeg',
                wav: 'audio/wav',
                flac: 'audio/flac',
                ogg: 'audio/ogg',
                m4a: 'audio/mp4',
                aac: 'audio/aac',
                opus: 'audio/opus'
              };
              const blob = new Blob([rawData], { type: mimeTypes[ext] || 'audio/mpeg' });
              const objectUrl = URL.createObjectURL(blob);
              if (!window.__riffArchiveBlobUrls) {
                window.__riffArchiveBlobUrls = new Set();
                window.addEventListener('beforeunload', () => {
                  for (const u of window.__riffArchiveBlobUrls) {
                    try { URL.revokeObjectURL(u); } catch (_) {}
                  }
                  window.__riffArchiveBlobUrls.clear();
                });
              }
              window.__riffArchiveBlobUrls.add(objectUrl);
              const baseName = fileName.replace(/^.*[\\\/]/, '').replace(/\.[^/.]+$/, '');
              let title = baseName;
              let artist = 'Unknown Artist';
              if (baseName.includes(' - ')) {
                const parts = baseName.split(' - ');
                artist = parts[0].trim();
                title = parts.slice(1).join(' - ').trim();
              }
              tracks.push({
                id: 'local_zip_' + Math.random().toString(36).slice(2, 9),
                title,
                artist,
                duration: 0,
                path: fileName,
                filePath: fileName,
                url: objectUrl,
                platform: 'local',
                source: 'local',
                isLocal: true
              });
            }
          } catch (e) {
            console.warn('Failed to decompress zip track:', fileName, e);
          }
        }
        offset = dataOffset + compressedSize;
      }
      return tracks;
    } catch (err) {
      console.warn('Error reading archive file:', err);
      return [];
    }
  }

  function matchImportedLocalTracks(targetPlaylists, newTracks) {
    if (!Array.isArray(targetPlaylists) || !Array.isArray(newTracks) || newTracks.length === 0) return 0;
    let matchedCount = 0;

    const norm = (s) => (s || '').toLowerCase().replace(/[\s\-_.,()[\]{}'"]/g, '');
    const getBase = (p) => (p || '').replace(/^.*[\\\/]/, '').replace(/\.[^/.]+$/, '').trim();

    targetPlaylists.forEach(targetPl => {
      const livePl = (state.playlists || []).find(p => p.id === targetPl.id) || targetPl;
      if (!livePl || !Array.isArray(livePl.tracks)) return;

      livePl.tracks.forEach(tr => {
        if (!tr) return;
        const isLocal = tr.platform === 'local' || tr.source === 'local' || tr.isLocal || tr.filePath || tr.path;
        if (!isLocal) return;

        const tPath = (tr.path || tr.filePath || tr.url || '').toLowerCase();
        const tBase = getBase(tr.path || tr.filePath || tr.url || tr.title);
        const tTitle = norm(tr.title || tBase);
        const tArtist = norm(tr.artist);
        const tFull = norm(`${tr.artist || ''} ${tr.title || tBase}`);

        const candidate = newTracks.find(c => {
          if (!c) return false;
          const cPath = (c.path || c.filePath || c.url || '').toLowerCase();
          const cBase = getBase(c.path || c.filePath || c.url || c.title);
          if (tPath && cPath && (tPath === cPath || tPath.endsWith(cPath) || cPath.endsWith(tPath))) return true;
          if (tBase && cBase && (tBase.toLowerCase() === cBase.toLowerCase())) return true;

          const cTitle = norm(c.title || cBase);
          const cArtist = norm(c.artist);
          if (tTitle && cTitle && tTitle === cTitle) {
            if (!tArtist || !cArtist || tArtist === 'unknownartist' || cArtist === 'unknownartist' || tArtist === cArtist || tArtist.includes(cArtist) || cArtist.includes(tArtist)) {
              return true;
            }
          }

          const cFull = norm(`${c.artist || ''} ${c.title || cBase}`);
          if (tFull && cFull && (tFull === cFull || tFull === norm(cBase) || norm(tBase) === cFull)) {
            return true;
          }
          return false;
        });

        if (candidate) {
          tr.id = candidate.id || tr.id;
          tr.url = candidate.url || tr.url;
          tr.path = candidate.path || candidate.url || tr.path;
          tr.filePath = candidate.filePath || candidate.path || tr.filePath;
          if (candidate.duration && !tr.duration) tr.duration = candidate.duration;
          if (candidate.cover && !tr.cover) tr.cover = candidate.cover;
          if (candidate.thumbnail && !tr.thumbnail) tr.thumbnail = candidate.thumbnail;
          tr.platform = 'local';
          tr.source = 'local';
          tr.isLocal = true;
          matchedCount++;
        }
      });
    });

    if (matchedCount > 0) {
      localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists));
      if (typeof renderPlaylistsList === 'function') renderPlaylistsList();
      if (state.currentView === 'playlist-detail' && targetPlaylists.some(p => p.id === state.currentPlaylistId)) {
        if (typeof openPlaylistDetail === 'function') openPlaylistDetail(state.currentPlaylistId);
      }
      if (typeof showToast === 'function') {
        showToast(`Matched ${matchedCount} local track${matchedCount === 1 ? '' : 's'}`, 'success');
      }
    }
    return matchedCount;
  }

  function showLocalTracksImportModal(playlistsWithLocal) {
    if (!Array.isArray(playlistsWithLocal) || playlistsWithLocal.length === 0) return;
    let modal = document.getElementById('local-tracks-import-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'local-tracks-import-modal';
      modal.className = 'modal-backdrop hidden';
      document.body.appendChild(modal);
    }

    modal.innerHTML = `
      <div class="dialog-card" style="max-width: 440px; width: 100%; padding: 28px; border-radius: 28px; background: var(--md-sys-color-surface-container-high, #211f26); box-shadow: 0 16px 40px rgba(0,0,0,0.55); border: 1px solid rgba(255,255,255,0.08);">
        <div style="width: 48px; height: 48px; border-radius: 16px; background: var(--md-sys-color-primary-container, rgba(168, 85, 247, 0.16)); color: var(--accent, #a855f7); display: flex; align-items: center; justify-content: center; margin-bottom: 18px;">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor"><path d="M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/></svg>
        </div>
        <h3 style="margin: 0 0 8px; font-size: calc(20px * var(--font-scale, 1)); font-weight: 600; color: var(--md-sys-color-on-surface, #fff); letter-spacing: -0.01em;">Some tracks are local</h3>
        <p style="margin: 0 0 18px; font-size: calc(13px * var(--font-scale, 1)); line-height: 1.5; color: var(--md-sys-color-on-surface-variant, #cac4d0);">Locate and import local audio files to link them to your imported playlists.</p>
        <div id="local-import-status" style="display: none; align-items: center; gap: 8px; padding: 10px 14px; border-radius: 12px; font-size: calc(12px * var(--font-scale, 1)); font-weight: 500; background: rgba(168, 85, 247, 0.12); color: var(--accent, #a855f7); border: 1px solid rgba(168, 85, 247, 0.25); margin-bottom: 16px;"></div>
        <div style="display: flex; flex-direction: column; gap: 10px;">
          <button type="button" class="btn-pill-primary" id="btn-local-import-folder" style="display: flex; align-items: center; justify-content: flex-start; gap: 12px; height: 44px; padding: 0 16px; font-weight: 500; font-size: calc(13px * var(--font-scale, 1)); border-radius: 14px;">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" style="flex-shrink:0;"><path d="M20 6h-8l-2-2H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm0 12H4V8h16v10z"/></svg>
            <span>Import folder</span>
          </button>
          <button type="button" class="btn-pill-primary" id="btn-local-import-files" style="display: flex; align-items: center; justify-content: flex-start; gap: 12px; height: 44px; padding: 0 16px; font-weight: 500; font-size: calc(13px * var(--font-scale, 1)); border-radius: 14px;">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" style="flex-shrink:0;"><path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/></svg>
            <span>Import files</span>
          </button>
          <button type="button" class="btn-pill-primary" id="btn-local-import-archive" style="display: flex; align-items: center; justify-content: flex-start; gap: 12px; height: 44px; padding: 0 16px; font-weight: 500; font-size: calc(13px * var(--font-scale, 1)); border-radius: 14px;">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" style="flex-shrink:0;"><path d="M20 6h-4V4c0-1.11-.89-2-2-2h-4c-1.11 0-2 .89-2 2v2H4c-1.11 0-1.99.89-1.99 2L2 19c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V8c0-1.11-.89-2-2-2zm-6 0h-4V4h4v2z"/></svg>
            <span>Import archive (.zip)</span>
          </button>
        </div>
        <div style="display: flex; justify-content: flex-end; margin-top: 14px;">
          <button type="button" class="btn-outline-pill" id="btn-local-import-close" style="height: 38px; padding: 0 20px; font-weight: 500; font-size: calc(13px * var(--font-scale, 1)); border-radius: 19px;">Close</button>
        </div>
        <input type="file" id="local-archive-input" accept=".zip" style="display: none;">
      </div>
    `;

    openModal(modal);

    const statusEl = modal.querySelector('#local-import-status');
    const btnFolder = modal.querySelector('#btn-local-import-folder');
    const btnFiles = modal.querySelector('#btn-local-import-files');
    const btnArchive = modal.querySelector('#btn-local-import-archive');
    const btnClose = modal.querySelector('#btn-local-import-close');
    const archiveInput = modal.querySelector('#local-archive-input');

    const handleImportedTracks = (tracks) => {
      if (!tracks || tracks.length === 0) {
        if (statusEl) {
          statusEl.textContent = 'No tracks selected.';
          statusEl.style.display = 'flex';
        }
        return;
      }
      if (typeof mergeLocalFiles === 'function') {
        mergeLocalFiles(tracks);
      }
      const count = matchImportedLocalTracks(playlistsWithLocal, tracks);
      if (statusEl) {
        statusEl.textContent = count > 0 ? `Matched ${count} track${count === 1 ? '' : 's'}!` : 'Tracks imported into local library, but no matching names found.';
        statusEl.style.display = 'flex';
      }
    };

    if (btnFolder) {
      btnFolder.onclick = async () => {
        if (window.electronAPI && window.electronAPI.pickLocalFolder) {
          try {
            const tracks = await window.electronAPI.pickLocalFolder();
            handleImportedTracks(tracks);
          } catch (e) {
            console.warn('Pick local folder error:', e);
          }
        }
      };
    }

    if (btnFiles) {
      btnFiles.onclick = async () => {
        if (window.electronAPI && window.electronAPI.pickLocalFiles) {
          try {
            const tracks = await window.electronAPI.pickLocalFiles();
            handleImportedTracks(tracks);
          } catch (e) {
            console.warn('Pick local files error:', e);
          }
        }
      };
    }

    if (btnArchive && archiveInput) {
      btnArchive.onclick = () => {
        archiveInput.value = '';
        archiveInput.click();
      };
      archiveInput.onchange = async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        if (statusEl) {
          statusEl.textContent = 'Extracting archive...';
          statusEl.style.display = 'flex';
        }
        const tracks = await extractAudioTracksFromZip(file);
        handleImportedTracks(tracks);
      };
    }

    if (btnClose) {
      btnClose.onclick = () => {
        closeModal(modal);
      };
    }
  }

  function triggerJsonPlaylistImport() {
    const input = document.getElementById('json-playlist-file-input');
    if (!input) return;
    input.value = '';
    input.click();
  }

  var jsonFileInput = document.getElementById('json-playlist-file-input');
  if (jsonFileInput) {
    jsonFileInput.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      if (!files.length) return;
      let totalCreated = 0;
      let totalTracks = 0;
      const createdPlaylistsWithLocal = [];
      for (const file of files) {
        try {
          const text = file.text ? await file.text() : await new Promise(res => {
            const fr = new FileReader();
            fr.onload = () => res(fr.result);
            fr.readAsText(file);
          });
          const playlists = parseJsonPlaylists(text);
          for (const pl of playlists) {
            const created = createPlaylist(pl.name, pl.tracks, pl.cover, {
              importedPlatform: pl.importedPlatform || 'json',
              importedAt: pl.importedAt || Date.now()
            });
            totalCreated++;
            totalTracks += (pl.tracks || []).length;
            const hasLocal = (pl.tracks || []).some(t => t && (t.platform === 'local' || t.source === 'local' || t.isLocal || t.filePath || t.path));
            if (hasLocal && created) {
              createdPlaylistsWithLocal.push(created);
            }
          }
        } catch (err) {
          console.error('Error importing JSON playlist:', err);
        }
      }
      if (totalCreated > 0) {
        if (typeof showToast === 'function') {
          showToast(`Imported ${totalCreated} playlist${totalCreated === 1 ? '' : 's'} (${totalTracks} tracks)`, 'success');
        }
        document.getElementById('create-playlist-modal')?.classList.add('hidden');
        if (createdPlaylistsWithLocal.length > 0) {
          showLocalTracksImportModal(createdPlaylistsWithLocal);
        }
      } else {
        if (typeof showToast === 'function') {
          showToast('No valid playlists found in file', 'error');
        }
      }
      jsonFileInput.value = '';
    });
  }

  var btnOpenJsonImport = document.getElementById('btn-open-json-import');
  if (btnOpenJsonImport) {
    btnOpenJsonImport.addEventListener('click', triggerJsonPlaylistImport);
  }

  var btnCpmJson = document.getElementById('btn-cpm-json');
  if (btnCpmJson) {
    btnCpmJson.addEventListener('click', () => {
      document.getElementById('create-playlist-modal')?.classList.add('hidden');
      triggerJsonPlaylistImport();
    });
  }

  var btnImportJsonPlaylists = document.getElementById('btn-import-json-playlists');
  if (btnImportJsonPlaylists) {
    btnImportJsonPlaylists.addEventListener('click', triggerJsonPlaylistImport);
  }

  function confirmChain({ title = 'Import Riff account', message = 'Importing an account will replace your existing playlists, favorites, custom styles, and settings. Riff will restart immediately.', confirmLabel = 'Import & Restart', seconds = 3 } = {}) {
    return new Promise((resolve) => {
      let modal = document.getElementById('confirm-chain-modal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'confirm-chain-modal';
        modal.className = 'modal-backdrop hidden';
        document.body.appendChild(modal);
      }
      let count = seconds;
      modal.innerHTML = `
        <div class="dialog-card" style="max-width: 420px;">
          <h3 style="margin-top: 0;">${escapeHtml(title)}</h3>
          <p style="margin: 8px 0 18px; color: var(--md-sys-color-on-surface-variant); font-size: calc(13px * var(--font-scale, 1)); line-height: 1.45;">${escapeHtml(message)}</p>
          <div class="dialog-actions" style="display: flex; justify-content: flex-end; gap: 10px;">
            <button type="button" class="btn-outline-pill" id="btn-confirm-chain-cancel">Cancel</button>
            <button type="button" class="btn-pill-primary" id="btn-confirm-chain-action" disabled style="opacity: 0.55; cursor: not-allowed;">${escapeHtml(confirmLabel)} (${count})</button>
          </div>
        </div>
      `;
      openModal(modal);

      const btnCancel = modal.querySelector('#btn-confirm-chain-cancel');
      const btnAction = modal.querySelector('#btn-confirm-chain-action');
      let timer = null;

      const cleanup = () => {
        if (timer) clearInterval(timer);
        closeModal(modal);
      };

      btnCancel.onclick = () => {
        cleanup();
        resolve(false);
      };

      timer = setInterval(() => {
        count--;
        if (count > 0) {
          btnAction.textContent = `${confirmLabel} (${count})`;
        } else {
          clearInterval(timer);
          timer = null;
          btnAction.disabled = false;
          btnAction.style.opacity = '1';
          btnAction.style.cursor = 'pointer';
          btnAction.textContent = confirmLabel;
        }

      }, 1000);

      btnAction.onclick = () => {
        if (btnAction.disabled) return;
        cleanup();
        resolve(true);
      };
    });
  }
  window.confirmChain = confirmChain;

  var btnExportAccount = document.getElementById('btn-export-account');
  if (btnExportAccount) {
    btnExportAccount.addEventListener('click', async () => {
      const dump = {};
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k) dump[k] = localStorage.getItem(k);
        }
      } catch (_) {}
      const payload = {
        app: 'Riff',
        version: '1.0',
        exportedAt: Date.now(),
        localStorage: dump
      };
      if (window.electronAPI && window.electronAPI.accountExport) {
        const res = await window.electronAPI.accountExport(payload);
        if (res && res.success) {
          showToast('Account exported successfully', 'success');
        } else if (res && !res.canceled) {
          showToast(res.error || 'Account export failed', 'error');
        }
      }
    });
  }

  var btnImportAccount = document.getElementById('btn-import-account');
  if (btnImportAccount) {
    btnImportAccount.onclick = async () => {
      const confirmed = await confirmChain({
        title: 'Import Riff account',
        message: 'Importing an account will replace your existing playlists, favorites, custom styles, and settings. Riff will restart immediately.',
        confirmLabel: 'Import & Restart',
        seconds: 3
      });
      if (!confirmed) return;

      if (!window.electronAPI || !window.electronAPI.accountImport) return;
      const res = await window.electronAPI.accountImport();
      if (res && res.canceled) return;
      if (!res || !res.success || !res.data) {
        showToast((res && res.error) || 'Failed to read account file', 'error');
        return;
      }
      const data = res.data;
      const store = data.localStorage || data;
      if (typeof store === 'object' && store !== null) {
        try { localStorage.clear(); } catch (_) {}
        for (const [key, val] of Object.entries(store)) {
          if (val !== undefined && val !== null) {
            try {
              localStorage.setItem(key, typeof val === 'string' ? val : JSON.stringify(val));
            } catch (_) {}
          }
        }
        if (typeof window.__riffFlushIdbStorage === 'function') {
          try { await window.__riffFlushIdbStorage(); } catch (_) {}
        } else if (window.electronAPI.storageSaveSync && window.__RIFF_STORAGE_MAP__) {
          try { window.electronAPI.storageSaveSync(window.__RIFF_STORAGE_MAP__); } catch (_) {}
        }
      }
      showToast('Account imported! Restarting...', 'success');
      setTimeout(() => {
        if (window.electronAPI && window.electronAPI.restartApp) {
          window.electronAPI.restartApp();
        } else {
          window.location.reload();
        }
      }, 350);
    };
  }



window.openSpotifyImportModal = openSpotifyImportModal;
window.openAppleImportModal = openAppleImportModal;
window.openLinkImportModal = openLinkImportModal;
window.triggerJsonPlaylistImport = triggerJsonPlaylistImport;
window.exportPlaylistsAsJson = exportPlaylistsAsJson;

