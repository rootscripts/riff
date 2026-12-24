
'use strict';

var pluginsCache = window.pluginsCache || [];
window.pluginsCache = pluginsCache;
var activeShortcuts = window.activeShortcuts || null;
window.activeShortcuts = activeShortcuts;
var currentWaveFocusedIndex = window.currentWaveFocusedIndex || 0;
window.currentWaveFocusedIndex = currentWaveFocusedIndex;
var currentAudioOutputDeviceId = window.currentAudioOutputDeviceId || 'default';
window.currentAudioOutputDeviceId = currentAudioOutputDeviceId;
var trackToDownload = window.trackToDownload || null;
window.trackToDownload = trackToDownload;
var trimDraft = window.trimDraft || null;
window.trimDraft = trimDraft;
var customThemes = window.customThemes || [];
window.customThemes = customThemes;
var exactRef = null;
var searchSet = new WeakSet();
window.searchSet = searchSet;

function markSearch(list) {
  if (!Array.isArray(list)) return;
  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    if (t && typeof t === 'object') {
      searchSet.add(t);
      try { Object.defineProperty(t, '_fromSearch', { value: true, enumerable: false, configurable: true, writable: true }); } catch (_) { t._fromSearch = true; }
      if (hasNativeId(t.id, t.url, t.source || t.platform)) {
        t.exact = true;
        if (!t.source && t.platform) t.source = t.platform;
      }
    }
  }
}

function setExact(track) {
  if (!track) {
    exactRef = null;
    if (typeof state !== 'undefined' && state && state.currentTrackContext === 'search') {
      state.currentTrackContext = null;
    }
    return;
  }
  exactRef = {
    exact: true,
    id: String(track.id || ''),
    url: String(track.url || ''),
    source: String(track.platform || (typeof state !== 'undefined' && state.platform) || 'ytmusic'),
    ts: Date.now()
  };
}

function hasNativeId(id, url, plat) {
  const s = String(id || '').trim();
  const u = String(url || '').trim();
  const p = String(plat || '').toLowerCase();
  if (p === 'soundcloud' || /soundcloud\.com/i.test(u)) {
    return /^https?:\/\/.*soundcloud\.com/i.test(u) || /^\d{6,}$/.test(s);
  }
  if (/^(cand_|dz_|it_|sp_|ym_|alb_|local_|track_|dz-|it-|gn_|lfm_|mb_|ia_|tt_|vk_|trk_)/i.test(s)) return false;
  return /^[a-zA-Z0-9_-]{11}$/.test(s) || /(?:v=|youtu\.be\/|\/embed\/|\/v\/)([a-zA-Z0-9_-]{11})/.test(u);
}

var _dlBarHideTimer = null;
var _dlBarResetTimer = null;
var _dlBarTrickleTimer = null;
var _dlBarCurrentPct = 0;
var _dlModalInFlight = false;
var _dlModalUserClosed = false;

function stopBottomDownloadTrickle() {
  if (_dlBarTrickleTimer) {
    clearInterval(_dlBarTrickleTimer);
    _dlBarTrickleTimer = null;
  }
}

function resetBottomDownloadProgress() {
  stopBottomDownloadTrickle();
  if (_dlBarHideTimer) {
    clearTimeout(_dlBarHideTimer);
    _dlBarHideTimer = null;
  }
  if (_dlBarResetTimer) {
    clearTimeout(_dlBarResetTimer);
    _dlBarResetTimer = null;
  }
  _dlBarCurrentPct = 0;
  const bar = document.getElementById('bottom-download-progress');
  const fill = document.getElementById('bottom-download-progress-fill');
  if (bar) bar.classList.remove('visible', 'is-error');
  if (fill) fill.style.transform = 'scaleX(0)';
}
window.resetBottomDownloadProgress = resetBottomDownloadProgress;

function ensureDownloadModalProgressBindings() {
  const modal = document.getElementById('download-modal');
  if (!modal || modal._dlProgressBound) return;
  modal._dlProgressBound = true;
  const btnConfirm = document.getElementById('btn-confirm-download');
  const btnCancel = document.getElementById('btn-cancel-download');
  const btnClose = document.getElementById('btn-close-download-modal');
  if (btnConfirm) {
    btnConfirm.addEventListener('click', () => {
      _dlModalUserClosed = false;
      _dlModalInFlight = true;
      _dlBarCurrentPct = 0;
      updateBottomDownloadProgress({ percent: 4, done: false, error: null });
    }, true);
  }
  const onUserClose = () => {
    _dlModalUserClosed = true;
    _dlModalInFlight = false;
    resetBottomDownloadProgress();
  };
  if (btnCancel) btnCancel.addEventListener('click', onUserClose, true);
  if (btnClose) btnClose.addEventListener('click', onUserClose, true);
  const obs = new MutationObserver(() => {
    const isHidden = modal.classList.contains('hidden');
    if (isHidden) {
      if (_dlModalInFlight && !_dlModalUserClosed) {
        modal.classList.remove('hidden');
        return;
      }
      resetBottomDownloadProgress();
    }
  });
  obs.observe(modal, { attributes: true, attributeFilter: ['class'] });
}

function updateBottomDownloadProgress(payload) {
  if (!payload || typeof payload !== 'object') return;
  ensureDownloadModalProgressBindings();
  const bar = document.getElementById('bottom-download-progress');
  const fill = document.getElementById('bottom-download-progress-fill');
  if (!bar || !fill) return;

  if (_dlBarHideTimer) {
    clearTimeout(_dlBarHideTimer);
    _dlBarHideTimer = null;
  }
  if (_dlBarResetTimer) {
    clearTimeout(_dlBarResetTimer);
    _dlBarResetTimer = null;
  }

  const hasError = Boolean(payload.error);
  const isDone = Boolean(payload.done);
  let pct = Number(payload.percent);
  if (!Number.isFinite(pct)) {
    const rec = Number(payload.receivedBytes) || 0;
    const tot = Number(payload.totalBytes) || 0;
    pct = tot > 0 ? (rec / tot) * 100 : _dlBarCurrentPct;
  }
  pct = Math.max(0, Math.min(100, pct));

  if (hasError) {
    stopBottomDownloadTrickle();
    _dlModalInFlight = false;
    _dlBarCurrentPct = 100;
    bar.classList.add('visible', 'is-error');
    fill.style.transform = 'scaleX(1)';
    _dlBarHideTimer = setTimeout(() => {
      bar.classList.remove('visible', 'is-error');
      _dlBarResetTimer = setTimeout(() => {
        _dlBarCurrentPct = 0;
        fill.style.transform = 'scaleX(0)';
      }, 220);
    }, 900);
    return;
  }

  if (isDone || pct >= 100) {
    stopBottomDownloadTrickle();
    _dlBarCurrentPct = 100;
    bar.classList.remove('is-error');
    bar.classList.add('visible');
    fill.style.transform = 'scaleX(1)';
    _dlBarHideTimer = setTimeout(() => {
      _dlModalInFlight = false;
      bar.classList.remove('visible');
      _dlBarResetTimer = setTimeout(() => {
        _dlBarCurrentPct = 0;
        fill.style.transform = 'scaleX(0)';
      }, 220);
    }, 450);
    return;
  }

  _dlModalInFlight = true;
  if (pct < _dlBarCurrentPct && pct <= 5) {
    _dlBarCurrentPct = pct;
  } else {
    _dlBarCurrentPct = Math.max(_dlBarCurrentPct, pct);
  }
  const scale = Math.max(0.04, Math.min(0.98, _dlBarCurrentPct / 100));
  bar.classList.remove('is-error');
  bar.classList.add('visible');
  fill.style.transform = `scaleX(${scale.toFixed(4)})`;

  if (!_dlBarTrickleTimer) {
    _dlBarTrickleTimer = setInterval(() => {
      if (!bar.classList.contains('visible') || _dlBarCurrentPct >= 92) {
        stopBottomDownloadTrickle();
        return;
      }
      _dlBarCurrentPct = Math.min(92, _dlBarCurrentPct + Math.max(0.45, (92 - _dlBarCurrentPct) * 0.07));
      fill.style.transform = `scaleX(${(_dlBarCurrentPct / 100).toFixed(4)})`;
    }, 200);
  }
}
window.updateBottomDownloadProgress = updateBottomDownloadProgress;

if (window.electronAPI && typeof window.electronAPI.onDownloadProgress === 'function') {
  window.electronAPI.onDownloadProgress((data) => {
    updateBottomDownloadProgress(data);
  });
}

if (!window._riffExactFetch && typeof window.fetch === 'function') {
  window._riffExactFetch = true;
  const origFetch = window.fetch.bind(window);
  window.fetch = function(input, init) {
    let rawUrlStr = '';
    try {
      const raw = typeof input === 'string' ? input : (input && input.url ? input.url : '');
      rawUrlStr = raw;
      if (raw && raw.includes('/api/stream-info')) {
        const u = new URL(raw, window.location.href);
        if (u.searchParams.get('resetSource') !== '1' && u.searchParams.get('switchSource') !== '1') {
          const reqId = u.searchParams.get('id') || '';
          const reqUrl = u.searchParams.get('url') || '';
          const reqPlat = u.searchParams.get('source') || u.searchParams.get('platform') || '';
          const ctx = typeof state !== 'undefined' && state ? state.currentTrackContext : null;
          if (exactRef && ctx && ctx !== 'search') exactRef = null;
          const allowExactCtx = !ctx || ctx === 'search' || ctx === 'queue';
          const cur = typeof state !== 'undefined' && state ? state.currentTrack : null;
          const pool = [cur, ...(typeof state !== 'undefined' && state && Array.isArray(state.queue) ? state.queue : [])];
          const hit = pool.find(t => t && ((t.id && reqId === String(t.id)) || (t.url && reqUrl === String(t.url))));
          const isExplicitExact = Boolean(
            u.searchParams.get('exact') === '1' ||
            u.searchParams.get('exact') === 'true'
          );
          let meta = null;
          if (allowExactCtx) {
            const hitFromSearch = Boolean(hit && (hit._fromSearch === true || searchSet.has(hit)));
            if (exactRef && ctx === 'search' && (Date.now() - exactRef.ts < 8000) && (!reqId || reqId === exactRef.id)) {
              meta = exactRef;
            } else if (hit && ((ctx === 'queue' && hit.exact === true && hitFromSearch) || (ctx === 'search' && (hit.exact === true || hitFromSearch || hasNativeId(hit.id, hit.url, hit.source || hit.platform))))) {
              meta = {
                exact: true,
                id: String(hit.id || reqId),
                url: String(hit.url || reqUrl),
                source: String(hit.source || hit.platform || reqPlat || (state && state.platform) || 'ytmusic')
              };
            } else if ((isExplicitExact || ctx === 'search') && hasNativeId(reqId, reqUrl, reqPlat)) {
              meta = { exact: true, id: reqId, url: reqUrl, source: reqPlat };
            }
          } else {
            u.searchParams.delete('exact');
          }
          if (meta && meta.exact) {
            u.searchParams.set('exact', '1');
            if (meta.id) u.searchParams.set('id', meta.id);
            if (meta.url) u.searchParams.set('url', meta.url);
            if (meta.source) {
              u.searchParams.set('source', meta.source);
              u.searchParams.set('platform', meta.source);
            }
            const nextUrl = u.toString();
            input = typeof input === 'string' ? nextUrl : new Request(nextUrl, input);
          }
        }
      }
    } catch (_) {}
    const isDownloadReq = Boolean(rawUrlStr && (rawUrlStr.includes('/api/download') || rawUrlStr.includes('/api/encode')));
    const isRawStage = Boolean(rawUrlStr && rawUrlStr.includes('/api/download') && /[?&]raw=(?:1|true)\b/i.test(rawUrlStr));
    if (isDownloadReq) {
      updateBottomDownloadProgress({
        percent: rawUrlStr.includes('/api/encode') ? 55 : 4,
        receivedBytes: 0,
        totalBytes: 0,
        done: false,
        error: null
      });
    }
    const fetchProm = origFetch(input, init);
    if (!isDownloadReq) return fetchProm;
    return fetchProm.then(async (res) => {
      if (!res.ok) {
        _dlModalInFlight = false;
        updateBottomDownloadProgress({ percent: 0, done: false, error: 'HTTP ' + res.status });
        return res;
      }
      if (isRawStage) {
        updateBottomDownloadProgress({ percent: 50, done: false, error: null });
        return res;
      }
      updateBottomDownloadProgress({ percent: 100, done: true, error: null });
      await new Promise((r) => setTimeout(r, 380));
      _dlModalInFlight = false;
      return res;
    }).catch((err) => {
      _dlModalInFlight = false;
      updateBottomDownloadProgress({ percent: 0, done: false, error: (err && err.message) || 'Download failed' });
      throw err;
    });
  };
}

  var LiquidMotion = {
    setAnchor(element, triggerEl, axis = 'x') {
      if (!element) return;
      if (triggerEl) {
        const rect = triggerEl.getBoundingClientRect();
        const parentRect = element.parentElement ? element.parentElement.getBoundingClientRect() : { top: 0, left: 0 };
        if (axis === 'x') {
          const anchorY = (rect.top + rect.height / 2) - parentRect.top;
          element.style.setProperty('--liquid-anchor-y', `${anchorY}px`);
          element.style.setProperty('--liquid-anchor-x', '0px');
          element.style.transformOrigin = `0px ${anchorY}px`;
        } else {
          const anchorX = (rect.left + rect.width / 2) - parentRect.left;
          element.style.setProperty('--liquid-anchor-x', `${anchorX}px`);
          element.style.setProperty('--liquid-anchor-y', '0px');
          element.style.transformOrigin = `${anchorX}px 0px`;
        }
      } else {
        if (axis === 'x') {
          element.style.setProperty('--liquid-anchor-y', '50%');
          element.style.setProperty('--liquid-anchor-x', '0px');
          element.style.transformOrigin = '0px 50%';
        } else {
          element.style.setProperty('--liquid-anchor-x', '50%');
          element.style.setProperty('--liquid-anchor-y', '0px');
          element.style.transformOrigin = '50% 0px';
        }
      }
    },
    open(element, triggerEl, axis = 'x', onDone) {
      if (!element) return;
      this.setAnchor(element, triggerEl, axis);
      element.classList.remove('liquid-closing');
      element.classList.add('liquid-surface', `liquid-${axis}`, 'liquid-open');
      if (onDone) setTimeout(onDone, 480);
    },
    close(element, onDone) {
      if (!element) return;
      element.classList.add('liquid-closing');
      element.classList.remove('liquid-open');
      setTimeout(() => {
        element.classList.remove('liquid-closing', 'liquid-open');
        if (onDone) onDone();
      }, 300);
    }
  };
  window.LiquidMotion = LiquidMotion;



  function injectM3Shapes() {
    const defs = document.getElementById('m3-dynamic-defs');
    if (!defs) return;

    const formulas = {
      'm3-cookie-4': (a) => 40 + 6 * Math.cos(4 * a),
      'm3-cookie-8': (a) => 42 + 4 * Math.cos(8 * a),
      'm3-diamond-puffy': (a) => 36 + 10 * Math.cos(4 * a),
      'm3-flower': (a) => 28 + 18 * Math.abs(Math.cos(4 * a)),
      'm3-poly-6': (a) => {
        let t = a % (2 * Math.PI / 6);
        if (t < 0) t += 2 * Math.PI / 6;
        return 36 / Math.cos(t - Math.PI / 6);
      },
      'm3-leaf-4': (a) => 40 + 6 * Math.cos(4 * a)
    };

    let html = '';
    for (const [id, formula] of Object.entries(formulas)) {
      let path = '';
      const res = 120;
      for (let i = 0; i <= res; i++) {
        const angle = (i / res) * 2 * Math.PI;
        const r = formula(angle);
        const x = 0.5 + (r * Math.cos(angle)) / 100;
        const y = 0.5 + (r * Math.sin(angle)) / 100;
        path += `${i === 0 ? 'M' : 'L'} ${x.toFixed(4)},${y.toFixed(4)} `;
      }
      path += 'Z';
      html += `<clipPath id="${id}" clipPathUnits="objectBoundingBox"><path d="${path}" /></clipPath>`;
    }
    if (!defs.querySelector('#m3-hero-shape')) {
      html += '<clipPath id="m3-hero-shape" clipPathUnits="objectBoundingBox"><path id="m3-hero-shape-path" d=""/></clipPath>';
    }
    defs.insertAdjacentHTML('beforeend', html);
  }
  injectM3Shapes();


  if (localStorage.getItem('riff_ui_scale_reset_100_v1') !== '1') {
    localStorage.setItem('riff_ui_scale_reset_100_v1', '1');
    localStorage.setItem('devsize_ui_scale', '100');
  }
  var savedScale = parseFloat(localStorage.getItem('devsize_ui_scale') || '100');
  applyScale(savedScale);

  function applyScale(scalePercent) {
    const pct = Number.isFinite(Number(scalePercent)) ? Number(scalePercent) : 100;
    const factor = pct === 100 ? 1 : Math.max(0.75, Math.min(1.5, pct / 100));
    document.documentElement.style.setProperty('--app-scale', factor.toString());
    if (window.electronAPI && window.electronAPI.setZoomFactor) {
      window.electronAPI.setZoomFactor(factor);
    } else {
      document.body.style.zoom = factor === 1 ? '' : factor;
    }
  }

  window.addEventListener('scroll', () => {
    if (window.scrollY !== 0 || window.scrollX !== 0) {
      window.scrollTo(0, 0);
    }
  }, { passive: true });


  var SF_FONT_STACK = `-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Helvetica Neue", sans-serif`;

  function ensureSfFontLoaded() {
    if (!document.getElementById('font-sf-pro')) {
      const link = document.createElement('link');
      link.id = 'font-sf-pro';
      link.rel = 'stylesheet';
      link.href = 'https://fonts.cdnfonts.com/css/sf-pro-display';
      document.head.appendChild(link);
    }
  }

  function ensureInterFontLoaded() {
    if (!document.getElementById('font-inter')) {
      const link = document.createElement('link');
      link.id = 'font-inter';
      link.rel = 'stylesheet';
      link.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@300..700&display=swap';
      document.head.appendChild(link);
    }
  }

  function ensureGoogleFontLoaded() {
    if (!document.getElementById('font-google-sans')) {
      const link = document.createElement('link');
      link.id = 'font-google-sans';
      link.rel = 'stylesheet';
      link.href = 'https://fonts.googleapis.com/css2?family=Google+Sans:wght@400;500;600&family=Google+Sans+Text:wght@400;500;600&display=swap';
      document.head.appendChild(link);
    }
  }

  function applyFont(font) {
    const f = (typeof font === 'string' && font) ? font : (localStorage.getItem('riff_font') || 'inter');
    if (typeof state !== 'undefined' && state) {
      state.riffFont = f;
    }
    let stack = '"Inter", system-ui, -apple-system, "Segoe UI", sans-serif';
    if (f === 'google') {
      ensureGoogleFontLoaded();
      stack = "'Google Sans', 'Google Sans Text', 'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif";
    } else if (f === 'sf') {
      ensureSfFontLoaded();
      stack = SF_FONT_STACK;
    } else if (f === 'system') {
      stack = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    } else {
      ensureInterFontLoaded();
    }
    document.documentElement.style.setProperty('--font-ui', stack);
    document.documentElement.style.setProperty('--font-family', stack);
    const normF = (f === 'google' || f === 'sf' || f === 'system') ? f : 'inter';
    if (typeof window.syncInterfaceFontDropdownUI === 'function') {
      window.syncInterfaceFontDropdownUI(normF);
    }
    const fontOptGoogle = document.getElementById('font-opt-google');
    const fontOptSf = document.getElementById('font-opt-sf');
    const fontOptSystem = document.getElementById('font-opt-system');
    const fontOptInter = document.getElementById('font-opt-inter');
    if (fontOptGoogle) fontOptGoogle.classList.toggle('active', normF === 'google');
    if (fontOptSf) fontOptSf.classList.toggle('active', normF === 'sf');
    if (fontOptSystem) fontOptSystem.classList.toggle('active', normF === 'system');
    if (fontOptInter) fontOptInter.classList.toggle('active', normF === 'inter');
  }

  Object.assign(state, {
    selectedTracks: new Map(),
    lastClickedTrackRow: null,
    platform: localStorage.getItem('riff_platform') || 'ytmusic',
    currentView: 'discover',
    previousView: 'discover',
    currentPlaylistId: null,
    currentArtistData: null,
    searchQuery: '',
    searchResults: [],
    queue: [],
    queueIndex: -1,
    queueHistory: [],
    recentShuffledIds: [],
    recentShuffledArtists: [],
    _shuffleOrder: [],
    _shuffleOrderPos: -1,
    currentTrack: null,
    currentTrackContext: null,
    currentTrackIndexInContext: -1,
    isPlaying: false,
    toolsReady: false,
    isMuted: localStorage.getItem('riff_muted') === '1',
    volume: savedVolume,
    isRepeat: localStorage.getItem('riff_repeat') === '1',
    isShuffle: localStorage.getItem('riff_shuffle') === '1',
    isAutoRemix: false,
    myWaveActive: false,
    isRadioQueue: false,
    _waveReplenishBusy: false,
    vibeTracks: (Array.isArray(state.vibeTracks) && state.vibeTracks.length > 0) ? state.vibeTracks : [],
    _isNaturalEnding: false,
    _skipRecordedFor: null,
    isRightPanelOpen: localStorage.getItem('riff_right_panel_hidden') !== '1',
    lyricsMode: 'word',
    uiScale: savedScale,
    activePresetId: soundPersistenceEnabled ? (localStorage.getItem('riff_active_preset') || 'p_default') : 'p_default',
    themeMode: ['light', 'dark', 'auto'].includes(localStorage.getItem('riff_theme_mode')) ? localStorage.getItem('riff_theme_mode') : 'dark',
    paletteStyle: localStorage.getItem('riff_palette_style') || 'classic',
    meshBrightness: parseInt(localStorage.getItem('riff_mesh_brightness') || '100', 10),
    themeAccent: localStorage.getItem('riff_theme_accent') || '#5247d1',
    themeIntensity: parseInt(localStorage.getItem('riff_theme_intensity') || '85', 10),
    themeBrightness: parseInt(localStorage.getItem('riff_theme_brightness') || '20', 10),
    monoBrightness: parseInt(localStorage.getItem('riff_theme_mono_brightness') || '100', 10),
    trEnabled: localStorage.getItem('riff_tr_enabled') === 'true',
    trLang: localStorage.getItem('riff_tr_lang') || 'en',
    lyricsTranslationLang: localStorage.getItem('riff_tr_lang') || 'en',
    trAuto: localStorage.getItem('riff_tr_auto') === 'true',
    trActive: false,
    currentTranslations: null,
    isTvKaraokeOpen: false,
    tvkFg: '#ffffff',
                          audioSettings: savedSound.audioSettings,
                          hqEnabled: savedSound.hqEnabled,
                          hqSettings: savedSound.hqSettings,
                          vfx: { ...defaultVfx, ...safeJson('devsize_vfx', {}), bassPulse: false, particles: false, soundwaveRings: false, borderGlow: false, backdropBlur: false, crt: false, grain: false, lyricsSpotlight: false },
                          favorites: safeArray('devsize_favorites'),
                          history: safeArray('devsize_history'),
                          playlists: safeArray('devsize_playlists'),
                          customPresets: normalizedCustomPresets,
                          localTracks: (safeArray('riff_local_tracks').length > 0 ? safeArray('riff_local_tracks') : safeArray('devsize_local_tracks')).filter(t => {
                            const b = safeJson('riff_removed_local_paths', []);
                            const p = String(t?.path || t?.filePath || t?.url || '');
                            const id = String(t?.id || '');
                            return (!p || !b.includes(p)) && (!id || !b.includes(id));
                          }),
                          localFiles: (safeArray('riff_local_files').length > 0 ? safeArray('riff_local_files') : safeArray('devsize_local_files')).filter(t => {
                            const b = safeJson('riff_removed_local_paths', []);
                            const p = String(t?.path || t?.filePath || t?.url || '');
                            const id = String(t?.id || '');
                            return (!p || !b.includes(p)) && (!id || !b.includes(id));
                          }),
                          syncedLyrics: [],
                          glitchTimes: [],
                          lastGlitchedIndex: -1,
                          isGlitching: false,
                          isWindowVisible: true,
                          loadToken: 0,
                          isLoadingLyrics: false,
                          lyricsLoaded: false,
                          audioDurationStale: false,
                          currentAbortController: null,
                          presetToRenameId: null,
                          serverPort: 38472,
                          discordRpcEnabled: (typeof state !== 'undefined' && state.discordRpcEnabled !== undefined) ? state.discordRpcEnabled : safeJson('riff_discord_rpc', safeJson('devsize_discord_rpc', true)),
                          lastBroadcastStateKey: null,
                          syncTimeout: null,
                          scrubberDragTargetTime: undefined,
                          riffFont: localStorage.getItem('riff_font') || 'inter'
  });


  if (el.nativeAudio) el.nativeAudio.preload = 'auto';

  if (el.viewSettings) {
    document.body.appendChild(el.viewSettings);
    const sv = el.viewSettings.querySelector('.settings-view');
    if (sv && !document.getElementById('btn-close-settings-modal')) {
      const closeWrap = document.createElement('button');
      closeWrap.type = 'button';
      closeWrap.id = 'btn-close-settings-modal';
      closeWrap.className = 'settings-modal-close-btn';
      closeWrap.setAttribute('data-tooltip', 'Close Settings (Esc)');
      closeWrap.setAttribute('aria-label', 'Close Settings');
      closeWrap.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
      closeWrap.addEventListener('click', () => closeSettingsModal());
      sv.appendChild(closeWrap);
    }
    el.viewSettings.addEventListener('mousedown', (e) => {
      if (e.target === el.viewSettings) closeSettingsModal();
    });
  }



  var savedFontScale = localStorage.getItem('riff_font_scale') || '100';
  var fontVal = parseInt(savedFontScale, 10) || 100;
  if (el.sliderFontScale) el.sliderFontScale.value = fontVal.toString();
  if (el.valFontScale) el.valFontScale.textContent = `${fontVal}%`;
  document.documentElement.style.setProperty('--font-scale', ((fontVal / 100) * 0.95 * 1.25).toString());

  var savedRadius = localStorage.getItem('riff_corner_radius') || '16';
  if (el.sliderCornerRadius) el.sliderCornerRadius.value = savedRadius;
  if (el.valCornerRadius) el.valCornerRadius.textContent = savedRadius === '16' ? 'Default' : `${savedRadius}px`;
  document.documentElement.style.setProperty('--md-shape-corner-l', `${savedRadius}px`);
  document.documentElement.style.setProperty('--md-shape-corner-m', `${Math.max(0, parseInt(savedRadius) - 4)}px`);

  const SETTINGS_SEG_PRESETS = {
    'slider-font-weight': { step: 100, unit: '', keepStep: true },
    'settings-slider-scale': { step: 5, unit: '%' },
    'slider-font-scale': { step: 5, unit: '%' },
    'slider-corner-radius': { step: 4, unit: 'px' },
    'slider-ui-alpha': { step: 5, unit: '%' },
    'slider-panel-blur': { step: 4, unit: 'px' },
    'slider-bar-viz-opacity': { step: 5, unit: '%' },
    'slider-bar-viz-sens': { step: 10, unit: '%' },
    'slider-bar-viz-smooth': { step: 5, unit: '%' },
    'slider-tvk-vis-opacity-setting': { step: 5, unit: '%' },
    'slider-tvk-bg-blur-setting': { step: 4, unit: 'px' },
    'slider-viz-smooth': { step: 5, unit: '%' },
    'slider-viz-sens': { step: 10, unit: '%' },
    'slider-theme-intensity': { step: 5, unit: '%' },
    'slider-theme-brightness': { step: 5, unit: '%' },
    'slider-theme-mono-brightness': { step: 5, unit: '%' },
    'slider-mesh-brightness': { step: 5, unit: '%' },
    'slider-cover-bg-brightness': { step: 5, unit: '%' },
    'slider-cover-bg-blur': { step: 1, unit: 'px' },
    'slider-bg-blur': { step: 2, unit: 'px' },
    'slider-bg-opacity': { step: 5, unit: '%' },
    'slider-banner-blur': { step: 1, unit: 'px' },
    'slider-banner-opacity': { step: 5, unit: '%' },
    'slider-banner-fade': { step: 5, unit: '%' },
    'slider-crossfade': { step: 1, unit: 's' },
    'slider-stream-timeout': { step: 1, unit: 's' },
    'slider-lyrics-speed': { step: 1, unit: 'x', displayScale: 0.1, decimals: 1 },
    'slider-lyrics-tightness': { step: 2, unit: '%' },
    'slider-track-row-height': { step: 4, unit: 'px' }
  };

  function inferRangePresets(rangeEl, hostItem) {
    const id = rangeEl.id || '';
    if (SETTINGS_SEG_PRESETS[id]) return SETTINGS_SEG_PRESETS[id];
    const min = parseFloat(rangeEl.min);
    const max = parseFloat(rangeEl.max);
    const safeMin = Number.isFinite(min) ? min : 0;
    const safeMax = Number.isFinite(max) ? max : 100;
    const span = safeMax - safeMin;
    const p1 = Math.round(safeMin + span * 0.33);
    const p2 = Math.round(safeMin + span * 0.66);
    const rawList = [safeMin, p1, p2, safeMax].filter((v, i, arr) => arr.indexOf(v) === i);
    let unit = '';
    const valEl = hostItem ? hostItem.querySelector('.setting-value, .setting-val') : null;
    if (valEl && valEl.textContent) {
      const m = valEl.textContent.trim().match(/(%|px|ms|s|x|°)$/);
      if (m) unit = m[1];
    }
    return { presets: rawList, unit };
  }

  function upgradeSettingsRangeSlider(rangeEl) {
    if (!rangeEl || rangeEl._segUpgraded) return;
    if (rangeEl.id === 'slider-theme-hue' || rangeEl.classList.contains('theme-hue-slider')) return;
    if (rangeEl.closest('.hue-seg')) return;
    const hostItem = rangeEl.closest('.setting-subitem') || rangeEl.closest('.setting-item');
    if (!hostItem) return;

    rangeEl._segUpgraded = true;
    const cfg = inferRangePresets(rangeEl, hostItem);
    const displayScale = cfg.displayScale || 1;
    const decimals = cfg.decimals || 0;
    const unit = cfg.unit || '';
    const minVal = Number.isFinite(parseFloat(rangeEl.min)) ? parseFloat(rangeEl.min) : 0;
    const maxVal = Number.isFinite(parseFloat(rangeEl.max)) ? parseFloat(rangeEl.max) : 100;
    const origStep = Number.isFinite(parseFloat(rangeEl.step)) && parseFloat(rangeEl.step) > 0 ? parseFloat(rangeEl.step) : 1;

    if (!cfg.keepStep && origStep > 1) {
      rangeEl.step = '1';
    }

    rangeEl.classList.add('sl-done', 'seg-range-hidden');
    const slParent = rangeEl.parentElement;
    if (slParent && slParent.classList.contains('sl') && !slParent.classList.contains('hue-seg')) {
      slParent.classList.add('seg-range-hidden');
    }
    hostItem.classList.add('has-seg-control');
    if (hostItem.querySelector('.btn-outline-pill, .btn-pill-primary, .setting-hint, .setting-desc')) {
      hostItem.classList.add('has-stepper-stack');
    }
    hostItem.querySelectorAll('.setting-hints, .slider-ticks').forEach((node) => {
      if ((node.closest('.setting-subitem') || node.closest('.setting-item')) === hostItem) {
        node.classList.add('seg-range-hidden');
      }
    });

    const formatDisplay = (raw) => {
      const scaled = raw * displayScale;
      if (decimals > 0) return scaled.toFixed(decimals);
      return String(Math.round(scaled));
    };

    const wrap = document.createElement('div');
    wrap.className = 'setting-seg-wrap';
    wrap.dataset.forSlider = rangeEl.id || '';

    const track = document.createElement('div');
    track.className = 'setting-seg-track';
    track.setAttribute('role', 'radiogroup');
    track.style.setProperty('--seg-count', String(cfg.presets.length));

    const indicator = document.createElement('div');
    indicator.className = 'setting-seg-indicator no-anim';
    track.appendChild(indicator);

    const buttons = cfg.presets.map((presetVal, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'setting-seg-btn';
      btn.dataset.segVal = String(presetVal);
      btn.dataset.segIdx = String(idx);
      btn.textContent = `${formatDisplay(presetVal)}${unit}`;
      track.appendChild(btn);
      return btn;
    });

    const customWrap = document.createElement('label');
    customWrap.className = unit ? 'setting-seg-custom' : 'setting-seg-custom no-unit';

    const customInput = document.createElement('input');
    customInput.type = 'text';
    customInput.inputMode = decimals > 0 ? 'decimal' : 'numeric';
    customInput.autocomplete = 'off';
    customInput.spellcheck = false;
    customInput.className = 'setting-seg-input';
    customInput.setAttribute('aria-label', 'Custom value');
    customWrap.appendChild(customInput);

    if (unit) {
      const unitSpan = document.createElement('span');
      unitSpan.className = 'setting-seg-unit';
      unitSpan.textContent = unit;
      customWrap.appendChild(unitSpan);
    }

    wrap.appendChild(track);
    wrap.appendChild(customWrap);
    hostItem.appendChild(wrap);

    const valueDesc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    const getRawValue = () => {
      const raw = parseFloat(valueDesc && valueDesc.get ? valueDesc.get.call(rangeEl) : rangeEl.value);
      return Number.isFinite(raw) ? raw : minVal;
    };
    const setRawNative = (v) => {
      if (valueDesc && valueDesc.set) {
        valueDesc.set.call(rangeEl, String(v));
      } else {
        rangeEl.value = String(v);
      }
    };

    let internalSync = false;

    const syncUI = (rawVal, updateInputText) => {
      const num = Number.isFinite(rawVal) ? rawVal : getRawValue();
      const matchIdx = cfg.presets.findIndex((p) => Math.abs(p - num) < 0.001);
      if (matchIdx >= 0) {
        track.classList.remove('is-custom');
        track.style.setProperty('--seg-idx', String(matchIdx));
        customWrap.classList.remove('is-custom-active');
        buttons.forEach((b, i) => {
          const active = i === matchIdx;
          b.classList.toggle('active', active);
          b.setAttribute('aria-checked', active ? 'true' : 'false');
        });
      } else {
        track.classList.add('is-custom');
        customWrap.classList.add('is-custom-active');
        buttons.forEach((b) => {
          b.classList.remove('active');
          b.setAttribute('aria-checked', 'false');
        });
      }
      if (updateInputText) {
        customInput.value = formatDisplay(num);
      }
    };

    const syncFromRange = (updateInputText) => {
      if (internalSync) return;
      syncUI(getRawValue(), updateInputText);
    };

    const applyValue = (rawVal, updateInputText) => {
      let clamped = Math.min(maxVal, Math.max(minVal, rawVal));
      if (cfg.keepStep && origStep > 1) {
        clamped = Math.min(maxVal, Math.max(minVal, Math.round(clamped / origStep) * origStep));
      } else if (decimals === 0) {
        clamped = Math.round(clamped);
      } else {
        clamped = Math.round(clamped);
      }
      internalSync = true;
      setRawNative(clamped);
      syncUI(clamped, updateInputText);
      internalSync = false;
      rangeEl.dispatchEvent(new Event('input', { bubbles: true }));
      rangeEl.dispatchEvent(new Event('change', { bubbles: true }));
    };

    if (valueDesc && valueDesc.get && valueDesc.set && !rangeEl._segValueHooked) {
      rangeEl._segValueHooked = true;
      Object.defineProperty(rangeEl, 'value', {
        configurable: true,
        enumerable: true,
        get() {
          return valueDesc.get.call(this);
        },
        set(v) {
          valueDesc.set.call(this, v);
          syncFromRange(document.activeElement !== customInput);
        }
      });
    }

    buttons.forEach((btn, idx) => {
      btn.addEventListener('click', () => {
        applyValue(cfg.presets[idx], true);
      });
    });

    customInput.addEventListener('focus', () => {
      customInput.select();
    });

    customInput.addEventListener('input', () => {
      const cleaned = customInput.value.replace(',', '.').replace(/[^0-9.\-]/g, '');
      const parsed = parseFloat(cleaned);
      if (!Number.isFinite(parsed)) return;
      const rawCandidate = parsed / displayScale;
      if (rawCandidate >= minVal && rawCandidate <= maxVal) {
        applyValue(rawCandidate, false);
      }
    });

    const commitFromInput = () => {
      const cleaned = customInput.value.replace(',', '.').replace(/[^0-9.\-]/g, '');
      const parsed = parseFloat(cleaned);
      if (!Number.isFinite(parsed)) {
        syncFromRange(true);
        return;
      }
      applyValue(parsed / displayScale, true);
    };

    customInput.addEventListener('change', commitFromInput);
    customInput.addEventListener('blur', commitFromInput);
    customInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitFromInput();
        customInput.blur();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        syncFromRange(true);
        customInput.blur();
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const delta = (e.key === 'ArrowUp' ? 1 : -1) * (cfg.keepStep ? origStep : 1);
        applyValue(getRawValue() + delta, true);
      }
    });

    rangeEl.addEventListener('input', () => syncFromRange(document.activeElement !== customInput));
    rangeEl.addEventListener('change', () => syncFromRange(document.activeElement !== customInput));

    syncFromRange(true);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        indicator.classList.remove('no-anim');
      });
    });
  }

  function resolveStepperConfig(rangeEl, hostItem) {
    const id = rangeEl.id || '';
    if (SETTINGS_SEG_PRESETS[id]) return SETTINGS_SEG_PRESETS[id];
    const attrStep = parseFloat(rangeEl.step);
    const step = Number.isFinite(attrStep) && attrStep > 0 ? attrStep : 1;
    let unit = '';
    const valEl = hostItem ? hostItem.querySelector('.setting-value, .setting-val') : null;
    if (valEl && valEl.textContent) {
      const m = valEl.textContent.trim().match(/(%|px|ms|s|x|°)$/);
      if (m) unit = m[1];
    }
    return { step, unit };
  }

  function upgradeSettingsStepper(rangeEl) {
    if (!rangeEl || rangeEl._stepperUpgraded) return;
    if (rangeEl.id === 'slider-theme-hue' || rangeEl.classList.contains('theme-hue-slider')) return;
    if (rangeEl.closest('.hue-seg')) return;
    const hostItem = rangeEl.closest('.setting-subitem') || rangeEl.closest('.setting-item');
    if (!hostItem) return;

    rangeEl._stepperUpgraded = true;
    rangeEl._segUpgraded = true;
    const cfg = resolveStepperConfig(rangeEl, hostItem);
    const displayScale = cfg.displayScale || 1;
    const decimals = cfg.decimals || 0;
    const unit = cfg.unit || '';
    const minVal = Number.isFinite(parseFloat(rangeEl.min)) ? parseFloat(rangeEl.min) : 0;
    const maxVal = Number.isFinite(parseFloat(rangeEl.max)) ? parseFloat(rangeEl.max) : 100;
    const attrStep = Number.isFinite(parseFloat(rangeEl.step)) && parseFloat(rangeEl.step) > 0 ? parseFloat(rangeEl.step) : 1;
    const stepDelta = Number.isFinite(cfg.step) && cfg.step > 0 ? cfg.step : attrStep;

    if (!cfg.keepStep && attrStep > 1) {
      rangeEl.step = '1';
    }

    rangeEl.classList.add('sl-done', 'seg-range-hidden');
    const slParent = rangeEl.parentElement;
    if (slParent && slParent.classList.contains('sl') && !slParent.classList.contains('hue-seg')) {
      slParent.classList.add('seg-range-hidden');
    }
    hostItem.classList.add('has-seg-control');
    if (hostItem.querySelector('.btn-outline-pill, .btn-pill-primary, .setting-hint, .setting-desc')) {
      hostItem.classList.add('has-stepper-stack');
    }
    hostItem.querySelectorAll('.setting-hints, .slider-ticks').forEach((node) => {
      if ((node.closest('.setting-subitem') || node.closest('.setting-item')) === hostItem) {
        node.classList.add('seg-range-hidden');
      }
    });
    hostItem.querySelectorAll(':scope > .setting-seg-wrap, :scope > .setting-stepper').forEach((old) => old.remove());

    const formatDisplay = (raw) => {
      const scaled = raw * displayScale;
      if (decimals > 0) return scaled.toFixed(decimals);
      return String(Math.round(scaled));
    };

    const stepper = document.createElement('div');
    stepper.className = 'setting-stepper';
    stepper.dataset.forSlider = rangeEl.id || '';

    const decBtn = document.createElement('button');
    decBtn.type = 'button';
    decBtn.className = 'setting-stepper-btn';
    decBtn.setAttribute('aria-label', 'Decrease');
    decBtn.textContent = '\u2212';

    const valLabel = document.createElement('label');
    valLabel.className = 'setting-stepper-val';

    const valInput = document.createElement('input');
    valInput.type = 'text';
    valInput.inputMode = decimals > 0 ? 'decimal' : 'numeric';
    valInput.autocomplete = 'off';
    valInput.spellcheck = false;
    valInput.className = 'setting-stepper-input';
    valInput.setAttribute('aria-label', 'Value');
    valLabel.appendChild(valInput);

    if (unit) {
      const unitSpan = document.createElement('span');
      unitSpan.className = 'setting-stepper-unit';
      unitSpan.textContent = unit;
      valLabel.appendChild(unitSpan);
    }

    const incBtn = document.createElement('button');
    incBtn.type = 'button';
    incBtn.className = 'setting-stepper-btn';
    incBtn.setAttribute('aria-label', 'Increase');
    incBtn.textContent = '+';

    stepper.appendChild(decBtn);
    stepper.appendChild(valLabel);
    stepper.appendChild(incBtn);
    hostItem.appendChild(stepper);

    const valueDesc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    const getRawValue = () => {
      const raw = parseFloat(valueDesc && valueDesc.get ? valueDesc.get.call(rangeEl) : rangeEl.value);
      return Number.isFinite(raw) ? raw : minVal;
    };
    const setRawNative = (v) => {
      if (valueDesc && valueDesc.set) {
        valueDesc.set.call(rangeEl, String(v));
      } else {
        rangeEl.value = String(v);
      }
    };

    const resizeInput = (text) => {
      const len = Math.max(1, Math.min(5, String(text || '').length));
      valInput.style.width = `${len + 0.35}ch`;
    };

    let internalSync = false;

    const syncUI = (rawVal, updateInputText) => {
      const num = Number.isFinite(rawVal) ? rawVal : getRawValue();
      decBtn.disabled = num <= minVal + 0.0001;
      incBtn.disabled = num >= maxVal - 0.0001;
      if (updateInputText) {
        const formatted = formatDisplay(num);
        valInput.value = formatted;
        resizeInput(formatted);
      }
    };

    const syncFromRange = (updateInputText) => {
      if (internalSync) return;
      syncUI(getRawValue(), updateInputText);
    };

    const applyValue = (rawVal, updateInputText) => {
      let clamped = Math.min(maxVal, Math.max(minVal, rawVal));
      if (cfg.keepStep && attrStep > 1) {
        clamped = Math.min(maxVal, Math.max(minVal, Math.round(clamped / attrStep) * attrStep));
      } else {
        clamped = Math.round(clamped);
      }
      internalSync = true;
      setRawNative(clamped);
      syncUI(clamped, updateInputText);
      internalSync = false;
      rangeEl.dispatchEvent(new Event('input', { bubbles: true }));
      rangeEl.dispatchEvent(new Event('change', { bubbles: true }));
    };

    if (valueDesc && valueDesc.get && valueDesc.set && !rangeEl._segValueHooked) {
      rangeEl._segValueHooked = true;
      Object.defineProperty(rangeEl, 'value', {
        configurable: true,
        enumerable: true,
        get() {
          return valueDesc.get.call(this);
        },
        set(v) {
          valueDesc.set.call(this, v);
          syncFromRange(document.activeElement !== valInput);
        }
      });
    }

    decBtn.addEventListener('click', () => {
      applyValue(getRawValue() - stepDelta, true);
    });

    incBtn.addEventListener('click', () => {
      applyValue(getRawValue() + stepDelta, true);
    });

    valInput.addEventListener('focus', () => {
      valInput.select();
    });

    valInput.addEventListener('input', () => {
      resizeInput(valInput.value);
      const cleaned = valInput.value.replace(',', '.').replace(/[^0-9.\-]/g, '');
      const parsed = parseFloat(cleaned);
      if (!Number.isFinite(parsed)) return;
      const rawCandidate = parsed / displayScale;
      if (rawCandidate >= minVal && rawCandidate <= maxVal) {
        applyValue(rawCandidate, false);
      }
    });

    const commitFromInput = () => {
      const cleaned = valInput.value.replace(',', '.').replace(/[^0-9.\-]/g, '');
      const parsed = parseFloat(cleaned);
      if (!Number.isFinite(parsed)) {
        syncFromRange(true);
        return;
      }
      applyValue(parsed / displayScale, true);
    };

    valInput.addEventListener('change', commitFromInput);
    valInput.addEventListener('blur', commitFromInput);
    valInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitFromInput();
        valInput.blur();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        syncFromRange(true);
        valInput.blur();
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const delta = (e.key === 'ArrowUp' ? 1 : -1) * stepDelta;
        applyValue(getRawValue() + delta, true);
      }
    });

    rangeEl.addEventListener('input', () => syncFromRange(document.activeElement !== valInput));
    rangeEl.addEventListener('change', () => syncFromRange(document.activeElement !== valInput));

    syncFromRange(true);
  }

  function hideLeftoverRangeArtifacts(scopeRoot) {
    const root = scopeRoot || document.getElementById('view-settings');
    if (!root) return;
    const hosts = [];
    if (root.matches && root.matches('.has-seg-control')) hosts.push(root);
    if (root.querySelectorAll) {
      root.querySelectorAll('.has-seg-control').forEach((h) => hosts.push(h));
    }
    hosts.forEach((host) => {
      Array.from(host.children).forEach((child) => {
        if (!child || !child.matches) return;
        if (child.matches('input[type="range"], .pill-range, .sl:not(.hue-seg), .setting-hints, .slider-ticks')) {
          child.classList.add('seg-range-hidden');
        }
      });
    });
  }

  function initSettingsSegmentedControls(scopeRoot) {
    const root = scopeRoot || document.getElementById('view-settings');
    if (!root) return;
    root.querySelectorAll('input[type="range"]').forEach((rangeEl) => {
      upgradeSettingsStepper(rangeEl);
    });
    hideLeftoverRangeArtifacts(root);
  }
  window.initSettingsSegmentedControls = initSettingsSegmentedControls;

  initSettingsSegmentedControls();
  setTimeout(() => initSettingsSegmentedControls(), 0);
  setTimeout(() => initSettingsSegmentedControls(), 350);
  setTimeout(() => initSettingsSegmentedControls(), 900);

  const settingsViewNode = document.getElementById('view-settings');
  if (settingsViewNode && !settingsViewNode._segObserver) {
    const segObserver = new MutationObserver((mutations) => {
      let needsArtifactSweep = false;
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (!node || node.nodeType !== 1) continue;
          if (node.matches && node.matches('input[type="range"]')) {
            upgradeSettingsStepper(node);
            needsArtifactSweep = true;
          } else if (node.matches && node.matches('.sl:not(.hue-seg), .slider-ticks, .setting-hints')) {
            needsArtifactSweep = true;
          } else if (node.querySelectorAll) {
            const ranges = node.querySelectorAll('input[type="range"]');
            if (ranges.length) {
              ranges.forEach((r) => upgradeSettingsStepper(r));
              needsArtifactSweep = true;
            }
          }
        }
      }
      if (needsArtifactSweep) hideLeftoverRangeArtifacts(settingsViewNode);
    });
    segObserver.observe(settingsViewNode, { childList: true, subtree: true });
    settingsViewNode._segObserver = segObserver;
  }

  function isLyricsFullscreenOnly() {
    return localStorage.getItem('riff_lyrics_fullscreen_only') !== '0';
  }
  window.isLyricsFullscreenOnly = isLyricsFullscreenOnly;
  document.body.classList.toggle('lyrics-fullscreen-only', isLyricsFullscreenOnly());

  if (typeof window.syncAnimationPreferences === 'function') {
    window.syncAnimationPreferences();
  } else {
    applyReducedMotionSetting();
  }

  const isWinPlatform = (typeof process !== 'undefined' && process && process.platform === 'win32') ||
    (window.electronAPI && window.electronAPI.platform === 'win32') ||
    (typeof navigator !== 'undefined' && typeof navigator.platform === 'string' && navigator.platform.includes('Win'));
  document.documentElement.classList.toggle('platform-win32', Boolean(isWinPlatform));
  document.body.classList.toggle('platform-win32', Boolean(isWinPlatform));

  document.body.classList.remove('hide-titlebar', 'titlebar-reveal');
  if (window.electronAPI && window.electronAPI.platform === 'darwin' && window.electronAPI.setWindowButtonsVisible) {
    window.electronAPI.setWindowButtonsVisible(true);
  }
  document.body.classList.toggle('keep-bar-timestamps', !getAdv('autohide_timestamps', true));
  document.body.classList.toggle('classic-sidebar', !!getAdv('classic_sidebar', false));
  document.body.classList.toggle('classic-track-rows', localStorage.getItem('riff_classic_track_rows') === '1');
  document.body.classList.toggle('hide-sp-table-cols', localStorage.getItem('riff_sp_table_cols') === '0');
  document.body.classList.toggle('show-source-logo', localStorage.getItem('riff_show_source_logo') === '1');
  document.body.classList.toggle('art-font-on', localStorage.getItem('riff_art_font') !== '0');
  var npAlignInit = localStorage.getItem('riff_np_align') || 'left';
  document.body.classList.toggle('np-align-left', npAlignInit === 'left');
  document.body.classList.toggle('np-align-center', npAlignInit === 'center');
  document.body.classList.toggle('track-rows-compact', localStorage.getItem('riff_track_row_style') === 'compact');

  const applyShowScrollbarsState = (enabled) => {
    const isOn = Boolean(enabled);
    document.documentElement.classList.toggle('show-scrollbars', isOn);
    document.documentElement.classList.toggle('hide-scrollbars', !isOn);
    document.body.classList.toggle('show-scrollbars', isOn);
    document.body.classList.toggle('hide-scrollbars', !isOn);
    const btnShowScrollbars = document.getElementById('btn-show-scrollbars');
    if (btnShowScrollbars) {
      btnShowScrollbars.classList.toggle('active', isOn);
      btnShowScrollbars.setAttribute('aria-pressed', isOn ? 'true' : 'false');
    }
    const toggle = document.getElementById('toggle-show-scrollbars');
    if (toggle) {
      if (toggle.type === 'checkbox') {
        toggle.checked = isOn;
      } else {
        toggle.classList.toggle('active', isOn);
        toggle.setAttribute('aria-pressed', isOn ? 'true' : 'false');
      }
    }
  };
  window.applyShowScrollbarsState = applyShowScrollbarsState;
  applyShowScrollbarsState(localStorage.getItem('riff_show_scrollbars') === '1');

  (function initShowScrollbarsToggle() {
    const isOn = localStorage.getItem('riff_show_scrollbars') === '1';
    applyShowScrollbarsState(isOn);
    const btnShowScrollbars = document.getElementById('btn-show-scrollbars');
    if (btnShowScrollbars && !btnShowScrollbars._scrollbarsBound) {
      btnShowScrollbars._scrollbarsBound = true;
      btnShowScrollbars.addEventListener('click', () => {
        const next = !document.documentElement.classList.contains('show-scrollbars');
        localStorage.setItem('riff_show_scrollbars', next ? '1' : '0');
        applyShowScrollbarsState(next);
      });
    }
    const toggle = document.getElementById('toggle-show-scrollbars');
    if (toggle && !toggle._scrollbarsBound) {
      toggle._scrollbarsBound = true;
      if (toggle.type === 'checkbox') {
        toggle.addEventListener('change', () => {
          const enabled = Boolean(toggle.checked);
          localStorage.setItem('riff_show_scrollbars', enabled ? '1' : '0');
          applyShowScrollbarsState(enabled);
        });
      } else {
        toggle.addEventListener('click', () => {
          const enabled = !document.documentElement.classList.contains('show-scrollbars');
          localStorage.setItem('riff_show_scrollbars', enabled ? '1' : '0');
          applyShowScrollbarsState(enabled);
        });
      }
    }
  })();

  (function initUnifiedDropdownController() {
    const parentSelector = '.settings-card, .settings-row, .setting-item, .setting-row, .setting-collapse, .settings-group-collapse, .m3-group, .settings-section, .tvk-row, .hq-control-group';
    const closeTokens = new WeakMap();
    const closeTimers = new WeakMap();
    const openState = new WeakMap();
    const marqueeTimers = new WeakMap();
    const observedMenus = new WeakSet();
    const observedDrops = new WeakSet();

    const prefersReducedMotion = () => {
      if (document.body && (document.body.classList.contains('disable-animations') || document.body.classList.contains('perf') || document.body.classList.contains('force-reduced-motion'))) {
        return true;
      }
      return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    };

    const getMenuForDropdown = (dd) => {
      if (!dd) return null;
      if (dd.matches('.m3-dropdown-menu, .sp-chart-country-menu')) return dd;
      return dd.querySelector(':scope > .m3-dropdown-menu, :scope > .sp-chart-country-menu');
    };

    const getDropdownForMenu = (menu) => {
      if (!menu) return null;
      return menu.closest('.m3-dropdown, .sp-chart-country-wrap') || menu;
    };

    const syncDropdownElevation = () => {
      const prev = document.querySelectorAll('.dropdown-parent-open, .is-dropdown-open');
      for (let i = 0; i < prev.length; i++) {
        prev[i].classList.remove('dropdown-parent-open', 'is-dropdown-open');
      }
      const activeNodes = document.querySelectorAll('.m3-dropdown.open, .m3-dropdown.is-closing, .sp-chart-country-wrap.open, .sp-chart-country-wrap.is-closing, .m3-dropdown-menu.open, .m3-dropdown-menu.visible, .m3-dropdown-menu.is-closing');
      for (let i = 0; i < activeNodes.length; i++) {
        let cur = activeNodes[i].parentElement;
        while (cur && cur !== document.body) {
          if (cur.matches && cur.matches(parentSelector)) {
            cur.classList.add('dropdown-parent-open', 'is-dropdown-open');
          }
          cur = cur.parentElement;
        }
      }
    };

    const ensureOptionMarqueeNodes = (opt) => {
      if (!opt || !opt.matches || !opt.matches('.m3-dropdown-option')) return null;
      const existingClip = opt.querySelector('.riff-dd-opt-clip');
      if (existingClip) {
        const existingText = existingClip.querySelector('.riff-dd-opt-text');
        if (existingText) return { clipEl: existingClip, textEl: existingText };
      }
      const langName = opt.querySelector('.riff-lang-name');
      if (langName) {
        let inner = langName.querySelector('.riff-dd-opt-text');
        if (!inner) {
          const text = langName.textContent || '';
          langName.textContent = '';
          inner = document.createElement('span');
          inner.className = 'riff-dd-opt-text';
          inner.textContent = text;
          langName.appendChild(inner);
        }
        langName.classList.add('riff-dd-opt-clip');
        return { clipEl: langName, textEl: inner };
      }
      const fontRow = opt.querySelector('.font-dd-option-row');
      if (fontRow) {
        const labelSpan = fontRow.querySelector('span:last-child');
        if (labelSpan && !labelSpan.classList.contains('font-dd-option-icon')) {
          let inner = labelSpan.querySelector('.riff-dd-opt-text');
          if (!inner) {
            const text = labelSpan.textContent || '';
            labelSpan.textContent = '';
            inner = document.createElement('span');
            inner.className = 'riff-dd-opt-text';
            inner.textContent = text;
            labelSpan.appendChild(inner);
          }
          labelSpan.classList.add('riff-dd-opt-clip');
          return { clipEl: labelSpan, textEl: inner };
        }
      }
      if (opt.querySelector('.opt-col')) return null;
      const textOnlyNodes = [];
      let hasElementChild = false;
      for (let i = 0; i < opt.childNodes.length; i++) {
        const n = opt.childNodes[i];
        if (n.nodeType === 3) {
          if (n.nodeValue && n.nodeValue.trim()) textOnlyNodes.push(n);
        } else if (n.nodeType === 1) {
          hasElementChild = true;
        }
      }
      if (!hasElementChild && textOnlyNodes.length > 0) {
        const fullText = opt.textContent || '';
        const clip = document.createElement('span');
        clip.className = 'riff-dd-opt-clip';
        const inner = document.createElement('span');
        inner.className = 'riff-dd-opt-text';
        inner.textContent = fullText;
        clip.appendChild(inner);
        opt.textContent = '';
        opt.appendChild(clip);
        return { clipEl: clip, textEl: inner };
      }
      return null;
    };

    const refreshOptionOverflows = (menu) => {
      if (!menu) return;
      const opts = menu.querySelectorAll('.m3-dropdown-option');
      for (let i = 0; i < opts.length; i++) {
        const opt = opts[i];
        const parts = ensureOptionMarqueeNodes(opt);
        if (!parts) continue;
        const { clipEl, textEl } = parts;
        const overflow = textEl.scrollWidth - clipEl.clientWidth;
        clipEl.classList.toggle('is-overflowing', overflow > 1);
      }
    };

    const refreshTriggerOverflow = (dd) => {
      if (!dd) return;
      const lbl = dd.querySelector('.m3-dropdown-label');
      if (!lbl) return;
      const overflow = lbl.scrollWidth - lbl.clientWidth;
      lbl.classList.toggle('is-overflowing', overflow > 1);
    };

    const refreshAllTriggerOverflows = () => {
      document.querySelectorAll('.m3-dropdown').forEach(refreshTriggerOverflow);
    };

    const updateFlipDirection = (dd, menu) => {
      if (!dd || !menu || dd === menu) return;
      const trigger = dd.querySelector(':scope > .m3-dropdown-trigger, :scope > .sp-chart-country-btn') || dd;
      const rect = trigger.getBoundingClientRect();
      const needed = Math.min(Math.max(menu.scrollHeight || 0, 120), 270) + 16;
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      const shouldFlipUp = spaceBelow < needed && spaceAbove > spaceBelow;
      dd.classList.toggle('flip-up', shouldFlipUp);
    };

    const cancelPendingClose = (dd) => {
      const nextToken = (closeTokens.get(dd) || 0) + 1;
      closeTokens.set(dd, nextToken);
      const tId = closeTimers.get(dd);
      if (tId) {
        clearTimeout(tId);
        closeTimers.delete(dd);
      }
      dd.classList.remove('is-closing');
      const menu = getMenuForDropdown(dd);
      if (menu) menu.classList.remove('is-closing');
    };

    const resetMenuMarquees = (menu) => {
      if (!menu) return;
      menu.querySelectorAll('.riff-dd-opt-clip').forEach((clip) => {
        clip.classList.remove('is-marquee-end');
        const inner = clip.querySelector('.riff-dd-opt-text');
        if (inner) {
          inner.style.transition = 'none';
          inner.style.transform = 'translate3d(0, 0, 0)';
        }
      });
    };

    const startClosing = (dd) => {
      const menu = getMenuForDropdown(dd);
      if (!menu) {
        syncDropdownElevation();
        return;
      }
      resetMenuMarquees(menu);
      const nextToken = (closeTokens.get(dd) || 0) + 1;
      closeTokens.set(dd, nextToken);
      const prevTimer = closeTimers.get(dd);
      if (prevTimer) {
        clearTimeout(prevTimer);
        closeTimers.delete(dd);
      }
      if (prefersReducedMotion()) {
        dd.classList.remove('is-closing');
        menu.classList.remove('is-closing');
        dd.classList.remove('flip-up');
        syncDropdownElevation();
        return;
      }
      dd.classList.add('is-closing');
      menu.classList.add('is-closing');
      syncDropdownElevation();

      const finish = () => {
        if (closeTokens.get(dd) !== nextToken) return;
        const activeTimer = closeTimers.get(dd);
        if (activeTimer) {
          clearTimeout(activeTimer);
          closeTimers.delete(dd);
        }
        menu.removeEventListener('transitionend', onEnd);
        dd.classList.remove('is-closing');
        menu.classList.remove('is-closing');
        if (!dd.classList.contains('open')) {
          dd.classList.remove('flip-up');
        }
        syncDropdownElevation();
        refreshTriggerOverflow(dd);
      };
      const onEnd = (ev) => {
        if (ev.target !== menu) return;
        if (ev.propertyName !== 'opacity' && ev.propertyName !== 'transform') return;
        finish();
      };
      menu.addEventListener('transitionend', onEnd);
      closeTimers.set(dd, setTimeout(finish, 190));
    };

    const handleDropdownClassChange = (node) => {
      const isMenuOnly = node.matches && node.matches('.m3-dropdown-menu, .sp-chart-country-menu');
      const dd = isMenuOnly ? getDropdownForMenu(node) : node;
      const menu = isMenuOnly ? node : getMenuForDropdown(dd);
      if (!dd) return;
      const isOpen = isMenuOnly
        ? (node.classList.contains('open') || node.classList.contains('visible') || dd.classList.contains('open'))
        : dd.classList.contains('open');
      const wasOpen = Boolean(openState.get(dd));
      if (isOpen === wasOpen) return;
      openState.set(dd, isOpen);
      if (isOpen) {
        cancelPendingClose(dd);
        if (menu) updateFlipDirection(dd, menu);
        syncDropdownElevation();
        if (menu) {
          requestAnimationFrame(() => {
            if (openState.get(dd)) refreshOptionOverflows(menu);
          });
        }
      } else {
        startClosing(dd);
      }
    };

    const startOptionMarquee = (opt) => {
      if (!opt || prefersReducedMotion()) return;
      const parts = ensureOptionMarqueeNodes(opt);
      if (!parts) return;
      const { clipEl, textEl } = parts;
      const delta = textEl.scrollWidth - clipEl.clientWidth;
      if (delta <= 1) {
        clipEl.classList.remove('is-overflowing', 'is-marquee-end');
        return;
      }
      clipEl.classList.add('is-overflowing');
      clipEl.classList.remove('is-marquee-end');
      const prevT = marqueeTimers.get(opt);
      if (prevT) {
        clearTimeout(prevT);
        marqueeTimers.delete(opt);
      }
      const dist = Math.ceil(delta + 6);
      const dur = Math.max(600, Math.min(1400, Math.round(dist * 8.5 + 320)));
      textEl.style.transition = `transform ${dur}ms cubic-bezier(0.25, 0.1, 0.25, 1)`;
      textEl.style.transform = `translate3d(-${dist}px, 0, 0)`;
      marqueeTimers.set(opt, setTimeout(() => {
        marqueeTimers.delete(opt);
        clipEl.classList.add('is-marquee-end');
      }, dur));
    };

    const stopOptionMarquee = (opt) => {
      if (!opt) return;
      const prevT = marqueeTimers.get(opt);
      if (prevT) {
        clearTimeout(prevT);
        marqueeTimers.delete(opt);
      }
      const clipEl = opt.querySelector('.riff-dd-opt-clip');
      if (!clipEl) return;
      clipEl.classList.remove('is-marquee-end');
      const textEl = clipEl.querySelector('.riff-dd-opt-text');
      if (!textEl) return;
      if (prefersReducedMotion()) {
        textEl.style.transition = 'none';
        textEl.style.transform = 'translate3d(0, 0, 0)';
        return;
      }
      textEl.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
      textEl.style.transform = 'translate3d(0, 0, 0)';
    };

    document.addEventListener('pointerover', (e) => {
      const opt = e.target && e.target.closest ? e.target.closest('.m3-dropdown-option') : null;
      if (!opt) return;
      if (e.relatedTarget && opt.contains(e.relatedTarget)) return;
      startOptionMarquee(opt);
    }, true);

    document.addEventListener('pointerout', (e) => {
      const opt = e.target && e.target.closest ? e.target.closest('.m3-dropdown-option') : null;
      if (!opt) return;
      if (e.relatedTarget && opt.contains(e.relatedTarget)) return;
      stopOptionMarquee(opt);
    }, true);

    const observeClassNode = (node) => {
      if (!node || !node.classList) return;
      if (node.matches && node.matches('.m3-dropdown, .sp-chart-country-wrap')) {
        if (observedDrops.has(node)) return;
        observedDrops.add(node);
        openState.set(node, node.classList.contains('open'));
        classObserver.observe(node, { attributes: true, attributeFilter: ['class'] });
      } else if (node.matches && node.matches('.m3-dropdown-menu, .sp-chart-country-menu')) {
        if (observedMenus.has(node)) return;
        observedMenus.add(node);
        classObserver.observe(node, { attributes: true, attributeFilter: ['class'] });
      }
    };

    const classObserver = typeof MutationObserver !== 'undefined'
      ? new MutationObserver((mutations) => {
          for (let i = 0; i < mutations.length; i++) {
            handleDropdownClassChange(mutations[i].target);
          }
        })
      : null;

    const scanDropdowns = (root) => {
      if (!classObserver || !root || !root.querySelectorAll) return;
      if (root.matches && root.matches('.m3-dropdown, .sp-chart-country-wrap, .m3-dropdown-menu, .sp-chart-country-menu')) {
        observeClassNode(root);
      }
      root.querySelectorAll('.m3-dropdown, .sp-chart-country-wrap, .m3-dropdown-menu, .sp-chart-country-menu').forEach(observeClassNode);
    };

    if (classObserver) {
      scanDropdowns(document);
      const treeObserver = new MutationObserver((mutations) => {
        for (let i = 0; i < mutations.length; i++) {
          const added = mutations[i].addedNodes;
          for (let j = 0; j < added.length; j++) {
            const n = added[j];
            if (n.nodeType === 1) scanDropdowns(n);
          }
        }
      });
      if (document.body) {
        treeObserver.observe(document.body, { childList: true, subtree: true });
      }
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.m3-dropdown.open, .sp-chart-country-wrap.open').forEach((d) => {
          d.classList.remove('open');
        });
      }
    }, true);

    window.addEventListener('resize', refreshAllTriggerOverflows, { passive: true });
    requestAnimationFrame(refreshAllTriggerOverflows);
    setTimeout(refreshAllTriggerOverflows, 400);
    window.refreshDropdownOverflows = refreshAllTriggerOverflows;
  })();

  (function initUnifiedTooltips() {
    if (window.__riffUnifiedTooltipsInit) return;
    window.__riffUnifiedTooltipsInit = true;

    let tipRoot = null;
    let tipBubble = null;
    let tipText = null;
    let activeEl = null;
    let pendingEl = null;
    let showTimer = 0;
    let hideTimer = 0;
    let rafId = 0;
    let isVisible = false;
    let lastHiddenAt = 0;
    let pointerX = 0;
    let pointerY = 0;
    let curX = 0;
    let curY = 0;
    let targetX = 0;
    let targetY = 0;
    let placement = 'top';
    const SHOW_DELAY_MS = 320;
    const INSTANT_WINDOW_MS = 180;
    const LEAVE_GRACE_MS = 120;
    const GRACE_PAD_PX = 10;

    const isReducedMotion = () => {
      if (document.body && (document.body.classList.contains('disable-animations') || document.body.classList.contains('force-reduced-motion'))) {
        return true;
      }
      return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    };

    const ensureTip = () => {
      if (tipRoot && tipRoot.isConnected) return tipRoot;
      tipRoot = document.createElement('div');
      tipRoot.id = 'riff-unified-tooltip';
      tipRoot.setAttribute('role', 'tooltip');
      tipRoot.setAttribute('aria-hidden', 'true');
      tipBubble = document.createElement('div');
      tipBubble.className = 'riff-ut-bubble';
      tipText = document.createElement('span');
      tipText.className = 'riff-ut-text';
      tipBubble.appendChild(tipText);
      tipRoot.appendChild(tipBubble);
      document.body.appendChild(tipRoot);
      return tipRoot;
    };

    const liftNativeTitle = (node) => {
      if (!node || !node.getAttribute) return;
      const tag = node.tagName ? node.tagName.toUpperCase() : '';
      if (tag === 'TITLE' || tag === 'IFRAME' || tag === 'HTML' || tag === 'BODY') return;
      if (!node.hasAttribute('title')) return;
      const raw = (node.getAttribute('title') || '').trim();
      node.removeAttribute('title');
      if (!raw) return;
      if (!node.hasAttribute('data-tooltip')) node.setAttribute('data-tooltip', raw);
      if (!node.hasAttribute('aria-label') && (tag === 'BUTTON' || node.getAttribute('role') === 'button')) {
        node.setAttribute('aria-label', raw);
      }
    };

    const resolveTarget = (start) => {
      if (!start || !start.closest) return null;
      const rawNode = start.closest('[title]');
      if (rawNode) liftNativeTitle(rawNode);
      const elNode = start.closest('[data-tooltip]');
      if (!elNode) return null;
      if (elNode.matches('.m3-dropdown-option')) return null;
      if (elNode.closest('.m3-dropdown.open .m3-dropdown-menu') && elNode.matches('.m3-dropdown-option')) return null;
      const txt = (elNode.getAttribute('data-tooltip') || '').trim();
      if (!txt) return null;
      return elNode;
    };

    const computeTargets = (elNode, forceCursorX) => {
      if (!elNode || !tipRoot || !tipBubble) return;
      const r = elNode.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return;
      const tipW = tipBubble.offsetWidth || 80;
      const tipH = tipBubble.offsetHeight || 28;
      const gap = 9;
      const anchorX = r.left + r.width / 2;
      const canTop = r.top - tipH - gap >= 8 && r.top >= 48;
      placement = canTop ? 'top' : 'bottom';
      tipRoot.dataset.placement = placement;
      targetY = placement === 'top' ? (r.top - tipH - gap) : (r.bottom + gap);
      targetY = Math.max(6, Math.min(window.innerHeight - tipH - 6, targetY));

      const maxDrift = Math.min(Math.max(r.width * 0.45, 20), 92);
      const desiredCenterX = forceCursorX !== null && Number.isFinite(forceCursorX)
        ? Math.max(anchorX - maxDrift, Math.min(anchorX + maxDrift, forceCursorX))
        : anchorX;
      targetX = Math.max(8, Math.min(window.innerWidth - tipW - 8, desiredCenterX - tipW / 2));
    };

    const applyTransformAndCaret = (elNode) => {
      if (!tipRoot || !tipBubble || !elNode) return;
      const r = elNode.getBoundingClientRect();
      const tipW = tipBubble.offsetWidth || 80;
      const anchorX = r.left + r.width / 2;
      const caretX = Math.max(12, Math.min(tipW - 12, anchorX - curX));
      tipRoot.style.setProperty('--caret-x', `${caretX.toFixed(1)}px`);
      tipRoot.style.transform = `translate3d(${curX.toFixed(1)}px, ${curY.toFixed(1)}px, 0)`;
    };

    const stopRaf = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const tick = () => {
      rafId = 0;
      if (!isVisible || !activeEl || !activeEl.isConnected) {
        hideImmediate();
        return;
      }
      if (isReducedMotion()) {
        curX = targetX;
        curY = targetY;
        applyTransformAndCaret(activeEl);
        return;
      }
      const dx = targetX - curX;
      const dy = targetY - curY;
      if (Math.abs(dx) < 0.25 && Math.abs(dy) < 0.25) {
        curX = targetX;
        curY = targetY;
        applyTransformAndCaret(activeEl);
        return;
      }
      curX += dx * 0.26;
      curY += dy * 0.34;
      applyTransformAndCaret(activeEl);
      rafId = requestAnimationFrame(tick);
    };

    const ensureRaf = () => {
      if (!rafId && isVisible && activeEl) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const showFor = (elNode, useCursorX) => {
      if (!elNode || !elNode.isConnected) return;
      const txt = (elNode.getAttribute('data-tooltip') || '').trim();
      if (!txt) return;
      ensureTip();
      const switching = isVisible && activeEl !== elNode;
      activeEl = elNode;
      pendingEl = null;
      tipText.textContent = txt;
      tipRoot.setAttribute('aria-hidden', 'false');
      computeTargets(elNode, useCursorX);
      if (!switching || isReducedMotion()) {
        curX = targetX;
        curY = targetY;
      }
      applyTransformAndCaret(elNode);
      if (!isVisible) {
        isVisible = true;
        tipRoot.classList.add('is-visible');
      }
      if (switching && !isReducedMotion()) {
        ensureRaf();
      }
    };

    const hideImmediate = () => {
      if (showTimer) {
        clearTimeout(showTimer);
        showTimer = 0;
      }
      if (hideTimer) {
        clearTimeout(hideTimer);
        hideTimer = 0;
      }
      stopRaf();
      pendingEl = null;
      if (isVisible) {
        isVisible = false;
        lastHiddenAt = performance.now();
        if (tipRoot) {
          tipRoot.classList.remove('is-visible');
          tipRoot.setAttribute('aria-hidden', 'true');
        }
      }
      activeEl = null;
    };

    const scheduleHide = () => {
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        hideTimer = 0;
        hideImmediate();
      }, LEAVE_GRACE_MS);
    };

    const isInsideGrace = (elNode, x, y) => {
      if (!elNode || !elNode.isConnected) return false;
      const r = elNode.getBoundingClientRect();
      return x >= r.left - GRACE_PAD_PX && x <= r.right + GRACE_PAD_PX && y >= r.top - GRACE_PAD_PX && y <= r.bottom + GRACE_PAD_PX;
    };

    document.addEventListener('pointerover', (e) => {
      if (e.pointerType === 'touch') return;
      pointerX = e.clientX;
      pointerY = e.clientY;
      const elNode = resolveTarget(e.target);
      if (!elNode) return;
      if (hideTimer) {
        clearTimeout(hideTimer);
        hideTimer = 0;
      }
      if (activeEl === elNode && isVisible) {
        computeTargets(elNode, pointerX);
        ensureRaf();
        return;
      }
      if (pendingEl === elNode && showTimer) return;
      if (showTimer) {
        clearTimeout(showTimer);
        showTimer = 0;
      }
      pendingEl = elNode;
      const delay = (isVisible || (performance.now() - lastHiddenAt < INSTANT_WINDOW_MS)) ? 0 : SHOW_DELAY_MS;
      if (delay === 0) {
        showFor(elNode, pointerX);
      } else {
        showTimer = setTimeout(() => {
          showTimer = 0;
          if (pendingEl === elNode && elNode.isConnected) {
            showFor(elNode, pointerX);
          }
        }, delay);
      }
    }, true);

    document.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      pointerX = e.clientX;
      pointerY = e.clientY;
      if (!activeEl) return;
      if (hideTimer) {
        if (isInsideGrace(activeEl, pointerX, pointerY)) {
          clearTimeout(hideTimer);
          hideTimer = 0;
        }
      }
      if (isVisible && activeEl) {
        computeTargets(activeEl, pointerX);
        ensureRaf();
      }
    }, { passive: true, capture: true });

    document.addEventListener('pointerout', (e) => {
      if (!activeEl && !pendingEl) return;
      const current = activeEl || pendingEl;
      if (e.relatedTarget && current && current.contains(e.relatedTarget)) return;
      if (e.relatedTarget && e.relatedTarget.closest) {
        const nextTipEl = resolveTarget(e.relatedTarget);
        if (nextTipEl && nextTipEl !== current) return;
      }
      if (showTimer && pendingEl === current) {
        clearTimeout(showTimer);
        showTimer = 0;
        pendingEl = null;
      }
      if (isVisible && activeEl === current) {
        scheduleHide();
      }
    }, true);

    document.addEventListener('focusin', (e) => {
      const elNode = resolveTarget(e.target);
      if (!elNode) return;
      if (e.target && e.target.matches && !e.target.matches(':focus-visible')) return;
      if (hideTimer) {
        clearTimeout(hideTimer);
        hideTimer = 0;
      }
      showFor(elNode, null);
    }, true);

    document.addEventListener('focusout', () => {
      hideImmediate();
    }, true);

    document.addEventListener('pointerdown', hideImmediate, true);
    document.addEventListener('click', hideImmediate, true);
    document.addEventListener('scroll', hideImmediate, true);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') hideImmediate();
    }, true);
    window.addEventListener('blur', hideImmediate);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) hideImmediate();
    });
    window.hideRiffUnifiedTooltip = hideImmediate;
  })();

  (function initLinerSettingsPolish() {
    const PLAYBACK_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.4086 9.35258C22.5305 10.5065 22.5305 13.4935 20.4086 14.6474L7.59662 21.6145C5.53435 22.736 3 21.2763 3 18.9671L3 5.0329C3 2.72368 5.53435 1.26402 7.59661 2.38548L20.4086 9.35258Z"/></svg>';
    const CHECK_SVG = '<svg class="riff-lang-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';

    const emojiToCodepoints = (emoji) => {
      return Array.from(String(emoji || '').trim())
        .map((ch) => ch.codePointAt(0).toString(16))
        .filter((cp) => cp !== 'fe0f')
        .join('-');
    };

    const LANG_EMOJI_MAP = {};
    if (typeof TRANSLATION_LANGUAGES !== 'undefined' && Array.isArray(TRANSLATION_LANGUAGES)) {
      TRANSLATION_LANGUAGES.forEach((item) => {
        if (item && item.code && item.flag) {
          LANG_EMOJI_MAP[String(item.code).trim().toLowerCase().replace(/_/g, '-')] = item.flag;
        }
      });
    }

    const FALLBACK_EMOJI_MAP = {
      en: '🇺🇸', ru: '🇷🇺', uk: '🇺🇦', ua: '🇺🇦', de: '🇩🇪', fr: '🇫🇷', it: '🇮🇹',
      pl: '🇵🇱', tr: '🇹🇷', pt: '🇵🇹', 'pt-br': '🇧🇷', br: '🇧🇷', id: '🇮🇩', es: '🇪🇸',
      ja: '🇯🇵', jp: '🇯🇵', ko: '🇰🇷', kr: '🇰🇷', 'zh-cn': '🇨🇳', 'zh-tw': '🇹🇼', zh: '🇨🇳',
      cn: '🇨🇳', kk: '🇰🇿', kz: '🇰🇿', be: '🇧🇾', by: '🇧🇾', uz: '🇺🇿', nl: '🇳🇱',
      cs: '🇨🇿', cz: '🇨🇿', ar: '🇸🇦', sa: '🇸🇦', hy: '🇦🇲', am: '🇪🇹'
    };

    const resolveFlagEmoji = (raw) => {
      const v = String(raw || '').trim().toLowerCase().replace(/_/g, '-');
      if (!v) return '';
      if (LANG_EMOJI_MAP[v]) return LANG_EMOJI_MAP[v];
      if (FALLBACK_EMOJI_MAP[v]) return FALLBACK_EMOJI_MAP[v];
      if (v === 'pt-br' || v.includes('-br')) return '🇧🇷';
      const base = v.split('-')[0];
      if (LANG_EMOJI_MAP[base]) return LANG_EMOJI_MAP[base];
      if (FALLBACK_EMOJI_MAP[base]) return FALLBACK_EMOJI_MAP[base];
      return '';
    };

    const buildIosFlagHtml = (emoji) => {
      const safe = emoji || '🌐';
      const cp = emojiToCodepoints(safe);
      if (!cp) return `<span class="riff-lang-emoji">${safe}</span>`;
      const src = `https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.1.2/img/apple/64/${cp}.png`;
      return `<img class="riff-lang-flag-img" src="${src}" alt="" loading="lazy" decoding="async" onerror="this.replaceWith(document.createTextNode('${safe}'))" />`;
    };

    const cleanLangLabel = (text) => {
      return String(text || '')
        .replace(/^(?:[\u{1F1E6}-\u{1F1FF}]{2}|\u{1F3F4}[\u{E0020}-\u{E007F}]+|\u{1F310}|\u{1F3DB}\u{FE0F}?)\s*/u, '')
        .replace(/^(?:EN|RU|UK|UA|DE|FR|IT|PL|TR|PT|ID|ES|JA|KO|ZH|KK|BE|UZ|NL|CS|AR)\s*[-·|:]\s*/i, '')
        .trim();
    };

    const applyPlaybackTabRename = () => {
      const navBtns = document.querySelectorAll('#settings-nav .settings-nav-btn');
      navBtns.forEach((btn) => {
        const cat = (btn.dataset.cat || btn.dataset.tab || btn.dataset.settingsCat || '').toLowerCase();
        const span = btn.querySelector('span');
        const txt = span ? span.textContent.trim().toLowerCase() : '';
        if (cat === 'tracks' || btn.id === 'settings-nav-tracks' || txt === 'tracks' || txt === 'треки') {
          const isRu = (localStorage.getItem('riff_lang') || document.documentElement.lang || '').toLowerCase().startsWith('ru');
          const translated = typeof t === 'function' ? t('Playback') : 'Playback';
          const targetLabel = (translated && translated !== 'Playback') ? translated : (isRu ? 'Воспроизведение' : 'Playback');
          if (span && span.textContent !== targetLabel) {
            span.textContent = targetLabel;
          }
          const existingSvg = btn.querySelector('svg');
          if (existingSvg && !existingSvg.dataset.playbackIconApplied) {
            const wrap = document.createElement('div');
            wrap.innerHTML = PLAYBACK_SVG;
            const nextSvg = wrap.firstElementChild;
            if (nextSvg) {
              nextSvg.dataset.playbackIconApplied = '1';
              existingSvg.replaceWith(nextSvg);
            }
          }
        }
      });

      const playbackSec = document.querySelector('#view-settings .settings-section[data-cat="tracks"]');
      if (playbackSec) {
        const isRu = (localStorage.getItem('riff_lang') || document.documentElement.lang || '').toLowerCase().startsWith('ru');
        const translated = typeof t === 'function' ? t('Playback') : 'Playback';
        const targetTitle = (translated && translated !== 'Playback') ? translated : (isRu ? 'Воспроизведение' : 'Playback');
        let head = playbackSec.querySelector(':scope > .liner-settings-cat-head');
        if (!head) {
          const existingHeading = playbackSec.querySelector(':scope > h2, :scope > .settings-cat-title');
          if (existingHeading) {
            const cur = existingHeading.textContent.trim().toLowerCase();
            if (cur === 'tracks' || cur === 'треки' || cur === 'playback' || cur === 'воспроизведение') {
              existingHeading.textContent = targetTitle;
            }
          }
        } else {
          const tEl = head.querySelector('.liner-settings-cat-title');
          if (tEl) tEl.textContent = targetTitle;
        }
      }
    };

    const syncLanguageDropdownFlags = () => {
      const settingsRoot = document.getElementById('view-settings');
      if (!settingsRoot) return;
      const dropdowns = settingsRoot.querySelectorAll('.m3-dropdown');
      dropdowns.forEach((dd) => {
        const opts = dd.querySelectorAll('.m3-dropdown-option');
        if (!opts.length) return;
        let langHits = 0;
        opts.forEach((opt) => {
          if (resolveFlagEmoji(opt.dataset.value)) langHits++;
        });
        if (langHits < 2) return;

        let selectedOpt = null;
        opts.forEach((opt) => {
          const emoji = resolveFlagEmoji(opt.dataset.value) || '🌐';
          const flagHtml = buildIosFlagHtml(emoji);
          const existingNameEl = opt.querySelector('.riff-lang-name');
          const rawName = cleanLangLabel(opt.dataset.langNativeName || (existingNameEl ? existingNameEl.textContent : opt.textContent));
          if (rawName && opt.dataset.langNativeName !== rawName) {
            opt.dataset.langNativeName = rawName;
          }
          const isSel = opt.classList.contains('selected');
          if (isSel) selectedOpt = opt;
          if (!existingNameEl && rawName) {
            opt.innerHTML = `<span class="riff-lang-flag" aria-hidden="true">${flagHtml}</span><span class="riff-lang-name"></span>${isSel ? CHECK_SVG : ''}`;
            opt.querySelector('.riff-lang-name').textContent = rawName;
            opt.dataset.flagKey = emoji;
          } else if (existingNameEl) {
            if (!opt.querySelector('.riff-lang-flag')) {
              opt.insertAdjacentHTML('afterbegin', `<span class="riff-lang-flag" aria-hidden="true">${flagHtml}</span>`);
              opt.dataset.flagKey = emoji;
            }
            if (rawName && existingNameEl.textContent !== rawName) {
              existingNameEl.textContent = rawName;
            }
            const hasCheck = opt.querySelector('.riff-lang-check');
            if (isSel && !hasCheck) {
              opt.insertAdjacentHTML('beforeend', CHECK_SVG);
            } else if (!isSel && hasCheck) {
              hasCheck.remove();
            }
          }
        });

        const triggerLabel = dd.querySelector('.m3-dropdown-label, .m3-dropdown-trigger > span:first-child');
        if (triggerLabel) {
          const curVal = selectedOpt ? selectedOpt.dataset.value : (localStorage.getItem('riff_ui_lang') || localStorage.getItem('riff_lang') || document.documentElement.lang || 'en');
          const emoji = resolveFlagEmoji(curVal) || '🌐';
          const flagHtml = buildIosFlagHtml(emoji);
          const nameText = selectedOpt ? (selectedOpt.dataset.langNativeName || cleanLangLabel(selectedOpt.textContent)) : cleanLangLabel(triggerLabel.textContent);
          if (nameText && triggerLabel.dataset.flagSynced !== `${emoji}:${nameText}`) {
            triggerLabel.dataset.flagSynced = `${emoji}:${nameText}`;
            triggerLabel.innerHTML = `<span class="riff-lang-label-inner"><span class="riff-lang-flag" aria-hidden="true">${flagHtml}</span><span class="riff-lang-name"></span></span>`;
            triggerLabel.querySelector('.riff-lang-name').textContent = nameText;
          }
        }
      });
    };

    const runPolish = () => {
      applyPlaybackTabRename();
      syncLanguageDropdownFlags();
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', runPolish, { once: true });
    } else {
      runPolish();
    }
    requestAnimationFrame(runPolish);
    setTimeout(runPolish, 250);

    const settingsRoot = document.getElementById('view-settings');
    if (settingsRoot && typeof MutationObserver !== 'undefined') {
      let pending = false;
      const obs = new MutationObserver(() => {
        if (pending) return;
        pending = true;
        requestAnimationFrame(() => {
          pending = false;
          runPolish();
        });
      });
      obs.observe(settingsRoot, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    }
  })();


  var railDrawer = document.getElementById('rail-drawer');
  var sidebarEl = document.querySelector('.sidebar');
  var btnTogglePresets = document.getElementById('btn-toggle-presets-drawer');
  var btnTogglePlaylists = document.getElementById('btn-toggle-playlists-drawer');
  var btnCloseDrawer = document.getElementById('btn-close-rail-drawer');
  var sectionPresets = document.getElementById('drawer-section-presets');
  var sectionPlaylists = document.getElementById('drawer-section-playlists');
  var drawerTitle = document.getElementById('rail-drawer-title');

  var openDrawerState = null;
  var activeDrawerMode = null;
  var railDrawerCloseTimeout = null;

  function applyDrawerState(triggerBtn) {
    if (!railDrawer) return;

    const btnSbP = document.getElementById('btn-sb-presets');
    if (btnSbP) btnSbP.classList.toggle('active', openDrawerState === 'presets');

    if (!openDrawerState) {
      if (activeDrawerMode !== null) {
        if (btnTogglePresets) btnTogglePresets.classList.remove('active');
        if (btnTogglePlaylists) btnTogglePlaylists.classList.remove('active');
        activeDrawerMode = null;
        if (railDrawerCloseTimeout) {
          clearTimeout(railDrawerCloseTimeout);
          railDrawerCloseTimeout = null;
        }
        const noAnim = Boolean(
          (document.body && (document.body.classList.contains('disable-animations') || document.body.classList.contains('force-reduced-motion') || document.body.classList.contains('perf'))) ||
          (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
        );
        railDrawer.classList.remove('open');
        document.body.classList.remove('rail-drawer-open');
        if (typeof window.cancelPresetAutoClose === 'function') window.cancelPresetAutoClose();
        if (noAnim) {
          railDrawer.classList.add('hidden');
          if (sidebarEl) sidebarEl.classList.remove('has-drawer-open');
        } else {
          railDrawerCloseTimeout = setTimeout(() => {
            railDrawerCloseTimeout = null;
            if (!railDrawer.classList.contains('open')) {
              railDrawer.classList.add('hidden');
              if (sidebarEl) sidebarEl.classList.remove('has-drawer-open');
            }
          }, 190);
        }
      }
    } else {
      const isPresets = openDrawerState === 'presets';
      const trigger = triggerBtn || (isPresets ? btnTogglePresets : btnTogglePlaylists);

      if (btnTogglePresets) btnTogglePresets.classList.toggle('active', isPresets);
      if (btnTogglePlaylists) btnTogglePlaylists.classList.toggle('active', !isPresets);
      railDrawer.classList.toggle('drawer-presets-mode', isPresets);

      if (activeDrawerMode === null) {
        activeDrawerMode = openDrawerState;
        if (railDrawerCloseTimeout) {
          clearTimeout(railDrawerCloseTimeout);
          railDrawerCloseTimeout = null;
        }
        railDrawer.classList.remove('hidden');
        void railDrawer.offsetWidth;
        railDrawer.classList.add('open');
        document.body.classList.add('rail-drawer-open');
        if (sectionPresets) sectionPresets.style.display = isPresets ? 'flex' : 'none';
        if (sectionPlaylists) sectionPlaylists.style.display = isPresets ? 'none' : 'flex';
        if (drawerTitle) drawerTitle.textContent = isPresets ? 'Presets' : 'Playlists';
        if (el.btnSavePresetDialog) el.btnSavePresetDialog.style.display = isPresets ? 'inline-flex' : 'none';
        if (el.btnNewPlaylist) el.btnNewPlaylist.style.display = isPresets ? 'none' : 'inline-flex';
        if (sidebarEl) sidebarEl.classList.add('has-drawer-open');
        if (isPresets) {
          renderPresets();
          requestAnimationFrame(updatePresetsFade);
        } else {
          renderPlaylistsList();
        }
      } else if (activeDrawerMode !== openDrawerState) {
        activeDrawerMode = openDrawerState;
        const outgoing = isPresets ? sectionPlaylists : sectionPresets;
        const incoming = isPresets ? sectionPresets : sectionPlaylists;

        if (outgoing) outgoing.classList.add('section-switching-out');
        setTimeout(() => {
          if (outgoing) {
            outgoing.style.display = 'none';
            outgoing.classList.remove('section-switching-out');
          }
          if (drawerTitle) drawerTitle.textContent = isPresets ? 'Presets' : 'Playlists';
          railDrawer.classList.toggle('drawer-presets-mode', isPresets);
          if (el.btnSavePresetDialog) el.btnSavePresetDialog.style.display = isPresets ? 'inline-flex' : 'none';
          if (el.btnNewPlaylist) el.btnNewPlaylist.style.display = isPresets ? 'none' : 'inline-flex';
          if (!isPresets && typeof hideInlinePresetSaveRow === 'function') hideInlinePresetSaveRow();
          if (incoming) {
            incoming.style.display = 'flex';
            incoming.classList.add('section-switching-in');
            setTimeout(() => incoming.classList.remove('section-switching-in'), 200);
            if (isPresets) {
              renderPresets();
              requestAnimationFrame(updatePresetsFade);
            } else {
              renderPlaylistsList();
            }
          }
        }, 120);
      }
    }
  }

  function openDrawer(mode, triggerBtn) {
    openDrawerState = mode;
    applyDrawerState(triggerBtn);
  }

  function closeDrawer() {
    openDrawerState = null;
    if (typeof hideInlinePresetSaveRow === 'function') hideInlinePresetSaveRow();
    applyDrawerState();
  }

  if (btnTogglePresets) {
    btnTogglePresets.addEventListener('click', (e) => {
      e.stopPropagation();
      openDrawerState = openDrawerState === 'presets' ? null : 'presets';
      applyDrawerState(btnTogglePresets);
    });
  }

  if (btnTogglePlaylists) {
    btnTogglePlaylists.addEventListener('click', (e) => {
      e.stopPropagation();
      openDrawerState = openDrawerState === 'playlists' ? null : 'playlists';
      applyDrawerState(btnTogglePlaylists);
    });
  }

  if (btnCloseDrawer) {
    btnCloseDrawer.addEventListener('click', () => closeDrawer());
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && openDrawerState) closeDrawer();
  });





  var _rpMarqueeRaf = 0;
  function updateRightPanelTitleMarquee() {
    if (_rpMarqueeRaf) cancelAnimationFrame(_rpMarqueeRaf);
    _rpMarqueeRaf = requestAnimationFrame(() => {
      _rpMarqueeRaf = 0;
      const titleEl = el.rightPanelTitle || document.getElementById('right-panel-title');
      if (!titleEl) return;
      let inner = titleEl.querySelector('.rp-title-inner');
      if (!inner) {
        const txt = titleEl.textContent || '';
        titleEl.textContent = '';
        inner = document.createElement('span');
        inner.className = 'rp-title-inner';
        inner.textContent = txt;
        titleEl.appendChild(inner);
      }
      const boxW = titleEl.clientWidth;
      const textW = inner.scrollWidth;
      if (boxW > 20 && textW > boxW + 2) {
        const dist = Math.ceil(textW - boxW + 16);
        const dur = Math.max(7, Math.min(20, 5 + dist / 24));
        titleEl.classList.remove('fade-end');
        titleEl.style.setProperty('--rp-marquee-dist', '-' + dist + 'px');
        titleEl.style.setProperty('--rp-marquee-dur', dur.toFixed(1) + 's');
        titleEl.classList.add('is-marquee');
      } else {
        titleEl.classList.remove('is-marquee', 'fade-end');
        titleEl.style.removeProperty('--rp-marquee-dist');
        titleEl.style.removeProperty('--rp-marquee-dur');
      }
    });
  }

  function riffSlotReducedMotion() {
    const cls = document.body && document.body.classList;
    if (cls && (cls.contains('disable-animations') || cls.contains('force-reduced-motion') || cls.contains('perf'))) return true;
    return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function riffSlotSwap(hostEl, renderFn, textKey, dir) {
    if (!hostEl) return;
    const key = String(textKey == null ? '' : textKey);
    hostEl.classList.add('riff-slot-viewport');
    hostEl.classList.remove('is-overflowing', 'fade-end', 'fade-overflow');
    hostEl.style.setProperty('position', 'relative', 'important');
    hostEl.style.setProperty('display', 'block', 'important');
    hostEl.style.setProperty('overflow', 'hidden', 'important');
    const slotH = hostEl.id === 'tv-karaoke-artist'
      ? 'max(1.35em, 26px)'
      : (hostEl.id === 'playbar-artist' ? 'max(1.35em, 20px)' : '1.35em');
    hostEl.style.setProperty('height', slotH, 'important');
    hostEl.style.setProperty('line-height', slotH, 'important');
    hostEl.style.setProperty('width', '100%', 'important');
    hostEl.style.setProperty('min-width', '0', 'important');

    if (hostEl.id === 'tv-karaoke-title' && typeof window.stopTvkTitleMarquee === 'function') {
      window.stopTvkTitleMarquee(true);
    }

    const prevKey = hostEl._slotKey;
    const existingIn = hostEl.querySelector(':scope > .riff-slot-in');
    if (prevKey === key && existingIn) {
      if (hostEl.id === 'tv-karaoke-title' && typeof window.updateTvkTitleMarquee === 'function') {
        requestAnimationFrame(() => window.updateTvkTitleMarquee(true));
      }
      return;
    }
    if (hostEl._slotTimer) {
      clearTimeout(hostEl._slotTimer);
      hostEl._slotTimer = 0;
    }
    if (hostEl._slotOutAnim && typeof hostEl._slotOutAnim.cancel === 'function') {
      try { hostEl._slotOutAnim.cancel(); } catch (_) {}
      hostEl._slotOutAnim = null;
    }
    if (hostEl._slotInAnim && typeof hostEl._slotInAnim.cancel === 'function') {
      try { hostEl._slotInAnim.cancel(); } catch (_) {}
      hostEl._slotInAnim = null;
    }
    hostEl.querySelectorAll(':scope > .riff-slot-out').forEach((n) => n.remove());
    const token = (hostEl._slotToken || 0) + 1;
    hostEl._slotToken = token;
    hostEl._slotKey = key;

    const applyLayerBase = (node, z, isOut) => {
      if (isOut) {
        node.style.position = 'absolute';
        node.style.left = '0';
        node.style.right = '0';
        node.style.top = '0';
        node.style.bottom = '0';
      } else {
        node.style.position = 'relative';
        node.style.left = '';
        node.style.right = '';
        node.style.top = '';
        node.style.bottom = '';
      }
      node.style.display = 'block';
      node.style.width = '100%';
      node.style.height = '100%';
      node.style.minWidth = '0';
      node.style.lineHeight = 'inherit';
      node.style.whiteSpace = 'nowrap';
      node.style.overflow = 'hidden';
      node.style.textOverflow = 'clip';
      node.style.zIndex = String(z);
      node.style.willChange = 'transform, opacity';
    };

    const inSpan = document.createElement('span');
    inSpan.className = 'riff-slot-item riff-slot-in';
    applyLayerBase(inSpan, 2, false);
    renderFn(inSpan);

    const syncInnerOverflow = () => {
      if (!inSpan.isConnected) return;
      if (hostEl.id === 'tv-karaoke-title') {
        inSpan.classList.remove('is-overflowing', 'fade-end');
        return;
      }
      const innerChild = inSpan.firstElementChild;
      const measuredW = Math.max(inSpan.scrollWidth, innerChild ? innerChild.scrollWidth : 0);
      const isOver = inSpan.clientWidth > 0 && measuredW > inSpan.clientWidth + 1;
      inSpan.classList.toggle('is-overflowing', isOver);
      inSpan.classList.toggle('fade-end', isOver);
    };

    const notifySettled = () => {
      syncInnerOverflow();
      if (hostEl.id === 'tv-karaoke-title' && typeof window.updateTvkTitleMarquee === 'function') {
        requestAnimationFrame(() => window.updateTvkTitleMarquee(true));
      }
    };

    if (prevKey === undefined || !existingIn || riffSlotReducedMotion()) {
      hostEl.textContent = '';
      hostEl.appendChild(inSpan);
      inSpan.style.willChange = 'auto';
      requestAnimationFrame(notifySettled);
      return;
    }

    const outSpan = existingIn;
    if (typeof outSpan.getAnimations === 'function') {
      outSpan.getAnimations().forEach((a) => { try { a.cancel(); } catch (_) {} });
    }
    outSpan.classList.remove('riff-slot-in', 'slot-in-up', 'slot-in-down');
    outSpan.classList.add('riff-slot-out');
    applyLayerBase(outSpan, 1, true);
    outSpan.style.pointerEvents = 'none';

    const ease = 'cubic-bezier(0.22, 1, 0.36, 1)';
    const dur = 220;
    const outToY = dir < 0 ? '100%' : '-100%';
    const inFromY = dir < 0 ? '-100%' : '100%';

    outSpan.style.transform = 'translate3d(0, 0, 0)';
    outSpan.style.opacity = '1';
    inSpan.style.transform = `translate3d(0, ${inFromY}, 0)`;
    inSpan.style.opacity = '0';

    hostEl.textContent = '';
    hostEl.appendChild(outSpan);
    hostEl.appendChild(inSpan);
    syncInnerOverflow();

    if (typeof outSpan.animate === 'function' && typeof inSpan.animate === 'function') {
      hostEl._slotOutAnim = outSpan.animate(
        [
          { transform: 'translate3d(0, 0, 0)', opacity: 1 },
          { transform: `translate3d(0, ${outToY}, 0)`, opacity: 0 }
        ],
        { duration: dur, easing: ease, fill: 'both' }
      );
      hostEl._slotInAnim = inSpan.animate(
        [
          { transform: `translate3d(0, ${inFromY}, 0)`, opacity: 0 },
          { transform: 'translate3d(0, 0, 0)', opacity: 1 }
        ],
        { duration: dur, easing: ease, fill: 'both' }
      );
      hostEl._slotInAnim.onfinish = () => {
        if (hostEl._slotToken !== token) return;
        if (hostEl._slotTimer) { clearTimeout(hostEl._slotTimer); hostEl._slotTimer = 0; }
        if (hostEl._slotOutAnim) { try { hostEl._slotOutAnim.cancel(); } catch (_) {} hostEl._slotOutAnim = null; }
        if (hostEl._slotInAnim) { try { hostEl._slotInAnim.cancel(); } catch (_) {} hostEl._slotInAnim = null; }
        if (outSpan.parentNode === hostEl) outSpan.remove();
        inSpan.classList.remove('slot-in-up', 'slot-in-down');
        inSpan.style.transform = '';
        inSpan.style.opacity = '';
        inSpan.style.willChange = 'auto';
        notifySettled();
      };
    } else {
      void inSpan.offsetHeight;
      outSpan.classList.add(dir < 0 ? 'slot-out-down' : 'slot-out-up');
      inSpan.classList.add(dir < 0 ? 'slot-in-down' : 'slot-in-up');
    }

    hostEl._slotTimer = setTimeout(() => {
      if (hostEl._slotToken !== token) return;
      hostEl._slotTimer = 0;
      hostEl._slotOutAnim = null;
      hostEl._slotInAnim = null;
      if (outSpan.parentElement === hostEl) outSpan.remove();
      inSpan.classList.remove('slot-in-up', 'slot-in-down');
      inSpan.style.transform = '';
      inSpan.style.opacity = '';
      inSpan.style.willChange = 'auto';
      notifySettled();
    }, dur + 20);
  }
  window.riffSlotSwap = riffSlotSwap;

  function updateNowPlayingUI(track) {
    if (!track) {
      const curSlotIdx = (typeof state.queueIndex === 'number') ? state.queueIndex : -1;
      const prevSlotIdx = (typeof window._prevSlotQueueIdx === 'number') ? window._prevSlotQueueIdx : curSlotIdx;
      const slotDir = (typeof window._lastSkipDir === 'number' && window._lastSkipDir !== 0)
        ? window._lastSkipDir
        : (curSlotIdx >= 0 && prevSlotIdx >= 0 && curSlotIdx < prevSlotIdx ? -1 : 1);
      window._prevSlotQueueIdx = curSlotIdx;
      window._lastSkipDir = 0;
      window._lastNowPlayingTrackKey = '';

      const noTrackText = typeof t === 'function' ? t('No track playing') : 'No track playing';
      const selectTrackText = typeof t === 'function' ? t('Select a track to listen') : 'Select a track to listen';
      if (el.playbarTitle) {
        riffSlotSwap(el.playbarTitle, (s) => { s.textContent = noTrackText; }, 'none|' + noTrackText, slotDir);
        delete el.playbarTitle.dataset.origTitle;
      }
      if (el.playbarArtist) {
        riffSlotSwap(el.playbarArtist, (s) => { s.textContent = selectTrackText; }, 'none|' + selectTrackText, slotDir);
        if (typeof window.applyArtistAvatar === 'function') {
          window.applyArtistAvatar(el.playbarArtist, '', null, 18);
        }
      }
      const artWrap = document.getElementById('playbar-artwork-wrapper');
      if (artWrap) artWrap.classList.remove('has-artwork');
      if (el.playbarArtwork) {
        el.playbarArtwork.onload = null;
        el.playbarArtwork.onerror = null;
        delete el.playbarArtwork.dataset.loadedThumb;
        el.playbarArtwork.removeAttribute('src');
        el.playbarArtwork.style.display = 'none';
      }
      if (typeof m3cSetImage === 'function') m3cSetImage('');
      if (el.artworkFallback) el.artworkFallback.style.display = 'flex';
      if (el.rightPanelCover) {
        el.rightPanelCover.onload = null;
        el.rightPanelCover.onerror = null;
        delete el.rightPanelCover.dataset.loadedThumb;
        el.rightPanelCover.removeAttribute('src');
        el.rightPanelCover.style.display = 'none';
      }
      if (el.rightPanelFallback) el.rightPanelFallback.style.display = 'flex';
      el.rightPanelArtworkBox?.classList.remove('has-cover');
      if (el.rightPanelTitle) {
        riffSlotSwap(el.rightPanelTitle, (s) => { s.innerHTML = '<span class="rp-title-inner">' + escapeHtml(noTrackText) + '</span>'; }, 'none|' + noTrackText, slotDir);
      }
      if (el.rightPanelArtist) {
        riffSlotSwap(el.rightPanelArtist, (s) => { s.textContent = selectTrackText; }, 'none|' + selectTrackText, slotDir);
      }
      if (el.timeCurrent) el.timeCurrent.textContent = '0:00';
      if (el.timeDuration) el.timeDuration.textContent = '0:00';
      if (el.tvkTimeCurrent) el.tvkTimeCurrent.textContent = '0:00';
      if (el.tvkTimeDuration) el.tvkTimeDuration.textContent = '0:00';
      if (typeof updateRightPanelBanner === 'function') updateRightPanelBanner('');
      if (typeof updateRightPanelGradientColor === 'function') updateRightPanelGradientColor('');
      if (typeof refreshMeshCover === 'function') refreshMeshCover();
      if (typeof updateActiveCoverBg === 'function') updateActiveCoverBg();
      if (typeof syncTvkAmbientBg === 'function') syncTvkAmbientBg();
      if (typeof updateFavoriteIcon === 'function') updateFavoriteIcon();
      if (typeof updateRpSaveButton === 'function') updateRpSaveButton();
      if (typeof syncTvkSaveButton === 'function') syncTvkSaveButton();
      if (typeof highlightPlayingRow === 'function') highlightPlayingRow();
      if (typeof window.syncHdTrackCardPlayButtons === 'function') window.syncHdTrackCardPlayButtons();
      if (typeof updateThemeFromState === 'function') updateThemeFromState();
      if (typeof updateMediaSession === 'function') updateMediaSession(null);
      if (typeof updateMiniPlayerAccent === 'function') updateMiniPlayerAccent(null);
      return;
    }

    const slotTrackTitle = track.title || 'Untitled';
    const slotTrackArtist = track.artist || '';
    const slotTitleKey = String(track.id || '') + '|' + slotTrackTitle;
    const slotArtistKey = String(track.id || '') + '|' + slotTrackArtist;
    const combinedTrackKey = slotTitleKey + '||' + slotArtistKey;
    const isSameTrackMeta = window._lastNowPlayingTrackKey === combinedTrackKey;

    const curSlotIdx = (typeof state.queueIndex === 'number') ? state.queueIndex : -1;
    const prevSlotIdx = (typeof window._prevSlotQueueIdx === 'number') ? window._prevSlotQueueIdx : curSlotIdx;
    const slotDir = isSameTrackMeta
      ? 1
      : ((typeof window._lastSkipDir === 'number' && window._lastSkipDir !== 0)
        ? window._lastSkipDir
        : (curSlotIdx >= 0 && prevSlotIdx >= 0 && curSlotIdx < prevSlotIdx ? -1 : 1));
    if (!isSameTrackMeta) {
      window._lastNowPlayingTrackKey = combinedTrackKey;
      window._prevSlotQueueIdx = curSlotIdx;
      window._lastSkipDir = 0;
    }

    if (el.playbarTitle) {
      if (!(el.playbarTitle._slotKey === slotTitleKey && el.playbarTitle.querySelector(':scope > .riff-slot-in'))) {
        riffSlotSwap(el.playbarTitle, (s) => { s.textContent = slotTrackTitle; }, slotTitleKey, slotDir);
      }
      el.playbarTitle.dataset.origTitle = track.title || '';
    }
    if (el.playbarArtist) {
      if (!(el.playbarArtist._slotKey === slotArtistKey && el.playbarArtist.querySelector(':scope > .riff-slot-in'))) {
        riffSlotSwap(el.playbarArtist, (s) => {
          renderClickableArtists(s, track.artist, track);
          s.insertAdjacentHTML('afterbegin', getTrackSourceBadgeHtml(track));
          const expNode = typeof window.createExplicitBadgeNode === 'function'
            ? window.createExplicitBadgeNode(track)
            : (typeof isTrackExplicit === 'function' && isTrackExplicit(track) ? (() => { const b = document.createElement('span'); b.className = 'explicit-badge'; b.setAttribute('data-tooltip', 'Explicit'); b.textContent = 'E'; return b; })() : null);
          if (expNode) s.prepend(expNode);
        }, slotArtistKey, slotDir);
      }
      if (typeof window.applyArtistAvatar === 'function') {
        window.applyArtistAvatar(el.playbarArtist, track.artist, track, 18);
      }
    }
    if (typeof syncTvkSaveButton === 'function') syncTvkSaveButton();

    const artWrap = document.getElementById('playbar-artwork-wrapper');
    const thumb = getTrackThumbUrl(track);
    if (thumb) {
      if (artWrap) artWrap.classList.add('has-artwork');
      if (el.playbarArtwork) {
        if (el.playbarArtwork.dataset.loadedThumb !== thumb) {
          el.playbarArtwork.dataset.loadedThumb = thumb;
          el.playbarArtwork.onload = () => {
            if (state.currentTrack && 'mediaSession' in navigator && navigator.mediaSession.metadata) {
              const curThumb = (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(state.currentTrack) : '') || state.currentTrack.thumbnail || '';
              const art = getMediaArtwork(curThumb);
              if (art.length > 0) {
                navigator.mediaSession.metadata.artwork = art;
              }
            }
          };
          el.playbarArtwork.decoding = 'async';
          el.playbarArtwork.src = thumb;
          if (typeof m3cSetImage === 'function') m3cSetImage(thumb);
        }
        el.playbarArtwork.style.display = 'block';
        el.playbarArtwork.onerror = () => {
          if (state.currentTrack && getTrackArt(state.currentTrack).cover) {
            setTrackArt(state.currentTrack, { cover: undefined });
            const defThumb = state.currentTrack.thumbnail || '';
            el.playbarArtwork.src = defThumb;
            if (typeof m3cSetImage === 'function') m3cSetImage(defThumb);
            if (el.rightPanelCover) el.rightPanelCover.src = defThumb;
            updateRightPanelBanner(defThumb);
            if (typeof updateActiveCoverBg === 'function') updateActiveCoverBg();
            updateThemeFromState();
            return;
          }
          if (artWrap) artWrap.classList.remove('has-artwork');
          el.playbarArtwork.removeAttribute('src');
          el.playbarArtwork.style.display = 'none';
          if (el.artworkFallback) el.artworkFallback.style.display = 'flex';
        };
      }
      if (el.artworkFallback) el.artworkFallback.style.display = 'none';
      if (el.rightPanelCover) {
        if (el.rightPanelCover.dataset.loadedThumb !== thumb) {
          el.rightPanelCover.dataset.loadedThumb = thumb;
          el.rightPanelCover.decoding = 'async';
          el.rightPanelCover.src = thumb;
        }
        el.rightPanelCover.style.display = 'block';
        el.rightPanelCover.onerror = () => {
          if (state.currentTrack && getTrackArt(state.currentTrack).cover) {
            setTrackArt(state.currentTrack, { cover: undefined });
            const defThumb = state.currentTrack.thumbnail || '';
            el.rightPanelCover.src = defThumb;
            if (el.playbarArtwork) {
              el.playbarArtwork.src = defThumb;
              if (typeof m3cSetImage === 'function') m3cSetImage(defThumb);
            }
            updateRightPanelBanner(defThumb);
            if (typeof updateActiveCoverBg === 'function') updateActiveCoverBg();
            updateThemeFromState();
            return;
          }
          el.rightPanelCover.style.display = 'none';
          if (el.rightPanelFallback) el.rightPanelFallback.style.display = 'flex';
          el.rightPanelArtworkBox?.classList.remove('has-cover');
        };
      }
      if (el.rightPanelFallback) el.rightPanelFallback.style.display = 'none';
      el.rightPanelArtworkBox?.classList.add('has-cover');
      if (Array.isArray(state.queue) && state.queueIndex >= 0) {
        requestAnimationFrame(() => {
          [state.queueIndex - 1, state.queueIndex + 1, state.queueIndex + 2].forEach((qi) => {
            const qt = state.queue[qi];
            if (!qt) return;
            const qu = getTrackThumbUrl(qt);
            if (qu) {
              const pre = new Image();
              pre.referrerPolicy = 'no-referrer';
              pre.decoding = 'async';
              pre.src = qu;
              if (typeof pre.decode === 'function') pre.decode().catch(() => {});
            }
          });
        });
      }
    } else {
      if (artWrap) artWrap.classList.remove('has-artwork');
      if (el.playbarArtwork) {
        el.playbarArtwork.removeAttribute('src');
        el.playbarArtwork.style.display = 'none';
      }
      if (typeof m3cSetImage === 'function') m3cSetImage('');
      if (el.artworkFallback) el.artworkFallback.style.display = 'flex';
      if (el.rightPanelCover) {
        el.rightPanelCover.removeAttribute('src');
        el.rightPanelCover.style.display = 'none';
      }
      if (el.rightPanelFallback) el.rightPanelFallback.style.display = 'flex';
      el.rightPanelArtworkBox?.classList.remove('has-cover');
    }

    if (el.rightPanelTitle) {
      if (!(el.rightPanelTitle._slotKey === slotTitleKey && el.rightPanelTitle.querySelector(':scope > .riff-slot-in'))) {
        riffSlotSwap(el.rightPanelTitle, (s) => {
          s.innerHTML = '<span class="rp-title-inner">' + escapeHtml(slotTrackTitle) + '</span>';
        }, slotTitleKey, slotDir);
        requestAnimationFrame(updateRightPanelTitleMarquee);
      }
    }
    if (el.rightPanelArtist) {
      if (!(el.rightPanelArtist._slotKey === slotArtistKey && el.rightPanelArtist.querySelector(':scope > .riff-slot-in'))) {
        riffSlotSwap(el.rightPanelArtist, (s) => {
          renderClickableArtists(s, track.artist, track);
          const expNode = typeof window.createExplicitBadgeNode === 'function'
            ? window.createExplicitBadgeNode(track)
            : (typeof isTrackExplicit === 'function' && isTrackExplicit(track) ? (() => { const b = document.createElement('span'); b.className = 'explicit-badge'; b.setAttribute('data-tooltip', 'Explicit'); b.textContent = 'E'; return b; })() : null);
          if (expNode) s.prepend(expNode);
        }, slotArtistKey, slotDir);
      }
    }

    if (el.btnPlaybarMore) el.btnPlaybarMore.style.display = '';
    if (el.timeDuration && track && track.duration) el.timeDuration.textContent = formatDuration(track.duration);

    updateFavoriteIcon();
    if (typeof updateRpSaveButton === 'function') updateRpSaveButton();
    highlightPlayingRow();
    updateActiveCoverBg();
    if (state.isTvKaraokeOpen) syncTvkAmbientBg();
    const npAccentToken = (window._nowPlayingAccentToken = (window._nowPlayingAccentToken || 0) + 1);
    const npTrackRef = track;
    const npThumb = thumb;
    const runDeferredNpEffects = () => {
      if (npAccentToken !== window._nowPlayingAccentToken) return;
      if (state.currentTrack !== npTrackRef) return;
      if (typeof window.syncHdTrackCardPlayButtons === 'function') window.syncHdTrackCardPlayButtons();
      if (typeof updateMiniPlayerAccent === 'function') updateMiniPlayerAccent(npThumb);
      updateRightPanelBanner(npThumb);
      updateRightPanelGradientColor(npThumb);
      refreshMeshCover();
      if (!state.isTvKaraokeOpen) syncTvkAmbientBg();
      applyVisualEffects();
      updateThemeFromState();
      updateMediaSession();
      if (typeof updateRightPanelCredits === 'function') updateRightPanelCredits(npTrackRef);
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => setTimeout(runDeferredNpEffects, 0));
    } else {
      setTimeout(runDeferredNpEffects, 0);
    }
    if (state.isTvKaraokeOpen) {
      const tvkTitleEl = document.getElementById('tv-karaoke-title');
      const tvkArtistEl = document.getElementById('tv-karaoke-artist');
      const tvCoverSync = document.getElementById('tv-cover');
      const prevTvkTitleIn = tvkTitleEl ? tvkTitleEl.querySelector(':scope > .riff-slot-in') : null;
      const prevTvkArtistIn = tvkArtistEl ? tvkArtistEl.querySelector(':scope > .riff-slot-in') : null;
      const prevTvkTitleKey = tvkTitleEl ? tvkTitleEl._slotKey : undefined;
      const prevTvkArtistKey = tvkArtistEl ? tvkArtistEl._slotKey : undefined;
      const sameTvkTitle = Boolean(tvkTitleEl && prevTvkTitleKey === slotTitleKey && prevTvkTitleIn);
      const sameTvkArtist = Boolean(tvkArtistEl && prevTvkArtistKey === slotArtistKey && prevTvkArtistIn);

      if (!sameTvkTitle || !sameTvkArtist) {
        const prevTvkTitleHtml = prevTvkTitleIn ? prevTvkTitleIn.innerHTML : (tvkTitleEl ? tvkTitleEl.innerHTML : '');
        const prevTvkArtistHtml = prevTvkArtistIn ? prevTvkArtistIn.innerHTML : (tvkArtistEl ? tvkArtistEl.innerHTML : '');
        const prevTvkTitleText = (prevTvkTitleIn ? prevTvkTitleIn.textContent : (tvkTitleEl ? tvkTitleEl.textContent : '') || '').trim();
        const prevTvkArtistText = (prevTvkArtistIn ? prevTvkArtistIn.textContent : (tvkArtistEl ? tvkArtistEl.textContent : '') || '').trim();

        updateTvKaraokeMeta({ skipText: true });

        if (tvCoverSync && thumb && tvCoverSync.dataset.loadedThumb !== thumb) {
          tvCoverSync.dataset.loadedThumb = thumb;
          tvCoverSync.referrerPolicy = 'no-referrer';
          tvCoverSync.decoding = 'async';
          tvCoverSync.src = thumb;
        } else if (tvCoverSync && !thumb) {
          delete tvCoverSync.dataset.loadedThumb;
        }

        if (tvkTitleEl) {
          if (sameTvkTitle) {
            if (!tvkTitleEl.querySelector(':scope > .riff-slot-in') && prevTvkTitleHtml) {
              const restored = document.createElement('span');
              restored.className = 'riff-slot-item riff-slot-in';
              restored.innerHTML = prevTvkTitleHtml;
              tvkTitleEl.textContent = '';
              tvkTitleEl.appendChild(restored);
              tvkTitleEl._slotKey = prevTvkTitleKey;
            }
          } else {
            if (!tvkTitleEl.querySelector(':scope > .riff-slot-in') && prevTvkTitleHtml && prevTvkTitleText && prevTvkTitleText !== slotTrackTitle) {
              const restored = document.createElement('span');
              restored.className = 'riff-slot-item riff-slot-in';
              restored.innerHTML = prevTvkTitleHtml;
              tvkTitleEl.textContent = '';
              tvkTitleEl.appendChild(restored);
              tvkTitleEl._slotKey = prevTvkTitleKey !== undefined ? prevTvkTitleKey : ('seed|' + prevTvkTitleText);
            }
            const nextHtml = '<span class="tvk-title-inner">' + escapeHtml(slotTrackTitle) + '</span>';
            riffSlotSwap(tvkTitleEl, (s) => { s.innerHTML = nextHtml; }, slotTitleKey, slotDir);
          }
        }
        if (tvkArtistEl) {
          if (sameTvkArtist) {
            if (!tvkArtistEl.querySelector(':scope > .riff-slot-in') && prevTvkArtistHtml) {
              const restored = document.createElement('span');
              restored.className = 'riff-slot-item riff-slot-in';
              restored.innerHTML = prevTvkArtistHtml;
              tvkArtistEl.textContent = '';
              tvkArtistEl.appendChild(restored);
              tvkArtistEl._slotKey = prevTvkArtistKey;
            }
          } else {
            if (!tvkArtistEl.querySelector(':scope > .riff-slot-in') && prevTvkArtistHtml && prevTvkArtistText && prevTvkArtistText !== slotTrackArtist) {
              const restored = document.createElement('span');
              restored.className = 'riff-slot-item riff-slot-in';
              restored.innerHTML = prevTvkArtistHtml;
              tvkArtistEl.textContent = '';
              tvkArtistEl.appendChild(restored);
              tvkArtistEl._slotKey = prevTvkArtistKey !== undefined ? prevTvkArtistKey : ('seed|' + prevTvkArtistText);
            }
            riffSlotSwap(tvkArtistEl, (s) => {
              renderClickableArtists(s, track.artist, track);
              const expNode = typeof window.createExplicitBadgeNode === 'function'
                ? window.createExplicitBadgeNode(track)
                : (typeof isTrackExplicit === 'function' && isTrackExplicit(track) ? (() => { const b = document.createElement('span'); b.className = 'explicit-badge'; b.setAttribute('data-tooltip', 'Explicit'); b.textContent = 'E'; return b; })() : null);
              if (expNode) s.prepend(expNode);
            }, slotArtistKey, slotDir);
          }
          if (typeof window.applyArtistAvatar === 'function') {
            window.applyArtistAvatar(tvkArtistEl, track.artist, track, 22);
          }
        }
      } else if (tvCoverSync && thumb && tvCoverSync.dataset.loadedThumb !== thumb) {
        tvCoverSync.dataset.loadedThumb = thumb;
        tvCoverSync.referrerPolicy = 'no-referrer';
        tvCoverSync.decoding = 'async';
        tvCoverSync.src = thumb;
      }
    } else {
      const tvCoverSync = document.getElementById('tv-cover');
      if (tvCoverSync && thumb && tvCoverSync.dataset.loadedThumb !== thumb) {
        tvCoverSync.dataset.loadedThumb = thumb;
        tvCoverSync.referrerPolicy = 'no-referrer';
        tvCoverSync.decoding = 'async';
        tvCoverSync.src = thumb;
      }
    }
    requestAnimationFrame(() => {
      const pick = (n) => (n && (n.querySelector(':scope > .riff-slot-in') || n));
      updateTextFade(pick(el.rightPanelTitle));
      updateTextFade(pick(el.rightPanelArtist));
      updateTextFade(pick(el.playbarTitle));
      updateTextFade(pick(el.playbarArtist));
      updateTextFade(pick(document.getElementById('tv-karaoke-artist')));
    });
  }

  function updateRightPanelGradientColor(thumbUrl) {
    const panel = el.rightPanel || document.getElementById('right-panel');
    if (!panel) return;
    const reqToken = (window._rpGradToken = (window._rpGradToken || 0) + 1);
    const setNeutralGray = () => {
      panel.style.removeProperty('--rp-grad-top');
      panel.style.removeProperty('--rp-grad-mid');
    };
    if (!thumbUrl) {
      setNeutralGray();
      return;
    }
    analyzeCover(thumbUrl).then(analysis => {
      if (reqToken !== window._rpGradToken) return;
      const activeThumb = (state.currentTrack && (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(state.currentTrack) : state.currentTrack.thumbnail)) || '';
      if (activeThumb !== thumbUrl) return;
      if (!analysis || analysis.saturation < 0.14 || analysis.luminance < 0.06 || analysis.luminance > 0.88) {
        setNeutralGray();
        return;
      }
      const c = hexToRgb(analysis.accent || '#ffffff');
      panel.style.setProperty('--rp-grad-top', 'rgba(' + c.r + ', ' + c.g + ', ' + c.b + ', 0.24)');
      panel.style.setProperty('--rp-grad-mid', 'rgba(' + c.r + ', ' + c.g + ', ' + c.b + ', 0.08)');
    }).catch(() => {
      if (reqToken !== window._rpGradToken) return;
      setNeutralGray();
    });
  }

  function updateRightPanelBanner(thumbUrl) {
    const banner = document.getElementById('right-panel-banner');
    if (!banner) return;
    const trackArt = state.currentTrack ? getTrackArt(state.currentTrack) : {};
    const trackBanner = trackArt.banner || null;
    const hasPerTrackBanner = !!trackBanner;
    if ((!getAdv('banners', true) || !getAdv('track_banners', false)) && !hasPerTrackBanner) {
      banner.style.display = 'none';
      if (state.isTvKaraokeOpen) syncTvBanner();
      return;
    }
    banner.style.display = '';
    const bannerImg = banner.querySelector('.banner-image') || banner;
    const globalMedia = localStorage.getItem('riff_banner_media');
    const mediaToUse = trackBanner || globalMedia || thumbUrl;

    const hasCustomFx = !!(trackArt.bannerCustomFx || (trackArt.bannerFx && trackArt.bannerFx.enabled));
    if (hasCustomFx) {
      const isPerf = document.body.classList.contains('perf');
      const bBlur = isPerf ? 0 : (trackArt.bannerBlur !== undefined ? trackArt.bannerBlur : (trackArt.bannerFx && trackArt.bannerFx.blur !== undefined ? trackArt.bannerFx.blur : 3));
      const bOpacity = trackArt.bannerOpacity !== undefined ? (trackArt.bannerOpacity / 100) : (trackArt.bannerFx && trackArt.bannerFx.opacity !== undefined ? (trackArt.bannerFx.opacity / 100) : 1);
      const bFade = trackArt.bannerFade !== undefined ? trackArt.bannerFade : (trackArt.bannerFx && trackArt.bannerFx.fade !== undefined ? trackArt.bannerFx.fade : 100);
      banner.style.setProperty('--banner-blur', `${bBlur}px`);
      banner.style.setProperty('--banner-opacity', `${bOpacity}`);
      banner.style.setProperty('--banner-fade-base', `${bFade}%`);
      banner.style.setProperty('--banner-fade-end', `${bFade}%`);
    } else {
      banner.style.removeProperty('--banner-blur');
      banner.style.removeProperty('--banner-opacity');
      banner.style.removeProperty('--banner-fade-base');
      banner.style.removeProperty('--banner-fade-end');
    }

    if (!mediaToUse) {
      banner.classList.add('fading-out');
      setTimeout(() => {
        bannerImg.style.backgroundImage = 'none';
        const vid = banner.querySelector('video.banner-video');
        if (vid) vid.remove();
        banner.style.opacity = '0';
        banner.classList.remove('fading-out');
        if (state.isTvKaraokeOpen) syncTvBanner();
      }, 300);
      if (state.isTvKaraokeOpen) syncTvBanner();
      return;
    }

    const isVideo = /\.(mp4|webm)($|\?)/i.test(mediaToUse);
    if (isVideo) {
      bannerImg.style.backgroundImage = 'none';
      let vid = banner.querySelector('video.banner-video');
      if (!vid) {
        vid = document.createElement('video');
        vid.className = 'banner-video';
        vid.autoplay = true;
        vid.loop = true;
        vid.muted = true;
        vid.playsInline = true;
        banner.appendChild(vid);
      }
      vid.onerror = () => {
        if (trackBanner && state.currentTrack) {
          setTrackArt(state.currentTrack, { banner: undefined });
          updateRightPanelBanner(thumbUrl);
        } else {
          banner.style.opacity = '0';
          if (state.isTvKaraokeOpen) syncTvBanner();
        }
      };
      if (vid.src !== mediaToUse) {
        vid.src = mediaToUse;
        vid.play().catch(() => {});
      }
      banner.style.opacity = '1';
      if (state.isTvKaraokeOpen) syncTvBanner();
      return;
    }

    const vid = banner.querySelector('video.banner-video');
    if (vid) vid.remove();

    if (banner.dataset.currentBannerUrl === mediaToUse && banner.style.opacity === '1') {
      return;
    }
    banner.dataset.currentBannerUrl = mediaToUse;

    const img = new Image();
    img.src = mediaToUse;
    img.onload = () => {
      banner.classList.add('fading-out');
      setTimeout(() => {
        bannerImg.style.backgroundImage = `url("${mediaToUse}")`;
        banner.classList.remove('fading-out');
        banner.style.opacity = '1';
        if (state.isTvKaraokeOpen) syncTvBanner();
      }, 150);
    };
    img.onerror = () => {
      if (trackBanner && state.currentTrack) {
        setTrackArt(state.currentTrack, { banner: undefined });
        updateRightPanelBanner(thumbUrl);
      } else {
        banner.style.opacity = '0';
        if (state.isTvKaraokeOpen) syncTvBanner();
      }
    };
    if (state.isTvKaraokeOpen) syncTvBanner();
  }

  function getTrackPlatformInfo(track) {
    if (isStaticTikTokTrack(track) || (track && track.platform === 'tiktok')) {
      return {
        id: 'tiktok',
        name: 'TikTok',
        svg: '<svg width="16" height="16" viewBox="0 0 24 24"><path fill="#25F4EE" d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.24 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z" transform="translate(1, 1)"/><path fill="#FE2C55" d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.24 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z" transform="translate(-1, -1)"/><path fill="#FFFFFF" d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.24 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"/></svg>'
      };
    }
    let p = (track && track.platform) || (state && state.platform) || 'ytmusic';
    if (track && (track.platform === 'local' || track.isLocal || String(track.id || '').startsWith('local_') || (track.url && (track.url.startsWith('file:') || track.url.startsWith('/'))))) {
      p = 'local';
    } else if (track && track.url) {
      if (track.url.includes('soundcloud.com')) p = 'soundcloud';
      else if (track.url.includes('music.youtube.com')) p = 'ytmusic';
      else if (track.url.includes('youtube.com') || track.url.includes('youtu.be')) p = (track.platform === 'youtube') ? 'youtube' : (p === 'youtube' ? 'youtube' : 'ytmusic');
    }
    if (p === 'soundcloud') {
      return {
        id: 'soundcloud',
        name: 'SoundCloud',
        svg: '<svg width="16" height="16" viewBox="0 0 24 24"><circle cx="12" cy="12" r="12" fill="#FF5500"/><path fill="#FFFFFF" d="M11.5 15.5c0 .3-.2.5-.5.5s-.5-.2-.5-.5v-5c0-.3.2-.5.5-.5s.5.2.5.5v5zm-2.2 0c0 .3-.2.5-.5.5s-.5-.2-.5-.5v-3.5c0-.3.2-.5.5-.5s.5.2.5.5v3.5zm-2.2 0c0 .3-.2.5-.5.5s-.5-.2-.5-.5v-2c0-.3.2-.5.5-.5s.5.2.5.5v2zm11.9-.5c0 1.7-1.3 3-3 3h-3.5v-6.8c.6-.5 1.4-.9 2.3-.9 1.9 0 3.5 1.4 3.8 3.3.3-.1.6-.2.9-.2 1.2 0 2.2 1 2.2 2.2z" transform="translate(-1,-1)"/></svg>'
      };
    }
    if (p === 'youtube') {
      return {
        id: 'youtube',
        name: 'YouTube',
        svg: '<svg width="16" height="16" viewBox="0 0 24 24"><path fill="#FF0033" d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2C0 8.1 0 12 0 12s0 3.9.5 5.8a3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1c.5-1.9.5-5.8.5-5.8s0-3.9-.5-5.8z"/><polygon fill="#FFFFFF" points="9.5,15.5 15.8,12 9.5,8.5"/></svg>'
      };
    }
    if (p === 'local') {
      return {
        id: 'local',
        name: 'Local file',
        svg: '<svg width="16" height="16" viewBox="0 0 24 24" fill="#6DD58C"><path d="M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/></svg>'
      };
    }
    return {
      id: 'ytmusic',
      name: 'YouTube Music',
      svg: '<svg width="16" height="16" viewBox="0 0 24 24"><circle cx="12" cy="12" r="12" fill="#FF0033"/><circle cx="12" cy="12" r="7.2" fill="none" stroke="#FFFFFF" stroke-width="1.5"/><polygon fill="#FFFFFF" points="10.2,15 15.2,12 10.2,9"/></svg>'
    };
  }

  function getTrackSourceBadgeHtml(track) {
    const info = getTrackPlatformInfo(track);
    return `<span class="track-source-logo-badge" data-tooltip="${escapeHtml(info.name)}">${info.svg}</span>`;
  }

  var currentCreditsToken = 0;

  function flipAnimate(elements, mutateFn, duration = 380) {
    const validElements = (elements || []).filter(item => item && item.getBoundingClientRect);
    const firstRects = new Map();
    validElements.forEach(item => {
      firstRects.set(item, item.getBoundingClientRect());
    });

    validElements.forEach(item => {
      item.style.transition = 'none';
      item.style.transform = 'none';
    });

    if (typeof mutateFn === 'function') {
      mutateFn();
    }

    const animatingElements = [];
    validElements.forEach(item => {
      const first = firstRects.get(item);
      const last = item.getBoundingClientRect();
      if (!first || !last) return;
      if ((first.width === 0 && first.height === 0) || (last.width === 0 && last.height === 0)) return;

      const dx = first.left - last.left;
      const dy = first.top - last.top;

      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
        item.style.transform = `translate(${dx}px, ${dy}px)`;
        animatingElements.push(item);
      } else {
        item.style.transform = '';
        item.style.transition = '';
      }
    });

    if (animatingElements.length === 0) return;

    animatingElements.forEach(item => item.offsetHeight);

    requestAnimationFrame(() => {
      animatingElements.forEach(item => {
        item.style.transition = `transform ${duration}ms cubic-bezier(0.2, 0, 0, 1)`;
        item.style.transform = '';

        let cleaned = false;
        const cleanUp = () => {
          if (cleaned) return;
          cleaned = true;
          item.removeEventListener('transitionend', onEnd);
          item.style.transition = '';
          item.style.transform = '';
        };
        const onEnd = (e) => {
          if (e.target !== item || e.propertyName !== 'transform') return;
          cleanUp();
        };
        item.addEventListener('transitionend', onEnd);
        setTimeout(cleanUp, duration + 50);
      });
    });
  }


function closeSbInlinePresets() {
  const sheet = document.getElementById('sb-inline-presets-sheet');
  if (sheet) sheet.classList.remove('open');
  const btn = document.getElementById('btn-sb-presets');
  if (btn) btn.classList.remove('active');
}
window.closeSbInlinePresets = closeSbInlinePresets;

function ensureUiPackStyles() {}
window.ensureUiPackStyles = ensureUiPackStyles;
function ensureAboutSupportStyles() {}
window.ensureAboutSupportStyles = ensureAboutSupportStyles;

  function updateRowFade(row) {
    if (!row) return;
    const maxScroll = Math.max(0, row.scrollWidth - row.clientWidth);
    const hasLeft = row.scrollLeft > 4;
    const hasRight = maxScroll > 4 && row.scrollLeft < maxScroll - 4;
    row.classList.toggle('fade-left', hasLeft);
    row.classList.toggle('fade-right', hasRight);
  }
  window.updateRowFade = updateRowFade;

  var HORIZONTAL_CAROUSEL_SEL = '.sp-row, .hd-row, .comm-row, .sp-chart-row, .sp-fresh-row, .search-albums-row, .search-playlists-row, .fav-artists-row, .horizontal-scroll, .shelf-row, .artist-shelf, .discover-row, #sp-community, #sp-similar-artists, #sp-made, #sp-chart, #sp-something-new, #sp-artists, #saved-albums-grid, #artist-albums-grid, #artist-albums-shelf, .artist-albums-shelf, #search-albums-container .search-albums-row, #search-playlists-container .search-playlists-row';

  function bindHorizontalWheel(row) {
    if (!row || row._wheelBound || row.classList.contains('home-compact-grid') || row.id === 'sp-quick' || row.id === 'sp-trend') return;
    row._wheelBound = true;
    row.style.scrollBehavior = 'auto';

    let fadeRaf = 0;
    const scheduleRowFade = () => {
      if (fadeRaf) return;
      fadeRaf = requestAnimationFrame(() => {
        fadeRaf = 0;
        updateRowFade(row);
      });
    };
    row.addEventListener('scroll', scheduleRowFade, { passive: true });
    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(scheduleRowFade).observe(row);
    }
    if (typeof MutationObserver === 'function') {
      new MutationObserver(scheduleRowFade).observe(row, { childList: true });
    }
    scheduleRowFade();

    let isDown = false;
    let startX = 0;
    let lastX = 0;
    let lastTime = 0;
    let scrollStart = 0;
    let velocity = 0;
    let inertiaRaf = 0;
    let dragged = false;
    let suppressClickUntil = 0;

    const stopInertia = () => {
      if (inertiaRaf) {
        cancelAnimationFrame(inertiaRaf);
        inertiaRaf = 0;
      }
      velocity = 0;
    };

    const startInertia = () => {
      if (inertiaRaf) cancelAnimationFrame(inertiaRaf);
      const step = () => {
        const prev = row.scrollLeft;
        row.scrollLeft += velocity;
        velocity *= 0.94;
        if (Math.abs(velocity) < 0.4 || Math.abs(row.scrollLeft - prev) < 0.1) {
          inertiaRaf = 0;
          velocity = 0;
          return;
        }
        inertiaRaf = requestAnimationFrame(step);
      };
      inertiaRaf = requestAnimationFrame(step);
    };

    row.addEventListener('wheel', (e) => {
      stopInertia();
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) {
        e.preventDefault();
        row.scrollLeft += (e.deltaX || e.deltaY);
      }
    }, { passive: false });

    row.addEventListener('pointerdown', () => {
      stopInertia();
    }, { passive: true });

    row.addEventListener('dragstart', (e) => e.preventDefault());

    let moveRaf = 0;
    let pendingPageX = 0;

    const flushMouseMove = () => {
      moveRaf = 0;
      if (!isDown) return;
      const walk = pendingPageX - startX;
      if (Math.abs(walk) > 5) {
        dragged = true;
      }
      const now = performance.now();
      const dt = Math.max(1, now - lastTime);
      const dx = pendingPageX - lastX;
      const instVelocity = Math.max(-85, Math.min(85, (-dx / dt) * 16.67));
      velocity = velocity * 0.35 + instVelocity * 0.65;
      lastX = pendingPageX;
      lastTime = now;
      row.style.scrollBehavior = 'auto';
      row.scrollLeft = scrollStart - walk;
    };

    const onMouseMove = (e) => {
      if (!isDown) return;
      pendingPageX = e.pageX;
      if (!moveRaf) {
        moveRaf = requestAnimationFrame(flushMouseMove);
      }
    };

    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      if (moveRaf) {
        cancelAnimationFrame(moveRaf);
        moveRaf = 0;
      }
      if (!isDown) return;
      isDown = false;
      const elapsed = performance.now() - lastTime;
      if (elapsed > 90) velocity = 0;
      if (dragged) {
        suppressClickUntil = performance.now() + 180;
        if (Math.abs(velocity) >= 0.4 && !document.body.classList.contains('perf')) {
          startInertia();
        }
      } else {
        velocity = 0;
      }
      setTimeout(() => { dragged = false; }, 60);
    };

    row.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      stopInertia();
      isDown = true;
      dragged = false;
      startX = e.pageX;
      lastX = e.pageX;
      lastTime = performance.now();
      scrollStart = row.scrollLeft;
      row.style.scrollBehavior = 'auto';
      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    });

    row.addEventListener('click', (e) => {
      if (dragged || performance.now() < suppressClickUntil) {
        e.preventDefault();
        e.stopPropagation();
        dragged = false;
      }
    }, true);
  }
  window.bindHorizontalWheel = bindHorizontalWheel;

  if (!window._horizontalDragDelegated) {
    window._horizontalDragDelegated = true;
    document.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      const row = e.target && e.target.closest ? e.target.closest(HORIZONTAL_CAROUSEL_SEL) : null;
      if (row && !row._wheelBound) bindHorizontalWheel(row);
    }, true);
  }

  function attachAllHorizontalScroll(root = document) {
    (root || document).querySelectorAll(HORIZONTAL_CAROUSEL_SEL).forEach(bindHorizontalWheel);
  }
  window.attachAllHorizontalScroll = attachAllHorizontalScroll;

  var DEFAULT_SPINNER_SHAPE_PATH = 'M-148.0,-0.0L-142.9,-10.0L-138.6,-19.5L-136.1,-28.9L-135.0,-38.7L-135.3,-49.2L-135.0,-60.1L-132.9,-70.7L-129.1,-80.7L-123.7,-89.9L-116.8,-98.0L-108.6,-104.9L-99.4,-110.3L-89.2,-114.2L-78.5,-116.4L-68.6,-118.8L-59.7,-122.4L-51.5,-127.4L-43.5,-134.0L-35.1,-140.7L-25.7,-145.9L-15.7,-149.4L-5.3,-151.1L5.3,-151.1L15.7,-149.4L25.7,-145.9L35.1,-140.7L43.5,-134.0L51.5,-127.4L59.7,-122.4L68.6,-118.8L78.5,-116.4L89.2,-114.2L99.4,-110.3L108.6,-104.9L116.8,-98.0L123.7,-89.9L129.1,-80.7L132.9,-70.7L135.0,-60.1L135.3,-49.2L135.0,-38.7L136.1,-28.9L138.6,-19.5L142.9,-10.0L148.0,0.0L151.6,10.6L153.1,21.5L152.8,32.5L150.6,43.2L146.6,53.4L140.9,62.8L133.6,71.1L124.9,78.1L116.5,84.6L109.6,92.0L103.9,100.4L99.3,110.3L94.2,120.6L87.6,129.8L79.4,137.6L70.1,143.7L59.9,148.2L49.0,150.7L37.7,151.3L26.4,149.8L15.4,146.9L5.1,145.2L-5.1,145.2L-15.4,146.9L-26.4,149.8L-37.7,151.3L-49.0,150.7L-59.9,148.2L-70.1,143.7L-79.4,137.6L-87.6,129.8L-94.2,120.6L-99.3,110.3L-103.9,100.4L-109.6,92.0L-116.5,84.6L-124.9,78.1L-133.6,71.1L-140.9,62.8L-146.6,53.4L-150.6,43.2L-152.8,32.5L-153.1,21.5L-151.6,10.6Z';


  async function fetchAlbumsForSearch(query, token) {
    let container = document.getElementById('search-albums-container');
    if (!container) {
      const artistContainer = document.getElementById('search-artist-card-container');
      if (artistContainer && artistContainer.parentNode) {
        container = document.createElement('div');
        container.id = 'search-albums-container';
        artistContainer.parentNode.insertBefore(container, artistContainer.nextSibling);
      }
    }
    if (!container) return;

    try {
      const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/albums/search?q=${encodeURIComponent(query)}`);
      const data = await res.json();
      if (state.searchToken !== token) return;
      if (!data || !data.success || !Array.isArray(data.albums) || data.albums.length === 0) {
        container.innerHTML = '';
        return;
      }

      const albums = data.albums;
      container.innerHTML = `
        <div class="search-albums-section">
          <div class="section-sub-header">
            <h3 data-i18n>${typeof t === 'function' ? t('Albums') : 'Albums'}</h3>
          </div>
          <div class="search-albums-row">
            ${albums.map(album => {
              const sub = album.year ? `${escapeHtml(album.artist)} · ${escapeHtml(album.year)}` : escapeHtml(album.artist || '');
              return `
                <div class="search-album-card" role="button" tabindex="0">
                  ${album.cover ? `<img class="search-album-cover" src="${escapeHtml(album.cover)}" alt="${escapeHtml(album.title)}" loading="lazy" onerror="this.style.display='none'" />` : '<div class="search-album-cover" style="display:flex;align-items:center;justify-content:center;background:var(--md-sys-color-surface-container-high);"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color:var(--md-sys-color-outline);"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg></div>'}
                  <div class="search-album-info">
                    <span class="search-album-title" data-tooltip="${escapeHtml(album.title)}">${escapeHtml(album.title)}</span>
                    <span class="search-album-sub" data-tooltip="${sub}">${sub}</span>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;

      const row = container.querySelector('.search-albums-row');
      if (row) {
        bindHorizontalWheel(row);
        requestAnimationFrame(() => updateRowFade(row));
      }

      const cards = container.querySelectorAll('.search-album-card');
      cards.forEach((card, idx) => {
        const album = albums[idx];
        if (!album) return;
        card.addEventListener('click', () => openAlbum(album));
        card.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            openAlbum(album);
          }
        });
      });
      if (typeof applySearchFilter === 'function') applySearchFilter(currentSearchFilter);
    } catch (e) {
      if (state.searchToken === token && container) {
        container.innerHTML = '';
      }
    }
  }

  async function fetchPlaylistsForSearch(query, token) {
    let container = document.getElementById('search-playlists-container');
    if (!container) {
      const albumsContainer = document.getElementById('search-albums-container');
      if (albumsContainer && albumsContainer.parentNode) {
        container = document.createElement('div');
        container.id = 'search-playlists-container';
        albumsContainer.parentNode.insertBefore(container, albumsContainer.nextSibling);
      }
    }
    if (!container) return;

    try {
      const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/playlists/search?q=${encodeURIComponent(query)}`);
      const data = await res.json();
      if (state.searchToken !== token) return;
      if (!data || !data.success || !Array.isArray(data.playlists) || data.playlists.length === 0) {
        container.innerHTML = '';
        return;
      }

      const playlists = data.playlists;
      container.innerHTML = `
        <div class="search-albums-section search-playlists-section">
          <div class="section-sub-header">
            <h3 data-i18n>${typeof t === 'function' ? t('Playlists') : 'Playlists'}</h3>
          </div>
          <div class="search-albums-row search-playlists-row">
            ${playlists.map((pl, idx) => {
              const sub = pl.author ? `By ${escapeHtml(pl.author)}` : (pl.trackCount ? `${pl.trackCount} songs` : 'Playlist');
              const isSaved = Array.isArray(state.playlists) && state.playlists.some(p => (pl.url && p.syncUrl === pl.url) || (p.name && p.name.toLowerCase() === (pl.title || '').toLowerCase() && p.tracks && p.tracks.length > 0));
              const addTitle = isSaved ? (typeof t === 'function' ? t('Added to library') : 'Added to library') : (typeof t === 'function' ? t('Add to library') : 'Add to library');
              return `
                <div class="search-album-card search-playlist-card" role="button" tabindex="0">
                  <div class="search-playlist-cover-wrap">
                    ${pl.cover ? `<img class="search-album-cover" src="${escapeHtml(pl.cover)}" alt="${escapeHtml(pl.title)}" loading="lazy" onerror="this.style.display='none'" />` : '<div class="search-album-cover" style="display:flex;align-items:center;justify-content:center;background:var(--md-sys-color-surface-container-high);"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color:var(--md-sys-color-outline);"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg></div>'}
                    <button class="search-playlist-add-btn${isSaved ? ' saved' : ''}" type="button" data-tooltip="${escapeHtml(addTitle)}" aria-label="${escapeHtml(addTitle)}">
                      ${isSaved ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>' : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>'}
                    </button>
                  </div>
                  <div class="search-album-info">
                    <span class="search-album-title" data-tooltip="${escapeHtml(pl.title)}">${escapeHtml(pl.title)}</span>
                    <span class="search-album-sub" data-tooltip="${sub}">${sub}</span>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;

      const row = container.querySelector('.search-playlists-row');
      if (row) {
        bindHorizontalWheel(row);
        requestAnimationFrame(() => updateRowFade(row));
      }

      const cards = container.querySelectorAll('.search-playlist-card');
      cards.forEach((card, idx) => {
        const pl = playlists[idx];
        if (!pl) return;

        const addBtn = card.querySelector('.search-playlist-add-btn');
        if (addBtn) {
          addBtn.addEventListener('click', async (e) => {
            e.stopPropagation();
            e.preventDefault();
            if (addBtn.classList.contains('saved') || addBtn.disabled) return;
            addBtn.disabled = true;
            addBtn.style.opacity = '1';
            addBtn.innerHTML = `<svg class="riff-g-spinner sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" pathLength="100" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>`;
            try {
              const pRes = await fetch(`http://127.0.0.1:${state.serverPort}/api/playlist-import?url=${encodeURIComponent(pl.url)}`);
              const pData = await pRes.json();
              if (pData && pData.success && Array.isArray(pData.tracks) && pData.tracks.length > 0) {
                createPlaylist(pData.name || pl.title || 'Playlist', pData.tracks, pData.cover || pl.cover || '', {
                  syncEnabled: false,
                  importedPlatform: 'spotify',
                  importedAt: Date.now(),
                  skipOpen: true
                });
                addBtn.classList.add('saved');
                addBtn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
                const doneTitle = typeof t === 'function' ? t('Added to library') : 'Added to library';
                addBtn.setAttribute('data-tooltip', doneTitle);
                addBtn.setAttribute('aria-label', doneTitle);
              } else {
                addBtn.disabled = false;
                addBtn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>';
                showToast(pData?.error || 'Could not import playlist');
              }
            } catch (err) {
              addBtn.disabled = false;
              addBtn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>';
              showToast('Failed to import playlist');
            }
          });
        }

        const clickHandler = () => {
          openAlbum({
            id: pl.id || ('remote_pl_' + encodeURIComponent(pl.url || pl.title || '')),
            title: pl.title || 'Playlist',
            artist: pl.author || 'Public Playlist',
            cover: pl.cover || '',
            trackCount: pl.trackCount || 0,
            type: 'Playlist',
            remotePlaylistUrl: pl.url
          });
        };
        card.addEventListener('click', clickHandler);
        card.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            clickHandler();
          }
        });
      });
      if (typeof applySearchFilter === 'function') applySearchFilter(currentSearchFilter);
    } catch (e) {
      if (state.searchToken === token && container) {
        container.innerHTML = '';
      }
    }
  }

  function easeInOutCubicFn(x) {
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }

  function buildTrackListSkeletonHtml(count = 6) {
    const widths = ['clamp(120px, 18%, 250px)', 'clamp(150px, 24%, 310px)', 'clamp(105px, 15%, 210px)', 'clamp(140px, 21%, 280px)', 'clamp(125px, 19%, 260px)', 'clamp(115px, 17%, 230px)', 'clamp(155px, 23%, 300px)', 'clamp(130px, 20%, 270px)'];
    const subWidths = ['clamp(75px, 11%, 145px)', 'clamp(95px, 14%, 185px)', 'clamp(68px, 10%, 130px)', 'clamp(88px, 13%, 170px)', 'clamp(80px, 12%, 155px)', 'clamp(72px, 10.5%, 140px)', 'clamp(98px, 14.5%, 190px)', 'clamp(78px, 11.5%, 150px)'];
    let rows = '';
    for (let i = 0; i < count; i++) {
      rows += `<div class="riff-skel-track-row"><div class="riff-skel riff-skel-track-cover"></div><div class="riff-skel-track-meta"><div class="riff-skel riff-skel-line" style="width:${widths[i % widths.length]};"></div><div class="riff-skel riff-skel-line sm" style="width:${subWidths[i % subWidths.length]};"></div></div><div class="riff-skel riff-skel-dur"></div></div>`;
    }
    return `<div class="riff-skel-track-list" aria-hidden="true">${rows}</div>`;
  }
  window.buildTrackListSkeletonHtml = buildTrackListSkeletonHtml;

  function renderTrackListSkeleton(container, count = 6) {
    if (!container) return;
    container.innerHTML = buildTrackListSkeletonHtml(count);
  }
  window.renderTrackListSkeleton = renderTrackListSkeleton;

  function renderCarouselCardSkeleton(container, count = 8) {
    if (!container) return;
    const widths = [74, 62, 80, 68, 72, 60, 76, 64];
    let html = '';
    for (let i = 0; i < count; i++) {
      html += `<div class="riff-skel-album-card sp-skel-card" aria-hidden="true"><div class="riff-skel riff-skel-album-cover"></div><div class="riff-skel riff-skel-line" style="width:${widths[i % widths.length]}%;margin-top:8px;"></div><div class="riff-skel riff-skel-line sm" style="width:48%;margin-top:4px;"></div></div>`;
    }
    container.innerHTML = html;
  }
  window.renderCarouselCardSkeleton = renderCarouselCardSkeleton;

  function renderHomeCompactSkeleton(container, count = 10) {
    if (!container) return;
    container.className = 'home-compact-grid';
    const widths = [62, 54, 70, 48, 66, 58, 52, 68, 60, 50];
    const subWidths = [38, 44, 34, 40, 36, 42, 32, 46, 38, 35];
    let html = '';
    for (let i = 0; i < count; i++) {
      html += `<div class="riff-skel-compact-row" aria-hidden="true"><div class="riff-skel riff-skel-compact-cover"></div><div class="riff-skel-compact-meta"><div class="riff-skel riff-skel-line" style="width:${widths[i % widths.length]}%;"></div><div class="riff-skel riff-skel-line sm" style="width:${subWidths[i % subWidths.length]}%;"></div></div><div class="riff-skel riff-skel-dur"></div></div>`;
    }
    container.innerHTML = html;
  }
  window.renderHomeCompactSkeleton = renderHomeCompactSkeleton;

  function renderAlbumShelfSkeleton(container, count = 6) {
    if (!container) return;
    const widths = [74, 62, 80, 68, 72, 60];
    let html = '';
    for (let i = 0; i < count; i++) {
      html += `<div class="riff-skel-album-card" aria-hidden="true"><div class="riff-skel riff-skel-album-cover"></div><div class="riff-skel riff-skel-line" style="width:${widths[i % widths.length]}%;margin-top:10px;"></div><div class="riff-skel riff-skel-line sm" style="width:48%;margin-top:6px;"></div></div>`;
    }
    container.innerHTML = html;
  }
  window.renderAlbumShelfSkeleton = renderAlbumShelfSkeleton;

  function renderArtistShelfSkeleton(container, count = 6) {
    if (!container) return;
    const widths = [68, 56, 74, 62, 64, 58];
    let html = '';
    for (let i = 0; i < count; i++) {
      html += `<div class="riff-skel-artist-card" aria-hidden="true"><div class="riff-skel riff-skel-artist-avatar"></div><div class="riff-skel riff-skel-line" style="width:${widths[i % widths.length]}%;margin-top:10px;"></div><div class="riff-skel riff-skel-line sm" style="width:46%;margin-top:6px;"></div></div>`;
    }
    container.innerHTML = html;
  }
  window.renderArtistShelfSkeleton = renderArtistShelfSkeleton;

  function getGoogleSpinnerHtml(sizeClass = 'lg') {
    return `<svg class="riff-g-spinner ${sizeClass}" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" pathLength="100" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>`;
  }
  window.getGoogleSpinnerHtml = getGoogleSpinnerHtml;

  function renderM3SearchLoader(container, size = 96) {
    if (!container) return;
    const szClass = size && size <= 40 ? 'md' : 'lg';
    container.innerHTML = `
      <div class="m3-search-loader-wrap">
        <div class="m3-search-shape-stage" style="display:flex;align-items:center;justify-content:center;padding:36px 0;">
          ${getGoogleSpinnerHtml(szClass)}
          <div class="m3-search-error-icon">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
          </div>
        </div>
        <div class="m3-search-error-slot"></div>
      </div>
    `;
    if (typeof refreshCachedSpinners === 'function') refreshCachedSpinners();
    const stage = container.querySelector('.m3-search-shape-stage');
    const stateObj = {
      stopping: false,
      stopStart: 0,
      stopped: false
    };
    container._m3LoaderState = stateObj;

    stateObj.triggerGearStop = () => {
      if (stateObj.stopping) return;
      stateObj.stopping = true;
      stateObj.stopStart = performance.now();
      if (stage) stage.classList.add('is-error');
    };
  }

  var cachedSpinners = [];
  function refreshCachedSpinners() {
    const nodes = document.querySelectorAll('.m3-btn-shape-spinner');
    cachedSpinners = [];
    const defaultD = (function() {
      const S = window.RiffShapes;
      if (S && typeof S.ready === 'function' && S.ready()) {
        const a = S.spinnerProfile ? S.spinnerProfile(0) : S.profile(0);
        const K = S.K || 360;
        let d = '';
        for (let k = 0; k < K; k += 4) {
          const th = -Math.PI + (Math.PI * 2 * k) / K;
          const r = a[k];
          d += `${k === 0 ? 'M' : 'L'}${(Math.cos(th) * r).toFixed(1)},${(Math.sin(th) * r).toFixed(1)}`;
        }
        return d + 'Z';
      }
      return DEFAULT_SPINNER_SHAPE_PATH;
    })();

    for (let i = 0; i < nodes.length; i++) {
      const svg = nodes[i];
      const path = svg.querySelector('path') || svg.firstElementChild;
      if (path && !path.getAttribute('d')) {
        path.setAttribute('d', defaultD);
      }
      cachedSpinners.push({ svg, path });
    }
  }
  window.refreshCachedSpinners = refreshCachedSpinners;

  function startButtonShapeSpinners() {
     
     
    refreshCachedSpinners();
  }
  startButtonShapeSpinners();

  function stopM3SearchLoaderWithError(container, errMessage) {
    if (!container) return;
    if (!container.querySelector('.m3-search-loader-wrap')) {
      renderM3SearchLoader(container, 96);
    }
    const st = container._m3LoaderState;
    if (st && typeof st.triggerGearStop === 'function') {
      st.triggerGearStop();
    }
    const slot = container.querySelector('.m3-search-error-slot');
    if (!slot) return;
    const cleanErr = String(errMessage || 'Unknown network or extractor error').trim();
    slot.innerHTML = `
      <div class="m3-search-error-box">
        <div class="m3-search-error-title">Error while fetching tracks. Please report this to GitHub WITH logs / diagnostics.</div>
        <div class="m3-search-error-detail">${escapeHtml(cleanErr)}</div>
        <div style="display:flex;gap:8px;margin-top:4px;">
          <button type="button" class="btn-pill-primary" id="btn-copy-search-err" style="height:34px;padding:0 16px;font-size:12.5px;">Copy error & diagnostics</button>
        </div>
      </div>
    `;
    const copyBtn = slot.querySelector('#btn-copy-search-err');
    if (copyBtn) {
      copyBtn.addEventListener('click', async () => {
        let diag = '';
        try {
          if (window.electronAPI && typeof window.electronAPI.getDiagnostics === 'function') {
            diag = await window.electronAPI.getDiagnostics();
          }
        } catch (_) {}
        const fullReport = `Search Error: ${cleanErr}\nQuery: ${state.searchQuery || ''}\nPlatform: ${state.platform || ''}\n\n${diag}`.trim();
        try {
          await navigator.clipboard.writeText(fullReport);
        } catch (_) {}
      });
    }
  }



  function getSearchTopResultPlayMarkup() {
    const playLabel = typeof t === 'function' ? t('Play') : 'Play';
    return `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="none" class="solar solar-play-bold"><path d="M20.4086 9.35258C22.5305 10.5065 22.5305 13.4935 20.4086 14.6474L7.59662 21.6145C5.53435 22.736 3 21.2763 3 18.9671L3 5.0329C3 2.72368 5.53435 1.26402 7.59661 2.38548L20.4086 9.35258Z" fill="currentColor"/></svg><span data-i18n>${escapeHtml(playLabel)}</span>`;
  }

  function ensureSearchLayoutDOM() {
    const root = document.getElementById('search-results-container');
    if (!root) return null;

    let spotifyTop = document.getElementById('search-spotify-top');
    if (!spotifyTop) {
      spotifyTop = document.createElement('div');
      spotifyTop.id = 'search-spotify-top';
      spotifyTop.className = 'search-spotify-top-section';
      spotifyTop.innerHTML = `
        <div class="search-top-result-col" id="search-top-result-col"></div>
        <div class="search-top-songs-col" id="search-top-songs-col">
          <div class="section-sub-header"><h3 data-i18n>${typeof t === 'function' ? t('Songs') : 'Songs'}</h3></div>
          <div class="search-top-songs-list" id="search-top-songs-list"></div>
        </div>
      `;
    }

    const topResultCol = spotifyTop.querySelector('#search-top-result-col');
    if (topResultCol && !topResultCol._riffTopPlayObserver) {
      const syncPlayBtn = () => {
        const playBtn = topResultCol.querySelector('.search-top-result-play-btn');
        if (playBtn && playBtn.dataset.riffPlayUpgraded !== '1') {
          playBtn.dataset.riffPlayUpgraded = '1';
          playBtn.innerHTML = getSearchTopResultPlayMarkup();
        }
      };
      const obs = new MutationObserver(() => {
        syncPlayBtn();
      });
      obs.observe(topResultCol, { childList: true, subtree: true });
      topResultCol._riffTopPlayObserver = obs;
    }

    const chips = document.getElementById('search-filter-chips');
    const tracksList = document.getElementById('search-tracks-list');
    let albums = document.getElementById('search-albums-container');
    if (!albums) {
      albums = document.createElement('div');
      albums.id = 'search-albums-container';
    }
    let playlists = document.getElementById('search-playlists-container');
    if (!playlists) {
      playlists = document.createElement('div');
      playlists.id = 'search-playlists-container';
    }

    if (chips && chips.nextSibling !== spotifyTop) {
      chips.parentNode.insertBefore(spotifyTop, chips.nextSibling);
    }
    if (spotifyTop && tracksList && spotifyTop.nextSibling !== tracksList) {
      spotifyTop.parentNode.insertBefore(tracksList, spotifyTop.nextSibling);
    }
    if (tracksList && albums && tracksList.nextSibling !== albums) {
      tracksList.parentNode.insertBefore(albums, tracksList.nextSibling);
    }
    if (albums && playlists && albums.nextSibling !== playlists) {
      albums.parentNode.insertBefore(playlists, albums.nextSibling);
    }

    return { root, spotifyTop, tracksList, albums, playlists };
  }

  function renderSpotifySearchResults(tracks, query, searchToken) {
    if (state.searchToken !== searchToken) return;
    const dom = ensureSearchLayoutDOM();
    if (!dom || !Array.isArray(tracks) || tracks.length === 0) {
      if (el.searchTracksList) renderTracks(el.searchTracksList, tracks || [], 'search');
      return;
    }

    const topTrack = tracks[0];
    const topCol = document.getElementById('search-top-result-col');
    if (topCol) {
      const topThumb = getTrackThumbUrl(topTrack);
      topCol.innerHTML = `
        <div class="section-sub-header">
          <h3 data-i18n>${typeof t === 'function' ? t('Top result') : 'Top result'}</h3>
        </div>
        <div class="search-top-result-card" id="search-top-result-card" role="button" tabindex="0">
          <img class="search-top-result-cover" src="${escapeHtml(topThumb)}" alt="${escapeHtml(topTrack.title || '')}" onerror="this.style.display='none'" />
          <span class="search-top-result-title" data-tooltip="${escapeHtml(topTrack.title || '')}">${escapeHtml(topTrack.title || 'untitled')}</span>
          <div class="search-top-result-meta">
            <span>Song \u2022 ${escapeHtml(topTrack.artist || 'Unknown Artist')}</span>
          </div>
          <button type="button" class="search-top-result-play-btn" data-riff-play-upgraded="1" aria-label="Play">${getSearchTopResultPlayMarkup()}</button>
        </div>
      `;
      const card = document.getElementById('search-top-result-card');
      if (card) {
        if (topThumb && typeof getCoverDominantColors === 'function') {
          getCoverDominantColors(topThumb).then((colors) => {
            const currentCard = document.getElementById('search-top-result-card');
            const c1 = colors && colors[0];
            if (currentCard && c1) {
              currentCard.style.background = `radial-gradient(circle at 100% 100%, color-mix(in srgb, ${c1} 38%, var(--md-sys-color-surface-container, #1e1e1e)) 0%, var(--md-sys-color-surface-container, #1e1e1e) 65%)`;
            }
          }).catch(() => {});
        }
        card.addEventListener('click', () => {
          const exactList = tracks.map(x => ({ ...x, exact: true, source: x.platform || state.platform }));
          state.currentTrackContext = 'search';
          playTrack(exactList[0], exactList, 0, 'search');
        });
      }
    }

    const topSongsList = document.getElementById('search-top-songs-list');
    if (topSongsList) {
      topSongsList.innerHTML = '';
      const top4 = tracks.slice(0, 4);
      const frag = document.createDocumentFragment();
      const currentCanonicalId = state.currentTrack ? (getTrackCanonicalId(state.currentTrack) || state.currentTrack.id) : null;
      top4.forEach((t, i) => {
        const row = createTrackRow(t, i, currentCanonicalId, 'search', tracks, topSongsList);
        frag.appendChild(row);
      });
      topSongsList.appendChild(frag);
    }

    if (el.searchTracksList) {
      const restTracks = tracks.length > 4 ? tracks.slice(4) : tracks;
      renderTracks(el.searchTracksList, restTracks, 'search');
    }

    if (typeof applySearchFilter === 'function') applySearchFilter(currentSearchFilter);
  }

  async function performSearch(query) {
    const q = String(query || '').trim();
    if (!q) return;
    if (typeof openQuickSearchWithQuery === 'function') {
      openQuickSearchWithQuery(q);
    }
  }

  if (el.mainContent) {
    el.mainContent.addEventListener('scroll', async () => {
      const isSearchShowing = (el.searchResults && !el.searchResults.classList.contains('hidden')) || (el.searchResultsContainer && !el.searchResultsContainer.classList.contains('hidden'));
      if (state.currentView === 'discover' && isSearchShowing) {
        if (el.mainContent.scrollTop + el.mainContent.clientHeight >= el.mainContent.scrollHeight - 280) {
          if (state.searchHasMore && !state.searchLoadingMore && state.searchQuery) {
            state.searchLoadingMore = true;
            try {
              const searchPlat = getSearchApiPlatform();
              const sortParam = searchSortMode === 'plays' ? 'plays' : 'relevance';
              const reqToken = state.searchToken;
              const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/search?q=${encodeURIComponent(state.searchQuery)}&platform=${searchPlat}&limit=12&offset=${state.searchOffset}&sort=${sortParam}`);
              const moreData = await res.json();
              if (state.searchToken !== reqToken) return;
              if (moreData && moreData.success && Array.isArray(moreData.tracks) && moreData.tracks.length > 0) {
                const moreTracks = moreData.tracks;
                markSearch(moreTracks);
                const currentCanonicalId = state.currentTrack ? getTrackCanonicalId(state.currentTrack) : '';
                const startIdx = (state.searchResults || []).length;
                state.searchResults = (state.searchResults || []).concat(moreTracks);
                if (el.searchTracksList) el.searchTracksList._virtualTracks = state.searchResults;
                if (el.searchTracksList) {
                  const fragment = document.createDocumentFragment();
                  moreTracks.forEach((t, i) => {
                    const row = createTrackRow(t, startIdx + i, currentCanonicalId, 'search', state.searchResults, el.searchTracksList);
                    fragment.appendChild(row);
                  });
                  el.searchTracksList.appendChild(fragment);
                  if (typeof applySearchFilter === 'function') applySearchFilter(currentSearchFilter);
                }
                state.searchOffset += moreTracks.length;
                state.searchHasMore = !!moreData.hasMore;
                prefetchVisibleTracks(moreTracks);
              } else {
                state.searchHasMore = false;
              }
            } catch (err) {
              console.error('Infinite scroll search error:', err);
            } finally {
              state.searchLoadingMore = false;
            }
          }
        }
      }
    }, { passive: true });
  }


  var explicitTrackCache = window.explicitTrackCache || new Set();
  window.explicitTrackCache = explicitTrackCache;


  function getCtxTipCount() {
    const raw = parseInt(localStorage.getItem('riff_ctx_tip_v2') || '0', 10);
    return Number.isFinite(raw) ? raw : 0;
  }

  function setCtxTipCount(val) {
    try { localStorage.setItem('riff_ctx_tip_v2', String(val)); } catch (_) {}
  }

  function ensureTrackHoverTipEl() {
    if (!tgTipEl) {
      tgTipEl = document.createElement('div');
      tgTipEl.className = 'riff-tg-tip';
      document.body.appendChild(tgTipEl);
    }
    tgTipEl.textContent = typeof t === 'function' ? t('Tip: press right mouse button to see more features') : 'Tip: press right mouse button to see more features';
    return tgTipEl;
  }

  function bindTrackHoverTip(row, track) {
    if (!row) return;
    let lastClientX = 0;

    row.addEventListener('pointermove', (e) => {
      lastClientX = e.clientX;
    }, { passive: true });

    row.addEventListener('mouseenter', (e) => {
      lastClientX = e.clientX;
      if (getCtxTipCount() >= 3) return;
      if (ctxMenuEl && ctxMenuEl.classList.contains('open')) return;

      if (tgTipDwellTimer) clearTimeout(tgTipDwellTimer);
      if (tgTipCountTimer) clearTimeout(tgTipCountTimer);
      if (tgTipHideTimer) clearTimeout(tgTipHideTimer);

      tgTipDwellTimer = setTimeout(() => {
        if (getCtxTipCount() >= 3) return;
        if (ctxMenuEl && ctxMenuEl.classList.contains('open')) return;

        const tip = ensureTrackHoverTipEl();
        const r = row.getBoundingClientRect();
        const x = Math.min(window.innerWidth - 300, Math.max(16, (lastClientX || r.left + 80) + 12));
        const y = Math.max(12, r.top - 32);
        tip.style.left = `${x}px`;
        tip.style.top = `${y}px`;
        tip.classList.add('visible');

        const trackKey = String(track?.id || '') + '::' + String(track?.title || '');
        tgTipCountTimer = setTimeout(() => {
          const now = Date.now();
          if (trackKey !== lastCountedTrackKey && (now - lastCountedTipTs > 3500)) {
            lastCountedTrackKey = trackKey;
            lastCountedTipTs = now;
            setCtxTipCount(getCtxTipCount() + 1);
          }
        }, 800);

        tgTipHideTimer = setTimeout(() => {
          tip.classList.remove('visible');
        }, 2800);
      }, 420);
    });

    row.addEventListener('mouseleave', () => {
      if (tgTipDwellTimer) { clearTimeout(tgTipDwellTimer); tgTipDwellTimer = null; }
      if (tgTipCountTimer) { clearTimeout(tgTipCountTimer); tgTipCountTimer = null; }
      if (tgTipHideTimer) { clearTimeout(tgTipHideTimer); tgTipHideTimer = null; }
      if (tgTipEl) tgTipEl.classList.remove('visible');
    });
  }

  function closeTrackContextMenu() {
    if (ctxMenuEl) ctxMenuEl.classList.remove('open');
  }

  const CTX_SCROLL_CHEVRON_SVG = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>';

  function updateContextMenuScrollUI(scrollEl, chevronEl, fromScroll) {
    if (!scrollEl) return;
    const maxScroll = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
    const scrollable = maxScroll > 2;
    const top = scrollEl.scrollTop;
    const showTopMask = scrollable && top > 2;
    const showBottomMask = scrollable && top < maxScroll - 2;
    scrollEl.classList.toggle('is-scrollable', scrollable);
    scrollEl.classList.toggle('has-mask-top', showTopMask);
    scrollEl.classList.toggle('has-mask-bottom', showBottomMask);
    if (chevronEl) {
      if (fromScroll && top > 0) {
        scrollEl._chevronDismissed = true;
      }
      chevronEl.classList.toggle('visible', scrollable && !scrollEl._chevronDismissed);
    }
  }

  function resetContextMenuScrollHost() {
    ensureContextMenu();
    let scrollEl = ctxMenuEl.querySelector(':scope > .riff-ctx-scroll');
    let chevronEl = ctxMenuEl.querySelector(':scope > .riff-ctx-scroll-chevron');
    if (!scrollEl || !chevronEl) {
      ctxMenuEl.innerHTML = '';
      scrollEl = document.createElement('div');
      scrollEl.className = 'riff-ctx-scroll';
      chevronEl = document.createElement('div');
      chevronEl.className = 'riff-ctx-scroll-chevron';
      chevronEl.innerHTML = CTX_SCROLL_CHEVRON_SVG;
      scrollEl.addEventListener('scroll', () => {
        updateContextMenuScrollUI(scrollEl, chevronEl, true);
      }, { passive: true });
      ctxMenuEl.appendChild(scrollEl);
      ctxMenuEl.appendChild(chevronEl);
    }
    scrollEl.innerHTML = '';
    scrollEl.scrollTop = 0;
    scrollEl._chevronDismissed = false;
    scrollEl.classList.remove('is-scrollable', 'has-mask-top', 'has-mask-bottom');
    chevronEl.classList.remove('visible');
    return { scrollEl, chevronEl };
  }

  function extractTrackAlbumInfo(track) {
    if (!track || typeof track !== 'object') return null;
    const rawAlbum = track.album;
    const rawTitle = (typeof rawAlbum === 'string'
      ? rawAlbum
      : (rawAlbum && typeof rawAlbum === 'object' ? (rawAlbum.title || rawAlbum.name || '') : '')
    ).trim() || String(track.albumName || track.albumTitle || '').trim();
    const albumTitle = rawTitle.toLowerCase() === 'unknown album' ? '' : rawTitle;
    const rawId = String(
      track.albumId ||
      track.album_id ||
      track.albumBrowseId ||
      (rawAlbum && typeof rawAlbum === 'object' ? (rawAlbum.id || rawAlbum.browseId || rawAlbum.albumId) : '') ||
      ''
    ).trim();
    const albumId = (rawId && !rawId.startsWith('alb_track_')) ? rawId : '';
    const isLocalTrack = Boolean(track.platform === 'local' || track.isLocal || track.filePath || track.path || String(track.id || '').startsWith('local_'));
    if (!albumId && !albumTitle) return null;
    return {
      albumId,
      albumTitle,
      isLocalTrack,
      artist: String(track.artist || '').trim(),
      cover: typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(track) : (track.thumbnail || track.cover || '')
    };
  }

  function normalizeAlbumMatchText(val) {
    return String(val || '').toLowerCase().replace(/[\(\)\[\]\-–—]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function pickBestMatchingAlbum(candidates, albumTitle, artist) {
    if (!Array.isArray(candidates) || candidates.length === 0) return null;
    const normTitle = normalizeAlbumMatchText(albumTitle);
    const normArtist = normalizeAlbumMatchText(artist);
    let best = null;
    let bestScore = 0;
    for (let i = 0; i < candidates.length; i++) {
      const alb = candidates[i];
      if (!alb || !alb.id) continue;
      const sid = String(alb.id);
      if (sid.startsWith('alb_track_') || sid.startsWith('local_alb_')) continue;
      const candTitle = normalizeAlbumMatchText(alb.title || alb.name || '');
      const candArtist = normalizeAlbumMatchText(alb.artist || '');
      let score = 0;
      const titleExact = Boolean(normTitle && candTitle && candTitle === normTitle);
      const titlePartial = Boolean(normTitle && candTitle && (candTitle.includes(normTitle) || normTitle.includes(candTitle)));
      const artistMatch = Boolean(normArtist && candArtist && (candArtist === normArtist || candArtist.includes(normArtist) || normArtist.includes(candArtist)));
      if (titleExact) score += 70;
      else if (titlePartial) score += 35;
      if (artistMatch) score += 40;
      if (titleExact && artistMatch) score += 30;
      if (score > bestScore) {
        bestScore = score;
        best = alb;
      }
    }
    return bestScore >= 35 ? best : null;
  }

  async function openAlbumForTrack(track) {
    const albumOpener = typeof openAlbum === 'function' ? openAlbum : window.openAlbum;
    if (typeof albumOpener !== 'function') return;
    const info = extractTrackAlbumInfo(track);
    if (!info) return;

    if (info.isLocalTrack && info.albumTitle) {
      const localTracks = typeof getLocalTracksArray === 'function' ? getLocalTracksArray() : [];
      const titleLower = info.albumTitle.toLowerCase();
      const artistLower = info.artist.toLowerCase();
      let matched = localTracks.filter(t => t && String(t.album || '').trim().toLowerCase() === titleLower);
      if (artistLower && matched.length > 1) {
        const sameArtist = matched.filter(t => String(t.artist || '').trim().toLowerCase() === artistLower);
        if (sameArtist.length > 0) matched = sameArtist;
      }
      const deduped = [];
      const seen = new Set();
      (matched.length > 0 ? matched : [track]).forEach(t => {
        if (!t) return;
        const key = String(t.path || t.filePath || t.id || `${String(t.title || '').toLowerCase()}::${String(t.artist || '').toLowerCase()}`);
        if (seen.has(key)) return;
        seen.add(key);
        deduped.push(t);
      });
      deduped.sort((a, b) => {
        const discDiff = (Number(a.discNumber) || 1) - (Number(b.discNumber) || 1);
        if (discDiff !== 0) return discDiff;
        const numA = Number(a.trackNumber) || 0;
        const numB = Number(b.trackNumber) || 0;
        if (numA !== numB) {
          if (!numA) return 1;
          if (!numB) return -1;
          return numA - numB;
        }
        return String(a.title || '').localeCompare(String(b.title || ''), undefined, { sensitivity: 'base', numeric: true });
      });
      const orderedTracks = deduped.map((t, i) => ({ ...t, trackNumber: i + 1 }));
      albumOpener({
        id: 'local_alb_' + info.albumTitle,
        title: info.albumTitle,
        artist: info.artist,
        cover: info.cover,
        tracks: orderedTracks,
        trackCount: orderedTracks.length,
        type: 'Local Album'
      });
      return;
    }

    if (info.albumId) {
      albumOpener({
        id: info.albumId,
        title: info.albumTitle || track.title || 'Album',
        artist: info.artist,
        cover: info.cover,
        type: 'Album'
      });
      return;
    }

    const cachedPools = [];
    if (typeof getSavedAlbums === 'function') {
      const saved = getSavedAlbums();
      if (Array.isArray(saved)) cachedPools.push(...saved);
    }
    if (state.currentArtistData && Array.isArray(state.currentArtistData.albums)) {
      cachedPools.push(...state.currentArtistData.albums);
    }
    if (state.currentAlbum && state.currentAlbum.id) {
      cachedPools.push(state.currentAlbum);
    }
    try {
      if (typeof quickSearchState !== 'undefined' && quickSearchState && Array.isArray(quickSearchState.albums)) {
        cachedPools.push(...quickSearchState.albums);
      }
    } catch (_) {}

    const cachedMatch = pickBestMatchingAlbum(cachedPools, info.albumTitle, info.artist);
    if (cachedMatch) {
      track.albumId = cachedMatch.id;
      albumOpener(cachedMatch);
      return;
    }

    try {
      const queries = [];
      const primaryQ = [info.albumTitle, info.artist].filter(Boolean).join(' ').trim();
      if (primaryQ) queries.push(primaryQ);
      if (info.albumTitle && info.albumTitle !== primaryQ) queries.push(info.albumTitle);

      for (let qIdx = 0; qIdx < queries.length; qIdx++) {
        const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/albums/search?q=${encodeURIComponent(queries[qIdx])}`);
        const data = await res.json();
        if (data && data.success && Array.isArray(data.albums) && data.albums.length > 0) {
          const matched = pickBestMatchingAlbum(data.albums, info.albumTitle, info.artist);
          if (matched && matched.id) {
            track.albumId = matched.id;
            albumOpener(matched);
            return;
          }
        }
      }
    } catch (_) {}

    if (typeof showToast === 'function') {
      showToast(typeof t === 'function' ? t('Album not found') : 'Album not found', 'info');
    }
  }

  function ensureContextMenu() {
    if (!ctxMenuEl) {
      ctxMenuEl = document.createElement('div');
      ctxMenuEl.className = 'riff-ctx-menu';
      document.body.appendChild(ctxMenuEl);
      document.addEventListener('pointerdown', (ev) => {
        if (!ctxMenuEl || !ctxMenuEl.classList.contains('open')) return;
        if (performance.now() - ctxMenuOpenedAt < 180) return;
        if (ctxMenuEl.contains(ev.target)) return;
        closeTrackContextMenu();
      });
      window.addEventListener('wheel', (ev) => {
        if (!ctxMenuEl || !ctxMenuEl.classList.contains('open')) return;
        if (ctxMenuEl.contains(ev.target) || ctxMenuEl.matches(':hover')) return;
        closeTrackContextMenu();
      }, { passive: true });
      window.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape') closeTrackContextMenu();
      });
    }
    return ctxMenuEl;
  }

  function showInAppContextMenu(e, items) {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
    if (ctxMenuEl && ctxMenuEl.classList.contains('open')) {
      closeTrackContextMenu();
      return;
    }
    ctxMenuOpenedAt = performance.now();
    const { scrollEl, chevronEl } = resetContextMenuScrollHost();

    items.forEach((it) => {
      if (it.divider) {
        const div = document.createElement('div');
        div.className = 'riff-ctx-divider';
        scrollEl.appendChild(div);
        return;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'riff-ctx-item' + (it.active ? ' is-active' : '') + (it.danger ? ' danger' : '') + (it.rightIcon !== undefined ? ' has-right-icon' : '');
      const lbl = typeof t === 'function' ? t(it.label) : it.label;
      btn.innerHTML = `${it.icon || ''}<span class="riff-ctx-label">${lbl}</span>${it.rightIcon ? `<span class="riff-ctx-check-right">${it.rightIcon}</span>` : ''}`;
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        closeTrackContextMenu();
        it.action();
      });
      scrollEl.appendChild(btn);
    });

    ctxMenuEl.classList.remove('open');
    ctxMenuEl.style.left = '0px';
    ctxMenuEl.style.top = '0px';
    updateContextMenuScrollUI(scrollEl, chevronEl, false);
    const rect = ctxMenuEl.getBoundingClientRect();
    let clientX = e ? e.clientX : 0;
    let clientY = e ? e.clientY : 0;
    if ((!clientX && !clientY) && e && e.currentTarget) {
      const b = e.currentTarget.getBoundingClientRect();
      clientX = b.left;
      clientY = b.bottom + 4;
    }
    const posX = (clientX + rect.width + 12 > window.innerWidth) ? (clientX - rect.width) : clientX;
    const posY = (clientY + rect.height + 12 > window.innerHeight) ? (clientY - rect.height) : clientY;
    ctxMenuEl.style.left = `${Math.max(8, posX)}px`;
    ctxMenuEl.style.top = `${Math.max(8, posY)}px`;
    requestAnimationFrame(() => {
      if (ctxMenuEl) {
        ctxMenuEl.classList.add('open');
        updateContextMenuScrollUI(scrollEl, chevronEl, false);
      }
    });
  }


  function openPlaylistInAppMenu(e, plId) {
    const targetPlId = plId || state.currentPlaylistId;
    if (!targetPlId) return;
    const pinned = isPlaylistPinned(targetPlId);
    const items = [
      {
        id: 'pin-sidebar',
        active: pinned,
        label: pinned ? 'Unpin from sidebar' : 'Pin to sidebar',
        icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="' + (pinned ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 3h6l-1 7 3 3v2H7v-2l3-3-1-7z"/></svg>',
        action: () => togglePinPlaylist(targetPlId)
      },
      {
        id: 'add-local-files',
        label: 'Add local files',
        icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/><line x1="12" y1="11" x2="12" y2="17"/><line x1="9" y1="14" x2="15" y2="14"/></svg>',
        action: () => {
          if (typeof addLocalFilesToPlaylist === 'function') addLocalFilesToPlaylist(targetPlId);
        }
      },
      {
        id: 'rescan-source',
        label: 'Re-search streaming tracks',
        icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.5 2v6h-6"/><path d="M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/></svg>',
        action: () => {
          const pl = (state.playlists || []).find(p => p.id === targetPlId);
          if (!pl || !Array.isArray(pl.tracks)) return;
          rescanTracksToCurrentPlatform(pl.tracks, pl.name || 'Playlist', () => {
            localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists));
            renderPlaylistsList();
            if (state.currentView === 'playlist-detail' && state.currentPlaylistId === pl.id) {
              openPlaylistDetail(pl.id);
            }
          });
        }
      },
      {
        id: 'download',
        label: 'Download all',
        icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M12 1.25C11.5858 1.25 11.25 1.58579 11.25 2V12.9726L9.56944 11.0119C9.29988 10.6974 8.8264 10.661 8.51191 10.9306C8.19741 11.2001 8.16099 11.6736 8.43056 11.9881L11.4306 15.4881C11.573 15.6543 11.7811 15.75 12 15.75C12.2189 15.75 12.427 15.6543 12.5694 15.4881L15.5694 11.9881C15.839 11.6736 15.8026 11.2001 15.4881 10.9306C15.1736 10.661 14.7001 10.6974 14.4306 11.0119L12.75 12.9726L12.75 2C12.75 1.58579 12.4142 1.25 12 1.25Z" clip-rule="evenodd"/><path fill="currentColor" d="M14.25 9V9.37828C14.9836 9.11973 15.8312 9.2491 16.4642 9.79167C17.4077 10.6004 17.517 12.0208 16.7083 12.9643L13.7083 16.4643C13.2808 16.963 12.6568 17.25 12 17.25C11.3431 17.25 10.7191 16.963 10.2916 16.4643L7.29163 12.9643C6.48293 12.0208 6.5922 10.6004 7.53568 9.79167C8.16868 9.2491 9.01637 9.11973 9.74996 9.37828V9H8C5.17157 9 3.75736 9 2.87868 9.87868C2 10.7574 2 12.1716 2 15V16C2 18.8284 2 20.2426 2.87868 21.1213C3.75736 22 5.17157 22 7.99999 22H16C18.8284 22 20.2426 22 21.1213 21.1213C22 20.2426 22 18.8284 22 16V15C22 12.1716 22 10.7574 21.1213 9.87868C20.2426 9 18.8284 9 16 9H14.25Z"/></svg>',
        action: () => triggerPlaylistMenuAction('download', targetPlId)
      },
      {
        id: 'export',
        label: 'Export as JSON',
        icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>',
        action: () => triggerPlaylistMenuAction('export', targetPlId)
      },
      { divider: true },
      {
        id: 'delete',
        label: 'Delete playlist',
        danger: true,
        icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
        action: () => triggerPlaylistMenuAction('delete', targetPlId)
      }
    ];
    showInAppContextMenu(e, items);
  }
  window.openPlaylistInAppMenu = openPlaylistInAppMenu;

  function openAlbumInAppMenu(e, albumObj) {
    const curAlbum = albumObj || state.currentAlbum;
    if (!curAlbum) return;
    const items = [
      {
        id: 'download',
        label: 'Download all',
        icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
        action: () => openDownloadAllModal({ name: curAlbum.title || 'Album', tracks: curAlbum._tracks || [] })
      },
      {
        id: 'add-to-playlist',
        label: 'Add all to playlist',
        icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
        action: () => openAddToPlaylistModal(curAlbum._tracks || [])
      }
    ];
    showInAppContextMenu(e, items);
  }
  window.openAlbumInAppMenu = openAlbumInAppMenu;

  window.addEventListener('contextmenu', (ev) => {
    if (ctxMenuEl && ctxMenuEl.classList.contains('open')) {
      ev.preventDefault();
      ev.stopPropagation();
      closeTrackContextMenu();
      return;
    }
  }, true);


  function openTrackContextMenu(e, track, options = {}) {
    if (ctxMenuEl && ctxMenuEl.classList.contains('open')) {
      closeTrackContextMenu();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (!track) return;
    const capturedCurTime = (typeof options.timestamp === 'number' && Number.isFinite(options.timestamp))
      ? options.timestamp
      : ((state.currentTrack && isSameTrack(state.currentTrack, track) && el.nativeAudio) ? el.nativeAudio.currentTime : 0);
    ctxMenuOpenedAt = performance.now();
    setCtxTipCount(3);
    if (tgTipEl) tgTipEl.classList.remove('visible');

    ensureContextMenu();

    const isFav = typeof isTrackFavorited === 'function'
      ? isTrackFavorited(track)
      : state.favorites.some(f => (f.id && f.id === track.id) || (f.title === track.title && f.artist === track.artist));

    const ANIMATED_IMAGES_SVG = '<svg viewBox="0 -960 960 960" fill="currentColor"><path d="m460-380 280-180-280-180v360ZM320-240q-33 0-56.5-23.5T240-320v-480q0-33 23.5-56.5T320-880h480q33 0 56.5 23.5T880-800v480q0 33-23.5 56.5T800-240H320Zm0-80h480v-480H320v480ZM160-80q-33 0-56.5-23.5T80-160v-560h80v560h560v80H160Zm160-720v480-480Z"/></svg>';

      const favRecHandler = (options.row && typeof options.row._recAddHandler === 'function') ? options.row._recAddHandler : null;
      const favRecLabel = (options.row && options.row._recAddLabel) ? options.row._recAddLabel : 'Add to playlist';
      const items = [
      ...(favRecHandler ? [{
        id: 'rec-add',
        label: favRecLabel,
        icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>',
        action: () => {
          favRecHandler();
        }
      }] : []),
      {
        id: 'fav',
        active: isFav,
        label: isFav ? 'Remove from Favorites' : 'Favorite',
        icon: `<svg class="riff-heart-icon${isFav ? ' is-liked' : ''}" width="20" height="20" viewBox="0 0 24 24" fill="${isFav ? 'currentColor' : 'none'}"><path d="M12 20.6C11.15 20.6 10.22 19.9 9.15 19.04C6.15 16.66 2.25 14.08 2.25 9.25C2.25 5.95 4.85 3.5 7.95 3.5C9.78 3.5 11.22 4.38 12 5.65C12.78 4.38 14.22 3.5 16.05 3.5C19.15 3.5 21.75 5.95 21.75 9.25C21.75 14.08 17.85 16.66 14.85 19.04C13.78 19.9 12.85 20.6 12 20.6Z"/></svg>`,
        action: () => {
          const favBtn = options.row ? options.row.querySelector('.btn-fav, .btn-fav-track, .btn-row-fav') : null;
          if (favBtn) favBtn.click();
          else if (typeof toggleFavoriteTrack === 'function') toggleFavoriteTrack(track, options.row);
          else if (typeof toggleFavorite === 'function') toggleFavorite(track, options.row);
        }
      },
      {
        id: 'playlist',
        label: 'Add to playlist',
        icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M17.5 12.25C17.9142 12.25 18.25 12.5858 18.25 13V15.75H21C21.4142 15.75 21.75 16.0858 21.75 16.5C21.75 16.9142 21.4142 17.25 21 17.25H18.25V20C18.25 20.4142 17.9142 20.75 17.5 20.75C17.0858 20.75 16.75 20.4142 16.75 20V17.25H14C13.5858 17.25 13.25 16.9142 13.25 16.5C13.25 16.0858 13.5858 15.75 14 15.75H16.75V13C16.75 12.5858 17.0858 12.25 17.5 12.25Z"/><path fill="currentColor" d="M11 17.25C11.4142 17.25 11.75 17.5858 11.75 18C11.75 18.4142 11.4142 18.75 11 18.75H3C2.58579 18.75 2.25 18.4142 2.25 18C2.25 17.5858 2.58579 17.25 3 17.25H11Z"/><path fill="currentColor" d="M11 13.25C11.4142 13.25 11.75 13.5858 11.75 14C11.75 14.4142 11.4142 14.75 11 14.75H3C2.58579 14.75 2.25 14.4142 2.25 14C2.25 13.5858 2.58579 13.25 3 13.25H11Z"/><path fill="currentColor" d="M21 9.25C21.4142 9.25 21.75 9.58579 21.75 10C21.75 10.4142 21.4142 10.75 21 10.75H3C2.58579 10.75 2.25 10.4142 2.25 10C2.25 9.58579 2.58579 9.25 3 9.25H21Z"/><path fill="currentColor" d="M21 5.25C21.4142 5.25 21.75 5.58579 21.75 6C21.75 6.41421 21.4142 6.75 21 6.75H3C2.58579 6.75 2.25 6.41421 2.25 6C2.25 5.58579 2.58579 5.25 3 5.25H21Z"/></svg>',
        action: () => {
          if (typeof openAddToPlaylistModal === 'function') openAddToPlaylistModal(track);
        }
      },
      {
        id: 'play-next',
        label: 'Play next',
        icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M16.6598 14.6474C18.4467 13.4935 18.4467 10.5065 16.6598 9.35258L5.87083 2.38548C4.13419 1.26402 2 2.72368 2 5.0329V18.9671C2 21.2763 4.13419 22.736 5.87083 21.6145L16.6598 14.6474Z"/><path fill="currentColor" d="M22.75 5C22.75 4.58579 22.4142 4.25 22 4.25C21.5858 4.25 21.25 4.58579 21.25 5V19C21.25 19.4142 21.5858 19.75 22 19.75C22.4142 19.75 22.75 19.4142 22.75 19V5Z"/></svg>',
        action: () => {
          if (typeof playTrackNext === 'function') playTrackNext(track);
          else if (typeof window.playTrackNext === 'function') window.playTrackNext(track);
          else if (typeof addTrackToQueueNext === 'function') addTrackToQueueNext(track);
          else if (typeof window.addTrackToQueueNext === 'function') window.addTrackToQueueNext(track);
        }
      },
      {
        id: 'queue',
        label: 'Add to queue',
        icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M15.75 6C15.75 6.41421 15.4142 6.75 15 6.75H3C2.58579 6.75 2.25 6.41421 2.25 6C2.25 5.58579 2.58579 5.25 3 5.25H15C15.4142 5.25 15.75 5.58579 15.75 6Z" clip-rule="evenodd"/><path fill="currentColor" fill-rule="evenodd" d="M13.75 10C13.75 10.4142 13.4142 10.75 13 10.75H3C2.58579 10.75 2.25 10.4142 2.25 10C2.25 9.58579 2.58579 9.25 3 9.25H13C13.4142 9.25 13.75 9.58579 13.75 10Z" clip-rule="evenodd"/><path fill="currentColor" fill-rule="evenodd" d="M9.75 14C9.75 14.4142 9.41421 14.75 9 14.75H3C2.58579 14.75 2.25 14.4142 2.25 14C2.25 13.5858 2.58579 13.25 3 13.25H9C9.41421 13.25 9.75 13.5858 9.75 14Z" clip-rule="evenodd"/><path fill="currentColor" fill-rule="evenodd" d="M8.75 18C8.75 18.4142 8.41421 18.75 8 18.75H3C2.58579 18.75 2.25 18.4142 2.25 18C2.25 17.5858 2.58579 17.25 3 17.25H8C8.41421 17.25 8.75 17.5858 8.75 18Z" clip-rule="evenodd"/><path fill="currentColor" d="M17 7.25C17.4142 7.25 17.75 7.58579 17.75 8C17.75 9.79493 19.2051 11.25 21 11.25C21.4142 11.25 21.75 11.5858 21.75 12C21.75 12.4142 21.4142 12.75 21 12.75C19.7428 12.75 18.5997 12.2616 17.75 11.4641V16.5C17.75 18.2949 16.2949 19.75 14.5 19.75C12.7051 19.75 11.25 18.2949 11.25 16.5C11.25 14.7051 12.7051 13.25 14.5 13.25C15.1443 13.25 15.7449 13.4375 16.25 13.7609V8C16.25 7.58579 16.5858 7.25 17 7.25Z"/></svg>',
        action: () => addTrackToQueue(track)
      },
      ...((() => {
        const getVid = typeof getTrackRadioVideoId === 'function' ? getTrackRadioVideoId : window.getTrackRadioVideoId;
        const vid = typeof getVid === 'function'
          ? (getVid(track) || (state.currentTrack && isSameTrack(state.currentTrack, track) ? getVid(state.currentTrack) : ''))
          : '';
        if (!track || track.platform === 'local' || track.isLocal || track.filePath || track.path || !vid) return [];
        const isRu = String(localStorage.getItem('riff_ui_lang') || '').toLowerCase().startsWith('ru');
        const trLbl = typeof t === 'function' ? t('Start Radio') : 'Start Radio';
        const radioLabel = (trLbl && trLbl !== 'Start Radio') ? trLbl : (isRu ? 'Радио по треку' : 'Start Radio');
        return [{
          id: 'start-radio',
          label: radioLabel,
          icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M12 9.5A2.5 2.5 0 1 0 12 14.5A2.5 2.5 0 1 0 12 9.5Z"/><path fill="currentColor" d="M8.71 8.71A4.65 4.65 0 0 0 8.71 15.29A0.85 0.85 0 0 1 7.51 16.49A6.35 6.35 0 0 1 7.51 7.51A0.85 0.85 0 0 1 8.71 8.71Z"/><path fill="currentColor" d="M15.29 8.71A0.85 0.85 0 0 1 16.49 7.51A6.35 6.35 0 0 1 16.49 16.49A0.85 0.85 0 0 1 15.29 15.29A4.65 4.65 0 0 0 15.29 8.71Z"/><path fill="currentColor" d="M6.24 6.24A8.15 8.15 0 0 0 6.24 17.76A0.85 0.85 0 0 1 5.04 18.96A9.85 9.85 0 0 1 5.04 5.04A0.85 0.85 0 0 1 6.24 6.24Z"/><path fill="currentColor" d="M17.76 6.24A0.85 0.85 0 0 1 18.96 5.04A9.85 9.85 0 0 1 18.96 18.96A0.85 0.85 0 0 1 17.76 17.76A8.15 8.15 0 0 0 17.76 6.24Z"/></svg>',
          action: () => {
            if (typeof startTrackRadio === 'function') startTrackRadio(track);
            else if (typeof window.startTrackRadio === 'function') window.startTrackRadio(track);
          }
        }];
      })()),
      ...((() => {
        const albumInfo = extractTrackAlbumInfo(track);
        const albumOpener = typeof openAlbum === 'function' ? openAlbum : window.openAlbum;
        if (!albumInfo || typeof albumOpener !== 'function') return [];
        return [{
          id: 'open-album',
          label: typeof t === 'function' ? t('Open album') : 'Open album',
          icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M4.92893 19.0711C8.83418 22.9763 15.1658 22.9763 19.0711 19.0711C22.9763 15.1658 22.9763 8.83418 19.0711 4.92893C15.1658 1.02369 8.83418 1.02369 4.92893 4.92893C1.02369 8.83418 1.02369 15.1658 4.92893 19.0711ZM17.1265 6.87348C16.8336 6.58058 16.3588 6.58058 16.0659 6.87348C15.773 7.16637 15.773 7.64124 16.0659 7.93414C18.3114 10.1797 18.3114 13.8203 16.0659 16.0659C15.773 16.3588 15.773 16.8336 16.0659 17.1265C16.3588 17.4194 16.8336 17.4194 17.1265 17.1265C19.9578 14.2952 19.9578 9.70478 17.1265 6.87348ZM9.34835 9.34835C10.8128 7.88388 13.1872 7.88388 14.6517 9.34835C16.1161 10.8128 16.1161 13.1872 14.6517 14.6517C13.1872 16.1161 10.8128 16.1161 9.34835 14.6517C7.88388 13.1872 7.88388 10.8128 9.34835 9.34835ZM10.409 10.409C11.2877 9.53033 12.7123 9.53033 13.591 10.409C14.4697 11.2877 14.4697 12.7123 13.591 13.591C12.7123 14.4697 11.2877 14.4697 10.409 13.591C9.53033 12.7123 9.53033 11.2877 10.409 10.409ZM7.93414 7.93414C8.22703 7.64124 8.22703 7.16637 7.93414 6.87348C7.64124 6.58058 7.16637 6.58058 6.87348 6.87348C4.04217 9.70478 4.04217 14.2952 6.87348 17.1265C7.16637 17.4194 7.64124 17.4194 7.93414 17.1265C8.22703 16.8336 8.22703 16.3588 7.93414 16.0659C5.68862 13.8203 5.68862 10.1797 7.93414 7.93414Z" clip-rule="evenodd"/></svg>',
          action: () => {
            openAlbumForTrack(track);
          }
        }];
      })()),
      {
        id: 'add-sidebar-lib',
        active: isTrackInSidebarLibrary(track),
        label: isTrackInSidebarLibrary(track) ? 'Remove from library' : 'Add to library',
        icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M21 11.0975V16.0909C21 19.1875 21 20.7358 20.2659 21.4123C19.9158 21.735 19.4739 21.9377 19.0031 21.9915C18.016 22.1045 16.8633 21.0849 14.5578 19.0458C13.5388 18.1445 13.0292 17.6938 12.4397 17.5751C12.1494 17.5166 11.8506 17.5166 11.5603 17.5751C10.9708 17.6938 10.4612 18.1445 9.44216 19.0458C7.13673 21.0849 5.98402 22.1045 4.99692 21.9915C4.52615 21.9377 4.08421 21.735 3.73411 21.4123C3 20.7358 3 19.1875 3 16.0909V11.0975C3 6.80891 3 4.6646 4.31802 3.3323C5.63604 2 7.75736 2 12 2C16.2426 2 18.364 2 19.682 3.3323C21 4.6646 21 6.80891 21 11.0975ZM8.25 6C8.25 5.58579 8.58579 5.25 9 5.25H15C15.4142 5.25 15.75 5.58579 15.75 6C15.75 6.41421 15.4142 6.75 15 6.75H9C8.58579 6.75 8.25 6.41421 8.25 6Z" clip-rule="evenodd"/></svg>',
        action: () => toggleTrackInSidebarLibrary(track)
      },
      {
        id: 'pin-sidebar',
        active: isTrackPinnedToSidebar(track),
        label: isTrackPinnedToSidebar(track) ? 'Unpin from sidebar' : 'Pin to sidebar',
        icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M19.1835 7.80516L16.2188 4.83755C14.1921 2.8089 13.1788 1.79457 12.0904 2.03468C11.0021 2.2748 10.5086 3.62155 9.5217 6.31506L8.85373 8.1381C8.59063 8.85617 8.45908 9.2152 8.22239 9.49292C8.11619 9.61754 7.99536 9.72887 7.86251 9.82451C7.56644 10.0377 7.19811 10.1392 6.46145 10.3423C4.80107 10.8 3.97088 11.0289 3.65804 11.5721C3.5228 11.8069 3.45242 12.0735 3.45413 12.3446C3.45809 12.9715 4.06698 13.581 5.28476 14.8L6.69935 16.2163L2.22345 20.6964C1.92552 20.9946 1.92552 21.4782 2.22345 21.7764C2.52138 22.0746 3.00443 22.0746 3.30236 21.7764L7.77841 17.2961L9.24441 18.7635C10.4699 19.9902 11.0827 20.6036 11.7134 20.6045C11.9792 20.6049 12.2404 20.5358 12.4713 20.4041C13.0192 20.0914 13.2493 19.2551 13.7095 17.5825C13.9119 16.8472 14.013 16.4795 14.2254 16.1835C14.3184 16.054 14.4262 15.9358 14.5468 15.8314C14.8221 15.593 15.1788 15.459 15.8922 15.191L17.7362 14.4981C20.4 13.4973 21.7319 12.9969 21.9667 11.9115C22.2014 10.826 21.1954 9.81905 19.1835 7.80516Z"/></svg>',
        action: () => togglePinTrackToSidebar(track)
      },
      ...(currentPinScope() ? [{
        id: 'pin',
        active: isTrackPinned(track),
        label: isTrackPinned(track) ? 'Unpin' : 'Pin to top',
        icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M19.1835 7.80516L16.2188 4.83755C14.1921 2.8089 13.1788 1.79457 12.0904 2.03468C11.0021 2.2748 10.5086 3.62155 9.5217 6.31506L8.85373 8.1381C8.59063 8.85617 8.45908 9.2152 8.22239 9.49292C8.11619 9.61754 7.99536 9.72887 7.86251 9.82451C7.56644 10.0377 7.19811 10.1392 6.46145 10.3423C4.80107 10.8 3.97088 11.0289 3.65804 11.5721C3.5228 11.8069 3.45242 12.0735 3.45413 12.3446C3.45809 12.9715 4.06698 13.581 5.28476 14.8L6.69935 16.2163L2.22345 20.6964C1.92552 20.9946 1.92552 21.4782 2.22345 21.7764C2.52138 22.0746 3.00443 22.0746 3.30236 21.7764L7.77841 17.2961L9.24441 18.7635C10.4699 19.9902 11.0827 20.6036 11.7134 20.6045C11.9792 20.6049 12.2404 20.5358 12.4713 20.4041C13.0192 20.0914 13.2493 19.2551 13.7095 17.5825C13.9119 16.8472 14.013 16.4795 14.2254 16.1835C14.3184 16.054 14.4262 15.9358 14.5468 15.8314C14.8221 15.593 15.1788 15.459 15.8922 15.191L17.7362 14.4981C20.4 13.4973 21.7319 12.9969 21.9667 11.9115C22.2014 10.826 21.1954 9.81905 19.1835 7.80516Z"/></svg>',
        action: () => togglePinTrack(track)
      }] : []),
      {
        id: 'share',
        label: 'Share link',
        icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M17 2.25C18.7949 2.25 20.25 3.70507 20.25 5.5C20.25 7.29493 18.7949 8.75 17 8.75C16.1304 8.75 15.343 8.40587 14.7598 7.84961C13.1933 8.8679 11.6271 9.88698 10.0605 10.9053C10.1829 11.2474 10.25 11.6158 10.25 12C10.25 12.3843 10.182 12.7525 10.0596 13.0947C11.6262 14.1131 13.1931 15.1311 14.7598 16.1494C15.343 15.5934 16.1306 15.25 17 15.25C18.7949 15.25 20.25 16.7051 20.25 18.5C20.25 20.2949 18.7949 21.75 17 21.75C15.2051 21.75 13.75 20.2949 13.75 18.5C13.75 18.1158 13.8171 17.7474 13.9395 17.4053C12.3728 16.387 10.8059 15.3688 9.23926 14.3506C8.65611 14.9063 7.86912 15.25 7 15.25C5.20507 15.25 3.75 13.7949 3.75 12C3.75 10.2051 5.20507 8.75 7 8.75C7.86887 8.75 8.65616 9.09301 9.23926 9.64844C10.8059 8.63012 12.3728 7.61206 13.9395 6.59375C13.8173 6.25189 13.75 5.88385 13.75 5.5C13.75 3.70507 15.2051 2.25 17 2.25Z"/></svg>',
        action: () => {
          if (typeof executeCopyShareLink === 'function') executeCopyShareLink(track);
        }
      },
      {
        id: 'download',
        label: 'Download',
        icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M12 1.25C11.5858 1.25 11.25 1.58579 11.25 2V12.9726L9.56944 11.0119C9.29988 10.6974 8.8264 10.661 8.51191 10.9306C8.19741 11.2001 8.16099 11.6736 8.43056 11.9881L11.4306 15.4881C11.573 15.6543 11.7811 15.75 12 15.75C12.2189 15.75 12.427 15.6543 12.5694 15.4881L15.5694 11.9881C15.839 11.6736 15.8026 11.2001 15.4881 10.9306C15.1736 10.661 14.7001 10.6974 14.4306 11.0119L12.75 12.9726L12.75 2C12.75 1.58579 12.4142 1.25 12 1.25Z" clip-rule="evenodd"/><path fill="currentColor" d="M14.25 9V9.37828C14.9836 9.11973 15.8312 9.2491 16.4642 9.79167C17.4077 10.6004 17.517 12.0208 16.7083 12.9643L13.7083 16.4643C13.2808 16.963 12.6568 17.25 12 17.25C11.3431 17.25 10.7191 16.963 10.2916 16.4643L7.29163 12.9643C6.48293 12.0208 6.5922 10.6004 7.53568 9.79167C8.16868 9.2491 9.01637 9.11973 9.74996 9.37828V9H8C5.17157 9 3.75736 9 2.87868 9.87868C2 10.7574 2 12.1716 2 15V16C2 18.8284 2 20.2426 2.87868 21.1213C3.75736 22 5.17157 22 7.99999 22H16C18.8284 22 20.2426 22 21.1213 21.1213C22 20.2426 22 18.8284 22 16V15C22 12.1716 22 10.7574 21.1213 9.87868C20.2426 9 18.8284 9 16 9H14.25Z"/></svg>',
        action: () => {
          if (typeof openDownloadModalForTrack === 'function') openDownloadModalForTrack(track);
          else {
            const dlBtn = options.row ? options.row.querySelector('.btn-download, [data-tooltip*="Download"], [title*="Download"]') : null;
            if (dlBtn) dlBtn.click();
          }
        }
      },
      {
        id: 'banner',
        label: 'Change banner',
        icon: ANIMATED_IMAGES_SVG,
        action: () => {
          if (typeof openTrackArtModal === 'function') openTrackArtModal(track);
        }
      },
      {
        id: 'rename',
        label: 'Rename track',
        icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M21.1938 2.80624C22.2687 3.88124 22.2687 5.62415 21.1938 6.69914L20.6982 7.19469C20.5539 7.16345 20.3722 7.11589 20.1651 7.04404C19.6108 6.85172 18.8823 6.48827 18.197 5.803C17.5117 5.11774 17.1483 4.38923 16.956 3.8349C16.8841 3.62781 16.8366 3.44609 16.8053 3.30179L17.3009 2.80624C18.3759 1.73125 20.1188 1.73125 21.1938 2.80624Z"/><path fill="currentColor" d="M14.5801 13.3128C14.1761 13.7168 13.9741 13.9188 13.7513 14.0926C13.4886 14.2975 13.2043 14.4732 12.9035 14.6166C12.6485 14.7381 12.3775 14.8284 11.8354 15.0091L8.97709 15.9619C8.71035 16.0508 8.41626 15.9814 8.21744 15.7826C8.01862 15.5837 7.9492 15.2897 8.03811 15.0229L8.99089 12.1646C9.17157 11.6225 9.26191 11.3515 9.38344 11.0965C9.52679 10.7957 9.70249 10.5114 9.90743 10.2487C10.0812 10.0259 10.2832 9.82394 10.6872 9.41993L15.6033 4.50385C15.867 5.19804 16.3293 6.05663 17.1363 6.86366C17.9434 7.67069 18.802 8.13296 19.4962 8.39674L14.5801 13.3128Z"/><path fill="currentColor" d="M20.5355 20.5355C22 19.0711 22 16.714 22 12C22 10.4517 22 9.15774 21.9481 8.0661L15.586 14.4283C15.2347 14.7797 14.9708 15.0437 14.6738 15.2753C14.3252 15.5473 13.948 15.7804 13.5488 15.9706C13.2088 16.1327 12.8546 16.2506 12.3833 16.4076L9.45143 17.3849C8.64568 17.6535 7.75734 17.4438 7.15678 16.8432C6.55621 16.2427 6.34651 15.3543 6.61509 14.5486L7.59235 11.6167C7.74936 11.1454 7.86732 10.7912 8.02935 10.4512C8.21958 10.052 8.45272 9.6748 8.72466 9.32615C8.9563 9.02918 9.22032 8.76528 9.57173 8.41404L15.9339 2.05188C14.8423 2 13.5483 2 12 2C7.28595 2 4.92893 2 3.46447 3.46447C2 4.92893 2 7.28595 2 12C2 16.714 2 19.0711 3.46447 20.5355C4.92893 22 7.28595 22 12 22C16.714 22 19.0711 22 20.5355 20.5355Z"/></svg>',
        action: () => {
          if (typeof openRenameTrackModal === 'function') openRenameTrackModal(track);
          else if (el.renameTrackModal) {
            state.renamingTrack = track;
            if (el.renameTitleInput) el.renameTitleInput.value = track.title || '';
            if (el.renameArtistInput) el.renameArtistInput.value = track.artist || '';
            openModal(el.renameTrackModal);
          }
        }
      },
      ...(track && track.platform !== 'local' ? [(() => {
        const isCurrentPlaying = Boolean(state.currentTrack && isSameTrack(state.currentTrack, track));
        const activeMeta = (isCurrentPlaying ? (state.currentTrack._sourceMeta || track._sourceMeta) : track._sourceMeta) || null;
        if (isCurrentPlaying && activeMeta && !track._sourceMeta) {
          track._sourceMeta = activeMeta;
        }
        const isNonSearchTrack = true;
        const origTitle = activeMeta?.title || (isCurrentPlaying ? state.currentTrack.title : track.title) || '';
        const origThumb = activeMeta?.thumbnail || (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(isCurrentPlaying ? state.currentTrack : track) : (track.thumbnail || track.cover || ''));
        const srcPlatInfo = getTrackPlatformInfo({
          platform: activeMeta?.platform || (isCurrentPlaying ? state.currentTrack.platform : track.platform) || state.platform || 'ytmusic',
          url: activeMeta?.url || (isCurrentPlaying ? state.currentTrack.url : track.url) || '',
          id: activeMeta?.id || (isCurrentPlaying ? (state.currentTrack.resolvedYtId || state.currentTrack.id) : (track.resolvedYtId || track.id)) || ''
        });
        const iconSvg = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M12.0789 2.25C7.28537 2.25 3.34474 5.913 2.96052 10.5833H1.99999C1.69611 10.5833 1.42226 10.7667 1.30652 11.0477C1.19078 11.3287 1.25603 11.6517 1.47175 11.8657L3.15156 13.5324C3.44397 13.8225 3.91564 13.8225 4.20805 13.5324L5.88786 11.8657C6.10358 11.6517 6.16883 11.3287 6.05309 11.0477C5.93735 10.7667 5.6635 10.5833 5.35961 10.5833H4.46677C4.84649 6.75167 8.10476 3.75 12.0789 3.75C14.8484 3.75 17.2727 5.20845 18.6156 7.39279C18.8325 7.74565 19.2944 7.85585 19.6473 7.63892C20.0001 7.42199 20.1103 6.96007 19.8934 6.60721C18.287 3.99427 15.3873 2.25 12.0789 2.25Z"/><path fill="currentColor" d="M20.8411 10.4666C20.5489 10.1778 20.0788 10.1778 19.7867 10.4666L18.1004 12.1333C17.8841 12.3471 17.8183 12.6703 17.9339 12.9517C18.0495 13.233 18.3235 13.4167 18.6277 13.4167H19.5268C19.1455 17.2462 15.8759 20.25 11.8827 20.25C9.10023 20.25 6.66583 18.7903 5.31793 16.6061C5.10039 16.2536 4.6383 16.1442 4.2858 16.3618C3.93331 16.5793 3.8239 17.0414 4.04143 17.3939C5.65404 20.007 8.56403 21.75 11.8827 21.75C16.6906 21.75 20.6474 18.0892 21.0331 13.4167H22.0001C22.3043 13.4167 22.5783 13.233 22.6939 12.9517C22.8094 12.6703 22.7437 12.3471 22.5273 12.1333L20.8411 10.4666Z"/></svg>';
        
        return {
          id: 'reset-audio-source',
          label: 'Reset audio source',
          icon: iconSvg,
          isNonSearchTrack,
          isCurrentPlaying,
          origTitle,
          origThumb,
          sourcePlatformSvg: srcPlatInfo.svg,
          sourcePlatformName: srcPlatInfo.name,
          action: () => {
            resetTrackAudioSource(isCurrentPlaying ? state.currentTrack : track);
          }
        };
      })()] : []),
      {
        id: 'top-moment',
        label: (track && getTopMoment(track) !== null)
          ? (typeof t === 'function' ? t('Remove top moment') : 'Remove top moment')
          : `${typeof t === 'function' ? t('Set top moment here') : 'Set top moment here'} (${formatDuration(capturedCurTime)})`,
        icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M9.15316 5.40838C10.4198 3.13613 11.0531 2 12 2C12.9469 2 13.5802 3.13612 14.8468 5.40837L15.1745 5.99623C15.5345 6.64193 15.7144 6.96479 15.9951 7.17781C16.2757 7.39083 16.6251 7.4699 17.3241 7.62805L17.9605 7.77203C20.4201 8.32856 21.65 8.60682 21.9426 9.54773C22.2352 10.4886 21.3968 11.4691 19.7199 13.4299L19.2861 13.9372C18.8096 14.4944 18.5713 14.773 18.4641 15.1177C18.357 15.4624 18.393 15.8341 18.465 16.5776L18.5306 17.2544C18.7841 19.8706 18.9109 21.1787 18.1449 21.7602C17.3788 22.3417 16.2273 21.8115 13.9243 20.7512L13.3285 20.4768C12.6741 20.1755 12.3469 20.0248 12 20.0248C11.6531 20.0248 11.3259 20.1755 10.6715 20.4768L10.0757 20.7512C7.77268 21.8115 6.62118 22.3417 5.85515 21.7602C5.08912 21.1787 5.21588 19.8706 5.4694 17.2544L5.53498 16.5776C5.60703 15.8341 5.64305 15.4624 5.53586 15.1177C5.42868 14.773 5.19043 14.4944 4.71392 13.9372L4.2801 13.4299C2.60325 11.4691 1.76482 10.4886 2.05742 9.54773C2.35002 8.60682 3.57986 8.32856 6.03954 7.77203L6.67589 7.62805C7.37485 7.4699 7.72433 7.39083 8.00494 7.17781C8.28555 6.96479 8.46553 6.64194 8.82547 5.99623L9.15316 5.40838Z"/></svg>',
        action: () => {
          if (!track) return;
          if (getTopMoment(track) !== null) {
            removeTopMoment(track);
          } else {
            setTopMoment(track, capturedCurTime);
          }
        }
      }
    ];

    if (state.currentView === 'playlist-detail' && state.currentPlaylist && !state.currentPlaylist.isCommunityPreview) {
      items.push({ divider: true });
      items.push({
        id: 'remove-pl',
        danger: true,
        label: 'Remove from playlist',
        icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M2.75 6.16667C2.75 5.70644 3.09538 5.33335 3.52143 5.33335L6.18567 5.3329C6.71502 5.31841 7.18202 4.95482 7.36214 4.41691C7.36688 4.40277 7.37232 4.38532 7.39185 4.32203L7.50665 3.94993C7.5769 3.72179 7.6381 3.52303 7.72375 3.34536C8.06209 2.64349 8.68808 2.1561 9.41147 2.03132C9.59457 1.99973 9.78848 1.99987 10.0111 2.00002H13.4891C13.7117 1.99987 13.9056 1.99973 14.0887 2.03132C14.8121 2.1561 15.4381 2.64349 15.7764 3.34536C15.8621 3.52303 15.9233 3.72179 15.9935 3.94993L16.1083 4.32203C16.1279 4.38532 16.1333 4.40277 16.138 4.41691C16.3182 4.95482 16.8778 5.31886 17.4071 5.33335H19.9786C20.4046 5.33335 20.75 5.70644 20.75 6.16667C20.75 6.62691 20.4046 7 19.9786 7H3.52143C3.09538 7 2.75 6.62691 2.75 6.16667Z"/><path fill="currentColor" d="M11.6068 21.9998H12.3937C15.1012 21.9998 16.4549 21.9998 17.3351 21.1366C18.2153 20.2734 18.3054 18.8575 18.4855 16.0256L18.745 11.945C18.8427 10.4085 18.8916 9.6402 18.45 9.15335C18.0084 8.6665 17.2628 8.6665 15.7714 8.6665H8.22905C6.73771 8.6665 5.99204 8.6665 5.55047 9.15335C5.10891 9.6402 5.15777 10.4085 5.25549 11.945L5.515 16.0256C5.6951 18.8575 5.78515 20.2734 6.66534 21.1366C7.54553 21.9998 8.89927 21.9998 11.6068 21.9998Z"/></svg>',
        action: () => {
          const targetTrack = track || options.track;
          const targetId = targetTrack ? (targetTrack.id || targetTrack._id || (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(targetTrack) : null)) : null;
          const isPlaylistRow = Boolean(options.row && options.row.classList && options.row.classList.contains('track-row') && el.playlistTracksList && el.playlistTracksList.contains(options.row));
          const targetRow = isPlaylistRow ? options.row : null;
          const targetIdx = (isPlaylistRow && typeof options.index === 'number') ? options.index : -1;
          const delBtn = targetRow ? targetRow.querySelector('.btn-delete, .btn-remove, .btn-row-remove-playlist') : null;
          if (delBtn) {
            delBtn.click();
          } else if (targetTrack || targetId) {
            removeTrackFromCurrentPlaylist(targetId, targetRow, targetIdx, targetTrack);
          }
        }
      });
    } else if ((state.currentView === 'queue' || (options.row && options.row.dataset && options.row.dataset.rowContext === 'queue')) && typeof options.index === 'number') {
      items.push({ divider: true });
      items.push({
        id: 'remove-q',
        danger: true,
        label: 'Remove from queue',
        icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
        action: () => {
          removeTrackFromQueue(options.index, options.row);
        }
      });
    } else if (state.currentView === 'local' || (options.row && options.row.dataset && options.row.dataset.rowContext === 'local') || (track && track.platform === 'local')) {
      items.push({ divider: true });
      items.push({
        id: 'remove-local',
        danger: true,
        label: 'Remove from Riff',
        icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>',
        action: () => {
          removeTracksFromLocalLibrary([track]);
        }
      });
    }

    items.push({ divider: true });
    const trackBlocked = isTrackBlocked(track);
    items.push({
      id: 'block-track',
      danger: true,
      label: trackBlocked ? 'Unblock track' : 'Block track',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>',
      action: () => {
        toggleBlockTrack(track);
      }
    });
    if (track.artist) {
      const artistBlocked = isArtistBlocked(track.artist);
      items.push({
        id: 'block-artist',
        danger: true,
        label: artistBlocked ? 'Unblock artist' : 'Block artist',
        icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="18" y1="8" x2="23" y2="13"/><line x1="23" y1="8" x2="18" y2="13"/></svg>',
        action: () => {
          toggleBlockArtist(track.artist);
        }
      });
    }

    const { scrollEl, chevronEl } = resetContextMenuScrollHost();
    items.forEach((it) => {
      if (it.divider) {
        const div = document.createElement('div');
        div.className = 'riff-ctx-divider';
        scrollEl.appendChild(div);
        return;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'riff-ctx-item' + (it.active ? ' is-active' : '') + (it.danger ? ' danger' : '');
      const lbl = typeof t === 'function' ? t(it.label) : it.label;
      if (it.id === 'reset-audio-source' && it.isNonSearchTrack) {
        btn.innerHTML = `
          ${it.origThumb ? `<img class="riff-ctx-thumb" src="${escapeHtml(it.origThumb)}" alt="" style="width: 32px !important; height: 32px !important; min-width: 32px !important; min-height: 32px !important; border-radius: 4px !important; object-fit: cover !important; flex-shrink: 0 !important; display: block !important; margin-right: 6px;" onerror="this.style.display='none'">` : it.icon}
          <div style="display:flex;flex-direction:column;align-items:flex-start;overflow:hidden;text-align:left;line-height:1.2;flex:1;min-width:0;">
            <span>${lbl}</span>
            <small style="display:inline-flex;align-items:center;gap:4px;font-size:10px;opacity:0.75;white-space:nowrap;overflow:hidden;text-overflow:clip;max-width:190px;">
              <span class="riff-ctx-source-icon" data-tooltip="${escapeHtml(it.sourcePlatformName || '')}" style="display:inline-flex;align-items:center;width:13px;height:13px;flex-shrink:0;">${it.sourcePlatformSvg || ''}</span>
              <span class="riff-ctx-subtitle" style="overflow:hidden;text-overflow:clip;white-space:nowrap;">${escapeHtml(it.origTitle || '')}</span>
            </small>
          </div>
        `;
        if (!track._sourceMeta && !it.isCurrentPlaying) {
          fetch(`http://127.0.0.1:${state.serverPort}/api/search?q=${encodeURIComponent((track.artist || '') + ' - ' + (track.title || ''))}&platform=${track.platform || 'ytmusic'}&limit=1`)
            .then(r => r.json())
            .then(sData => {
              const res = (sData && (sData.tracks || sData.results))?.[0];
              if (res) {
                track._sourceMeta = {
                  id: res.id || res.videoId,
                  title: res.title,
                  artist: res.artist,
                  thumbnail: res.thumbnail || res.cover || '',
                  platform: res.platform || track.platform || 'ytmusic',
                  url: res.url || ''
                };
                const thumbImg = btn.querySelector('.riff-ctx-thumb');
                const subTxt = btn.querySelector('.riff-ctx-subtitle');
                const srcIconEl = btn.querySelector('.riff-ctx-source-icon');
                if (thumbImg && track._sourceMeta.thumbnail) {
                  thumbImg.src = track._sourceMeta.thumbnail;
                  thumbImg.style.display = 'block';
                }
                if (subTxt && track._sourceMeta.title) {
                  subTxt.textContent = track._sourceMeta.title;
                }
                if (srcIconEl) {
                  const pInfo = getTrackPlatformInfo(track._sourceMeta);
                  srcIconEl.innerHTML = pInfo.svg;
                  srcIconEl.setAttribute('data-tooltip', pInfo.name);
                }
              }
            }).catch(() => {});
        }
      } else {
        btn.innerHTML = `${it.icon}<span>${lbl}</span>`;
      }
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        closeTrackContextMenu();
        it.action();
      });
      scrollEl.appendChild(btn);
    });

    ctxMenuEl.classList.remove('open');
    ctxMenuEl.style.left = '0px';
    ctxMenuEl.style.top = '0px';
    updateContextMenuScrollUI(scrollEl, chevronEl, false);
    const rect = ctxMenuEl.getBoundingClientRect();
    const posX = (e.clientX + rect.width + 12 > window.innerWidth) ? (e.clientX - rect.width) : e.clientX;
    const posY = (e.clientY + rect.height + 12 > window.innerHeight) ? (e.clientY - rect.height) : e.clientY;
    ctxMenuEl.style.left = `${Math.max(8, posX)}px`;
    ctxMenuEl.style.top = `${Math.max(8, posY)}px`;
    requestAnimationFrame(() => {
      if (ctxMenuEl) {
        ctxMenuEl.classList.add('open');
        updateContextMenuScrollUI(scrollEl, chevronEl, false);
      }
    });
  }
  window.openTrackContextMenu = openTrackContextMenu;

  var playbarLeftEl = document.querySelector('#playbar .playbar-left') || document.querySelector('.playbar-left');
  if (playbarLeftEl) {
    playbarLeftEl.addEventListener('contextmenu', (e) => {
      if (state.currentTrack) {
        openTrackContextMenu(e, state.currentTrack, { row: null, index: state.queueIndex });
      }
    });
  }


  function getActiveViewTracksArray() {
    switch (state.currentView) {
      case 'playlist-detail':
        if (el.playlistTracksList && Array.isArray(el.playlistTracksList._virtualTracks)) return el.playlistTracksList._virtualTracks;
        return (state.currentPlaylist && state.currentPlaylist.tracks) || (state.playlists && state.playlists.find(p => p.id === state.currentPlaylistId)?.tracks) || [];
      case 'favorites':
        if (el.favoritesTracksList && Array.isArray(el.favoritesTracksList._virtualTracks)) return el.favoritesTracksList._virtualTracks;
        return state.favorites || [];
      case 'local':
        if (el.localTracksList && Array.isArray(el.localTracksList._virtualTracks)) return el.localTracksList._virtualTracks;
        return getLocalTracksArray();
      case 'queue':
        return state.queue || [];
      case 'artist':
        return state.artistTracks || (state.currentArtistData && state.currentArtistData.tracks) || [];
      case 'album':
        return (state.currentAlbum && state.currentAlbum.tracks) || (currentAlbumForFeedback && currentAlbumForFeedback.tracks) || [];
      case 'history':
        return state.history || [];
      case 'discover':
        return state.searchResults || Array.from(document.querySelectorAll('#search-tracks-list .track-row')).map(r => r._trackData).filter(Boolean);
      default:
        return Array.from(document.querySelectorAll('.track-row')).map(r => r._trackData).filter(Boolean);
    }
  }
  window.getActiveViewTracksArray = getActiveViewTracksArray;

  function resolvePlaylistTrackIndex(plTracks, displayedTracks, displayedIdx) {
    if (!Array.isArray(plTracks) || plTracks.length === 0) return -1;
    if (!Array.isArray(displayedTracks) || displayedIdx < 0 || displayedIdx >= displayedTracks.length) return -1;
    if (displayedTracks === plTracks) return displayedIdx;
    const target = displayedTracks[displayedIdx];
    if (!target) return -1;
    let refOcc = 0;
    for (let j = 0; j < displayedIdx; j++) {
      if (displayedTracks[j] === target) refOcc++;
    }
    let seenRef = 0;
    for (let i = 0; i < plTracks.length; i++) {
      if (plTracks[i] === target) {
        if (seenRef === refOcc) return i;
        seenRef++;
      }
    }
    const targetKey = getTrackSelectionKey(target);
    if (!targetKey) return -1;
    let keyOcc = 0;
    for (let j = 0; j < displayedIdx; j++) {
      if (displayedTracks[j] && getTrackSelectionKey(displayedTracks[j]) === targetKey) keyOcc++;
    }
    let seenKey = 0;
    for (let i = 0; i < plTracks.length; i++) {
      if (plTracks[i] && getTrackSelectionKey(plTracks[i]) === targetKey) {
        if (seenKey === keyOcc) return i;
        seenKey++;
      }
    }
    return -1;
  }
  window.resolvePlaylistTrackIndex = resolvePlaylistTrackIndex;

  function getRowSelectionKey(track, idx, context, listData) {
    const isPlaylistCtx = context === 'playlist' || (!context && state.currentView === 'playlist-detail');
    if (isPlaylistCtx && typeof idx === 'number' && idx >= 0) {
      const pl = state.currentPlaylist || (state.playlists || []).find(p => p.id === state.currentPlaylistId);
      if (pl && Array.isArray(pl.tracks)) {
        const disp = Array.isArray(listData)
          ? listData
          : ((el.playlistTracksList && Array.isArray(el.playlistTracksList._virtualTracks)) ? el.playlistTracksList._virtualTracks : pl.tracks);
        const plIdx = resolvePlaylistTrackIndex(pl.tracks, disp, idx);
        if (plIdx >= 0) return `pl_idx::${pl.id}::${plIdx}`;
      }
    }
    return getTrackSelectionKey(track);
  }
  window.getRowSelectionKey = getRowSelectionKey;

  function clearTrackSelection() {
    if (state.selectedTracks) {
      state.selectedTracks.clear();
    }
    document.querySelectorAll('.track-row.track-selected').forEach(row => {
      row.classList.remove('track-selected');
    });
    state.lastClickedTrackRow = null;
    if (document.body) document.body.classList.remove('track-selection-mode');
    updateBulkSelectBar();
  }
  window.clearTrackSelection = clearTrackSelection;

  function updateBulkSelectBar() {
    const bar = document.getElementById('bulk-select-bar');
    const countEl = document.getElementById('bulk-select-count');
    const btnRemove = document.getElementById('btn-bulk-remove');
    const btnMoveTop = document.getElementById('btn-bulk-move-top');
    const count = (state.selectedTracks && state.selectedTracks.size) || 0;
    if (document.body) document.body.classList.toggle('track-selection-mode', count > 0);
    if (!bar) return;
    if (count > 0) {
      bar.classList.remove('hidden');
      if (countEl) countEl.textContent = `${count} selected`;
      const isUserPlaylist = state.currentView === 'playlist-detail' && Boolean(state.currentPlaylist) && !state.currentPlaylist.isCommunityPreview;
      if (btnMoveTop) {
        btnMoveTop.style.display = isUserPlaylist ? '' : 'none';
      }
      if (btnRemove) {
        const canRemove = isUserPlaylist || state.currentView === 'queue' || state.currentView === 'local';
        btnRemove.style.display = canRemove ? '' : 'none';
      }
    } else {
      bar.classList.add('hidden');
    }
  }

  var btnBulkSelectAll = document.getElementById('btn-bulk-select-all');
  if (!btnBulkSelectAll) {
    const bar = document.getElementById('bulk-select-bar');
    const countEl = document.getElementById('bulk-select-count');
    if (bar) {
      btnBulkSelectAll = document.createElement('button');
      btnBulkSelectAll.type = 'button';
      btnBulkSelectAll.className = 'btn-outline-pill';
      btnBulkSelectAll.id = 'btn-bulk-select-all';
      btnBulkSelectAll.style.cssText = 'height: 32px; padding: 0 14px; font-size: 12px; border-radius: 10px;';
      btnBulkSelectAll.textContent = 'Select all';
      if (countEl && countEl.nextSibling) {
        bar.insertBefore(btnBulkSelectAll, countEl.nextSibling);
      } else {
        bar.appendChild(btnBulkSelectAll);
      }
    }
  }
  if (btnBulkSelectAll) {
    btnBulkSelectAll.addEventListener('click', () => {
      const activeTracks = getActiveViewTracksArray();
      if (!activeTracks || activeTracks.length === 0) return;
      if (!state.selectedTracks) state.selectedTracks = new Map();
      const activeCtx = state.currentView === 'playlist-detail' ? 'playlist' : state.currentView;

      const allSelected = activeTracks.every((t, i) => {
        const k = getRowSelectionKey(t, i, activeCtx, activeTracks);
        return k && state.selectedTracks.has(k);
      });

      if (allSelected) {
        clearTrackSelection();
      } else {
        activeTracks.forEach((t, i) => {
          const k = getRowSelectionKey(t, i, activeCtx, activeTracks);
          if (k) state.selectedTracks.set(k, t);
        });
        const targetRows = (state.currentView === 'playlist-detail' && el.playlistTracksList)
          ? el.playlistTracksList.querySelectorAll('.track-row')
          : document.querySelectorAll('.track-row');
        targetRows.forEach(row => {
          if (row._trackData) {
            const rIdx = parseInt(row.dataset.trackIndex, 10);
            const k = getRowSelectionKey(row._trackData, Number.isFinite(rIdx) ? rIdx : -1, activeCtx, activeTracks);
            if (state.selectedTracks.has(k)) {
              row.classList.add('track-selected');
            }
          } else {
            row.classList.add('track-selected');
          }
        });
        updateBulkSelectBar();
      }
    });
  }

  var btnBulkMoveTop = document.getElementById('btn-bulk-move-top');
  if (!btnBulkMoveTop) {
    const bar = document.getElementById('bulk-select-bar');
    if (bar) {
      btnBulkMoveTop = document.createElement('button');
      btnBulkMoveTop.type = 'button';
      btnBulkMoveTop.className = 'btn-outline-pill';
      btnBulkMoveTop.id = 'btn-bulk-move-top';
      btnBulkMoveTop.style.cssText = 'height: 32px; padding: 0 14px; font-size: 12px; border-radius: 10px; display: none;';
      btnBulkMoveTop.textContent = typeof t === 'function' ? t('Move to top') : 'Move to top';
      if (btnBulkSelectAll && btnBulkSelectAll.nextSibling) {
        bar.insertBefore(btnBulkMoveTop, btnBulkSelectAll.nextSibling);
      } else {
        bar.appendChild(btnBulkMoveTop);
      }
    }
  }
  if (btnBulkMoveTop) {
    btnBulkMoveTop.addEventListener('click', () => {
      if (typeof window.moveSelectedPlaylistTracksToTop === 'function') {
        window.moveSelectedPlaylistTracksToTop();
      }
    });
  }

  var btnBulkAddPlaylist = document.getElementById('btn-bulk-add-playlist');
  if (btnBulkAddPlaylist) {
    btnBulkAddPlaylist.addEventListener('click', () => {
      if (!state.selectedTracks || state.selectedTracks.size === 0) return;
      const selected = Array.from(state.selectedTracks.values());
      openAddToPlaylistModal(selected);
    });
  }

  var btnBulkAddFav = document.getElementById('btn-bulk-add-fav');
  if (btnBulkAddFav) {
    btnBulkAddFav.addEventListener('click', () => {
      if (!state.selectedTracks || state.selectedTracks.size === 0) return;
      const selected = Array.from(state.selectedTracks.values());
      const addedTracks = [];
      selected.forEach(track => {
        const alreadyFav = typeof isTrackFavorited === 'function'
          ? isTrackFavorited(track)
          : state.favorites.some(f => isSameTrack(f, track));
        if (!alreadyFav) {
          const stamped = stampAddedAt(track);
          state.favorites.unshift(stamped);
          addedTracks.push(stamped);
        }
      });
      if (typeof window.invalidateFavoritesIndex === 'function') window.invalidateFavoritesIndex();
      localStorage.setItem('devsize_favorites', JSON.stringify(state.favorites));
      updateFavoritesBadge();
      updateFavoriteIcon();
      if (state.currentView === 'favorites' && addedTracks.length > 0) {
        addedTracks.slice().reverse().forEach(t => animateAddFavoriteTrackRow(t));
      }
      document.querySelectorAll('.track-row.track-selected .btn-row-fav svg').forEach(svg => {
        svg.setAttribute('fill', 'currentColor');
        svg.classList.add('is-liked');
      });
      clearTrackSelection();
    });
  }

  var btnBulkRemove = document.getElementById('btn-bulk-remove');
  if (btnBulkRemove) {
    btnBulkRemove.addEventListener('click', () => {
      if (!state.selectedTracks || state.selectedTracks.size === 0) return;
      if (state.currentView === 'local') {
        removeTracksFromLocalLibrary(Array.from(state.selectedTracks.values()));
        state.selectedTracks.clear();
        if (document.body) document.body.classList.remove('track-selection-mode');
        const bulkBar = document.getElementById('bulk-select-bar');
        if (bulkBar) bulkBar.classList.add('hidden');
        clearTrackSelection();
        return;
      }
      if (state.currentView === 'playlist-detail') {
        const pl = state.playlists.find(p => p.id === state.currentPlaylistId);
        if (pl && Array.isArray(pl.tracks)) {
          const prefix = `pl_idx::${pl.id}::`;
          const removeIndices = new Set();
          const fallbackKeys = [];
          state.selectedTracks.forEach((trackObj, key) => {
            if (typeof key === 'string' && key.startsWith(prefix)) {
              const idx = parseInt(key.slice(prefix.length), 10);
              if (Number.isFinite(idx) && idx >= 0 && idx < pl.tracks.length) {
                removeIndices.add(idx);
              }
            } else {
              fallbackKeys.push({ key, trackObj });
            }
          });
          if (fallbackKeys.length > 0) {
            fallbackKeys.forEach(({ key, trackObj }) => {
              let found = -1;
              if (trackObj) {
                for (let i = 0; i < pl.tracks.length; i++) {
                  if (!removeIndices.has(i) && pl.tracks[i] === trackObj) {
                    found = i;
                    break;
                  }
                }
              }
              if (found === -1) {
                for (let i = 0; i < pl.tracks.length; i++) {
                  if (!removeIndices.has(i) && pl.tracks[i] && getTrackSelectionKey(pl.tracks[i]) === key) {
                    found = i;
                    break;
                  }
                }
              }
              if (found !== -1) removeIndices.add(found);
            });
          }
          const removedCount = removeIndices.size;
          if (removedCount > 0) {
            pl.tracks = pl.tracks.filter((_, idx) => !removeIndices.has(idx));
            localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists));
            renderPlaylistsList();
            openPlaylistDetail(state.currentPlaylistId);
          }
        }
      } else if (state.currentView === 'queue') {
        const selKeys = new Set(Array.from(state.selectedTracks.keys()));
        const removedIndices = [];
        state.queue.forEach((track, index) => {
          if (selKeys.has(getTrackSelectionKey(track))) removedIndices.push(index);
        });
        removeQueueTracks(removedIndices);
      }
      clearTrackSelection();
    });
  }

  var btnBulkClear = document.getElementById('btn-bulk-clear');
  if (btnBulkClear) {
    btnBulkClear.addEventListener('click', clearTrackSelection);
  }

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.selectedTracks && state.selectedTracks.size > 0) {
      clearTrackSelection();
    }
  });

  function formatTrackDateAdded(ts) {
    if (!ts) return '';
    try {
      const rawDate = Number.isFinite(Number(ts)) ? Number(ts) : ts;
      const d = new Date(rawDate);
      if (isNaN(d.getTime())) return '';
      const lang = (localStorage.getItem('riff_ui_lang') || localStorage.getItem('riff_lang') || 'en').toLowerCase();
      const isRu = lang.startsWith('ru');
      const isUk = lang.startsWith('uk');
      const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
      if (diffSec < 60) {
        return isRu ? 'только что' : (isUk ? 'щойно' : 'just now');
      }
      if (diffSec < 3600) {
        const m = Math.floor(diffSec / 60);
        return isRu ? `${m} мин. назад` : (isUk ? `${m} хв. тому` : `${m} min ago`);
      }
      if (diffSec < 86400) {
        const h = Math.floor(diffSec / 3600);
        return isRu ? `${h} ч. назад` : (isUk ? `${h} год. тому` : `${h} ${h === 1 ? 'hour' : 'hours'} ago`);
      }
      if (diffSec < 30 * 86400) {
        const days = Math.floor(diffSec / 86400);
        return isRu ? `${days} дн. назад` : (isUk ? `${days} дн. тому` : `${days} ${days === 1 ? 'day' : 'days'} ago`);
      }
      const locale = isRu ? 'ru-RU' : (isUk ? 'uk-UA' : 'en-US');
      return d.toLocaleDateString(locale, { month: 'short', day: 'numeric', year: 'numeric' });
    } catch {
      return '';
    }
  }

  var globalPlayCountCache = window.globalPlayCountCache || new Map();
  if (!globalPlayCountCache._bounded) {
    globalPlayCountCache._bounded = true;
    const _origGpSet = globalPlayCountCache.set.bind(globalPlayCountCache);
    globalPlayCountCache.set = function(k, v) {
      const res = _origGpSet(k, v);
      if (typeof boundMap === 'function') boundMap(globalPlayCountCache, 200);
      return res;
    };
  }
  window.globalPlayCountCache = globalPlayCountCache;
  var _pendingPlayCountRequests = new Set();
  function requestTrackPlayCount(track, cb) {
    if (!track || !track.title || !track.artist) return;
    const cleanTitle = (track.title || '').replace(/\[.*?\]|\(.*?\)/g, '').replace(/official\s*(music)?\s*video|official\s*audio|lyrics|hd|4k|remastered|visualizer/gi, '').trim();
    const cleanArtist = (track.artist || '').replace(/\[.*?\]|\(.*?\)/g, '').replace(/- topic|vevo|records|official/gi, '').trim();
    const key = (cleanArtist + ':::' + cleanTitle).toLowerCase();
    if (globalPlayCountCache.has(key)) {
      cb(globalPlayCountCache.get(key));
      return;
    }
    if (_pendingPlayCountRequests.has(key)) return;
    _pendingPlayCountRequests.add(key);
    fetch(`https://ws.audioscrobbler.com/2.0/?method=track.getInfo&api_key=4b4f73bda181868353f9b438604adf52&artist=${encodeURIComponent(cleanArtist)}&track=${encodeURIComponent(cleanTitle)}&format=json`)
      .then(res => res.json())
      .then(data => {
        _pendingPlayCountRequests.delete(key);
        const playcount = data && data.track && data.track.playcount ? parseInt(data.track.playcount, 10) : 0;
        if (playcount > 0) {
          globalPlayCountCache.set(key, playcount);
          cb(playcount);
        } else {
          globalPlayCountCache.set(key, 0);
        }
      })
      .catch(() => {
        _pendingPlayCountRequests.delete(key);
      });
  }

  function prefetchArtistPlayCounts(artistName) {
    if (!artistName) return;
    const cleanArtist = (artistName || '').replace(/\[.*?\]|\(.*?\)/g, '').replace(/- topic|vevo|records|official/gi, '').trim();
    fetch(`https://ws.audioscrobbler.com/2.0/?method=artist.gettoptracks&artist=${encodeURIComponent(cleanArtist)}&api_key=4b4f73bda181868353f9b438604adf52&format=json&limit=50`)
      .then(res => res.json())
      .then(data => {
        const list = data && data.toptracks && Array.isArray(data.toptracks.track) ? data.toptracks.track : [];
        let updated = false;
        list.forEach(item => {
          if (item && item.name && item.playcount) {
            const cleanTitle = (item.name || '').replace(/\[.*?\]|\(.*?\)/g, '').trim().toLowerCase();
            const k = (cleanArtist.toLowerCase() + ':::' + cleanTitle);
            const cnt = parseInt(item.playcount, 10);
            if (cnt > 0) {
              globalPlayCountCache.set(k, cnt);
              updated = true;
            }
          }
        });
      })
      .catch(() => {});
  }


  function createTrackRow(track, idx, currentCanonicalId, context, tracks, container) {
      if (track && track.artist) track.artist = stripYoutubeTopic(track.artist);
      applyTrackRenames(track);
      const row = document.createElement('div');
      row.className = 'track-row';
      row._trackData = track;
      row.tabIndex = 0;
      const selListData = (container && Array.isArray(container._virtualTracks)) ? container._virtualTracks : tracks;
      const selKey = getRowSelectionKey(track, idx, context, selListData);
      if (state.selectedTracks && state.selectedTracks.has(selKey)) {
        row.classList.add('track-selected');
      }
      const canonicalId = getTrackCanonicalId(track);
      row.dataset.canonicalId = canonicalId;
      row.dataset.rowContext = context || '';
      row.dataset.trackIndex = String(idx);
      row.dataset.trackId = track.id || '';
      row.dataset.trackTitle = track.title || '';
      row.dataset.trackArtist = track.artist || '';

      row.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          row.click();
        }
      });

      const isMatch = currentCanonicalId && canonicalId === currentCanonicalId;
      if (isMatch) {
        if (state.currentTrackContext === context && state.currentTrackIndexInContext >= 0) {
          if (state.currentTrackIndexInContext === idx) {
            row.classList.add('playing');
          }
        } else {
          row.classList.add('playing');
        }
      }

      const isFav = typeof isTrackFavorited === 'function' ? isTrackFavorited(track) : state.favorites.some(f => isSameTrack(f, track));
      const rowThumb = getTrackThumbUrl(track);
      const isAlbum = context === 'album' && !(state.currentAlbum && (state.currentAlbum.type === 'Daily Mix' || String(state.currentAlbum.id || '').startsWith('daily-mix') || String(state.currentAlbum.id || '').startsWith('dm_')));
      const index = (isAlbum && track.no) ? (Number(track.no) - 1) : idx;
      const albumArtist = (track.albumArtist || (state.currentAlbum && state.currentAlbum.artist) || '').trim();
      const extractArtistNames = (raw) => {
        const s = String(raw || '').trim();
        if (!s) return [];
        if (typeof splitArtistTokens === 'function') {
          return splitArtistTokens(s)
            .filter(tok => tok && tok.type === 'artist' && tok.value && tok.value.toLowerCase() !== 'unknown artist')
            .map(tok => tok.value.trim());
        }
        return s.split(/[,;&\/]|feat\.?|ft\.?/i).map(p => p.trim()).filter(Boolean);
      };
      let albumFeatArtist = '';
      if (isAlbum) {
        const trackNames = extractArtistNames(track.artist);
        if (trackNames.length >= 2) {
          const normName = (n) => String(n || '').replace(/\s+/g, ' ').trim().toLowerCase();
          const albumSet = new Set(extractArtistNames(albumArtist).map(normName));
          const featured = trackNames.filter(n => !albumSet.has(normName(n)));
          albumFeatArtist = featured.length > 0 ? featured.join(', ') : trackNames.join(', ');
        }
      }
      const showArtist = !isAlbum;
      const explicitTag = typeof window.getExplicitBadgeHtml === 'function'
        ? window.getExplicitBadgeHtml(track)
        : (isTrackExplicit(track) ? '<span class="explicit-badge" data-tooltip="Explicit">E</span>' : '');
      const sourceBadgeHtml = getTrackSourceBadgeHtml(track);
      const isUnavail = context === 'playlist' && Boolean(track.isUnavailable || track._gaveUp);
      const unavailBadgeHtml = isUnavail
        ? `<span class="track-unavail-wrap"><span class="track-unavail-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg></span><span class="track-unavail-tip">${escapeHtml(t('Track was removed from the platform, so a cover or remix may play'))}</span></span>`
        : '';
      const titleContent = `<span class="track-title-text">${escapeHtml(track.title || 'untitled')}</span>`;
      const dateAddedStr = track.addedAt ? formatTrackDateAdded(track.addedAt) : '';
      const albumStr = track.album || '';
      let playsStr = context === 'artist' ? '' : (track.listenersText || track.playsText || '');
      const cacheKey = ((track.artist || '') + ':::' + (track.title || '')).toLowerCase().trim();
      if (!playsStr && (context === 'favorites' || context === 'playlist')) {
        const trackDirectPlays = Number(track.playCount || track.plays || 0);
        const cachedPlays = Number(globalPlayCountCache.get(cacheKey) || 0);
        const bestPlayCount = Math.max(trackDirectPlays, cachedPlays);
        if (bestPlayCount > 0) {
          playsStr = bestPlayCount.toLocaleString('en-US');
        } else if (track.listeners) {
          playsStr = Number(track.listeners).toLocaleString('en-US');
        } else {
          playsStr = '';
        }
      }
      const tableColsHtml = (context === 'favorites' || context === 'playlist')
        ? `<span class="track-row-col-album" data-tooltip="${escapeHtml(albumStr)}">${escapeHtml(albumStr)}</span><span class="track-row-col-plays">${escapeHtml(playsStr)}</span><span class="track-row-col-date">${escapeHtml(dateAddedStr)}</span>`
        : '';
      const albumFeatHtml = (isAlbum && albumFeatArtist)
        ? `<span class="track-row-artist album-feat-artist" data-tooltip="${escapeHtml(albumFeatArtist)}">${escapeHtml(albumFeatArtist)}</span>`
        : '';

      row.innerHTML = `
      ${context !== 'artist' ? `<div class="track-row-num">
        <span class="track-num-text">${index + 1}</span>
        <div class="sp-playing-bars" aria-hidden="true">
          <div class="sp-bars-anim">
            <span class="bar b1"></span>
            <span class="bar b2"></span>
            <span class="bar b3"></span>
            <span class="bar b4"></span>
          </div>
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke-width="1.5" class="sp-row-play-icon solar solar-play-bold"><path d="M20.4086 9.35258C22.5305 10.5065 22.5305 13.4935 20.4086 14.6474L7.59662 21.6145C5.53435 22.736 3 21.2763 3 18.9671L3 5.0329C3 2.72368 5.53435 1.26402 7.59661 2.38548L20.4086 9.35258Z" fill="currentColor"/></svg>
        </div>
        <span class="tg-select-check"><svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg></span>
      </div>` : ''}
      ${!isAlbum ? `
      <div class="track-row-thumb-wrap">
        <svg class="track-row-fallback-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>
        ${rowThumb ? `<img class="track-row-thumb" src="${escapeHtml(rowThumb)}" alt="" loading="lazy" decoding="async" onerror="this.style.display='none'">` : ''}
      </div>` : ''}
      <div class="track-row-info">
      <div class="track-row-title-row">
        <span class="track-row-title${isUnavail ? ' has-unavail-wrap' : ''}">${(context === 'favorites' || context === 'playlist') && isTrackPinned(track) ? '<svg class="track-pin-mark" width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 3h6l-1 7 3 3v2H7v-2l3-3-1-7z"/></svg>' : ''}${titleContent}</span>
        ${isAlbum ? `${explicitTag}${sourceBadgeHtml}${albumFeatHtml}` : ''}
        ${unavailBadgeHtml}
      </div>
      ${!isAlbum ? `<div class="track-row-artist-wrap">${explicitTag}${sourceBadgeHtml}${showArtist ? `<span class="track-row-artist" data-tooltip="view artist profile">${escapeHtml(track.artist || 'unknown artist')}</span>` : ''}</div>` : ''}
      </div>
      ${tableColsHtml}
      <div class="track-row-actions">
        <button class="btn-icon-pill btn-row-more" type="button" data-tooltip="More options" aria-label="More options">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5.5" r="1.75"></circle><circle cx="12" cy="12" r="1.75"></circle><circle cx="12" cy="18.5" r="1.75"></circle></svg>
        </button>
      </div>
      <span class="track-row-duration"${context === 'search' && playsStr ? ' style="width:auto;min-width:44px;display:inline-flex;align-items:center;justify-content:flex-end;gap:12px;white-space:nowrap;"' : ''}>${context === 'search' && playsStr ? `<span style="opacity:0.58;font-size:12px;font-variant-numeric:tabular-nums;">${escapeHtml(playsStr)}</span>` : ''}${Number(track.duration) > 0 ? formatDuration(track.duration) : ''}</span>
      `;

        const artistEl = row.querySelector('.track-row-artist');
        if (artistEl) renderClickableArtists(artistEl, isAlbum ? albumFeatArtist : track.artist, track);
        if (isUnavail) {
          const unavailEl = row.querySelector('.track-unavail-wrap');
          if (unavailEl) {
            unavailEl.addEventListener('mouseenter', () => row.classList.add('has-unavail-hover'));
            unavailEl.addEventListener('mouseleave', () => row.classList.remove('has-unavail-hover'));
          }
        }
        if (typeof updateTextFade === 'function') {
          if (artistEl) updateTextFade(artistEl);
          const rowTitleEl = row.querySelector('.track-row-title');
          if (rowTitleEl) updateTextFade(rowTitleEl);
          const rowTitleTextEl = row.querySelector('.track-title-text');
          if (rowTitleTextEl) updateTextFade(rowTitleTextEl);
        }

        let prefetchTimer = null;
        row.addEventListener('mouseenter', () => {
          if (track.url && track.platform !== 'local') {
            prefetchTimer = setTimeout(() => {
              fetch(`http://127.0.0.1:${state.serverPort}/api/prefetch?url=${encodeURIComponent(track.url)}&id=${encodeURIComponent(track.id)}&platform=${track.platform || state.platform}`).catch(() => {});
            }, 120);
          }
        });
        row.addEventListener('mouseleave', () => {
          if (prefetchTimer) {
            clearTimeout(prefetchTimer);
            prefetchTimer = null;
          }
        });

        row.addEventListener('click', (e) => {
          if (e.target.closest('.track-row-actions') || e.target.closest('.artist-link-part')) return;
          if (e.target.classList.contains('track-row-artist')) {
            e.stopPropagation();
            if (track.platform === 'local' || String(track.id || '').startsWith('local_')) return;
            if (typeof window.isSameAsActiveArtistView === 'function' && window.isSameAsActiveArtistView(track.artist)) return;
            openArtistProfile(track.artist, track);
            return;
          }
          if (e.shiftKey || e.ctrlKey || e.metaKey || e.target.closest('.tg-select-check')) {
            e.preventDefault();
            e.stopPropagation();
            if (!state.selectedTracks) state.selectedTracks = new Map();
            const listData = (container && Array.isArray(container._virtualTracks)) ? container._virtualTracks : tracks;
            if (e.shiftKey && typeof state.lastClickedTrackIndex === 'number' && state.lastClickedTrackContainer === container && Array.isArray(listData)) {
              const [start, end] = state.lastClickedTrackIndex < idx ? [state.lastClickedTrackIndex, idx] : [idx, state.lastClickedTrackIndex];
              for (let i = start; i <= end; i++) {
                const tItem = listData[i];
                if (tItem) state.selectedTracks.set(getRowSelectionKey(tItem, i, context, listData), tItem);
              }
              if (container) {
                container.querySelectorAll('.track-row').forEach(r => {
                  const rIdx = parseInt(r.dataset.trackIndex, 10);
                  if (r._trackData && state.selectedTracks.has(getRowSelectionKey(r._trackData, Number.isFinite(rIdx) ? rIdx : -1, context, listData))) {
                    r.classList.add('track-selected');
                  }
                });
              }
            } else {
              const key = getRowSelectionKey(track, idx, context, listData);
              if (state.selectedTracks.has(key)) {
                state.selectedTracks.delete(key);
                row.classList.remove('track-selected');
              } else {
                state.selectedTracks.set(key, track);
                row.classList.add('track-selected');
              }
            }
            state.lastClickedTrackRow = row;
            state.lastClickedTrackIndex = idx;
            state.lastClickedTrackContainer = container;
            updateBulkSelectBar();
            return;
          }
          state.lastClickedTrackRow = row;
          state.lastClickedTrackIndex = idx;
          state.lastClickedTrackContainer = container;
          if (typeof currentCanonicalId === 'function') {
            currentCanonicalId(track, idx);
            row.blur();
            return;
          }
          if (context === 'search') {
            const fromSearch = container && (container.id === 'search-tracks-list' || container.id === 'search-top-songs-list');
            const list = fromSearch ? tracks.map(x => ({ ...x, exact: true, source: x.platform || state.platform })) : tracks;
            state.isRadioQueue = false;
            state.queue = [...list];
            if (fromSearch) state.currentTrackContext = 'search';
            recordSearchTrack(track);
            state._optimisticPlayingRow = row;
            playTrack(list[idx], list, idx, 'search');
            row.blur();
            return;
          }
          setExact(null);
          let clickIndex = idx;
          let currentList = tracks;
          if (context === 'favorites') {
            currentList = tracks || sortTracksFor('favorites', state.favorites);
            clickIndex = (currentList && currentList[idx] && isSameTrack(currentList[idx], track)) ? idx : currentList.findIndex(t => isSameTrack(t, track));
          } else if (context === 'playlist') {
            if (!currentList) {
              const pl = typeof getPlaylistById === 'function' ? getPlaylistById(state.currentPlaylistId) : state.playlists.find(p => p.id === state.currentPlaylistId);
              if (pl && pl.tracks) currentList = sortTracksFor('playlist', pl.tracks, pl.id);
            }
            clickIndex = (currentList && currentList[idx] && isSameTrack(currentList[idx], track)) ? idx : (currentList ? currentList.findIndex(t => isSameTrack(t, track)) : idx);
          } else if (context === 'artist') {
            const artistTracks = (state.currentArtistData && state.currentArtistData.tracks) || tracks;
            if (artistTracks) {
              currentList = artistTracks;
              clickIndex = (artistTracks[idx] && isSameTrack(artistTracks[idx], track)) ? idx : artistTracks.findIndex(t => isSameTrack(t, track));
            }
          } else if (context === 'queue') {
            state.queueIndex = idx;
            if (typeof recordPlayedIndex === 'function') recordPlayedIndex(idx);
            state._optimisticPlayingRow = row;
            playTrack(state.queue[idx], state.queue, idx, 'queue');
            row.blur();
            return;
          }
          state._optimisticPlayingRow = row;
          playTrack(track, currentList, clickIndex >= 0 ? clickIndex : idx, context);
          row.blur();
        });

        const btnShare = row.querySelector('.btn-row-share');
        if (btnShare) {
          btnShare.addEventListener('click', (e) => {
            e.stopPropagation();
            executeCopyShareLink(track);
          });
        }

        const btnFav = row.querySelector('.btn-row-fav');
        if (btnFav) {
          btnFav.addEventListener('click', (e) => {
            e.stopPropagation();
            toggleFavoriteTrack(track, row);
            const isFavNow = typeof isTrackFavorited === 'function' ? isTrackFavorited(track) : state.favorites.some(f => isSameTrack(f, track));
            const svg = btnFav.querySelector('svg');
            if (svg) {
              svg.setAttribute('fill', isFavNow ? 'currentColor' : 'none');
              svg.classList.toggle('is-liked', isFavNow);
            }
          });
        }

        const btnArt = row.querySelector('.btn-row-art');
        if (btnArt) {
          btnArt.addEventListener('click', (e) => {
            e.stopPropagation();
            openTrackArtModal(track, btnArt);
          });
        }

        const btnMore = row.querySelector('.btn-row-more');
        if (btnMore) {
          btnMore.addEventListener('click', (e) => {
            e.stopPropagation();
            const currentIndex = typeof row.dataset.trackIndex !== 'undefined' ? parseInt(row.dataset.trackIndex, 10) : idx;
            openTrackContextMenu(e, track, { row, index: Number.isNaN(currentIndex) ? idx : currentIndex });
          });
        }

        const btnAddPl = row.querySelector('.btn-row-add-playlist');
        if (btnAddPl) {
          btnAddPl.setAttribute('data-tooltip', typeof t === 'function' ? t('Add to playlist') : 'Add to playlist');
          if (context !== 'playlist-rec' && context !== 'favorites-rec') {
            btnAddPl.addEventListener('click', (e) => {
              e.stopPropagation();
              openAddToPlaylistModal(track);
            });
          }
        }

        const btnRemPl = row.querySelector('.btn-row-remove-playlist');
        if (btnRemPl) {
          btnRemPl.addEventListener('click', (e) => {
            e.stopPropagation();
            const currentIndex = typeof row.dataset.trackIndex !== 'undefined' ? parseInt(row.dataset.trackIndex, 10) : idx;
            removeTrackFromCurrentPlaylist(track.id, row, Number.isNaN(currentIndex) ? -1 : currentIndex, track);
          });
        }

        const btnRemLocal = row.querySelector('.btn-row-remove-local, .btn-remove-local');
        if (btnRemLocal) {
          btnRemLocal.addEventListener('click', (e) => {
            e.stopPropagation();
            removeTracksFromLocalLibrary([track]);
          });
        }

        const btnRemQueue = row.querySelector('.btn-remove-from-queue');
        if (btnRemQueue) {
          btnRemQueue.addEventListener('click', (e) => {
            e.stopPropagation();
            const targetIdx = typeof row.dataset.trackIndex !== 'undefined' ? parseInt(row.dataset.trackIndex, 10) : idx;
            removeTrackFromQueue(Number.isNaN(targetIdx) ? idx : targetIdx, row);
          });
        }

        bindTrackHoverTip(row, track);
        row.addEventListener('contextmenu', (e) => {
          const currentIndex = typeof row.dataset.trackIndex !== 'undefined' ? parseInt(row.dataset.trackIndex, 10) : idx;
          openTrackContextMenu(e, track, { row, index: Number.isNaN(currentIndex) ? idx : currentIndex });
        });

        if (context === 'favorites' && !playsStr && track.title && track.artist) {
          requestTrackPlayCount(track, (count) => {
            if (count > 0) {
              const playsEl = row.querySelector('.track-row-col-plays');
              if (playsEl) playsEl.textContent = Number(count).toLocaleString('en-US');
            }
          });
        }

      return row;
  }

  function renderTracks(container, tracks, context = 'search') {
    if (!container) return;
    container._virtualTracks = tracks;
    container._lastStartIndex = -1;
    container._lastEndIndex = -1;
    container._rowStride = 0;
    container._cachedListOffsetTop = undefined;
    if (container._pendingMeasureRaf) {
      cancelAnimationFrame(container._pendingMeasureRaf);
      container._pendingMeasureRaf = 0;
    }
    container.style.removeProperty('padding-top');
    container.style.removeProperty('padding-bottom');

    if (container._cascadeTimer) {
      clearTimeout(container._cascadeTimer);
      container._cascadeTimer = null;
    }

    if (container._vScrollHandler && container._vScrollTarget) {
      container._vScrollTarget.removeEventListener('scroll', container._vScrollHandler);
      container._vScrollHandler = null;
      container._vScrollTarget = null;
    }
    if (container._vResizeHandler) {
      window.removeEventListener('resize', container._vResizeHandler);
      container._vResizeHandler = null;
    }
    if (container._vResizeObserver) {
      try { container._vResizeObserver.disconnect(); } catch (_) {}
      container._vResizeObserver = null;
    }

    const findScrollParent = (node) => {
      let cur = node ? node.parentElement : null;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        const oy = getComputedStyle(cur).overflowY || '';
        if (/(auto|scroll|overlay)/.test(oy)) return cur;
        cur = cur.parentElement;
      }
      return document.getElementById('main-content') || document.querySelector('.main-content');
    };
    const scrollParent = findScrollParent(container);

    const renderKey = context === 'playlist'
      ? `playlist:${state.currentPlaylistId || ''}`
      : (context === 'artist'
        ? `artist:${(state.currentArtistData && state.currentArtistData.name) || ''}`
        : (context === 'album'
          ? `album:${(state.currentAlbum && state.currentAlbum.id) || ''}`
          : String(context || 'default')));
    const scrollTopNow = scrollParent ? (scrollParent.scrollTop || 0) : 0;
    const allowCascade = context === 'queue';
    const isFreshEntrance = allowCascade && container._cascadeKey !== renderKey && scrollTopNow <= 2;
    container._cascadeKey = renderKey;
    if (isFreshEntrance) {
      container.classList.remove('cascade-done', 'no-enter-anim');
    } else {
      container.classList.add('cascade-done', 'no-enter-anim');
    }

    container.innerHTML = '';
    container.style.removeProperty('padding-top');
    container.style.removeProperty('padding-bottom');

    if (!tracks || tracks.length === 0) {
      const emptyMessages = {
        search: 'No matching tracks. Try a different search',
        favorites: 'No favourites yet. Use the heart on a track to save it',
        playlist: 'This playlist is empty',
        local: 'Your library is empty. Add some music to get started'
      };
      container.innerHTML = `<div class="empty-hint">${emptyMessages[context] || 'No tracks to show'}</div>`;
      return;
    }

    const disableCascadeOnScroll = () => {
      if (container._cascadeTimer) {
        clearTimeout(container._cascadeTimer);
        container._cascadeTimer = null;
      }
      container.classList.add('cascade-done', 'no-enter-anim');
    };

    const scheduleCascadeDone = () => {
      if (!isFreshEntrance) return;
      container._cascadeTimer = setTimeout(() => {
        container._cascadeTimer = null;
        container.classList.add('cascade-done', 'no-enter-anim');
      }, 650);
    };

    const VIRTUAL_THRESHOLD = 60;
    if (tracks.length <= VIRTUAL_THRESHOLD || !scrollParent || context === 'search') {
      const currentCanonicalId = state.currentTrack ? getTrackCanonicalId(state.currentTrack) : '';
      const fragment = document.createDocumentFragment();
      for (let idx = 0; idx < tracks.length; idx++) {
        const row = createTrackRow(tracks[idx], idx, currentCanonicalId, context, tracks, container);
        if (isFreshEntrance) {
          row.style.setProperty('--row-idx', String(Math.min(idx, 20)));
        } else {
          row.classList.add('no-enter-anim');
          row.style.animation = 'none';
          row.style.animationDelay = '0ms';
        }
        fragment.appendChild(row);
      }
      container.appendChild(fragment);
      highlightPlayingRow();
      if (typeof refreshOverflowFades === 'function') refreshOverflowFades(container);
      scheduleCascadeDone();
      if (scrollParent && isFreshEntrance) {
        const onStaticScroll = () => {
          disableCascadeOnScroll();
          scrollParent.removeEventListener('scroll', onStaticScroll);
          if (container._vScrollHandler === onStaticScroll) {
            container._vScrollHandler = null;
            container._vScrollTarget = null;
          }
        };
        container._vScrollHandler = onStaticScroll;
        container._vScrollTarget = scrollParent;
        scrollParent.addEventListener('scroll', onStaticScroll, { passive: true });
      }
      return;
    }

    const getRowStride = () => {
      if (container._rowStride && container._rowStride > 24) return container._rowStride;
      const isCompact = document.body.classList.contains('track-rows-compact');
      return isCompact ? 46 : 58;
    };

    const getListOffsetTop = (forceRecalc = false) => {
      if (!forceRecalc && typeof container._cachedListOffsetTop === 'number') {
        return container._cachedListOffsetTop;
      }
      let top = 0;
      let cur = container;
      while (cur && cur !== scrollParent) {
        top += cur.offsetTop || 0;
        cur = cur.offsetParent;
      }
      let resolvedTop = top;
      if (cur !== scrollParent) {
        const pRect = scrollParent.getBoundingClientRect();
        const cRect = container.getBoundingClientRect();
        const rectScale = (scrollParent.offsetHeight > 0 && pRect.height > 0) ? (pRect.height / scrollParent.offsetHeight) : 1;
        resolvedTop = (scrollParent.scrollTop || 0) + ((cRect.top - pRect.top) / (rectScale || 1));
      }
      container._cachedListOffsetTop = resolvedTop;
      return resolvedTop;
    };

    const buildRow = (list, idx, currentCanonicalId, suppressAnim, startIndex) => {
      const row = createTrackRow(list[idx], idx, currentCanonicalId, context, list, container);
      if (suppressAnim) {
        row.classList.add('no-enter-anim');
        row.style.animation = 'none';
        row.style.animationDelay = '0ms';
      } else {
        row.style.setProperty('--row-idx', String(Math.min(idx - startIndex, 16)));
      }
      return row;
    };

    const renderVirtualSlice = (isScrollUpdate = false, force = false, isRemeasure = false) => {
      if (container._isDraggingReorder) return;
      const list = container._virtualTracks;
      if (!Array.isArray(list) || list.length === 0) return;
      const isVisible = container.offsetParent !== null;
      if (isScrollUpdate && !isVisible) return;

      const total = list.length;
      let stride = getRowStride();
      if (isVisible && !container._rowStride) {
        const existingRows = container.querySelectorAll(':scope > .track-row');
        if (existingRows.length >= 2) {
          const measured = existingRows[1].offsetTop - existingRows[0].offsetTop;
          if (measured > 24 && measured < 160) {
            const prevStride = stride;
            container._rowStride = measured;
            stride = measured;
            if (Math.abs(measured - prevStride) >= 1) force = true;
          }
        }
      }
      const viewportH = scrollParent.clientHeight || window.innerHeight || 800;
      const listOffsetTop = isVisible ? getListOffsetTop(true) : 0;
      const relTop = isVisible ? Math.max(0, (scrollParent.scrollTop || 0) - listOffsetTop) : 0;
      const overscan = 18;
      const margin = 6;
      const visStart = Math.max(0, Math.floor(relTop / stride));
      const visEnd = Math.min(total, Math.ceil((relTop + viewportH) / stride));

      if (!force && container._lastStartIndex >= 0 && container._lastEndIndex > container._lastStartIndex) {
        const needTop = Math.max(0, visStart - margin);
        const needBottom = Math.min(total, visEnd + margin);
        if (container._lastStartIndex <= needTop && container._lastEndIndex >= needBottom) {
          return;
        }
      }

      const startIndex = Math.max(0, visStart - overscan);
      const endIndex = Math.min(total, Math.max(visEnd + overscan, startIndex + Math.ceil(viewportH / stride) + overscan));

      if (!force && startIndex === container._lastStartIndex && endIndex === container._lastEndIndex) return;
      container._lastStartIndex = startIndex;
      container._lastEndIndex = endIndex;

      const suppressAnim = isScrollUpdate || force || !isFreshEntrance || container.classList.contains('cascade-done') || container.classList.contains('no-enter-anim');
      if (suppressAnim) {
        disableCascadeOnScroll();
      }

      container.style.setProperty('padding-top', (startIndex * stride) + 'px', 'important');
      container.style.setProperty('padding-bottom', (Math.max(0, total - endIndex) * stride) + 'px', 'important');

      const currentCanonicalId = state.currentTrack ? getTrackCanonicalId(state.currentTrack) : '';
      const prevRows = Array.from(container.querySelectorAll(':scope > .track-row'));
      let keptMin = Infinity;
      let keptMax = -1;
      let keptCount = 0;
      let keptFirst = null;
      let keptLast = null;

      for (let i = 0; i < prevRows.length; i++) {
        const r = prevRows[i];
        const rIdx = parseInt(r.dataset.trackIndex, 10);
        if (!Number.isNaN(rIdx) && rIdx >= startIndex && rIdx < endIndex && r._trackData === list[rIdx] && rIdx > keptMax) {
          if (rIdx < keptMin) {
            keptMin = rIdx;
            keptFirst = r;
          }
          keptMax = rIdx;
          keptLast = r;
          keptCount++;
        } else {
          r.remove();
        }
      }

      const isContiguousReuse = keptCount > 0 && keptFirst && keptLast && keptCount === (keptMax - keptMin + 1);
      if (isContiguousReuse) {
        if (startIndex < keptMin) {
          const preFrag = document.createDocumentFragment();
          for (let idx = startIndex; idx < keptMin; idx++) {
            preFrag.appendChild(buildRow(list, idx, currentCanonicalId, suppressAnim, startIndex));
          }
          container.insertBefore(preFrag, keptFirst);
        }
        if (keptMax + 1 < endIndex) {
          const postFrag = document.createDocumentFragment();
          for (let idx = keptMax + 1; idx < endIndex; idx++) {
            postFrag.appendChild(buildRow(list, idx, currentCanonicalId, suppressAnim, startIndex));
          }
          keptLast.after(postFrag);
        }
      } else {
        container.querySelectorAll(':scope > .track-row').forEach(r => r.remove());
        const frag = document.createDocumentFragment();
        for (let idx = startIndex; idx < endIndex; idx++) {
          frag.appendChild(buildRow(list, idx, currentCanonicalId, suppressAnim, startIndex));
        }
        container.appendChild(frag);
      }

      if (isVisible && (!container._rowStride || force)) {
        const rows = container.querySelectorAll(':scope > .track-row');
        if (rows.length >= 2) {
          const measured = rows[1].offsetTop - rows[0].offsetTop;
          if (measured > 24 && measured < 160 && Math.abs(measured - stride) >= 1) {
            container._rowStride = measured;
            container.style.setProperty('padding-top', (startIndex * measured) + 'px', 'important');
            container.style.setProperty('padding-bottom', (Math.max(0, total - endIndex) * measured) + 'px', 'important');
            if (startIndex > 0 && !isRemeasure) {
              container._lastStartIndex = -1;
              container._lastEndIndex = -1;
              renderVirtualSlice(isScrollUpdate, true, true);
              return;
            }
          }
        }
      }
      if (!isVisible && !container._pendingMeasureRaf) {
        container._pendingMeasureRaf = requestAnimationFrame(() => {
          container._pendingMeasureRaf = 0;
          if (container.offsetParent !== null && !container._rowStride) {
            renderVirtualSlice(false, true, true);
          }
        });
      }
      highlightPlayingRow();
      if (typeof refreshOverflowFades === 'function') refreshOverflowFades(container);
    };

    renderVirtualSlice(false, true, false);
    scheduleCascadeDone();

    let scrollRaf = 0;
    const scheduleSlice = (forceResize = false) => {
      disableCascadeOnScroll();
      if (scrollRaf) return;
      scrollRaf = requestAnimationFrame(() => {
        scrollRaf = 0;
        if (!container.isConnected) {
          scrollParent.removeEventListener('scroll', onScroll);
          window.removeEventListener('resize', onResize);
          if (container._vResizeObserver) {
            try { container._vResizeObserver.disconnect(); } catch (_) {}
          }
          return;
        }
        if (forceResize) {
          container._rowStride = 0;
          container._cachedListOffsetTop = undefined;
          container._lastStartIndex = -1;
          container._lastEndIndex = -1;
        }
        renderVirtualSlice(true, forceResize, false);
      });
    };
    const onScroll = () => scheduleSlice(false);
    const onResize = () => scheduleSlice(true);

    container._vScrollHandler = onScroll;
    container._vScrollTarget = scrollParent;
    scrollParent.addEventListener('scroll', onScroll, { passive: true });
    container._vResizeHandler = onResize;
    window.addEventListener('resize', onResize, { passive: true });
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => scheduleSlice(true));
      ro.observe(scrollParent);
      container._vResizeObserver = ro;
    }
  }

  function updateTrackPlayingIndicators() {
    document.querySelectorAll('.track-playing-indicator').forEach((ind) => ind.remove());
  }
  window.updateTrackPlayingIndicators = updateTrackPlayingIndicators;
  var _trackIndResizeRaf = 0;
  var scheduleTrackPlayingIndicatorsNoAnim = () => {
    if (_trackIndResizeRaf) return;
    _trackIndResizeRaf = requestAnimationFrame(() => {
      _trackIndResizeRaf = 0;
      updateTrackPlayingIndicators();
    });
  };
  window.addEventListener('resize', scheduleTrackPlayingIndicatorsNoAnim);
  if (el.mainContent && typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(scheduleTrackPlayingIndicatorsNoAnim).observe(el.mainContent);
  }

  var _activePlayingRows = new Set();
  function highlightPlayingRow() {
    const currentCanonicalId = state.currentTrack ? getTrackCanonicalId(state.currentTrack) : '';
    const optimisticRow = state._optimisticPlayingRow;
    state._optimisticPlayingRow = null;
    if (_activePlayingRows.size > 0) {
      for (const r of _activePlayingRows) {
        if (!r || !r.isConnected || !currentCanonicalId || r.dataset.canonicalId !== currentCanonicalId || (optimisticRow && r !== optimisticRow)) {
          if (r && r.classList) r.classList.remove('playing');
          _activePlayingRows.delete(r);
        }
      }
    } else {
      document.querySelectorAll('.track-row.playing').forEach(r => {
        if (!currentCanonicalId || r.dataset.canonicalId !== currentCanonicalId || (optimisticRow && r !== optimisticRow)) {
          r.classList.remove('playing');
        } else {
          _activePlayingRows.add(r);
        }
      });
    }

    if (optimisticRow && optimisticRow.isConnected && (!currentCanonicalId || optimisticRow.dataset.canonicalId === currentCanonicalId)) {
      optimisticRow.classList.add('playing');
      _activePlayingRows.add(optimisticRow);
    } else if (currentCanonicalId) {
      try {
        const matches = document.querySelectorAll(`.track-row[data-canonical-id="${CSS.escape(currentCanonicalId)}"]`);
        if (matches.length === 1) {
          matches[0].classList.add('playing');
          _activePlayingRows.add(matches[0]);
        } else if (matches.length > 1) {
          const targetIdx = String(state.currentTrackIndexInContext);
          const exact = Array.from(matches).find(r => r.dataset.trackIndex === targetIdx);
          const chosen = exact || matches[0];
          chosen.classList.add('playing');
          _activePlayingRows.add(chosen);
        }
      } catch (_) {}
    }
    if (typeof updateTrackPlayingIndicators === 'function' && document.querySelector('.track-playing-indicator')) {
      updateTrackPlayingIndicators();
    }
  }

  var artistBioCache = new Map();
  {
    const origBioSet = artistBioCache.set.bind(artistBioCache);
    artistBioCache.set = (k, v) => {
      const res = origBioSet(k, v);
      if (artistBioCache.size > 30) {
        if (typeof boundMap === 'function') boundMap(artistBioCache, 30);
        else {
          const oldest = artistBioCache.keys().next().value;
          if (oldest !== undefined) artistBioCache.delete(oldest);
        }
      }
      return res;
    };
  }


  function restoreDiscoverHomeState(forceHome = false) {
    const hasSearchQuery = !forceHome && el.searchInput && el.searchInput.value.trim().length > 0;
    const isSearchActive = hasSearchQuery && el.searchResultsContainer && !el.searchResultsContainer.classList.contains('hidden');

    if (isSearchActive) {
      if (el.discoverEmpty) el.discoverEmpty.classList.add('hidden');
      if (el.searchResultsContainer) {
        el.searchResultsContainer.classList.remove('hidden', 'view-hidden');
        el.searchResultsContainer.style.display = '';
      }
      if (el.viewDiscover) el.viewDiscover.classList.add('has-search-results');
      if (typeof syncHomeAmbientVisibility === 'function') syncHomeAmbientVisibility();
      return;
    }

    if (forceHome || !hasSearchQuery) {
      if (el.searchInput) el.searchInput.value = '';
      if (el.searchClearBtn) el.searchClearBtn.classList.add('hidden');
      state.searchQuery = '';
      state.searchHasMore = false;
      const artistCardContainer = document.getElementById('search-artist-card-container');
      if (artistCardContainer) artistCardContainer.innerHTML = '';
      const albumsContainer = document.getElementById('search-albums-container');
      if (albumsContainer) albumsContainer.innerHTML = '';
      const playlistsContainer = document.getElementById('search-playlists-container');
      if (playlistsContainer) playlistsContainer.innerHTML = '';
    }

    if (el.searchResultsContainer) {
      el.searchResultsContainer.classList.add('hidden', 'view-hidden');
      el.searchResultsContainer.style.display = 'none';
    }
    if (el.viewDiscover) el.viewDiscover.classList.remove('has-search-results');
    if (el.discoverEmpty) {
      el.discoverEmpty.classList.remove('hidden');
      el.discoverEmpty.style.display = '';
    }
    if (el.discoverHome) {
      el.discoverHome.classList.remove('hidden');
      el.discoverHome.style.display = 'contents';
    }

    const isSpotify = (localStorage.getItem('riff_home_layout') || 'spotify') === 'spotify';
    document.body.classList.toggle('home-spotify', isSpotify);
    const spHome = document.getElementById('sp-home');
    const homeHero = document.getElementById('home-hero');

    if (isSpotify) {
      if (homeHero) homeHero.style.display = 'none';
      if (spHome) {
        spHome.classList.remove('hidden');
        spHome.style.display = '';
      }
      if (typeof renderSpotifyHome === 'function') renderSpotifyHome();
    } else {
      if (spHome) spHome.style.display = 'none';
      if (homeHero) {
        homeHero.classList.remove('hidden');
        homeHero.style.display = '';
      }
      if (typeof initHomeHero === 'function') initHomeHero();
    }
    if (typeof syncHomeAmbientVisibility === 'function') syncHomeAmbientVisibility();
  }

  window.closePresetsDrawer = () => {
    if (openDrawerState === 'presets') {
      openDrawerState = null;
      applyDrawerState();
    }
  };

  var settingsCloseTimer = null;
  function openSettingsModal(cat) {
    if (!el.viewSettings) return;
    if (typeof resetSettingsSearch === 'function') resetSettingsSearch();
    if (settingsCloseTimer) { clearTimeout(settingsCloseTimer); settingsCloseTimer = null; }
    const savedCat = cat || localStorage.getItem('riff_settings_cat');
    el.viewSettings.classList.add('active', 'modal-open');
    el.viewSettings._activeCat = null;
    showSettingsCategory((savedCat === 'overview' || !savedCat) ? 'interface' : savedCat);
    if (typeof window.syncAllSettingsVisibility === 'function') window.syncAllSettingsVisibility(true);
    setTimeout(() => {
      if (typeof window.syncAllSettingsVisibility === 'function') window.syncAllSettingsVisibility(true);
      if (typeof syncAllThemeToggleIndicators === 'function') syncAllThemeToggleIndicators();
      if (typeof window.syncSettingsNavIndicator === 'function') window.syncSettingsNavIndicator();
      updateOfflineStorageUI();
      updateMusicFolderUI();
      updateDownloadFolderUI();
      updateDownloadCaptionPath();
      checkToolsStatus(false);
    }, 60);
  }
  function closeSettingsModal() {
    if (typeof resetSettingsSearch === 'function') resetSettingsSearch();
    if (typeof updateAboutSupportLottieState === 'function') updateAboutSupportLottieState(false);
    const btnSbSettings = document.getElementById('btn-sb-settings');
    if (btnSbSettings) btnSbSettings.classList.remove('active');
    if (!el.viewSettings || !el.viewSettings.classList.contains('active')) return;
    el.viewSettings._activeCat = null;
    el.viewSettings.classList.remove('modal-open');
    if (settingsCloseTimer) clearTimeout(settingsCloseTimer);
    settingsCloseTimer = setTimeout(() => {
      settingsCloseTimer = null;
      if (el.viewSettings && !el.viewSettings.classList.contains('modal-open')) {
        el.viewSettings.classList.remove('active');
      }
    }, 200);
  }
  window.openSettingsModal = openSettingsModal;
  window.closeSettingsModal = closeSettingsModal;

  var pageNavHistory = {
    stack: [{ view: 'discover' }],
    index: 0,
    isNavigating: false,
    push(entry) {
      if (this.isNavigating || !entry || !entry.view || entry.view === 'settings') return;
      const cur = this.stack[this.index];
      if (cur && cur.view === entry.view) {
        if (entry.view === 'playlist-detail' && cur.id === entry.id) return;
        if (entry.view === 'album' && cur.album && entry.album && (cur.album.id === entry.album.id || cur.album === entry.album)) return;
        if (entry.view === 'artist' && cur.artist === entry.artist) return;
        if (entry.view !== 'playlist-detail' && entry.view !== 'album' && entry.view !== 'artist') return;
      }
      this.stack = this.stack.slice(0, this.index + 1);
      this.stack.push(entry);
      if (this.stack.length > 50) {
        this.stack.shift();
      }
      this.index = this.stack.length - 1;
      this.updateButtons();
    },
    back() {
      if (this.index > 0) {
        this.index--;
        this.go(this.stack[this.index]);
      }
    },
    forward() {
      if (this.index < this.stack.length - 1) {
        this.index++;
        this.go(this.stack[this.index]);
      }
    },
    go(entry) {
      if (!entry || !entry.view) return;
      this.isNavigating = true;
      try {
        if (entry.view === 'playlist-detail' && entry.id) {
          openPlaylistDetail(entry.id);
        } else if (entry.view === 'album' && entry.album) {
          openAlbum(entry.album);
        } else if (entry.view === 'artist' && entry.artist) {
          openArtistProfile(entry.artist);
        } else if (entry.view && entry.view !== 'settings') {
          switchView(entry.view);
        }
      } catch (err) {
        console.warn('pageNavHistory navigation error:', err);
      } finally {
        this.isNavigating = false;
        this.updateButtons();
      }
    },
    updateButtons() {
      const btnBack = document.getElementById('btn-nav-back');
      const btnForward = document.getElementById('btn-nav-forward');
      const canGoBack = this.index > 0;
      const canGoForward = this.index < this.stack.length - 1;
      if (btnBack) {
        btnBack.disabled = !canGoBack;
        btnBack.classList.toggle('disabled', !canGoBack);
      }
      if (btnForward) {
        btnForward.disabled = !canGoForward;
        btnForward.classList.toggle('disabled', !canGoForward);
      }
    }
  };
  window.pageNavHistory = pageNavHistory;

  var switchViewRafId = 0;
  var switchViewSecondaryRafId = 0;
  var switchViewToken = 0;

  function getSwitchViewRenderSig(viewName) {
    if (viewName === 'favorites') {
      const list = state.favorites || [];
      const q = el.favoritesSearchInput ? el.favoritesSearchInput.value.trim() : '';
      const sort = el.favoritesSort ? el.favoritesSort.value : '';
      let sig = `${list.length}|${q}|${sort}|${localStorage.getItem('riff_user_nickname') || ''}`;
      for (let i = 0; i < list.length; i++) {
        const tr = list[i];
        sig += `|${tr && (tr.id || '')}:${tr && (tr.title || '')}:${tr && (tr.artist || '')}`;
      }
      return sig;
    }
    if (viewName === 'history') {
      const list = state.history || [];
      let sig = String(list.length);
      for (let i = 0; i < list.length; i++) {
        const tr = list[i];
        sig += `|${tr && (tr.id || '')}:${tr && (tr.title || '')}:${tr && (tr.artist || '')}`;
      }
      return sig;
    }
    if (viewName === 'queue') {
      const list = state.queue || [];
      let sig = `${list.length}|${state.queueIndex}`;
      for (let i = 0; i < list.length; i++) {
        const tr = list[i];
        sig += `|${tr && (tr.id || '')}:${tr && (tr.title || '')}`;
      }
      return sig;
    }
    return '';
  }

  function switchView(viewName) {
    if (typeof resetSettingsSearch === 'function') resetSettingsSearch();
    const btnSbSettings = document.getElementById('btn-sb-settings');
    if (btnSbSettings) btnSbSettings.classList.toggle('active', viewName === 'settings');
    if (viewName === 'settings') {
      openSettingsModal();
      return;
    }
    if (el.viewSettings && el.viewSettings.classList.contains('active')) {
      closeSettingsModal();
    }
    if (state.selectedTracks && state.selectedTracks.size > 0) {
      clearTrackSelection();
    }
    const viewMap = {
      discover: el.viewDiscover || document.getElementById('view-discover'),
      library: el.viewLibrary || document.getElementById('view-library'),
      favorites: el.viewFavorites || document.getElementById('view-favorites'),
      albums: el.viewAlbums || document.getElementById('view-albums'),
      local: el.viewLocal || document.getElementById('view-local'),
      history: el.viewHistory || document.getElementById('view-history'),
      queue: el.viewQueue || document.getElementById('view-queue'),
      'playlist-detail': el.viewPlaylistDetail || document.getElementById('view-playlist-detail'),
      album: el.viewAlbum || document.getElementById('view-album'),
      artist: el.viewArtist || document.getElementById('view-artist')
    };
    const targetViewEl = viewMap[viewName] || null;
    if (state.currentView === viewName) {
      if (viewName === 'playlist-detail' && state._activePlaylistDetailId !== state.currentPlaylistId) {
        state._activePlaylistDetailId = state.currentPlaylistId;
      } else if (targetViewEl && targetViewEl.classList.contains('active')) {
        if (viewName !== 'artist') return;
      }
    }
    if (viewName === 'playlist-detail') {
      state._activePlaylistDetailId = state.currentPlaylistId;
    }
    if (state.currentView && state.currentView !== viewName) {
      if (state.currentView === 'artist') {
        state.artistLoadToken = (state.artistLoadToken || 0) + 1;
        if (state._artistAbortCtrl) {
          try { state._artistAbortCtrl.abort(); } catch (_) {}
          state._artistAbortCtrl = null;
        }
      }
      state.previousView = state.currentView;
    }
    state.currentView = viewName;
    if (typeof window.syncAnimationPreferences === 'function') {
      window.syncAnimationPreferences();
    }

    const mainContentEl = el.mainContent || document.getElementById('main-content') || document.querySelector('.main-content');
    if (mainContentEl) {
      mainContentEl.setAttribute('data-active-view', viewName);
      const isHeroGradientView = viewName === 'artist' || viewName === 'playlist-detail' || viewName === 'favorites' || viewName === 'local' || viewName === 'album';
      mainContentEl.classList.toggle('hero-gradient-view', isHeroGradientView);
      document.body.classList.toggle('hero-gradient-view', isHeroGradientView);
    }

    const allViews = [viewMap.discover, viewMap.library, viewMap.favorites, viewMap.albums, viewMap.local, viewMap.history, viewMap.queue, viewMap['playlist-detail'], viewMap.album, viewMap.artist];
    for (let i = 0; i < allViews.length; i++) {
      const v = allViews[i];
      if (!v) continue;
      if (v === targetViewEl) {
        if (!v.classList.contains('active')) v.classList.add('active');
      } else if (v.classList.contains('active')) {
        v.classList.remove('active');
      }
    }

    const nestedView = viewName === 'playlist-detail' || viewName === 'album' || viewName === 'artist';
    if (!nestedView) {
      const navMap = {
        discover: el.navDiscover,
        library: el.navLibrary,
        favorites: el.navFavorites,
        albums: el.navAlbums,
        local: el.navLocal,
        history: el.navHistory,
        queue: el.navQueue
      };
      const targetNavEl = navMap[viewName] || null;
      const allNavs = [el.navDiscover, el.navLibrary, el.navFavorites, el.navAlbums, el.navLocal, el.navHistory, el.navQueue, el.navSettings];
      for (let i = 0; i < allNavs.length; i++) {
        const n = allNavs[i];
        if (!n) continue;
        if (n === targetNavEl) {
          if (!n.classList.contains('active')) n.classList.add('active');
        } else if (n.classList.contains('active')) {
          n.classList.remove('active');
        }
      }
    }

    const btnTopSearchHome = document.getElementById('btn-top-search-home');
    if (btnTopSearchHome) btnTopSearchHome.classList.toggle('active', viewName === 'discover');

    if (pageNavHistory && !pageNavHistory.isNavigating && viewName !== 'settings') {
      if (viewName === 'playlist-detail') {
        if (state.currentPlaylistId) {
          pageNavHistory.push({ view: 'playlist-detail', id: state.currentPlaylistId });
        }
      } else if (viewName === 'album') {
        if (state.currentAlbum) {
          pageNavHistory.push({ view: 'album', album: state.currentAlbum });
        }
      } else if (viewName === 'artist') {
        if (state.currentArtist) {
          pageNavHistory.push({ view: 'artist', artist: state.currentArtist });
        }
      } else {
        pageNavHistory.push({ view: viewName });
      }
    }

    if (switchViewRafId) {
      cancelAnimationFrame(switchViewRafId);
      switchViewRafId = 0;
    }
    if (switchViewSecondaryRafId) {
      cancelAnimationFrame(switchViewSecondaryRafId);
      switchViewSecondaryRafId = 0;
    }
    const token = ++switchViewToken;

    switchViewRafId = requestAnimationFrame(() => {
      switchViewRafId = 0;
      if (token !== switchViewToken || state.currentView !== viewName) return;

      if (mainContentEl && mainContentEl.scrollTop !== 0) mainContentEl.scrollTop = 0;
      if (targetViewEl && targetViewEl.scrollTop !== 0) targetViewEl.scrollTop = 0;
      updateNavIndicator(true);

      if (viewName === 'discover') {
        restoreDiscoverHomeState(false);
      } else if (viewName === 'library') {
        if (typeof renderUnifiedLibraryView === 'function') {
          renderUnifiedLibraryView();
        }
      } else if (viewName === 'favorites') {
        const sig = getSwitchViewRenderSig('favorites');
        const populated = Boolean(el.favoritesTracksList && el.favoritesTracksList.childElementCount > 0);
        if (!populated || !el.viewFavorites || el.viewFavorites._lastSwitchSig !== sig) {
          renderFavoritesView();
          if (el.viewFavorites) el.viewFavorites._lastSwitchSig = sig;
        }
      } else if (viewName === 'albums') {
        renderSavedAlbums();
      } else if (viewName === 'local') {
        renderLocalView();
      } else if (viewName === 'history') {
        const sig = getSwitchViewRenderSig('history');
        const listEl = el.viewHistory ? el.viewHistory.querySelector('.tracks-list') : null;
        const populated = Boolean(listEl && listEl.childElementCount > 0);
        if (!populated || !el.viewHistory || el.viewHistory._lastSwitchSig !== sig) {
          renderHistoryView();
          if (el.viewHistory) el.viewHistory._lastSwitchSig = sig;
        }
      } else if (viewName === 'queue') {
        const sig = getSwitchViewRenderSig('queue');
        const listEl = el.viewQueue ? el.viewQueue.querySelector('.tracks-list') : null;
        const populated = Boolean(listEl && listEl.childElementCount > 0);
        if (!populated || !el.viewQueue || el.viewQueue._lastSwitchSig !== sig) {
          renderQueueView();
          if (el.viewQueue) el.viewQueue._lastSwitchSig = sig;
        }
      }

      highlightPlayingRow();

      switchViewSecondaryRafId = requestAnimationFrame(() => {
        switchViewSecondaryRafId = 0;
        if (token !== switchViewToken || state.currentView !== viewName) return;
        if (viewName !== 'playlist-detail') {
          document.querySelectorAll('#btn-save-community-playlist, .comm-save-lib-btn').forEach(node => node.remove());
        }
        document.querySelectorAll('.content-view:not(.active) .tracks-list').forEach(list => {
          if (list.id === 'queue-tracks-list') {
            list._cascadeKey = '';
            list.classList.remove('cascade-done', 'no-enter-anim');
          } else {
            list.classList.add('cascade-done', 'no-enter-anim');
          }
        });
        refreshNavBadges();
        if (typeof syncHomeAmbientVisibility === 'function') syncHomeAmbientVisibility();
        updateFxVisibility();
        if (typeof renderSidebarLibraryFeed === 'function') renderSidebarLibraryFeed();
        if (typeof updateActiveCoverBg === 'function') updateActiveCoverBg();
      });
    });
  }

  var cachedSidebarNav = null;
  var cachedSidebarNavItems = null;
  var cachedSettingsNav = null;
  var cachedAudioTabs = null;

  function getCachedSidebarNav() {
    if (!cachedSidebarNav || !cachedSidebarNav.isConnected) {
      cachedSidebarNav = document.querySelector('.sidebar-nav');
      cachedSidebarNavItems = null;
    }
    return cachedSidebarNav;
  }
  function getCachedSidebarNavItems() {
    const sNav = getCachedSidebarNav();
    if (!sNav) return [];
    if (!cachedSidebarNavItems || cachedSidebarNavItems.length === 0 || !cachedSidebarNavItems[0].isConnected) {
      cachedSidebarNavItems = [...sNav.querySelectorAll('.nav-item')];
    }
    return cachedSidebarNavItems;
  }
  function getCachedSettingsNav() {
    if (!cachedSettingsNav || !cachedSettingsNav.isConnected) {
      cachedSettingsNav = document.querySelector('.settings-nav');
    }
    return cachedSettingsNav;
  }
  function getCachedAudioTabs() {
    if (!cachedAudioTabs || !cachedAudioTabs.isConnected) {
      cachedAudioTabs = document.getElementById('audio-tabs');
    }
    return cachedAudioTabs;
  }

  function applyStackedRadius(container, itemSelector, horizontal) {
    if (!container) return;
    const raw = Array.isArray(container) ? container : (itemSelector ? [...container.querySelectorAll(itemSelector)] : [...container.children]);
    const items = raw.filter((n) => !n.classList.contains('hidden') && n.style.display !== 'none' && !n.hidden);
    const stackClasses = ['stack-only', 'stack-first', 'stack-mid', 'stack-last'];
    items.forEach((n, i) => {
      const target = items.length === 1 ? 'stack-only' : i === 0 ? 'stack-first' : i === items.length - 1 ? 'stack-last' : 'stack-mid';
      const needH = !!horizontal;
      if (n.classList.contains('stack-h') !== needH) n.classList.toggle('stack-h', needH);
      stackClasses.forEach((cls) => {
        if (cls === target) {
          if (!n.classList.contains(cls)) n.classList.add(cls);
        } else {
          if (n.classList.contains(cls)) n.classList.remove(cls);
        }
      });
    });
  }
  var stackRetry = false;
  var isRefreshingStacks = false;
  function refreshStacks() {
    if (isRefreshingStacks) return;
    isRefreshingStacks = true;
    try {
      const sNav = getCachedSidebarNav();
      if (sNav) {
        const all = getCachedSidebarNavItems();
        const visible = all.filter((n) => !n.classList.contains('hidden') && n.style.display !== 'none' && !n.hidden);
        if (all.length > 0 && visible.length === 0) {
          if (!stackRetry) {
            stackRetry = true;
            requestAnimationFrame(() => { stackRetry = false; refreshStacks(); });
          }
          return;
        }
        const stackClasses = ['stack-only', 'stack-first', 'stack-mid', 'stack-last', 'stack-h'];
        all.forEach((n) => {
          for (let c = 0; c < stackClasses.length; c++) {
            if (n.classList.contains(stackClasses[c])) n.classList.remove(stackClasses[c]);
          }
        });
      }
      applyStackedRadius(getCachedSettingsNav(), '.settings-nav-btn', false);
    } finally {
      if (stackObserver) stackObserver.takeRecords();
      isRefreshingStacks = false;
    }
  }

  var stackRaf = 0;
  var stackObserver = new MutationObserver(() => {
    if (isRefreshingStacks) return;
    if (stackRaf) return;
    stackRaf = requestAnimationFrame(() => {
      stackRaf = 0;
      refreshStacks();
    });
  });
  ['.sidebar-nav', '.settings-nav'].forEach((s) => {
    const n = document.querySelector(s);
    if (n) stackObserver.observe(n, { attributes: true, attributeFilter: ['class', 'style'], childList: true, subtree: true });
  });

var navIndicatorAnimId = 0;
var navIndicatorCurTop = null;
var navIndicatorCurBot = null;
var navItemCoordsCache = new Map();

function invalidateNavCoordsCache() {
  navItemCoordsCache.clear();
}
window.invalidateNavCoordsCache = invalidateNavCoordsCache;

function solveCubicBezier(p1x, p1y, p2x, p2y, x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  let t = x;
  for (let i = 0; i < 8; i++) {
    const inv = 1 - t;
    const curX = 3 * inv * inv * t * p1x + 3 * inv * t * t * p2x + t * t * t;
    const dx = 3 * inv * inv * p1x + 6 * inv * t * (p2x - p1x) + 3 * t * t * (1 - p2x);
    if (Math.abs(curX - x) < 1e-5 || Math.abs(dx) < 1e-5) break;
    t -= (curX - x) / dx;
  }
  t = Math.max(0, Math.min(1, t));
  const inv = 1 - t;
  return 3 * inv * inv * t * p1y + 3 * inv * t * t * p2y + t * t * t;
}

function getNavItemOffsetInSidebar(btn, nav) {
  if (!btn || !nav || document.body.classList.contains('sidebar-expanded')) return null;
  const cached = navItemCoordsCache.get(btn);
  if (cached) return cached;

  const navRect = nav.getBoundingClientRect();
  const navScale = (nav.offsetHeight > 0 && navRect.height > 0) ? (navRect.height / nav.offsetHeight) : 1;
  const allItems = typeof getCachedSidebarNavItems === 'function' ? getCachedSidebarNavItems() : nav.querySelectorAll('.nav-item');
  for (let i = 0; i < allItems.length; i++) {
    const item = allItems[i];
    if (!item || navItemCoordsCache.has(item)) continue;
    if (item.offsetWidth <= 0 || item.offsetHeight <= 0) continue;
    const ind = item.querySelector('.nav-indicator') || item;
    if (ind.offsetWidth <= 0 || ind.offsetHeight <= 0) continue;
    const indRect = ind.getBoundingClientRect();
    let y = 0;
    if (navRect.height > 0 && indRect.height > 0) {
      y = (indRect.top - navRect.top) / (navScale || 1);
    } else {
      let cur = ind;
      while (cur && cur !== nav && cur !== document.body) {
        y += cur.offsetTop || 0;
        cur = cur.offsetParent;
      }
    }
    const h = ind.offsetHeight || item.offsetHeight || 48;
    navItemCoordsCache.set(item, { top: y, height: h });
  }
  return navItemCoordsCache.get(btn) || null;
}

function moveNavIndicator(targetBtn, animate = true) {
  const indicator = document.getElementById('nav-active-indicator');
  const nav = getCachedSidebarNav() || document.querySelector('.sidebar-nav');
  if (!indicator || !nav) return;

  if (navIndicatorAnimId) {
    cancelAnimationFrame(navIndicatorAnimId);
    navIndicatorAnimId = 0;
  }

  const isReduced = !animate || document.body.classList.contains('perf') || document.documentElement.classList.contains('force-reduced-motion');
  const isExpanded = document.body.classList.contains('sidebar-expanded');
  const baseHide = isExpanded || !targetBtn || targetBtn.id === 'nav-discover' || targetBtn.classList.contains('nav-collapsed') || targetBtn.hidden || targetBtn.style.display === 'none' || !targetBtn.isConnected;
  const box = baseHide ? null : getNavItemOffsetInSidebar(targetBtn, nav);
  const shouldHide = baseHide || !box;

  const allNavItems = typeof getCachedSidebarNavItems === 'function' ? getCachedSidebarNavItems() : nav.querySelectorAll('.nav-item');
  for (let i = 0; i < allNavItems.length; i++) {
    const b = allNavItems[i];
    if (b !== targetBtn && b.classList.contains('indicator-arrived')) {
      b.classList.remove('indicator-arrived');
    }
  }

  if (shouldHide) {
    indicator.classList.add('is-hidden');
    targetBtn?.classList.add('indicator-arrived');
    return;
  }

  indicator.classList.remove('is-hidden');
  const destTop = box.top;
  const destH = Math.max(44, box.height || 48);
  const destBot = destTop + destH;

  if (isReduced || navIndicatorCurTop === null || navIndicatorCurBot === null) {
    navIndicatorCurTop = destTop;
    navIndicatorCurBot = destBot;
    indicator.style.transform = `translate3d(0, ${destTop.toFixed(2)}px, 0)`;
    indicator.style.height = `${destH.toFixed(2)}px`;
    targetBtn.classList.add('indicator-arrived');
    return;
  }

  const startTop = navIndicatorCurTop;
  const startBot = navIndicatorCurBot;
  const dist = Math.abs(destTop - startTop);
  if (dist < 1.5) {
    navIndicatorCurTop = destTop;
    navIndicatorCurBot = destBot;
    indicator.style.transform = `translate3d(0, ${destTop.toFixed(2)}px, 0)`;
    indicator.style.height = `${destH.toFixed(2)}px`;
    targetBtn.classList.add('indicator-arrived');
    return;
  }

  const movingDown = destTop > startTop;
  const totalDur = Math.min(390, Math.max(310, 290 + Math.min(dist, 240) * 0.38));
  const maxPillH = Math.min(112, destH + Math.max(34, dist * 0.58));
  const startTime = performance.now();
  let arrivedSet = false;

  const step = (now) => {
    const rawT = Math.min(1, (now - startTime) / totalDur);
    const kLead = solveCubicBezier(0.2, 0.92, 0.28, 1, rawT);
    const kTrail = solveCubicBezier(0.46, 0.04, 0.24, 1, rawT);

    if (movingDown) {
      const bot = startBot + (destBot - startBot) * kLead;
      const rawTop = startTop + (destTop - startTop) * kTrail;
      navIndicatorCurBot = bot;
      navIndicatorCurTop = Math.min(bot - destH, Math.max(rawTop, bot - maxPillH));
    } else {
      const top = startTop + (destTop - startTop) * kLead;
      const rawBot = startBot + (destBot - startBot) * kTrail;
      navIndicatorCurTop = top;
      navIndicatorCurBot = Math.max(top + destH, Math.min(rawBot, top + maxPillH));
    }

    const curH = Math.max(destH, navIndicatorCurBot - navIndicatorCurTop);
    indicator.style.transform = `translate3d(0, ${navIndicatorCurTop.toFixed(2)}px, 0)`;
    indicator.style.height = `${curH.toFixed(2)}px`;

    if (!arrivedSet && rawT >= 0.45) {
      arrivedSet = true;
      targetBtn.classList.add('indicator-arrived');
    }

    if (rawT < 1) {
      navIndicatorAnimId = requestAnimationFrame(step);
    } else {
      navIndicatorAnimId = 0;
      navIndicatorCurTop = destTop;
      navIndicatorCurBot = destBot;
      indicator.style.transform = `translate3d(0, ${destTop.toFixed(2)}px, 0)`;
      indicator.style.height = `${destH.toFixed(2)}px`;
      targetBtn.classList.add('indicator-arrived');
    }
  };
  navIndicatorAnimId = requestAnimationFrame(step);
}

var _navIndUpdateRaf = 0;
function updateNavIndicator(animate) {
  if (_navIndUpdateRaf) cancelAnimationFrame(_navIndUpdateRaf);
  _navIndUpdateRaf = requestAnimationFrame(() => {
    _navIndUpdateRaf = 0;
    invalidateNavCoordsCache();
    const sNav = getCachedSidebarNav() || document.querySelector('.sidebar-nav');
    const active = sNav ? sNav.querySelector('.nav-item.active') : null;
    moveNavIndicator(active, animate);
  });
}
window.updateNavIndicator = updateNavIndicator;

  window.addEventListener('resize', () => {
    invalidateNavCoordsCache();
    updateNavIndicator(false);
  });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => {
    invalidateNavCoordsCache();
    updateNavIndicator(false);
  });
  var sidebarNavElem = document.querySelector('.sidebar-nav');
  if (sidebarNavElem) {
    refreshStacks();
    new ResizeObserver(() => {
      invalidateNavCoordsCache();
      if (!navIndicatorAnimId) updateNavIndicator(false);
    }).observe(sidebarNavElem);
  }

  var PLAY_MORPH_PLAY_1 = [
    3, 5.0329,
    3, 3.8783, 3.6336, 2.9361, 4.525, 2.4227,
    5.4163, 1.9093, 6.5655, 1.8248, 7.5966, 2.3855,
    11.8673, 4.7078, 16.1379, 7.0302, 20.4086, 9.3526,
    20.9391, 9.6411, 21.3369, 10.0441, 21.6022, 10.5044,
    21.8674, 10.9648, 22, 11.4824, 22, 12,
    22, 12.05, 21.9333, 12.15, 21.8, 12.15,
    20.5333, 12.15, 19.2667, 12.15, 18, 12.15,
    14, 12.15, 10, 12.15, 6, 12.15,
    5, 12.15, 4, 12.15, 3, 12.15,
    3, 9.7776, 3, 7.4053, 3, 5.0329
  ];
  var PLAY_MORPH_PLAY_2 = [
    3, 18.9671,
    3, 16.5947, 3, 14.2224, 3, 11.85,
    4, 11.85, 5, 11.85, 6, 11.85,
    10, 11.85, 14, 11.85, 18, 11.85,
    19.2667, 11.85, 20.5333, 11.85, 21.8, 11.85,
    21.9333, 11.85, 22, 11.95, 22, 12,
    22, 12.5176, 21.8674, 13.0352, 21.6022, 13.4956,
    21.3369, 13.9559, 20.9391, 14.3589, 20.4086, 14.6474,
    16.1379, 16.9698, 11.8673, 19.2922, 7.5966, 21.6145,
    6.5655, 22.1752, 5.4163, 22.0907, 4.525, 21.5773,
    3.6336, 21.0639, 3, 20.1217, 3, 18.9671
  ];
  var PLAY_MORPH_PAUSE_1 = [
    2, 6,
    2, 4.1144, 2, 3.1716, 2.5858, 2.5858,
    3.1716, 2, 4.1144, 2, 6, 2,
    10, 2, 14, 2, 18, 2,
    19.8856, 2, 20.8284, 2, 21.4142, 2.5858,
    22, 3.1716, 22, 4.1144, 22, 6,
    22, 7.8856, 22, 8.8284, 21.4142, 9.4142,
    20.8284, 10, 19.8856, 10, 18, 10,
    14, 10, 10, 10, 6, 10,
    4.1144, 10, 3.1716, 10, 2.5858, 9.4142,
    2, 8.8284, 2, 7.8856, 2, 6
  ];
  var PLAY_MORPH_PAUSE_2 = [
    2, 18,
    2, 16.1144, 2, 15.1716, 2.5858, 14.5858,
    3.1716, 14, 4.1144, 14, 6, 14,
    10, 14, 14, 14, 18, 14,
    19.8856, 14, 20.8284, 14, 21.4142, 14.5858,
    22, 15.1716, 22, 16.1144, 22, 18,
    22, 19.8856, 22, 20.8284, 21.4142, 21.4142,
    20.8284, 22, 19.8856, 22, 18, 22,
    14, 22, 10, 22, 6, 22,
    4.1144, 22, 3.1716, 22, 2.5858, 21.4142,
    2, 20.8284, 2, 19.8856, 2, 18
  ];

  function playMorphBezier(t) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    return 1 - Math.pow(1 - t, 3.5);
  }

  function buildPlayMorphPath(a, b, t) {
    let d = 'M' + (a[0] + (b[0] - a[0]) * t).toFixed(2) + ' ' + (a[1] + (b[1] - a[1]) * t).toFixed(2);
    for (let i = 2; i < 62; i += 6) {
      d += 'C' +
        (a[i] + (b[i] - a[i]) * t).toFixed(2) + ' ' +
        (a[i + 1] + (b[i + 1] - a[i + 1]) * t).toFixed(2) + ' ' +
        (a[i + 2] + (b[i + 2] - a[i + 2]) * t).toFixed(2) + ' ' +
        (a[i + 3] + (b[i + 3] - a[i + 3]) * t).toFixed(2) + ' ' +
        (a[i + 4] + (b[i + 4] - a[i + 4]) * t).toFixed(2) + ' ' +
        (a[i + 5] + (b[i + 5] - a[i + 5]) * t).toFixed(2);
    }
    return d + 'Z';
  }

  function ensurePlayMorphElements(button) {
    if (!button) return null;
    let svg = button.querySelector('.play-morph-svg');
    if (!svg) {
      const ns = 'http://www.w3.org/2000/svg';
      button.querySelectorAll('.play-morph-layer, .play-icon, .pause-icon, #play-icon, #pause-icon, #tvk-play-icon, #tvk-pause-icon').forEach(n => n.remove());
      svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('xmlns', ns);
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('width', button.id === 'btn-tvk-play' ? '34' : '30');
      svg.setAttribute('height', button.id === 'btn-tvk-play' ? '34' : '30');
      svg.setAttribute('fill', 'currentColor');
      svg.setAttribute('class', 'play-icon play-morph-svg solar solar-play-bold');
      if (button.id === 'btn-play-pause') svg.id = 'play-icon';
      else if (button.id === 'btn-tvk-play') svg.id = 'tvk-play-icon';
      const g = document.createElementNS(ns, 'g');
      g.setAttribute('class', 'play-morph-group');
      g.setAttribute('transform', 'rotate(0 12 12)');
      const p1 = document.createElementNS(ns, 'path');
      p1.setAttribute('class', 'play-morph-p1');
      p1.setAttribute('fill', 'currentColor');
      const p2 = document.createElementNS(ns, 'path');
      p2.setAttribute('class', 'play-morph-p2');
      p2.setAttribute('fill', 'currentColor');
      g.appendChild(p1);
      g.appendChild(p2);
      svg.appendChild(g);
      button.insertBefore(svg, button.firstChild);
      if (button.id === 'btn-play-pause') {
        el.playIcon = svg;
        el.pauseIcon = null;
      }
    }
    const g = svg.querySelector('.play-morph-group');
    const p1 = svg.querySelector('.play-morph-p1');
    const p2 = svg.querySelector('.play-morph-p2');
    if (!g || !p1 || !p2) return null;
    return { svg, g, p1, p2 };
  }

  function applyPlayMorphFrame(els, p, angle) {
    els.p1.setAttribute('d', buildPlayMorphPath(PLAY_MORPH_PLAY_1, PLAY_MORPH_PAUSE_1, p));
    els.p2.setAttribute('d', buildPlayMorphPath(PLAY_MORPH_PLAY_2, PLAY_MORPH_PAUSE_2, p));
    els.g.style.transform = '';
    els.g.setAttribute('transform', 'rotate(' + angle.toFixed(2) + ' 12 12)');
  }

  function animatePlayMorphButton(button, playing, animate) {
    const els = ensurePlayMorphElements(button);
    if (!els) return;
    const target = playing ? 1 : 0;
    if (!button._playMorph) {
      const initP = button.classList.contains('playing') ? 1 : 0;
      button._playMorph = {
        progress: initP,
        target: initP,
        angle: initP * 90,
        startProgress: initP,
        startAngle: initP * 90,
        targetAngle: initP * 90,
        startTime: 0,
        duration: 250,
        rafId: 0,
        initialized: false
      };
    }
    const ms = button._playMorph;
    const reduced = !animate || document.body.classList.contains('perf');
    if (!ms.initialized) {
      ms.initialized = true;
      if (reduced || ms.progress === target) {
        if (ms.rafId) {
          cancelAnimationFrame(ms.rafId);
          ms.rafId = 0;
        }
        ms.progress = target;
        ms.target = target;
        ms.angle = target * 90;
        applyPlayMorphFrame(els, ms.progress, ms.angle);
        return;
      }
    } else if (ms.target === target) {
      if (reduced && ms.progress !== target) {
        if (ms.rafId) {
          cancelAnimationFrame(ms.rafId);
          ms.rafId = 0;
        }
        ms.progress = target;
        ms.angle = target * 90;
        applyPlayMorphFrame(els, ms.progress, ms.angle);
      }
      return;
    }

    if (ms.rafId) {
      cancelAnimationFrame(ms.rafId);
      ms.rafId = 0;
    }
    ms.target = target;
    const targetAngle = target ? 90 : 0;

    if (reduced) {
      ms.progress = target;
      ms.angle = targetAngle;
      applyPlayMorphFrame(els, ms.progress, ms.angle);
      return;
    }

    ms.startProgress = ms.progress;
    ms.startAngle = ms.angle;
    ms.targetAngle = targetAngle;
    ms.duration = Math.max(140, Math.round(250 * Math.abs(target - ms.startProgress)));
    ms.startTime = 0;

    const step = (now) => {
      if (!els.svg.isConnected) {
        ms.rafId = 0;
        return;
      }
      if (!ms.startTime) {
        ms.startTime = now;
        applyPlayMorphFrame(els, ms.startProgress, ms.startAngle);
        ms.rafId = requestAnimationFrame(step);
        return;
      }
      const raw = Math.max(0, Math.min(1, (now - ms.startTime) / ms.duration));
      const eased = playMorphBezier(raw);
      ms.progress = ms.startProgress + (ms.target - ms.startProgress) * eased;
      ms.angle = ms.startAngle + (ms.targetAngle - ms.startAngle) * eased;
      applyPlayMorphFrame(els, ms.progress, ms.angle);
      if (raw < 1) {
        ms.rafId = requestAnimationFrame(step);
      } else {
        ms.rafId = 0;
        ms.progress = ms.target;
        ms.angle = ms.targetAngle;
        applyPlayMorphFrame(els, ms.progress, ms.angle);
      }
    };
    ms.rafId = requestAnimationFrame(step);
  }

  function setPlayPauseState(playing, animate = true) {
    if (typeof setCoverRotationRate === 'function') setCoverRotationRate(playing);
    const isPlaying = !!playing;
    const buttons = Array.from(new Set([
      document.getElementById('btn-play-pause'),
      el.btnPlayPause,
      document.getElementById('btn-tvk-play'),
      document.getElementById('btn-mini-play')
    ].filter(Boolean)));

    buttons.forEach(b => {
      if (b._morphAnim) {
        try { b._morphAnim.cancel(); } catch (e) {}
        b._morphAnim = null;
      }
      animatePlayMorphButton(b, isPlaying, animate);
      b.classList.toggle('playing', isPlaying);
    });

    if (typeof window.syncHdTrackCardPlayButtons === 'function') window.syncHdTrackCardPlayButtons();
  }

  var bufferingDebounceTimer = null;
  var loadingDelayTimer = null;

  function updatePlayPauseButton(isPlaying, isBuffering = false) {
    const actuallyPlaying = isPauseFading ? false : !!(isPlaying !== undefined ? isPlaying : (state.isPlaying || (el.nativeAudio && !el.nativeAudio.paused && !el.nativeAudio.ended)));
    const btn = el.btnPlayPause;
    const tvkBtn = document.getElementById('btn-tvk-play');
    const miniBtn = document.getElementById('btn-mini-play');
    const playButtons = [btn, tvkBtn, miniBtn].filter(Boolean);

    if (bufferingDebounceTimer) {
      clearTimeout(bufferingDebounceTimer);
      bufferingDebounceTimer = null;
    }

    const pbSpinner = document.getElementById('playbar-spinner');
    const tvkSpinner = document.getElementById('tvk-play-spinner');
    if (pbSpinner) pbSpinner.classList.add('hidden');
    if (tvkSpinner) tvkSpinner.classList.add('hidden');

    const loading = Boolean(isBuffering || state.isLoadingTrack);
    if (loading) {
      setPlayPauseState(true, true);
      if (!loadingDelayTimer) {
        loadingDelayTimer = setTimeout(() => {
          loadingDelayTimer = null;
          if (Boolean(isBuffering || state.isLoadingTrack)) {
            playButtons.forEach(b => {
              b.classList.remove('buffering');
              b.classList.add('is-loading');
            });
          }
        }, 500);
      }
    } else {
      if (loadingDelayTimer) {
        clearTimeout(loadingDelayTimer);
        loadingDelayTimer = null;
      }
      playButtons.forEach(b => {
        b.classList.remove('buffering');
        b.classList.remove('is-loading');
      });
      setPlayPauseState(actuallyPlaying, true);
    }
  }

  setPlayPauseState(false, false);

  function formatDuration(sec) {
    if (!sec || isNaN(sec)) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  }

  function formatPlaylistDuration(sec) {
    if (!sec || isNaN(sec) || sec <= 0) return '';
    const lang = (localStorage.getItem('riff_ui_lang') || localStorage.getItem('riff_lang') || (typeof state !== 'undefined' && state.lang) || 'en').toLowerCase();
    const isRu = lang === 'ru';
    const isUk = lang === 'uk';

    const totalMin = Math.round(sec / 60);
    const days = Math.floor(sec / 86400);
    const hours = Math.floor((sec % 86400) / 3600);
    const mins = Math.round((sec % 3600) / 60);

    if (days > 0) {
      if (isRu) return `${days} дн. ${hours > 0 ? hours + ' ч.' : ''}`.trim();
      if (isUk) return `${days} дн. ${hours > 0 ? hours + ' год.' : ''}`.trim();
      return `${days} d ${hours > 0 ? hours + ' hr' : ''}`.trim();
    }
    if (hours > 0) {
      if (isRu) return `${hours} ч. ${mins > 0 ? mins + ' мин.' : ''}`.trim();
      if (isUk) return `${hours} год. ${mins > 0 ? mins + ' хв.' : ''}`.trim();
      return `${hours} hr ${mins > 0 ? mins + ' min' : ''}`.trim();
    }
    const m = Math.max(1, totalMin);
    if (isRu) return `${m} мин.`;
    if (isUk) return `${m} хв.`;
    return `${m} min`;
  }

  if (el.btnResetVfx) {
    el.btnResetVfx.addEventListener('click', () => {
      state.vfx = { ...defaultVfx };
      localStorage.setItem('devsize_vfx', JSON.stringify(state.vfx));
      applyVisualEffects();
    });
  }

  if (window.electronAPI) {
    if (el.btnMinimize) el.btnMinimize.addEventListener('click', () => window.electronAPI.minimizeWindow());
    if (el.btnMaximize) el.btnMaximize.addEventListener('click', () => window.electronAPI.maximizeWindow());
    if (el.btnClose) el.btnClose.addEventListener('click', () => window.electronAPI.closeWindow());
  }

  function goHome() {
    if (typeof window.closeSpHomeCategory === 'function') window.closeSpHomeCategory();
    restoreDiscoverHomeState(true);
    switchView('discover');
  }

  document.querySelectorAll('.app-logo').forEach(logo => {
    logo.style.cursor = 'pointer';
    logo.style.pointerEvents = 'auto';
    logo.addEventListener('click', () => {
      goHome();
    });
  });

  var handleNavDiscoverClick = () => {
    goHome();
  };


  var btnTopSearchHome = document.getElementById('btn-top-search-home');
  if (btnTopSearchHome) {
    btnTopSearchHome.addEventListener('click', () => {
      goHome();
    });
  }

  if (el.navDiscover) {
    el.navDiscover.addEventListener('click', () => {
      goHome();
    });
  }
  document.querySelectorAll('.sidebar-nav .nav-item[data-view="discover"]').forEach(btn => {
    if (btn !== el.navDiscover) {
      btn.addEventListener('click', () => {
        goHome();
      });
    }
  });

  if (el.navLibrary) el.navLibrary.addEventListener('click', () => switchView('library'));
  const btnNavLibFallback = document.getElementById('nav-library');
  if (btnNavLibFallback && btnNavLibFallback !== el.navLibrary) btnNavLibFallback.addEventListener('click', () => switchView('library'));
  if (el.navFavorites) el.navFavorites.addEventListener('click', () => switchView('favorites'));
  if (el.navAlbums) el.navAlbums.addEventListener('click', () => switchView('albums'));
  var activeCompactSidebarPopover = null;

  function closeCompactSidebarPopovers() {
    if (activeCompactSidebarPopover && activeCompactSidebarPopover.el) {
      activeCompactSidebarPopover.el.classList.remove('open');
      if (activeCompactSidebarPopover.btn) activeCompactSidebarPopover.btn.classList.remove('active');
    }
    activeCompactSidebarPopover = null;
  }
  window.closeCompactSidebarPopovers = closeCompactSidebarPopovers;

  function updateCompactSidebarPopoverPosition(popover, btn) {
    if (!popover || !btn) return;
    const btnRect = btn.getBoundingClientRect();
    const top = Math.max(16, Math.min(68, window.innerHeight - 240));
    const left = Math.round(btnRect.right + 12);
    popover.style.top = `${Math.round(top)}px`;
    popover.style.left = `${left}px`;
  }

  function toggleCompactSidebarPopover(type, btn) {
    if (activeCompactSidebarPopover && activeCompactSidebarPopover.type === type) {
      closeCompactSidebarPopovers();
      return;
    }
    closeCompactSidebarPopovers();
    let popover = document.getElementById(`sb-float-popover-${type}`);
    if (!popover) {
      popover = document.createElement('div');
      popover.id = `sb-float-popover-${type}`;
      popover.className = `sb-float-popover sb-float-popover-${type}`;
      const title = type === 'queue' ? (typeof t === 'function' ? t('Queue') : 'Queue') : (typeof t === 'function' ? t('History') : 'History');
      popover.innerHTML = `
        <div class="sb-float-popover-head">
          <div class="sb-float-popover-title">${title}</div>
          <div class="sb-float-popover-actions">
            ${type === 'queue' ? `<button type="button" class="btn-clear-queue-popover" data-tooltip="${typeof t === 'function' ? t('Clear queue') : 'Clear queue'}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg></button>` : `<button type="button" class="btn-clear-history-popover" data-tooltip="${typeof t === 'function' ? t('Clear history') : 'Clear history'}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg></button>`}
            <button type="button" class="btn-close-popover" data-tooltip="Close"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
          </div>
        </div>
        <div class="sb-float-popover-body"></div>
      `;
      document.body.appendChild(popover);
      popover.querySelector('.btn-close-popover')?.addEventListener('click', (e) => {
        e.stopPropagation();
        closeCompactSidebarPopovers();
      });
      if (type === 'queue') {
        popover.querySelector('.btn-clear-queue-popover')?.addEventListener('click', (e) => {
          e.stopPropagation();
          if (el.btnClearQueue) el.btnClearQueue.click();
          renderCompactSidebarPopoverContent('queue', popover);
        });
      } else {
        popover.querySelector('.btn-clear-history-popover')?.addEventListener('click', (e) => {
          e.stopPropagation();
          if (el.btnClearHistory) el.btnClearHistory.click();
          renderCompactSidebarPopoverContent('history', popover);
        });
      }
      popover.addEventListener('click', (e) => e.stopPropagation());
    }
    updateCompactSidebarPopoverPosition(popover, btn);
    popover.classList.add('open');
    if (btn) btn.classList.add('active');
    activeCompactSidebarPopover = { type, el: popover, btn };
    renderCompactSidebarPopoverContent(type, popover);
  }

  function renderCompactSidebarPopoverContent(type, popover) {
    if (!popover) return;
    const body = popover.querySelector('.sb-float-popover-body');
    if (!body) return;
    body.innerHTML = '';
    const isQueue = type === 'queue';
    if (isQueue && state.isRepeat) {
      body.innerHTML = typeof window.buildQueueRepeatStateHtml === 'function'
        ? window.buildQueueRepeatStateHtml()
        : `<div class="queue-repeat-state"><svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" viewBox="0 0 24 24" fill="currentColor" class="solar solar-repeat-bold" aria-hidden="true"><path d="M8.46967 2.46967C8.76256 2.17678 9.23744 2.17678 9.53033 2.46967L11.5303 4.46967C11.7448 4.68417 11.809 5.00676 11.6929 5.28701C11.5768 5.56727 11.3033 5.75 11 5.75H9C5.54822 5.75 2.75 8.54822 2.75 12C2.75 15.4517 5.54846 18.25 9.00028 18.25H9.5C9.91421 18.25 10.25 18.5858 10.25 19C10.25 19.4142 9.91421 19.75 9.5 19.75H9.00028C4.72011 19.75 1.25 16.2802 1.25 12C1.25 7.71979 4.71979 4.25 9 4.25H9.18934L8.46967 3.53033C8.17678 3.23744 8.17678 2.76256 8.46967 2.46967ZM13.75 5C13.75 4.58579 14.0858 4.25 14.5 4.25H15C19.2802 4.25 22.75 7.71979 22.75 12C22.75 16.2802 19.2802 19.75 15 19.75H14.8107L15.5303 20.4697C15.8232 20.7626 15.8232 21.2374 15.5303 21.5303C15.2374 21.8232 14.7626 21.8232 14.4697 21.5303L12.4697 19.5303C12.2552 19.3158 12.191 18.9932 12.3071 18.713C12.4232 18.4327 12.6967 18.25 13 18.25H15C18.4518 18.25 21.25 15.4518 21.25 12C21.25 8.54822 18.4518 5.75 15 5.75H14.5C14.0858 5.75 13.75 5.41421 13.75 5Z" fill-rule="evenodd" clip-rule="evenodd" fill="currentColor"/></svg><span>${escapeHtml(typeof t === 'function' ? t('Repeat enabled') : 'Repeat enabled')}</span></div>`;
      return;
    }
    const rawList = isQueue ? (state.queue || []) : (state.history || []);
    const items = rawList.filter(Boolean);
    if (items.length === 0) {
      const emptyTxt = isQueue
        ? (typeof t === 'function' ? t('Queue is empty') : 'Queue is empty')
        : (typeof t === 'function' ? t('History is empty') : 'History is empty');
      body.innerHTML = `<div class="empty-hint">${emptyTxt}</div>`;
      return;
    }

    const cur = state.currentTrack;
    const curKey = cur ? ((typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(cur) : '') || cur.id || `${cur.artist || ''}::${cur.title || ''}`) : '';
    const noteSvg = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/></svg>';
    const removeSvg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    const frag = document.createDocumentFragment();

    items.forEach((track, idx) => {
      const trackKey = (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(track) : '') || track.id || `${track.artist || ''}::${track.title || ''}`;
      const isPlayingRow = isQueue
        ? (typeof state.queueIndex === 'number' && state.queueIndex === idx && Boolean(curKey && curKey === trackKey))
        : Boolean(curKey && curKey === trackKey);

      const row = document.createElement('div');
      row.className = 'sb-pop-row' + (isPlayingRow ? ' playing' : '') + (isQueue ? ' is-queue' : '');
      row.dataset.trackKey = trackKey;
      row.setAttribute('role', 'button');
      row.setAttribute('tabindex', '0');

      const art = document.createElement('div');
      art.className = 'sb-pop-art';
      const thumb = (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(track) : '') || track.thumbnail || track.cover || '';
      if (thumb) {
        const img = document.createElement('img');
        img.alt = track.title || '';
        img.loading = 'lazy';
        img.src = thumb;
        img.addEventListener('error', () => {
          img.remove();
          art.innerHTML = noteSvg;
        });
        art.appendChild(img);
      } else {
        art.innerHTML = noteSvg;
      }

      const info = document.createElement('div');
      info.className = 'sb-pop-info';

      const titleEl = document.createElement('div');
      titleEl.className = 'sb-pop-title';
      titleEl.textContent = track.title || 'Untitled';
      titleEl.setAttribute('data-tooltip', track.title || '');

      const artistEl = document.createElement('div');
      artistEl.className = 'sb-pop-artist';
      const artistName = track.artist || track.uploader || 'Unknown artist';
      artistEl.textContent = artistName;
      artistEl.setAttribute('data-tooltip', artistName);

      info.appendChild(titleEl);
      info.appendChild(artistEl);

      const end = document.createElement('div');
      end.className = 'sb-pop-end';

      const durText = typeof formatHomeCompactDuration === 'function' ? formatHomeCompactDuration(track.duration) : '';
      if (durText) {
        const durEl = document.createElement('span');
        durEl.className = 'sb-pop-dur';
        durEl.textContent = durText;
        end.appendChild(durEl);
      }

      if (isQueue) {
        const rmBtn = document.createElement('button');
        rmBtn.type = 'button';
        rmBtn.className = 'sb-pop-remove';
        const rmLbl = typeof t === 'function' ? t('Remove') : 'Remove';
        rmBtn.setAttribute('data-tooltip', rmLbl);
        rmBtn.setAttribute('aria-label', rmLbl);
        rmBtn.innerHTML = removeSvg;
        rmBtn.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          if (Array.isArray(state.queue) && idx >= 0 && idx < state.queue.length) {
            state.queue.splice(idx, 1);
            if (typeof state.queueIndex === 'number') {
              if (idx < state.queueIndex) state.queueIndex = Math.max(0, state.queueIndex - 1);
              else if (state.queueIndex >= state.queue.length) state.queueIndex = Math.max(0, state.queue.length - 1);
            }
            if (typeof saveQueueState === 'function') saveQueueState();
            if (typeof renderQueue === 'function') renderQueue();
            renderCompactSidebarPopoverContent('queue', popover);
          }
        });
        end.appendChild(rmBtn);
      }

      row.appendChild(art);
      row.appendChild(info);
      if (end.childNodes.length > 0) row.appendChild(end);

      const triggerRowPlay = () => {
        if (typeof playTrack !== 'function') return;
        if (isQueue) {
          playTrack(track, state.queue, idx, 'queue');
        } else {
          state.isRadioQueue = false;
          if (typeof setExact === 'function') setExact(null);
          playTrack(track, items.slice(), idx, 'history');
        }
      };

      row.addEventListener('click', triggerRowPlay);
      row.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (typeof openHomeCompactTrackMenu === 'function') {
          openHomeCompactTrackMenu(ev, track, null, type);
        }
      });
      row.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          triggerRowPlay();
        }
      });

      frag.appendChild(row);
    });

    body.appendChild(frag);
  }

  function refreshCompactSidebarPopovers() {
    if (activeCompactSidebarPopover && activeCompactSidebarPopover.el && activeCompactSidebarPopover.el.classList.contains('open')) {
      renderCompactSidebarPopoverContent(activeCompactSidebarPopover.type, activeCompactSidebarPopover.el);
    }
  }
  window.refreshCompactSidebarPopovers = refreshCompactSidebarPopovers;

  document.addEventListener('click', (e) => {
    if (activeCompactSidebarPopover && !e.target.closest('.sb-float-popover') && !e.target.closest('#nav-queue') && !e.target.closest('#nav-history')) {
      closeCompactSidebarPopovers();
    }
  });

  if (el.navLocal) el.navLocal.addEventListener('click', () => switchView('local'));
  if (el.navHistory) el.navHistory.addEventListener('click', () => {
    if (!document.body.classList.contains('sidebar-expanded')) {
      toggleCompactSidebarPopover('history', el.navHistory);
    } else {
      closeCompactSidebarPopovers();
      switchView('history');
    }
  });
  if (el.navQueue) el.navQueue.addEventListener('click', () => {
    if (!document.body.classList.contains('sidebar-expanded')) {
      toggleCompactSidebarPopover('queue', el.navQueue);
    } else {
      closeCompactSidebarPopovers();
      switchView('queue');
    }
  });
  if (el.navSettings) el.navSettings.addEventListener('click', () => switchView('settings'));
  updateAlbumsCount();

  var addLocalBtn = el.btnAddLocal || el.btnAddLocalFiles || document.getElementById('btn-add-local') || document.getElementById('btn-add-local-files');
  if (addLocalBtn) addLocalBtn.addEventListener('click', () => addLocalFiles());
  var addLocalFolderBtn = el.btnAddLocalFolder || document.getElementById('btn-add-local-folder');
  if (addLocalFolderBtn) addLocalFolderBtn.addEventListener('click', () => addLocalFolder());
  var addLocalFilesEmptyBtn = el.btnAddLocalFilesEmpty || document.getElementById('btn-add-local-files-empty');
  if (addLocalFilesEmptyBtn) addLocalFilesEmptyBtn.addEventListener('click', () => addLocalFiles());

  var btnPlayLocal = el.btnPlayLocal || document.getElementById('btn-play-local');
  if (btnPlayLocal) {
    btnPlayLocal.addEventListener('click', () => {
      const tracks = getLocalTracksArray();
      if (!tracks || !tracks.length) return;
      state.isRadioQueue = false;
      state.queueHistory = [];
      if (state.isShuffle) {
        state.isShuffle = false;
        localStorage.setItem('riff_shuffle', '0');
        if (el.btnShuffle) el.btnShuffle.classList.remove('active');
        const btnTvkShuffle = document.getElementById('btn-tvk-shuffle');
        if (btnTvkShuffle) btnTvkShuffle.classList.remove('active');
      }
      playTrack(tracks[0], tracks, 0, 'local');
    });
  }

  var btnShuffleLocal = el.btnShuffleLocal || document.getElementById('btn-shuffle-local');
  if (btnShuffleLocal) {
    btnShuffleLocal.addEventListener('click', () => {
      const tracks = getLocalTracksArray();
      if (!tracks || !tracks.length) return;
      const shuffled = typeof window.smartShuffleList === 'function' ? window.smartShuffleList(tracks) : [...tracks];
      state.isRadioQueue = false;
      state.queueHistory = [];
      if (!state.isShuffle) {
        state.isShuffle = true;
        localStorage.setItem('riff_shuffle', '1');
        if (el.btnShuffle) el.btnShuffle.classList.add('active');
        const btnTvkShuffle = document.getElementById('btn-tvk-shuffle');
        if (btnTvkShuffle) btnTvkShuffle.classList.add('active');
      }
      playTrack(shuffled[0], shuffled, 0, 'local');
    });
  }

  if (el.btnAutoRemix) {
    el.btnAutoRemix.addEventListener('click', () => {
      state.isAutoRemix = !state.isAutoRemix;
      el.btnAutoRemix.classList.toggle('active', state.isAutoRemix);
    });
  }

  var inlinePresetCloseTimer = 0;

  function setInlinePresetTabIndex(val) {
    const inp = document.getElementById('inline-preset-name');
    const cBtn = document.getElementById('btn-inline-preset-cancel');
    const sBtn = document.getElementById('btn-inline-preset-save');
    if (inp) inp.tabIndex = val;
    if (cBtn) cBtn.tabIndex = val;
    if (sBtn) sBtn.tabIndex = val;
  }

  function openInlinePresetSaveRow() {
    const row = document.getElementById('inline-preset-save-row');
    const inp = document.getElementById('inline-preset-name');
    if (!row) return;
    if (inlinePresetCloseTimer) {
      clearTimeout(inlinePresetCloseTimer);
      inlinePresetCloseTimer = 0;
    }
    row.classList.remove('hidden');
    row.setAttribute('aria-hidden', 'false');
    setInlinePresetTabIndex(0);
    if (el.btnSavePresetDialog) el.btnSavePresetDialog.classList.add('active');
    requestAnimationFrame(() => {
      row.classList.add('is-open');
      if (inp) {
        inp.value = '';
        requestAnimationFrame(() => {
          try { inp.focus({ preventScroll: true }); } catch (_) { inp.focus(); }
        });
      }
    });
  }

  function hideInlinePresetSaveRow(immediate = false) {
    const row = document.getElementById('inline-preset-save-row');
    const inp = document.getElementById('inline-preset-name');
    if (inlinePresetCloseTimer) {
      clearTimeout(inlinePresetCloseTimer);
      inlinePresetCloseTimer = 0;
    }
    if (el.btnSavePresetDialog) el.btnSavePresetDialog.classList.remove('active');
    if (inp && document.activeElement === inp) {
      inp.blur();
    }
    setInlinePresetTabIndex(-1);
    if (!row) {
      if (inp) inp.value = '';
      return;
    }
    row.classList.remove('is-open');
    row.setAttribute('aria-hidden', 'true');
    if (immediate) {
      if (inp) inp.value = '';
      return;
    }
    inlinePresetCloseTimer = setTimeout(() => {
      inlinePresetCloseTimer = 0;
      if (!row.classList.contains('is-open') && inp) {
        inp.value = '';
      }
    }, 230);
  }

  function animateNewSavedPresetChip(savedName) {
    const container = document.getElementById('presets-container');
    if (!container) return;
    const chips = Array.from(container.querySelectorAll('.preset-chip'));
    if (chips.length === 0) return;
    const norm = String(savedName || '').trim().toLowerCase();
    let target = null;
    for (let i = chips.length - 1; i >= 0; i--) {
      const lbl = chips[i].querySelector('.preset-name-label');
      const txt = (lbl ? lbl.textContent : chips[i].textContent || '').trim().toLowerCase();
      if (txt === norm) {
        target = chips[i];
        break;
      }
    }
    if (!target) {
      target = container.querySelector('.preset-chip.active') || chips[chips.length - 1];
    }
    if (!target) return;
    target.classList.remove('preset-chip-enter');
    void target.offsetWidth;
    target.classList.add('preset-chip-enter');
    setTimeout(() => {
      if (target && target.isConnected) target.classList.remove('preset-chip-enter');
    }, 320);
  }

  function submitInlinePresetSave() {
    const inp = document.getElementById('inline-preset-name');
    const name = inp ? inp.value.trim() : '';
    if (!name) {
      if (inp) {
        try { inp.focus({ preventScroll: true }); } catch (_) { inp.focus(); }
      }
      return;
    }
    saveCustomPreset(name);
    hideInlinePresetSaveRow(false);
    requestAnimationFrame(() => animateNewSavedPresetChip(name));
    if (typeof updatePresetsFade === 'function') requestAnimationFrame(updatePresetsFade);
  }

  var inlinePresetRow = document.getElementById('inline-preset-save-row');
  var inlinePresetInput = document.getElementById('inline-preset-name');
  var btnInlinePresetSave = document.getElementById('btn-inline-preset-save');
  var btnInlinePresetCancel = document.getElementById('btn-inline-preset-cancel');

  if (inlinePresetRow) {
    inlinePresetRow.addEventListener('click', (e) => e.stopPropagation());
  }
  if (btnInlinePresetSave) {
    btnInlinePresetSave.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      submitInlinePresetSave();
    });
  }
  if (btnInlinePresetCancel) {
    btnInlinePresetCancel.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      hideInlinePresetSaveRow(false);
    });
  }
  if (inlinePresetInput) {
    inlinePresetInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        submitInlinePresetSave();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        hideInlinePresetSaveRow(false);
      }
    });
  }

  if (el.btnSavePresetDialog) {
    el.btnSavePresetDialog.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const row = document.getElementById('inline-preset-save-row');
      if (row) {
        if (row.classList.contains('is-open')) {
          hideInlinePresetSaveRow(false);
        } else {
          openInlinePresetSaveRow();
        }
        return;
      }
      if (el.newPresetName) el.newPresetName.value = '';
      if (el.savePresetModal) openModal(el.savePresetModal);
      if (el.newPresetName) el.newPresetName.focus();
    });
  }

  if (el.btnCancelPreset) {
    el.btnCancelPreset.addEventListener('click', () => {
      if (el.savePresetModal) closeModal(el.savePresetModal);
    });
  }

  if (el.btnConfirmSavePreset) {
    el.btnConfirmSavePreset.addEventListener('click', () => {
      const name = el.newPresetName ? el.newPresetName.value : '';
      if (name.trim()) {
        saveCustomPreset(name);
        if (el.savePresetModal) closeModal(el.savePresetModal);
      }
    });
  }

  if (el.newPresetName) {
    el.newPresetName.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && el.btnConfirmSavePreset) el.btnConfirmSavePreset.click();
      if (e.key === 'Escape' && el.btnCancelPreset) el.btnCancelPreset.click();
    });
  }

  if (el.btnCancelRenamePreset) {
    el.btnCancelRenamePreset.addEventListener('click', () => {
      if (el.renamePresetModal) closeModal(el.renamePresetModal);
    });
  }

  if (el.btnConfirmRenamePreset) {
    el.btnConfirmRenamePreset.addEventListener('click', () => {
      const name = el.renamePresetName ? el.renamePresetName.value : '';
      if (name.trim() && state.presetToRenameId) {
        renameCustomPreset(state.presetToRenameId, name);
        if (el.renamePresetModal) closeModal(el.renamePresetModal);
      }
    });
  }

  if (el.renamePresetName) {
    el.renamePresetName.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && el.btnConfirmRenamePreset) el.btnConfirmRenamePreset.click();
      if (e.key === 'Escape' && el.btnCancelRenamePreset) el.btnCancelRenamePreset.click();
    });
  }

  var deletePresetModal = document.getElementById('delete-preset-modal');
  var btnCancelDeletePreset = document.getElementById('btn-cancel-delete-preset');
  var btnConfirmDeletePreset = document.getElementById('btn-confirm-delete-preset');

  if (btnCancelDeletePreset) {
    btnCancelDeletePreset.addEventListener('click', () => {
      if (deletePresetModal) closeModal(deletePresetModal);
    });
  }

  if (btnConfirmDeletePreset) {
    btnConfirmDeletePreset.addEventListener('click', () => {
      if (state.presetToDeleteId) {
        deleteCustomPreset(state.presetToDeleteId);
        state.presetToDeleteId = null;
      }
      if (deletePresetModal) closeModal(deletePresetModal);
    });
  }

  if (el.rightPanel) el.rightPanel.classList.toggle('hidden', !state.isRightPanelOpen);
  if (el.btnToggleLyricsPanel) {
    el.btnToggleLyricsPanel.classList.toggle('active', state.isRightPanelOpen);
    el.btnToggleLyricsPanel.addEventListener('click', () => {
      state.isRightPanelOpen = !state.isRightPanelOpen;
      if (el.rightPanel) el.rightPanel.classList.toggle('hidden', !state.isRightPanelOpen);
      el.btnToggleLyricsPanel.classList.toggle('active', state.isRightPanelOpen);
      try { localStorage.setItem('riff_right_panel_hidden', state.isRightPanelOpen ? '0' : '1'); } catch (_) {}
      if (state.isRightPanelOpen) {
        if (typeof showRpControls === 'function') showRpControls();
        updateLyricsPadding();
        state.forceSnapLyrics = true;
        state.forceLyricsScroll = true;
        state.lastActiveLyricIdx = -1;
        if (el.nativeAudio) updateSyncedLyricsHighlight(el.nativeAudio.currentTime || 0);
        requestAnimationFrame(() => {
          updateLyricsPadding();
          state.forceSnapLyrics = true;
          state.forceLyricsScroll = true;
          state.lastActiveLyricIdx = -1;
          if (el.nativeAudio) updateSyncedLyricsHighlight(el.nativeAudio.currentTime || 0);
        });
      }
      setTimeout(resizeCanvases, 150);
    });
  }

  var showRpControls = null;
  if (el.rightPanel) {
    let rpHideTimer = null;
    showRpControls = () => {
      el.rightPanel.classList.add('rp-controls-visible');
      if (rpHideTimer) clearTimeout(rpHideTimer);
      rpHideTimer = setTimeout(() => {
        el.rightPanel.classList.remove('rp-controls-visible');
      }, 1800);
    };
    el.rightPanel.addEventListener('mouseenter', showRpControls);
    el.rightPanel.addEventListener('pointermove', showRpControls, { passive: true });
    el.rightPanel.addEventListener('mouseleave', () => {
      if (rpHideTimer) clearTimeout(rpHideTimer);
      rpHideTimer = setTimeout(() => {
        el.rightPanel.classList.remove('rp-controls-visible');
      }, 350);
    });
  }

  if (el.btnCloseRightPanel) {
    el.btnCloseRightPanel.addEventListener('click', () => {
      state.isRightPanelOpen = false;
      if (el.rightPanel) el.rightPanel.classList.add('hidden');
      if (el.btnToggleLyricsPanel) el.btnToggleLyricsPanel.classList.remove('active');
      try { localStorage.setItem('riff_right_panel_hidden', '1'); } catch (_) {}
      setTimeout(resizeCanvases, 150);
    });
  }

  if (el.rightPanelFallback) {
    el.rightPanelFallback.style.cursor = 'pointer';
    el.rightPanelFallback.addEventListener('click', () => {
      if (!state.currentTrack) {
        startWaveIfIdle();
      }
    });
  }

function bindCoverHoldZoom(wrapEl) {
  if (!wrapEl || wrapEl._holdZoomBound) return;
  wrapEl._holdZoomBound = true;
  let holdTimer = null, isZooming = false;
  const getImg = () => wrapEl.tagName === 'IMG' ? wrapEl : wrapEl.querySelector('img');
  const updateOrigin = (e) => {
    const img = getImg();
    if (!img) return;
    const r = wrapEl.getBoundingClientRect();
    const x = Math.max(0, Math.min(100, ((e.clientX - r.left) / (r.width || 1)) * 100));
    const y = Math.max(0, Math.min(100, ((e.clientY - r.top) / (r.height || 1)) * 100));
    img.style.transformOrigin = x + '% ' + y + '%';
    img.style.transform = 'scale(2.35)';
  };
  wrapEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    wrapEl._zoomedFlag = false;
    holdTimer = setTimeout(() => {
      const img = getImg();
      if (!img) return;
      isZooming = true;
      wrapEl._zoomedFlag = true;
      try { wrapEl.setPointerCapture(e.pointerId); } catch (_) {}
      img.style.transition = document.body.classList.contains('perf') ? 'none' : 'transform 180ms cubic-bezier(0.2, 0, 0, 1)';
      updateOrigin(e);
    }, 320);
  });
  wrapEl.addEventListener('pointermove', (e) => { if (isZooming) updateOrigin(e); });
  const endZoom = (e) => {
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    if (isZooming) {
      isZooming = false;
      try { wrapEl.releasePointerCapture(e.pointerId); } catch (_) {}
      const img = getImg();
      if (img) {
        img.style.transition = document.body.classList.contains('perf') ? 'none' : 'transform 220ms cubic-bezier(0.2, 0, 0, 1)';
        img.style.transform = '';
      }
      setTimeout(() => { wrapEl._zoomedFlag = false; }, 80);
    }
  };
  wrapEl.addEventListener('pointerup', endZoom);
  wrapEl.addEventListener('pointercancel', endZoom);
  wrapEl.addEventListener('click', (e) => {
    if (wrapEl._zoomedFlag) { e.preventDefault(); e.stopImmediatePropagation(); wrapEl._zoomedFlag = false; }
  }, true);
}

  if (el.coverContainer) {
    el.coverContainer.style.cursor = 'pointer';
    bindCoverHoldZoom(el.coverContainer);
    el.coverContainer.addEventListener('click', (e) => {
      if (state.currentTrack && !el.coverContainer._zoomedFlag) {
        openTrackArtModal(state.currentTrack);
      } else if (!state.currentTrack) {
        if (e.target.closest('#btn-right-panel-art')) return;
        startWaveIfIdle();
      }
    });
  }

  var tvCoverEl = el.tvCover || document.getElementById('tv-cover');
  if (tvCoverEl) bindCoverHoldZoom(tvCoverEl);
  var plDetailCoverEl = document.getElementById('playlist-detail-cover');
  if (plDetailCoverEl) bindCoverHoldZoom(plDetailCoverEl);
  var albDetailCoverEl = document.getElementById('album-detail-cover');
  if (albDetailCoverEl) bindCoverHoldZoom(albDetailCoverEl);

  (function initPanelResize() {
    const edge = document.getElementById('panel-resize-edge');
    const panel = el.rightPanel || document.getElementById('right-panel');
    if (!edge || !panel) return;

    const savedWidth = localStorage.getItem('riff_right_panel_width');
    if (savedWidth) {
      const w = parseInt(savedWidth, 10);
      if (w >= 260 && w <= 720) {
        panel.style.width = `${w}px`;
        panel.style.setProperty('--right-panel-width', `${w}px`);
      }
    }

    let startX = 0;
    let startW = 0;
    let pendingW = 0;
    let raf = 0;

    const limits = () => ({ min: 260, max: Math.min(720, window.innerWidth - 300) });

    edge.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      edge.setPointerCapture(e.pointerId);
      startX = e.clientX;
      startW = panel.getBoundingClientRect().width;
      pendingW = Math.round(startW);
      edge.classList.add('dragging');
      document.body.classList.add('is-resizing-panel');
      e.preventDefault();
    });

    edge.addEventListener('pointermove', (e) => {
      if (!edge.hasPointerCapture(e.pointerId)) return;
      const { min, max } = limits();
      pendingW = Math.max(min, Math.min(max, Math.round(startW + (startX - e.clientX))));
      if (!raf) {
        raf = requestAnimationFrame(() => {
          raf = 0;
          panel.style.width = `${pendingW}px`;
          panel.style.setProperty('--right-panel-width', `${pendingW}px`);
          updateRightPanelTitleMarquee();
        });
      }
    });

    const stopDrag = (e) => {
      if (!edge.hasPointerCapture(e.pointerId)) return;
      try { edge.releasePointerCapture(e.pointerId); } catch (_) {}
      edge.classList.remove('dragging');
      document.body.classList.remove('is-resizing-panel');
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      if (pendingW >= 260 && pendingW <= 720) {
        localStorage.setItem('riff_right_panel_width', pendingW.toString());
      }
      if (typeof resizeCanvases === 'function') resizeCanvases();
      updateRightPanelTitleMarquee();
    };

    edge.addEventListener('pointerup', stopDrag);
    edge.addEventListener('pointercancel', stopDrag);

    edge.addEventListener('dblclick', () => {
      panel.style.width = '340px';
      panel.style.setProperty('--right-panel-width', '340px');
      localStorage.setItem('riff_right_panel_width', '340px');
      if (typeof resizeCanvases === 'function') resizeCanvases();
      updateRightPanelTitleMarquee();
    });
  })();

  if (el.searchInput) {
    el.searchInput.addEventListener('input', (e) => {
      const val = e.target.value;
      if (val && el.searchClearBtn) {
        el.searchClearBtn.classList.remove('hidden');
      } else if (el.searchClearBtn) {
        el.searchClearBtn.classList.add('hidden');
      }
      if (!val.trim()) {
        restoreDiscoverHomeState(true);
      }
    });

    el.searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
      } else if (e.key === 'Escape') {
        restoreDiscoverHomeState(true);
      }
    });
  }

  if (el.searchIconBtn) {
    el.searchIconBtn.addEventListener('click', (e) => {
      e.preventDefault();
      if (typeof openQuickSearch === 'function') {
        openQuickSearch();
        return;
      }
      const val = el.searchInput ? el.searchInput.value.trim() : '';
      if (val) performSearch(val);
    });
  }

  if (el.searchClearBtn) {
    el.searchClearBtn.addEventListener('click', () => {
      restoreDiscoverHomeState(true);
    });
  }


  var showYtPlatform = localStorage.getItem('riff_show_yt_platform') === '1';
  document.body.classList.toggle('show-yt-platform', showYtPlatform);

  function setPlatform(platform, triggerSearch = true) {
    if (platform === 'youtube' && localStorage.getItem('riff_show_yt_platform') !== '1') {
      platform = 'ytmusic';
    }
    if (!['youtube', 'ytmusic', 'soundcloud'].includes(platform)) platform = 'ytmusic';
    state.platform = platform;
    localStorage.setItem('riff_platform', platform);

    if (el.platformYt) el.platformYt.classList.toggle('active', platform === 'youtube');
    if (el.platformYtm) el.platformYtm.classList.toggle('active', platform === 'ytmusic');
    if (el.platformSc) el.platformSc.classList.toggle('active', platform === 'soundcloud');

    const select = document.getElementById('select-engine-api');
    if (select) select.value = platform;
    const label = document.getElementById('engine-api-label');
    const nameMap = { youtube: 'YouTube', ytmusic: 'YouTube Music', soundcloud: 'SoundCloud' };
    const platformSvgs = {
      youtube: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" style="flex-shrink:0;"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>',
      ytmusic: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" style="flex-shrink:0;"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm-2-12.5v9l6-4.5-6-4.5z"/></svg>',
      soundcloud: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" style="flex-shrink:0;"><path d="M11.5 14.5c0 .28-.22.5-.5.5s-.5-.22-.5-.5v-4c0-.28.22-.5.5-.5s.5.22.5.5v4zm-2 0c0 .28-.22.5-.5.5s-.5-.22-.5-.5v-3c0-.28.22-.5.5-.5s.5.22.5.5v3zm-2 0c0 .28-.22.5-.5.5s-.5-.22-.5-.5v-2c0-.28.22-.5.5-.5s.5.22.5.5v2zm-2 0c0 .28-.22.5-.5.5s-.5-.22-.5-.5v-1c0-.28.22-.5.5-.5s.5.22.5.5v1zm14.5-.5c0 1.93-1.57 3.5-3.5 3.5H13V9.1c.7-.6 1.6-1.1 2.6-1.1 2.2 0 4.1 1.6 4.4 3.8.3-.2.7-.3 1-.3 1.4 0 2.5 1.1 2.5 2.5z"/></svg>'
    };
    if (label) {
      label.style.display = 'inline-flex';
      label.style.alignItems = 'center';
      label.style.gap = '8px';
      label.innerHTML = `${platformSvgs[platform] || ''}<span>${nameMap[platform] || 'YouTube'}</span>`;
    }
    const menu = document.getElementById('engine-api-menu');
    if (menu) {
      menu.querySelectorAll('.m3-dropdown-option').forEach(opt => {
        const val = opt.dataset.value;
        opt.style.display = 'flex';
        opt.style.alignItems = 'center';
        opt.style.gap = '8px';
        opt.innerHTML = `${platformSvgs[val] || ''}<span>${nameMap[val] || opt.textContent}</span>`;
        opt.classList.toggle('selected', val === platform);
      });
    }

    if (triggerSearch && el.searchInput && el.searchInput.value.trim()) {
      performSearch(el.searchInput.value);
    }
  }

  var savedPlatform = localStorage.getItem('riff_platform') || 'ytmusic';
  setPlatform(savedPlatform, false);

  if (el.platformYt) el.platformYt.addEventListener('click', () => setPlatform('youtube'));
  if (el.platformYtm) el.platformYtm.addEventListener('click', () => setPlatform('ytmusic'));
  if (el.platformSc) el.platformSc.addEventListener('click', () => setPlatform('soundcloud'));

  var engineApiDropdown = document.getElementById('engine-api-dropdown');
  var engineApiTrigger = document.getElementById('engine-api-trigger');
  var engineApiMenu = document.getElementById('engine-api-menu');
  if (engineApiDropdown && engineApiTrigger && engineApiMenu) {
    engineApiTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      engineApiDropdown.classList.toggle('open');
    });

    engineApiMenu.querySelectorAll('.m3-dropdown-option').forEach(opt => {
      opt.addEventListener('click', (e) => {
        e.stopPropagation();
        const val = opt.dataset.value;
        setPlatform(val);
        engineApiDropdown.classList.remove('open');
      });
    });

    document.addEventListener('click', () => {
      engineApiDropdown.classList.remove('open');
    });
  }

  function updateEngineWidthVar() {
    const container = document.querySelector('.platform-switch-container');
    if (!container) return;
    const isHidden = document.body.classList.contains('hide-engine-btns') || document.body.classList.contains('riff-library-on');
    if (isHidden) {
      document.documentElement.style.setProperty('--engine-w', '0px');
      document.documentElement.style.setProperty('--engine-gap', '0px');
    } else {
      const isCompact = document.body.classList.contains('compact-engine-btns');
      const w = isCompact ? 124 : (container.offsetWidth || 435);
      if (w > 0) {
        document.documentElement.style.setProperty('--engine-w', `${w}px`);
        document.documentElement.style.setProperty('--engine-gap', '16px');
      }
    }
  }

  var btnShowYtPlatform = document.getElementById('btn-show-yt-platform');
  if (btnShowYtPlatform) {
    btnShowYtPlatform.classList.toggle('active', showYtPlatform);
    btnShowYtPlatform.addEventListener('click', () => {
      const next = !btnShowYtPlatform.classList.contains('active');
      btnShowYtPlatform.classList.toggle('active', next);
      localStorage.setItem('riff_show_yt_platform', next ? '1' : '0');
      document.body.classList.toggle('show-yt-platform', next);
      if (next) {
        showToast('Warning: YouTube may return non-music videos and load slower than YouTube Music', 'warning', 5000);
      } else if (state.platform === 'youtube') {
        setPlatform('ytmusic', false);
      }
      updateEngineWidthVar();
      setTimeout(updateEngineWidthVar, 350);
    });
  }

  var btnCompactEngineBtns = document.getElementById('btn-compact-engine-btns');
  var isCompactEngine = localStorage.getItem('riff_compact_engine_btns') === '1';
  document.body.classList.toggle('compact-engine-btns', isCompactEngine);
  if (btnCompactEngineBtns) {
    btnCompactEngineBtns.classList.toggle('active', isCompactEngine);
    btnCompactEngineBtns.addEventListener('click', () => {
      const next = !btnCompactEngineBtns.classList.contains('active');
      btnCompactEngineBtns.classList.toggle('active', next);
      document.body.classList.toggle('compact-engine-btns', next);
      localStorage.setItem('riff_compact_engine_btns', next ? '1' : '0');
      updateEngineWidthVar();
      setTimeout(updateEngineWidthVar, 350);
    });
  }

  var btnHideEngineBtns = document.getElementById('btn-hide-engine-btns');
  var isHideEngine = localStorage.getItem('riff_hide_engine_btns') === '1';
  document.body.classList.toggle('hide-engine-btns', isHideEngine);
  if (btnHideEngineBtns) {
    btnHideEngineBtns.classList.toggle('active', isHideEngine);
    btnHideEngineBtns.addEventListener('click', () => {
      const next = !btnHideEngineBtns.classList.contains('active');
      btnHideEngineBtns.classList.toggle('active', next);
      document.body.classList.toggle('hide-engine-btns', next);
      localStorage.setItem('riff_hide_engine_btns', next ? '1' : '0');
      if (typeof window.syncAllSettingsVisibility === 'function') window.syncAllSettingsVisibility(false);
      updateEngineWidthVar();
      setTimeout(updateEngineWidthVar, 350);
    });
  }

  var isRiffLibOn = localStorage.getItem('riff_library_enabled') !== '0';
  var isRiffStreamOn = localStorage.getItem('riff_library_streaming') === '1';
  document.body.classList.toggle('riff-library-on', isRiffLibOn);
  updateEngineWidthVar();

  var btnRiffLibrary = document.getElementById('btn-riff-library');
  if (btnRiffLibrary) {
    btnRiffLibrary.classList.toggle('active', isRiffLibOn);
    btnRiffLibrary.addEventListener('click', () => {
      const next = !btnRiffLibrary.classList.contains('active');
      btnRiffLibrary.classList.toggle('active', next);
      localStorage.setItem('riff_library_enabled', next ? '1' : '0');
      document.body.classList.toggle('riff-library-on', next);
      if (typeof window.syncAllSettingsVisibility === 'function') window.syncAllSettingsVisibility(false);
      updateEngineWidthVar();
      setTimeout(updateEngineWidthVar, 350);
      const q = (el.searchInput && el.searchInput.value.trim()) || state.searchQuery || '';
      if (q) performSearch(q);
    });
  }

  var btnRiffLibraryStreaming = document.getElementById('btn-riff-library-streaming');
  if (btnRiffLibraryStreaming) {
    btnRiffLibraryStreaming.classList.toggle('active', isRiffStreamOn);
    btnRiffLibraryStreaming.addEventListener('click', () => {
      const next = !btnRiffLibraryStreaming.classList.contains('active');
      btnRiffLibraryStreaming.classList.toggle('active', next);
      localStorage.setItem('riff_library_streaming', next ? '1' : '0');
    });
  }

  var btnPersistSound = document.getElementById('btn-persist-sound-settings');
  if (btnPersistSound) {
    btnPersistSound.classList.toggle('active', soundPersistenceEnabled);
    btnPersistSound.addEventListener('click', () => {
      const next = !btnPersistSound.classList.contains('active');
      btnPersistSound.classList.toggle('active', next);
      soundPersistenceEnabled = next;
      localStorage.setItem('riff_persist_sound_settings', next ? '1' : '0');
      if (next) persistSoundSettings();
    });
  }

  if (el.btnPlayPause) el.btnPlayPause.addEventListener('click', togglePlayPause);
  if (el.btnNext) setupSeekOrSkipButton(el.btnNext, playNext, 5);
  if (el.btnPrev) setupSeekOrSkipButton(el.btnPrev, playPrev, -5);

  if (el.btnShuffle) {
    el.btnShuffle.classList.toggle('active', !!state.isShuffle);
    const btnTvkShuffleInit = document.getElementById('btn-tvk-shuffle');
    if (btnTvkShuffleInit) btnTvkShuffleInit.classList.toggle('active', !!state.isShuffle);
    el.btnShuffle.addEventListener('click', () => {
      state.isShuffle = !state.isShuffle;
      localStorage.setItem('riff_shuffle', state.isShuffle ? '1' : '0');
      el.btnShuffle.classList.toggle('active', state.isShuffle);
      const btnTvkShuffle = document.getElementById('btn-tvk-shuffle');
      if (btnTvkShuffle) btnTvkShuffle.classList.toggle('active', state.isShuffle);
      if (typeof window.onShuffleModeChanged === 'function') {
        window.onShuffleModeChanged(state.isShuffle);
      }
    });
  }

  if (el.btnRepeat) {
    el.btnRepeat.classList.toggle('active', state.isRepeat);
    el.btnRepeat.addEventListener('click', () => {
      state.isRepeat = !state.isRepeat;
      localStorage.setItem('riff_repeat', state.isRepeat ? '1' : '0');
      el.btnRepeat.classList.toggle('active', state.isRepeat);
      const qRep = document.getElementById('btn-np-queue-repeat');
      if (qRep) {
        qRep.classList.toggle('active', state.isRepeat);
        qRep.setAttribute('aria-pressed', state.isRepeat ? 'true' : 'false');
      }
      const tvkRep = document.getElementById('btn-tvk-repeat');
      if (tvkRep) tvkRep.classList.toggle('active', state.isRepeat);
    });
  }

  window.toggleShuffle = () => el.btnShuffle && el.btnShuffle.click();
  window.toggleRepeat = () => el.btnRepeat && el.btnRepeat.click();

  function syncVolumeMuteUI() {
    const isMuted = !!state.isMuted;
    const playbarMuteBtn = (el && el.btnVolumeMute) || document.getElementById('btn-volume-mute');
    if (playbarMuteBtn) {
      playbarMuteBtn.classList.toggle('muted', isMuted);
      playbarMuteBtn.classList.toggle('is-muted', isMuted);
    }
    const volIcon = (el && el.volumeIcon) || document.getElementById('volume-icon');
    if (volIcon) {
      volIcon.classList.remove('hidden');
      volIcon.classList.toggle('muted', isMuted);
      volIcon.classList.toggle('is-muted', isMuted);
    }
    const volPopupIcon = document.getElementById('volume-popup-icon');
    if (volPopupIcon) {
      volPopupIcon.classList.toggle('muted', isMuted);
      volPopupIcon.classList.toggle('is-muted', isMuted);
    }
    const volMutedIcon = (el && el.volumeMutedIcon) || document.getElementById('volume-muted-icon');
    if (volMutedIcon) {
      volMutedIcon.classList.add('hidden');
      volMutedIcon.style.display = 'none';
    }
    const tvkMuteBtn = document.getElementById('btn-tvk-vol-mute');
    if (tvkMuteBtn) {
      tvkMuteBtn.classList.toggle('muted', isMuted);
      tvkMuteBtn.classList.toggle('is-muted', isMuted);
    }
    const tvkVolIcon = document.querySelector('.tvk-vol-icon');
    if (tvkVolIcon) {
      tvkVolIcon.classList.toggle('muted', isMuted);
      tvkVolIcon.classList.toggle('is-muted', isMuted);
    }
  }
  window.syncVolumeMuteUI = syncVolumeMuteUI;

  function updateVolumeSliderFill() {
    const slider = (el && el.volumeSlider) || document.getElementById('volume-slider');
    const v = state.isMuted ? 0 : (state.volume !== undefined ? state.volume : (slider ? parseFloat(slider.value) : 0) || 0);
    if (slider) {
      const slBox = slider.closest('.sl') || slider.parentElement;
      if (slBox && slBox.classList.contains('sl')) slBox.style.setProperty('--v', String(v));
      slider.style.setProperty('--v', String(v));
    }
    const volPopupPct = document.getElementById('volume-popup-pct');
    if (volPopupPct) {
      volPopupPct.textContent = `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;
    }
    const tvkSlider = document.getElementById('tvk-volume-slider');
    if (tvkSlider) {
      tvkSlider.value = String(v);
      tvkSlider.style.setProperty('--v', String(v));
    }
    syncVolumeMuteUI();
  }
  window.updateVolumeSliderFill = updateVolumeSliderFill;

  function ensureVolumeSliderDOM() {
    const slider = (el && el.volumeSlider) || document.getElementById('volume-slider');
    if (!slider) return;
    if (slider.parentElement && slider.parentElement.classList.contains('sl')) {
      updateVolumeSliderFill();
      return;
    }
    const wrap = document.createElement('div');
    wrap.className = 'sl volume-sl';
    wrap.dataset.enhanced = 'true';
    wrap.innerHTML = '<div class="sl-inactive"></div><div class="sl-active"></div>';
    slider.parentNode.insertBefore(wrap, slider);
    wrap.appendChild(slider);
    slider.classList.add('sl-done');
    slider.dataset.enhanced = 'true';
    updateVolumeSliderFill();
  }

  function persistVolumeState() {
    try {
      localStorage.setItem('riff_volume', String(state.volume));
      localStorage.setItem('riff_muted', state.isMuted ? '1' : '0');
    } catch (e) {}
    updateVolumeSliderFill();
  }

  if (el.volumeSlider) {
    ensureVolumeSliderDOM();
    el.volumeSlider.value = String(state.volume);
    updateVolumeSliderFill();
    syncVolumeMuteUI();
    const volGroup = el.volumeSlider.closest('.volume-control-group') || el.volumeSlider;
    let volPopupTimer = null;
    let isDraggingVolPopup = false;
    const openVolPopup = () => {
      if (volPopupTimer) {
        clearTimeout(volPopupTimer);
        volPopupTimer = null;
      }
      volGroup.classList.add('open');
    };
    const scheduleCloseVolPopup = () => {
      if (isDraggingVolPopup) return;
      if (volPopupTimer) clearTimeout(volPopupTimer);
      volPopupTimer = setTimeout(() => {
        volPopupTimer = null;
        if (!isDraggingVolPopup) volGroup.classList.remove('open');
      }, 140);
    };
    volGroup.addEventListener('mouseenter', openVolPopup);
    volGroup.addEventListener('mouseleave', scheduleCloseVolPopup);
    el.volumeSlider.addEventListener('pointerdown', () => {
      isDraggingVolPopup = true;
      openVolPopup();
    });
    const finishVolDrag = () => {
      if (!isDraggingVolPopup) return;
      isDraggingVolPopup = false;
      if (!volGroup.matches(':hover')) scheduleCloseVolPopup();
    };
    window.addEventListener('pointerup', finishVolDrag);
    window.addEventListener('pointercancel', finishVolDrag);
    volGroup.addEventListener('wheel', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openVolPopup();
      const step = e.deltaY < 0 ? 0.05 : -0.05;
      state.volume = Math.max(0, Math.min(1, Math.round((state.volume + step) * 100) / 100));
      if (state.volume > 0 && state.isMuted) state.isMuted = false;
      el.volumeSlider.value = String(state.volume);
      el.volumeSlider.dispatchEvent(new Event('input'));
    }, { passive: false });
    el.volumeSlider.addEventListener('input', (e) => {
      state.volume = parseFloat(e.target.value);
      state.isMuted = false;
      syncVolumeMuteUI();
      persistVolumeState();
      applyAudioSettings();
    });
  }

  if (el.btnVolumeMute) {
    el.btnVolumeMute.addEventListener('click', () => {
      state.isMuted = !state.isMuted;
      syncVolumeMuteUI();
      persistVolumeState();
      applyAudioSettings();
    });
  }

  if (el.btnToggleFav) {
    el.btnToggleFav.addEventListener('click', () => {
      if (state.currentTrack) toggleFavoriteTrack(state.currentTrack);
    });
  }

  if (el.btnClearHistory) {
    el.btnClearHistory.addEventListener('click', () => {
      state.history = [];
      localStorage.setItem('devsize_history', '[]');
      renderHistoryView();
    });
  }

  if (el.btnClearQueue) {
    el.btnClearQueue.addEventListener('click', () => {
      state.isRadioQueue = false;
      state.queue = [];
      state.queueIndex = -1;
      state.queueHistory = [];
      state._shuffleOrder = [];
      state._shuffleOrderPos = -1;
      if (state._shufflePlayedIndices) state._shufflePlayedIndices.clear();
      if (state._shufflePlayedIds) state._shufflePlayedIds.clear();
      state._autoplayPool = [];
      state._autoplayAnchorSeeds = null;
      updateQueueBadge();
      renderQueueView();
    });
  }

  var btnTogglePlaylistSearch = document.getElementById('btn-toggle-playlist-search');
  var playlistSearchBox = document.getElementById('playlist-search-box');
  if (btnTogglePlaylistSearch && playlistSearchBox) {
    btnTogglePlaylistSearch.addEventListener('click', () => {
      const isOpen = playlistSearchBox.classList.toggle('open');
      if (isOpen) {
        if (el.playlistSearchInput) el.playlistSearchInput.focus();
      } else {
        if (el.playlistSearchInput) {
          el.playlistSearchInput.value = '';
          if (state.currentPlaylistId) openPlaylistDetail(state.currentPlaylistId);
        }
      }
    });
  }
  if (el.playlistSearchInput) {
    el.playlistSearchInput.addEventListener('input', () => {
      if (state.currentPlaylistId) openPlaylistDetail(state.currentPlaylistId);
    });
    if (playlistSearchBox) {
      el.playlistSearchInput.addEventListener('blur', () => {
        if (!el.playlistSearchInput.value.trim()) {
          playlistSearchBox.classList.remove('open');
        }
      });
    }
  }
  if (el.btnBackPlaylists) el.btnBackPlaylists.addEventListener('click', () => {
    const target = (state.previousView && state.previousView !== 'playlist-detail') ? state.previousView : 'discover';
    switchView(target);
  });

  var deletePlaylistModal = document.getElementById('delete-playlist-modal');
  var deletePlaylistMsg = document.getElementById('delete-playlist-msg');
  var btnCancelDeletePlaylist = document.getElementById('btn-cancel-delete-playlist');
  var btnConfirmDeletePlaylist = document.getElementById('btn-confirm-delete-playlist');

  if (el.btnDeletePlaylist) {
    el.btnDeletePlaylist.addEventListener('click', () => {
      const pl = state.playlists.find(p => p.id === state.currentPlaylistId);
      if (!pl) return;
      if (deletePlaylistMsg) deletePlaylistMsg.textContent = `Delete playlist "${pl.name}"? This action cannot be undone.`;
      if (deletePlaylistModal) openModal(deletePlaylistModal);
    });
  }

  if (btnCancelDeletePlaylist && deletePlaylistModal) {
    btnCancelDeletePlaylist.addEventListener('click', () => {
      closeModal(deletePlaylistModal);
    });
  }

  if (btnConfirmDeletePlaylist && deletePlaylistModal) {
    btnConfirmDeletePlaylist.addEventListener('click', () => {
      deleteCurrentPlaylist();
      closeModal(deletePlaylistModal);
    });
  }



  function setCpmTab(tab, animate = true) {
    const tabs = document.querySelectorAll('#cpm-tabs button');
    const paneNew = document.getElementById('cpm-pane-new');
    const paneImport = document.getElementById('cpm-pane-import');
    if (!paneNew || !paneImport) return;

    tabs.forEach(b => {
      b.classList.toggle('active', b.dataset.cpmTab === tab);
    });

    if (tab === 'new') {
      paneNew.classList.remove('hidden');
      paneImport.classList.add('hidden');
      if (animate) {
        paneNew.classList.remove('cpmSlideIn');
        void paneNew.offsetWidth;
        paneNew.classList.add('cpmSlideIn');
      }
      if (el.newPlaylistInput) el.newPlaylistInput.focus();
    } else {
      paneImport.classList.remove('hidden');
      paneNew.classList.add('hidden');
      if (animate) {
        paneImport.classList.remove('cpmSlideIn');
        void paneImport.offsetWidth;
        paneImport.classList.add('cpmSlideIn');
      }
      if (typeof window.prepareCpmImportPane === 'function') window.prepareCpmImportPane();
      const cpmImportUrl = document.getElementById('cpm-import-url');
      if (cpmImportUrl) setTimeout(() => cpmImportUrl.focus(), 20);
    }
  }

  var cpmTabs = document.getElementById('cpm-tabs');
  if (cpmTabs) {
    cpmTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-cpm-tab]');
      if (!btn) return;
      setCpmTab(btn.dataset.cpmTab, true);
    });
  }

  function returnToCreatePlaylistImport() {
    [
      document.getElementById('link-import-modal'),
      document.getElementById('spotify-import-modal'),
      document.getElementById('apple-import-modal')
    ].forEach(m => {
      if (m) {
        m.classList.remove('visible');
        m.classList.add('hidden');
      }
    });
    const cpm = document.getElementById('create-playlist-modal');
    if (cpm) {
      setCpmTab('import', false);
      openModal(cpm);
      const card = cpm.querySelector('.dialog-card');
      if (card) {
        card.classList.remove('cpm-slide-from-left');
        void card.offsetWidth;
        card.classList.add('cpm-slide-from-left');
        setTimeout(() => card.classList.remove('cpm-slide-from-left'), 250);
      }
    }
  }

  ['btn-spotify-back', 'btn-apple-back', 'btn-link-back'].forEach(id => {
    const btn = document.getElementById(id);
    if (btn) btn.addEventListener('click', returnToCreatePlaylistImport);
  });

  if (el.btnNewPlaylist) {
    el.btnNewPlaylist.addEventListener('click', () => {
      setCpmTab('new', false);
      if (el.newPlaylistInput) el.newPlaylistInput.value = '';
      if (el.createPlaylistModal) openModal(el.createPlaylistModal);
      if (el.newPlaylistInput) el.newPlaylistInput.focus();
    });
  }

  if (el.btnCancelNewPlaylist) {
    el.btnCancelNewPlaylist.addEventListener('click', () => {
      if (el.createPlaylistModal) closeModal(el.createPlaylistModal);
    });
  }

  if (el.btnConfirmNewPlaylist) {
    el.btnConfirmNewPlaylist.addEventListener('click', () => {
      const name = el.newPlaylistInput ? el.newPlaylistInput.value : '';
      if (name.trim()) {
        createPlaylist(name);
        if (el.createPlaylistModal) closeModal(el.createPlaylistModal);
      }
    });
  }

  if (el.newPlaylistInput) {
    el.newPlaylistInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && el.btnConfirmNewPlaylist) el.btnConfirmNewPlaylist.click();
      if (e.key === 'Escape' && el.btnCancelNewPlaylist) el.btnCancelNewPlaylist.click();
    });
  }

  if (el.btnCancelAddPlaylist) {
    el.btnCancelAddPlaylist.addEventListener('click', () => {
      if (el.addToPlaylistModal) closeModal(el.addToPlaylistModal);
    });
  }

  var btnCloseAddPlaylist = document.getElementById('btn-close-add-playlist-modal');
  if (btnCloseAddPlaylist) {
    btnCloseAddPlaylist.addEventListener('click', () => {
      if (el.addToPlaylistModal) closeModal(el.addToPlaylistModal);
    });
  }

  var btnCreatePlFromAdd = document.getElementById('btn-create-pl-from-add-modal');
  if (btnCreatePlFromAdd) {
    btnCreatePlFromAdd.addEventListener('click', () => {
      if (el.addToPlaylistModal) closeModal(el.addToPlaylistModal);
      if (el.createPlaylistModal) {
        setCpmTab('new', false);
        if (el.newPlaylistInput) el.newPlaylistInput.value = '';
        openModal(el.createPlaylistModal);
        if (el.newPlaylistInput) el.newPlaylistInput.focus();
      }
    });
  }

  document.querySelectorAll('.audio-tab').forEach((tab) => {
    if (tab.id === 'btn-reset-audio') return;
    tab.addEventListener('click', () => {
      document.querySelectorAll('.audio-tab:not(#btn-reset-audio)').forEach((t) => t.classList.toggle('active', t === tab));
      document.querySelectorAll('.audio-panel').forEach((p) => p.classList.toggle('active', p.dataset.audioPanel === tab.dataset.audioTab));
    });
  });

  function createDropletSpring(el, opts) {
    opts = opts || {};
    const STIFFNESS = 0.12;
    const DAMPING = 0.68;
    const dir = opts.from === 'top' ? -1 : 1;
    const baseX = opts.baseX || '0px';

    let isOpen = false, animT = 0, velocity = 0, rafId = null;

    function render() {
      const translateY = Math.max(0, (1 - animT) * 100) * dir;
      const scaleX = 1 - velocity * 0.12;
      const scaleY = 1 + velocity * 0.12;
      el.style.transform = 'translate3d(' + baseX + ', ' + translateY + '%, 0) scale(' + scaleX + ', ' + scaleY + ')';
    }

    function isReduced() {
      return document.body.classList.contains('perf') ||
        (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }

    function step() {
      if (isOpen) {
        const force = (1 - animT) * STIFFNESS;
        velocity = (velocity + force) * DAMPING;
        animT += velocity;
        if (Math.abs(1 - animT) < 0.002 && Math.abs(velocity) < 0.002) {
          animT = 1;
          velocity = 0;
          render();
          rafId = null;
          if (opts.onOpened) opts.onOpened();
          return;
        }
      } else {
        velocity = (velocity - animT * 0.18) * 0.62;
        animT = Math.max(0, animT + velocity);
        if (animT <= 0.003) {
          animT = 0;
          velocity = 0;
          render();
          rafId = null;
          if (opts.onClosed) opts.onClosed();
          return;
        }
      }
      render();
      rafId = requestAnimationFrame(step);
    }

    function open() {
      if (isReduced()) {
        if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
        isOpen = true;
        animT = 1;
        velocity = 0;
        el.style.transition = 'transform 150ms ease';
        el.style.transform = 'translate3d(' + baseX + ', 0%, 0) scale(1, 1)';
        setTimeout(() => {
          if (isOpen) {
            el.style.transition = '';
            if (opts.onOpened) opts.onOpened();
          }
        }, 150);
        return;
      }
      if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
      isOpen = true;
      el.style.transition = '';
      if (animT === 0) {
        velocity = 0;
        render();
      }
      rafId = requestAnimationFrame(step);
    }

    function close() {
      if (isReduced()) {
        if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
        isOpen = false;
        animT = 0;
        velocity = 0;
        el.style.transition = 'transform 150ms ease';
        el.style.transform = 'translate3d(' + baseX + ', ' + (100 * dir) + '%, 0) scale(1, 1)';
        setTimeout(() => {
          if (!isOpen) {
            el.style.transition = '';
            if (opts.onClosed) opts.onClosed();
          }
        }, 150);
        return;
      }
      if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
      isOpen = false;
      el.style.transition = '';
      rafId = requestAnimationFrame(step);
    }

    function toggle(forceOpen) {
      const target = forceOpen !== undefined ? forceOpen : !isOpen;
      if (target) open();
      else close();
    }

    return {
      open,
      close,
      toggle,
      get isOpen() { return isOpen; },
      render,
      step
    };
  }
  window.createDropletSpring = createDropletSpring;

  function attachWheelStepCarousel(track, itemSelector) {
    if (!track || track._wheelStepBound) return;
    track._wheelStepBound = true;
    let activeIdx = 0;
    let scrollPos = 0;
    let targetRaf = null;
    let wheelDebounceTimer = null;

    function snapStep() {
      const items = itemSelector ? track.querySelectorAll(itemSelector) : track.children;
      if (!items.length) { targetRaf = null; return; }
      activeIdx = Math.max(0, Math.min(items.length - 1, activeIdx));
      scrollPos += (activeIdx - scrollPos) * 0.25;
      const targetItem = items[activeIdx];
      const targetOffset = targetItem ? (targetItem.offsetLeft - track.offsetLeft) : 0;
      const currentOffset = track.scrollLeft;
      const nextScroll = currentOffset + (targetOffset - currentOffset) * 0.25;
      track.scrollLeft = nextScroll;
      if (Math.abs(targetOffset - nextScroll) > 0.5) {
        targetRaf = requestAnimationFrame(snapStep);
      } else {
        track.scrollLeft = targetOffset;
        scrollPos = activeIdx;
        targetRaf = null;
      }
    }

    track.addEventListener('wheel', (e) => {
      const items = itemSelector ? track.querySelectorAll(itemSelector) : track.children;
      if (items.length <= 1) return;
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (Math.abs(delta) < 2) return;
      e.preventDefault();
      if (wheelDebounceTimer) return;
      wheelDebounceTimer = setTimeout(() => { wheelDebounceTimer = null; }, 65);

      if (delta > 0 && activeIdx < items.length - 1) {
        activeIdx++;
      } else if (delta < 0 && activeIdx > 0) {
        activeIdx--;
      }
      if (!targetRaf) targetRaf = requestAnimationFrame(snapStep);
    }, { passive: false });
  }
  window.attachWheelStepCarousel = attachWheelStepCarousel;

  var audioCard = document.querySelector('.audio-menu-card');
  if (audioCard) audioCard.addEventListener('click', (e) => e.stopPropagation());

  var wheelTracks = audioCard ? audioCard.querySelectorAll('.preset-wheel, .buffer-wheel, .carousel-track, .audio-presets-wheel, [data-carousel]') : [];
  wheelTracks.forEach(tr => attachWheelStepCarousel(tr));


  function syncSleepTimerButtons(value) {
    if (!el.sleepTimerStatus) return;
    const panel = el.sleepTimerStatus.closest('.audio-panel');
    if (panel) {
      panel.querySelectorAll('[data-sleep-minutes], .sleep-min-pill').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.sleepMinutes === value);
      });
    }
    document.querySelectorAll('.sleep-min-pill').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.sleepMinutes === value);
    });
  }

  function updateSleepTimerUI() {
    const progEl = document.getElementById('sleep-timer-progress');
    if (!el.sleepTimerStatus) {
      if (progEl) progEl.style.width = '0%';
      return;
    }
    if (!state.sleepTimer) {
      el.sleepTimerStatus.textContent = '00:00';
      el.sleepTimerStatus.classList.remove('active');
      syncSleepTimerButtons(null);
      if (progEl) progEl.style.width = '0%';
      return;
    }
    el.sleepTimerStatus.classList.add('active');
    if (state.sleepTimer.mode === 'end') {
      el.sleepTimerStatus.textContent = 'End of track';
      syncSleepTimerButtons('end');
      if (progEl) progEl.style.width = '100%';
      return;
    }
    syncSleepTimerButtons(String(state.sleepTimer.minutes));
    const left = Math.max(0, state.sleepTimer.endsAt - Date.now());
    const totalMs = (state.sleepTimer.minutes || 1) * 60000;
    const mins = Math.floor(left / 60000);
    const secs = Math.floor((left % 60000) / 1000);
    el.sleepTimerStatus.textContent = `${mins}:${String(secs).padStart(2, '0')}`;
    if (progEl) progEl.style.width = Math.min(100, (left / totalMs) * 100).toFixed(1) + '%';
  }

  function fadeOutAndPause() {
    const from = state.isMuted ? 0 : state.volume;
    if (!from || !audioEngine || !audioEngine.setVolume) {
      pauseSmooth();
      return;
    }
    const started = Date.now();
    const step = () => {
      const p = Math.min(1, (Date.now() - started) / 4000);
      const k = Math.max(0, 1 - p);
      audioEngine.setVolume(Math.round(from * k), state.isMuted);
      if (k < 1) {
        requestAnimationFrame(step);
        return;
      }
      pauseSmooth();
      audioEngine.setVolume(state.volume, state.isMuted);
    };
    step();
  }

  function setSleepTimer(value) {
    if (sleepTimerInterval) {
      clearInterval(sleepTimerInterval);
      sleepTimerInterval = null;
    }
    if (value === 'off') {
      state.sleepTimer = null;
      updateSleepTimerUI();
      return;
    }
    if (value === 'end') {
      state.sleepTimer = { mode: 'end' };
      updateSleepTimerUI();
      return;
    }
    const minutes = Number(value);
    if (!Number.isFinite(minutes) || minutes <= 0) return;
    state.sleepTimer = { mode: 'minutes', minutes, endsAt: Date.now() + minutes * 60000 };
    updateSleepTimerUI();
    sleepTimerInterval = setInterval(() => {
      if (!state.sleepTimer || state.sleepTimer.mode !== 'minutes') return;
      if (state.sleepTimer.endsAt > Date.now()) {
        updateSleepTimerUI();
        return;
      }
      clearInterval(sleepTimerInterval);
      sleepTimerInterval = null;
      state.sleepTimer = null;
      updateSleepTimerUI();
      fadeOutAndPause();
    }, 1000);
  }

  if (el.sleepTimerStatus) {
    const sleepPanel = el.sleepTimerStatus.closest('.audio-panel');
    if (sleepPanel) {
      sleepPanel.querySelectorAll('[data-sleep-minutes]').forEach((btn) => {
        btn.addEventListener('click', () => setSleepTimer(btn.dataset.sleepMinutes));
      });
    }
  }

  var btnSleepAdd5 = document.getElementById('btn-sleep-add-5');
  if (btnSleepAdd5) {
    btnSleepAdd5.addEventListener('click', () => {
      if (state.sleepTimer?.mode === 'minutes') {
        state.sleepTimer.endsAt += 5 * 60000;
        state.sleepTimer.minutes += 5;
      } else {
        setSleepTimer(5);
      }
      updateSleepTimerUI();
    });
  }

  document.addEventListener('click', (e) => {
    const add5 = e.target.closest('#btn-sleep-add-5');
    if (add5) {
      if (state.sleepTimer?.mode === 'minutes') {
        state.sleepTimer.endsAt += 5 * 60000;
        state.sleepTimer.minutes += 5;
      } else {
        setSleepTimer(5);
      }
      updateSleepTimerUI();
    }
  });

  if (el.themeModeBtns) {
    el.themeModeBtns.forEach(btn => {
      btn.addEventListener('click', (e) => {
        const nextMode = btn.dataset.themeMode;
        if (nextMode === state.themeMode) return;
        const doSwitch = () => {
          state.themeMode = nextMode;
          localStorage.setItem('riff_theme_mode', state.themeMode);
          updateThemeFromState();
        };
        if (typeof window.runThemeTriangleTransition === 'function') {
          window.runThemeTriangleTransition(e, doSwitch);
        } else {
          doSwitch();
        }
      });
    });
  }

  if (el.themeSwatches) {
    el.themeSwatches.forEach(sw => {
      sw.addEventListener('click', () => {
        state.themeAccent = sw.dataset.color;
        localStorage.setItem('riff_theme_accent', state.themeAccent);
        if (state.themeMode === 'auto') {
          const targetMode = currentEffectiveMode || 'dark';
          state.themeMode = targetMode;
          localStorage.setItem('riff_theme_mode', targetMode);
        }
        updateThemeFromState();
      });
    });
  }

  if (el.customColorInput) {
    const applyCustomAccent = (value) => {
      if (!/^#[0-9a-f]{6}$/i.test(value)) return;
      state.themeAccent = value.toLowerCase();
      localStorage.setItem('riff_theme_accent', state.themeAccent);
      if (state.themeMode === 'auto') {
        const targetMode = currentEffectiveMode || 'dark';
        state.themeMode = targetMode;
        localStorage.setItem('riff_theme_mode', targetMode);
      }
      updateThemeFromState();
      if (el.themeSwatches) el.themeSwatches.forEach(sw => sw.classList.remove('active'));
    };
    el.customColorInput.addEventListener('input', (e) => applyCustomAccent(e.target.value));
    el.customColorInput.addEventListener('change', (e) => applyCustomAccent(e.target.value));
  }

  if (el.sliderHue) {
    el.sliderHue.addEventListener('input', (e) => {
      const h = parseInt(e.target.value, 10);
      if (el.valHue) el.valHue.textContent = h + '°';
    });
    el.sliderHue.addEventListener('change', (e) => {
      const h = parseInt(e.target.value, 10);
      if (el.valHue) el.valHue.textContent = h + '°';
      state.themeAccent = hslToHex(h, 65, 55);
      localStorage.setItem('riff_theme_accent', state.themeAccent);
      if (state.themeMode === 'auto') {
        const targetMode = currentEffectiveMode || 'dark';
        state.themeMode = targetMode;
        localStorage.setItem('riff_theme_mode', targetMode);
      }
      updateThemeFromState();
      if (el.themeSwatches) el.themeSwatches.forEach(sw => sw.classList.remove('active'));
    });
  }

  if (el.sliderIntensity) {
    const applyIntensityValue = (val, persist) => {
      state.themeIntensity = val;
      document.body.classList.toggle('intensity-zero', state.themeIntensity < 8);
      if (el.valIntensity) el.valIntensity.textContent = val + '%';
      if (persist) {
        localStorage.setItem('riff_theme_intensity', val.toString());
        if (state.themeMode === 'auto') {
          const targetMode = currentEffectiveMode || 'dark';
          state.themeMode = targetMode;
          localStorage.setItem('riff_theme_mode', targetMode);
        }
      }
      updateThemeFromState();
      if (typeof window.syncThemedCoverAssets === 'function') {
        window.syncThemedCoverAssets(true);
      }
    };
    el.sliderIntensity.addEventListener('input', (e) => {
      applyIntensityValue(parseInt(e.target.value, 10), false);
    });
    el.sliderIntensity.addEventListener('change', (e) => {
      applyIntensityValue(parseInt(e.target.value, 10), true);
    });
  }

  if (el.sliderBrightness) {
    el.sliderBrightness.addEventListener('input', (e) => {
      const val = parseInt(e.target.value, 10);
      state.themeBrightness = val;
      if (el.valBrightness) el.valBrightness.textContent = val + '%';
      localStorage.setItem('riff_theme_brightness', val.toString());
      updateThemeFromState();
    });
    el.sliderBrightness.addEventListener('change', (e) => {
      const val = parseInt(e.target.value, 10);
      state.themeBrightness = val;
      if (el.valBrightness) el.valBrightness.textContent = val + '%';
      localStorage.setItem('riff_theme_brightness', val.toString());
      if (state.themeMode === 'auto') {
        const targetMode = currentEffectiveMode || 'dark';
        state.themeMode = targetMode;
        localStorage.setItem('riff_theme_mode', targetMode);
      }
      updateThemeFromState();
    });
  }


  function applyTrackRowHeight(val) {
    const v = parseInt(val || localStorage.getItem('riff_track_row_height') || '64', 10);
    const coverSize = Math.max(34, Math.round(v * 0.72));
    document.documentElement.style.setProperty('--riff-track-row-height', `${v}px`);
    document.documentElement.style.setProperty('--riff-track-cover-size', `${coverSize}px`);
  }
  applyTrackRowHeight();

  function ensureTrackRowHeightSliderDOM() {
    if (document.getElementById('slider-track-row-height')) return;
    const fontRow = document.getElementById('setting-interface-font') || document.getElementById('setting-art-font-row');
    const targetParent = fontRow ? fontRow.parentNode : document.querySelector('#view-settings .settings-section[data-cat="interface"] .m3-group');
    if (!targetParent) return;

    const curH = parseInt(localStorage.getItem('riff_track_row_height') || '64', 10);
    const item = document.createElement('div');
    item.className = 'setting-item';
    item.id = 'setting-track-row-height';
    item.innerHTML = `
      <div class="setting-item-top">
        <span class="setting-name" data-i18n>Track card size</span>
        <span class="setting-value" id="val-track-row-height">${curH}px</span>
      </div>
      <input type="range" class="theme-brightness-slider pill-range" id="slider-track-row-height" min="48" max="84" step="2" value="${curH}">
      <div class="setting-hints"><span>Compact (48px)</span><span>Default (64px)</span><span>Spacious (84px)</span></div>
    `;

    if (fontRow && fontRow.nextSibling) {
      targetParent.insertBefore(item, fontRow.nextSibling);
    } else {
      targetParent.appendChild(item);
    }

    const slider = item.querySelector('#slider-track-row-height');
    const valEl = item.querySelector('#val-track-row-height');
    if (slider) {
      if (typeof updateRangeProg === 'function') updateRangeProg(slider);
      const onRowHeightInput = (e) => {
        const v = parseInt(e.target.value, 10);
        if (valEl) valEl.textContent = `${v}px`;
        if (typeof updateRangeProg === 'function') updateRangeProg(e.target);
        localStorage.setItem('riff_track_row_height', v.toString());
        applyTrackRowHeight(v);
      };
      slider.addEventListener('input', onRowHeightInput);
      slider.addEventListener('change', onRowHeightInput);
    }
    if (typeof enhanceSliders === 'function') enhanceSliders(item);
  }
  ensureTrackRowHeightSliderDOM();


  function applyHomeButtonIcon() {
    const btn = document.getElementById('btn-top-search-home');
    if (!btn) return;
    const isRiffIcon = localStorage.getItem('riff_home_icon_riff') === 'true';
    btn.innerHTML = isRiffIcon ? RIFF_FLAME_SVG : DEFAULT_HOME_SVG;
  }
  window.applyHomeButtonIcon = applyHomeButtonIcon;

  function ensureRiffHomeIconSettingDOM() {
    if (document.getElementById('setting-riff-home-icon')) return;
    const refItem = document.getElementById('setting-top-moment-icon') || document.getElementById('setting-track-row-height') || document.getElementById('setting-interface-font');
    if (!refItem || !refItem.parentNode) return;

    const isRiff = localStorage.getItem('riff_home_icon_riff') === 'true';
    const item = document.createElement('div');
    item.className = 'setting-item';
    item.id = 'setting-riff-home-icon';
    item.innerHTML = `
      <div class="setting-item-top" style="align-items: center;">
        <span class="setting-name" data-i18n>Riff logo on Home button</span>
        <button type="button" class="effect-switch-btn ${isRiff ? 'active' : ''}" id="btn-setting-riff-home-icon">
          <span class="thumb"></span>
        </button>
      </div>
    `;

    refItem.parentNode.insertBefore(item, refItem.nextSibling);

    const btnSwitch = item.querySelector('#btn-setting-riff-home-icon');
    if (btnSwitch) {
      btnSwitch.onclick = () => {
        const next = !btnSwitch.classList.contains('active');
        btnSwitch.classList.toggle('active', next);
        localStorage.setItem('riff_home_icon_riff', String(next));
        applyHomeButtonIcon();
      };
    }
  }
  window.ensureRiffHomeIconSettingDOM = ensureRiffHomeIconSettingDOM;
  ensureRiffHomeIconSettingDOM();
  applyHomeButtonIcon();

  var cachedDuckData = null;
  var duckFetchPromise = null;
  var lottieLibPromise = null;
  var aboutSupportLottieAnim = null;
  var aboutSupportObserver = null;
  var aboutSupportPollInterval = null;


  function getLottieLibrary() {
    if (window.lottie) return Promise.resolve(window.lottie);
    if (window.bodymovin) return Promise.resolve(window.bodymovin);
    if (lottieLibPromise) return lottieLibPromise;

    lottieLibPromise = new Promise(async (resolve) => {
      try {
        const cached = localStorage.getItem('riff_lottie_lib_cache');
        if (cached && cached.length > 1000) {
          const s = document.createElement('script');
          s.textContent = cached;
          document.head.appendChild(s);
          if (window.lottie || window.bodymovin) {
            resolve(window.lottie || window.bodymovin);
            return;
          }
        }
      } catch (_) {}

      const localSources = ['../../assets/lottie.min.js', 'assets/lottie.min.js'];
      for (const src of localSources) {
        try {
          const ok = await new Promise((resOk) => {
            const s = document.createElement('script');
            s.src = src;
            s.onload = () => resOk(true);
            s.onerror = () => { s.remove(); resOk(false); };
            document.head.appendChild(s);
          });
          if (ok && (window.lottie || window.bodymovin)) {
            resolve(window.lottie || window.bodymovin);
            return;
          }
        } catch (_) {}
      }

      const cdnSources = [
        'https://cdnjs.cloudflare.com/ajax/libs/bodymovin/5.12.2/lottie.min.js',
        'https://cdn.jsdelivr.net/npm/lottie-web@5.12.2/build/player/lottie.min.js',
        'https://cdnjs.cloudflare.com/ajax/libs/bodymovin/5.12.2/lottie_light.min.js'
      ];
      for (const cdnUrl of cdnSources) {
        try {
          const res = await fetch(cdnUrl, { cache: 'force-cache' });
          if (res.ok) {
            const code = await res.text();
            if (code && code.length > 1000) {
              const s = document.createElement('script');
              s.textContent = code;
              document.head.appendChild(s);
              try { localStorage.setItem('riff_lottie_lib_cache', code); } catch (_) {}
              if (window.lottie || window.bodymovin) {
                resolve(window.lottie || window.bodymovin);
                return;
              }
            }
          }
        } catch (_) {}
      }

      for (const cdnUrl of cdnSources) {
        try {
          const ok = await new Promise((resOk) => {
            const s = document.createElement('script');
            s.src = cdnUrl;
            s.onload = () => resOk(true);
            s.onerror = () => { s.remove(); resOk(false); };
            document.head.appendChild(s);
          });
          if (ok && (window.lottie || window.bodymovin)) {
            resolve(window.lottie || window.bodymovin);
            return;
          }
        } catch (_) {}
      }

      resolve(window.lottie || window.bodymovin || null);
    });

    return lottieLibPromise;
  }

  try { setTimeout(() => getLottieLibrary().catch(() => {}), 100); } catch (_) {}

  async function loadDuckData() {
    if (cachedDuckData) return cachedDuckData;
    if (duckFetchPromise) return duckFetchPromise;

    duckFetchPromise = (async () => {
      const candidatePaths = [
        new URL('../../assets/duck.json', window.location.href).href,
        '../../assets/duck.json',
        '../assets/duck.json',
        './assets/duck.json',
        'assets/duck.json',
        '/assets/duck.json'
      ];

      for (const p of candidatePaths) {
        try {
          const resp = await fetch(p);
          if (resp.ok || (resp.status === 0 && resp.type !== 'error')) {
            const txt = await resp.text();
            if (txt && txt.trim().startsWith('{')) {
              const parsed = JSON.parse(txt);
              if (parsed && (parsed.v || parsed.layers || parsed.op)) {
                cachedDuckData = parsed;
                return cachedDuckData;
              }
            }
          }
        } catch (_) {}

        try {
          const xhrResult = await new Promise((resXhr) => {
            const xhr = new XMLHttpRequest();
            xhr.open('GET', p, true);
            xhr.onload = () => {
              if ((xhr.status === 200 || xhr.status === 0) && xhr.responseText && xhr.responseText.trim().startsWith('{')) {
                try {
                  const parsed = JSON.parse(xhr.responseText);
                  if (parsed && (parsed.v || parsed.layers || parsed.op)) {
                    resXhr(parsed);
                    return;
                  }
                } catch (_) {}
              }
              resXhr(null);
            };
            xhr.onerror = () => resXhr(null);
            xhr.send();
          });
          if (xhrResult) {
            cachedDuckData = xhrResult;
            return cachedDuckData;
          }
        } catch (_) {}
      }
      return null;
    })();

    const res = await duckFetchPromise;
    duckFetchPromise = null;
    return res;
  }

  function isAboutTabActive() {
    const sec = document.getElementById('settings-section-about');
    if (!sec) return false;
    if (sec.classList.contains('cat-hidden') || sec.style.display === 'none') return false;
    const viewSettings = document.getElementById('view-settings');
    if (viewSettings && !viewSettings.classList.contains('active')) return false;
    return true;
  }

  function updateAboutSupportLottieState(isAboutActive) {
    if (!aboutSupportLottieAnim) return;
    const active = typeof isAboutActive === 'boolean' ? isAboutActive : isAboutTabActive();
    if (active && !document.hidden) {
      aboutSupportLottieAnim.play();
    } else {
      aboutSupportLottieAnim.pause();
    }
  }

  async function initAboutSupportLottie() {
    const wrap = document.getElementById('support-me-lottie-wrap');
    if (!wrap) return;
    if (aboutSupportLottieAnim) {
      updateAboutSupportLottieState(isAboutTabActive());
      return;
    }

    const [lottie, duckData] = await Promise.all([
      getLottieLibrary(),
      loadDuckData()
    ]);

    if (!lottie || !duckData) {
      if (!duckData && !aboutSupportPollInterval) {
        aboutSupportPollInterval = setInterval(async () => {
          if (!isAboutTabActive()) return;
          const data = await loadDuckData();
          if (data) {
            clearInterval(aboutSupportPollInterval);
            aboutSupportPollInterval = null;
            initAboutSupportLottie();
          }
        }, 2500);
      }
      return;
    }

    if (aboutSupportPollInterval) {
      clearInterval(aboutSupportPollInterval);
      aboutSupportPollInterval = null;
    }

    wrap.innerHTML = '';

    try {
      if (typeof lottie.setSubframe === 'function') {
        lottie.setSubframe(true);
      }
      aboutSupportLottieAnim = lottie.loadAnimation({
        container: wrap,
        renderer: 'svg',
        loop: true,
        autoplay: true,
        animationData: duckData,
        rendererSettings: {
          preserveAspectRatio: 'xMidYMid meet',
          progressiveLoad: false,
          hideOnTransparent: true,
          className: 'support-duck-lottie-svg'
        }
      });

      aboutSupportLottieAnim.setSpeed(1.0);

      if (!aboutSupportObserver) {
        aboutSupportObserver = new IntersectionObserver((entries) => {
          entries.forEach(entry => {
            if (!aboutSupportLottieAnim) return;
            if (entry.isIntersecting && !document.hidden && isAboutTabActive()) {
              aboutSupportLottieAnim.play();
            } else {
              aboutSupportLottieAnim.pause();
            }
          });
        }, { threshold: 0.05 });
        aboutSupportObserver.observe(wrap);
      }

      updateAboutSupportLottieState(isAboutTabActive());
    } catch (err) {
      console.warn('[Riff] Failed to load duck lottie animation:', err);
    }
  }

  function ensureAboutSupportDOM() {
    const aboutSec = document.getElementById('settings-section-about');
    if (!aboutSec) return;
    if (document.getElementById('support-me-group')) return;

    ensureAboutSupportStyles();

    const group = document.createElement('div');
    group.className = 'm3-group support-me-group';
    group.id = 'support-me-group';

    group.innerHTML = `
      <div class="setting-item support-me-card" id="support-me-card">
        <div class="support-me-lottie-wrap" id="support-me-lottie-wrap">
          <div class="support-lottie-placeholder" id="support-lottie-placeholder" data-tooltip="Animated duck loading...">
            <svg width="48" height="48" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/>
            </svg>
          </div>
        </div>
        <div class="support-me-content">
          <span class="support-me-title setting-name">Support me!</span>
          <span class="support-me-desc setting-hint">Riff is created and maintained by one person. If you enjoy using it, any small tip like $1 helps keep the project going!</span>
          <div class="support-me-actions">
            <a href="https://ko-fi.com/rootlesszen/" target="_blank" rel="noopener noreferrer" class="btn-pill-primary support-me-btn" id="btn-support-buy-coffee" style="text-decoration: none !important; border: none !important; outline: none !important;">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style="flex-shrink:0;">
                <path d="M20 3H4v10c0 2.21 1.79 4 4 4h6c2.21 0 4-1.79 4-4v-3h2c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 5h-2V5h2v3zM4 19h16v2H4z"/>
              </svg>
              <span>Buy a coffee</span>
            </a>
          </div>
        </div>
      </div>
    `;

    const m3Group = aboutSec.querySelector('.m3-group');
    const insertRef = m3Group ? (m3Group.closest('.settings-group-collapse') || m3Group) : null;
    if (insertRef && insertRef.parentNode) {
      insertRef.parentNode.insertBefore(group, insertRef);
    } else {
      aboutSec.appendChild(group);
    }

    const btnCoffee = group.querySelector('#btn-support-buy-coffee');
    if (btnCoffee) {
      btnCoffee.addEventListener('click', (e) => {
        const coffeeUrl = 'https://ko-fi.com/rootlesszen/';
        try {
          window.open(coffeeUrl, '_blank');
        } catch (_) {}
      });
    }

    if (isAboutTabActive()) initAboutSupportLottie();
  }

  function trimIdleUiCaches() {
    if (!state || !state.isPlaying) {
      if (dominantColorsCache && dominantColorsCache.size > 8) {
        boundMap(dominantColorsCache, 8);
      }
      if (artistBioCache && artistBioCache.size > 12) {
        boundMap(artistBioCache, 12);
      }
      if (globalPlayCountCache && globalPlayCountCache.size > 30) {
        boundMap(globalPlayCountCache, 30);
      }
      if (typeof lyricsSessionCache !== 'undefined' && lyricsSessionCache && lyricsSessionCache.size > 10) {
        boundMap(lyricsSessionCache, 10);
      }
      if (typeof wordsSessionCache !== 'undefined' && wordsSessionCache && wordsSessionCache.size > 10) {
        boundMap(wordsSessionCache, 10);
      }
      if (typeof coverAnalysisCache !== 'undefined' && coverAnalysisCache && coverAnalysisCache.size > 10) {
        boundMap(coverAnalysisCache, 10);
      }
      if (navItemCoordsCache) {
        navItemCoordsCache.clear();
      }
    }
  }
  window.trimIdleUiCaches = trimIdleUiCaches;

  document.addEventListener('visibilitychange', () => {
    updateAboutSupportLottieState();
    if (document.hidden) trimIdleUiCaches();
  });

  if (window.electronAPI && typeof window.electronAPI.onWindowVisibility === 'function') {
    window.electronAPI.onWindowVisibility((visible) => {
      updateAboutSupportLottieState(!!visible);
      if (!visible) trimIdleUiCaches();
    });
  }


  function syncAllThemeToggleIndicators() {
    const groups = document.querySelectorAll('.theme-mode-toggle, .theme-mode-selector');
    const items = [];
    for (let i = 0; i < groups.length; i++) {
      const group = groups[i];
      let ind = group.querySelector('.theme-toggle-indicator');
      if (!ind) {
        ind = document.createElement('div');
        ind.className = 'theme-toggle-indicator';
        group.prepend(ind);
      }
      group.classList.add('has-indicator');
      const activeBtn = group.querySelector('.theme-mode-btn.active');
      items.push({ group, ind, activeBtn });
    }
    const measurements = new Array(items.length);
    for (let i = 0; i < items.length; i++) {
      const { group, activeBtn } = items[i];
      if (!activeBtn) {
        measurements[i] = null;
        continue;
      }
      measurements[i] = {
        gRect: group.getBoundingClientRect(),
        bRect: activeBtn.getBoundingClientRect()
      };
    }
    for (let i = 0; i < items.length; i++) {
      const { ind } = items[i];
      const m = measurements[i];
      if (!m) {
        ind.style.opacity = '0';
        continue;
      }
      if (m.bRect.width > 0) {
        ind.style.opacity = '1';
        ind.style.transform = `translateX(${m.bRect.left - m.gRect.left}px)`;
        ind.style.width = `${m.bRect.width}px`;
      }
    }
  }
  window.syncAllThemeToggleIndicators = syncAllThemeToggleIndicators;
  document.addEventListener('click', (e) => {
    if (e.target && e.target.closest && e.target.closest('.theme-mode-btn')) {
      requestAnimationFrame(syncAllThemeToggleIndicators);
    }
  });

  applyFont(state.riffFont);
  requestAnimationFrame(syncAllThemeToggleIndicators);

  var isArtFont = localStorage.getItem('riff_art_font') !== '0';
  document.body.classList.toggle('art-font-on', isArtFont);
  var btnArtFont = document.getElementById('btn-art-font');
  if (btnArtFont) {
    btnArtFont.classList.toggle('active', isArtFont);
    btnArtFont.addEventListener('click', () => {
      const next = !document.body.classList.contains('art-font-on');
      document.body.classList.toggle('art-font-on', next);
      btnArtFont.classList.toggle('active', next);
      localStorage.setItem('riff_art_font', next ? '1' : '0');
    });
  }

  var npAlign = localStorage.getItem('riff_np_align') || 'left';
  var npAlignLeft = document.getElementById('np-align-left');
  var npAlignCenter = document.getElementById('np-align-center');
  var updateNpAlignUI = (val) => {
    document.body.classList.toggle('np-align-left', val === 'left');
    document.body.classList.toggle('np-align-center', val === 'center');
    if (npAlignLeft) npAlignLeft.classList.toggle('active', val === 'left');
    if (npAlignCenter) npAlignCenter.classList.toggle('active', val === 'center');
    localStorage.setItem('riff_np_align', val);
  };
  if (npAlignLeft) {
    npAlignLeft.addEventListener('click', () => updateNpAlignUI('left'));
  }
  if (npAlignCenter) {
    npAlignCenter.addEventListener('click', () => updateNpAlignUI('center'));
  }
  updateNpAlignUI(npAlign);

  var npToolbarPosSelect = document.getElementById('np-toolbar-pos-select');
  var applyNpToolbarPos = (pos) => {
    const valid = ['top-right', 'top-center', 'top-left', 'bottom-center', 'bottom-right', 'bottom-left', 'left-center', 'right-center'];
    const p = valid.includes(pos) ? pos : 'top-center';
    if (el.rightPanel) el.rightPanel.setAttribute('data-np-toolbar-pos', p);
    if (npToolbarPosSelect) npToolbarPosSelect.value = p;
    localStorage.setItem('riff_np_toolbar_pos', p);
  };
  applyNpToolbarPos(localStorage.getItem('riff_np_toolbar_pos') || 'top-center');
  if (npToolbarPosSelect) {
    npToolbarPosSelect.addEventListener('change', (e) => applyNpToolbarPos(e.target.value));
    setupSortDropdown('np-toolbar-pos-dropdown', 'np-toolbar-pos-trigger', 'np-toolbar-pos-menu', 'np-toolbar-pos-label', document.getElementById('np-toolbar-pos-select'));
  }

  var trackRowStyle = localStorage.getItem('riff_track_row_style') || 'default';
  var trackStyleDefault = document.getElementById('track-style-default');
  var trackStyleCompact = document.getElementById('track-style-compact');
  var updateTrackRowStyleUI = (val) => {
    const isCompact = val === 'compact';
    document.body.classList.toggle('track-rows-compact', isCompact);
    if (trackStyleDefault) trackStyleDefault.classList.toggle('active', !isCompact);
    if (trackStyleCompact) trackStyleCompact.classList.toggle('active', isCompact);
    localStorage.setItem('riff_track_row_style', val);
    if (state.currentView === 'playlist-detail' && state.currentPlaylistId) {
      openPlaylistDetail(state.currentPlaylistId);
    } else if (state.currentView === 'favorites' && typeof renderFavoritesView === 'function') {
      renderFavoritesView();
    }
  };
  if (trackStyleDefault) {
    trackStyleDefault.addEventListener('click', () => updateTrackRowStyleUI('default'));
  }
  if (trackStyleCompact) {
    trackStyleCompact.addEventListener('click', () => updateTrackRowStyleUI('compact'));
  }
  updateTrackRowStyleUI(trackRowStyle);

  var PLAYBAR_HARDCODED_SVGS = {
    shuffle: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke-width="1.5" class="solar solar-shuffle-linear"><path d="M2 17H5.60286C7.26213 17 8.09177 17 8.77953 16.6106C9.46728 16.2212 9.89413 15.5098 10.7478 14.087L13.2522 9.91303C14.1059 8.49021 14.5327 7.7788 15.2205 7.3894C15.9082 7 16.7379 7 18.3971 7H22M20 5L22 7L20 9" stroke-linecap="round" stroke-linejoin="round" stroke="currentColor"/><path d="M2 7H6.66762C7.28299 7 7.59068 7 7.8746 7.05526C8.51417 7.17975 9.09582 7.50908 9.53163 7.99346C9.72509 8.20848 9.88339 8.47232 10.2 9M22 17H17.3324C16.717 17 16.4093 17 16.1254 16.9447C15.4858 16.8202 14.9042 16.4909 14.4684 16.0065C14.2749 15.7915 14.1166 15.5277 13.8 15M20 19L22 17L20 15" stroke-linecap="round" stroke-linejoin="round" stroke="currentColor"/></svg>',
    repeat: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor" class="solar solar-repeat-bold"><path d="M8.46967 2.46967C8.76256 2.17678 9.23744 2.17678 9.53033 2.46967L11.5303 4.46967C11.7448 4.68417 11.809 5.00676 11.6929 5.28701C11.5768 5.56727 11.3033 5.75 11 5.75H9C5.54822 5.75 2.75 8.54822 2.75 12C2.75 15.4517 5.54846 18.25 9.00028 18.25H9.5C9.91421 18.25 10.25 18.5858 10.25 19C10.25 19.4142 9.91421 19.75 9.5 19.75H9.00028C4.72011 19.75 1.25 16.2802 1.25 12C1.25 7.71979 4.71979 4.25 9 4.25H9.18934L8.46967 3.53033C8.17678 3.23744 8.17678 2.76256 8.46967 2.46967ZM13.75 5C13.75 4.58579 14.0858 4.25 14.5 4.25H15C19.2802 4.25 22.75 7.71979 22.75 12C22.75 16.2802 19.2802 19.75 15 19.75H14.8107L15.5303 20.4697C15.8232 20.7626 15.8232 21.2374 15.5303 21.5303C15.2374 21.8232 14.7626 21.8232 14.4697 21.5303L12.4697 19.5303C12.2552 19.3158 12.191 18.9932 12.3071 18.713C12.4232 18.4327 12.6967 18.25 13 18.25H15C18.4518 18.25 21.25 15.4518 21.25 12C21.25 8.54822 18.4518 5.75 15 5.75H14.5C14.0858 5.75 13.75 5.41421 13.75 5Z" fill-rule="evenodd" clip-rule="evenodd" fill="currentColor"/></svg>',
    skipNext: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" height="22px" width="22px" fill="currentColor"><path d="M3.2 6.2c0-.85.92-1.39 1.66-.96l7.8 4.5c.74.43.74 1.5 0 1.92l-7.8 4.5c-.74.43-1.66-.11-1.66-.96V6.2zm9.5 0c0-.85.92-1.39 1.66-.96l7.8 4.5c.74.43.74 1.5 0 1.92l-7.8 4.5c-.74.43-1.66-.11-1.66-.96V6.2z"/></svg>',
    skipPrev: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" height="22px" width="22px" fill="currentColor"><path d="M20.8 6.2c0-.85-.92-1.39-1.66-.96l-7.8 4.5c-.74.43-.74 1.5 0 1.92l7.8 4.5c.74.43 1.66-.11 1.66-.96V6.2zm-9.5 0c0-.85-.92-1.39-1.66-.96l-7.8 4.5c-.74.43-.74 1.5 0 1.92l7.8 4.5c.74.43 1.66-.11 1.66-.96V6.2z"/></svg>',
    presets: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor" class="solar solar-tuning-2-bold"><path d="M9.25 14C10.9069 14 12.25 15.3431 12.25 17C12.25 18.6569 10.9069 20 9.25 20C7.59315 20 6.25 18.6569 6.25 17C6.25 15.3431 7.59315 14 9.25 14Z" fill="currentColor"/><path d="M14.25 4C12.5931 4 11.25 5.34315 11.25 7C11.25 8.65685 12.5931 10 14.25 10C15.9069 10 17.25 8.65685 17.25 7C17.25 5.34315 15.9069 4 14.25 4Z" fill="currentColor"/><path d="M8.75 6.20852C9.16421 6.20852 9.5 6.54431 9.5 6.95852C9.5 7.37273 9.16421 7.70852 8.75 7.70852L1.75 7.70852C1.33579 7.70852 1 7.37273 1 6.95852C1 6.54431 1.33579 6.20852 1.75 6.20852H8.75Z" fill="currentColor"/><path d="M14.75 16.2085C14.3358 16.2085 14 16.5443 14 16.9585C14 17.3727 14.3358 17.7085 14.75 17.7085H21.75C22.1642 17.7085 22.5 17.3727 22.5 16.9585C22.5 16.5443 22.1642 16.2085 21.75 16.2085H14.75Z" fill="currentColor"/><path d="M1 16.9585C1 16.5443 1.33579 16.2085 1.75 16.2085H3.75C4.16421 16.2085 4.5 16.5443 4.5 16.9585C4.5 17.3727 4.16421 17.7085 3.75 17.7085H1.75C1.33579 17.7085 1 17.3727 1 16.9585Z" fill="currentColor"/><path d="M21.75 6.20852C22.1642 6.20852 22.5 6.54431 22.5 6.95852C22.5 7.37273 22.1642 7.70852 21.75 7.70852L19.75 7.70852C19.3358 7.70852 19 7.37273 19 6.95852C19 6.54431 19.3358 6.20852 19.75 6.20852H21.75Z" fill="currentColor"/></svg>',
    queue: '<svg xmlns="http://www.w3.org/2000/svg" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke-width="1.5" class="solar solar-playlist-minimalistic-linear"><path d="M20 6L3 6" stroke-linecap="round" stroke="currentColor"/><path d="M10 16H3" stroke-linecap="round" stroke="currentColor"/><path d="M10 11H3" stroke-linecap="round" stroke="currentColor"/><path d="M14.25 13.5C14.25 11.604 14.25 10.656 14.6633 10.1174C14.9862 9.69661 15.4631 9.4213 15.9889 9.35206C16.662 9.26345 17.483 9.73744 19.125 10.6854C20.767 11.6334 21.588 12.1074 21.8478 12.7347C22.0507 13.2247 22.0507 13.7753 21.8478 14.2654C21.588 14.8926 20.767 15.3666 19.125 16.3146C17.483 17.2626 16.662 17.7366 15.9889 17.648C15.4631 17.5787 14.9862 17.3034 14.6633 16.8826C14.25 16.344 14.25 15.396 14.25 13.5Z" stroke-linecap="round" stroke="currentColor"/></svg>'
  };

  function applyPlaybarHardcodedIcons() {
    const replaceSvgInside = (host, html) => {
      if (!host) return;
      host.querySelectorAll('.ms-injected-icon').forEach(n => n.remove());
      const existing = host.querySelector('svg');
      if (existing) {
        existing.outerHTML = html;
      } else {
        host.insertAdjacentHTML('afterbegin', html);
      }
    };
    const sBtn = document.getElementById('btn-shuffle');
    if (sBtn) {
      sBtn.querySelectorAll('.ms-injected-icon').forEach(n => n.remove());
      sBtn.innerHTML = PLAYBAR_HARDCODED_SVGS.shuffle;
    }
    const rBtn = document.getElementById('btn-repeat');
    if (rBtn) {
      rBtn.querySelectorAll('.ms-injected-icon').forEach(n => n.remove());
      rBtn.innerHTML = PLAYBAR_HARDCODED_SVGS.repeat;
    }
    const nBtn = document.getElementById('btn-next');
    if (nBtn) {
      nBtn.querySelectorAll('.ms-injected-icon').forEach(n => n.remove());
      nBtn.innerHTML = PLAYBAR_HARDCODED_SVGS.skipNext;
    }
    const pBtn = document.getElementById('btn-prev');
    if (pBtn) {
      pBtn.querySelectorAll('.ms-injected-icon').forEach(n => n.remove());
      pBtn.innerHTML = PLAYBAR_HARDCODED_SVGS.skipPrev;
    }
    const tsBtn = document.getElementById('btn-tvk-shuffle');
    if (tsBtn) {
      tsBtn.querySelectorAll('.ms-injected-icon').forEach(n => n.remove());
      tsBtn.innerHTML = PLAYBAR_HARDCODED_SVGS.shuffle;
    }
    const trBtn = document.getElementById('btn-tvk-repeat');
    if (trBtn) {
      trBtn.querySelectorAll('.ms-injected-icon').forEach(n => n.remove());
      trBtn.innerHTML = PLAYBAR_HARDCODED_SVGS.repeat;
    }
    const tnBtn = document.getElementById('btn-tvk-next');
    if (tnBtn) {
      tnBtn.querySelectorAll('.ms-injected-icon').forEach(n => n.remove());
      tnBtn.innerHTML = PLAYBAR_HARDCODED_SVGS.skipNext;
    }
    const tpBtn = document.getElementById('btn-tvk-prev');
    if (tpBtn) {
      tpBtn.querySelectorAll('.ms-injected-icon').forEach(n => n.remove());
      tpBtn.innerHTML = PLAYBAR_HARDCODED_SVGS.skipPrev;
    }
    const presetsBtn = document.getElementById('btn-toggle-presets-drawer');
    if (presetsBtn) {
      replaceSvgInside(presetsBtn.querySelector('.nav-indicator') || presetsBtn, PLAYBAR_HARDCODED_SVGS.presets);
    }
    const sbPresetsBtn = document.getElementById('btn-sb-presets');
    if (sbPresetsBtn) {
      replaceSvgInside(sbPresetsBtn, PLAYBAR_HARDCODED_SVGS.presets);
    }
    const audioSettingsBtn = document.getElementById('btn-open-settings');
    if (audioSettingsBtn) {
      replaceSvgInside(audioSettingsBtn, '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke-width="1.5" class="solar solar-playback-speed-bold"><path d="M9.60751 1.51737C10.3776 1.34229 11.1785 1.25 12 1.25C17.9371 1.25 22.75 6.06294 22.75 12C22.75 17.9371 17.9371 22.75 12 22.75C11.1785 22.75 10.3776 22.6577 9.60751 22.4826C9.2036 22.3908 8.95061 21.9889 9.04244 21.585C9.13427 21.1811 9.53614 20.9281 9.94005 21.02C10.6018 21.1704 11.2911 21.25 12 21.25C17.1086 21.25 21.25 17.1086 21.25 12C21.25 6.89137 17.1086 2.75 12 2.75C11.2911 2.75 10.6018 2.8296 9.94005 2.98004C9.53614 3.07187 9.13427 2.81888 9.04244 2.41497C8.95061 2.01106 9.2036 1.60919 9.60751 1.51737Z" fill="currentColor"/><path d="M7.31372 3.13198C7.53443 3.4825 7.42919 3.94557 7.07868 4.16627C5.90349 4.90623 4.90623 5.90349 4.16627 7.07868C3.94556 7.42919 3.4825 7.53443 3.13198 7.31372C2.78146 7.09302 2.67623 6.62995 2.89693 6.27944C3.75646 4.91436 4.91436 3.75646 6.27943 2.89693C6.62995 2.67623 7.09302 2.78146 7.31372 3.13198Z" fill="currentColor"/><path d="M2.98004 9.94005C3.07187 9.53614 2.81888 9.13427 2.41497 9.04244C2.01106 8.95061 1.60919 9.2036 1.51737 9.60751C1.34229 10.3776 1.25 11.1785 1.25 12C1.25 12.8215 1.34229 13.6224 1.51737 14.3925C1.60919 14.7964 2.01106 15.0494 2.41497 14.9576C2.81888 14.8657 3.07187 14.4639 2.98004 14.06C2.8296 13.3982 2.75 12.7089 2.75 12C2.75 11.2911 2.8296 10.6018 2.98004 9.94005Z" fill="currentColor"/><path d="M3.13198 16.6863C3.4825 16.4656 3.94557 16.5708 4.16627 16.9213C4.90623 18.0965 5.90349 19.0938 7.07868 19.8337C7.42919 20.0544 7.53443 20.5175 7.31372 20.868C7.09302 21.2185 6.62995 21.3238 6.27944 21.1031C4.91436 20.2435 3.75646 19.0856 2.89693 17.7206C2.67623 17.37 2.78146 16.907 3.13198 16.6863Z" fill="currentColor"/><path d="M15.4137 10.941C16.1954 11.4026 16.1954 12.5974 15.4137 13.059L10.6935 15.8458C9.93371 16.2944 9 15.7105 9 14.7868V9.21316C9 8.28947 9.93371 7.70561 10.6935 8.15419L15.4137 10.941Z" fill="currentColor"/></svg>');
    }
    const queueBtn = document.getElementById('btn-toggle-queue-panel');
    if (queueBtn) {
      queueBtn.querySelectorAll('.ms-injected-icon').forEach(n => n.remove());
      queueBtn.innerHTML = PLAYBAR_HARDCODED_SVGS.queue;
    }
    const navQueueBtn = document.getElementById('nav-queue');
    if (navQueueBtn) {
      replaceSvgInside(navQueueBtn.querySelector('.nav-indicator') || navQueueBtn, PLAYBAR_HARDCODED_SVGS.queue);
    }
    const playlistsBtn = document.getElementById('btn-toggle-playlists-drawer');
    if (playlistsBtn) {
      playlistsBtn.querySelectorAll('.ms-injected-icon').forEach(n => n.remove());
      playlistsBtn.innerHTML = PLAYBAR_HARDCODED_SVGS.queue;
    }

    const volIcon = document.getElementById('volume-icon');
    if (volIcon) {
      volIcon.setAttribute('viewBox', '0 0 24 24');
      volIcon.setAttribute('width', '20');
      volIcon.setAttribute('height', '20');
      volIcon.classList.add('volume-morph');
      volIcon.innerHTML = '<path class="vol-cone" fill="currentColor" d="M9.64844 6.19164C11.9868 4.54764 13.1563 3.72547 14.1377 4.08227C14.3259 4.15074 14.5082 4.2504 14.6709 4.37231C15.5192 5.00819 15.584 6.48716 15.7129 9.44555C15.7606 10.541 15.793 11.4787 15.793 12.0002C15.793 12.5218 15.7606 13.4594 15.7129 14.5549C15.584 17.5133 15.5192 18.9923 14.6709 19.6282C14.5082 19.7501 14.3259 19.8497 14.1377 19.9182C13.1563 20.275 11.9868 19.4528 9.64844 17.8088C9.05567 17.3921 8.75916 17.1838 8.42871 17.0627C8.36014 17.0376 8.29091 17.0146 8.2207 16.9954C7.88238 16.9025 7.52711 16.9026 6.81738 16.9026C4.83047 16.9026 3.83649 16.9029 3.08398 16.2678C2.94663 16.1519 2.78259 15.9801 2.6709 15.8362C2.05918 15.0477 2.04026 14.1264 2.00293 12.2844C2.00097 12.1878 2 12.0929 2 12.0002C2 11.9076 2.00097 11.8127 2.00293 11.7161C2.04026 9.87406 2.05918 8.95276 2.6709 8.1643C2.78259 8.02038 2.94663 7.84862 3.08398 7.73266C3.83649 7.09753 4.83047 7.09789 6.81738 7.09789C7.52711 7.09789 7.88238 7.098 8.2207 7.00512C8.29091 6.98584 8.36014 6.96285 8.42871 6.93774C8.75916 6.81667 9.05567 6.6084 9.64844 6.19164Z"/><path class="vol-wave vol-wave-outer" fill="currentColor" d="M19.2744 5.42406C19.5925 5.15898 20.0658 5.2018 20.3311 5.51977L19.8369 5.93188C20.3264 5.524 20.332 5.52077 20.332 5.52074L20.3369 5.5266C20.339 5.52917 20.341 5.53294 20.3438 5.53637C20.3494 5.54342 20.357 5.55207 20.3652 5.56274C20.3819 5.58427 20.4037 5.61322 20.4297 5.64965C20.4819 5.72277 20.5519 5.82636 20.6328 5.96117C20.7947 6.23097 21.0014 6.62684 21.2051 7.15649C21.6132 8.21784 22.0049 9.80904 22.0049 12.0002C22.0049 14.1914 21.6132 15.7826 21.2051 16.844C21.0014 17.3736 20.7947 17.7695 20.6328 18.0393C20.5519 18.1741 20.4819 18.2777 20.4297 18.3508C20.4037 18.3873 20.3819 18.4162 20.3652 18.4377C20.357 18.4484 20.3494 18.457 20.3438 18.4641C20.341 18.4675 20.339 18.4713 20.3369 18.4739L20.332 18.4788C20.3308 18.4779 20.3046 18.4584 19.7549 18.0002L20.3311 18.4807C20.0659 18.7987 19.5926 18.8415 19.2744 18.5764C18.9762 18.3277 18.9201 17.8963 19.1328 17.5813L19.1748 17.5256L19.1758 17.5237L19.1777 17.5217L19.1787 17.5198C19.1841 17.5128 19.1944 17.4991 19.209 17.4788C19.2387 17.4371 19.2861 17.3671 19.3457 17.2678C19.4651 17.0689 19.6335 16.7511 19.8047 16.3059C20.1465 15.4173 20.5049 14.0086 20.5049 12.0002C20.5049 9.99187 20.1465 8.58319 19.8047 7.69457C19.6335 7.2494 19.4651 6.93158 19.3457 6.73266C19.2861 6.6334 19.2387 6.56336 19.209 6.52172L19.1787 6.48071L19.1328 6.41918C18.9201 6.10411 18.9762 5.67273 19.2744 5.42406Z"/><path class="vol-wave vol-wave-inner" fill="currentColor" d="M17.7568 8.41625C18.0897 8.21905 18.5103 8.34655 18.6953 8.70141V8.70336L18.6963 8.70434L18.6982 8.70727L18.7012 8.7141L18.71 8.73266C18.7166 8.74638 18.725 8.7635 18.7344 8.78442C18.7532 8.8266 18.7776 8.88418 18.8047 8.95629C18.8588 9.10056 18.9254 9.30584 18.9902 9.57543C19.1201 10.1156 19.2412 10.9122 19.2412 12.0002C19.2412 13.0886 19.1201 13.8858 18.9902 14.426C18.9254 14.6958 18.8588 14.9009 18.8047 15.0452C18.7777 15.1172 18.7532 15.1739 18.7344 15.2161C18.725 15.2371 18.7166 15.255 18.71 15.2688L18.7012 15.2864L18.6982 15.2932L18.6963 15.2961L18.6953 15.2981C18.6924 15.2966 18.6521 15.2736 18.0918 14.9416L18.6953 15.2981C18.5103 15.6531 18.0898 15.7824 17.7568 15.5852C17.4268 15.3896 17.3062 14.9475 17.4844 14.594L17.4893 14.5842C17.4955 14.5701 17.5075 14.5419 17.5234 14.4993C17.5555 14.4137 17.6042 14.2689 17.6543 14.0608C17.7543 13.645 17.8623 12.9707 17.8623 12.0002C17.8623 11.0302 17.7542 10.3565 17.6543 9.94067C17.6042 9.73252 17.5555 9.5877 17.5234 9.50219C17.5074 9.45954 17.4956 9.43138 17.4893 9.41723L17.4844 9.40746C17.3062 9.05402 17.4269 8.61191 17.7568 8.41625Z"/><line class="vol-slash" x1="21.5" y1="1.5" x2="2.5" y2="22.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>';
    }
    const volMutedIcon = document.getElementById('volume-muted-icon');
    if (volMutedIcon) {
      volMutedIcon.style.display = 'none';
      volMutedIcon.classList.add('hidden');
    }
    if (typeof syncVolumeMuteUI === 'function') syncVolumeMuteUI();
  }

  var ICON_PACKS = {
    sf: {
      '#nav-discover svg': '<circle cx="12" cy="12" r="9.5"></circle><polygon points="15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5 15.5 8.5" fill="currentColor"></polygon>',
      '#nav-library svg': '<path d="M4 4h16v16H4z M9 4v16 M15 4v16"></path>',
      '#nav-favorites svg': '<path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"></path>',
      '#nav-albums svg': '<circle cx="12" cy="12" r="9.5"></circle><circle cx="12" cy="12" r="3.2"></circle><circle cx="12" cy="12" r="1" fill="currentColor"></circle>',
      '#nav-local svg': '<path d="M2.5 7A2.5 2.5 0 0 1 5 4.5h4.2c.8 0 1.5.4 1.9 1l1.2 1.8c.4.6 1.1 1 1.9 1H19A2.5 2.5 0 0 1 21.5 11v6.5a2.5 2.5 0 0 1-2.5 2.5H5a2.5 2.5 0 0 1-2.5-2.5V7z"></path>',
      '#nav-history svg': '<circle cx="12" cy="12" r="9.5"></circle><polyline points="12 6.5 12 12 15.5 14"></polyline>',
      '#nav-queue svg': '<path d="M4 6.5h16M4 12h16M4 17.5h16" stroke-linecap="round"></path>',
      '#nav-settings svg': '<circle cx="12" cy="12" r="3.2"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"></path>',
      '#btn-toggle-lyrics-panel svg': '<path d="M9 18V5l12-2v13M9 9l12-2"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle>',
      '#btn-open-settings svg': '<line x1="4" y1="21" x2="4" y2="14"></line><line x1="4" y1="10" x2="4" y2="3"></line><line x1="12" y1="21" x2="12" y2="12"></line><line x1="12" y1="8" x2="12" y2="3"></line><line x1="20" y1="21" x2="20" y2="16"></line><line x1="20" y1="12" x2="20" y2="3"></line><line x1="1" y1="14" x2="7" y2="14"></line><line x1="9" y1="8" x2="15" y2="8"></line><line x1="17" y1="16" x2="23" y2="16"></line>',
      '#volume-icon': '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"></path>'
    },
    lucide: {
      '#nav-discover svg': '<circle cx="12" cy="12" r="10"></circle><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"></polygon>',
      '#nav-library svg': '<path d="m16 6 4 14M12 6v14M8 8v12M4 4v16"></path>',
      '#nav-favorites svg': '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"></path>',
      '#nav-albums svg': '<circle cx="12" cy="12" r="10"></circle><circle cx="12" cy="12" r="4"></circle><circle cx="12" cy="12" r="1"></circle>',
      '#nav-local svg': '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"></path>',
      '#nav-history svg': '<circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline>',
      '#nav-queue svg': '<line x1="4" y1="7" x2="20" y2="7"></line><line x1="4" y1="12" x2="20" y2="12"></line><line x1="4" y1="17" x2="14" y2="17"></line>',
      '#nav-settings svg': '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"></path><circle cx="12" cy="12" r="3"></circle>',
      '#btn-toggle-lyrics-panel svg': '<path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle>',
      '#btn-open-settings svg': '<line x1="4" y1="21" x2="4" y2="14"></line><line x1="4" y1="10" x2="4" y2="3"></line><line x1="12" y1="21" x2="12" y2="12"></line><line x1="12" y1="8" x2="12" y2="3"></line><line x1="20" y1="21" x2="20" y2="16"></line><line x1="20" y1="12" x2="20" y2="3"></line><line x1="1" y1="14" x2="7" y2="14"></line><line x1="9" y1="8" x2="15" y2="8"></line><line x1="17" y1="16" x2="23" y2="16"></line>',
      '#volume-icon': '<path fill="currentColor" d="M11 3.6a1.2 1.2 0 0 0-1.25.15L5.7 7.5H3a2 2 0 0 0-2 2v5a2 2 0 0 0 2 2h2.7l4.05 3.75a1.2 1.2 0 0 0 1.95-.9V4.5a1.2 1.2 0 0 0-.7-.9z"/><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" d="M15.5 8.5a5 5 0 0 1 0 7M18.8 5.8a9.5 9.5 0 0 1 0 12.4"/>'
    },
    solar: {
      "#nav-discover svg": "<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M2.5192 7.82274C2 8.77128 2 9.91549 2 12.2039V13.725C2 17.6258 2 19.5763 3.17157 20.7881C4.34315 22 6.22876 22 10 22H14C17.7712 22 19.6569 22 20.8284 20.7881C22 19.5763 22 17.6258 22 13.725V12.2039C22 9.91549 22 8.77128 21.4808 7.82274C20.9616 6.87421 20.0131 6.28551 18.116 5.10812L16.116 3.86687C14.1106 2.62229 13.1079 2 12 2C10.8921 2 9.88939 2.62229 7.88403 3.86687L5.88403 5.10813C3.98695 6.28551 3.0384 6.87421 2.5192 7.82274ZM11.25 18C11.25 18.4142 11.5858 18.75 12 18.75C12.4142 18.75 12.75 18.4142 12.75 18V15C12.75 14.5858 12.4142 14.25 12 14.25C11.5858 14.25 11.25 14.5858 11.25 15V18Z\" clip-rule=\"evenodd\"/>",
      "#nav-library svg": "<path fill=\"currentColor\" d=\"M3 4.5C3 3.67157 3.67157 3 4.5 3H5.5C6.32843 3 7 3.67157 7 4.5V19.5C7 20.3284 6.32843 21 5.5 21H4.5C3.67157 21 3 20.3284 3 19.5V4.5Z\"/><path fill=\"currentColor\" d=\"M8.5 4.5C8.5 3.67157 9.17157 3 10 3H11C11.8284 3 12.5 3.67157 12.5 4.5V19.5C12.5 20.3284 11.8284 21 11 21H10C9.17157 21 8.5 20.3284 8.5 19.5V4.5Z\"/><path fill=\"currentColor\" d=\"M14.95 4.64L15.92 4.38C16.72 4.17 17.54 4.64 17.75 5.44L21.11 18.32C21.32 19.12 20.85 19.94 20.05 20.15L19.08 20.41C18.28 20.62 17.46 20.15 17.25 19.35L13.89 6.47C13.68 5.67 14.15 4.85 14.95 4.64Z\"/>",
      "#nav-favorites svg": "<path fill=\"currentColor\" d=\"M2 9.1371C2 14 6.01943 16.5914 8.96173 18.9109C10 19.7294 11 20.5 12 20.5C13 20.5 14 19.7294 15.0383 18.9109C17.9806 16.5914 22 14 22 9.1371C22 4.27416 16.4998 0.825464 12 5.50063C7.50016 0.825464 2 4.27416 2 9.1371Z\"/>",
      "#nav-albums svg": "<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M4.92893 19.0711C8.83418 22.9763 15.1658 22.9763 19.0711 19.0711C22.9763 15.1658 22.9763 8.83418 19.0711 4.92893C15.1658 1.02369 8.83418 1.02369 4.92893 4.92893C1.02369 8.83418 1.02369 15.1658 4.92893 19.0711ZM17.1265 6.87348C16.8336 6.58058 16.3588 6.58058 16.0659 6.87348C15.773 7.16637 15.773 7.64124 16.0659 7.93414C18.3114 10.1797 18.3114 13.8203 16.0659 16.0659C15.773 16.3588 15.773 16.8336 16.0659 17.1265C16.3588 17.4194 16.8336 17.4194 17.1265 17.1265C19.9578 14.2952 19.9578 9.70478 17.1265 6.87348ZM9.34835 9.34835C10.8128 7.88388 13.1872 7.88388 14.6517 9.34835C16.1161 10.8128 16.1161 13.1872 14.6517 14.6517C13.1872 16.1161 10.8128 16.1161 9.34835 14.6517C7.88388 13.1872 7.88388 10.8128 9.34835 9.34835ZM10.409 10.409C11.2877 9.53033 12.7123 9.53033 13.591 10.409C14.4697 11.2877 14.4697 12.7123 13.591 13.591C12.7123 14.4697 11.2877 14.4697 10.409 13.591C9.53033 12.7123 9.53033 11.2877 10.409 10.409ZM7.93414 7.93414C8.22703 7.64124 8.22703 7.16637 7.93414 6.87348C7.64124 6.58058 7.16637 6.58058 6.87348 6.87348C4.04217 9.70478 4.04217 14.2952 6.87348 17.1265C7.16637 17.4194 7.64124 17.4194 7.93414 17.1265C8.22703 16.8336 8.22703 16.3588 7.93414 16.0659C5.68862 13.8203 5.68862 10.1797 7.93414 7.93414Z\" clip-rule=\"evenodd\"/>",
      "#nav-local svg": "<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M2.06935 5.25839C2 5.62595 2 6.06722 2 6.94975V14C2 17.7712 2 19.6569 3.17157 20.8284C4.34315 22 6.22876 22 10 22H14C17.7712 22 19.6569 22 20.8284 20.8284C22 19.6569 22 17.7712 22 14V11.7979C22 9.16554 22 7.84935 21.2305 6.99383C21.1598 6.91514 21.0849 6.84024 21.0062 6.76946C20.1506 6 18.8345 6 16.2021 6H15.8284C14.6747 6 14.0979 6 13.5604 5.84678C13.2651 5.7626 12.9804 5.64471 12.7121 5.49543C12.2237 5.22367 11.8158 4.81578 11 4L10.4497 3.44975C10.1763 3.17633 10.0396 3.03961 9.89594 2.92051C9.27652 2.40704 8.51665 2.09229 7.71557 2.01738C7.52976 2 7.33642 2 6.94975 2C6.06722 2 5.62595 2 5.25839 2.06935C3.64031 2.37464 2.37464 3.64031 2.06935 5.25839ZM12.25 10C12.25 9.58579 12.5858 9.25 13 9.25H18C18.4142 9.25 18.75 9.58579 18.75 10C18.75 10.4142 18.4142 10.75 18 10.75H13C12.5858 10.75 12.25 10.4142 12.25 10Z\" clip-rule=\"evenodd\"/>",
      "#nav-history svg": "<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M5.07868 5.06897C8.87402 1.27899 15.0437 1.31929 18.8622 5.13784C22.6824 8.95803 22.7211 15.1313 18.9262 18.9263C15.1312 22.7212 8.95793 22.6825 5.13774 18.8623C2.87389 16.5984 1.93904 13.51 2.34047 10.5813C2.39672 10.1709 2.775 9.88383 3.18537 9.94008C3.59575 9.99633 3.88282 10.3746 3.82658 10.785C3.4866 13.2653 4.27782 15.8811 6.1984 17.8016C9.44288 21.0461 14.6664 21.0647 17.8655 17.8656C21.0646 14.6665 21.046 9.44298 17.8015 6.1985C14.5587 2.95568 9.33889 2.93545 6.13935 6.12963L6.88705 6.13339C7.30126 6.13547 7.63535 6.47294 7.63327 6.88715C7.63119 7.30136 7.29372 7.63545 6.87951 7.63337L4.33396 7.62058C3.92269 7.61851 3.58981 7.28562 3.58774 6.87436L3.57495 4.3288C3.57286 3.9146 3.90696 3.57713 4.32117 3.57505C4.73538 3.57296 5.07285 3.90706 5.07493 4.32127L5.07868 5.06897ZM11.9999 7.24998C12.4141 7.24998 12.7499 7.58577 12.7499 7.99998V11.6893L15.0302 13.9697C15.3231 14.2625 15.3231 14.7374 15.0302 15.0303C14.7373 15.3232 14.2624 15.3232 13.9696 15.0303L11.2499 12.3106V7.99998C11.2499 7.58577 11.5857 7.24998 11.9999 7.24998Z\" clip-rule=\"evenodd\"/>",
      "#nav-queue svg": "<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M15.75 6C15.75 6.41421 15.4142 6.75 15 6.75H3C2.58579 6.75 2.25 6.41421 2.25 6C2.25 5.58579 2.58579 5.25 3 5.25H15C15.4142 5.25 15.75 5.58579 15.75 6Z\" clip-rule=\"evenodd\"/><path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M13.75 10C13.75 10.4142 13.4142 10.75 13 10.75H3C2.58579 10.75 2.25 10.4142 2.25 10C2.25 9.58579 2.58579 9.25 3 9.25H13C13.4142 9.25 13.75 9.58579 13.75 10Z\" clip-rule=\"evenodd\"/><path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M9.75 14C9.75 14.4142 9.41421 14.75 9 14.75H3C2.58579 14.75 2.25 14.4142 2.25 14C2.25 13.5858 2.58579 13.25 3 13.25H9C9.41421 13.25 9.75 13.5858 9.75 14Z\" clip-rule=\"evenodd\"/><path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M8.75 18C8.75 18.4142 8.41421 18.75 8 18.75H3C2.58579 18.75 2.25 18.4142 2.25 18C2.25 17.5858 2.58579 17.25 3 17.25H8C8.41421 17.25 8.75 17.5858 8.75 18Z\" clip-rule=\"evenodd\"/><path fill=\"currentColor\" d=\"M17 7.25C17.4142 7.25 17.75 7.58579 17.75 8C17.75 9.79493 19.2051 11.25 21 11.25C21.4142 11.25 21.75 11.5858 21.75 12C21.75 12.4142 21.4142 12.75 21 12.75C19.7428 12.75 18.5997 12.2616 17.75 11.4641V16.5C17.75 18.2949 16.2949 19.75 14.5 19.75C12.7051 19.75 11.25 18.2949 11.25 16.5C11.25 14.7051 12.7051 13.25 14.5 13.25C15.1443 13.25 15.7449 13.4375 16.25 13.7609V8C16.25 7.58579 16.5858 7.25 17 7.25Z\"/>",
      "#nav-local svg": "<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M2.06935 5.25839C2 5.62595 2 6.06722 2 6.94975V14C2 17.7712 2 19.6569 3.17157 20.8284C4.34315 22 6.22876 22 10 22H14C17.7712 22 19.6569 22 20.8284 20.8284C22 19.6569 22 17.7712 22 14V11.7979C22 9.16554 22 7.84935 21.2305 6.99383C21.1598 6.91514 21.0849 6.84024 21.0062 6.76946C20.1506 6 18.8345 6 16.2021 6H15.8284C14.6747 6 14.0979 6 13.5604 5.84678C13.2651 5.7626 12.9804 5.64471 12.7121 5.49543C12.2237 5.22367 11.8158 4.81578 11 4L10.4497 3.44975C10.1763 3.17633 10.0396 3.03961 9.89594 2.92051C9.27652 2.40704 8.51665 2.09229 7.71557 2.01738C7.52976 2 7.33642 2 6.94975 2C6.06722 2 5.62595 2 5.25839 2.06935C3.64031 2.37464 2.37464 3.64031 2.06935 5.25839ZM12.25 10C12.25 9.58579 12.5858 9.25 13 9.25H18C18.4142 9.25 18.75 9.58579 18.75 10C18.75 10.4142 18.4142 10.75 18 10.75H13C12.5858 10.75 12.25 10.4142 12.25 10Z\" clip-rule=\"evenodd\"/>",
      "#nav-history svg": "<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M5.07868 5.06897C8.87402 1.27899 15.0437 1.31929 18.8622 5.13784C22.6824 8.95803 22.7211 15.1313 18.9262 18.9263C15.1312 22.7212 8.95793 22.6825 5.13774 18.8623C2.87389 16.5984 1.93904 13.51 2.34047 10.5813C2.39672 10.1709 2.775 9.88383 3.18537 9.94008C3.59575 9.99633 3.88282 10.3746 3.82658 10.785C3.4866 13.2653 4.27782 15.8811 6.1984 17.8016C9.44288 21.0461 14.6664 21.0647 17.8655 17.8656C21.0646 14.6665 21.046 9.44298 17.8015 6.1985C14.5587 2.95568 9.33889 2.93545 6.13935 6.12963L6.88705 6.13339C7.30126 6.13547 7.63535 6.47294 7.63327 6.88715C7.63119 7.30136 7.29372 7.63545 6.87951 7.63337L4.33396 7.62058C3.92269 7.61851 3.58981 7.28562 3.58774 6.87436L3.57495 4.3288C3.57286 3.9146 3.90696 3.57713 4.32117 3.57505C4.73538 3.57296 5.07285 3.90706 5.07493 4.32127L5.07868 5.06897ZM11.9999 7.24998C12.4141 7.24998 12.7499 7.58577 12.7499 7.99998V11.6893L15.0302 13.9697C15.3231 14.2625 15.3231 14.7374 15.0302 15.0303C14.7373 15.3232 14.2624 15.3232 13.9696 15.0303L11.2499 12.3106V7.99998C11.2499 7.58577 11.5857 7.24998 11.9999 7.24998Z\" clip-rule=\"evenodd\"/>",
      "#nav-queue svg": "<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M15.75 6C15.75 6.41421 15.4142 6.75 15 6.75H3C2.58579 6.75 2.25 6.41421 2.25 6C2.25 5.58579 2.58579 5.25 3 5.25H15C15.4142 5.25 15.75 5.58579 15.75 6Z\" clip-rule=\"evenodd\"/><path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M13.75 10C13.75 10.4142 13.4142 10.75 13 10.75H3C2.58579 10.75 2.25 10.4142 2.25 10C2.25 9.58579 2.58579 9.25 3 9.25H13C13.4142 9.25 13.75 9.58579 13.75 10Z\" clip-rule=\"evenodd\"/><path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M9.75 14C9.75 14.4142 9.41421 14.75 9 14.75H3C2.58579 14.75 2.25 14.4142 2.25 14C2.25 13.5858 2.58579 13.25 3 13.25H9C9.41421 13.25 9.75 13.5858 9.75 14Z\" clip-rule=\"evenodd\"/><path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M8.75 18C8.75 18.4142 8.41421 18.75 8 18.75H3C2.58579 18.75 2.25 18.4142 2.25 18C2.25 17.5858 2.58579 17.25 3 17.25H8C8.41421 17.25 8.75 17.5858 8.75 18Z\" clip-rule=\"evenodd\"/><path fill=\"currentColor\" d=\"M17 7.25C17.4142 7.25 17.75 7.58579 17.75 8C17.75 9.79493 19.2051 11.25 21 11.25C21.4142 11.25 21.75 11.5858 21.75 12C21.75 12.4142 21.4142 12.75 21 12.75C19.7428 12.75 18.5997 12.2616 17.75 11.4641V16.5C17.75 18.2949 16.2949 19.75 14.5 19.75C12.7051 19.75 11.25 18.2949 11.25 16.5C11.25 14.7051 12.7051 13.25 14.5 13.25C15.1443 13.25 15.7449 13.4375 16.25 13.7609V8C16.25 7.58579 16.5858 7.25 17 7.25Z\"/>",
      "#nav-settings svg": "<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M14.2788 2.15224C13.9085 2 13.439 2 12.5 2C11.561 2 11.0915 2 10.7212 2.15224C10.2274 2.35523 9.83509 2.74458 9.63056 3.23463C9.53719 3.45834 9.50065 3.7185 9.48635 4.09799C9.46534 4.65568 9.17716 5.17189 8.69017 5.45093C8.20318 5.72996 7.60864 5.71954 7.11149 5.45876C6.77318 5.2813 6.52789 5.18262 6.28599 5.15102C5.75609 5.08178 5.22018 5.22429 4.79616 5.5472C4.47814 5.78938 4.24339 6.1929 3.7739 6.99993C3.30441 7.80697 3.06967 8.21048 3.01735 8.60491C2.94758 9.1308 3.09118 9.66266 3.41655 10.0835C3.56506 10.2756 3.77377 10.437 4.0977 10.639C4.57391 10.936 4.88032 11.4419 4.88029 12C4.88026 12.5581 4.57386 13.0639 4.0977 13.3608C3.77372 13.5629 3.56497 13.7244 3.41645 13.9165C3.09108 14.3373 2.94749 14.8691 3.01725 15.395C3.06957 15.7894 3.30432 16.193 3.7738 17C4.24329 17.807 4.47804 18.2106 4.79606 18.4527C5.22008 18.7756 5.75599 18.9181 6.28589 18.8489C6.52778 18.8173 6.77305 18.7186 7.11133 18.5412C7.60852 18.2804 8.2031 18.27 8.69012 18.549C9.17714 18.8281 9.46533 19.3443 9.48635 19.9021C9.50065 20.2815 9.53719 20.5417 9.63056 20.7654C9.83509 21.2554 10.2274 21.6448 10.7212 21.8478C11.0915 22 11.561 22 12.5 22C13.439 22 13.9085 22 14.2788 21.8478C14.7726 21.6448 15.1649 21.2554 15.3694 20.7654C15.4628 20.5417 15.4994 20.2815 15.5137 19.902C15.5347 19.3443 15.8228 18.8281 16.3098 18.549C16.7968 18.2699 17.3914 18.2804 17.8886 18.5412C18.2269 18.7186 18.4721 18.8172 18.714 18.8488C19.2439 18.9181 19.7798 18.7756 20.2038 18.4527C20.5219 18.2105 20.7566 17.807 21.2261 16.9999C21.6956 16.1929 21.9303 15.7894 21.9827 15.395C22.0524 14.8691 21.9088 14.3372 21.5835 13.9164C21.4349 13.7243 21.2262 13.5628 20.9022 13.3608C20.4261 13.0639 20.1197 12.558 20.1197 11.9999C20.1197 11.4418 20.4261 10.9361 20.9022 10.6392C21.2263 10.4371 21.435 10.2757 21.5836 10.0835C21.9089 9.66273 22.0525 9.13087 21.9828 8.60497C21.9304 8.21055 21.6957 7.80703 21.2262 7C20.7567 6.19297 20.522 5.78945 20.2039 5.54727C19.7799 5.22436 19.244 5.08185 18.7141 5.15109C18.4722 5.18269 18.2269 5.28136 17.8887 5.4588C17.3915 5.71959 16.7969 5.73002 16.3099 5.45096C15.8229 5.17191 15.5347 4.65566 15.5136 4.09794C15.4993 3.71848 15.4628 3.45833 15.3694 3.23463C15.1649 2.74458 14.7726 2.35523 14.2788 2.15224ZM12.5 15C14.1695 15 15.5228 13.6569 15.5228 12C15.5228 10.3431 14.1695 9 12.5 9C10.8305 9 9.47716 10.3431 9.47716 12C9.47716 13.6569 10.8305 15 12.5 15Z\" clip-rule=\"evenodd\"/>",
      "#btn-sb-settings svg": "<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M14.2788 2.15224C13.9085 2 13.439 2 12.5 2C11.561 2 11.0915 2 10.7212 2.15224C10.2274 2.35523 9.83509 2.74458 9.63056 3.23463C9.53719 3.45834 9.50065 3.7185 9.48635 4.09799C9.46534 4.65568 9.17716 5.17189 8.69017 5.45093C8.20318 5.72996 7.60864 5.71954 7.11149 5.45876C6.77318 5.2813 6.52789 5.18262 6.28599 5.15102C5.75609 5.08178 5.22018 5.22429 4.79616 5.5472C4.47814 5.78938 4.24339 6.1929 3.7739 6.99993C3.30441 7.80697 3.06967 8.21048 3.01735 8.60491C2.94758 9.1308 3.09118 9.66266 3.41655 10.0835C3.56506 10.2756 3.77377 10.437 4.0977 10.639C4.57391 10.936 4.88032 11.4419 4.88029 12C4.88026 12.5581 4.57386 13.0639 4.0977 13.3608C3.77372 13.5629 3.56497 13.7244 3.41645 13.9165C3.09108 14.3373 2.94749 14.8691 3.01725 15.395C3.06957 15.7894 3.30432 16.193 3.7738 17C4.24329 17.807 4.47804 18.2106 4.79606 18.4527C5.22008 18.7756 5.75599 18.9181 6.28589 18.8489C6.52778 18.8173 6.77305 18.7186 7.11133 18.5412C7.60852 18.2804 8.2031 18.27 8.69012 18.549C9.17714 18.8281 9.46533 19.3443 9.48635 19.9021C9.50065 20.2815 9.53719 20.5417 9.63056 20.7654C9.83509 21.2554 10.2274 21.6448 10.7212 21.8478C11.0915 22 11.561 22 12.5 22C13.439 22 13.9085 22 14.2788 21.8478C14.7726 21.6448 15.1649 21.2554 15.3694 20.7654C15.4628 20.5417 15.4994 20.2815 15.5137 19.902C15.5347 19.3443 15.8228 18.8281 16.3098 18.549C16.7968 18.2699 17.3914 18.2804 17.8886 18.5412C18.2269 18.7186 18.4721 18.8172 18.714 18.8488C19.2439 18.9181 19.7798 18.7756 20.2038 18.4527C20.5219 18.2105 20.7566 17.807 21.2261 16.9999C21.6956 16.1929 21.9303 15.7894 21.9827 15.395C22.0524 14.8691 21.9088 14.3372 21.5835 13.9164C21.4349 13.7243 21.2262 13.5628 20.9022 13.3608C20.4261 13.0639 20.1197 12.558 20.1197 11.9999C20.1197 11.4418 20.4261 10.9361 20.9022 10.6392C21.2263 10.4371 21.435 10.2757 21.5836 10.0835C21.9089 9.66273 22.0525 9.13087 21.9828 8.60497C21.9304 8.21055 21.6957 7.80703 21.2262 7C20.7567 6.19297 20.522 5.78945 20.2039 5.54727C19.7799 5.22436 19.244 5.08185 18.7141 5.15109C18.4722 5.18269 18.2269 5.28136 17.8887 5.4588C17.3915 5.71959 16.7969 5.73002 16.3099 5.45096C15.8229 5.17191 15.5347 4.65566 15.5136 4.09794C15.4993 3.71848 15.4628 3.45833 15.3694 3.23463C15.1649 2.74458 14.7726 2.35523 14.2788 2.15224ZM12.5 15C14.1695 15 15.5228 13.6569 15.5228 12C15.5228 10.3431 14.1695 9 12.5 9C10.8305 9 9.47716 10.3431 9.47716 12C9.47716 13.6569 10.8305 15 12.5 15Z\" clip-rule=\"evenodd\"/>",
      "#btn-sb-new-playlist svg": "<path fill=\"currentColor\" d=\"M17.5 12.25C17.9142 12.25 18.25 12.5858 18.25 13V15.75H21C21.4142 15.75 21.75 16.0858 21.75 16.5C21.75 16.9142 21.4142 17.25 21 17.25H18.25V20C18.25 20.4142 17.9142 20.75 17.5 20.75C17.0858 20.75 16.75 20.4142 16.75 20V17.25H14C13.5858 17.25 13.25 16.9142 13.25 16.5C13.25 16.0858 13.5858 15.75 14 15.75H16.75V13C16.75 12.5858 17.0858 12.25 17.5 12.25Z\"/><path fill=\"currentColor\" d=\"M11 17.25C11.4142 17.25 11.75 17.5858 11.75 18C11.75 18.4142 11.4142 18.75 11 18.75H3C2.58579 18.75 2.25 18.4142 2.25 18C2.25 17.5858 2.58579 17.25 3 17.25H11Z\"/><path fill=\"currentColor\" d=\"M11 13.25C11.4142 13.25 11.75 13.5858 11.75 14C11.75 14.4142 11.4142 14.75 11 14.75H3C2.58579 14.75 2.25 14.4142 2.25 14C2.25 13.5858 2.58579 13.25 3 13.25H11Z\"/><path fill=\"currentColor\" d=\"M21 9.25C21.4142 9.25 21.75 9.58579 21.75 10C21.75 10.4142 21.4142 10.75 21 10.75H3C2.58579 10.75 2.25 10.4142 2.25 10C2.25 9.58579 2.58579 9.25 3 9.25H21Z\"/><path fill=\"currentColor\" d=\"M21 5.25C21.4142 5.25 21.75 5.58579 21.75 6C21.75 6.41421 21.4142 6.75 21 6.75H3C2.58579 6.75 2.25 6.41421 2.25 6C2.25 5.58579 2.58579 5.25 3 5.25H21Z\"/>",
      "#btn-sb-collapse svg": "<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M9.75 3L14 3C17.7712 3 19.6566 3.0003 20.8281 4.17187C21.9997 5.34345 22 7.22876 22 11L22 13C22 16.7712 21.9997 18.6566 20.8281 19.8281C19.6566 20.9997 17.7712 21 14 21L9.75 21L9.75 3ZM16.2129 15.4883C16.4824 15.8025 16.9561 15.8386 17.2705 15.5693C17.5849 15.2997 17.6211 14.8262 17.3516 14.5117L15.1992 12L17.3516 9.48828C17.621 9.17393 17.5856 8.7003 17.2715 8.43066C16.9571 8.16121 16.4835 8.1976 16.2139 8.51172L13.6416 11.5117C13.4011 11.7925 13.4011 12.2075 13.6416 12.4883L16.2129 15.4883Z\" clip-rule=\"evenodd\"/><path fill=\"currentColor\" d=\"M8.25 20.9941C5.61409 20.9665 4.14621 20.8025 3.17188 19.8281C2.0003 18.6566 2 16.7712 2 13L2 11C2 7.22876 2.0003 5.34345 3.17188 4.17187C4.14621 3.19754 5.61409 3.03347 8.25 3.00586L8.25 20.9941Z\"/>",
      "#btn-rail-expand-lib svg": "<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M9.75 3L14 3C17.7712 3 19.6566 3.0003 20.8281 4.17187C21.9997 5.34345 22 7.22876 22 11L22 13C22 16.7712 21.9997 18.6566 20.8281 19.8281C19.6566 20.9997 17.7712 21 14 21L9.75 21L9.75 3ZM13.7227 15.5693C14.037 15.8388 14.5106 15.8024 14.7803 15.4883L17.3525 12.4883C17.593 12.2075 17.593 11.7925 17.3525 11.5117L14.7813 8.51172C14.5117 8.19747 14.0381 8.1614 13.7236 8.43066C13.4093 8.70025 13.3731 9.17384 13.6426 9.48828L15.7949 12L13.6426 14.5117C13.3731 14.8261 13.4086 15.2997 13.7227 15.5693Z\" clip-rule=\"evenodd\"/><path fill=\"currentColor\" d=\"M8.25 20.9941C5.61409 20.9665 4.14621 20.8025 3.17188 19.8281C2.0003 18.6566 2 16.7712 2 13L2 11C2 7.22876 2.0003 5.34345 3.17188 4.17187C4.14621 3.19754 5.61409 3.03347 8.25 3.00586L8.25 20.9941Z\"/>",
      "#btn-sb-create-pill svg": "<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M12 22C17.5228 22 22 17.5228 22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 17.5228 6.47715 22 12 22ZM12.75 9C12.75 8.58579 12.4142 8.25 12 8.25C11.5858 8.25 11.25 8.58579 11.25 9L11.25 11.25H9C8.58579 11.25 8.25 11.5858 8.25 12C8.25 12.4142 8.58579 12.75 9 12.75H11.25V15C11.25 15.4142 11.5858 15.75 12 15.75C12.4142 15.75 12.75 15.4142 12.75 15L12.75 12.75H15C15.4142 12.75 15.75 12.4142 15.75 12C15.75 11.5858 15.4142 11.25 15 11.25H12.75V9Z\" clip-rule=\"evenodd\"/>",
      "#btn-toggle-presets-drawer svg": "<path fill=\"currentColor\" d=\"M16.959 9.75C16.5448 9.75 16.209 9.41421 16.209 9L16.209 2C16.209 1.58579 16.5448 1.25 16.959 1.25C17.3732 1.25 17.709 1.58579 17.709 2L17.709 9C17.709 9.41421 17.3732 9.75 16.959 9.75Z\"/><path fill=\"currentColor\" d=\"M7 12.5C5.34315 12.5 4 11.1569 4 9.5C4 7.84315 5.34315 6.5 7 6.5C8.65685 6.5 10 7.84315 10 9.5C10 11.1569 8.65685 12.5 7 12.5Z\"/><path fill=\"currentColor\" d=\"M17 11.5C15.3431 11.5 14 12.8431 14 14.5C14 16.1569 15.3431 17.5 17 17.5C18.6569 17.5 20 16.1569 20 14.5C20 12.8431 18.6569 11.5 17 11.5Z\"/><path fill=\"currentColor\" d=\"M6.20901 15C6.20901 14.5858 6.5448 14.25 6.95901 14.25C7.37322 14.25 7.70901 14.5858 7.70901 15V22C7.70901 22.4142 7.37322 22.75 6.95901 22.75C6.5448 22.75 6.20901 22.4142 6.20901 22V15Z\"/><path fill=\"currentColor\" d=\"M16.959 22.75C16.5448 22.75 16.209 22.4142 16.209 22V20C16.209 19.5858 16.5448 19.25 16.959 19.25C17.3732 19.25 17.709 19.5858 17.709 20V22C17.709 22.4142 17.3732 22.75 16.959 22.75Z\"/><path fill=\"currentColor\" d=\"M6.20901 2C6.20901 1.58579 6.5448 1.25 6.95901 1.25C7.37322 1.25 7.70901 1.58579 7.70901 2V4C7.70901 4.41421 7.37322 4.75 6.95901 4.75C6.5448 4.75 6.20901 4.41421 6.20901 4V2Z\"/>",
      "#btn-toggle-playlists-drawer svg": "<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M15.75 6C15.75 6.41421 15.4142 6.75 15 6.75H3C2.58579 6.75 2.25 6.41421 2.25 6C2.25 5.58579 2.58579 5.25 3 5.25H15C15.4142 5.25 15.75 5.58579 15.75 6Z\" clip-rule=\"evenodd\"/><path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M13.75 10C13.75 10.4142 13.4142 10.75 13 10.75H3C2.58579 10.75 2.25 10.4142 2.25 10C2.25 9.58579 2.58579 9.25 3 9.25H13C13.4142 9.25 13.75 9.58579 13.75 10Z\" clip-rule=\"evenodd\"/><path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M9.75 14C9.75 14.4142 9.41421 14.75 9 14.75H3C2.58579 14.75 2.25 14.4142 2.25 14C2.25 13.5858 2.58579 13.25 3 13.25H9C9.41421 13.25 9.75 13.5858 9.75 14Z\" clip-rule=\"evenodd\"/><path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M8.75 18C8.75 18.4142 8.41421 18.75 8 18.75H3C2.58579 18.75 2.25 18.4142 2.25 18C2.25 17.5858 2.58579 17.25 3 17.25H8C8.41421 17.25 8.75 17.5858 8.75 18Z\" clip-rule=\"evenodd\"/><path fill=\"currentColor\" d=\"M17 7.25C17.4142 7.25 17.75 7.58579 17.75 8C17.75 9.79493 19.2051 11.25 21 11.25C21.4142 11.25 21.75 11.5858 21.75 12C21.75 12.4142 21.4142 12.75 21 12.75C19.7428 12.75 18.5997 12.2616 17.75 11.4641V16.5C17.75 18.2949 16.2949 19.75 14.5 19.75C12.7051 19.75 11.25 18.2949 11.25 16.5C11.25 14.7051 12.7051 13.25 14.5 13.25C15.1443 13.25 15.7449 13.4375 16.25 13.7609V8C16.25 7.58579 16.5858 7.25 17 7.25Z\"/>",
      "#btn-toggle-lyrics-panel svg": "<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-width=\"1.5\"><path d=\"M10 21H14C17.7712 21 19.6569 21 20.8284 19.8284C22 18.6569 22 16.7712 22 13V11C22 7.22876 22 5.34315 20.8284 4.17157C19.6569 3 17.7712 3 14 3H10C6.22876 3 4.34315 3 3.17157 4.17157C2 5.34315 2 7.22876 2 11V13C2 16.7712 2 18.6569 3.17157 19.8284C4.34315 21 6.22876 21 10 21Z\"/><path d=\"M15 21L15 3\"/></g>",
      "#btn-toggle-queue-panel svg": "<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M15.75 6C15.75 6.41421 15.4142 6.75 15 6.75H3C2.58579 6.75 2.25 6.41421 2.25 6C2.25 5.58579 2.58579 5.25 3 5.25H15C15.4142 5.25 15.75 5.58579 15.75 6Z\" clip-rule=\"evenodd\"/><path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M13.75 10C13.75 10.4142 13.4142 10.75 13 10.75H3C2.58579 10.75 2.25 10.4142 2.25 10C2.25 9.58579 2.58579 9.25 3 9.25H13C13.4142 9.25 13.75 9.58579 13.75 10Z\" clip-rule=\"evenodd\"/><path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M9.75 14C9.75 14.4142 9.41421 14.75 9 14.75H3C2.58579 14.75 2.25 14.4142 2.25 14C2.25 13.5858 2.58579 13.25 3 13.25H9C9.41421 13.25 9.75 13.5858 9.75 14Z\" clip-rule=\"evenodd\"/><path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M8.75 18C8.75 18.4142 8.41421 18.75 8 18.75H3C2.58579 18.75 2.25 18.4142 2.25 18C2.25 17.5858 2.58579 17.25 3 17.25H8C8.41421 17.25 8.75 17.5858 8.75 18Z\" clip-rule=\"evenodd\"/><path fill=\"currentColor\" d=\"M17 7.25C17.4142 7.25 17.75 7.58579 17.75 8C17.75 9.79493 19.2051 11.25 21 11.25C21.4142 11.25 21.75 11.5858 21.75 12C21.75 12.4142 21.4142 12.75 21 12.75C19.7428 12.75 18.5997 12.2616 17.75 11.4641V16.5C17.75 18.2949 16.2949 19.75 14.5 19.75C12.7051 19.75 11.25 18.2949 11.25 16.5C11.25 14.7051 12.7051 13.25 14.5 13.25C15.1443 13.25 15.7449 13.4375 16.25 13.7609V8C16.25 7.58579 16.5858 7.25 17 7.25Z\"/>",
      "#btn-open-settings svg": "<path d=\"M9.60751 1.51737C10.3776 1.34229 11.1785 1.25 12 1.25C17.9371 1.25 22.75 6.06294 22.75 12C22.75 17.9371 17.9371 22.75 12 22.75C11.1785 22.75 10.3776 22.6577 9.60751 22.4826C9.2036 22.3908 8.95061 21.9889 9.04244 21.585C9.13427 21.1811 9.53614 20.9281 9.94005 21.02C10.6018 21.1704 11.2911 21.25 12 21.25C17.1086 21.25 21.25 17.1086 21.25 12C21.25 6.89137 17.1086 2.75 12 2.75C11.2911 2.75 10.6018 2.8296 9.94005 2.98004C9.53614 3.07187 9.13427 2.81888 9.04244 2.41497C8.95061 2.01106 9.2036 1.60919 9.60751 1.51737Z\" fill=\"currentColor\"/><path d=\"M7.31372 3.13198C7.53443 3.4825 7.42919 3.94557 7.07868 4.16627C5.90349 4.90623 4.90623 5.90349 4.16627 7.07868C3.94556 7.42919 3.4825 7.53443 3.13198 7.31372C2.78146 7.09302 2.67623 6.62995 2.89693 6.27944C3.75646 4.91436 4.91436 3.75646 6.27943 2.89693C6.62995 2.67623 7.09302 2.78146 7.31372 3.13198Z\" fill=\"currentColor\"/><path d=\"M2.98004 9.94005C3.07187 9.53614 2.81888 9.13427 2.41497 9.04244C2.01106 8.95061 1.60919 9.2036 1.51737 9.60751C1.34229 10.3776 1.25 11.1785 1.25 12C1.25 12.8215 1.34229 13.6224 1.51737 14.3925C1.60919 14.7964 2.01106 15.0494 2.41497 14.9576C2.81888 14.8657 3.07187 14.4639 2.98004 14.06C2.8296 13.3982 2.75 12.7089 2.75 12C2.75 11.2911 2.8296 10.6018 2.98004 9.94005Z\" fill=\"currentColor\"/><path d=\"M3.13198 16.6863C3.4825 16.4656 3.94557 16.5708 4.16627 16.9213C4.90623 18.0965 5.90349 19.0938 7.07868 19.8337C7.42919 20.0544 7.53443 20.5175 7.31372 20.868C7.09302 21.2185 6.62995 21.3238 6.27944 21.1031C4.91436 20.2435 3.75646 19.0856 2.89693 17.7206C2.67623 17.37 2.78146 16.907 3.13198 16.6863Z\" fill=\"currentColor\"/><path d=\"M15.4137 10.941C16.1954 11.4026 16.1954 12.5974 15.4137 13.059L10.6935 15.8458C9.93371 16.2944 9 15.7105 9 14.7868V9.21316C9 8.28947 9.93371 7.70561 10.6935 8.15419L15.4137 10.941Z\" fill=\"currentColor\"/>",
      "#btn-sb-lib-search svg": "<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M11.5 2.75C6.66751 2.75 2.75 6.66751 2.75 11.5C2.75 16.3325 6.66751 20.25 11.5 20.25C16.3325 20.25 20.25 16.3325 20.25 11.5C20.25 6.66751 16.3325 2.75 11.5 2.75ZM1.25 11.5C1.25 5.83908 5.83908 1.25 11.5 1.25C17.1609 1.25 21.75 5.83908 21.75 11.5C21.75 14.0605 20.8111 16.4017 19.2589 18.1982L22.5303 21.4697C22.8232 21.7626 22.8232 22.2374 22.5303 22.5303C22.2374 22.8232 21.7626 22.8232 21.4697 22.5303L18.1982 19.2589C16.4017 20.8111 14.0605 21.75 11.5 21.75C5.83908 21.75 1.25 17.1609 1.25 11.5Z\" clip-rule=\"evenodd\"/>",
      "#btn-sb-lib-sort svg": "<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M17 3.25C17.4142 3.25 17.75 3.58579 17.75 4V17.75L19.4 15.55C19.6485 15.2186 20.1186 15.1515 20.45 15.4C20.7814 15.6485 20.8485 16.1186 20.6 16.45L17.6 20.45C17.4063 20.7083 17.0691 20.8136 16.7628 20.7115C16.4566 20.6094 16.25 20.3228 16.25 20V4C16.25 3.58579 16.5858 3.25 17 3.25ZM7.25 6C7.25 5.58579 7.58579 5.25 8 5.25H13C13.4142 5.25 13.75 5.58579 13.75 6C13.75 6.41421 13.4142 6.75 13 6.75H8C7.58579 6.75 7.25 6.41421 7.25 6ZM5.25 11C5.25 10.5858 5.58579 10.25 6 10.25H13C13.4142 10.25 13.75 10.5858 13.75 11C13.75 11.4142 13.4142 11.75 13 11.75H6C5.58579 11.75 5.25 11.4142 5.25 11ZM3.25 16C3.25 15.5858 3.58579 15.25 4 15.25H13C13.4142 15.25 13.75 15.5858 13.75 16C13.75 16.4142 13.4142 16.75 13 16.75H4C3.58579 16.75 3.25 16.4142 3.25 16Z\" clip-rule=\"evenodd\"/>",
      "#btn-playbar-more svg": "<path fill=\"currentColor\" d=\"M7 12C7 13.1046 6.10457 14 5 14C3.89543 14 3 13.1046 3 12C3 10.8954 3.89543 10 5 10C6.10457 10 7 10.8954 7 12Z\"/><path fill=\"currentColor\" d=\"M14 12C14 13.1046 13.1046 14 12 14C10.8954 14 10 13.1046 10 12C10 10.8954 10.8954 10 12 10C13.1046 10 14 10.8954 14 12Z\"/><path fill=\"currentColor\" d=\"M21 12C21 13.1046 20.1046 14 19 14C17.8954 14 17 13.1046 17 12C17 10.8954 17.8954 10 19 10C20.1046 10 21 10.8954 21 12Z\"/>",
      "#btn-playbar-share svg": "<path fill=\"currentColor\" d=\"M17 2.25C18.7949 2.25 20.25 3.70507 20.25 5.5C20.25 7.29493 18.7949 8.75 17 8.75C16.1304 8.75 15.343 8.40587 14.7598 7.84961C13.1933 8.8679 11.6271 9.88698 10.0605 10.9053C10.1829 11.2474 10.25 11.6158 10.25 12C10.25 12.3843 10.182 12.7525 10.0596 13.0947C11.6262 14.1131 13.1931 15.1311 14.7598 16.1494C15.343 15.5934 16.1306 15.25 17 15.25C18.7949 15.25 20.25 16.7051 20.25 18.5C20.25 20.2949 18.7949 21.75 17 21.75C15.2051 21.75 13.75 20.2949 13.75 18.5C13.75 18.1158 13.8171 17.7474 13.9395 17.4053C12.3728 16.387 10.8059 15.3688 9.23926 14.3506C8.65611 14.9063 7.86912 15.25 7 15.25C5.20507 15.25 3.75 13.7949 3.75 12C3.75 10.2051 5.20507 8.75 7 8.75C7.86887 8.75 8.65616 9.09301 9.23926 9.64844C10.8059 8.63012 12.3728 7.61206 13.9395 6.59375C13.8173 6.25189 13.75 5.88385 13.75 5.5C13.75 3.70507 15.2051 2.25 17 2.25Z\"/>",
      "#btn-edit-current-track svg": "<path fill=\"currentColor\" d=\"M21.1938 2.80624C22.2687 3.88124 22.2687 5.62415 21.1938 6.69914L20.6982 7.19469C20.5539 7.16345 20.3722 7.11589 20.1651 7.04404C19.6108 6.85172 18.8823 6.48827 18.197 5.803C17.5117 5.11774 17.1483 4.38923 16.956 3.8349C16.8841 3.62781 16.8366 3.44609 16.8053 3.30179L17.3009 2.80624C18.3759 1.73125 20.1188 1.73125 21.1938 2.80624Z\"/><path fill=\"currentColor\" d=\"M14.5801 13.3128C14.1761 13.7168 13.9741 13.9188 13.7513 14.0926C13.4886 14.2975 13.2043 14.4732 12.9035 14.6166C12.6485 14.7381 12.3775 14.8284 11.8354 15.0091L8.97709 15.9619C8.71035 16.0508 8.41626 15.9814 8.21744 15.7826C8.01862 15.5837 7.9492 15.2897 8.03811 15.0229L8.99089 12.1646C9.17157 11.6225 9.26191 11.3515 9.38344 11.0965C9.52679 10.7957 9.70249 10.5114 9.90743 10.2487C10.0812 10.0259 10.2832 9.82394 10.6872 9.41993L15.6033 4.50385C15.867 5.19804 16.3293 6.05663 17.1363 6.86366C17.9434 7.67069 18.802 8.13296 19.4962 8.39674L14.5801 13.3128Z\"/><path fill=\"currentColor\" d=\"M20.5355 20.5355C22 19.0711 22 16.714 22 12C22 10.4517 22 9.15774 21.9481 8.0661L15.586 14.4283C15.2347 14.7797 14.9708 15.0437 14.6738 15.2753C14.3252 15.5473 13.948 15.7804 13.5488 15.9706C13.2088 16.1327 12.8546 16.2506 12.3833 16.4076L9.45143 17.3849C8.64568 17.6535 7.75734 17.4438 7.15678 16.8432C6.55621 16.2427 6.34651 15.3543 6.61509 14.5486L7.59235 11.6167C7.74936 11.1454 7.86732 10.7912 8.02935 10.4512C8.21958 10.052 8.45272 9.6748 8.72466 9.32615C8.9563 9.02918 9.22032 8.76528 9.57173 8.41404L15.9339 2.05188C14.8423 2 13.5483 2 12 2C7.28595 2 4.92893 2 3.46447 3.46447C2 4.92893 2 7.28595 2 12C2 16.714 2 19.0711 3.46447 20.5355C4.92893 22 7.28595 22 12 22C16.714 22 19.0711 22 20.5355 20.5355Z\"/>",
      "#btn-close-right-panel svg": "<path fill=\"currentColor\" d=\"M18.4765 4.46967C18.7694 4.17683 19.2442 4.1768 19.5371 4.46967C19.8299 4.76255 19.8299 5.23734 19.5371 5.53022L13.0634 12.0029L19.5302 18.4697C19.823 18.7626 19.8231 19.2374 19.5302 19.5302C19.2374 19.8231 18.7626 19.823 18.4697 19.5302L12.0029 13.0634L5.53705 19.5302C5.24417 19.823 4.76938 19.823 4.47651 19.5302C4.18363 19.2373 4.18367 18.7626 4.47651 18.4697L10.9423 12.0029L4.46967 5.53022C4.17678 5.23732 4.17678 4.76256 4.46967 4.46967C4.76256 4.17678 5.23732 4.17678 5.53022 4.46967L12.0029 10.9423L18.4765 4.46967Z\"/>",
      "#btn-mini-player svg": "<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M9.94358 2.25H14.0564C15.8942 2.24998 17.3498 2.24997 18.489 2.40314C19.6614 2.56076 20.6104 2.89288 21.3588 3.64124C22.1071 4.38961 22.4392 5.33856 22.5969 6.51098C22.75 7.65019 22.75 9.10583 22.75 10.9436V11C22.75 11.4142 22.4142 11.75 22 11.75C21.5858 11.75 21.25 11.4142 21.25 11C21.25 9.09318 21.2484 7.73851 21.1102 6.71085C20.975 5.70476 20.7213 5.12511 20.2981 4.7019C19.8749 4.27869 19.2952 4.02502 18.2892 3.88976C17.2615 3.75159 15.9068 3.75 14 3.75H10C8.09318 3.75 6.73851 3.75159 5.71085 3.88976C4.70476 4.02502 4.12511 4.27869 3.7019 4.7019C3.27869 5.12511 3.02502 5.70476 2.88976 6.71085C2.75159 7.73851 2.75 9.09318 2.75 11V13C2.75 14.9068 2.75159 16.2615 2.88976 17.2892C3.02502 18.2952 3.27869 18.8749 3.7019 19.2981C4.12511 19.7213 4.70476 19.975 5.71085 20.1102C6.73851 20.2484 8.09318 20.25 10 20.25H11C11.4142 20.25 11.75 20.5858 11.75 21C11.75 21.4142 11.4142 21.75 11 21.75H9.94359C8.10583 21.75 6.65019 21.75 5.51098 21.5969C4.33856 21.4392 3.38961 21.1071 2.64124 20.3588C1.89288 19.6104 1.56076 18.6614 1.40314 17.489C1.24997 16.3498 1.24998 14.8942 1.25 13.0564V10.9436C1.24998 9.10582 1.24997 7.65019 1.40314 6.51098C1.56076 5.33856 1.89288 4.38961 2.64124 3.64124C3.38961 2.89288 4.33856 2.56076 5.51098 2.40314C6.65019 2.24997 8.10582 2.24998 9.94358 2.25ZM16.948 12.25H18.052C18.9505 12.25 19.6997 12.2499 20.2945 12.3299C20.9223 12.4143 21.4891 12.6 21.9445 13.0555C22.4 13.5109 22.5857 14.0777 22.6701 14.7055C22.7501 15.3003 22.75 16.0495 22.75 16.948V17.052C22.75 17.9505 22.7501 18.6997 22.6701 19.2945C22.5857 19.9223 22.4 20.4891 21.9445 20.9445C21.4891 21.4 20.9223 21.5857 20.2945 21.6701C19.6997 21.7501 18.9505 21.75 18.052 21.75H16.948C16.0495 21.75 15.3003 21.7501 14.7055 21.6701C14.0777 21.5857 13.5109 21.4 13.0555 20.9445C12.6 20.4891 12.4143 19.9223 12.3299 19.2945C12.2499 18.6997 12.25 17.9505 12.25 17.052V16.948C12.25 16.0495 12.2499 15.3003 12.3299 14.7055C12.4143 14.0777 12.6 13.5109 13.0555 13.0555C13.5109 12.6 14.0777 12.4143 14.7055 12.3299C15.3003 12.2499 16.0495 12.25 16.948 12.25ZM14.9054 13.8165C14.4439 13.8786 14.2464 13.9858 14.1161 14.1161C13.9858 14.2464 13.8786 14.4439 13.8165 14.9054C13.7516 15.3884 13.75 16.036 13.75 17C13.75 17.964 13.7516 18.6116 13.8165 19.0946C13.8786 19.5561 13.9858 19.7536 14.1161 19.8839C14.2464 20.0142 14.4439 20.1214 14.9054 20.1835C15.3884 20.2484 16.036 20.25 17 20.25H18C18.964 20.25 19.6116 20.2484 20.0946 20.1835C20.5561 20.1214 20.7536 20.0142 20.8839 19.8839C21.0142 19.7536 21.1214 19.5561 21.1835 19.0946C21.2484 18.6116 21.25 17.964 21.25 17C21.25 16.036 21.2484 15.3884 21.1835 14.9054C21.1214 14.4439 21.0142 14.2464 20.8839 14.1161C20.7536 13.9858 20.5561 13.8786 20.0946 13.8165C19.6116 13.7516 18.964 13.75 18 13.75H17C16.036 13.75 15.3884 13.7516 14.9054 13.8165Z\" clip-rule=\"evenodd\"/>",
      "#btn-minimize svg": "<path fill=\"currentColor\" d=\"M4 12.75C3.58579 12.75 3.25 12.4142 3.25 12C3.25 11.5858 3.58579 11.25 4 11.25L20 11.25C20.4142 11.25 20.75 11.5858 20.75 12C20.75 12.4142 20.4142 12.75 20 12.75L4 12.75Z\"/>",
      "#btn-maximize svg": "<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M11.9426 1.25H12.0574C14.3658 1.24999 16.1748 1.24998 17.5863 1.43975C19.031 1.63399 20.1711 2.03933 21.0659 2.93414C21.9607 3.82895 22.366 4.96897 22.5603 6.41371C22.75 7.82519 22.75 9.63423 22.75 11.9426V12.0574C22.75 14.3658 22.75 16.1748 22.5603 17.5863C22.366 19.031 21.9607 20.1711 21.0659 21.0659C20.1711 21.9607 19.031 22.366 17.5863 22.5603C16.1748 22.75 14.3658 22.75 12.0574 22.75H11.9426C9.63423 22.75 7.82519 22.75 6.41371 22.5603C4.96897 22.366 3.82895 21.9607 2.93414 21.0659C2.03933 20.1711 1.63399 19.031 1.43975 17.5863C1.24998 16.1748 1.24999 14.3658 1.25 12.0574V11.9426C1.24999 9.63423 1.24998 7.82519 1.43975 6.41371C1.63399 4.96897 2.03933 3.82895 2.93414 2.93414C3.82895 2.03933 4.96897 1.63399 6.41371 1.43975C7.82519 1.24998 9.63423 1.24999 11.9426 1.25ZM6.61358 2.92637C5.33517 3.09825 4.56445 3.42514 3.9948 3.9948C3.42514 4.56445 3.09825 5.33517 2.92637 6.61358C2.75159 7.91356 2.75 9.62177 2.75 12C2.75 14.3782 2.75159 16.0864 2.92637 17.3864C3.09825 18.6648 3.42514 19.4355 3.9948 20.0052C4.56445 20.5749 5.33517 20.9018 6.61358 21.0736C7.91356 21.2484 9.62177 21.25 12 21.25C14.3782 21.25 16.0864 21.2484 17.3864 21.0736C18.6648 20.9018 19.4355 20.5749 20.0052 20.0052C20.5749 19.4355 20.9018 18.6648 21.0736 17.3864C21.2484 16.0864 21.25 14.3782 21.25 12C21.25 9.62177 21.2484 7.91356 21.0736 6.61358C20.9018 5.33517 20.5749 4.56445 20.0052 3.9948C19.4355 3.42514 18.6648 3.09825 17.3864 2.92637C16.0864 2.75159 14.3782 2.75 12 2.75C9.62177 2.75 7.91356 2.75159 6.61358 2.92637Z\" clip-rule=\"evenodd\"/>",
      "#btn-close svg": "<path fill=\"currentColor\" d=\"M18.4765 4.46967C18.7694 4.17683 19.2442 4.1768 19.5371 4.46967C19.8299 4.76255 19.8299 5.23734 19.5371 5.53022L13.0634 12.0029L19.5302 18.4697C19.823 18.7626 19.8231 19.2374 19.5302 19.5302C19.2374 19.8231 18.7626 19.823 18.4697 19.5302L12.0029 13.0634L5.53705 19.5302C5.24417 19.823 4.76938 19.823 4.47651 19.5302C4.18363 19.2373 4.18367 18.7626 4.47651 18.4697L10.9423 12.0029L4.46967 5.53022C4.17678 5.23732 4.17678 4.76256 4.46967 4.46967C4.76256 4.17678 5.23732 4.17678 5.53022 4.46967L12.0029 10.9423L18.4765 4.46967Z\"/>",
      "#volume-icon": "<path fill=\"currentColor\" d=\"M9.64844 6.19164C11.9868 4.54764 13.1563 3.72547 14.1377 4.08227C14.3259 4.15074 14.5082 4.2504 14.6709 4.37231C15.5192 5.00819 15.584 6.48716 15.7129 9.44555C15.7606 10.541 15.793 11.4787 15.793 12.0002C15.793 12.5218 15.7606 13.4594 15.7129 14.5549C15.584 17.5133 15.5192 18.9923 14.6709 19.6282C14.5082 19.7501 14.3259 19.8497 14.1377 19.9182C13.1563 20.275 11.9868 19.4528 9.64844 17.8088C9.05567 17.3921 8.75916 17.1838 8.42871 17.0627C8.36014 17.0376 8.29091 17.0146 8.2207 16.9954C7.88238 16.9025 7.52711 16.9026 6.81738 16.9026C4.83047 16.9026 3.83649 16.9029 3.08398 16.2678C2.94663 16.1519 2.78259 15.9801 2.6709 15.8362C2.05918 15.0477 2.04026 14.1264 2.00293 12.2844C2.00097 12.1878 2 12.0929 2 12.0002C2 11.9076 2.00097 11.8127 2.00293 11.7161C2.04026 9.87406 2.05918 8.95276 2.6709 8.1643C2.78259 8.02038 2.94663 7.84862 3.08398 7.73266C3.83649 7.09753 4.83047 7.09789 6.81738 7.09789C7.52711 7.09789 7.88238 7.098 8.2207 7.00512C8.29091 6.98584 8.36014 6.96285 8.42871 6.93774C8.75916 6.81667 9.05567 6.6084 9.64844 6.19164Z\"/><path fill=\"currentColor\" d=\"M19.2744 5.42406C19.5925 5.15898 20.0658 5.2018 20.3311 5.51977L19.8369 5.93188C20.3264 5.524 20.332 5.52077 20.332 5.52074L20.3369 5.5266C20.339 5.52917 20.341 5.53294 20.3438 5.53637C20.3494 5.54342 20.357 5.55207 20.3652 5.56274C20.3819 5.58427 20.4037 5.61322 20.4297 5.64965C20.4819 5.72277 20.5519 5.82636 20.6328 5.96117C20.7947 6.23097 21.0014 6.62684 21.2051 7.15649C21.6132 8.21784 22.0049 9.80904 22.0049 12.0002C22.0049 14.1914 21.6132 15.7826 21.2051 16.844C21.0014 17.3736 20.7947 17.7695 20.6328 18.0393C20.5519 18.1741 20.4819 18.2777 20.4297 18.3508C20.4037 18.3873 20.3819 18.4162 20.3652 18.4377C20.357 18.4484 20.3494 18.457 20.3438 18.4641C20.341 18.4675 20.339 18.4713 20.3369 18.4739L20.332 18.4788C20.3308 18.4779 20.3046 18.4584 19.7549 18.0002L20.3311 18.4807C20.0659 18.7987 19.5926 18.8415 19.2744 18.5764C18.9762 18.3277 18.9201 17.8963 19.1328 17.5813L19.1748 17.5256L19.1758 17.5237L19.1777 17.5217L19.1787 17.5198C19.1841 17.5128 19.1944 17.4991 19.209 17.4788C19.2387 17.4371 19.2861 17.3671 19.3457 17.2678C19.4651 17.0689 19.6335 16.7511 19.8047 16.3059C20.1465 15.4173 20.5049 14.0086 20.5049 12.0002C20.5049 9.99187 20.1465 8.58319 19.8047 7.69457C19.6335 7.2494 19.4651 6.93158 19.3457 6.73266C19.2861 6.6334 19.2387 6.56336 19.209 6.52172L19.1787 6.48071L19.1328 6.41918C18.9201 6.10411 18.9762 5.67273 19.2744 5.42406Z\"/><path fill=\"currentColor\" d=\"M17.7568 8.41625C18.0897 8.21905 18.5103 8.34655 18.6953 8.70141V8.70336L18.6963 8.70434L18.6982 8.70727L18.7012 8.7141L18.71 8.73266C18.7166 8.74638 18.725 8.7635 18.7344 8.78442C18.7532 8.8266 18.7776 8.88418 18.8047 8.95629C18.8588 9.10056 18.9254 9.30584 18.9902 9.57543C19.1201 10.1156 19.2412 10.9122 19.2412 12.0002C19.2412 13.0886 19.1201 13.8858 18.9902 14.426C18.9254 14.6958 18.8588 14.9009 18.8047 15.0452C18.7777 15.1172 18.7532 15.1739 18.7344 15.2161C18.725 15.2371 18.7166 15.255 18.71 15.2688L18.7012 15.2864L18.6982 15.2932L18.6963 15.2961L18.6953 15.2981C18.6924 15.2966 18.6521 15.2736 18.0918 14.9416L18.6953 15.2981C18.5103 15.6531 18.0898 15.7824 17.7568 15.5852C17.4268 15.3896 17.3062 14.9475 17.4844 14.594L17.4893 14.5842C17.4955 14.5701 17.5075 14.5419 17.5234 14.4993C17.5555 14.4137 17.6042 14.2689 17.6543 14.0608C17.7543 13.645 17.8623 12.9707 17.8623 12.0002C17.8623 11.0302 17.7542 10.3565 17.6543 9.94067C17.6042 9.73252 17.5555 9.5877 17.5234 9.50219C17.5074 9.45954 17.4956 9.43138 17.4893 9.41723L17.4844 9.40746C17.3062 9.05402 17.4269 8.61191 17.7568 8.41625Z\"/>"
    }
  };

  var PROTECTED_SOLAR_ICON_SELECTORS = new Set([
    '#nav-queue svg',
    '#btn-toggle-presets-drawer svg',
    '#btn-sb-presets svg',
    '#btn-toggle-playlists-drawer svg',
    '#btn-toggle-queue-panel svg',
    '#btn-open-settings svg',
    '#btn-play-pause svg',
    '#btn-tvk-play svg',
    '#btn-mini-play svg',
    '#btn-mini-pin svg',
    '#btn-mini-expand svg',
    '#play-icon',
    '#tvk-play-icon',
    '.play-morph-svg'
  ]);

  var MATERIAL_SYMBOL_NAMES = {
    '#nav-library svg': 'library_music',
    '#nav-favorites svg': 'favorite',
    '#nav-albums svg': 'album',
    '#nav-local svg': 'folder',
    '#nav-history svg': 'history',
    '#nav-settings svg': 'settings',
    '#btn-sb-settings svg': 'settings',
    '#btn-sb-new-playlist svg': 'playlist_add',
    '#btn-sb-collapse svg': 'dock_to_left',
    '#btn-rail-expand-lib svg': 'dock_to_right',
    '#btn-sb-create-pill svg': 'add',
    '#btn-toggle-lyrics-panel svg': 'dock_to_left',
    '#btn-sb-lib-search svg': 'search',
    '#btn-sb-lib-sort svg': 'sort',
    '#btn-playbar-more svg': 'more_horiz',
    '#btn-playbar-share svg': 'share',
    '#btn-edit-current-track svg': 'edit',
    '#btn-close-right-panel svg': 'close',
    '#btn-mini-player svg': 'picture_in_picture_alt',
    '#btn-minimize svg': 'minimize',
    '#btn-maximize svg': 'crop_square',
    '#btn-close svg': 'close'
  };

  function applyIconPack(pack) {
    const validPacks = ['solar', 'material', 'material-rounded', 'material-filled', 'material-sharp', 'sf', 'lucide'];
    if (!validPacks.includes(pack)) pack = 'solar';
    document.body.setAttribute('data-icon-pack', pack);

    let msLink = document.getElementById('google-fonts-material-symbols');
    if (!msLink) {
      msLink = document.createElement('link');
      msLink.id = 'google-fonts-material-symbols';
      msLink.rel = 'stylesheet';
      msLink.href = 'https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200&family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200&family=Material+Symbols+Sharp:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200&display=swap';
      document.head.appendChild(msLink);
    }

    const msFont = pack === 'material-sharp' ? "'Material Symbols Sharp'" : (pack === 'material' ? "'Material Symbols Outlined'" : "'Material Symbols Rounded'");
    const msFill = (pack === 'material-filled' || localStorage.getItem('riff_icon_fill') === '1') ? '1' : '0';
    document.body.setAttribute('data-icon-fill', msFill);
    const msWght = localStorage.getItem('riff_icon_wght') || '400';
    const svgStrokeW = ((parseInt(msWght, 10) / 400) * 2).toFixed(2) + 'px';
    const svgLinejoin = pack === 'material-sharp' ? 'miter' : 'round';
    const svgLinecap = pack === 'material-sharp' ? 'butt' : 'round';

    document.documentElement.style.setProperty('--ms-icon-font', msFont);
    document.documentElement.style.setProperty('--ms-icon-fill', msFill);
    document.documentElement.style.setProperty('--ms-icon-wght', msWght);
    document.documentElement.style.setProperty('--svg-stroke-w', svgStrokeW);
    document.documentElement.style.setProperty('--svg-linejoin', svgLinejoin);
    document.documentElement.style.setProperty('--svg-linecap', svgLinecap);

    const allSelectors = new Set([
      ...Object.keys(ICON_PACKS.sf),
      ...Object.keys(ICON_PACKS.lucide),
      ...Object.keys(ICON_PACKS.solar)
    ]);

    allSelectors.forEach(sel => {
      if (PROTECTED_SOLAR_ICON_SELECTORS.has(sel)) return;
      const elSvg = document.querySelector(sel);
      if (!elSvg) return;
      if (!elSvg.dataset.origSvg) {
        elSvg.dataset.origSvg = elSvg.innerHTML;
      }
      if (pack.startsWith('material')) {
        elSvg.innerHTML = elSvg.dataset.origSvg;
      } else {
        const packDef = ICON_PACKS[pack];
        if (packDef && packDef[sel]) {
          elSvg.innerHTML = packDef[sel];
        }
      }
    });

    document.querySelectorAll('#sidebar .nav-indicator').forEach(ind => {
      Array.from(ind.children).forEach(child => {
        if (!child.matches('svg, .nav-badge, img, .ms-injected-icon, [class*="material-symbols-"]')) {
          child.remove();
        }
      });
      const svgs = ind.querySelectorAll('svg');
      for (let i = 1; i < svgs.length; i++) {
        svgs[i].remove();
      }
    });
    document.querySelectorAll('#sidebar .nav-item').forEach(item => {
      Array.from(item.children).forEach(child => {
        if (!child.matches('.nav-indicator, .nav-item-label, .sb-home-banner-content, .sb-home-banner-fx')) {
          child.remove();
        }
      });
    });

    const isMaterialSymbol = pack.startsWith('material');
    const msClass = pack === 'material-sharp' ? 'material-symbols-sharp' : (pack === 'material' ? 'material-symbols-outlined' : 'material-symbols-rounded');

    if (isMaterialSymbol) {
      Object.entries(MATERIAL_SYMBOL_NAMES).forEach(([sel, ligature]) => {
        if (PROTECTED_SOLAR_ICON_SELECTORS.has(sel)) return;
        const svg = document.querySelector(sel);
        if (!svg) return;
        svg.style.setProperty('display', 'none', 'important');
        let msSpan = svg.parentElement ? svg.parentElement.querySelector(':scope > .ms-injected-icon') : null;
        if (!msSpan) {
          msSpan = document.createElement('span');
          svg.insertAdjacentElement('afterend', msSpan);
        }
        msSpan.className = `ms-injected-icon ${msClass}${msFill === '1' ? ' filled' : ''}`;
        msSpan.textContent = ligature;
        msSpan.style.cssText = `font-family: var(--ms-icon-font) !important; font-variation-settings: 'FILL' ${msFill}, 'wght' ${msWght}, 'GRAD' 0, 'opsz' 24 !important; font-size: 22px; line-height: 1; display: inline-flex; align-items: center; justify-content: center; user-select: none;`;
      });

      document.querySelectorAll('.material-symbols-outlined:not(.ms-injected-icon), .material-symbols-rounded:not(.ms-injected-icon), .material-symbols-sharp:not(.ms-injected-icon)').forEach(el => {
        el.classList.remove('material-symbols-outlined', 'material-symbols-rounded', 'material-symbols-sharp');
        el.classList.add(msClass);
        el.classList.toggle('filled', msFill === '1');
        el.style.setProperty('font-variation-settings', `'FILL' ${msFill}, 'wght' ${msWght}, 'GRAD' 0, 'opsz' 24`, 'important');
      });
    } else {
      document.querySelectorAll('.ms-injected-icon').forEach(span => span.remove());
      Object.keys(MATERIAL_SYMBOL_NAMES).forEach(sel => {
        const svg = document.querySelector(sel);
        if (svg) {
          svg.style.removeProperty('display');
        }
      });
    }

    const packLabels = {
      solar: 'Solar Linear (Default)',
      material: 'Material Outlined',
      'material-rounded': 'Material Symbols Rounded',
      'material-filled': 'Material Symbols Filled',
      'material-sharp': 'Material Symbols Sharp',
      sf: 'iOS / SF Symbols',
      lucide: 'Lucide Crisp'
    };
    const labelEl = document.getElementById('icon-pack-label');
    if (labelEl) labelEl.textContent = packLabels[pack] || packLabels.solar;

    const menu = document.getElementById('icon-pack-menu');
    if (menu) {
      menu.querySelectorAll('.m3-dropdown-option').forEach(opt => {
        opt.classList.toggle('selected', opt.dataset.value === pack);
      });
    }

    const sliderRoundness = document.getElementById('slider-icon-roundness');
    const valRoundness = document.getElementById('val-icon-roundness');
    if (sliderRoundness) {
      const roundVal = pack === 'material-sharp' ? 0 : (pack === 'material' ? 1 : 2);
      sliderRoundness.value = roundVal;
      if (valRoundness) {
        valRoundness.textContent = roundVal === 0 ? 'Sharp' : (roundVal === 1 ? 'Outlined' : 'Rounded');
      }
    }

    const sliderWeight = document.getElementById('slider-icon-weight');
    const valWeight = document.getElementById('val-icon-weight');
    if (sliderWeight) {
      sliderWeight.value = msWght;
      if (valWeight) {
        valWeight.textContent = msWght;
      }
    }

    const btnFilled = document.getElementById('btn-icon-filled');
    if (btnFilled) {
      btnFilled.classList.toggle('active', msFill === '1');
    }

    if (typeof deduplicateSidebarNavIcons === 'function') {
      deduplicateSidebarNavIcons();
    }
    applyPlaybarHardcodedIcons();
  }

  try {
    const rawSolarCustom = localStorage.getItem('riff_solar_customizations');
    if (rawSolarCustom) {
      const parsedSolarCustom = JSON.parse(rawSolarCustom);
      if (parsedSolarCustom && typeof parsedSolarCustom === 'object' && parsedSolarCustom['#btn-open-settings svg'] && parsedSolarCustom['#btn-open-settings svg'].iconName === 'tuning-2-bold') {
        delete parsedSolarCustom['#btn-open-settings svg'];
        localStorage.setItem('riff_solar_customizations', JSON.stringify(parsedSolarCustom));
        const audioBtnSvg = document.querySelector('#btn-open-settings svg');
        if (audioBtnSvg && ICON_PACKS.solar && ICON_PACKS.solar['#btn-open-settings svg']) {
          audioBtnSvg.innerHTML = ICON_PACKS.solar['#btn-open-settings svg'];
        }
      }
    }
  } catch (_) {}

  localStorage.setItem('riff_icon_pack', 'solar');
  applyIconPack('solar');
  applyPlaybarHardcodedIcons();

  function applySearchPos(pos) {
    if (!['left', 'middle', 'right'].includes(pos)) pos = 'middle';
    const topNav = document.querySelector('.top-nav');
    if (topNav) {
      topNav.classList.remove('search-pos-left', 'search-pos-middle', 'search-pos-right');
      topNav.classList.add(`search-pos-${pos}`);
    }
    const select = document.getElementById('select-search-pos');
    if (select) select.value = pos;
    const label = document.getElementById('search-pos-label');
    if (label) label.textContent = pos.charAt(0).toUpperCase() + pos.slice(1);
    const menu = document.getElementById('search-pos-menu');
    if (menu) {
      menu.querySelectorAll('.m3-dropdown-option').forEach(opt => {
        opt.classList.toggle('selected', opt.dataset.value === pos);
      });
    }
  }

  var savedSearchPos = localStorage.getItem('riff_search_pos') || 'middle';
  applySearchPos(savedSearchPos);

  var searchPosDropdown = document.getElementById('search-pos-dropdown');
  var searchPosTrigger = document.getElementById('search-pos-trigger');
  var searchPosMenu = document.getElementById('search-pos-menu');
  if (searchPosDropdown && searchPosTrigger && searchPosMenu) {
    searchPosTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      searchPosDropdown.classList.toggle('open');
    });

    searchPosMenu.querySelectorAll('.m3-dropdown-option').forEach(opt => {
      opt.addEventListener('click', (e) => {
        e.stopPropagation();
        const val = opt.dataset.value;
        localStorage.setItem('riff_search_pos', val);
        applySearchPos(val);
        searchPosDropdown.classList.remove('open');
      });
    });

    document.addEventListener('click', () => {
      searchPosDropdown.classList.remove('open');
    });
  }

  function getLocalViewMode() {
    return localStorage.getItem('riff_local_view_mode') === 'aimp' ? 'aimp' : 'riff';
  }
  window.getLocalViewMode = getLocalViewMode;

  function applyLocalViewMode(mode, rerenderLocal = true) {
    const normalized = mode === 'aimp' ? 'aimp' : 'riff';
    localStorage.setItem('riff_local_view_mode', normalized);
    const labelEl = document.getElementById('local-view-mode-label');
    if (labelEl) labelEl.textContent = normalized === 'aimp' ? 'AIMP' : 'Riff';
    const menuEl = document.getElementById('local-view-mode-menu');
    if (menuEl) {
      menuEl.querySelectorAll('.m3-dropdown-option').forEach(opt => {
        opt.classList.toggle('selected', opt.dataset.value === normalized);
      });
    }
    const viewLocalEl = document.getElementById('view-local');
    if (viewLocalEl) {
      viewLocalEl.classList.toggle('aimp-local-mode', normalized === 'aimp');
    }
    if (rerenderLocal && typeof window.renderLocalFiles === 'function') {
      window.renderLocalFiles(false);
    }
  }
  window.applyLocalViewMode = applyLocalViewMode;

  applyLocalViewMode(getLocalViewMode(), false);

  var localViewModeDropdown = document.getElementById('local-view-mode-dropdown');
  var localViewModeTrigger = document.getElementById('local-view-mode-trigger');
  var localViewModeMenu = document.getElementById('local-view-mode-menu');
  if (localViewModeDropdown && localViewModeTrigger && localViewModeMenu) {
    localViewModeTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      localViewModeDropdown.classList.toggle('open');
    });

    localViewModeMenu.querySelectorAll('.m3-dropdown-option').forEach(opt => {
      opt.addEventListener('click', (e) => {
        e.stopPropagation();
        const val = opt.dataset.value === 'aimp' ? 'aimp' : 'riff';
        applyLocalViewMode(val, true);
        localViewModeDropdown.classList.remove('open');
      });
    });

    document.addEventListener('click', () => {
      localViewModeDropdown.classList.remove('open');
    });
  }

  var navResizeTimer = null;
  window.addEventListener('resize', () => {
    document.body.classList.add('is-window-resizing');
    clearTimeout(navResizeTimer);
    navResizeTimer = setTimeout(() => {
      document.body.classList.remove('is-window-resizing');
      updateEngineWidthVar();
    }, 120);
  });

  setTimeout(() => {
    updateEngineWidthVar();
    document.body.classList.remove('no-nav-transition');
  }, 50);

  if (el.sliderCornerRadius) {
    el.sliderCornerRadius.addEventListener('input', (e) => {
      const val = parseInt(e.target.value, 10);
      if (el.valCornerRadius) el.valCornerRadius.textContent = val === 16 ? 'Default' : `${val}px`;
      document.documentElement.style.setProperty('--md-shape-corner-l', `${val}px`);
      document.documentElement.style.setProperty('--md-shape-corner-m', `${Math.max(0, val - 4)}px`);
      localStorage.setItem('riff_corner_radius', val.toString());
    });
  }

  if (el.sliderUiAlpha) {
    el.sliderUiAlpha.addEventListener('input', (e) => {
      const val = Math.max(20, Math.min(100, parseInt(e.target.value, 10) || 100));
      if (el.valUiAlpha) el.valUiAlpha.textContent = `${val}%`;
      document.documentElement.style.setProperty('--ui-alpha', `${val}%`);
      document.body.classList.toggle('ui-translucent', val < 100);
      localStorage.setItem('riff_ui_alpha', val.toString());
      refreshCachedThemeColors();
    });
  }

  if (el.btnResetUiAlpha) {
    el.btnResetUiAlpha.addEventListener('click', () => {
      const val = 100;
      if (el.sliderUiAlpha) el.sliderUiAlpha.value = val;
      if (el.valUiAlpha) el.valUiAlpha.textContent = `${val}%`;
      document.documentElement.style.setProperty('--ui-alpha', `${val}%`);
      document.body.classList.remove('ui-translucent');
      localStorage.setItem('riff_ui_alpha', val.toString());
      refreshCachedThemeColors();
    });
  }

  if (el.sliderPanelBlur) {
    el.sliderPanelBlur.addEventListener('input', (e) => {
      const val = Math.max(0, Math.min(48, parseInt(e.target.value, 10) || 0));
      document.documentElement.style.setProperty('--panel-blur', `${val}px`);
      document.body.style.setProperty('--panel-blur', `${val}px`);
      document.body.classList.toggle('no-panel-blur', val <= 0);
      if (el.valPanelBlur) el.valPanelBlur.textContent = `${val}px`;
      localStorage.setItem('riff_panel_blur', String(val));
    });
  }

  if (el.btnResetPanelBlur) {
    el.btnResetPanelBlur.addEventListener('click', () => {
      const val = 24;
      if (el.sliderPanelBlur) el.sliderPanelBlur.value = val;
      if (el.valPanelBlur) el.valPanelBlur.textContent = `${val}px`;
      document.documentElement.style.setProperty('--panel-blur', `${val}px`);
      document.body.style.setProperty('--panel-blur', `${val}px`);
      document.body.classList.toggle('no-panel-blur', false);
      localStorage.setItem('riff_panel_blur', '24');
    });
  }

  if (el.btnPlayBtnBg) {
    el.btnPlayBtnBg.addEventListener('click', () => {
      const isNowActive = !el.btnPlayBtnBg.classList.contains('active');
      el.btnPlayBtnBg.classList.toggle('active', isNowActive);
      document.body.classList.toggle('play-btn-nobg', !isNowActive);
      localStorage.setItem('riff_play_btn_bg', isNowActive ? 'true' : 'false');
    });
  }

  document.body.classList.remove('home-next-to-search');

  var btnChooseBannerMedia = document.getElementById('btn-choose-banner-media');
  var btnResetBannerMedia = document.getElementById('btn-reset-banner-media');

  if (btnChooseBannerMedia) {
    btnChooseBannerMedia.addEventListener('click', async () => {
      if (window.electronAPI && window.electronAPI.pickMedia) {
        const url = await window.electronAPI.pickMedia();
        if (url) {
          localStorage.setItem('riff_banner_media', url);
          const thumb = getTrackThumbUrl(state.currentTrack);
          updateRightPanelBanner(thumb);
          updatePlaylistDetailBanner(thumb);
          if (typeof window.syncAllSettingsVisibility === 'function') window.syncAllSettingsVisibility(false);
        }
      }
    });
  }

  if (btnResetBannerMedia) {
    btnResetBannerMedia.addEventListener('click', () => {
      localStorage.removeItem('riff_banner_media');
      const thumb = getTrackThumbUrl(state.currentTrack);
      updateRightPanelBanner(thumb);
      updatePlaylistDetailBanner(thumb);
      if (typeof window.syncAllSettingsVisibility === 'function') window.syncAllSettingsVisibility(false);
    });
  }

  var sliderBannerBlur = document.getElementById('slider-banner-blur');
  var valBannerBlur = document.getElementById('val-banner-blur');
  if (sliderBannerBlur) {
    sliderBannerBlur.value = savedBannerBlur;
    if (valBannerBlur) valBannerBlur.textContent = `${savedBannerBlur}px`;
    const onBannerBlur = (e) => {
      const v = parseInt(e.target.value, 10);
      document.documentElement.style.setProperty('--banner-blur', `${v}px`);
      if (valBannerBlur) valBannerBlur.textContent = `${v}px`;
      localStorage.setItem('riff_banner_blur', v.toString());
    };
    sliderBannerBlur.addEventListener('input', onBannerBlur);
    sliderBannerBlur.addEventListener('change', onBannerBlur);
  }

  var sliderBannerOpacity = document.getElementById('slider-banner-opacity');
  var valBannerOpacity = document.getElementById('val-banner-opacity');
  if (sliderBannerOpacity) {
    sliderBannerOpacity.value = savedBannerOpacity;
    if (valBannerOpacity) valBannerOpacity.textContent = `${savedBannerOpacity}%`;
    const onBannerOpacity = (e) => {
      const v = parseInt(e.target.value, 10);
      document.documentElement.style.setProperty('--banner-opacity', `${v / 100}`);
      if (valBannerOpacity) valBannerOpacity.textContent = `${v}%`;
      localStorage.setItem('riff_banner_opacity', v.toString());
    };
    sliderBannerOpacity.addEventListener('input', onBannerOpacity);
    sliderBannerOpacity.addEventListener('change', onBannerOpacity);
  }

  var sliderBannerFade = document.getElementById('slider-banner-fade');
  var valBannerFade = document.getElementById('val-banner-fade');
  if (sliderBannerFade) {
    sliderBannerFade.value = savedBannerFade;
    if (valBannerFade) valBannerFade.textContent = `${savedBannerFade}%`;
    const onBannerFade = (e) => {
      const v = parseInt(e.target.value, 10);
      document.documentElement.style.setProperty('--banner-fade-base', `${v}%`);
      document.documentElement.style.setProperty('--banner-fade-end', `${v}%`);
      const rightBanner = document.getElementById('right-panel-banner');
      if (rightBanner) {
        rightBanner.style.setProperty('--banner-fade-base', `${v}%`);
        rightBanner.style.setProperty('--banner-fade-end', `${v}%`);
      }
      if (valBannerFade) valBannerFade.textContent = `${v}%`;
      localStorage.setItem('riff_banner_fade', v.toString());
    };
    sliderBannerFade.addEventListener('input', onBannerFade);
    sliderBannerFade.addEventListener('change', onBannerFade);
  }

  function applyBannerFit(fit) {
    const root = document.documentElement;
    const val = fit || 'zoom';
    if (val === 'fit') {
      root.style.setProperty('--banner-fit', 'contain');
      root.style.setProperty('--banner-object-fit', 'contain');
      root.style.setProperty('--banner-scale', 'none');
    } else if (val === 'stretch') {
      root.style.setProperty('--banner-fit', '100% 100%');
      root.style.setProperty('--banner-object-fit', 'fill');
      root.style.setProperty('--banner-scale', 'none');
    } else {
      root.style.setProperty('--banner-fit', 'cover');
      root.style.setProperty('--banner-object-fit', 'cover');
      root.style.setProperty('--banner-scale', 'scale(1.06)');
    }
  }

  var selectBannerFit = document.getElementById('select-banner-fit');
  var bannerFitDropdown = document.getElementById('banner-fit-dropdown');
  var bannerFitTrigger = document.getElementById('banner-fit-trigger');
  var bannerFitLabel = document.getElementById('banner-fit-label');
  var bannerFitMenu = document.getElementById('banner-fit-menu');

  if (selectBannerFit) {
    selectBannerFit.value = savedBannerFit;
  }

  if (bannerFitDropdown && bannerFitTrigger && bannerFitMenu) {
    const curFit = savedBannerFit || 'zoom';
    if (bannerFitLabel) {
      bannerFitLabel.textContent = curFit.charAt(0).toUpperCase() + curFit.slice(1);
    }
    bannerFitMenu.querySelectorAll('.m3-dropdown-option').forEach(opt => {
      opt.classList.toggle('selected', opt.dataset.value === curFit);
    });

    bannerFitTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      bannerFitDropdown.classList.toggle('open');
    });

    bannerFitMenu.querySelectorAll('.m3-dropdown-option').forEach(opt => {
      opt.addEventListener('click', (e) => {
        e.stopPropagation();
        const val = opt.dataset.value;
        localStorage.setItem('riff_banner_fit', val);
        applyBannerFit(val);
        if (bannerFitLabel) bannerFitLabel.textContent = opt.textContent;
        bannerFitMenu.querySelectorAll('.m3-dropdown-option').forEach(o => o.classList.remove('selected'));
        opt.classList.add('selected');
        if (selectBannerFit) selectBannerFit.value = val;
        bannerFitDropdown.classList.remove('open');
      });
    });

    document.addEventListener('click', () => {
      bannerFitDropdown.classList.remove('open');
    });
  }

  var btnChooseCustomBg = document.getElementById('btn-choose-custom-bg');
  var btnRemoveCustomBg = document.getElementById('btn-remove-custom-bg');
  var sliderBgOpacity = document.getElementById('slider-bg-opacity');
  var valBgOpacity = document.getElementById('val-bg-opacity');
  var sliderBgBlur = document.getElementById('slider-bg-blur');
  var valBgBlur = document.getElementById('val-bg-blur');


  function updateShowLocalUI(animate = false) {
    const show = localStorage.getItem('riff_show_local') !== 'false';
    if (el.navLocal) el.navLocal.classList.toggle('nav-collapsed', !show);
    if (btnShowLocal) btnShowLocal.classList.toggle('active', show);
    if (!show && state.currentView === 'local') {
      switchView('discover');
    }
    if (animate) {
      const t0 = performance.now();
      (function f() {
        refreshStacks();
        updateNavIndicator(false);
        if (performance.now() - t0 < 350) requestAnimationFrame(f);
      })();
    } else {
      refreshStacks();
      updateNavIndicator(false);
    }
  }
  if (btnShowLocal) {
    btnShowLocal.addEventListener('click', () => {
      const show = localStorage.getItem('riff_show_local') !== 'false';
      localStorage.setItem('riff_show_local', (!show) ? 'true' : 'false');
      updateShowLocalUI(true);
      refreshStacks();
    });
  }
  updateShowLocalUI(false);

  var showAlbumsSaved = localStorage.getItem('riff_show_albums') === '1';
  document.body.classList.toggle('hide-albums-tab', !showAlbumsSaved);
  var btnShowAlbums = document.getElementById('btn-show-albums');
  if (btnShowAlbums) {
    btnShowAlbums.classList.toggle('active', showAlbumsSaved);
    btnShowAlbums.addEventListener('click', () => {
      const next = !btnShowAlbums.classList.contains('active');
      btnShowAlbums.classList.toggle('active', next);
      localStorage.setItem('riff_show_albums', next ? '1' : '0');
      document.body.classList.toggle('hide-albums-tab', !next);
      if (!next && state.currentView === 'albums') {
        switchView('discover');
      }
      if (typeof refreshStacks === 'function') refreshStacks();
      if (typeof updateNavIndicator === 'function') updateNavIndicator(false);
    });
  }

  var btnShowPlaylistRecs = document.getElementById('btn-show-playlist-recs');
  var showPlaylistRecs = localStorage.getItem('riff_show_playlist_recs') !== '0';
  if (btnShowPlaylistRecs) {
    btnShowPlaylistRecs.classList.toggle('active', showPlaylistRecs);
    btnShowPlaylistRecs.addEventListener('click', () => {
      const next = !btnShowPlaylistRecs.classList.contains('active');
      btnShowPlaylistRecs.classList.toggle('active', next);
      localStorage.setItem('riff_show_playlist_recs', next ? '1' : '0');
      const recsSec = document.getElementById('playlist-recs-section');
      if (next) {
        if (state.currentView === 'playlist-detail' && state.currentPlaylist) {
          loadPlaylistRecommendations(state.currentPlaylist, false);
        }
      } else {
        if (recsSec) recsSec.classList.add('hidden');
      }
    });
  }

  function applyFavHeader(show) {
    document.body.classList.toggle('hide-favorites-header', !show);
  }
  var btnFavHeaderSetting = document.getElementById('btn-fav-header-setting');
  var favHeaderPref = localStorage.getItem('riff_fav_header') !== '0';
  applyFavHeader(favHeaderPref);
  if (btnFavHeaderSetting) {
    btnFavHeaderSetting.classList.toggle('active', favHeaderPref);
    btnFavHeaderSetting.addEventListener('click', () => {
      const next = !btnFavHeaderSetting.classList.contains('active');
      btnFavHeaderSetting.classList.toggle('active', next);
      localStorage.setItem('riff_fav_header', next ? '1' : '0');
      applyFavHeader(next);
    });
  }

  var btnShowFavRecs = document.getElementById('btn-show-fav-recs');
  var showFavRecs = localStorage.getItem('riff_show_fav_recs') !== '0';
  if (btnShowFavRecs) {
    btnShowFavRecs.classList.toggle('active', showFavRecs);
    btnShowFavRecs.addEventListener('click', () => {
      const next = !btnShowFavRecs.classList.contains('active');
      btnShowFavRecs.classList.toggle('active', next);
      localStorage.setItem('riff_show_fav_recs', next ? '1' : '0');
      const recsSec = document.getElementById('favorites-recs-section');
      if (next) {
        if (state.currentView === 'favorites') {
          loadFavoritesRecommendations(false);
        }
      } else {
        if (recsSec) recsSec.classList.add('hidden');
      }
    });
  }

  function applyHideTrackNumbers(hide) {
    document.body.classList.toggle('hide-track-numbers', !!hide);
  }
  var btnShowTrackNumbers = document.getElementById('btn-show-track-numbers') || document.getElementById('btn-hide-track-numbers');
  var hideTrackNumbersPref = localStorage.getItem('riff_hide_track_numbers') === '1';
  applyHideTrackNumbers(hideTrackNumbersPref);
  if (btnShowTrackNumbers) {
    btnShowTrackNumbers.classList.toggle('active', !hideTrackNumbersPref);
    btnShowTrackNumbers.addEventListener('click', () => {
      const nextShow = !btnShowTrackNumbers.classList.contains('active');
      btnShowTrackNumbers.classList.toggle('active', nextShow);
      const hide = !nextShow;
      localStorage.setItem('riff_hide_track_numbers', hide ? '1' : '0');
      applyHideTrackNumbers(hide);
    });
  }

  function applyNoHandCursor(on) {
    document.body.classList.toggle('no-hand-cursor', !!on);
  }
  var btnNoHandCursor = document.getElementById('btn-no-hand-cursor');
  var noHand = localStorage.getItem('riff_no_hand_cursor') !== '0';
  applyNoHandCursor(noHand);
  if (btnNoHandCursor) {
    btnNoHandCursor.classList.toggle('active', noHand);
    btnNoHandCursor.addEventListener('click', () => {
      const next = !btnNoHandCursor.classList.contains('active');
      btnNoHandCursor.classList.toggle('active', next);
      localStorage.setItem('riff_no_hand_cursor', next ? '1' : '0');
      applyNoHandCursor(next);
    });
  }

  function applyHighlightButtons(on) {
    document.body.classList.toggle('highlight-buttons', !!on);
  }
  var btnHighlightButtons = document.getElementById('btn-highlight-buttons');
  var initialHighlightButtons = localStorage.getItem('riff_highlight_buttons') !== '0';
  applyHighlightButtons(initialHighlightButtons);
  if (btnHighlightButtons) {
    btnHighlightButtons.classList.toggle('active', initialHighlightButtons);
    btnHighlightButtons.addEventListener('click', () => {
      const next = !btnHighlightButtons.classList.contains('active');
      btnHighlightButtons.classList.toggle('active', next);
      localStorage.setItem('riff_highlight_buttons', next ? '1' : '0');
      applyHighlightButtons(next);
    });
  }

  var RIFF_APP_ICONS = [
    { id: '01-default.svg', label: 'Default' },
    { id: '02-editor.svg', label: 'Editor' },
    { id: '03-orbit.svg', label: 'Orbit' },
    { id: '04-vinyl.svg', label: 'Vinyl' },
    { id: '06-cosmos.svg', label: 'Cosmos' },
    { id: '07-aurora.svg', label: 'Aurora' },
    { id: '08-sunset.svg', label: 'Sunset' },
    { id: '09-amethyst.svg', label: 'Amethyst' },
    { id: '10-y2k-disc.svg', label: 'Y2K Disc' },
    { id: '11-cassette.svg', label: 'Cassette' },
    { id: '12-invincible.svg', label: 'Invincible' },
    { id: '13-blueprint.svg', label: 'Blueprint' },
    { id: '14-galaxy.svg', label: 'Galaxy' },
    { id: '15-opal.svg', label: 'Opal' },
    { id: '16-chrome.svg', label: 'Chrome' },
    { id: '17-eclipse.svg', label: 'Eclipse' },
    { id: '18-nebula.svg', label: 'Nebula' },
    { id: '19-horizon.svg', label: 'Horizon' },
    { id: '20-halloween.svg', label: 'Halloween 2026' },
    { id: '/assets/icon-gta.svg', path: '/assets/icon-gta.svg', src: '/assets/icon-gta.svg', label: 'GTA 6', name: 'GTA 6' }
  ];
  window.RIFF_APP_ICONS = RIFF_APP_ICONS;

  function resolveAppIconSrc(val) {
    if (!val) return '../../assets/02-editor.svg';
    if (val.startsWith('file:') || val.startsWith('http') || val.startsWith('data:')) return val;
    return '../../assets/' + val.replace(/^.*assets\//, '');
  }
  function updateHomeBannerColorsFromIcon(imgSrc) {
    const navBtn = document.getElementById('nav-discover');
    if (!navBtn || !imgSrc) return;
    const img = new Image();
    img.crossOrigin = 'Anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 24;
        c.height = 24;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, 24, 24);
        const data = ctx.getImageData(0, 0, 24, 24).data;
        const picked = [];
        const quads = [[0, 0, 12, 12], [12, 0, 24, 12], [0, 12, 12, 24], [12, 12, 24, 24]];
        for (const [x0, y0, x1, y1] of quads) {
          let rS = 0, gS = 0, bS = 0, cnt = 0;
          for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
              const idx = (y * 24 + x) * 4;
              const a = data[idx + 3];
              const r = data[idx], g = data[idx + 1], b = data[idx + 2];
              if (a > 60 && (r + g + b) > 30) {
                rS += r; gS += g; bS += b; cnt++;
              }
            }
          }
          if (cnt > 0) {
            let avgR = Math.round(rS / cnt);
            let avgG = Math.round(gS / cnt);
            let avgB = Math.round(bS / cnt);
            const lum = (avgR * 299 + avgG * 587 + avgB * 114) / 1000;
            if (lum > 140) {
              const dim = Math.max(0.35, 140 / lum);
              avgR = Math.round(avgR * dim);
              avgG = Math.round(avgG * dim);
              avgB = Math.round(avgB * dim);
            }
            picked.push(`rgb(${avgR}, ${avgG}, ${avgB})`);
          }
        }
        while (picked.length < 4) picked.push(picked[0] || 'var(--md-sys-color-primary)');
        navBtn.style.setProperty('--sb-ban-c1', picked[0]);
        navBtn.style.setProperty('--sb-ban-c2', picked[1]);
        navBtn.style.setProperty('--sb-ban-c3', picked[2]);
        navBtn.style.setProperty('--sb-ban-c4', picked[3]);
      } catch (_) {}
    };
    img.src = imgSrc;
  }
  function isPresetAppIcon(val) {
    if (!val || typeof val !== 'string') return false;
    if (val.startsWith('data:') || val.startsWith('file:') || val.startsWith('http')) return false;
    const clean = val.trim().replace(/^.*assets\//, '');
    return RIFF_APP_ICONS.some(item => item.id === val || item.id.replace(/^.*assets\//, '') === clean);
  }
  function normalizeAppIconId(val) {
    if (!val || typeof val !== 'string') return '02-editor.svg';
    if (val.startsWith('data:') || val.startsWith('file:') || val.startsWith('http')) return val;
    const clean = val.trim().replace(/^.*assets\//, '');
    const match = RIFF_APP_ICONS.find(item => item.id === val || item.id.replace(/^.*assets\//, '') === clean);
    return match ? match.id : val;
  }
  function applyHomeAppIcon(val) {
    const raw = val || localStorage.getItem('riff_app_icon') || localStorage.getItem('riff_custom_icon') || '02-editor.svg';
    const chosen = normalizeAppIconId(raw);
    localStorage.setItem('riff_app_icon', chosen);
    localStorage.setItem('riff_custom_icon', chosen);
    if (typeof window.flushSync === 'function') {
      try { window.flushSync(); } catch (_) {}
    }
    const resolved = resolveAppIconSrc(chosen);
    const isDefaultIcon = chosen === '01-default.svg' || chosen.replace(/^.*assets\//, '') === '01-default.svg';
    const navDiscoverBtn = document.getElementById('nav-discover');
    if (navDiscoverBtn) navDiscoverBtn.classList.toggle('is-default-app-icon', isDefaultIcon);
    const homeImg = document.getElementById('nav-home-app-icon');
    if (homeImg) {
      homeImg.src = resolved;
      homeImg.classList.toggle('is-default-app-icon', isDefaultIcon);
    }
    const settingHomeImg = document.getElementById('setting-home-app-icon');
    if (settingHomeImg) {
      settingHomeImg.src = resolved;
      settingHomeImg.classList.toggle('is-default-app-icon', isDefaultIcon);
      if (settingHomeImg.parentElement) settingHomeImg.parentElement.classList.toggle('is-default-setting-icon', isDefaultIcon);
    }
    const isCustom = !isPresetAppIcon(chosen);
    const customBtn = document.getElementById('btn-custom-app-icon');
    if (customBtn) {
      customBtn.classList.toggle('active', isCustom);
      customBtn.setAttribute('aria-pressed', isCustom ? 'true' : 'false');
    }
    let linkIcon = document.querySelector('link[rel="icon"]');
    if (!linkIcon) {
      linkIcon = document.createElement('link');
      linkIcon.rel = 'icon';
      document.head.appendChild(linkIcon);
    }
    linkIcon.href = resolved;
    let linkShortcut = document.querySelector('link[rel="shortcut icon"]');
    if (!linkShortcut) {
      linkShortcut = document.createElement('link');
      linkShortcut.rel = 'shortcut icon';
      document.head.appendChild(linkShortcut);
    }
    linkShortcut.href = resolved;
    if (window.electronAPI && typeof window.electronAPI.syncAppIcon === 'function') {
      try { window.electronAPI.syncAppIcon(); } catch (_) {}
    }
    const grid = document.getElementById('app-icon-picker-grid');
    if (grid) {
      const chosenClean = isCustom ? '' : chosen.replace(/^.*assets\//, '');
      grid.querySelectorAll('.app-icon-option').forEach(btn => {
        const btnClean = (btn.dataset.icon || '').replace(/^.*assets\//, '');
        const isAct = !isCustom && (btn.dataset.icon === chosen || btnClean === chosenClean);
        btn.classList.toggle('active', isAct);
        btn.setAttribute('aria-pressed', isAct ? 'true' : 'false');
      });
    }
    updateHomeBannerColorsFromIcon(resolved);
  }
  window.applyHomeAppIcon = applyHomeAppIcon;

  function bindCustomAppIconButton() {
    const pickerRow = document.getElementById('setting-app-icon-picker');
    if (!pickerRow) return;
    const oldLabel = pickerRow.querySelector('#val-app-icon-name');
    if (oldLabel) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'app-icon-custom-btn';
      btn.id = 'btn-custom-app-icon';
      btn.innerHTML = `
        <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill="currentColor" d="M18 8C18 9.10457 17.1046 10 16 10C14.8954 10 14 9.10457 14 8C14 6.89543 14.8954 6 16 6C17.1046 6 18 6.89543 18 8Z"/><path fill="currentColor" fill-rule="evenodd" d="M11.9426 1.25H12.0574C14.3658 1.24999 16.1748 1.24998 17.5863 1.43975C19.031 1.63399 20.1711 2.03933 21.0659 2.93414C21.9607 3.82895 22.366 4.96897 22.5603 6.41371C22.75 7.82519 22.75 9.63423 22.75 11.9426V12.0309C22.75 13.9397 22.75 15.5023 22.6463 16.7745C22.5422 18.0531 22.3287 19.1214 21.8509 20.0087C21.6401 20.4001 21.3812 20.7506 21.0659 21.0659C20.1711 21.9607 19.031 22.366 17.5863 22.5603C16.1748 22.75 14.3658 22.75 12.0574 22.75H11.9426C9.63423 22.75 7.82519 22.75 6.41371 22.5603C4.96897 22.366 3.82895 21.9607 2.93414 21.0659C2.14086 20.2726 1.7312 19.2852 1.51335 18.0604C1.29935 16.8573 1.2602 15.3603 1.25207 13.5015C1.25 13.0287 1.25 12.5286 1.25 12.001V11.9426C1.24999 9.63424 1.24998 7.82519 1.43975 6.41371C1.63399 4.96897 2.03933 3.82895 2.93414 2.93414C3.82895 2.03933 4.96897 1.63399 6.41371 1.43975C7.82519 1.24998 9.63424 1.24999 11.9426 1.25ZM6.61358 2.92637C5.33517 3.09825 4.56445 3.42514 3.9948 3.9948C3.42514 4.56445 3.09825 5.33517 2.92637 6.61358C2.75159 7.91356 2.75 9.62178 2.75 12C2.75 12.2905 2.75 12.5715 2.75034 12.8435L3.75148 11.9675C4.66275 11.1702 6.03617 11.2159 6.89238 12.0721L11.1821 16.3618C11.8693 17.0491 12.9511 17.1428 13.7463 16.5839L14.0445 16.3744C15.1887 15.5702 16.7368 15.6634 17.7764 16.599L20.6068 19.1463C20.8917 18.548 21.0609 17.7618 21.1513 16.6527C21.2494 15.4482 21.25 13.9459 21.25 12C21.25 9.62178 21.2484 7.91356 21.0736 6.61358C20.9018 5.33517 20.5749 4.56445 20.0052 3.9948C19.4355 3.42514 18.6648 3.09825 17.3864 2.92637C16.0864 2.75159 14.3782 2.75 12 2.75C9.62178 2.75 7.91356 2.75159 6.61358 2.92637Z" clip-rule="evenodd"/></svg>
        <span data-i18n>Custom</span>
      `;
      oldLabel.replaceWith(btn);
    }
    let fileInput = document.getElementById('input-custom-app-icon');
    if (!fileInput) {
      fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.id = 'input-custom-app-icon';
      fileInput.accept = 'image/png,image/jpeg,image/webp,image/svg+xml,image/gif,.png,.jpg,.jpeg,.webp,.svg,.gif';
      fileInput.style.display = 'none';
      pickerRow.appendChild(fileInput);
    }
    const customBtn = document.getElementById('btn-custom-app-icon');
    if (customBtn && !customBtn._customIconBound) {
      customBtn._customIconBound = true;
      customBtn.addEventListener('click', () => {
        if (fileInput) fileInput.click();
      });
    }
    if (fileInput && !fileInput._customIconBound) {
      fileInput._customIconBound = true;
      fileInput.addEventListener('change', (e) => {
        const file = e.target && e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
          if (!rawDataUrl) return;
          if (/^data:image\/(svg\+xml|gif)/i.test(rawDataUrl)) {
            applyHomeAppIcon(rawDataUrl);
            return;
          }
          const img = new Image();
          img.onload = () => {
            try {
              const maxDim = 256;
              const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
              const w = Math.max(1, Math.round((img.width || maxDim) * scale));
              const h = Math.max(1, Math.round((img.height || maxDim) * scale));
              const canvas = document.createElement('canvas');
              canvas.width = w;
              canvas.height = h;
              const ctx = canvas.getContext('2d');
              ctx.drawImage(img, 0, 0, w, h);
              applyHomeAppIcon(canvas.toDataURL('image/png'));
            } catch (_) {
              applyHomeAppIcon(rawDataUrl);
            }
          };
          img.onerror = () => applyHomeAppIcon(rawDataUrl);
          img.src = rawDataUrl;
        };
        reader.readAsDataURL(file);
        fileInput.value = '';
      });
    }
  }

  function initAppIconPicker() {
    let grid = document.getElementById('app-icon-picker-grid');
    if (!grid) {
      const themeGroup = document.querySelector('#view-settings .settings-section[data-cat="theme"] .m3-group');
      if (themeGroup) {
        const item = document.createElement('div');
        item.className = 'setting-item';
        item.id = 'setting-app-icon-picker';
        item.style.cssText = 'flex-direction: column; align-items: stretch; gap: 10px;';
        item.innerHTML = `
          <div class="setting-item-top" style="align-items: center; justify-content: space-between;">
            <div style="display: flex; flex-direction: column; gap: 2px;">
              <span class="setting-name" data-i18n>App icon</span>
              <span style="font-size: calc(12px * var(--font-scale, 1)); color: var(--md-sys-color-outline);" data-i18n>Choose a custom Riff icon for the sidebar, home banner, and desktop shortcut</span>
            </div>
            <button type="button" class="app-icon-custom-btn" id="btn-custom-app-icon">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill="currentColor" d="M18 8C18 9.10457 17.1046 10 16 10C14.8954 10 14 9.10457 14 8C14 6.89543 14.8954 6 16 6C17.1046 6 18 6.89543 18 8Z"/><path fill="currentColor" fill-rule="evenodd" d="M11.9426 1.25H12.0574C14.3658 1.24999 16.1748 1.24998 17.5863 1.43975C19.031 1.63399 20.1711 2.03933 21.0659 2.93414C21.9607 3.82895 22.366 4.96897 22.5603 6.41371C22.75 7.82519 22.75 9.63423 22.75 11.9426V12.0309C22.75 13.9397 22.75 15.5023 22.6463 16.7745C22.5422 18.0531 22.3287 19.1214 21.8509 20.0087C21.6401 20.4001 21.3812 20.7506 21.0659 21.0659C20.1711 21.9607 19.031 22.366 17.5863 22.5603C16.1748 22.75 14.3658 22.75 12.0574 22.75H11.9426C9.63423 22.75 7.82519 22.75 6.41371 22.5603C4.96897 22.366 3.82895 21.9607 2.93414 21.0659C2.14086 20.2726 1.7312 19.2852 1.51335 18.0604C1.29935 16.8573 1.2602 15.3603 1.25207 13.5015C1.25 13.0287 1.25 12.5286 1.25 12.001V11.9426C1.24999 9.63424 1.24998 7.82519 1.43975 6.41371C1.63399 4.96897 2.03933 3.82895 2.93414 2.93414C3.82895 2.03933 4.96897 1.63399 6.41371 1.43975C7.82519 1.24998 9.63424 1.24999 11.9426 1.25ZM6.61358 2.92637C5.33517 3.09825 4.56445 3.42514 3.9948 3.9948C3.42514 4.56445 3.09825 5.33517 2.92637 6.61358C2.75159 7.91356 2.75 9.62178 2.75 12C2.75 12.2905 2.75 12.5715 2.75034 12.8435L3.75148 11.9675C4.66275 11.1702 6.03617 11.2159 6.89238 12.0721L11.1821 16.3618C11.8693 17.0491 12.9511 17.1428 13.7463 16.5839L14.0445 16.3744C15.1887 15.5702 16.7368 15.6634 17.7764 16.599L20.6068 19.1463C20.8917 18.548 21.0609 17.7618 21.1513 16.6527C21.2494 15.4482 21.25 13.9459 21.25 12C21.25 9.62178 21.2484 7.91356 21.0736 6.61358C20.9018 5.33517 20.5749 4.56445 20.0052 3.9948C19.4355 3.42514 18.6648 3.09825 17.3864 2.92637C16.0864 2.75159 14.3782 2.75 12 2.75C9.62178 2.75 7.91356 2.75159 6.61358 2.92637Z" clip-rule="evenodd"/></svg>
              <span data-i18n>Custom</span>
            </button>
            <input type="file" id="input-custom-app-icon" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif,.png,.jpg,.jpeg,.webp,.svg,.gif" style="display:none">
          </div>
          <div class="app-icon-picker-grid" id="app-icon-picker-grid"></div>
        `;
        themeGroup.appendChild(item);
        grid = item.querySelector('#app-icon-picker-grid');
      }
    }
    bindCustomAppIconButton();
    if (grid && grid.children.length !== RIFF_APP_ICONS.length) {
      grid.innerHTML = '';
      RIFF_APP_ICONS.forEach(item => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'app-icon-option';
        btn.dataset.icon = item.id;
        btn.setAttribute('data-tooltip', item.label || item.name || '');
        const src = resolveAppIconSrc(item.id);
        btn.innerHTML = `
          <div class="app-icon-option-box">
            <img src="${src}" alt="${escapeHtml(item.label || item.name || '')}" loading="lazy" draggable="false" />
          </div>
          <span class="app-icon-option-label">${escapeHtml(item.label || item.name || '')}</span>
        `;
        btn.addEventListener('click', () => {
          applyHomeAppIcon(item.id);
        });
        grid.appendChild(btn);
      });
    }
    const saved = localStorage.getItem('riff_app_icon') || localStorage.getItem('riff_custom_icon') || '02-editor.svg';
    applyHomeAppIcon(saved);
  }
  window.initAppIconPicker = initAppIconPicker;
  initAppIconPicker();


  function reorderSettingsNav() {
    const nav = document.getElementById('settings-nav');
    if (!nav) return;
    const searchBox = nav.querySelector('.settings-search-box');
    const buttons = Array.from(nav.querySelectorAll('.settings-nav-btn'));
    if (!buttons.length) return;
    const btnMap = new Map();
    buttons.forEach(b => {
      if (b.dataset.cat) btnMap.set(b.dataset.cat, b);
    });
    const groups = [
      { key: 'appearance', label: 'Appearance', cats: ['interface', 'theme', 'banners', 'custom-themes'] },
      { key: 'playback', label: 'Playback', cats: ['tracks'] },
      { key: 'integrations', label: 'Integrations', cats: ['integrations', 'plugins'] },
      { key: 'app', label: 'App', cats: ['storage', 'advanced', 'about'] }
    ];
    nav.querySelectorAll('.settings-nav-group-label').forEach(lbl => lbl.remove());
    const oldSpacer = nav.querySelector('.settings-nav-spacer') || nav.querySelector('div[style*="flex"]');
    const frag = document.createDocumentFragment();
    if (searchBox) frag.appendChild(searchBox);
    groups.forEach(grp => {
      const matched = grp.cats.map(c => btnMap.get(c)).filter(Boolean);
      if (!matched.length) return;
      const lbl = document.createElement('div');
      lbl.className = 'settings-nav-group-label';
      lbl.dataset.group = grp.key;
      lbl.setAttribute('data-i18n', '');
      lbl.textContent = grp.label;
      frag.appendChild(lbl);
      matched.forEach(b => frag.appendChild(b));
    });
    let spacer = oldSpacer;
    if (!spacer) {
      spacer = document.createElement('div');
      spacer.className = 'settings-nav-spacer';
      spacer.style.cssText = 'flex: 1 1 auto; min-height: 12px;';
    } else {
      spacer.className = 'settings-nav-spacer';
    }
    frag.appendChild(spacer);
    const accountBtn = btnMap.get('account') || nav.querySelector('#settings-nav-account');
    if (accountBtn) frag.appendChild(accountBtn);
    nav.appendChild(frag);
  }
  window.reorderSettingsNav = reorderSettingsNav;

  function showSettingsCategory(cat) {
    if (cat === 'appearance' || cat === 'overview' || cat === 'marketplace' || !cat || cat === 'home') cat = 'interface';
    try { localStorage.setItem('riff_settings_cat', cat); } catch (e) {}
    reorderSettingsNav();
    const viewSettings = el.viewSettings || document.getElementById('view-settings');
    if (!viewSettings) return;
    const isVisible = viewSettings.classList.contains('active') ||
                      viewSettings.classList.contains('modal-open') ||
                      (viewSettings.offsetParent !== null && getComputedStyle(viewSettings).display !== 'none');
    if (!isVisible) return;
    if (viewSettings._activeCat === cat) return;
    viewSettings._activeCat = cat;

    if (typeof ensureMonoBrightnessSliderDOM === 'function') ensureMonoBrightnessSliderDOM();
    if (typeof initAppIconPicker === 'function') initAppIconPicker();
    if (typeof ensureDisableAnimationsDOM === 'function') ensureDisableAnimationsDOM();
    if (typeof ensureTrackRowHeightSliderDOM === 'function') ensureTrackRowHeightSliderDOM();
    if (typeof ensureTopMomentIconSettingsDOM === 'function') ensureTopMomentIconSettingsDOM();
    if (typeof ensureRiffHomeIconSettingDOM === 'function') ensureRiffHomeIconSettingDOM();
    if (typeof ensureCoverBgSettingsDOM === 'function') ensureCoverBgSettingsDOM();
    if (typeof ensureAboutSupportDOM === 'function') ensureAboutSupportDOM();
    if (typeof updateAboutSupportLottieState === 'function') updateAboutSupportLottieState(cat === 'about');
    if (cat === 'about' && typeof initAboutSupportLottie === 'function') initAboutSupportLottie();
    document.querySelectorAll('#view-settings .setting-item.hidden').forEach(i => i.classList.remove('hidden'));
    document.querySelectorAll('#view-settings .settings-section').forEach(s => {
      s.style.display = '';
      s.classList.toggle('cat-hidden', s.dataset.cat !== cat);
    });
    document.querySelectorAll('#settings-nav .settings-nav-btn').forEach(b => b.classList.toggle('active', b.dataset.cat === cat));
    const pane = document.querySelector('#view-settings .settings-pane'); if (pane) pane.scrollTop = 0;
    if (cat === 'custom-themes' && typeof renderThemeCards === 'function' && !document.getElementById('custom-themes-list')?.children.length) renderThemeCards();
    if (cat === 'plugins' && typeof reloadPluginsList === 'function') reloadPluginsList();
    if (cat === 'account') {
      if (typeof syncLocalAccountUI === 'function') syncLocalAccountUI();
      if (typeof renderAccountRecapsArchive === 'function') renderAccountRecapsArchive();
      if (typeof backfillMissedRecapsToArchive === 'function') {
        backfillMissedRecapsToArchive().then(() => {
          if (typeof renderAccountRecapsArchive === 'function') renderAccountRecapsArchive();
        }).catch(() => {});
      }
    }
    requestAnimationFrame(() => {
      refreshStacks();
      if (typeof window.syncAllSettingsVisibility === 'function') window.syncAllSettingsVisibility(true);
      if (typeof syncAllThemeToggleIndicators === 'function') syncAllThemeToggleIndicators();
      if (typeof window.syncSettingsNavIndicator === 'function') window.syncSettingsNavIndicator();
    });
  }
  window.showSettingsCategory = showSettingsCategory;

  (function wireBlockedManagerModal() {
    const btnOpen = document.getElementById('btn-manage-blocked');
    const modal = document.getElementById('blocked-manager-modal');
    const btnClose = document.getElementById('btn-close-blocked-modal');
    if (!modal) return;
    const openBlocked = () => {
      if (typeof renderBlockedItemsSettings === 'function') renderBlockedItemsSettings();
      if (typeof openModal === 'function') {
        openModal(modal);
      } else {
        modal.classList.remove('hidden');
        requestAnimationFrame(() => modal.classList.add('visible'));
      }
    };
    const closeBlocked = () => {
      if (typeof closeModal === 'function') {
        closeModal(modal);
      } else {
        modal.classList.remove('visible');
        setTimeout(() => modal.classList.add('hidden'), 180);
      }
    };
    if (btnOpen) btnOpen.addEventListener('click', openBlocked);
    if (btnClose) btnClose.addEventListener('click', closeBlocked);
    modal.addEventListener('mousedown', (e) => {
      if (e.target === modal) closeBlocked();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modal.classList.contains('visible')) {
        e.stopPropagation();
        closeBlocked();
      }
    }, true);
  })();

  var settingsSearchInput = document.getElementById('settings-search-input');
  var settingsSearchClear = document.getElementById('settings-search-clear');

  function resetSettingsSearch() {
    const input = document.getElementById('settings-search-input');
    const clearBtn = document.getElementById('settings-search-clear');
    if (input && input.value) {
      input.value = '';
      input.dispatchEvent(new Event('input'));
    }
    if (clearBtn) clearBtn.classList.add('hidden');
  }
  window.resetSettingsSearch = resetSettingsSearch;

  if (settingsSearchInput) {
    settingsSearchInput.addEventListener('input', () => {
      const q = settingsSearchInput.value.trim().toLowerCase();
      const clearBtn = document.getElementById('settings-search-clear');
      if (clearBtn) clearBtn.classList.toggle('hidden', !q);

      const sections = document.querySelectorAll('#view-settings .settings-section');
      const activeNavBtn = document.querySelector('#view-settings .settings-nav-btn.active');
      const activeCat = activeNavBtn ? activeNavBtn.dataset.cat : 'interface';

      if (!q) {
        sections.forEach(sec => {
          sec.style.display = '';
          sec.classList.toggle('active', sec.dataset.cat === activeCat);
          sec.querySelectorAll('.setting-item, .m3-group, .settings-group-heading, .settings-section-title, details, .ct-head, .ct-list, .about-hero, .setting-collapse, .settings-group-collapse').forEach(elNode => {
            elNode.style.display = '';
            elNode.classList.remove('search-reveal');
          });
        });
        if (typeof window.syncAllSettingsVisibility === 'function') window.syncAllSettingsVisibility(true);
        if (typeof window.syncSettingsNavIndicator === 'function') requestAnimationFrame(window.syncSettingsNavIndicator);
        return;
      }

      sections.forEach(sec => {
        const items = Array.from(sec.querySelectorAll('.setting-item'));
        let sectionMatchCount = 0;

        items.forEach(item => {
          const nameText = (item.querySelector('.setting-name')?.textContent || item.textContent || '').toLowerCase();
          const hintText = (item.querySelector('.setting-hint')?.textContent || '').toLowerCase();
          const matched = nameText.includes(q) || hintText.includes(q);
          item.style.display = matched ? '' : 'none';
          const rWrap = item.parentElement?.classList.contains('setting-collapse-inner') ? item.parentElement.parentElement : null;
          if (rWrap && rWrap.classList.contains('setting-collapse')) {
            rWrap.classList.toggle('search-reveal', matched);
            rWrap.style.display = matched ? '' : 'none';
          }
          if (matched) sectionMatchCount++;
        });

        sec.querySelectorAll('.m3-group, details').forEach(grp => {
          const visibleInGrp = Array.from(grp.querySelectorAll('.setting-item')).some(it => it.style.display !== 'none');
          grp.style.display = visibleInGrp ? '' : 'none';
          if (visibleInGrp && grp.tagName === 'DETAILS') grp.open = true;
          const gWrap = grp.parentElement?.classList.contains('setting-collapse-inner') ? grp.parentElement.parentElement : null;
          if (gWrap && gWrap.classList.contains('settings-group-collapse')) {
            gWrap.classList.toggle('search-reveal', visibleInGrp);
            gWrap.style.display = visibleInGrp ? '' : 'none';
          }
        });

        sec.querySelectorAll('.settings-group-heading, .settings-section-title, .ct-head, .ct-list, .about-hero').forEach(extra => {
          extra.style.display = 'none';
        });

        if (sectionMatchCount > 0) {
          sec.classList.add('active');
          sec.style.display = 'block';
        } else {
          sec.classList.remove('active');
          sec.style.display = 'none';
        }
      });
      if (typeof window.syncSettingsNavIndicator === 'function') requestAnimationFrame(window.syncSettingsNavIndicator);
    });
  }

  if (settingsSearchClear) {
    settingsSearchClear.addEventListener('click', () => {
      if (settingsSearchInput) {
        settingsSearchInput.value = '';
        settingsSearchInput.dispatchEvent(new Event('input'));
        settingsSearchInput.focus();
      }
    });
  }

  var settingsNav = document.getElementById('settings-nav');
  if (settingsNav) {
    reorderSettingsNav();
    settingsNav.addEventListener('click', (e) => {
      const btn = e.target.closest('.settings-nav-btn');
      if (btn && btn.dataset.cat) {
        resetSettingsSearch();
        showSettingsCategory(btn.dataset.cat);
      }
    });
  }

  document.querySelectorAll('.settings-home-card').forEach(card => {
    card.addEventListener('click', () => {
      const cat = card.dataset.target;
      if (cat) showSettingsCategory(cat);
    });
  });
  var sliderUiAlphaHome = document.getElementById('slider-ui-alpha-home');
  var valUiAlphaHome = document.getElementById('val-ui-alpha-home');
  if (sliderUiAlphaHome && el.sliderUiAlpha) {
    sliderUiAlphaHome.value = el.sliderUiAlpha.value;
    if (valUiAlphaHome) valUiAlphaHome.textContent = `${el.sliderUiAlpha.value}%`;
    sliderUiAlphaHome.addEventListener('input', (e) => {
      el.sliderUiAlpha.value = e.target.value;
      el.sliderUiAlpha.dispatchEvent(new Event('input'));
      if (valUiAlphaHome) valUiAlphaHome.textContent = `${e.target.value}%`;
    });
    el.sliderUiAlpha.addEventListener('input', () => {
      sliderUiAlphaHome.value = el.sliderUiAlpha.value;
      if (valUiAlphaHome) valUiAlphaHome.textContent = `${el.sliderUiAlpha.value}%`;
    });
  }
  var btnPerfHome = document.getElementById('btn-perf-mode-home');
  var btnPerfMain = document.getElementById('btn-perf-mode');
  if (btnPerfHome && btnPerfMain) {
    const syncPerfHome = () => btnPerfHome.classList.toggle('active', document.body.classList.contains('perf'));
    syncPerfHome();
    btnPerfHome.addEventListener('click', () => {
      btnPerfMain.click();
      syncPerfHome();
    });
    btnPerfMain.addEventListener('click', syncPerfHome);
  }

  var customThemes = [];
  var appCssCache = null;


  function emitPluginEvent(event, data) {
    const listeners = Array.isArray(window.pluginListeners) ? window.pluginListeners : (Array.isArray(pluginListeners) ? pluginListeners : []);
    listeners.filter((l) => l && l.event === event).forEach((l) => { try { l.cb(data); } catch (e) { reportPluginError(l.file, e); } });
  }
  function reportPluginError(file, e) {
    console.error('[plugin ' + file + ']', e);
    showToast(`Plugin ${file} failed: ${e && e.message ? e.message : e}`, 'error');
  }
  function createPluginApi(p) {
    const prefix = `riff_plugin_${p.file}_`;
    return {
      plugin: { file: p.file, name: p.name, author: p.author, version: p.version },
      on(event, cb) {
        const l = { event, cb, file: p.file };
        pluginListeners.push(l);
        return () => { const i = pluginListeners.indexOf(l); if (i >= 0) pluginListeners.splice(i, 1); };
      },
      toast: (message, type) => showToast(String(message), type || 'info'),
      addStyle(css) {
        const s = document.createElement('style');
        s.dataset.riffCustom = 'plugin';
        s.dataset.plugin = p.file;
        s.textContent = css;
        document.head.appendChild(s);
        return () => s.remove();
      },
      storage: {
        get: (k, d) => { const v = localStorage.getItem(prefix + k); return v === null ? d : JSON.parse(v); },
        set: (k, v) => localStorage.setItem(prefix + k, JSON.stringify(v))
      },
      getTrack: () => state.currentTrack,
      isPlaying: () => state.isPlaying,
      audio: () => el.nativeAudio,
      query: (sel) => document.querySelector(sel),
      sameTrack: (a, b) => isSameTrack(a, b),
      shuffle: {
        setProvider(fn) {
          shuffleProvider = typeof fn === 'function' ? { fn, file: p.file } : null;
          return () => {
            if (shuffleProvider && shuffleProvider.file === p.file) shuffleProvider = null;
          };
        },
        isOn: () => !!state.isShuffle
      },
      queue: {
        get: () => state.queue.slice(),
        getIndex: () => state.queueIndex,
        getContext: () => state.currentTrackContext,
        append(tracks) {
          const added = [];
          (Array.isArray(tracks) ? tracks : []).forEach(track => {
            if (!track || !track.title || (!track.id && !track.url)) return;
            if (state.queue.some(queued => isSameTrack(queued, track))) return;
            state.queue.push(track);
            added.push(track);
          });
          if (added.length) {
            updateQueueBadge();
            if (state.currentView === 'queue') renderQueueView();
          }
          return added;
        }
      },
      library: {
        favorites: () => (state.favorites || []).slice(),
        history: () => (state.history || []).slice()
      },
      api: {
        async search(query, options) {
          const opts = options || {};
          const limit = Math.max(1, Math.min(parseInt(opts.limit, 10) || 10, 30));
          const url = `http://127.0.0.1:${state.serverPort}/api/search?q=${encodeURIComponent(query)}&platform=${encodeURIComponent(opts.platform || state.platform)}&limit=${limit}`;
          const response = await fetch(url, { signal: opts.signal });
          if (!response.ok) throw new Error(`Search failed (${response.status})`);
          const data = await response.json();
          if (!data || !data.success) throw new Error(data && data.error || 'Search failed');
          if (!Array.isArray(data.tracks)) throw new Error('Search returned an invalid response');
          return data.tracks;
        },
        async vibe(body) {
          const response = await fetch(`http://127.0.0.1:${state.serverPort}/api/vibe`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body || {})
          });
          if (!response.ok) throw new Error(`Recommendations failed (${response.status})`);
          const data = await response.json();
          if (!data || !data.success) throw new Error(data && data.error || 'Recommendations failed');
          if (!Array.isArray(data.tracks)) throw new Error('Recommendations returned an invalid response');
          return data.tracks;
        }
      }
    };
  }
  function runPlugin(p) {
    if (loadedPlugins.has(p.file)) return;
    try {
      const api = createPluginApi(p);
      const fn = new Function('Riff', 'plugin', `${p.code}\n//# sourceURL=riff-plugin-${p.file}`);
      const result = fn(api, api.plugin);
      loadedPlugins.set(p.file, { stop: result && typeof result.stop === 'function' ? result.stop : null });
    } catch (e) { reportPluginError(p.file, e); }
  }
  function stopPlugin(p, silent) {
    const entry = loadedPlugins.get(p.file);
    try { if (entry && entry.stop) entry.stop(); } catch (e) { reportPluginError(p.file, e); }
    for (let i = pluginListeners.length - 1; i >= 0; i--) if (pluginListeners[i].file === p.file) pluginListeners.splice(i, 1);
    if (shuffleProvider && shuffleProvider.file === p.file) shuffleProvider = null;
    document.querySelectorAll(`style[data-plugin="${p.file}"]`).forEach((n) => n.remove());
    const hadStop = !!(entry && entry.stop);
    loadedPlugins.delete(p.file);
    if (!silent && !hadStop) showToast(`Restart Riff to fully unload "${p.name}"`, 'info');
  }
  var pluginsCache = [];
  function renderPluginCards() {
    const list = document.getElementById('plugins-list');
    if (!list) return;
    list.innerHTML = '';
    if (!pluginsCache.length) {
      const empty = document.createElement('div');
      empty.className = 'ct-empty';
      empty.textContent = 'No plugins. Put .js files into the plugins folder or click Add.';
      list.appendChild(empty);
      return;
    }
    pluginsCache.forEach((p) => {
      const card = document.createElement('div');
      card.className = 'ct-card plugin-card no-ct-preview';
      card.innerHTML = '<div class="ct-info"><div class="ct-name"></div><div class="ct-meta"></div></div><button class="btn-icon-pill ct-remove" data-tooltip="Delete file"><svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></button><button class="effect-switch-btn"><span class="thumb"></span></button>';
      card.querySelector('.ct-name').textContent = `${p.name}${p.version ? ' v' + p.version : ''}`;
      card.querySelector('.ct-meta').textContent = [p.author && `by ${p.author}`, p.description, p.file].filter(Boolean).join(' · ');
      const toggle = card.querySelector('.effect-switch-btn');
      toggle.classList.toggle('active', !!p.enabled);
      toggle.addEventListener('click', () => {
        p.enabled = !p.enabled;
        toggle.classList.toggle('active', p.enabled);
        window.electronAPI.setPluginEnabled(p.file, p.enabled);
        if (p.enabled) runPlugin(p); else stopPlugin(p, false);
      });
      card.querySelector('.ct-remove').addEventListener('click', () => {
        stopPlugin(p, true);
        window.electronAPI.removePlugin(p.file);
        pluginsCache = pluginsCache.filter((x) => x.file !== p.file);
        renderPluginCards();
      });
      list.appendChild(card);
    });
  }
  async function loadPlugins() {
    if (!window.electronAPI || !window.electronAPI.listPlugins) return;
    pluginsCache = await window.electronAPI.listPlugins();
    pluginsCache.filter((p) => p.enabled).forEach(runPlugin);
    renderPluginCards();
  }
  var pluginsApi = window.electronAPI;
  async function reloadPluginsList() {
    if (pluginsApi && pluginsApi.listPlugins) {
      pluginsCache = await pluginsApi.listPlugins();
      const present = new Set(pluginsCache.map((x) => x.file));
      [...loadedPlugins.keys()].filter((f) => !present.has(f)).forEach((f) => stopPlugin({ file: f, name: f }, true));
    }
    renderPluginCards();
  }
  if (pluginsApi && pluginsApi.listPlugins) {
    document.getElementById('btn-plugins-folder').addEventListener('click', () => pluginsApi.openPluginsFolder());
    document.getElementById('btn-plugins-reload').addEventListener('click', reloadPluginsList);
    document.getElementById('btn-add-plugin').addEventListener('click', async () => {
      const added = await pluginsApi.importPlugins();
      if (!added) return;
      pluginsCache = await pluginsApi.listPlugins();
      renderPluginCards();
    });
  }

  var cssEditorInstance = null;
  var cssEditorLoading = null;


  function loadMonaco() {
    if (window.monaco) return Promise.resolve(window.monaco);
    if (cssEditorLoading) return cssEditorLoading;
    cssEditorLoading = new Promise((resolve, reject) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = '../../vendor/monaco/vs/editor/editor.main.css';
      document.head.appendChild(link);
      const s = document.createElement('script');
      s.src = '../../vendor/monaco/vs/loader.js';
      s.onload = () => {
        const monacoBaseUrl = new URL('../../vendor/monaco/', window.location.href).href;
        window.__monacoWorkerBlobUrl = '';
        window.MonacoEnvironment = {
          getWorkerUrl: function () {
            if (!window.__monacoWorkerBlobUrl) {
              const blob = new Blob([
                `self.MonacoEnvironment = { baseUrl: '${monacoBaseUrl}' }; importScripts('${monacoBaseUrl}vs/base/worker/workerMain.js');`
              ], { type: 'text/javascript' });
              window.__monacoWorkerBlobUrl = URL.createObjectURL(blob);
            }
            return window.__monacoWorkerBlobUrl;
          }
        };
        window.addEventListener('beforeunload', () => {
          if (window.__monacoWorkerBlobUrl) {
            try { URL.revokeObjectURL(window.__monacoWorkerBlobUrl); } catch (_) {}
            window.__monacoWorkerBlobUrl = '';
          }
        }, { once: true });
        window.require.config({ paths: { vs: '../../vendor/monaco/vs' } });
        window.require(['vs/editor/editor.main'], () => resolve(window.monaco), reject);
      };
      s.onerror = reject;
      document.head.appendChild(s);
    });
    return cssEditorLoading;
  }

  function defineRiffMonacoTheme(monaco) {
    const cs = getComputedStyle(document.documentElement);
    const hex = (name, fallback) => { const v = cs.getPropertyValue(name).trim(); return /^#[0-9a-f]{6}$/i.test(v) ? v : fallback; };
    const bg = hex('--md-sys-color-surface-container-lowest-solid', '#141218');
    const high = hex('--md-sys-color-surface-container-high-solid', '#2b2930');
    const primary = hex('--md-sys-color-primary', '#d0bcff');
    const lum = (h) => { const n = parseInt(h.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
    const isDark = lum(bg) < 0.5;
    const fg = isDark ? '#e6e1e5' : '#1c1b1f';
    monaco.editor.defineTheme('riff', {
      base: isDark ? 'vs-dark' : 'vs',
      inherit: true,
      rules: [
        { token: '', foreground: isDark ? 'e6e1e5' : '1c1b1f' },
        { token: 'comment', foreground: '8a8a8a', fontStyle: 'italic' },
        { token: 'keyword', foreground: 'c586c0' },
        { token: 'string', foreground: 'ce9178' },
        { token: 'number', foreground: 'b5cea8' },
        { token: 'attribute.name', foreground: '9cdcfe' },
        { token: 'attribute.value', foreground: 'ce9178' },
        { token: 'tag', foreground: '4ec9b0' },
        { token: 'delimiter', foreground: isDark ? 'd4d4d4' : '222222' }
      ],
      colors: {
        'editor.background': bg,
        'editor.foreground': fg,
        'editorGutter.background': bg,
        'minimap.background': bg,
        'editor.lineHighlightBackground': high,
        'editorCursor.foreground': primary,
        'editor.selectionBackground': primary + '55'
      }
    });
    monaco.editor.setTheme('riff');
  }

  async function openCssEditor() {
    if (typeof closeSettingsModal === 'function') {
      closeSettingsModal();
    }
    const overlay = document.getElementById('css-editor');
    overlay.classList.remove('hidden');
    let monaco;
    try { monaco = await loadMonaco(); } catch (e) { overlay.classList.add('hidden'); showToast('Could not load the CSS editor', 'error'); return; }
    defineRiffMonacoTheme(monaco);
    if (cssEditorInstance) {
      cssEditorInstance.layout();
      cssEditorInstance.focus();
      return;
    }
    cssEditorInstance = monaco.editor.create(document.getElementById('css-editor-host'), {
      value: localStorage.getItem('riff_custom_css') || '/* Your CSS goes here. Example:\n.btn-pill-primary { border-radius: 8px; }\n*/\n',
      language: 'css',
      theme: 'riff',
      automaticLayout: true,
      minimap: { enabled: true },
      fontSize: 14,
      fontFamily: "'JetBrains Mono', 'Fira Code', Consolas, monospace",
      fontLigatures: true,
      roundedSelection: true,
      scrollBeyondLastLine: false,
      smoothScrolling: true,
      cursorSmoothCaretAnimation: 'on',
      padding: { top: 12 },
      tabSize: 2,
      wordWrap: 'on',
      bracketPairColorization: { enabled: true },
      colorDecorators: true
    });
    let saveTimer = 0;
    cssEditorInstance.onDidChangeModelContent(() => {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        localStorage.setItem('riff_custom_css', cssEditorInstance.getValue());
        applyCustomStyles();
      }, 350);
    });
    setTimeout(() => {
      if (cssEditorInstance) {
        cssEditorInstance.layout();
        cssEditorInstance.focus();
      }
    }, 60);
  }

  var btnOpenCssEditor = document.getElementById('btn-open-css-editor');
  if (btnOpenCssEditor) btnOpenCssEditor.addEventListener('click', openCssEditor);
  var btnCssClose = document.getElementById('btn-css-close');
  if (btnCssClose) btnCssClose.addEventListener('click', () => document.getElementById('css-editor').classList.add('hidden'));
  var btnCssClear = document.getElementById('btn-css-clear');
  if (btnCssClear) btnCssClear.addEventListener('click', () => {
    const current = localStorage.getItem('riff_custom_css') || '';
    if (current.trim()) localStorage.setItem('riff_custom_css_backup', current);
    if (cssEditorInstance) cssEditorInstance.setValue('');
    else { localStorage.removeItem('riff_custom_css'); applyCustomStyles(); }
  });
  var btnCssRestore = document.getElementById('btn-css-restore');
  if (btnCssRestore) btnCssRestore.addEventListener('click', () => {
    const backup = localStorage.getItem('riff_custom_css_backup');
    if (!backup) { showToast('Nothing to restore', 'info'); return; }
    if (cssEditorInstance) cssEditorInstance.setValue(backup);
    else { localStorage.setItem('riff_custom_css', backup); applyCustomStyles(); }
  });


  function addSliderTicks(input) {
    const item = input.closest('.setting-item') || input.parentElement;
    const hints = item ? item.querySelector('.setting-hints') : null;
    const spans = hints ? [...hints.querySelectorAll('span')].map(s => s.textContent) : [];
    const min = +input.min, max = +input.max, step = +input.step || 1;
    const def = +input.getAttribute('value');
    const labels = {};
    if (spans.length === 3) { labels[min] = spans[0]; labels[def] = spans[1]; labels[max] = spans[2]; }
    else if (spans.length === 2) { labels[min] = spans[0]; labels[max] = spans[1]; }
    const wrap = document.createElement('div'); wrap.className = 'slider-ticks';
    for (let v = min; v <= max; v += step) {
      const t = document.createElement('i'); t.style.setProperty('--p', (v - min) / (max - min));
      if (labels[v] != null) { t.className = 'major'; const s = document.createElement('span'); s.textContent = labels[v]; t.appendChild(s); }
      wrap.appendChild(t);
    }
    const host = input.closest('.sl') || input;
    host.insertAdjacentElement('afterend', wrap);
    if (hints) hints.remove();
  }

  var scaleInput = document.getElementById('settings-slider-scale');
  if (scaleInput) addSliderTicks(scaleInput);
  document.querySelectorAll('#view-settings .pill-range').forEach(input => {
    if (input === scaleInput) return;
    const item = input.closest('.setting-item') || input.parentElement;
    const hints = item ? item.querySelector('.setting-hints') : null;
    if (!hints) return;
    const min = +input.min, max = +input.max, step = +input.step || 1;
    if ((max - min) / step <= 20) {
      addSliderTicks(input);
    }
  });

  function decorateSwitches(root) {
    (root || document).querySelectorAll('.effect-switch-btn .thumb:not(.has-icon):not([data-enhanced="true"])').forEach((t) => {
      if (t.dataset.enhanced === 'true' || t.classList.contains('has-icon')) return;
      t.dataset.enhanced = 'true';
      t.classList.add('has-icon');
      t.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="sw-icon"/></svg>';
    });
  }


  function applyWelcomeResult(d) {
    if (!d) return;
    function setSwitch(btn, on) { if (btn && btn.classList.contains('active') !== !!on) btn.click(); }
    if (d.theme) {
      const modeBtn = document.querySelector(`.theme-mode-btn[data-theme-mode="${d.theme.b < 50 ? 'dark' : 'light'}"]`);
      if (modeBtn) modeBtn.click();
      const sH = document.getElementById('slider-theme-hue');
      if (sH && d.theme.h !== undefined) { sH.value = d.theme.h; sH.dispatchEvent(new Event('input', { bubbles: true })); }
      const sB = document.getElementById('slider-theme-brightness');
      if (sB && d.theme.b !== undefined) {
        sB.value = Math.min(Math.max(d.theme.b, Number(sB.min) || 0), Number(sB.max) || 100);
        sB.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
    if (d.toggles) {
      setSwitch(document.getElementById('btn-show-local'), d.toggles.riff_show_local);
      setSwitch(document.getElementById('btn-search-artists'), d.toggles.riff_search_artists);
      setSwitch(document.getElementById('btn-no-hand-cursor'), d.toggles.riff_no_hand_cursor);
      setSwitch(document.getElementById('btn-perf-mode'), d.toggles.riff_perf_mode);
      if (d.toggles.riff_custom_bg_enabled && d.background) {
        localStorage.setItem('riff_bg_url', d.background);
        if (typeof updateCustomBg === 'function') updateCustomBg();
        if (typeof onBackgroundChanged === 'function') onBackgroundChanged('custom', true);
      }
    }
    if (d.discord !== undefined) setSwitch(document.getElementById('btn-discord-rpc'), d.discord);
    if (d.spotify && d.spotify.url) {
      const btnOpen = document.getElementById('btn-open-spotify-import');
      if (btnOpen) btnOpen.click();
      const urlInput = document.getElementById('spotify-import-url');
      if (urlInput) urlInput.value = d.spotify.url;
      const targetInput = document.getElementById('spotify-import-target');
      if (targetInput) targetInput.value = 'new';
      const btnConfirm = document.getElementById('btn-confirm-spotify-import');
      if (btnConfirm) btnConfirm.click();
    }
  }
  if (window.electronAPI && window.electronAPI.onWelcomeResult) window.electronAPI.onWelcomeResult((d) => applyWelcomeResult(d));

  var isMiniScrubbing = false;
  var isPlaybarModeScrubbing = false;
  var playbarScrubRatio = null;

  function applyPlaybarAccentVars(fillColor, fillMidColor, tmFillColor) {
    document.body.style.setProperty('--pb-fill-color', fillColor);
    document.body.style.setProperty('--pb-fill-color-mid', fillMidColor);
    document.body.style.setProperty('--pb-tm-fill-color', tmFillColor);
    const pb = document.getElementById('playbar');
    if (pb) {
      pb.style.setProperty('--pb-fill-color', fillColor);
      pb.style.setProperty('--pb-fill-color-mid', fillMidColor);
      pb.style.setProperty('--pb-tm-fill-color', tmFillColor);
    }
  }

  function applyDefaultPlaybarAccentVars() {
    applyPlaybarAccentVars(
      'rgba(255, 255, 255, 0.16)',
      'rgba(255, 255, 255, 0.06)',
      'rgba(255, 255, 255, 0.14)'
    );
  }

  function applyMiniAccentVars(bgColor, fillColor) {
    document.body.style.setProperty('--mini-bg-color', bgColor);
    document.body.style.setProperty('--mini-fill-color', fillColor);
    const pb = document.getElementById('playbar');
    if (pb) {
      pb.style.setProperty('--mini-bg-color', bgColor);
      pb.style.setProperty('--mini-fill-color', fillColor);
    }
  }

  function updateMiniPlayerAccent(thumbUrl) {
    const reqToken = (window._miniAccentToken = (window._miniAccentToken || 0) + 1);
    if (!thumbUrl || typeof getCoverDominantColors !== 'function') {
      applyMiniAccentVars('#181818', 'rgba(255, 255, 255, 0.14)');
      applyDefaultPlaybarAccentVars();
      if (typeof syncPlaybarProgressModeRender === 'function') syncPlaybarProgressModeRender();
      return;
    }
    getCoverDominantColors(thumbUrl).then((colors) => {
      if (reqToken !== window._miniAccentToken) return;
      const activeThumb = (state.currentTrack && (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(state.currentTrack) : state.currentTrack.thumbnail)) || '';
      if (activeThumb !== thumbUrl) return;
      const c1 = colors && colors[0];
      const m = typeof c1 === 'string' && c1.match(/(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
      if (!m || c1 === 'rgb(80, 100, 140)' || c1 === 'rgb(80, 80, 120)') {
        applyMiniAccentVars('#181818', 'rgba(255, 255, 255, 0.14)');
        applyDefaultPlaybarAccentVars();
        if (typeof syncPlaybarProgressModeRender === 'function') syncPlaybarProgressModeRender();
        return;
      }
      const rawR = parseInt(m[1], 10);
      const rawG = parseInt(m[2], 10);
      const rawB = parseInt(m[3], 10);
      let bgR = Math.round(rawR * 0.42 + 22 * 0.58);
      let bgG = Math.round(rawG * 0.42 + 22 * 0.58);
      let bgB = Math.round(rawB * 0.42 + 22 * 0.58);
      const lum = (bgR * 299 + bgG * 587 + bgB * 114) / 1000;
      if (lum > 82) {
        const scale = 82 / lum;
        bgR = Math.round(bgR * scale);
        bgG = Math.round(bgG * scale);
        bgB = Math.round(bgB * scale);
      }
      const fillR = Math.min(255, Math.round(rawR * 0.72 + 70));
      const fillG = Math.min(255, Math.round(rawG * 0.72 + 70));
      const fillB = Math.min(255, Math.round(rawB * 0.72 + 70));
      applyMiniAccentVars(
        `rgb(${bgR}, ${bgG}, ${bgB})`,
        `rgba(${fillR}, ${fillG}, ${fillB}, 0.28)`
      );
      const tmR = Math.min(255, Math.round(fillR * 0.55 + 255 * 0.45));
      const tmG = Math.min(255, Math.round(fillG * 0.55 + 255 * 0.45));
      const tmB = Math.min(255, Math.round(fillB * 0.55 + 255 * 0.45));
      applyPlaybarAccentVars(
        `rgba(${fillR}, ${fillG}, ${fillB}, 0.24)`,
        `rgba(${fillR}, ${fillG}, ${fillB}, 0.09)`,
        `rgba(${tmR}, ${tmG}, ${tmB}, 0.14)`
      );
      if (typeof syncPlaybarProgressModeRender === 'function') syncPlaybarProgressModeRender();
    }).catch(() => {
      if (reqToken !== window._miniAccentToken) return;
      applyMiniAccentVars('#181818', 'rgba(255, 255, 255, 0.14)');
      applyDefaultPlaybarAccentVars();
      if (typeof syncPlaybarProgressModeRender === 'function') syncPlaybarProgressModeRender();
    });
  }

  function getPlaybarProgressStyle() {
    let val = localStorage.getItem('devsize_playbar_progress_style') || localStorage.getItem('riff_playbar_progress_style') || 'classic';
    if (val === 'outline') {
      val = 'fill';
      localStorage.setItem('devsize_playbar_progress_style', 'fill');
      localStorage.setItem('riff_playbar_progress_style', 'fill');
    }
    return val === 'fill' ? 'fill' : 'classic';
  }
  window.getPlaybarProgressStyle = getPlaybarProgressStyle;

  var _cachedPbEl = null;
  var _cachedFillBarEl = null;
  var _cachedFillTmEl = null;
  var _lastPbTxStr = '';
  var _lastPbRatio = 0;
  var _pbResetTimer = 0;
  var _lastTmCacheKey = '';
  var _lastMiniScaleStr = '';

  function clearPlaybarFillReset() {
    if (_pbResetTimer) {
      clearTimeout(_pbResetTimer);
      _pbResetTimer = 0;
    }
    if (!_cachedFillBarEl || !_cachedFillBarEl.isConnected) {
      _cachedFillBarEl = document.getElementById('playbar-fill-bar');
    }
    if (_cachedFillBarEl) {
      _cachedFillBarEl.classList.remove('is-resetting-progress');
    }
  }

  function syncPlaybarProgressModeRender(overrideProgressRatio) {
    const mode = getPlaybarProgressStyle();
    if (mode !== 'fill') return;
    if (!_cachedPbEl || !_cachedPbEl.isConnected) _cachedPbEl = document.getElementById('playbar');
    const pb = _cachedPbEl;
    if (!pb) return;
    const audio = (el && el.nativeAudio) || document.getElementById('native-audio');
    const dur = (typeof getReliableTrackDuration === 'function' ? getReliableTrackDuration() : 0) ||
      ((audio && Number.isFinite(audio.duration) && audio.duration > 0) ? audio.duration : ((state && state.currentTrack && Number(state.currentTrack.duration)) || 0));
    let cur = (audio && Number.isFinite(audio.currentTime)) ? audio.currentTime : 0;
    if ((isDraggingScrubber || isPlaybarModeScrubbing) && state && state.scrubberDragTargetTime !== undefined) {
      cur = state.scrubberDragTargetTime;
    }
    const ratio = (isPlaybarModeScrubbing && Number.isFinite(playbarScrubRatio))
      ? Math.max(0, Math.min(1, playbarScrubRatio))
      : (Number.isFinite(overrideProgressRatio)
          ? Math.max(0, Math.min(1, overrideProgressRatio))
          : (dur > 0 ? Math.max(0, Math.min(1, cur / dur)) : 0));
    const isScrubbingNow = Boolean(isDraggingScrubber || isPlaybarModeScrubbing);
    const reduced = document.body.classList.contains('perf') ||
      document.body.classList.contains('disable-animations') ||
      document.body.classList.contains('force-reduced-motion') ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (isScrubbingNow || reduced) {
      clearPlaybarFillReset();
    } else if (!Number.isFinite(overrideProgressRatio) && (ratio - _lastPbRatio < -0.025 || (_lastPbRatio > 0.01 && ratio === 0))) {
      if (!_cachedFillBarEl || !_cachedFillBarEl.isConnected) _cachedFillBarEl = document.getElementById('playbar-fill-bar');
      if (_cachedFillBarEl) {
        _cachedFillBarEl.classList.add('is-resetting-progress');
        if (_pbResetTimer) clearTimeout(_pbResetTimer);
        _pbResetTimer = setTimeout(() => {
          _pbResetTimer = 0;
          if (_cachedFillBarEl) _cachedFillBarEl.classList.remove('is-resetting-progress');
        }, 280);
      }
    }
    _lastPbRatio = ratio;
    const txStr = ((ratio - 1) * 100).toFixed(3) + '%';
    if (txStr !== _lastPbTxStr) {
      _lastPbTxStr = txStr;
      pb.style.setProperty('--pb-progress-tx', txStr);
    }

    const trackKey = state && state.currentTrack ? ((state.currentTrack.id || state.currentTrack.title || '') + '|' + dur) : '';
    if (trackKey !== _lastTmCacheKey) {
      _lastTmCacheKey = trackKey;
      const momentTime = (state && state.currentTrack && typeof getTopMoment === 'function')
        ? getTopMoment(state.currentTrack)
        : null;
      const hasMoment = Boolean(momentTime !== null && Number.isFinite(momentTime) && dur > 0);
      const tmRatio = hasMoment ? Math.max(0.01, Math.min(0.99, momentTime / dur)) : null;
      const tmPctStr = tmRatio !== null ? (tmRatio * 100).toFixed(3) + '%' : '0%';
      pb.style.setProperty('--pb-tm-pct', tmPctStr);
      if (!_cachedFillTmEl || !_cachedFillTmEl.isConnected) _cachedFillTmEl = document.getElementById('playbar-fill-top-moment');
      const fillTmEl = _cachedFillTmEl;
      if (fillTmEl) {
        fillTmEl.classList.toggle('visible', Boolean(hasMoment));
        if (hasMoment) {
          fillTmEl.style.left = tmPctStr;
        }
      }
    }
  }
  window.syncPlaybarProgressModeRender = syncPlaybarProgressModeRender;

  function applyPlaybarProgressStyle(style) {
    const normalized = (style === 'fill' || style === 'outline') ? 'fill' : 'classic';
    localStorage.setItem('devsize_playbar_progress_style', normalized);
    localStorage.setItem('riff_playbar_progress_style', normalized);
    document.body.setAttribute('data-playbar-progress', normalized);
    document.body.classList.toggle('playbar-progress-classic', normalized === 'classic');
    document.body.classList.toggle('playbar-progress-fill', normalized === 'fill');
    document.body.classList.remove('playbar-fill');
    if (document.documentElement) {
      document.documentElement.removeAttribute('data-playbar-progress');
      document.documentElement.classList.remove('playbar-progress-fill', 'playbar-fill');
    }
    if (normalized === 'classic') {
      isPlaybarModeScrubbing = false;
      playbarScrubRatio = null;
      const pbEl = document.getElementById('playbar');
      if (pbEl) pbEl.classList.remove('pb-mode-scrubbing', 'scrubber-dragging');
    }
    _lastPbTxStr = '';
    _lastTmCacheKey = '';

    const selectEl = document.getElementById('playbar-progress-style-select');
    if (selectEl) selectEl.value = normalized;
    const menuEl = document.getElementById('playbar-progress-style-menu');
    const labelEl = document.getElementById('playbar-progress-style-label');
    if (menuEl) {
      menuEl.querySelectorAll('.m3-dropdown-option').forEach(opt => {
        const isSel = opt.dataset.value === normalized;
        opt.classList.toggle('selected', isSel);
        if (isSel && labelEl) labelEl.textContent = opt.textContent;
      });
    }

    syncPlaybarProgressModeRender();
    if (normalized === 'classic') {
      if (typeof window.resizeCanvases === 'function') window.resizeCanvases();
      hasDrawnPausedFrame = false;
      if (typeof window.startVisualizers === 'function') window.startVisualizers();
      if (typeof updateTopMomentPin === 'function') updateTopMomentPin();
      requestAnimationFrame(() => {
        if (typeof window.resizeCanvases === 'function') window.resizeCanvases();
        hasDrawnPausedFrame = false;
        if (typeof window.startVisualizers === 'function') window.startVisualizers();
        if (typeof updateTopMomentPin === 'function') updateTopMomentPin();
      });
    }
  }
  window.applyPlaybarProgressStyle = applyPlaybarProgressStyle;

  function initPlaybarProgressStyleFeature() {
    applyDefaultPlaybarAccentVars();
    const selectEl = document.getElementById('playbar-progress-style-select');
    if (selectEl && !selectEl._pbStyleBound) {
      selectEl._pbStyleBound = true;
      selectEl.addEventListener('change', (e) => applyPlaybarProgressStyle(e.target.value));
      if (typeof setupSortDropdown === 'function') {
        setupSortDropdown(
          'playbar-progress-style-dropdown',
          'playbar-progress-style-trigger',
          'playbar-progress-style-menu',
          'playbar-progress-style-label',
          selectEl
        );
      }
    }

    if (typeof updateTopMomentPin === 'function' && !updateTopMomentPin._pbModeWrapped) {
      const origUpdatePin = updateTopMomentPin;
      const wrappedUpdatePin = function(...args) {
        const res = origUpdatePin.apply(this, args);
        _lastTmCacheKey = '';
        syncPlaybarProgressModeRender();
        return res;
      };
      wrappedUpdatePin._pbModeWrapped = true;
      updateTopMomentPin = wrappedUpdatePin;
      window.updateTopMomentPin = wrappedUpdatePin;
    }

    const pb = document.getElementById('playbar');
    if (pb && !pb._pbModeSeekBound) {
      pb._pbModeSeekBound = true;
      const computeTargetTimeFromClientX = (clientX) => {
        const rect = pb.getBoundingClientRect();
        if (!rect || rect.width <= 0) return { ratio: 0, targetTime: 0, dur: 0 };
        const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        const audio = (el && el.nativeAudio) || document.getElementById('native-audio');
        const dur = (typeof getReliableTrackDuration === 'function' ? getReliableTrackDuration() : 0) ||
          ((audio && Number.isFinite(audio.duration) && audio.duration > 0) ? audio.duration : ((state.currentTrack && Number(state.currentTrack.duration)) || 0));
        const targetTime = ratio * dur;
        return { ratio, targetTime, dur };
      };

      const isInteractivePlaybarChild = (target) => {
        if (!target || !target.closest) return false;
        return Boolean(target.closest('button, a, input, select, [role="slider"], .pill-range, .sl, .playbar-left, .artwork-wrapper, #playbar-artwork-wrapper, .playbar-cover, .playbar-art, .playbar-info, .track-meta, .playbar-title, #playbar-title, .track-title, .playbar-artist, #playbar-artist, .track-artist, .artist-link-part, [data-artist], .playbar-center, .playback-controls, .playbar-right, .control-btn, .btn-play-pause, .btn-icon-pill, .mini-action-btn, .volume-control, .volume-control-group, .volume-hover-popup, .volume-slider-wrapper, #scrubber-track, .scrubber-track-container, .scrubber-bar-wrapper'));
      };

      const applyFillSeekAtClientX = (clientX, commitAudio) => {
        const { ratio, targetTime, dur } = computeTargetTimeFromClientX(clientX);
        playbarScrubRatio = ratio;
        state.scrubberDragTargetTime = targetTime;
        scrubProgress = ratio;
        const formatted = formatDuration(targetTime);
        if (el.timeCurrent && el.timeCurrent.textContent !== formatted) el.timeCurrent.textContent = formatted;
        if (el.tvkTimeCurrent && el.tvkTimeCurrent.textContent !== formatted) el.tvkTimeCurrent.textContent = formatted;
        syncPlaybarProgressModeRender(ratio);
        const audio = (el && el.nativeAudio) || document.getElementById('native-audio');
        if (commitAudio && audio && dur > 0 && Number.isFinite(targetTime)) {
          audio.currentTime = targetTime;
          if (typeof updateMediaPositionState === 'function') updateMediaPositionState();
        }
        return { ratio, targetTime, dur };
      };

      pb.addEventListener('pointerdown', (e) => {
        if (document.body.classList.contains('mini')) return;
        if (getPlaybarProgressStyle() !== 'fill') return;
        if (e.button !== 0) return;
        if (isInteractivePlaybarChild(e.target)) return;

        e.stopPropagation();
        window._suppressPlaybarTvkOpenUntil = performance.now() + 600;
        isPlaybarModeScrubbing = true;
        clearPlaybarFillReset();
        pb.classList.add('pb-mode-scrubbing', 'scrubber-dragging');
        applyFillSeekAtClientX(e.clientX, true);
      }, true);

      pb.addEventListener('click', (e) => {
        if (document.body.classList.contains('mini')) return;
        if (getPlaybarProgressStyle() !== 'fill') return;
        if (isInteractivePlaybarChild(e.target)) return;
        e.stopPropagation();
        e.preventDefault();
      }, true);

      window.addEventListener('pointermove', (e) => {
        if (!isPlaybarModeScrubbing) return;
        window._suppressPlaybarTvkOpenUntil = performance.now() + 600;
        applyFillSeekAtClientX(e.clientX, true);
      });

      const finishPlaybarModeScrub = (e) => {
        if (!isPlaybarModeScrubbing) return;
        window._suppressPlaybarTvkOpenUntil = performance.now() + 500;
        const { ratio } = applyFillSeekAtClientX(e.clientX, true);
        isPlaybarModeScrubbing = false;
        playbarScrubRatio = null;
        state.scrubberDragTargetTime = undefined;
        pb.classList.remove('pb-mode-scrubbing', 'scrubber-dragging');
        scrubProgress = ratio;
        syncPlaybarProgressModeRender(ratio);
      };

      window.addEventListener('pointerup', finishPlaybarModeScrub);
      window.addEventListener('pointercancel', finishPlaybarModeScrub);

      pb.addEventListener('contextmenu', (e) => {
        if (document.body.classList.contains('mini')) return;
        if (getPlaybarProgressStyle() !== 'fill') return;
        if (isInteractivePlaybarChild(e.target)) return;
        if (!state.currentTrack) return;
        e.preventDefault();
        e.stopPropagation();
        const { targetTime } = computeTargetTimeFromClientX(e.clientX);
        openTrackContextMenu(e, state.currentTrack, { timestamp: targetTime });
      });
    }

    applyPlaybarProgressStyle(getPlaybarProgressStyle());
  }

  function syncMiniProgressFromAudio() {
    if (isMiniScrubbing) return;
    if (!document.body.classList.contains('mini')) return;
    if (!_cachedPbEl || !_cachedPbEl.isConnected) _cachedPbEl = document.getElementById('playbar');
    const pb = _cachedPbEl;
    if (!pb) return;
    const audio = el.nativeAudio || document.getElementById('native-audio');
    const dur = (audio && Number.isFinite(audio.duration) && audio.duration > 0)
      ? audio.duration
      : (state.currentTrack && Number(state.currentTrack.duration)) || 0;
    const cur = (audio && Number.isFinite(audio.currentTime)) ? audio.currentTime : 0;
    const ratio = dur > 0 ? Math.max(0, Math.min(1, cur / dur)) : 0;
    const scaleStr = ratio.toFixed(4);
    if (scaleStr !== _lastMiniScaleStr) {
      _lastMiniScaleStr = scaleStr;
      pb.style.setProperty('--mini-progress-scale', scaleStr);
    }
    if (typeof window.updateAudioBufferUI === 'function') {
      window.updateAudioBufferUI();
    }
  }

  function initMiniCapsuleInteractions() {
    const pb = document.getElementById('playbar');
    const audio = el.nativeAudio || document.getElementById('native-audio');
    if (audio && !audio._miniProgressBound) {
      audio._miniProgressBound = true;
      audio.addEventListener('timeupdate', syncMiniProgressFromAudio);
      audio.addEventListener('progress', syncMiniProgressFromAudio);
      audio.addEventListener('canplay', syncMiniProgressFromAudio);
      audio.addEventListener('playing', syncMiniProgressFromAudio);
      audio.addEventListener('seeking', syncMiniProgressFromAudio);
      audio.addEventListener('seeked', syncMiniProgressFromAudio);
      audio.addEventListener('loadedmetadata', syncMiniProgressFromAudio);
      audio.addEventListener('durationchange', syncMiniProgressFromAudio);
      audio.addEventListener('emptied', () => {
        _lastMiniScaleStr = '0';
        _lastPbTxStr = '';
        _lastTmCacheKey = '';
        if (pb) {
          pb.style.setProperty('--mini-progress-scale', '0');
          pb.style.setProperty('--buffered-pct', '0%');
        }
        if (typeof window.resetAudioBufferUI === 'function') {
          window.resetAudioBufferUI();
        }
      });
    }
    if (pb && !pb._miniScrubBound) {
      pb._miniScrubBound = true;
      const seekAtClientX = (clientX) => {
        const rect = pb.getBoundingClientRect();
        if (!rect || rect.width <= 0) return;
        const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        const scaleStr = ratio.toFixed(4);
        _lastMiniScaleStr = scaleStr;
        pb.style.setProperty('--mini-progress-scale', scaleStr);
        const a = el.nativeAudio || document.getElementById('native-audio');
        const dur = (a && Number.isFinite(a.duration) && a.duration > 0)
          ? a.duration
          : (state.currentTrack && Number(state.currentTrack.duration)) || 0;
        if (a && dur > 0) {
          a.currentTime = ratio * dur;
        }
      };
      pb.addEventListener('pointerdown', (e) => {
        if (!document.body.classList.contains('mini')) return;
        if (e.button !== 0) return;
        if (e.target && e.target.closest('button')) return;
        isMiniScrubbing = true;
        pb.classList.add('is-scrubbing');
        try { pb.setPointerCapture(e.pointerId); } catch (_) {}
        seekAtClientX(e.clientX);
      });
      pb.addEventListener('pointermove', (e) => {
        if (!isMiniScrubbing) return;
        seekAtClientX(e.clientX);
      });
      const endScrub = (e) => {
        if (!isMiniScrubbing) return;
        isMiniScrubbing = false;
        pb.classList.remove('is-scrubbing');
        try { pb.releasePointerCapture(e.pointerId); } catch (_) {}
        syncMiniProgressFromAudio();
      };
      pb.addEventListener('pointerup', endScrub);
      pb.addEventListener('pointercancel', endScrub);
    }
  }

  function checkCompactLayout() {
    const isMini = window.innerWidth <= 520;
    document.documentElement.classList.toggle('mini', isMini);
    document.body.classList.toggle('mini', isMini);
    document.body.classList.remove('mini-lyrics-on');
    if (isMini) {
      initMiniCapsuleInteractions();
      syncMiniProgressFromAudio();
      const thumb = state.currentTrack && typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(state.currentTrack) : '';
      updateMiniPlayerAccent(thumb);
    } else if (typeof m3cStart === 'function') {
      m3cStart();
    }
  }
  window.addEventListener('resize', checkCompactLayout);
  if (window.electronAPI && window.electronAPI.onMiniWindowState) {
    window.electronAPI.onMiniWindowState((isMini) => {
      document.documentElement.classList.toggle('mini', !!isMini);
      document.body.classList.toggle('mini', !!isMini);
      document.body.classList.remove('mini-lyrics-on');
      if (isMini) {
        initMiniCapsuleInteractions();
        syncMiniProgressFromAudio();
        const thumb = state.currentTrack && typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(state.currentTrack) : '';
        updateMiniPlayerAccent(thumb);
      } else if (typeof m3cStart === 'function') {
        m3cStart();
      }
    });
  }
  checkCompactLayout();
  initMiniCapsuleInteractions();
  initPlaybarProgressStyleFeature();

  async function toggleMiniWindow() {
    if (window.electronAPI && window.electronAPI.toggleMiniWindow) {
      await window.electronAPI.toggleMiniWindow();
    }
  }
  window.toggleMiniWindow = toggleMiniWindow;
  window.renderMiniLyrics = renderMiniLyrics;
  window.updateMiniLyricsHighlight = updateMiniLyricsHighlight;
  window.setSyncedLyrics = (lyrics) => { state.syncedLyrics = lyrics; };

  var btnMiniPlayer = document.getElementById('btn-mini-player');
  if (btnMiniPlayer) {
    btnMiniPlayer.addEventListener('click', () => {
      toggleMiniWindow();
    });
  }

  var btnMiniPlayerBack = document.getElementById('btn-mini-player-back');
  if (btnMiniPlayerBack) {
    btnMiniPlayerBack.addEventListener('click', () => {
      toggleMiniWindow();
    });
  }

  var btnMiniExpand = document.getElementById('btn-mini-expand');
  if (btnMiniExpand) {
    btnMiniExpand.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleMiniWindow();
    });
  }

  var btnMiniPin = document.getElementById('btn-mini-pin');
  function syncMiniPinButtonUI(pinned) {
    if (!btnMiniPin) return;
    const isPinned = !!pinned;
    btnMiniPin.classList.toggle('active', isPinned);
    btnMiniPin.setAttribute('data-tooltip', isPinned ? 'Pinned always on top' : 'Pin always on top');
    btnMiniPin.setAttribute('aria-label', isPinned ? 'Pinned always on top' : 'Pin always on top');
  }
  if (btnMiniPin) {
    if (window.electronAPI && typeof window.electronAPI.getAlwaysOnTop === 'function') {
      window.electronAPI.getAlwaysOnTop().then((pinned) => {
        syncMiniPinButtonUI(pinned);
      }).catch(() => {});
    }
    if (window.electronAPI && typeof window.electronAPI.onAlwaysOnTopState === 'function') {
      window.electronAPI.onAlwaysOnTopState((pinned) => {
        syncMiniPinButtonUI(pinned);
      });
    }
    btnMiniPin.addEventListener('click', async (e) => {
      e.stopPropagation();
      const next = !btnMiniPin.classList.contains('active');
      syncMiniPinButtonUI(next);
      if (window.electronAPI && typeof window.electronAPI.setAlwaysOnTop === 'function') {
        try {
          const actual = await window.electronAPI.setAlwaysOnTop(next);
          syncMiniPinButtonUI(actual);
        } catch (_) {}
      }
    });
  }

  var btnMiniClose = document.getElementById('btn-mini-close');
  if (btnMiniClose && window.electronAPI && window.electronAPI.closeWindow) {
    btnMiniClose.addEventListener('click', () => {
      window.electronAPI.closeWindow();
    });
  }

  var btnAutoMiniMinimize = document.getElementById('btn-auto-mini-minimize');
  if (btnAutoMiniMinimize) {
    const savedAutoMini = localStorage.getItem('riff_auto_mini_minimize');
    const initialAutoMini = savedAutoMini === null ? true : (savedAutoMini !== '0' && savedAutoMini !== 'false');
    btnAutoMiniMinimize.classList.toggle('active', initialAutoMini);
    btnAutoMiniMinimize.setAttribute('aria-pressed', initialAutoMini ? 'true' : 'false');
    if (window.electronAPI && window.electronAPI.setAutoMiniOnMinimize) {
      window.electronAPI.setAutoMiniOnMinimize(initialAutoMini);
    }
    if (savedAutoMini === null && window.electronAPI && window.electronAPI.getAutoMiniOnMinimize) {
      window.electronAPI.getAutoMiniOnMinimize().then((val) => {
        const on = val !== false;
        btnAutoMiniMinimize.classList.toggle('active', on);
        btnAutoMiniMinimize.setAttribute('aria-pressed', on ? 'true' : 'false');
        localStorage.setItem('riff_auto_mini_minimize', on ? '1' : '0');
        if (window.electronAPI && window.electronAPI.setAutoMiniOnMinimize) {
          window.electronAPI.setAutoMiniOnMinimize(on);
        }
      }).catch(() => {});
    }
    btnAutoMiniMinimize.addEventListener('click', () => {
      const nextOn = !btnAutoMiniMinimize.classList.contains('active');
      btnAutoMiniMinimize.classList.toggle('active', nextOn);
      btnAutoMiniMinimize.setAttribute('aria-pressed', nextOn ? 'true' : 'false');
      localStorage.setItem('riff_auto_mini_minimize', nextOn ? '1' : '0');
      if (typeof window.flushSync === 'function') window.flushSync();
      if (window.electronAPI && window.electronAPI.setAutoMiniOnMinimize) {
        window.electronAPI.setAutoMiniOnMinimize(nextOn);
      }
    });
  }

  var knownAudioOutputIds = new Set();
  var currentAudioOutputDeviceId = localStorage.getItem('riff_audio_output_device') || 'default';

  async function applyAudioOutputDevice(deviceId) {
    currentAudioOutputDeviceId = deviceId || 'default';
    try {
      localStorage.setItem('riff_audio_output_device', currentAudioOutputDeviceId);
    } catch (_) {}

    const targetId = (deviceId === 'default' || !deviceId) ? '' : deviceId;

    if (el.nativeAudio && typeof el.nativeAudio.setSinkId === 'function') {
      try {
        await el.nativeAudio.setSinkId(targetId);
      } catch (e) {
        console.warn('Failed to set sink ID on nativeAudio:', e);
      }
    }
    if (window.audioEngine && window.audioEngine.ctx && typeof window.audioEngine.ctx.setSinkId === 'function') {
      try {
        await window.audioEngine.ctx.setSinkId(targetId);
      } catch (_) {}
    }

    const labelEl = document.getElementById('audio-output-label');
    const menuEl = document.getElementById('audio-output-menu');
    if (menuEl) {
      let foundLabel = null;
      menuEl.querySelectorAll('.m3-dropdown-option').forEach(opt => {
        const isMatch = (opt.dataset.value === currentAudioOutputDeviceId) ||
                        (opt.dataset.value === '' && currentAudioOutputDeviceId === 'default') ||
                        (opt.dataset.value === 'default' && currentAudioOutputDeviceId === '');
        if (isMatch) {
          opt.classList.add('selected');
          foundLabel = opt.textContent;
        } else {
          opt.classList.remove('selected');
        }
      });
      if (labelEl && foundLabel) {
        labelEl.textContent = foundLabel;
      }
    }
  }

  async function refreshAudioOutputDevices() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const audioOutputs = devices.filter(d => d.kind === 'audiooutput');
      knownAudioOutputIds = new Set(audioOutputs.map(d => d.deviceId));

      const dropdown = document.getElementById('audio-output-dropdown');
      const label = document.getElementById('audio-output-label');
      const menu = document.getElementById('audio-output-menu');

      if (menu) {
        menu.innerHTML = '';

        const defaultOpt = document.createElement('button');
        defaultOpt.type = 'button';
        const isDefault = (!currentAudioOutputDeviceId || currentAudioOutputDeviceId === 'default' || currentAudioOutputDeviceId === '');
        defaultOpt.className = 'm3-dropdown-option' + (isDefault ? ' selected' : '');
        defaultOpt.dataset.value = 'default';
        defaultOpt.textContent = 'System default';
        defaultOpt.addEventListener('click', (e) => {
          e.stopPropagation();
          applyAudioOutputDevice('default');
          if (dropdown) dropdown.classList.remove('open');
        });
        menu.appendChild(defaultOpt);

        let foundActive = isDefault;
        let activeLabel = 'System default';

        audioOutputs.forEach(device => {
          if (!device.deviceId || device.deviceId === 'default') return;
          const opt = document.createElement('button');
          opt.type = 'button';
          const isSel = (device.deviceId === currentAudioOutputDeviceId);
          if (isSel) {
            foundActive = true;
            activeLabel = device.label || `Speaker (${device.deviceId.slice(0, 5)})`;
          }
          opt.className = 'm3-dropdown-option' + (isSel ? ' selected' : '');
          opt.dataset.value = device.deviceId;
          opt.textContent = device.label || `Speaker (${device.deviceId.slice(0, 5)})`;
          opt.addEventListener('click', (e) => {
            e.stopPropagation();
            applyAudioOutputDevice(device.deviceId);
            if (dropdown) dropdown.classList.remove('open');
          });
          menu.appendChild(opt);
        });

        if (label) {
          label.textContent = activeLabel;
        }
      }
    } catch (err) {
      console.warn('Failed to enumerate audio output devices:', err);
    }
  }

  var audioOutputDropdown = document.getElementById('audio-output-dropdown');
  var audioOutputTrigger = document.getElementById('audio-output-trigger');
  if (audioOutputTrigger && audioOutputDropdown) {
    audioOutputTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      audioOutputDropdown.classList.toggle('open');
    });
    document.addEventListener('click', () => {
      audioOutputDropdown.classList.remove('open');
    });
  }

  if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
    navigator.mediaDevices.addEventListener('devicechange', async () => {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const audioOutputs = devices.filter(d => d.kind === 'audiooutput');
        const currentIds = new Set(audioOutputs.map(d => d.deviceId));

        const decreased = (knownAudioOutputIds.size > 0 && audioOutputs.length < knownAudioOutputIds.size);
        const activeLost = (currentAudioOutputDeviceId && currentAudioOutputDeviceId !== 'default' && !currentIds.has(currentAudioOutputDeviceId));

        if (state.isPlaying && (decreased || activeLost)) {
          if (typeof pauseSmooth === 'function') {
            pauseSmooth();
          } else if (el.nativeAudio) {
            el.nativeAudio.pause();
          }
        }

        await refreshAudioOutputDevices();
      } catch (e) {
        console.warn('devicechange error:', e);
      }
    });
  }

  refreshAudioOutputDevices().then(() => {
    if (currentAudioOutputDeviceId && currentAudioOutputDeviceId !== 'default') {
      applyAudioOutputDevice(currentAudioOutputDeviceId);
    }
  });


  function isTextInput(target) {
    if (!target) return false;
    const tag = (target.tagName || '').toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!target.isContentEditable;
  }

  function adjustVolume(delta) {
    state.volume = Math.max(0, Math.min(1, Math.round((state.volume + delta) * 100) / 100));
    state.isMuted = false;
    if (el.volumeSlider) el.volumeSlider.value = state.volume;
    syncVolumeMuteUI();
    persistVolumeState();
    applyAudioSettings();
  }

  var defaultShortcuts = {
    playPause: { code: 'Space', ctrl: false, shift: false, alt: false },
    next: { code: 'ArrowRight', ctrl: true, shift: false, alt: false },
    previous: { code: 'ArrowLeft', ctrl: true, shift: false, alt: false },
    seekForward: { code: 'ArrowRight', ctrl: false, shift: true, alt: false },
    seekBack: { code: 'ArrowLeft', ctrl: false, shift: true, alt: false },
    volumeUp: { code: 'ArrowUp', ctrl: true, shift: false, alt: false },
    volumeDown: { code: 'ArrowDown', ctrl: true, shift: false, alt: false },
    mute: { code: 'KeyM', ctrl: false, shift: false, alt: false },
    shuffle: { code: 'KeyH', ctrl: false, shift: false, alt: false },
    repeat: { code: 'KeyR', ctrl: false, shift: false, alt: false },
    lyrics: { code: 'KeyL', ctrl: false, shift: false, alt: false },
    karaoke: { code: 'KeyF', ctrl: false, shift: false, alt: false },
    miniPlayer: { code: 'KeyP', ctrl: false, shift: false, alt: false },
    search: { code: 'KeyK', ctrl: true, shift: false, alt: false }
  };

  var shortcutMetadata = [
    { key: 'playPause', label: 'Play / Pause' },
    { key: 'next', label: 'Next' },
    { key: 'previous', label: 'Previous' },
    { key: 'seekForward', label: 'Seek +5s' },
    { key: 'seekBack', label: 'Seek -5s' },
    { key: 'volumeUp', label: 'Volume +5%' },
    { key: 'volumeDown', label: 'Volume -5%' },
    { key: 'mute', label: 'Mute / Unmute' },
    { key: 'shuffle', label: 'Shuffle' },
    { key: 'repeat', label: 'Repeat' },
    { key: 'lyrics', label: 'Lyrics' },
    { key: 'karaoke', label: 'TV Karaoke' },
    { key: 'miniPlayer', label: 'Mini player' },
    { key: 'search', label: 'Search' }
  ];

  var activeShortcuts = { ...defaultShortcuts };
  try {
    const rawShortcuts = localStorage.getItem('riff_keyboard_shortcuts');
    if (rawShortcuts) {
      const parsed = JSON.parse(rawShortcuts);
      if (parsed && typeof parsed === 'object') {
        for (const k of Object.keys(defaultShortcuts)) {
          if (parsed[k] && parsed[k].code) {
            activeShortcuts[k] = {
              code: String(parsed[k].code),
              ctrl: !!parsed[k].ctrl,
              shift: !!parsed[k].shift,
              alt: !!parsed[k].alt
            };
          }
        }
      }
    }
  } catch (_) {}

  function areShortcutsDisabled() {
    return localStorage.getItem('riff_shortcuts_disabled') === '1';
  }

  function setShortcutsDisabled(disabled) {
    try {
      localStorage.setItem('riff_shortcuts_disabled', disabled ? '1' : '0');
    } catch (_) {}
    if (typeof window.flushSync === 'function') window.flushSync();
  }

  function saveCustomShortcuts() {
    try {
      localStorage.setItem('riff_keyboard_shortcuts', JSON.stringify(activeShortcuts));
    } catch (_) {}
  }

  function formatShortcutBadge(binding) {
    if (!binding || !binding.code) return 'None';
    const parts = [];
    if (binding.ctrl) parts.push('Ctrl');
    if (binding.alt) parts.push('Alt');
    if (binding.shift) parts.push('Shift');
    let c = binding.code;
    if (c === 'Space') c = 'Space';
    else if (c === 'ArrowRight') c = '→';
    else if (c === 'ArrowLeft') c = '←';
    else if (c === 'ArrowUp') c = '↑';
    else if (c === 'ArrowDown') c = '↓';
    else if (c === 'Escape') c = 'Esc';
    else if (c.startsWith('Key')) c = c.slice(3);
    else if (c.startsWith('Digit')) c = c.slice(5);
    else if (c.startsWith('Numpad')) c = 'Num ' + c.slice(6);
    parts.push(c);
    return parts.join(' + ');
  }

  function shortcutMatches(event, binding) {
    if (!binding || event.code !== binding.code) return false;
    return (event.ctrlKey || event.metaKey) === binding.ctrl &&
      event.shiftKey === binding.shift &&
      event.altKey === binding.alt;
  }

  window.runKeyboardShortcut = runKeyboardShortcut;
  function runKeyboardShortcut(event) {
    if (areShortcutsDisabled()) return false;
    if (isTextInput(event.target) && !event.ctrlKey && !event.metaKey && !event.altKey) return false;
    if (isTextInput(event.target) && /^Arrow/.test(event.code) &&
        (event.ctrlKey || event.metaKey || event.shiftKey)) return false;
    if (document.querySelector('.modal-backdrop:not(.hidden):not(#sync-mode-overlay)')) return false;

    if (event.code === 'MediaPlayPause' || event.key === 'MediaPlayPause') {
      togglePlayPause();
      return true;
    }
    if (event.code === 'MediaTrackNext' || event.key === 'MediaTrackNext') {
      playNext();
      return true;
    }
    if (event.code === 'MediaTrackPrevious' || event.key === 'MediaTrackPrevious') {
      playPrev();
      return true;
    }
    if (event.code === 'MediaStop' || event.key === 'MediaStop') {
      if (state.isPlaying) pauseSmooth();
      return true;
    }

    const isMod = event.ctrlKey || event.metaKey;
    if (isMod && (event.shiftKey || event.altKey)) {
      if (event.code === 'Space') { togglePlayPause(); return true; }
      if (event.code === 'ArrowRight') { playNext(); return true; }
      if (event.code === 'ArrowLeft') { playPrev(); return true; }
      if (event.code === 'ArrowUp') {
        const audio = (state.secondaryAudio && !state.secondaryAudio.paused) ? state.secondaryAudio : el.nativeAudio;
        if (audio) audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 5);
        return true;
      }
      if (event.code === 'ArrowDown') {
        const audio = (state.secondaryAudio && !state.secondaryAudio.paused) ? state.secondaryAudio : el.nativeAudio;
        if (audio) audio.currentTime = Math.max(0, audio.currentTime - 5);
        return true;
      }
    }

    const action = Object.keys(activeShortcuts).find(key => shortcutMatches(event, activeShortcuts[key]));
    if (!action) return false;
    if (action === 'playPause') {
      if (syncState && syncState.active) {
        if (syncState.currentIndex < syncState.lines.length) {
          handleSyncLineClick(syncState.currentIndex);
        }
      } else {
        togglePlayPause();
      }
    } else if (action === 'next') {
      playNext();
    } else if (action === 'previous') {
      playPrev();
    } else if (action === 'seekForward' && el.nativeAudio) {
      el.nativeAudio.currentTime = Math.min(el.nativeAudio.duration || 0, el.nativeAudio.currentTime + 5);
    } else if (action === 'seekBack' && el.nativeAudio) {
      el.nativeAudio.currentTime = Math.max(0, el.nativeAudio.currentTime - 5);
    } else if (action === 'volumeUp') {
      adjustVolume(0.05);
    } else if (action === 'volumeDown') {
      adjustVolume(-0.05);
    } else if (action === 'mute') {
      if (el.btnVolumeMute) el.btnVolumeMute.click();
    } else if (action === 'shuffle') {
      if (typeof window.toggleShuffle === 'function') window.toggleShuffle();
    } else if (action === 'repeat') {
      if (typeof window.toggleRepeat === 'function') window.toggleRepeat();
    } else if (action === 'lyrics') {
      if (el.btnToggleLyricsPanel) el.btnToggleLyricsPanel.click();
    } else if (action === 'karaoke') {
      if (typeof openTvKaraoke === 'function') openTvKaraoke();
    } else if (action === 'miniPlayer') {
      if (typeof toggleMiniWindow === 'function') toggleMiniWindow();
    } else if (action === 'search') {
      if (typeof openQuickSearch === 'function') {
        openQuickSearch();
      } else if (el.searchInput) {
        el.searchInput.focus();
        el.searchInput.select();
      }
    }
    return true;
  }

  window.addEventListener('keyup', (e) => {
    if (!areShortcutsDisabled() && e.code === 'Space' && !isTextInput(e.target)) {
      e.preventDefault();
    }
  }, true);

  window.addEventListener('keydown', (e) => {
    if (!areShortcutsDisabled() && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyK') {
      e.preventDefault();
      e.stopPropagation();
      if (typeof toggleQuickSearch === 'function') toggleQuickSearch();
      return;
    }

    const inInput = isTextInput(e.target);

    if (e.code === 'Escape' || e.key === 'Escape') {
      if (typeof closeCompactSidebarPopovers === 'function' && activeCompactSidebarPopover) {
        e.preventDefault();
        closeCompactSidebarPopovers();
        return;
      }
      if (typeof isQuickSearchOpen === 'function' && isQuickSearchOpen()) {
        e.preventDefault();
        closeQuickSearch();
        return;
      }
      if (el.viewSettings && el.viewSettings.classList.contains('active')) {
        e.preventDefault();
        closeSettingsModal();
        return;
      }
      if (syncState && syncState.active) {
        e.preventDefault();
        closeSyncMode();
        return;
      }
      const openModals = Array.from(document.querySelectorAll('.modal-backdrop:not(.hidden)'));
      if (openModals.length > 0) {
        const topModal = openModals[openModals.length - 1];
        if (topModal.id === 'tools-install-modal' && (!state || !state.toolsReady)) {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        closeModal(topModal);
        return;
      }
      const tvkPanel = document.getElementById('tvk-panel');
      if (state.isTvKaraokeOpen && tvkPanel && tvkPanel.classList.contains('open')) {
        e.preventDefault();
        tvkPanel.classList.remove('open');
        const btnSettings = document.getElementById('btn-tvk-settings');
        if (btnSettings) btnSettings.classList.remove('open');
        resetTvIdleTimer();
        return;
      }
      if (state.isTvKaraokeOpen && typeof closeTvKaraoke === 'function') {
        e.preventDefault();
        closeTvKaraoke();
        return;
      }
      if (inInput) {
        e.preventDefault();
        e.target.blur();
        return;
      }
      if (state.currentView === 'album') {
        e.preventDefault();
        const target = (state.previousView && state.previousView !== 'album') ? state.previousView : 'discover';
        switchView(target);
        return;
      }
      if (state.currentView === 'artist') {
        e.preventDefault();
        const target = (state.previousView && state.previousView !== 'artist') ? state.previousView : 'discover';
        switchView(target);
        return;
      }
      return;
    }

    if (inInput) {
      if ((e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') && (e.ctrlKey || e.metaKey || e.shiftKey)) {
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        return;
      }
    }

  }, true);

  function showTopAppMenu(e) {
    if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
    showInAppContextMenu(e, [
      {
        label: typeof t === 'function' ? t('Settings') : 'Settings',
        icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>',
        action: () => openSettingsModal('interface')
      },
      {
        label: typeof t === 'function' ? t('Account') : 'Account',
        icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
        action: () => openSettingsModal('account')
      }
    ]);
  }

  var btnTopProfileMenu = document.getElementById('btn-top-profile-menu');
  if (btnTopProfileMenu) {
    btnTopProfileMenu.addEventListener('click', showTopAppMenu);
  }
  var btnTopNavMenu = document.getElementById('btn-top-nav-menu');
  if (btnTopNavMenu) {
    btnTopNavMenu.addEventListener('click', showTopAppMenu);
  }

  var btnNavBack = document.getElementById('btn-nav-back');
  if (btnNavBack) {
    btnNavBack.addEventListener('click', () => {
      pageNavHistory.back();
    });
  }
  var btnNavForward = document.getElementById('btn-nav-forward');
  if (btnNavForward) {
    btnNavForward.addEventListener('click', () => {
      pageNavHistory.forward();
    });
  }

  window.addEventListener('mouseup', (e) => {
    if (e.button === 3) {
      e.preventDefault();
      pageNavHistory.back();
    } else if (e.button === 4) {
      e.preventDefault();
      pageNavHistory.forward();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (areShortcutsDisabled()) return;
    if (e.altKey && e.key === 'ArrowLeft') {
      e.preventDefault();
      pageNavHistory.back();
    } else if (e.altKey && e.key === 'ArrowRight') {
      e.preventDefault();
      pageNavHistory.forward();
    }
  });

  if (pageNavHistory) {
    pageNavHistory.updateButtons();
  }

  var linkImportBtns = document.querySelectorAll('.btn-open-link-import, #btn-open-link-import');
  linkImportBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const fromCpm = !!btn.closest('#create-playlist-modal');
      document.getElementById('create-playlist-modal')?.classList.add('hidden');
      if (btn.dataset.platform && !['deezer', 'tiktok', 'vk', 'yandex'].includes(btn.dataset.platform)) setPlatform(btn.dataset.platform, false);
      openLinkImportModal(btn.dataset.platform || '');
      if (fromCpm) {
        const card = document.querySelector('#link-import-modal .dialog-card');
        if (card) {
          card.classList.remove('cpm-slide-from-right');
          void card.offsetWidth;
          card.classList.add('cpm-slide-from-right');
          setTimeout(() => card.classList.remove('cpm-slide-from-right'), 250);
        }
      }
    });
  });
  if (btnCancelLinkImport) btnCancelLinkImport.addEventListener('click', closeLinkImportModal);
  if (btnConfirmLinkImport) btnConfirmLinkImport.addEventListener('click', handleLinkImportAction);
  if (linkImportUrl) {
    linkImportUrl.addEventListener('input', () => clearImportError(linkImportError));
    linkImportUrl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleLinkImportAction();
      }
    });
  }

  var trackToDownload = null;
  var downloadBatch = null;
  var selectedFormat = localStorage.getItem('riff_download_format') || 'mp3';
  var selectedQuality = '0';


  function renderMyWaveChips(profile) {
    const chipsContainer = document.getElementById('my-wave-chips');
    if (chipsContainer) chipsContainer.innerHTML = '';
  }

  var dominantColorsCache = new Map();

  function getCoverDominantColors(url) {
    if (Array.isArray(url)) {
      url = url.find(u => typeof u === 'string' && u.trim()) || '';
    }
    if (!url || typeof url !== 'string') return Promise.resolve(['rgb(80, 80, 120)', 'rgb(120, 80, 100)']);
    if (dominantColorsCache.has(url)) {
      return Promise.resolve(dominantColorsCache.get(url));
    }
    const loadUrl = (/^https?:\/\//i.test(url) && !/^(https?:\/\/)?(127\.0\.0\.1|localhost)/i.test(url) && state.serverPort)
      ? `http://127.0.0.1:${state.serverPort}/api/image-proxy?url=${encodeURIComponent(url)}`
      : url;

    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'Anonymous';
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 32;
          canvas.height = 32;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, 32, 32);
          const data = ctx.getImageData(0, 0, 32, 32).data;

          const buckets = new Map();
          for (let i = 0; i < data.length; i += 4) {
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            const maxC = Math.max(r, g, b);
            const minC = Math.min(r, g, b);
            const delta = maxC - minC;
            const saturation = maxC > 0 ? (delta / maxC) : 0;
            const brightness = (r * 299 + g * 587 + b * 114) / 1000;
            if (brightness < 25 || brightness > 235) continue;

            const qr = Math.round(r / 32) * 32;
            const qg = Math.round(g / 32) * 32;
            const qb = Math.round(b / 32) * 32;
            const key = `${qr},${qg},${qb}`;
            const weight = 1 + Math.round(saturation * 4);
            buckets.set(key, (buckets.get(key) || 0) + weight);
          }

          const sorted = Array.from(buckets.entries()).sort((a, b) => b[1] - a[1]);
          const c1 = sorted[0] ? `rgb(${sorted[0][0]})` : 'rgb(80, 100, 140)';
          const c2 = sorted[1] ? `rgb(${sorted[1][0]})` : sorted[0] ? `rgb(${sorted[0][0]})` : 'rgb(140, 80, 100)';

          const result = [c1, c2];
          dominantColorsCache.set(url, result);
          boundMap(dominantColorsCache, 20);
          canvas.width = 0;
          canvas.height = 0;
          img.onload = null;
          img.onerror = null;
          img.src = '';
          resolve(result);
        } catch (e) {
          const fallback = ['rgb(80, 100, 140)', 'rgb(140, 80, 100)'];
          dominantColorsCache.set(url, fallback);
          boundMap(dominantColorsCache, 20);
          img.onload = null;
          img.onerror = null;
          resolve(fallback);
        }
      };
      img.onerror = () => {
        if (img.crossOrigin) {
          img.crossOrigin = null;
          img.src = loadUrl;
          return;
        }
        const fallback = ['rgb(80, 100, 140)', 'rgb(140, 80, 100)'];
        dominantColorsCache.set(url, fallback);
        boundMap(dominantColorsCache, 20);
        img.onload = null;
        img.onerror = null;
        resolve(fallback);
      };
      img.src = loadUrl;
    });
  }

  function attachCardTextHoverScroll(cardEl, targets) {
    if (!cardEl || !Array.isArray(targets) || targets.length === 0) return;
    const prepared = [];
    for (const el of targets) {
      if (!el) continue;
      let inner = el.querySelector(':scope > .home-marquee-inner');
      if (!inner) {
        const text = el.textContent || '';
        el.textContent = '';
        inner = document.createElement('span');
        inner.className = 'home-marquee-inner';
        inner.textContent = text;
        el.appendChild(inner);
      }
      el.classList.add('home-marquee-wrap');
      prepared.push({ wrap: el, inner });
    }
    if (prepared.length === 0) return;

    const resetScroll = () => {
      for (let i = 0; i < prepared.length; i++) {
        const { wrap, inner } = prepared[i];
        wrap.classList.remove('is-hover-scrolling');
        inner.style.transition = 'transform 0.42s cubic-bezier(0.22, 1, 0.36, 1)';
        inner.style.transform = 'translate3d(0, 0, 0)';
      }
    };

    const startScroll = () => {
      for (let i = 0; i < prepared.length; i++) {
        const { wrap, inner } = prepared[i];
        const delta = inner.scrollWidth - wrap.clientWidth;
        if (delta > 1) {
          const dist = Math.ceil(delta);
          const dur = Math.max(1.8, Math.min(12, dist / 38));
          wrap.classList.add('is-hover-scrolling', 'fade-overflow', 'fade-end', 'is-overflowing');
          inner.style.transition = `transform ${dur.toFixed(2)}s linear 0.16s`;
          inner.style.transform = `translate3d(-${dist}px, 0, 0)`;
        }
      }
    };

    if (!cardEl._homeMarqueeBound) {
      cardEl._homeMarqueeBound = true;
      cardEl.addEventListener('mouseenter', startScroll);
      cardEl.addEventListener('mouseleave', resetScroll);
    }
  }
  window.attachCardTextHoverScroll = attachCardTextHoverScroll;

  var titleOverflowSelector = '#right-panel-title, #right-panel-artist, #playbar-title, #playbar-artist, .riff-slot-in, .sp-card-title, .sp-card-sub, .sp-tile-title, .sp-tile-sub, .sp-fade, .search-album-title, .track-row-title, .track-title-text, .playlist-item-name, .fav-artist-name, .my-wave-focused-title, .my-wave-focused-artist, .m3-dropdown-label, .m3-dropdown-trigger > span, .hd-card-title, .hd-card-sub, .comm-card-sub';

  var _overflowRaf = null;
  var _overflowPendingElements = new Set();

  function flushOverflowChecks() {
    _overflowRaf = null;
    if (_overflowPendingElements.size === 0) return;
    const elements = Array.from(_overflowPendingElements);
    _overflowPendingElements.clear();

    
    const results = [];
    for (let i = 0; i < elements.length; i++) {
      const node = elements[i];
      if (!node || !node.isConnected) continue;
      const isOver = node.scrollWidth > (node.clientWidth + 1);
      results.push({ node, isOver });
    }

    
    for (let i = 0; i < results.length; i++) {
      const { node, isOver } = results[i];
      node.classList.toggle('fade-overflow', isOver);
      node.classList.toggle('fade-end', isOver);
      node.classList.toggle('is-overflowing', isOver);
    }
  }

  function updateTextFade(el) {
    if (!el) return;
    _overflowPendingElements.add(el);
    if (!_overflowRaf) {
      _overflowRaf = requestAnimationFrame(flushOverflowChecks);
    }
  }
  window.updateTextFade = updateTextFade;

  function refreshOverflowFades(root = document) {
    if (!root) return;
    try {
      if (root.matches && root.matches(titleOverflowSelector)) {
        _overflowPendingElements.add(root);
      }
      const list = root.querySelectorAll(titleOverflowSelector);
      for (let i = 0; i < list.length; i++) {
        _overflowPendingElements.add(list[i]);
      }
      if (!_overflowRaf) {
        _overflowRaf = requestAnimationFrame(flushOverflowChecks);
      }
    } catch (_) {}
  }
  window.refreshOverflowFades = refreshOverflowFades;
  if (Array.isArray(window._earlyOverflowRoots) && window._earlyOverflowRoots.length > 0) {
    const queuedRoots = window._earlyOverflowRoots.splice(0);
    for (let i = 0; i < queuedRoots.length; i++) {
      refreshOverflowFades(queuedRoots[i]);
    }
  }

  function observeTitlesUnder(root) {
    refreshOverflowFades(root);
  }
  window.observeTitlesUnder = observeTitlesUnder;

  var _overflowFadeResizeTimer = 0;
  window.addEventListener('resize', () => {
    updateRightPanelTitleMarquee();
    if (_overflowFadeResizeTimer) clearTimeout(_overflowFadeResizeTimer);
    _overflowFadeResizeTimer = setTimeout(() => {
      _overflowFadeResizeTimer = 0;
      refreshOverflowFades(document);
    }, 120);
  });

  var ambientIdx = 0;
  var currentAmbientUrl = null;

  function scrollCarouselTo(row, idx) {
    if (!row) return;
    const cards = row.querySelectorAll('.my-wave-track-card');
    if (cards.length === 0) return;
    const clampedIdx = Math.max(0, Math.min(cards.length - 1, idx));
    row._targetIndex = clampedIdx;
    let step = 304;
    if (cards.length > 1) {
      step = cards[1].offsetLeft - cards[0].offsetLeft;
    } else if (cards.length === 1) {
      step = cards[0].offsetWidth + 24;
    }
    const maxScroll = Math.max(0, row.scrollWidth - row.clientWidth);
    const target = Math.max(0, Math.min(maxScroll, clampedIdx * step));
    row.scrollTo({ left: target, behavior: 'smooth' });
  }

  function updateCoverflowCards(row, titleEl, artistEl, ambientEl, tracks) {
    if (!row) row = document.getElementById('home-vibe-grid');
    if (!row) return;
    if (!tracks) {
      tracks = (row.id === 'home-vibe-grid')
        ? (homeMode === 'recent' ? jumpBackCurrentTracks : (homeMode === 'artists' ? favArtistsCurrentList : myWaveCurrentTracks))
        : jumpBackCurrentTracks;
    }
    if (!tracks || tracks.length === 0) return;
    const cards = row.querySelectorAll('.my-wave-track-card');
    if (cards.length === 0) return;

    if (!titleEl) titleEl = document.getElementById(row.id === 'home-vibe-grid' ? 'my-wave-focused-title' : 'jump-focused-title');
    if (!artistEl) artistEl = document.getElementById(row.id === 'home-vibe-grid' ? 'my-wave-focused-artist' : 'jump-focused-artist');
    if (!ambientEl) ambientEl = document.getElementById(row.id === 'home-vibe-grid' ? 'my-wave-ambient-light' : 'jump-ambient-light');

    let step = 304;
    if (cards.length > 1) {
      step = cards[1].offsetLeft - cards[0].offsetLeft;
    } else if (cards.length === 1) {
      step = cards[0].offsetWidth + 24;
    }
    if (!step || step <= 0) step = 304;

    const floatIndex = row.scrollLeft / step;
    const newFocused = Math.max(0, Math.min(cards.length - 1, Math.round(floatIndex)));
    if (typeof row._targetIndex === 'number' && Math.abs(row.scrollLeft - (row._targetIndex * step)) < 12) {
      row._targetIndex = undefined;
    }

    cards.forEach((card, j) => {
      const dist = Math.abs(j - newFocused);
      card.classList.remove('near', 'far');
      if (dist === 0) {
        card.style.zIndex = '10';
      } else if (dist === 1) {
        card.classList.add('near');
        card.style.zIndex = '5';
      } else {
        card.classList.add('far');
        card.style.zIndex = '1';
      }
    });

    const prevFocused = (typeof row._focusedIndex === 'number') ? row._focusedIndex : -1;
    if (newFocused !== prevFocused && tracks[newFocused]) {
      row._focusedIndex = newFocused;
      if (row.id === 'home-vibe-grid') {
        currentWaveFocusedIndex = newFocused;
      }
      const item = tracks[newFocused];
      if (titleEl && artistEl) {
        if (homeMode === 'artists') {
          titleEl.textContent = item.name || 'Unknown';
          const fanNum = typeof parseListenerCount === 'function' ? parseListenerCount(item.fans) : Number(item.fans || 0);
          const pText = item.plays > 0
            ? `${formatCount(item.plays)} play${item.plays === 1 ? '' : 's'}`
            : (fanNum > 0 ? `${formatCount(fanNum)} listeners` : '0 plays');
          artistEl.textContent = pText;
        } else {
          titleEl.textContent = item.title || 'Untitled';
          artistEl.textContent = item.artist || 'Unknown';
        }
        updateTextFade(titleEl);
        updateTextFade(artistEl);
      }
      if (homeMode === 'artists') {
        updateAmbientLight(ambientEl, '');
      } else {
        const thumb = (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(item) : '') || item.thumbnail || item.cover || item.image || '';
        updateAmbientLight(ambientEl, thumb);
      }
    }
  }

  function getJumpBackTracks() {
    const raw = Array.isArray(state.history) ? state.history : [];
    const seen = new Set();
    const tracks = [];
    for (const t of raw) {
      if (!t || typeof t !== 'object') continue;
      const canId = (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(t) : '') || t.id || `${t.artist || ''}::${t.title || ''}`;
      if (seen.has(canId)) continue;
      seen.add(canId);
      const thumb = (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(t) : '') || t.thumbnail || t.cover || t.image || t.localThumbnail || '';
      tracks.push({
        ...t,
        thumbnail: thumb,
        title: t.title || 'Untitled',
        artist: t.artist || t.uploader || 'Unknown artist'
      });
      if (tracks.length >= 15) break;
    }
    return tracks;
  }

  function buildHomeCard(track, mode, idx) {
    const card = document.createElement('div');
    card.className = 'my-wave-track-card';
    if (typeof idx === 'number') card.dataset.index = String(idx);
    const candidates = (typeof coverCandidates === 'function'
      ? coverCandidates(track)
      : [(typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(track) : '') || track.thumbnail || track.cover || track.image || '']
    ).filter(Boolean);

    card.innerHTML = `
      <div class="my-wave-track-cover-wrap">
        <img class="my-wave-track-cover" alt="">
        <div class="my-wave-track-play-overlay">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>
        </div>
      </div>
    `;

    const img = card.querySelector('img.my-wave-track-cover');
    if (img) {
      if (candidates.length === 0) {
        setTimeout(() => {
          const cardEl = img.closest('.my-wave-track-card') || card;
          if (cardEl && cardEl.parentNode) cardEl.remove();
        }, 0);
      } else {
        let attempt = 0;
        img.addEventListener('error', () => {
          attempt++;
          if (attempt < candidates.length) {
            img.src = candidates[attempt];
          } else {
            const cardEl = img.closest('.my-wave-track-card') || card;
            if (cardEl && cardEl.parentNode) {
              cardEl.remove();
            }
          }
        });
        img.src = candidates[0];
      }
    }

    card.addEventListener('click', () => {
      const row = document.getElementById('home-vibe-grid');
      const curIdx = (typeof idx === 'number') ? idx : parseInt(card.dataset.index, 10);
      const focusedIndex = (row && typeof row._focusedIndex === 'number') ? row._focusedIndex : 0;
      if (curIdx === focusedIndex) {
        setExact(null);
        if (mode === 'wave') {
          state.isRadioQueue = true;
          state.myWaveActive = true;
          const waveQueue = [...myWaveCurrentTracks];
          playTrack(track, waveQueue, curIdx);
        } else {
          state.isRadioQueue = false;
          state.myWaveActive = false;
          const recentTracks = jumpBackCurrentTracks.length > 0 ? jumpBackCurrentTracks : getJumpBackTracks();
          playTrack(track, [...recentTracks], curIdx);
        }
      } else if (row) {
        scrollCarouselTo(row, curIdx);
      }
    });

    return card;
  }

  function getWaveSpinnerHtml() {
    return `
      <div class="riff-skel-wave-wrap" aria-hidden="true">
        <div class="riff-skel riff-skel-album-cover"></div>
        <div class="riff-skel riff-skel-line" style="width:66%;margin-top:10px;"></div>
        <div class="riff-skel riff-skel-line sm" style="width:44%;margin-top:6px;"></div>
      </div>
    `;
  }

  function renderHomeCarousel(mode) {
    if (!mode) mode = homeMode || 'wave';
    homeMode = mode;

    const headerLabel = document.querySelector('#section-my-wave .home-pane-label');
    if (headerLabel) {
      const waveLabel = (state.isHotPicks && state.hotPicksTitle) ? state.hotPicksTitle : 'Picked for you';
      headerLabel.textContent = (mode === 'recent') ? 'Jump back in' : (mode === 'artists' ? 'Favorite artists' : waveLabel);
      headerLabel.style.cursor = availableModes().length > 1 ? 'pointer' : 'default';
      headerLabel.style.pointerEvents = 'auto';
      if (!headerLabel._hasToggleListener) {
        headerLabel._hasToggleListener = true;
        headerLabel.addEventListener('click', () => {
          const avail = availableModes();
          if (avail.length > 1) {
            const curIdx = avail.indexOf(homeMode);
            const nextIdx = (curIdx + 1) % avail.length;
            if (nextIdx !== -1) {
              switchHomeMode(nextIdx - curIdx);
            }
          }
        });
      }
    }
    const actions = document.querySelector('#section-my-wave .my-wave-actions');
    if (actions) {
      actions.style.display = (mode === 'wave') ? '' : 'none';
    }

    const vibeGrid = document.getElementById('home-vibe-grid');
    const focusedMeta = document.getElementById('my-wave-focused-meta');
    if (!vibeGrid) return;

    if (mode === 'recent') {
      jumpBackCurrentTracks = getJumpBackTracks();
    } else if (mode === 'artists') {
      favArtistsCurrentList = getFavoriteArtistsList();
    }
    const rawSource = (mode === 'recent') ? jumpBackCurrentTracks : (mode === 'artists' ? favArtistsCurrentList : myWaveCurrentTracks);
    const source = (mode === 'artists')
      ? rawSource
      : (Array.isArray(rawSource) ? rawSource.filter(t => !isTrackBlocked(t) && !isArtistBlocked(t.artist) && !isTrackFailedOrUnavailable(t) && Boolean(getTrackThumbUrl(t))) : []);
    if (mode === 'wave') myWaveCurrentTracks = source;
    else if (mode === 'recent') jumpBackCurrentTracks = source;

    vibeGrid.innerHTML = '';

    if (!source || source.length === 0) {
      if (focusedMeta) focusedMeta.innerHTML = '';
      if (mode === 'recent') {
        vibeGrid.innerHTML = `<div class="vibe-empty-hint">Play some tracks to see them here</div>`;
      } else if (mode === 'artists') {
        vibeGrid.innerHTML = `<div class="vibe-empty-hint">Follow some artists to see them here</div>`;
      } else {
        const cachedVibe = (window.HomeCache && window.HomeCache.get('home_vibe')) || safeJson('riff_my_wave_cache', null)?.tracks;
        if (!cachedVibe || cachedVibe.length === 0) {
          vibeGrid.innerHTML = getWaveSpinnerHtml();
        }
      }
      updateAmbientLight('my-wave-ambient-light', '');
      return;
    }

    const fragment = document.createDocumentFragment();
    if (mode === 'artists') {
      source.forEach((artistObj, idx) => {
        fragment.appendChild(buildFavArtistCircleCard(artistObj, true, idx));
      });
    } else {
      source.forEach((track, idx) => {
        fragment.appendChild(buildHomeCard(track, mode, idx));
      });
    }
    vibeGrid.appendChild(fragment);

    const firstThumb = (mode === 'artists') ? '' : ((typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(source[0]) : '') || source[0].thumbnail || source[0].cover || source[0].image || '');

    if (focusedMeta && source[0]) {
      if (mode === 'artists') {
        const item = source[0];
        const fanNum = typeof parseListenerCount === 'function' ? parseListenerCount(item.fans) : Number(item.fans || 0);
        const pText = item.plays > 0
          ? `${formatCount(item.plays)} play${item.plays === 1 ? '' : 's'}`
          : (fanNum > 0 ? `${formatCount(fanNum)} listeners` : '0 plays');
        focusedMeta.innerHTML = `
          <div class="my-wave-focused-title" id="my-wave-focused-title">${escapeHtml(item.name || 'Unknown')}</div>
          <div class="my-wave-focused-artist" id="my-wave-focused-artist">${escapeHtml(pText)}</div>
        `;
        const titleEl = document.getElementById('my-wave-focused-title');
        const artistEl = document.getElementById('my-wave-focused-artist');
        if (titleEl) updateTextFade(titleEl);
        if (artistEl) updateTextFade(artistEl);
        updateAmbientLight('my-wave-ambient-light', '');
      } else {
        focusedMeta.innerHTML = `
          <div class="my-wave-focused-title" id="my-wave-focused-title">${escapeHtml(source[0].title || 'Untitled')}</div>
          <div class="my-wave-focused-artist" id="my-wave-focused-artist">${escapeHtml(source[0].artist || 'Unknown')}</div>
        `;
        const titleEl = document.getElementById('my-wave-focused-title');
        const artistEl = document.getElementById('my-wave-focused-artist');
        if (titleEl) updateTextFade(titleEl);
        if (artistEl) updateTextFade(artistEl);
        updateAmbientLight('my-wave-ambient-light', firstThumb);
      }
    }

    vibeGrid.scrollLeft = 0;
    vibeGrid._focusedIndex = -1;
    updateCoverflowCards(vibeGrid, document.getElementById('my-wave-focused-title'), document.getElementById('my-wave-focused-artist'), document.getElementById('my-wave-ambient-light'), source);
    refreshOverflowFades();
  }


  function availableModes() {
    const modes = [];
    if (getAdv('my_wave', true)) modes.push('wave');
    if (getAdv('jump_back', true)) modes.push('recent');
    if (getAdv('fav_artists', true)) modes.push('artists');
    return modes;
  }

  function updateHomeDots() {
    const dotsContainer = document.getElementById('home-hero-dots');
    if (!dotsContainer) return;
    const avail = availableModes();
    if (avail.length <= 1) {
      dotsContainer.style.display = 'none';
      dotsContainer.innerHTML = '';
      return;
    }
    dotsContainer.style.display = '';
    dotsContainer.innerHTML = '';
    avail.forEach(m => {
      const btn = document.createElement('button');
      const label = m === 'recent' ? 'Jump back in' : (m === 'artists' ? 'Favorite artists' : 'Picked for you');
      btn.setAttribute('aria-label', label);
      btn.setAttribute('data-tooltip', label);
      if (m === homeMode) btn.classList.add('active');
      btn.addEventListener('click', () => {
        if (m !== homeMode) {
          const curIdx = avail.indexOf(homeMode);
          const targetIdx = avail.indexOf(m);
          switchHomeMode(targetIdx - curIdx);
        }
      });
      dotsContainer.appendChild(btn);
    });
  }

  function switchHomeMode(dir) {
    const avail = availableModes();
    if (avail.length <= 1) return;
    const curIdx = avail.indexOf(homeMode);
    if (curIdx === -1) return;
    const targetIdx = curIdx + dir;
    if (targetIdx < 0 || targetIdx >= avail.length) return;
    const newMode = avail[targetIdx];
    if (newMode === homeMode) return;

    homeMode = newMode;
    localStorage.setItem('riff_home_pane', newMode);
    updateHomeDots();

    const isPerf = document.body.classList.contains('perf') || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (isPerf) {
      renderHomeCarousel(newMode);
      return;
    }

    const vibeGrid = document.getElementById('home-vibe-grid');
    const focusedMeta = document.getElementById('my-wave-focused-meta');
    const animTargets = [vibeGrid, focusedMeta].filter(Boolean);

    const shiftOut = dir > 0 ? '-16px' : '16px';
    const shiftIn = dir > 0 ? '16px' : '-16px';

    animTargets.forEach(el => {
      el.style.setProperty('--home-shift', shiftOut);
      el.classList.remove('home-in');
      el.classList.add('home-out');
    });

    setTimeout(() => {
      renderHomeCarousel(newMode);
      const newVibeGrid = document.getElementById('home-vibe-grid');
      const newFocusedMeta = document.getElementById('my-wave-focused-meta');
      const newTargets = [newVibeGrid, newFocusedMeta].filter(Boolean);
      newTargets.forEach(el => {
        el.style.setProperty('--home-in-shift', shiftIn);
        el.classList.remove('home-out');
        el.classList.add('home-in');
        setTimeout(() => {
          el.classList.remove('home-in');
        }, 260);
      });
    }, 180);
  }

  function initHomeHero() {
    const avail = availableModes();
    const hero = document.getElementById('home-hero') || document.querySelector('#view-discover .discover-content');
    const dots = document.getElementById('home-hero-dots');

    if (avail.length === 0) {
      if (hero) hero.style.display = 'none';
      if (dots) dots.style.display = 'none';
      const homeAmbient = document.getElementById('home-ambient');
      if (homeAmbient) homeAmbient.style.display = 'none';
      return;
    }

    if (hero) hero.style.display = '';

    if (!avail.includes(homeMode)) {
      homeMode = avail[0];
      localStorage.setItem('riff_home_pane', homeMode);
    }

    updateHomeDots();
    renderHomeCarousel(homeMode);
    syncHomeAmbientVisibility();
  }

  function stepCarouselFocus(delta) {
    const row = document.getElementById('home-vibe-grid');
    if (!row) return;
    const cards = row.querySelectorAll('.my-wave-track-card');
    if (cards.length === 0) return;
    const base = (typeof row._targetIndex === 'number')
      ? row._targetIndex
      : ((typeof row._focusedIndex === 'number') ? row._focusedIndex : 0);
    const next = Math.max(0, Math.min(cards.length - 1, base + delta));
    scrollCarouselTo(row, next);
  }

  function isDiscoverActive() {
    const view = document.getElementById('view-discover');
    return !!(view && view.classList.contains('active'));
  }

  function isFormInputFocused() {
    const activeEl = document.activeElement;
    if (!activeEl) return false;
    const tag = activeEl.tagName.toLowerCase();
    return tag === 'input' || tag === 'textarea' || activeEl.isContentEditable;
  }

  var isWheelModeLocked = false;
  var isCarouselWheelLocked = false;

  var viewDiscoverEl = document.getElementById('view-discover');
  if (viewDiscoverEl) {
    viewDiscoverEl.addEventListener('wheel', (e) => {
      if (document.body.classList.contains('home-spotify')) return;
      if (!isDiscoverActive() || isFormInputFocused()) return;
      if (el.searchResultsContainer && !el.searchResultsContainer.classList.contains('hidden')) return;
      if (e.target.closest('#search-results-container')) return;
      const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (Math.abs(delta) < 8) return;
      if (isCarouselWheelLocked) return;
      e.preventDefault();
      isCarouselWheelLocked = true;
      setTimeout(() => { isCarouselWheelLocked = false; }, 85);
      stepCarouselFocus(delta > 0 ? 1 : -1);
    }, { passive: false });

    let touchStartY = 0;
    let touchStartX = 0;
    viewDiscoverEl.addEventListener('touchstart', (e) => {
      if (!isDiscoverActive()) return;
      if (el.searchResultsContainer && !el.searchResultsContainer.classList.contains('hidden')) return;
      if (e.touches.length > 0) {
        touchStartY = e.touches[0].clientY;
        touchStartX = e.touches[0].clientX;
      }
    }, { passive: true });

    viewDiscoverEl.addEventListener('touchend', (e) => {
      if (!isDiscoverActive()) return;
      if (el.searchResultsContainer && !el.searchResultsContainer.classList.contains('hidden')) return;
      if (e.changedTouches.length > 0) {
        const touchEndY = e.changedTouches[0].clientY;
        const touchEndX = e.changedTouches[0].clientX;
        const diffY = touchStartY - touchEndY;
        const diffX = touchStartX - touchEndX;
        const diff = Math.abs(diffX) >= Math.abs(diffY) ? diffX : diffY;
        if (Math.abs(diff) > 40) {
          stepCarouselFocus(diff > 0 ? 1 : -1);
        }
      }
    }, { passive: true });
  }

  window.addEventListener('keydown', (e) => {
    if (areShortcutsDisabled()) return;
    if (!isDiscoverActive() || isFormInputFocused()) return;
    if (el.searchResultsContainer && !el.searchResultsContainer.classList.contains('hidden')) return;

    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      stepCarouselFocus(-1);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      stepCarouselFocus(1);
    }
  });


  function renderVibeCards(tracks) {
    if (!Array.isArray(tracks)) return;
    state.vibeTracks = tracks;
    myWaveCurrentTracks = tracks;
    currentWaveFocusedIndex = 0;
    if (typeof renderHomeCarousel === 'function') renderHomeCarousel('wave');
  }

  async function fetchPersonalVibe(forceRefresh = false) {
    const cachedVibe = !forceRefresh && ((window.HomeCache && window.HomeCache.get('home_vibe')) || safeJson('riff_my_wave_cache', null)?.tracks);
    if (cachedVibe && Array.isArray(cachedVibe) && cachedVibe.length > 0) {
      state.vibeTracks = cachedVibe.filter(t => !isTrackBlocked(t) && !isArtistBlocked(t.artist) && !isTrackFailedOrUnavailable(t) && Boolean(getTrackThumbUrl(t)));
      myWaveCurrentTracks = state.vibeTracks;
      renderVibeCards(state.vibeTracks);
      if (typeof renderSpotifyHome === 'function') renderSpotifyHome();
      const item = window.HomeCache && window.HomeCache.store && window.HomeCache.store['home_vibe'];
      const ts = (item && item.ts) ? item.ts : (safeJson('riff_my_wave_cache', null)?.ts || 0);
      if (Date.now() - ts < 4 * 3600 * 1000) return true;
    }
    return await loadHomePage(forceRefresh);
  }

  async function loadHomePage(isRefresh = false) {
    const jumpSection = document.getElementById('section-jump-back');
    if (jumpSection) {
      jumpSection.style.display = 'none';
    }

    const waveSection = document.getElementById('section-my-wave');
    if (waveSection) {
      waveSection.style.display = '';
    }

    if (!isRefresh) {
      jumpBackCurrentTracks = getJumpBackTracks();
      initHomeHero();
    }
    if (availableModes().length === 0) return false;

    if (!getAdv('my_wave', true)) {
      if (homeMode === 'recent') {
        renderHomeCarousel('recent');
      } else if (homeMode === 'artists') {
        renderHomeCarousel('artists');
      }
      return false;
    }

    const vibeGrid = document.getElementById('home-vibe-grid');
    const focusedMeta = document.getElementById('my-wave-focused-meta');
    const cachedVibe = (window.HomeCache && window.HomeCache.get('home_vibe')) || safeJson('riff_my_wave_cache', null)?.tracks;

    if (!isRefresh && focusedMeta && homeMode === 'wave' && myWaveCurrentTracks.length === 0 && (!cachedVibe || cachedVibe.length === 0)) {
      focusedMeta.innerHTML = `
        <div class="my-wave-skeleton-title-bar skeleton-shimmer"></div>
        <div class="my-wave-skeleton-artist-bar skeleton-shimmer"></div>
      `;
    }

    if (!isRefresh && vibeGrid && homeMode === 'wave' && myWaveCurrentTracks.length === 0 && (!cachedVibe || cachedVibe.length === 0)) {
      vibeGrid.style.opacity = '1';
      vibeGrid.innerHTML = getWaveSpinnerHtml();
    }

    try {
      const profile = await computeTasteProfile();
      const vibePayload = {
        history: (state.history || []).slice(0, 30),
        favorites: (state.favorites || []).slice(0, 25),
        platform: 'youtube',
        limit: 10,
        clientProfile: profile,
        seeds: profile.seeds,
        avoid: getWaveAvoid()
      };
      if (isRefresh) {
        vibePayload.refresh = true;
      }
      let uniqueTracks = [];
      try {
        const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/vibe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(vibePayload)
        });

        const data = await res.json();
        if (data && data.success && Array.isArray(data.tracks) && data.tracks.length > 0) {
          const seenIds = new Set();
          const seenKeys = new Set();
          for (const t of data.tracks) {
            if (isTrackBlocked(t) || isArtistBlocked(t.artist) || isTrackFailedOrUnavailable(t) || !getTrackThumbUrl(t)) continue;
            const cid = getTrackCanonicalId(t);
            const nkey = getTrackNormalizedKey(t.artist, t.title);
            if (!seenIds.has(cid) && !seenKeys.has(nkey)) {
              seenIds.add(cid);
              seenKeys.add(nkey);
              uniqueTracks.push(t);
            }
          }
          if (uniqueTracks.length > 0) {
            state.vibeTracks = uniqueTracks;
            try { localStorage.setItem('riff_my_wave_cache', JSON.stringify({ ts: Date.now(), tracks: state.vibeTracks })); } catch (_) {}
            if (window.HomeCache) {
              window.HomeCache.set('home_vibe', uniqueTracks);
            }
          }
        }
      } catch (_) {}

      state.isHotPicks = false;
      state.hotPicksTitle = '';

      if (uniqueTracks.length < 5) {
        try {
          const hotRes = await fetch(`http://127.0.0.1:${state.serverPort}/api/hot?limit=12`);
          const hotData = await hotRes.json();
          if (hotData && hotData.success && Array.isArray(hotData.tracks) && hotData.tracks.length > 0) {
            uniqueTracks = hotData.tracks.filter(t => !isTrackBlocked(t) && !isArtistBlocked(t.artist) && !isTrackFailedOrUnavailable(t) && Boolean(getTrackThumbUrl(t)));
            state.isHotPicks = true;
            state.hotPicksTitle = hotData.title || `Hot picks ${new Date().getFullYear()}`;
          }
        } catch (_) {}
      }

      if (uniqueTracks.length === 0) {
        if (!isRefresh) {
          myWaveCurrentTracks = [];
          if (homeMode === 'wave') {
            if (focusedMeta) focusedMeta.innerHTML = '';
            if (vibeGrid) {
              vibeGrid.innerHTML = `
                <div class="my-wave-retry-container" style="display: flex; align-items: center; justify-content: center; gap: 8px; margin: auto; padding: 24px; color: var(--md-sys-color-on-surface-variant); font-size: 14px;">
                  <span>Couldn't load recommendations</span>
                  <button class="btn-icon-pill" id="btn-retry-vibe" data-tooltip="Retry" aria-label="Retry" style="width: 32px; height: 32px;">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/></svg>
                  </button>
                </div>
              `;
              const retryBtn = vibeGrid.querySelector('#btn-retry-vibe');
              if (retryBtn) {
                retryBtn.addEventListener('click', () => {
                  if (el.btnRefreshVibe) el.btnRefreshVibe.click();
                  else loadHomePage(true);
                });
              }
            }
            updateAmbientLight('my-wave-ambient-light', '');
          }
        }
        return false;
      }

      if (!state.isHotPicks) uniqueTracks = blendFavoritesIntoWave(uniqueTracks);
      uniqueTracks = uniqueTracks.filter(t => !isTrackBlocked(t) && !isArtistBlocked(t.artist) && !isTrackFailedOrUnavailable(t) && Boolean(getTrackThumbUrl(t)));
      myWaveCurrentTracks = uniqueTracks;
      state.vibeTracks = uniqueTracks;
      try { localStorage.setItem('riff_my_wave_cache', JSON.stringify({ ts: Date.now(), tracks: state.vibeTracks })); } catch (_) {}
      if (window.HomeCache) {
        window.HomeCache.set('home_vibe', uniqueTracks);
      }
      currentWaveFocusedIndex = 0;
      if (typeof renderMadeForYou === 'function') renderMadeForYou();
      if (homeMode === 'wave') {
        if (vibeGrid) {
          vibeGrid.style.transition = 'none';
          vibeGrid.style.opacity = '0';
        }
        renderHomeCarousel('wave');
        currentWaveFocusedIndex = 0;
        if (vibeGrid) {
          vibeGrid.scrollLeft = 0;
          vibeGrid._focusedIndex = 0;
          const firstCard = vibeGrid.querySelector('.my-wave-track-card');
          if (firstCard && document.activeElement && document.activeElement.closest('#home-vibe-grid')) {
            firstCard.focus();
          }
          vibeGrid.offsetHeight;
          vibeGrid.style.transition = 'opacity 250ms ease';
          vibeGrid.style.opacity = '1';
        }
      }
      return true;
    } catch (err) {
      if (!isRefresh) {
        myWaveCurrentTracks = [];
        if (homeMode === 'wave') {
          if (focusedMeta) focusedMeta.innerHTML = '';
          if (vibeGrid) {
            vibeGrid.innerHTML = `
              <div class="my-wave-retry-container" style="display: flex; align-items: center; justify-content: center; gap: 8px; margin: auto; padding: 24px; color: var(--md-sys-color-on-surface-variant); font-size: 14px;">
                <span>Couldn't load recommendations</span>
                <button class="btn-icon-pill" id="btn-retry-vibe" data-tooltip="Retry" aria-label="Retry" style="width: 32px; height: 32px;">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/></svg>
                </button>
              </div>
            `;
            const retryBtn = vibeGrid.querySelector('#btn-retry-vibe');
            if (retryBtn) {
              retryBtn.addEventListener('click', () => {
                if (el.btnRefreshVibe) el.btnRefreshVibe.click();
                else loadHomePage(true);
              });
            }
          }
          updateAmbientLight('my-wave-ambient-light', '');
        }
      }
      return false;
    }
  }

  var vibeGridEl = document.getElementById('home-vibe-grid');
  if (vibeGridEl) {
    vibeGridEl.addEventListener('scroll', () => {
      const curTracks = (homeMode === 'recent') ? jumpBackCurrentTracks : myWaveCurrentTracks;
      updateCoverflowCards(vibeGridEl, document.getElementById('my-wave-focused-title'), document.getElementById('my-wave-focused-artist'), document.getElementById('my-wave-ambient-light'), curTracks);
    }, { passive: true });
  }

  var quickRowEl = document.getElementById('home-quick-play-row');
  if (quickRowEl) {
    quickRowEl.addEventListener('scroll', () => {
      updateCoverflowCards(quickRowEl, document.getElementById('jump-focused-title'), document.getElementById('jump-focused-artist'), document.getElementById('jump-ambient-light'), jumpBackCurrentTracks);
    }, { passive: true });
  }

  function applyCoverTintToCard() {}

  function formatHomeCompactDuration(sec) {
    const s = Math.floor(Number(sec) || 0);
    if (!Number.isFinite(s) || s <= 0) return '';
    const mins = Math.floor(s / 60);
    const rem = s % 60;
    return `${mins}:${rem < 10 ? '0' : ''}${rem}`;
  }

  function isPlayableHomeTrack(item) {
    if (!item || typeof item !== 'object') return false;
    const title = String(item.title || '').trim();
    if (!title || /^untitled$/i.test(title)) return false;
    if (item.isPlaylist || item.isAlbum || item.isArtist) return false;
    const kind = String(item.type || item.itemType || '').toLowerCase();
    if (kind === 'playlist' || kind === 'album' || kind === 'artist' || kind === 'folder') return false;
    if (!item.id && !item.url && !item.path && !item.filePath && !item.artist && !item.uploader) return false;
    return true;
  }

  function openHomeCompactTrackMenu(ev, track, anchorBtn, source) {
    if (typeof openTrackContextMenu !== 'function' || !track) return;
    const rect = anchorBtn ? anchorBtn.getBoundingClientRect() : null;
    const x = rect ? Math.round(rect.right) : (ev && typeof ev.clientX === 'number' ? ev.clientX : 0);
    const y = rect ? Math.round(rect.bottom + 4) : (ev && typeof ev.clientY === 'number' ? ev.clientY : 0);
    const syntheticEv = {
      clientX: x,
      clientY: y,
      pageX: x,
      pageY: y,
      target: anchorBtn || (ev && ev.target) || null,
      currentTarget: anchorBtn || (ev && ev.currentTarget) || null,
      preventDefault: () => {},
      stopPropagation: () => {}
    };
    const fnStr = Function.prototype.toString.call(openTrackContextMenu);
    const match = fnStr.match(/^[^(]*\(([^)]*)\)/);
    const params = match ? match[1].split(',').map(p => p.trim().replace(/=.*$/, '').trim().toLowerCase()) : [];
    const p0 = params[0] || '';
    const p1 = params[1] || '';
    if (p0 === 'e' || p0 === 'ev' || p0 === 'event') {
      openTrackContextMenu(syntheticEv, track, source);
    } else if (p1 === 'x' || p1 === 'clientx' || p1 === 'posx') {
      openTrackContextMenu(track, x, y, source);
    } else if (p1 === 'e' || p1 === 'ev' || p1 === 'event') {
      openTrackContextMenu(track, syntheticEv, source);
    } else {
      openTrackContextMenu(syntheticEv, track, source);
    }
  }

  var _lastHomeCompactTrackKey = '';
  function syncHomeCompactPlayingState() {
    const cur = state.currentTrack;
    const curKey = cur ? ((typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(cur) : '') || cur.id || `${cur.artist || ''}::${cur.title || ''}`) : '';
    if (_lastHomeCompactTrackKey && _lastHomeCompactTrackKey !== curKey) {
      const escPrev = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(_lastHomeCompactTrackKey) : _lastHomeCompactTrackKey.replace(/"/g, '\\"');
      document.querySelectorAll(`.home-compact-row.playing[data-track-key="${escPrev}"], .sb-pop-row.playing[data-track-key="${escPrev}"]`).forEach((rowEl) => {
        rowEl.classList.remove('playing');
      });
    } else if (!curKey) {
      document.querySelectorAll('.home-compact-row.playing, .sb-pop-row.playing').forEach((rowEl) => {
        rowEl.classList.remove('playing');
      });
    }
    if (curKey) {
      const escCur = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(curKey) : curKey.replace(/"/g, '\\"');
      document.querySelectorAll(`.home-compact-row[data-track-key="${escCur}"], .sb-pop-row[data-track-key="${escCur}"]`).forEach((rowEl) => {
        rowEl.classList.add('playing');
      });
    }
    _lastHomeCompactTrackKey = curKey;
  }

  function renderHomeCompactTrackGrid(container, tracks, source) {
    if (!container) return;
    container.className = 'home-compact-grid';
    container.innerHTML = '';
    const list = (Array.isArray(tracks) ? tracks : []).filter(isPlayableHomeTrack).slice(0, 10);
    const frag = document.createDocumentFragment();
    const cur = state.currentTrack;
    const curKey = cur ? ((typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(cur) : '') || cur.id || `${cur.artist || ''}::${cur.title || ''}`) : '';
    const noteSvg = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/></svg>';
    const dotsSvg = '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>';

    list.forEach((track, idx) => {
      const rowEl = document.createElement('div');
      const trackKey = (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(track) : '') || track.id || `${track.artist || ''}::${track.title || ''}`;
      rowEl.className = 'home-compact-row' + (curKey && curKey === trackKey ? ' playing' : '');
      rowEl.setAttribute('role', 'button');
      rowEl.setAttribute('tabindex', '0');
      rowEl.dataset.trackKey = trackKey;

      const coverEl = document.createElement('div');
      coverEl.className = 'home-compact-cover';
      const thumbUrl = (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(track) : '') || track.thumbnail || track.cover || '';
      if (thumbUrl) {
        const img = document.createElement('img');
        img.alt = track.title || '';
        img.loading = 'lazy';
        img.src = thumbUrl;
        img.addEventListener('error', () => {
          img.remove();
          coverEl.innerHTML = noteSvg;
        });
        coverEl.appendChild(img);
      } else {
        coverEl.innerHTML = noteSvg;
      }

      const metaEl = document.createElement('div');
      metaEl.className = 'home-compact-meta';

      const titleEl = document.createElement('div');
      titleEl.className = 'home-compact-title';
      titleEl.textContent = track.title || 'Untitled';
      titleEl.setAttribute('data-tooltip', track.title || '');

      const artistWrap = document.createElement('div');
      artistWrap.className = 'home-compact-artist-wrap';
      if (typeof isTrackExplicit === 'function' && isTrackExplicit(track)) {
        const badge = document.createElement('span');
        badge.className = 'explicit-badge';
        badge.setAttribute('data-tooltip', 'Explicit');
        badge.textContent = 'E';
        artistWrap.appendChild(badge);
      }
      const artistEl = document.createElement('div');
      artistEl.className = 'home-compact-artist';
      const artistName = track.artist || track.uploader || 'Unknown artist';
      artistEl.textContent = artistName;
      artistEl.setAttribute('data-tooltip', artistName);
      artistWrap.appendChild(artistEl);

      metaEl.appendChild(titleEl);
      metaEl.appendChild(artistWrap);

      const rightEl = document.createElement('div');
      rightEl.className = 'home-compact-right';

      const durText = formatHomeCompactDuration(track.duration);
      if (durText) {
        const durEl = document.createElement('span');
        durEl.className = 'home-compact-duration';
        durEl.textContent = durText;
        rightEl.appendChild(durEl);
      }

      const menuBtn = document.createElement('button');
      menuBtn.type = 'button';
      menuBtn.className = 'home-compact-menu-btn';
      const moreLbl = typeof t === 'function' ? t('More') : 'More';
      menuBtn.setAttribute('data-tooltip', moreLbl);
      menuBtn.setAttribute('aria-label', moreLbl);
      menuBtn.innerHTML = dotsSvg;
      menuBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        openHomeCompactTrackMenu(ev, track, menuBtn, source);
      });
      rightEl.appendChild(menuBtn);

      rowEl.appendChild(coverEl);
      rowEl.appendChild(metaEl);
      rowEl.appendChild(rightEl);

      const triggerPlay = () => {
        state.isRadioQueue = false;
        if (typeof setExact === 'function') setExact(null);
        if (typeof playTrack === 'function') {
          playTrack(track, list.slice(), idx, source);
        }
      };

      rowEl.addEventListener('click', triggerPlay);
      rowEl.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        openHomeCompactTrackMenu(ev, track, null, source);
      });
      rowEl.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          triggerPlay();
        }
      });

      frag.appendChild(rowEl);
    });

    container.appendChild(frag);
  }

  function renderQuickAccess() {
    const sec = document.getElementById('sp-quick-sec');
    if (sec) {
      sec.hidden = true;
      sec.style.display = 'none';
    }
    return;
  }

  function getMix4Covers(mix) {
    if (!mix || !Array.isArray(mix.tracks)) return [];
    const covers = [];
    const seen = new Set();
    for (const t of mix.tracks) {
      if (!t) continue;
      const c = (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(t) : '') || t.thumbnail || t.cover || '';
      if (c && !seen.has(c)) {
        seen.add(c);
        covers.push(c);
        if (covers.length === 4) break;
      }
    }
    if (covers.length < 4) {
      for (const t of mix.tracks) {
        if (!t) continue;
        const c = (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(t) : '') || t.thumbnail || t.cover || '';
        if (c) {
          covers.push(c);
          if (covers.length === 4) break;
        }
      }
    }
    while (covers.length > 0 && covers.length < 4) {
      covers.push(covers[covers.length - 1]);
    }
    return covers;
  }

  

  

  function showCoverPlaceholder(wrap) {
    wrap.classList.add('sp-card-cover-empty');
    wrap.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>';
  }

  function normalizeCoverUrl(u) {
    if (!u || typeof u !== 'string') return '';
    u = u.trim();
    if (u.startsWith('//')) return 'https:' + u;
    if (/^http:\/\/(?!127\.0\.0\.1|localhost)/i.test(u)) return 'https://' + u.slice(7);
    return u;
  }

  function coverCandidates(track) {
    if (!track) return [];
    const out = [];
    const add = (u) => {
      u = normalizeCoverUrl(u);
      if (u && !out.includes(u)) out.push(u);
    };
    try { add(getTrackThumbUrl(track)); } catch (_) {}
    add(track.thumbnail);
    add(track.cover);
    add(track.image);
    add(track.artworkUrl);
    const id = String(track.id || '');
    if (/^[A-Za-z0-9_-]{11}$/.test(id) && !/^(cand_|dz_|it_|sp_|ym_)/i.test(id)) {
      add('https://i.ytimg.com/vi/' + id + '/hqdefault.jpg');
      add('https://i.ytimg.com/vi/' + id + '/mqdefault.jpg');
    }
    return out;
  }

  function coverCandidatesFromTracks(tracks, max = 8) {
    const out = [];
    (Array.isArray(tracks) ? tracks.slice(0, max) : []).forEach(t => {
      coverCandidates(t).forEach(u => { if (!out.includes(u)) out.push(u); });
    });
    return out;
  }

  function appendCoverImage(wrap, cover) {
    const list = (Array.isArray(cover) ? cover : [cover]).filter(Boolean);
    if (list.length === 0) {
      const card = wrap?.closest?.('.my-wave-track-card');
      if (card) {
        card.remove();
        return null;
      }
      showCoverPlaceholder(wrap);
      return null;
    }
    const img = document.createElement('img');
    img.alt = '';
    let attempt = 0;
    img.addEventListener('error', () => {
      attempt++;
      if (attempt < list.length) {
        img.src = list[attempt];
      } else {
        const card = img.closest?.('.my-wave-track-card') || wrap?.closest?.('.my-wave-track-card');
        if (card) {
          card.remove();
        } else {
          showCoverPlaceholder(wrap);
        }
      }
    });
    img.src = list[0];
    wrap.appendChild(img);
    return img;
  }

  const MIX_HALFTONE_MAX_CACHE = 80;
  const mixHalftoneCache = window._mixHalftoneCache || (window._mixHalftoneCache = new Map());
  const mixHalftonePending = window._mixHalftonePending || (window._mixHalftonePending = new Map());

  function mixHalftoneLruGet(key) {
    if (!mixHalftoneCache.has(key)) return undefined;
    const val = mixHalftoneCache.get(key);
    mixHalftoneCache.delete(key);
    mixHalftoneCache.set(key, val);
    return val;
  }

  function mixHalftoneLruSet(key, val) {
    if (mixHalftoneCache.has(key)) mixHalftoneCache.delete(key);
    mixHalftoneCache.set(key, val);
    while (mixHalftoneCache.size > MIX_HALFTONE_MAX_CACHE) {
      const oldest = mixHalftoneCache.keys().next().value;
      if (oldest === undefined) break;
      mixHalftoneCache.delete(oldest);
    }
  }

  function loadCorsImage(url, timeoutMs = 6000) {
    return new Promise((resolve) => {
      if (!url || typeof url !== 'string') return resolve(null);
      let settled = false;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      }, timeoutMs);
      img.onload = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (img.naturalWidth > 0 && img.naturalHeight > 0) resolve(img);
        else resolve(null);
      };
      img.onerror = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(null);
      };
      img.src = url;
    });
  }

  function drawCoverCrop(ctx, img, dx, dy, dw, dh) {
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    if (!iw || !ih) return;
    const imgRatio = iw / ih;
    const dstRatio = dw / dh;
    let sx = 0;
    let sy = 0;
    let sw = iw;
    let sh = ih;
    if (imgRatio > dstRatio) {
      sw = ih * dstRatio;
      sx = (iw - sw) * 0.5;
    } else if (imgRatio < dstRatio) {
      sh = iw / dstRatio;
      sy = (ih - sh) * 0.5;
    }
    ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
  }

  async function renderMixHalftoneDataUrl(urls, opts) {
    const isSingle = Boolean(opts && opts.single);
    const rawList = (Array.isArray(urls) ? urls : []).slice(0, 4).map(u => typeof u === 'string' ? u.trim() : '');
    const nonEmpty = rawList.filter(Boolean);
    if (nonEmpty.length === 0) return { dataUrl: null, tainted: true };
    const useSingle = isSingle || (nonEmpty.length === 1 && isSingle !== false && Boolean(opts && opts.autoSingle));
    const drawUrls = useSingle ? [nonEmpty[0]] : [0, 1, 2, 3].map(i => rawList[i] || nonEmpty[i % nonEmpty.length]);

    const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;
    const size = dpr >= 1.5 ? 400 : 320;
    const key = `${size}::${useSingle ? 's1' : 'g4'}::${drawUrls.join('|')}`;
    const cached = mixHalftoneLruGet(key);
    if (cached !== undefined) return cached;
    if (mixHalftonePending.has(key)) return mixHalftonePending.get(key);

    const job = (async () => {
      const port = (typeof state !== 'undefined' && state.serverPort) ? state.serverPort : 38472;
      const loadedMap = new Map();
      const uniqueUrls = Array.from(new Set(drawUrls.filter(Boolean)));
      await Promise.all(uniqueUrls.map(async (rawUrl) => {
        let img = await loadCorsImage(rawUrl, 4500);
        if (!img && /^https?:\/\//i.test(rawUrl)) {
          const proxied = `http://127.0.0.1:${port}/api/image-proxy?url=${encodeURIComponent(rawUrl)}`;
          img = await loadCorsImage(proxied, 5500);
        }
        loadedMap.set(rawUrl, img);
      }));

      const srcCanvas = document.createElement('canvas');
      srcCanvas.width = size;
      srcCanvas.height = size;
      const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
      if (!srcCtx) return { dataUrl: null, tainted: true };
      srcCtx.fillStyle = '#0e0e10';
      srcCtx.fillRect(0, 0, size, size);

      let drawnCount = 0;
      if (useSingle) {
        const img = loadedMap.get(drawUrls[0]);
        if (img) {
          drawCoverCrop(srcCtx, img, 0, 0, size, size);
          drawnCount = 1;
        }
      } else {
        const half = size / 2;
        for (let i = 0; i < 4; i++) {
          const img = loadedMap.get(drawUrls[i]);
          if (!img) continue;
          const gx = (i % 2) * half;
          const gy = Math.floor(i / 2) * half;
          drawCoverCrop(srcCtx, img, gx, gy, half, half);
          drawnCount++;
        }
      }

      if (drawnCount === 0) {
        const failRes = { dataUrl: null, tainted: true };
        mixHalftoneLruSet(key, failRes);
        return failRes;
      }

      let pixels = null;
      try {
        pixels = srcCtx.getImageData(0, 0, size, size).data;
      } catch (_) {
        const taintRes = { dataUrl: null, tainted: true };
        mixHalftoneLruSet(key, taintRes);
        return taintRes;
      }

      const outCanvas = document.createElement('canvas');
      outCanvas.width = size;
      outCanvas.height = size;
      const outCtx = outCanvas.getContext('2d');
      if (!outCtx) return { dataUrl: null, tainted: true };

      outCtx.fillStyle = '#0b0b0d';
      outCtx.fillRect(0, 0, size, size);
      outCtx.save();
      outCtx.globalAlpha = 0.28;
      outCtx.drawImage(srcCanvas, 0, 0);
      outCtx.restore();

      const step = size >= 380 ? 7.2 : 6.4;
      const maxR = step * 0.52;
      const angle = 22.5 * Math.PI / 180;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const cx = size * 0.5;
      const cy = size * 0.5;
      const diag = Math.ceil(Math.hypot(size, size) * 0.55);
      const sampleOffset = Math.max(1, Math.floor(step * 0.28));
      const offsets = [
        [0, 0],
        [-sampleOffset, 0],
        [sampleOffset, 0],
        [0, -sampleOffset],
        [0, sampleOffset]
      ];

      for (let gy = -diag; gy <= diag; gy += step) {
        for (let gx = -diag; gx <= diag; gx += step) {
          const px = cx + gx * cosA - gy * sinA;
          const py = cy + gx * sinA + gy * cosA;
          if (px < -maxR || py < -maxR || px > size + maxR || py > size + maxR) continue;

          let rSum = 0;
          let gSum = 0;
          let bSum = 0;
          let cnt = 0;
          for (let k = 0; k < offsets.length; k++) {
            const sx = Math.max(0, Math.min(size - 1, Math.round(px + offsets[k][0])));
            const sy = Math.max(0, Math.min(size - 1, Math.round(py + offsets[k][1])));
            const idx = (sy * size + sx) * 4;
            rSum += pixels[idx];
            gSum += pixels[idx + 1];
            bSum += pixels[idx + 2];
            cnt++;
          }
          const avgR = rSum / cnt;
          const avgG = gSum / cnt;
          const avgB = bSum / cnt;
          const lum = (0.2126 * avgR + 0.7152 * avgG + 0.0722 * avgB) / 255;

          const normL = Math.max(0, Math.min(1, (lum - 0.07) / 0.88));
          const contrastL = normL * normL * (3 - 2 * normL);
          const dotR = maxR * Math.pow(contrastL, 0.68);
          if (dotR < 0.65) continue;

          const boost = 1.06 + contrastL * 0.14;
          const cr = Math.min(255, Math.round(avgR * boost + 8));
          const cg = Math.min(255, Math.round(avgG * boost + 8));
          const cb = Math.min(255, Math.round(avgB * boost + 8));

          outCtx.fillStyle = `rgb(${cr},${cg},${cb})`;
          outCtx.beginPath();
          outCtx.arc(px, py, dotR, 0, Math.PI * 2);
          outCtx.fill();
        }
      }

      let dataUrl = null;
      try {
        dataUrl = outCanvas.toDataURL('image/jpeg', 0.9);
      } catch (_) {
        const failRes = { dataUrl: null, tainted: true };
        mixHalftoneLruSet(key, failRes);
        return failRes;
      }

      const result = { dataUrl, tainted: false };
      mixHalftoneLruSet(key, result);
      return result;
    })().finally(() => {
      mixHalftonePending.delete(key);
    });

    mixHalftonePending.set(key, job);
    return job;
  }

  function applyMixHalftone(coverEl, urls, opts) {
    if (!coverEl) return;
    const imgEl = coverEl.querySelector('.mix-halftone-img');
    const token = String(Date.now()) + '_' + Math.random().toString(36).slice(2, 7);
    coverEl.dataset.halftoneToken = token;
    renderMixHalftoneDataUrl(urls, opts).then((res) => {
      if (!coverEl.isConnected || coverEl.dataset.halftoneToken !== token) return;
      if (res && res.dataUrl && imgEl) {
        imgEl.src = res.dataUrl;
        coverEl.classList.add('mix-halftone-ready');
        coverEl.classList.remove('mix-halftone-fallback');
      } else {
        coverEl.classList.remove('mix-halftone-ready');
        coverEl.classList.add('mix-halftone-fallback');
      }
    }).catch(() => {
      if (!coverEl.isConnected || coverEl.dataset.halftoneToken !== token) return;
      coverEl.classList.remove('mix-halftone-ready');
      coverEl.classList.add('mix-halftone-fallback');
    });
  }
  window.applyMixHalftone = applyMixHalftone;

  function attachDailyMixOverlay(coverWrap, coverSources, mixNum) {
    if (!coverWrap || !mixNum) return;
    if (typeof ensureInterFontLoaded === 'function') ensureInterFontLoaded();
    coverWrap.classList.add('dm-cover-wrap');
    coverWrap.classList.remove('mix-halftone-ready', 'mix-halftone-fallback');
    const prevHt = coverWrap.querySelector('.mix-halftone-img');
    if (prevHt) prevHt.remove();
    const htImg = document.createElement('img');
    htImg.className = 'mix-halftone-img';
    htImg.alt = '';
    htImg.decoding = 'async';
    htImg.setAttribute('aria-hidden', 'true');
    coverWrap.appendChild(htImg);

    const prev = coverWrap.querySelector('.dm-cover-overlay');
    if (prev) prev.remove();
    const overlay = document.createElement('div');
    overlay.className = 'dm-cover-overlay';
    overlay.setAttribute('aria-hidden', 'true');
    overlay.innerHTML = '<div class="dm-cover-gradient"></div>' +
      '<div class="dm-cover-logo"></div>' +
      '<div class="dm-cover-footer">' +
      '<span class="dm-cover-label">MIX</span>' +
      '<span class="dm-cover-num">' + escapeHtml(String(mixNum)) + '</span>' +
      '</div>';
    coverWrap.appendChild(overlay);
    if (Array.isArray(coverSources) && coverSources.length > 0) {
      applyMixHalftone(coverWrap, coverSources);
    }
    const firstCover = Array.isArray(coverSources) ? coverSources.find(u => typeof u === 'string' && u.trim()) : coverSources;
    if (firstCover && typeof getCoverDominantColors === 'function') {
      getCoverDominantColors(firstCover).then((colors) => {
        const c1 = colors && colors[0];
        if (!c1 || c1 === 'rgb(80, 100, 140)' || c1 === 'rgb(80, 80, 120)') return;
        const m = typeof c1 === 'string' && c1.match(/(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
        if (!m) return;
        let r = parseInt(m[1], 10);
        let g = parseInt(m[2], 10);
        let b = parseInt(m[3], 10);
        const lum = (r * 299 + g * 587 + b * 114) / 1000;
        if (lum > 160) {
          const f = 160 / lum;
          r = Math.round(r * f);
          g = Math.round(g * f);
          b = Math.round(b * f);
        }
        coverWrap.style.setProperty('--dm-accent', `rgb(${r}, ${g}, ${b})`);
        coverWrap.style.setProperty('--dm-accent-rgba', `rgba(${r}, ${g}, ${b}, 0.92)`);
      }).catch(() => {});
    }
  }
  window.attachDailyMixOverlay = attachDailyMixOverlay;

  function spCard({ cover, gridCovers, title, sub, onClick, isExplicit = false, mixIndex }) {
    const card = document.createElement('div');
    card.className = 'sp-card';
    applyCoverTintToCard(card, (gridCovers && gridCovers[0]) || cover);

    const coverWrap = document.createElement('div');
    coverWrap.className = 'sp-card-cover';
    if (gridCovers && Array.isArray(gridCovers) && gridCovers.length >= 4) {
      const grid = document.createElement('div');
      grid.className = 'sp-grid-cover';
      gridCovers.slice(0, 4).forEach(c => {
        const gImg = document.createElement('img');
        gImg.alt = '';
        gImg.addEventListener('error', () => { gImg.style.visibility = 'hidden'; });
        gImg.src = c || '';
        grid.appendChild(gImg);
      });
      coverWrap.appendChild(grid);
      const numMatch = typeof title === 'string' ? (title.match(/(\d+)\s*$/) || title.match(/\b(\d+)\b/)) : null;
      const mixNum = mixIndex != null ? String(mixIndex) : (numMatch ? numMatch[1] : '');
      if (mixNum) {
        attachDailyMixOverlay(coverWrap, gridCovers, mixNum);
      }
    } else {
      appendCoverImage(coverWrap, cover);
    }

    const titleEl = document.createElement('div');
    titleEl.className = 'sp-card-title sp-fade';
    titleEl.textContent = title || '';

    const subEl = document.createElement('div');
    subEl.className = 'sp-card-sub sp-fade';
    if (isExplicit) {
      const badge = document.createElement('span');
      badge.className = 'explicit-badge';
      badge.setAttribute('data-tooltip', 'Explicit');
      badge.textContent = 'E';
      subEl.appendChild(badge);
    }
    const subText = document.createTextNode(sub || '');
    subEl.appendChild(subText);

    card.appendChild(coverWrap);
    card.appendChild(titleEl);
    card.appendChild(subEl);

    if (typeof onClick === 'function') {
      card.addEventListener('click', onClick);
    }
    return card;
  }

  function detectUserMusicRegion() {
    const sample = [...(state.favorites || []), ...(state.history || [])];
    let cyrCount = 0;
    let uaCount = 0;
    for (const t of sample) {
      if (!t) continue;
      const str = `${t.title || ''} ${t.artist || ''}`;
      if (/[а-яёіїєґ]/i.test(str)) cyrCount++;
      if (/[іїєґ]/i.test(str)) uaCount++;
    }
    const uiLang = (localStorage.getItem('riff_ui_lang') || '').toLowerCase();
    if (uiLang === 'uk' || (sample.length > 0 && uaCount / sample.length >= 0.15)) return 'ua';
    if (uiLang === 'ru' || (sample.length > 0 && cyrCount / sample.length >= 0.18) || (navigator.languages || []).some(l => /^ru/i.test(l))) return 'ru';
    if (uiLang === 'kz') return 'kz';
    const hasCyrPlaylist = (state.playlists || []).some(p => p && p.name && /[а-яёіїєґ]/i.test(p.name));
    if (hasCyrPlaylist) return 'ru';
    return 'us';
  }


  function isIrrelevantRecommendationClientTrack(track, userArtists = []) {
    if (!track) return true;
    const title = String(track.title || '').trim();
    const artist = String(track.artist || '').trim();
    if (!title || /^untitled$/i.test(title)) return true;
    const dur = Number(track.duration) || 0;
    if (dur > 0 && (dur < 45 || dur > 540)) return true;
    const fullText = `${artist} ${title}`;
    const lowerFull = fullText.toLowerCase();
    const userMatches = Array.isArray(userArtists) && userArtists.some((u) => {
      const clean = String(u || '').trim().toLowerCase();
      return clean.length >= 2 && lowerFull.includes(clean);
    });
    if (userMatches) return false;
    const NON_MUSIC_RE = /\b(full\s*album|reaction|interview|podcast|review|tutorial|making\s*of|behind\s*the\s*scenes|live\s*performance|full\s*concert|mashup|megamix|1\s*hour|hours?\s*loop|compilation|jukebox|audio\s*jukebox|lyrical\s*video|teaser|trailer|shorts|#shorts|karaoke|backing\s*track|off\s*vocal|tribute)\b/i;
    if (NON_MUSIC_RE.test(title)) return true;
    const INDIC_SCRIPT_RE = /[\u0900-\u0D7F]/;
    const userHasIndic = Array.isArray(userArtists) && userArtists.some((u) => INDIC_SCRIPT_RE.test(String(u || '')));
    if (!userHasIndic && (INDIC_SCRIPT_RE.test(title) || INDIC_SCRIPT_RE.test(artist))) return true;
    const REGIONAL_SPAM_RE = /(?:coke\s*studio\s*bharat|arijit\s*singh|faheem\s*abdullah|t-series|zee\s*music|saregama|sony\s*music\s*india|yrf|tips\s*official|pritam|jubin\s*nautiyal|neha\s*kakkar|shreya\s*ghoshal|atif\s*aslam|vishal-?shekhar|mithoon|sachin-?jigar|tanishk\s*bagchi|badshah|honey\s*singh|diljit\s*dosanjh|ap\s*dhillon|karan\s*aujla|sidhu\s*moose|anirudh\s*ravichander|a\.?\s*r\.?\s*rahman|b\s*praak|guru\s*randhawa|darshan\s*raval|arman\s*malik|stebin\s*ben|shilpa\s*rao|rahat\s*fateh|kishore\s*kumar|lata\s*mangeshkar|bollywood|punjabi\s*song|hindi\s*song|bhojpuri|шаман|shaman|газманов|любе|матушка\s*земля)/i;
    if (REGIONAL_SPAM_RE.test(fullText)) return true;
    return false;
  }

  function getUserTopArtistsForHome(maxCount = 8) {
    const artistCounts = new Map();
    const displayMap = new Map();
    const addArt = (raw, weight = 1) => {
      const clean = String(raw || '').replace(/\s*-\s*Topic$/i, '').split(/[,;&\/×]|\s+(?:feat\.?|ft\.?|featuring|with|x)\s+/i)[0].trim();
      if (!clean || clean.length < 2 || /^unknown\s+artist$/i.test(clean)) return;
      const key = clean.toLowerCase();
      artistCounts.set(key, (artistCounts.get(key) || 0) + weight);
      if (!displayMap.has(key)) displayMap.set(key, clean);
    };
    (state.favorites || []).forEach((t) => t && addArt(t.artist || t.uploader, 3));
    (state.history || []).slice(0, 60).forEach((t) => t && addArt(t.artist || t.uploader, 2));
    (state.playlists || []).slice(0, 8).forEach((pl) => {
      (pl && Array.isArray(pl.tracks) ? pl.tracks.slice(0, 25) : []).forEach((t) => t && addArt(t.artist || t.uploader, 1));
    });
    return [...artistCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, maxCount)
      .map(([k]) => displayMap.get(k));
  }

  async function renderTrending() {
    const sec = document.getElementById('sp-trend-sec');
    const row = document.getElementById('sp-trend');
    if (!sec || !row) return;
    if (!getAdv('my_wave', true)) {
      sec.hidden = true;
      return;
    }

    const region = detectUserMusicRegion();
    const topArtists = getUserTopArtistsForHome(5);
    const trendSig = `${region}::${topArtists.map((a) => a.toLowerCase()).join('|')}`;

    const rawLocal = safeJson('riff_trending_cache_v3', null);
    const localMatches = Boolean(rawLocal && rawLocal.sig === trendSig && Array.isArray(rawLocal.tracks));
    const memItem = window.HomeCache && window.HomeCache.store ? window.HomeCache.store['home_trending_v3'] : null;
    const memMatches = Boolean(memItem && memItem.data && memItem.data.sig === trendSig && Array.isArray(memItem.data.tracks));
    const cachedRaw = memMatches ? memItem.data.tracks : (localMatches ? rawLocal.tracks : null);
    const cachedPool = Array.isArray(cachedRaw) ? cachedRaw.filter((t) => !isIrrelevantRecommendationClientTrack(t, topArtists)) : null;
    const cacheTs = memMatches ? (memItem.ts || 0) : (localMatches ? (rawLocal.ts || 0) : 0);
    const isFresh = Boolean(cachedPool && cachedPool.length > 0 && cacheTs > 0 && (Date.now() - cacheTs < 2 * 3600 * 1000));

    if (cachedPool && cachedPool.length > 0) {
      row._lastHomeSig = '';
      renderTrendingCards(row, cachedPool);
      sec.hidden = false;
      if (isFresh) return;
    } else {
      sec.hidden = false;
      renderHomeCompactSkeleton(row, 10);
    }

    try {
      const port = state.serverPort || 38472;
      const res = await fetch(`http://127.0.0.1:${port}/api/trending?region=${encodeURIComponent(region)}&artists=${encodeURIComponent(topArtists.join(','))}`, {
        signal: AbortSignal.timeout(12000)
      });
      const data = await res.json();
      const cleanTracks = (data && data.success && Array.isArray(data.tracks) ? data.tracks : []).filter((t) => !isIrrelevantRecommendationClientTrack(t, topArtists));
      if (cleanTracks.length > 0) {
        if (window.HomeCache) {
          window.HomeCache.set('home_trending_v3', { sig: trendSig, tracks: cleanTracks });
        }
        try {
          localStorage.setItem('riff_trending_cache_v3', JSON.stringify({ ts: Date.now(), sig: trendSig, tracks: cleanTracks }));
        } catch (_) {}
        row._lastHomeSig = '';
        renderTrendingCards(row, cleanTracks);
        sec.hidden = false;
      } else if (!cachedPool || cachedPool.length === 0) {
        sec.hidden = true;
      }
    } catch (_) {
      if (!cachedPool || cachedPool.length === 0) {
        sec.hidden = true;
      }
    }
  }

  function renderTrendingCards(row, tracks) {
    if (!row) return;
    const isCompactShelf = row.id === 'sp-trend';
    const isChartCarousel = row.id === 'sp-chart';
    const baseFiltered = (tracks || []).filter(item => isPlayableHomeTrack(item) && !isTrackBlocked(item) && !isArtistBlocked(item.artist) && !isTrackFailedOrUnavailable(item) && Boolean((typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(item) : '') || item.thumbnail || item.cover));

    if (isCompactShelf) {
      const seenKeys = new Set();
      const cleanTracks = [];
      for (const item of baseFiltered) {
        const key = (String(item.artist || '').trim().toLowerCase() + '::' + String(item.title || '').trim().toLowerCase());
        if (!key || seenKeys.has(key)) continue;
        seenKeys.add(key);
        cleanTracks.push(item);
        if (cleanTracks.length >= 10) break;
      }
      const sig = 'compact|' + cleanTracks.map(item => (item.id || item.title) + ':' + (item.duration || 0)).join(',');
      if (row._lastHomeSig === sig && row.children.length > 0) {
        syncHomeCompactPlayingState();
        return;
      }
      row._lastHomeSig = sig;
      renderHomeCompactTrackGrid(row, cleanTracks, 'search');
      return;
    }

    const filteredTracks = baseFiltered;
    const sig = (isChartCarousel ? 'chart|' : '') + filteredTracks.map(item => item.id).join(',');
    if (row._lastHomeSig === sig && row.children.length > 0) {
      if (isChartCarousel && typeof updateDiscoveryRowArrows === 'function') {
        updateDiscoveryRowArrows('sp-chart', 'btn-chart-prev', 'btn-chart-next');
      }
      return;
    }
    row._lastHomeSig = sig;
    row.innerHTML = '';
    if (isChartCarousel) {
      row.className = 'sp-row hd-row sp-chart-row';
    }
    filteredTracks.forEach((track, idx) => {
      const card = spCard({
        cover: (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(track) : '') || track.thumbnail || track.cover || '',
        title: track.title || 'Untitled',
        sub: track.artist || track.uploader || 'Unknown artist',
        isExplicit: isTrackExplicit(track),
        onClick: () => {
          state.isRadioQueue = false;
          setExact(null);
          playTrack(track, [...filteredTracks], idx);
        }
      });
      row.appendChild(card);
    });
    bindHorizontalWheel(row);
    requestAnimationFrame(() => {
      updateRowFade(row);
      if (isChartCarousel && typeof updateDiscoveryRowArrows === 'function') {
        updateDiscoveryRowArrows('sp-chart', 'btn-chart-prev', 'btn-chart-next');
      }
    });
    refreshOverflowFades(row);
  }

  var MIX_KEY = 'riff_daily_mixes';


  function applyHomeLayout() {
    const isRiff = (localStorage.getItem('riff_home_layout') || 'spotify') === 'riff';
    const sp = !isRiff;
    document.body.classList.toggle('home-spotify', sp);
    const btnToggle = document.getElementById('btn-toggle-riff-home');
    if (btnToggle) btnToggle.classList.toggle('active', isRiff);
    const btnSp = document.getElementById('home-layout-spotify');
    const btnRiff = document.getElementById('home-layout-riff');
    if (btnSp) btnSp.classList.toggle('active', sp);
    if (btnRiff) btnRiff.classList.toggle('active', !sp);
    const settingHomeImg = document.getElementById('setting-home-app-icon');
    if (settingHomeImg && typeof resolveAppIconSrc === 'function') {
      settingHomeImg.src = resolveAppIconSrc(localStorage.getItem('riff_app_icon'));
    }
    const descEl = document.querySelector('#setting-home-layout div[style*="margin-top"]');
    if (descEl) descEl.style.display = 'none';
    if (sp) {
      renderSpotifyHome();
    } else {
      const spHome = document.getElementById('sp-home');
      const homeHero = document.getElementById('home-hero');
      if (spHome) spHome.style.display = 'none';
      if (homeHero) {
        homeHero.classList.remove('hidden');
        homeHero.style.display = '';
      }
      initHomeHero();
      if (!myWaveCurrentTracks || myWaveCurrentTracks.length === 0) {
        loadHomePage();
      }
    }
  }

  var btnToggleRiffHome = document.getElementById('btn-toggle-riff-home');
  if (btnToggleRiffHome) {
    btnToggleRiffHome.addEventListener('click', () => {
      const cur = localStorage.getItem('riff_home_layout') || 'spotify';
      const next = cur === 'riff' ? 'spotify' : 'riff';
      localStorage.setItem('riff_home_layout', next);
      applyHomeLayout();
    });
  }
  var btnHomeSpotify = document.getElementById('home-layout-spotify');
  var btnHomeRiff = document.getElementById('home-layout-riff');
  if (btnHomeSpotify) {
    btnHomeSpotify.addEventListener('click', () => {
      localStorage.setItem('riff_home_layout', 'spotify');
      applyHomeLayout();
    });
  }
  if (btnHomeRiff) {
    btnHomeRiff.addEventListener('click', () => {
      localStorage.setItem('riff_home_layout', 'riff');
      applyHomeLayout();
    });
  }

  cacheModal = document.getElementById('cache-modal');
  var cacheModalCard = document.querySelector('.cache-modal-card');
  var btnCancelCache = document.getElementById('btn-cancel-cache');
  var btnConfirmClearCache = document.getElementById('btn-confirm-clear-cache');
  var cacheAudioSize = document.getElementById('cache-audio-size');
  var cacheWebSize = document.getElementById('cache-web-size');

  var CACHE_BAR_MAX_BYTES = 4 * 1024 * 1024 * 1024;
  var CACHE_BAR_SAFE_STOP = 0.25;
  var CACHE_BAR_DANGER_STOP = 0.75;
  var CACHE_BAR_MIN_VISIBLE_PX = 4;

  var cacheBars = {
    audio: { canvas: document.getElementById('cache-audio-bar'), current: 0, from: 0, to: 0, t0: 0, dur: 0 },
    web: { canvas: document.getElementById('cache-web-bar'), current: 0, from: 0, to: 0, t0: 0, dur: 0 }
  };
  cacheRafId = 0;
  var cachePhase = 0;
  var cacheSpeed = 0.06;
  var cacheTargetSpeed = 0.06;
  var cacheBusy = false;
  var cacheColors = { primary: '#6750A4', dim: '#E6E0E9', warn: '#F9A825', error: '#B3261E' };

  function formatStorageBytes(bytes) {
    const b = Math.max(0, Number(bytes) || 0);
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
    return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function measureLocalStorageBytes() {
    let total = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || '';
        const v = localStorage.getItem(k) || '';
        total += (k.length + v.length) * 2;
      }
    } catch (_) {}
    return total;
  }

  async function refreshAppleStorageBar() {
    const card = document.getElementById('apple-storage-card');
    if (!card) return;
    let stats = { tracks: 0, covers: 0, other: 0, extra: 0, localData: 0 };
    try {
      if (window.electronAPI && typeof window.electronAPI.getCacheSize === 'function') {
        const res = await window.electronAPI.getCacheSize();
        if (res && typeof res === 'object') {
          stats.tracks = Number(res.tracks !== undefined ? res.tracks : (res.audio || 0) * 0.82) || 0;
          stats.covers = Number(res.covers !== undefined ? res.covers : (res.audio || 0) * 0.18) || 0;
          stats.other = Number(res.other !== undefined ? res.other : (res.web || 0)) || 0;
          stats.extra = Number(res.extra || 0) || 0;
          stats.localData = Number(res.localData || 0) || 0;
        }
      }
    } catch (_) {}

    stats.localData += measureLocalStorageBytes();
    const totalBytes = stats.tracks + stats.covers + stats.other + stats.extra + stats.localData;
    const totalEl = document.getElementById('apple-storage-total');
    if (totalEl) totalEl.textContent = formatStorageBytes(totalBytes);

    const catMap = {
      tracks: { bytes: stats.tracks, label: typeof t === 'function' ? t('Tracks') : 'Tracks' },
      covers: { bytes: stats.covers, label: typeof t === 'function' ? t('Covers') : 'Covers' },
      other: { bytes: stats.other, label: typeof t === 'function' ? t('Other') : 'Other' },
      extra: { bytes: stats.extra, label: typeof t === 'function' ? t('Extra') : 'Extra' },
      local: { bytes: stats.localData, label: typeof t === 'function' ? t('Local Data') : 'Local Data' }
    };

    const barEl = document.getElementById('apple-storage-bar');
    if (barEl) {
      Object.keys(catMap).forEach((cat) => {
        const seg = barEl.querySelector(`.apple-storage-seg[data-cat="${cat}"]`);
        const valEl = card.querySelector(`.apple-legend-val[data-val="${cat}"]`);
        const info = catMap[cat];
        const sizeStr = formatStorageBytes(info.bytes);
        if (valEl) valEl.textContent = sizeStr;
        if (seg) {
          seg.dataset.sizeText = `${info.label}: ${sizeStr}`;
          if (totalBytes <= 0 || info.bytes <= 0) {
            if (cat === 'local' && totalBytes <= 0) {
              seg.style.setProperty('display', 'block', 'important');
              seg.style.setProperty('width', '100%', 'important');
              seg.style.setProperty('flex', '1 1 100%', 'important');
              seg.style.setProperty('min-width', '6px', 'important');
            } else {
              seg.style.setProperty('display', 'none', 'important');
              seg.style.setProperty('width', '0px', 'important');
              seg.style.setProperty('flex', '0 0 0px', 'important');
              seg.style.setProperty('min-width', '0px', 'important');
            }
          } else {
            const pct = Math.max(1.2, (info.bytes / totalBytes) * 100);
            seg.style.setProperty('display', 'block', 'important');
            seg.style.setProperty('width', `${pct.toFixed(2)}%`, 'important');
            seg.style.setProperty('flex', `1 1 ${pct.toFixed(2)}%`, 'important');
            seg.style.setProperty('min-width', '6px', 'important');
          }
        }
      });
    }
  }
  window.refreshAppleStorageBar = refreshAppleStorageBar;

  function initAppleStorageBarUI() {
    const card = document.getElementById('apple-storage-card');
    if (!card || card._appleStorageBound) return;
    card._appleStorageBound = true;

    const wrap = document.getElementById('apple-storage-bar-wrap');
    const bar = document.getElementById('apple-storage-bar');
    const tooltip = document.getElementById('apple-storage-tooltip');
    const showTipForSeg = (seg) => {
      if (!seg || !tooltip || !wrap) return;
      const txt = seg.dataset.sizeText || '';
      if (!txt) return;
      tooltip.textContent = txt;
      tooltip.classList.remove('hidden');
      const wrapRect = wrap.getBoundingClientRect();
      const segRect = seg.getBoundingClientRect();
      const center = (segRect.left - wrapRect.left) + (segRect.width / 2);
      const clamped = Math.max(48, Math.min(wrapRect.width - 48, center));
      tooltip.style.left = `${Math.round(clamped)}px`;
    };
    const hideTip = () => {
      if (tooltip) tooltip.classList.add('hidden');
    };

    if (bar) {
      bar.querySelectorAll('.apple-storage-seg').forEach((seg) => {
        seg.dataset.tooltip = seg.dataset.sizeText || '';
        seg.addEventListener('mouseenter', () => {
          seg.dataset.tooltip = seg.dataset.sizeText || '';
        });
      });
    }
    document.addEventListener('click', hideTip);

    const btnRefresh = document.getElementById('btn-refresh-storage-bar');
    if (btnRefresh) {
      btnRefresh.addEventListener('click', () => {
        refreshAppleStorageBar();
      });
    }

    const btnClear = document.getElementById('btn-inline-clear-cache');
    if (btnClear) {
      btnClear.addEventListener('click', async () => {
        if (btnClear.disabled) return;
        btnClear.disabled = true;
        const progBox = document.getElementById('apple-storage-clear-progress');
        const progFill = document.getElementById('apple-storage-clear-fill');
        if (progBox && progFill) {
          progBox.classList.remove('hidden');
          progFill.style.width = '35%';
        }
        try {
          if (window.electronAPI && typeof window.electronAPI.clearCache === 'function') {
            await window.electronAPI.clearCache();
          }
          if (progFill) progFill.style.width = '100%';
          await refreshAppleStorageBar();
          if (typeof refreshCachedTrackIds === 'function') refreshCachedTrackIds();
        } catch (_) {
          showToast('Failed to clear cache', 'error');
        } finally {
          setTimeout(() => {
            if (progBox) progBox.classList.add('hidden');
            if (progFill) progFill.style.width = '0%';
            btnClear.disabled = false;
          }, 320);
        }
      });
    }

    refreshAppleStorageBar();
  }
  setTimeout(initAppleStorageBarUI, 120);

  async function updateMusicFolderUI() {
    const elPath = document.getElementById('music-folder-path');
    if (!elPath) return;
    try {
      if (window.electronAPI && window.electronAPI.getDataDir) {
        const info = await window.electronAPI.getDataDir();
        if (info && info.dir) {
          elPath.textContent = info.isCustom ? info.dir : `${info.dir} (default)`;
          return;
        }
      }
    } catch (e) {
      console.warn('getDataDir failed', e);
    }
    elPath.textContent = 'Unavailable';
  }

  var btnChangeMusicFolder = document.getElementById('btn-change-music-folder');
  if (btnChangeMusicFolder) {
    btnChangeMusicFolder.addEventListener('click', async () => {
      if (!window.electronAPI || !window.electronAPI.pickDataDir) return;
      if (btnChangeMusicFolder.disabled) return;
      let info = null;
      try { info = await window.electronAPI.getDataDir(); } catch (e) {}
      const dir = await window.electronAPI.pickDataDir();
      if (!dir) return;
      if (info && info.dir && dir === info.dir) {
        showToast('This is already the music folder');
        return;
      }
      const move = window.confirm(
        'Move your existing music to the new folder?\n\n' +
        'OK: move all downloaded and imported files, then restart Riff.\n' +
        'Cancel: switch to the new folder without moving (files stay in the old one).'
      );
      btnChangeMusicFolder.disabled = true;
      const originalLabel = btnChangeMusicFolder.textContent;
      btnChangeMusicFolder.textContent = move ? 'Moving...' : 'Switching...';
      showToast(move ? 'Moving your music, this may take a while...' : 'Switching music folder...');
      let res = null;
      try {
        res = await window.electronAPI.setDataDir(dir, move);
      } catch (e) {
        res = { ok: false, error: e.message };
      }
      if (!res || !res.ok) {
        showToast((res && res.error) || 'Could not change the music folder', 'error');
        btnChangeMusicFolder.disabled = false;
        btnChangeMusicFolder.textContent = originalLabel;
        return;
      }
      btnChangeMusicFolder.textContent = 'Restarting...';
      showToast('Restarting Riff...');
      setTimeout(() => { if (window.electronAPI.restartApp) window.electronAPI.restartApp(); }, 400);
    });
  }

  async function updateDownloadFolderUI() {
    const elPath = document.getElementById('download-folder-path');
    const btnReset = document.getElementById('btn-reset-download-folder');
    if (elPath) {
      try {
        if (window.electronAPI && window.electronAPI.getDownloadDir) {
          const info = await window.electronAPI.getDownloadDir();
          if (info && info.dir) {
            elPath.textContent = info.isCustom ? info.dir : `${info.dir} (default)`;
            if (btnReset) btnReset.classList.toggle('hidden', !info.isCustom);
            return;
          }
        }
      } catch (e) {
        console.warn('getDownloadDir failed', e);
      }
      elPath.textContent = 'Unavailable';
    }
    if (btnReset) btnReset.classList.add('hidden');
  }

  var btnChangeDownloadFolder = document.getElementById('btn-change-download-folder');
  if (btnChangeDownloadFolder) {
    btnChangeDownloadFolder.addEventListener('click', async () => {
      if (!window.electronAPI || !window.electronAPI.pickDownloadDir) return;
      if (btnChangeDownloadFolder.disabled) return;
      let info = null;
      try { info = await window.electronAPI.getDownloadDir(); } catch (e) {}
      const dir = await window.electronAPI.pickDownloadDir();
      if (!dir) return;
      if (info && info.dir && dir === info.dir) {
        showToast('This is already the download folder');
        return;
      }
      btnChangeDownloadFolder.disabled = true;
      let res = null;
      try {
        res = await window.electronAPI.setDownloadDir(dir);
      } catch (e) {
        res = { ok: false, error: e.message };
      }
      btnChangeDownloadFolder.disabled = false;
      if (!res || !res.ok) {
        showToast((res && res.error) || 'Could not change the download folder', 'error');
        return;
      }
      updateDownloadFolderUI();
      updateDownloadCaptionPath();
    });
  }

  var btnResetDownloadFolder = document.getElementById('btn-reset-download-folder');
  if (btnResetDownloadFolder) {
    btnResetDownloadFolder.addEventListener('click', async () => {
      if (!window.electronAPI || !window.electronAPI.resetDownloadDir) return;
      if (btnResetDownloadFolder.disabled) return;
      btnResetDownloadFolder.disabled = true;
      let res = null;
      try {
        res = await window.electronAPI.resetDownloadDir();
      } catch (e) {
        res = { ok: false, error: e.message };
      }
      btnResetDownloadFolder.disabled = false;
      if (!res || !res.ok) {
        showToast((res && res.error) || 'Could not reset the download folder', 'error');
        return;
      }
      updateDownloadFolderUI();
    });
  }

  var btnDeleteOfflineTrack = document.getElementById('btn-delete-offline-track');
  if (btnDeleteOfflineTrack) {
    btnDeleteOfflineTrack.addEventListener('click', async () => {
      if (!trackToDownload || !trackToDownload.id) return;
      try {
        await fetch(`http://127.0.0.1:${state.serverPort}/api/offline-delete?id=${encodeURIComponent(trackToDownload.id)}`, { method: 'POST' });
        updateOfflineStorageUI();
        if (el.downloadModal) closeModal(el.downloadModal);
      } catch (e) {
        showToast('Failed to delete offline track');
      }
    });
  }

  var btnClearOffline = document.getElementById('btn-clear-offline');
  var clearOfflineModal = document.getElementById('clear-offline-modal');
  var btnCancelClearOffline = document.getElementById('btn-cancel-clear-offline');
  var btnConfirmClearOffline = document.getElementById('btn-confirm-clear-offline');

  if (btnClearOffline && clearOfflineModal) {
    btnClearOffline.addEventListener('click', () => {
      openModal(clearOfflineModal);
    });
  }
  if (btnCancelClearOffline && clearOfflineModal) {
    btnCancelClearOffline.addEventListener('click', () => {
      closeModal(clearOfflineModal);
    });
  }
  if (btnConfirmClearOffline && clearOfflineModal) {
    btnConfirmClearOffline.addEventListener('click', async () => {
      try {
        await fetch(`http://127.0.0.1:${state.serverPort}/api/clear-offline-library`, { method: 'POST' });
        updateOfflineStorageUI();
      } catch (e) {
        showToast('Failed to clear offline library');
      }
      closeModal(clearOfflineModal);
    });
  }

  var toolsPollInterval = null;
  var toolsToastEl = null;
  var toolsToastAutoCloseTimer = null;
  var toolsToastHidden = false;
  var toolsPromptDismissed = false;
  var toolsStartupPromptHandled = false;
  var toolsWasDownloading = false;

  var TOOLS_SOLAR_ICONS = {
    download: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" clip-rule="evenodd" d="M12 3.25C12.4142 3.25 12.75 3.58579 12.75 4V14.1893L15.4697 11.4697C15.7626 11.1768 16.2374 11.1768 16.5303 11.4697C16.8232 11.7626 16.8232 12.2374 16.5303 12.5303L12.5303 16.5303C12.2374 16.8232 11.7626 16.8232 11.4697 16.5303L7.46967 12.5303C7.17678 12.2374 7.17678 11.7626 7.46967 11.4697C7.76256 11.1768 8.23744 11.1768 8.53033 11.4697L11.25 14.1893V4C11.25 3.58579 11.5858 3.25 12 3.25ZM4 17.25C4.41421 17.25 4.75 17.5858 4.75 18C4.75 18.6904 5.30964 19.25 6 19.25H18C18.6904 19.25 19.25 18.6904 19.25 18C19.25 17.5858 19.5858 17.25 20 17.25C20.4142 17.25 20.75 17.5858 20.75 18C20.75 19.5188 19.5188 20.75 18 20.75H6C4.48122 20.75 3.25 19.5188 3.25 18C3.25 17.5858 3.58579 17.25 4 17.25Z"/></svg>',
    cloudDownload: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" clip-rule="evenodd" d="M12 3.25C8.5594 3.25 5.7145 5.79248 5.25285 9.10722C3.37758 9.81103 2 11.6227 2 13.75C2 16.5114 4.23858 18.75 7 18.75H17C19.7614 18.75 22 16.5114 22 13.75C22 11.4106 20.3935 9.44653 18.2226 8.90255C17.5612 5.67617 15.0257 3.25 12 3.25ZM12.75 9C12.75 8.58579 12.4142 8.25 12 8.25C11.5858 8.25 11.25 8.58579 11.25 9V13.1893L10.0303 11.9697C9.73744 11.6768 9.26256 11.6768 8.96967 11.9697C8.67678 12.2626 8.67678 12.7374 8.96967 13.0303L11.4697 15.5303C11.7626 15.8232 12.2374 15.8232 12.5303 15.5303L15.0303 13.0303C15.3232 12.7374 15.3232 12.2626 15.0303 11.9697C14.7374 11.6768 14.2626 11.6768 13.9697 11.9697L12.75 13.1893V9Z"/></svg>',
    hide: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" clip-rule="evenodd" d="M4.43057 8.51192C4.70014 8.19743 5.17361 8.161 5.48811 8.43057L12 14.0122L18.5119 8.43057C18.8264 8.16101 19.2999 8.19743 19.5695 8.51192C19.839 8.82642 19.8026 9.29989 19.4881 9.56946L12.4881 15.5695C12.2072 15.8102 11.7928 15.8102 11.5119 15.5695L4.51192 9.56946C4.19743 9.29989 4.161 8.82641 4.43057 8.51192Z"/></svg>',
    cancel: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" clip-rule="evenodd" d="M22 12C22 17.5228 17.5228 22 12 22C6.47715 22 2 17.5228 2 12C2 6.47715 6.47715 2 12 2C17.5228 2 22 6.47715 22 12ZM8.96963 8.96965C9.26252 8.67676 9.73739 8.67676 10.0303 8.96965L12 10.9393L13.9696 8.96967C14.2625 8.67678 14.7374 8.67678 15.0303 8.96967C15.3232 9.26256 15.3232 9.73744 15.0303 10.0303L13.0606 12L15.0303 13.9696C15.3232 14.2625 15.3232 14.7374 15.0303 15.0303C14.7374 15.3232 14.2625 15.3232 13.9696 15.0303L12 13.0607L10.0303 15.0303C9.73742 15.3232 9.26254 15.3232 8.96965 15.0303C8.67676 14.7374 8.67676 14.2625 8.96965 13.9697L10.9393 12L8.96963 10.0303C8.67673 9.73742 8.67673 9.26254 8.96963 8.96965Z"/></svg>',
    retry: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" clip-rule="evenodd" d="M12 3.25C7.16751 3.25 3.25 7.16751 3.25 12C3.25 16.8325 7.16751 20.75 12 20.75C15.9781 20.75 19.336 18.0953 20.3991 14.4622C20.5156 14.0645 20.9324 13.8367 21.3301 13.9532C21.7278 14.0698 21.9556 14.4865 21.8391 14.8842C20.5944 19.1337 16.6633 22.25 12 22.25C6.33908 22.25 1.75 17.6609 1.75 12C1.75 6.33908 6.33908 1.75 12 1.75C14.7995 1.75 17.3385 2.87266 19.1904 4.69156L19.25 3C19.2647 2.58605 19.6122 2.26237 20.0262 2.27707C20.4401 2.29176 20.7638 2.63928 20.7491 3.05324L20.6164 6.79458C20.6018 7.20357 20.2624 7.52509 19.8533 7.51774L16.1112 7.45053C15.697 7.44309 15.3673 7.10134 15.3747 6.6872C15.3822 6.27305 15.7239 5.94335 16.1381 5.95079L18.3081 5.98977C16.7099 4.29972 14.4744 3.25 12 3.25Z"/></svg>',
    spinner: '<svg class="riff-g-spinner sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" pathLength="100" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>',
    done: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" clip-rule="evenodd" d="M22 12C22 17.5228 17.5228 22 12 22C6.47715 22 2 17.5228 2 12C2 6.47715 6.47715 2 12 2C17.5228 2 22 6.47715 22 12ZM16.0303 8.96967C16.3232 9.26256 16.3232 9.73744 16.0303 10.0303L11.0303 15.0303C10.7374 15.3232 10.2626 15.3232 9.96967 15.0303L7.96967 13.0303C7.67678 12.7374 7.67678 12.2626 7.96967 11.9697C8.26256 11.6768 8.73744 11.6768 9.03033 11.9697L10.5 13.4393L12.7348 11.2045L14.9697 8.96967C15.2626 8.67678 15.7374 8.67678 16.0303 8.96967Z"/></svg>',
    error: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" clip-rule="evenodd" d="M22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 17.5228 6.47715 22 12 22C17.5228 22 22 17.5228 22 12ZM12 6.25C12.4142 6.25 12.75 6.58579 12.75 7V13C12.75 13.4142 12.4142 13.75 12 13.75C11.5858 13.75 11.25 13.4142 11.25 13V7C11.25 6.58579 11.5858 6.25 12 6.25ZM12 17C12.5523 17 13 16.5523 13 16C13 15.4477 12.5523 15 12 15C11.4477 15 11 15.4477 11 16C11 16.5523 11.4477 17 12 17Z"/></svg>'
  };

  function formatToolsMb(downloadedBytes, totalBytes) {
    const dl = Number(downloadedBytes) || 0;
    const tot = Number(totalBytes) || 0;
    if (dl <= 0 && tot <= 0) return '';
    const dlMb = (dl / (1024 * 1024)).toFixed(1);
    if (tot > 0) {
      const totMb = (tot / (1024 * 1024)).toFixed(1);
      return `${dlMb} / ${totMb} MB`;
    }
    return `${dlMb} MB`;
  }

  function clearToolsToastAutoClose() {
    if (toolsToastAutoCloseTimer) {
      clearTimeout(toolsToastAutoCloseTimer);
      toolsToastAutoCloseTimer = null;
    }
  }

  function dismissToolsToast(immediate = false) {
    clearToolsToastAutoClose();
    if (!toolsToastEl) return;
    const target = toolsToastEl;
    toolsToastEl = null;
    if (immediate || document.body.classList.contains('perf')) {
      target.remove();
      return;
    }
    target.classList.add('leaving');
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      target.remove();
    };
    target.addEventListener('animationend', finish, { once: true });
    setTimeout(finish, 220);
  }

  function ensureToolsToastEl() {
    const container = document.getElementById('toast-container');
    if (!container) return null;
    if (toolsToastEl && toolsToastEl.isConnected && !toolsToastEl.classList.contains('leaving')) {
      return toolsToastEl;
    }
    const toast = document.createElement('div');
    toast.className = 'riff-toast riff-tools-toast';
    toast.id = 'riff-tools-toast';
    container.insertBefore(toast, container.firstChild);
    toolsToastEl = toast;
    return toast;
  }

  function renderToolsToast(mode, opts = {}) {
    const container = document.getElementById('toast-container');
    if (!container) return;
    clearToolsToastAutoClose();

    const existed = Boolean(toolsToastEl && toolsToastEl.isConnected && !toolsToastEl.classList.contains('leaving'));
    const toast = ensureToolsToastEl();
    if (!toast) return;

    const tr = (s) => (typeof t === 'function' ? t(s) : s);
    const applyUpdate = (fn) => {
      if (existed && typeof animateToastWidth === 'function') {
        animateToastWidth(toast, fn);
      } else {
        fn();
      }
    };

    if (mode === 'downloading' && toast.dataset.mode === 'downloading') {
      const mbEl = toast.querySelector('.tools-toast-mb');
      const nextMb = opts.mbText || tr('Starting...');
      if (mbEl && mbEl.textContent !== nextMb) {
        applyUpdate(() => {
          mbEl.textContent = nextMb;
        });
      }
      return;
    }

    applyUpdate(() => {
      toast.dataset.mode = mode;
      if (mode === 'prompt') {
        toast.innerHTML = `
          <div class="tools-toast-row">
            <span class="tools-toast-icon">${TOOLS_SOLAR_ICONS.cloudDownload}</span>
            <span class="tools-toast-text">${escapeHtml(tr('Download yt-dlp & ffmpeg for playback'))}</span>
            <span class="tools-toast-actions">
              <button type="button" class="tools-toast-btn primary" data-tools-action="download" data-tooltip="${escapeHtml(tr('Download'))}">
                ${TOOLS_SOLAR_ICONS.download}
                <span>${escapeHtml(tr('Download'))}</span>
              </button>
              <button type="button" class="tools-toast-btn" data-tools-action="hide-prompt" data-tooltip="${escapeHtml(tr('Hide'))}">
                ${TOOLS_SOLAR_ICONS.hide}
                <span>${escapeHtml(tr('Hide'))}</span>
              </button>
            </span>
          </div>
        `;
      } else if (mode === 'downloading') {
        const mbLabel = opts.mbText || tr('Starting...');
        toast.innerHTML = `
          <div class="tools-toast-row">
            <span class="tools-toast-icon">${TOOLS_SOLAR_ICONS.spinner}</span>
            <span class="tools-toast-text">${escapeHtml(tr('Downloading tools'))}</span>
            <span class="tools-toast-mb">${escapeHtml(mbLabel)}</span>
            <span class="tools-toast-actions">
              <button type="button" class="tools-toast-btn" data-tools-action="hide-download" data-tooltip="${escapeHtml(tr('Hide'))}">
                ${TOOLS_SOLAR_ICONS.hide}
                <span>${escapeHtml(tr('Hide'))}</span>
              </button>
              <button type="button" class="tools-toast-btn danger" data-tools-action="cancel" data-tooltip="${escapeHtml(tr('Cancel'))}">
                ${TOOLS_SOLAR_ICONS.cancel}
                <span>${escapeHtml(tr('Cancel'))}</span>
              </button>
            </span>
          </div>
        `;
      } else if (mode === 'done') {
        toast.innerHTML = `
          <div class="tools-toast-row">
            <span class="tools-toast-icon success">${TOOLS_SOLAR_ICONS.done}</span>
            <span class="tools-toast-text">${escapeHtml(tr('Playback tools installed'))}</span>
          </div>
        `;
      } else if (mode === 'cancelled') {
        toast.innerHTML = `
          <div class="tools-toast-row">
            <span class="tools-toast-icon">${TOOLS_SOLAR_ICONS.cancel}</span>
            <span class="tools-toast-text">${escapeHtml(tr('Download cancelled'))}</span>
          </div>
        `;
      } else if (mode === 'error') {
        toast.innerHTML = `
          <div class="tools-toast-row">
            <span class="tools-toast-icon error">${TOOLS_SOLAR_ICONS.error}</span>
            <span class="tools-toast-text">${escapeHtml(tr('Tools download failed'))}</span>
            <span class="tools-toast-actions">
              <button type="button" class="tools-toast-btn primary" data-tools-action="download" data-tooltip="${escapeHtml(tr('Retry'))}">
                ${TOOLS_SOLAR_ICONS.retry}
                <span>${escapeHtml(tr('Retry'))}</span>
              </button>
              <button type="button" class="tools-toast-btn" data-tools-action="hide-prompt" data-tooltip="${escapeHtml(tr('Hide'))}">
                ${TOOLS_SOLAR_ICONS.hide}
              </button>
            </span>
          </div>
        `;
      }

      const btnDownload = toast.querySelector('[data-tools-action="download"]');
      if (btnDownload) {
        btnDownload.addEventListener('click', (e) => {
          e.stopPropagation();
          startToolsInstall();
        });
      }
      const btnHidePrompt = toast.querySelector('[data-tools-action="hide-prompt"]');
      if (btnHidePrompt) {
        btnHidePrompt.addEventListener('click', (e) => {
          e.stopPropagation();
          toolsPromptDismissed = true;
          toolsToastHidden = true;
          dismissToolsToast();
        });
      }
      const btnHideDownload = toast.querySelector('[data-tools-action="hide-download"]');
      if (btnHideDownload) {
        btnHideDownload.addEventListener('click', (e) => {
          e.stopPropagation();
          toolsToastHidden = true;
          dismissToolsToast();
        });
      }
      const btnCancel = toast.querySelector('[data-tools-action="cancel"]');
      if (btnCancel) {
        btnCancel.addEventListener('click', (e) => {
          e.stopPropagation();
          cancelToolsInstall();
        });
      }
    });

    if (mode === 'done' || mode === 'cancelled') {
      toolsToastAutoCloseTimer = setTimeout(() => {
        dismissToolsToast();
      }, mode === 'done' ? 2800 : 2200);
    }
  }

  function updateToolsUI(status) {
    if (!status) return;

    const prog = status.progress || {};
    const isDownloading = prog.status === 'downloading';
    const isCancelled = prog.status === 'cancelled';
    const errorMsg = status.error || prog.error || '';
    const isError = Boolean(errorMsg || prog.status === 'error');
    const isYtDlp = Boolean(status.ytdlp !== undefined ? status.ytdlp : status.ytDlp);
    const isFfmpeg = Boolean(status.ffmpeg || status.ffmpegOptional);
    const isReady = !isDownloading && isYtDlp && isFfmpeg;
    state.toolsReady = isReady;

    const dlBytes = typeof status.downloadedBytes === 'number' ? status.downloadedBytes : (Number(prog.downloadedBytes) || 0);
    const totBytes = typeof status.totalBytes === 'number' ? status.totalBytes : (Number(prog.totalBytes) || 0);
    const mbText = formatToolsMb(dlBytes, totBytes);

    const statusText = document.getElementById('tools-status-text');
    const btnInstall = document.getElementById('btn-install-tools');
    if (statusText) {
      if (isReady) {
        statusText.textContent = 'Installed';
        if (btnInstall) {
          btnInstall.classList.add('hidden');
          btnInstall.disabled = false;
        }
      } else if (isDownloading) {
        statusText.textContent = mbText ? `Downloading ${mbText}` : 'Downloading...';
        if (btnInstall) {
          btnInstall.classList.remove('hidden');
          btnInstall.disabled = true;
        }
      } else if (isError) {
        statusText.textContent = 'Download failed';
        if (btnInstall) {
          btnInstall.classList.remove('hidden');
          btnInstall.disabled = false;
        }
      } else {
        statusText.textContent = isCancelled ? 'Cancelled' : 'Not installed';
        if (btnInstall) {
          btnInstall.classList.remove('hidden');
          btnInstall.disabled = false;
        }
      }
    }

    if (isDownloading) {
      toolsWasDownloading = true;
      if (!toolsToastHidden) {
        renderToolsToast('downloading', { mbText });
      }
    } else if (isReady) {
      if (toolsWasDownloading) {
        toolsWasDownloading = false;
        if (!toolsToastHidden && toolsToastEl && toolsToastEl.isConnected) {
          renderToolsToast('done');
        } else {
          dismissToolsToast(true);
          if (typeof showToast === 'function') showToast('Playback tools installed', 'success');
        }
      } else if (toolsToastEl && toolsToastEl.isConnected) {
        dismissToolsToast();
      }
    } else if (isError) {
      if (toolsWasDownloading) {
        toolsWasDownloading = false;
        if (!toolsToastHidden) {
          renderToolsToast('error');
        } else if (typeof showToast === 'function') {
          showToast('Tools download failed', 'error');
        }
      }
    }
  }

  function stopToolsPolling() {
    if (toolsPollInterval) {
      clearInterval(toolsPollInterval);
      toolsPollInterval = null;
    }
  }

  function pollToolsStatus() {
    if (toolsPollInterval) return;
    toolsPollInterval = setInterval(async () => {
      if (!state.serverPort) return;
      try {
        const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/tools/status`);
        const status = await res.json();
        updateToolsUI(status);
        const prog = status.progress || {};
        const isDownloading = prog.status === 'downloading';
        const isReady = !isDownloading && Boolean(status.ytdlp !== undefined ? status.ytdlp : status.ytDlp) && Boolean(status.ffmpeg || status.ffmpegOptional);
        const isError = Boolean(status.error || prog.status === 'error');
        const isCancelled = prog.status === 'cancelled';
        if (isReady || isError || isCancelled) {
          stopToolsPolling();
        }
      } catch (e) {}
    }, 500);
  }

  function startToolsInstall() {
    const btnInstall = document.getElementById('btn-install-tools');
    if (btnInstall) btnInstall.disabled = true;

    toolsToastHidden = false;
    toolsPromptDismissed = false;
    toolsWasDownloading = true;
    renderToolsToast('downloading', { mbText: '' });

    if (state.serverPort) {
      fetch(`http://127.0.0.1:${state.serverPort}/api/tools/install`, { method: 'POST' }).catch(() => {
        fetch(`http://127.0.0.1:${state.serverPort}/api/tools-install`, { method: 'POST' }).catch(() => {});
      });
    }
    pollToolsStatus();
  }

  async function cancelToolsInstall() {
    stopToolsPolling();
    toolsWasDownloading = false;
    toolsPromptDismissed = true;
    if (state.serverPort) {
      try {
        await fetch(`http://127.0.0.1:${state.serverPort}/api/tools/cancel`, { method: 'POST' });
      } catch (_) {
        try {
          await fetch(`http://127.0.0.1:${state.serverPort}/api/tools-cancel`, { method: 'POST' });
        } catch (_) {}
      }
    }
    const statusText = document.getElementById('tools-status-text');
    const btnInstall = document.getElementById('btn-install-tools');
    if (statusText) statusText.textContent = 'Not installed';
    if (btnInstall) {
      btnInstall.classList.remove('hidden');
      btnInstall.disabled = false;
    }
    if (!toolsToastHidden) {
      renderToolsToast('cancelled');
    }
  }

  async function checkToolsStatus(promptUser = false) {
    if (!state.serverPort) return;
    try {
      const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/tools/status`);
      const status = await res.json();
      updateToolsUI(status);

      const prog = status.progress || {};
      const isDownloading = prog.status === 'downloading';
      const isYtDlp = Boolean(status.ytdlp !== undefined ? status.ytdlp : status.ytDlp);
      const isFfmpeg = Boolean(status.ffmpeg || status.ffmpegOptional);

      if (isDownloading) {
        state.toolsReady = false;
        pollToolsStatus();
      } else if (!isYtDlp || !isFfmpeg) {
        state.toolsReady = false;
        if (!toolsPromptDismissed && (promptUser || !toolsStartupPromptHandled)) {
          toolsStartupPromptHandled = true;
          toolsToastHidden = false;
          renderToolsToast('prompt');
        }
      } else {
        state.toolsReady = true;
        toolsStartupPromptHandled = true;
      }
    } catch (e) {}
  }

  var btnInstallTools = document.getElementById('btn-install-tools');
  if (btnInstallTools) {
    btnInstallTools.addEventListener('click', () => {
      startToolsInstall();
    });
  }



  var btnCopyDiagnostics = document.getElementById('btn-copy-diagnostics');
  var btnOpenShortcuts = document.getElementById('btn-open-shortcuts');
  var shortcutsModal = document.getElementById('shortcuts-modal');
  var btnCloseShortcutsModal = document.getElementById('btn-close-shortcuts-modal');

  var shortcutRecordingTarget = null;
  var shortcutRecordingCleanup = null;


  function stopShortcutRecording() {
    if (shortcutRecordingCleanup) {
      try { shortcutRecordingCleanup(); } catch (_) {}
      shortcutRecordingCleanup = null;
    }
    if (shortcutRecordingTarget) {
      shortcutRecordingTarget.classList.remove('recording');
      shortcutRecordingTarget = null;
    }
  }

  function startShortcutRecording(actionKey, btnEl) {
    stopShortcutRecording();
    shortcutRecordingTarget = btnEl;
    btnEl.classList.add('recording');
    btnEl.textContent = 'Press key...';

    const onKey = (e) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      if (e.key === 'Escape' || e.code === 'Escape') {
        stopShortcutRecording();
        renderShortcutsModalBody();
        return;
      }

      if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) {
        return;
      }

      activeShortcuts[actionKey] = {
        code: e.code,
        ctrl: !!(e.ctrlKey || e.metaKey),
        shift: !!e.shiftKey,
        alt: !!e.altKey
      };
      saveCustomShortcuts();
      stopShortcutRecording();
      renderShortcutsModalBody();
    };

    shortcutRecordingCleanup = () => {
      window.removeEventListener('keydown', onKey, true);
    };
    window.addEventListener('keydown', onKey, true);
  }

  function syncShortcutsDisabledToggleUI() {
    const disabled = areShortcutsDisabled();
    const btnToggle = document.getElementById('btn-toggle-shortcuts-disabled');
    if (btnToggle) {
      btnToggle.classList.toggle('active', disabled);
      btnToggle.setAttribute('aria-checked', disabled ? 'true' : 'false');
    }
    const rowsList = shortcutsModal ? shortcutsModal.querySelector('.shortcuts-rows-list') : null;
    if (rowsList) {
      rowsList.classList.toggle('shortcuts-list-disabled', disabled);
    }
  }

  var btnToggleShortcutsDisabled = document.getElementById('btn-toggle-shortcuts-disabled');
  if (btnToggleShortcutsDisabled && !btnToggleShortcutsDisabled._boundShortcutsToggle) {
    btnToggleShortcutsDisabled._boundShortcutsToggle = true;
    btnToggleShortcutsDisabled.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const nextDisabled = !areShortcutsDisabled();
      setShortcutsDisabled(nextDisabled);
      stopShortcutRecording();
      syncShortcutsDisabledToggleUI();
      if (typeof showToast === 'function') {
        const msg = nextDisabled ? 'Keyboard shortcuts disabled' : 'Keyboard shortcuts enabled';
        showToast(typeof t === 'function' ? t(msg) : msg, 'info');
      }
    });
  }

  function renderShortcutsModalBody() {
    if (!shortcutsModal) return;
    const bodyContainer = shortcutsModal.querySelector('.shortcuts-modal-body');
    if (!bodyContainer) return;

    const disabled = areShortcutsDisabled();
    const trLabel = (txt) => (typeof t === 'function' ? t(txt) : txt);
    const toggleTitleEl = shortcutsModal.querySelector('.shortcut-toggle-title');
    if (toggleTitleEl) toggleTitleEl.textContent = trLabel('Disable keyboard shortcuts');
    const toggleSubEl = shortcutsModal.querySelector('.shortcut-toggle-sub');
    if (toggleSubEl) toggleSubEl.textContent = trLabel('Ignore all app shortcuts (useful while gaming)');
    const hintText = trLabel('Click to rebind · Esc to cancel');
    const resetText = trLabel('Reset to defaults');

    let rowsHtml = `<div class="shortcuts-rows-list${disabled ? ' shortcuts-list-disabled' : ''}">`;

    for (const item of shortcutMetadata) {
      const binding = activeShortcuts[item.key] || defaultShortcuts[item.key];
      const badge = formatShortcutBadge(binding);
      const isCombo = badge.includes('+') || badge.length > 5;
      rowsHtml += `
        <div class="shortcut-row">
          <span class="shortcut-label">${escapeHtml(trLabel(item.label))}</span>
          <button type="button" class="shortcut-edit-btn${isCombo ? ' is-combo' : ''}" data-action="${item.key}" data-tooltip="${escapeHtml(trLabel('Click to change shortcut'))}">
            ${escapeHtml(badge)}
          </button>
        </div>
      `;
    }

    rowsHtml += `
      </div>
      <div class="shortcut-footer">
        <span class="shortcut-hint">${escapeHtml(hintText)}</span>
        <button type="button" class="shortcut-reset-btn" id="btn-reset-shortcuts">${escapeHtml(resetText)}</button>
      </div>
    `;

    bodyContainer.innerHTML = rowsHtml;
    syncShortcutsDisabledToggleUI();

    bodyContainer.querySelectorAll('.shortcut-edit-btn').forEach(btn => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        startShortcutRecording(btn.dataset.action, btn);
      });
    });

    const btnReset = bodyContainer.querySelector('#btn-reset-shortcuts');
    if (btnReset) {
      btnReset.addEventListener('click', (ev) => {
        ev.stopPropagation();
        stopShortcutRecording();
        activeShortcuts = { ...defaultShortcuts };
        try { localStorage.removeItem('riff_keyboard_shortcuts'); } catch (_) {}
        renderShortcutsModalBody();
      });
    }
  }

  if (btnOpenShortcuts && shortcutsModal) {
    btnOpenShortcuts.addEventListener('click', () => {
      stopShortcutRecording();
      renderShortcutsModalBody();
      openModal(shortcutsModal);
    });
    shortcutsModal.addEventListener('click', (event) => {
      if (event.target === shortcutsModal) {
        stopShortcutRecording();
        closeModal(shortcutsModal);
      }
    });
  }
  if (btnCloseShortcutsModal && shortcutsModal) {
    btnCloseShortcutsModal.addEventListener('click', () => {
      stopShortcutRecording();
      closeModal(shortcutsModal);
    });
  }

  if (btnCopyDiagnostics) {
    btnCopyDiagnostics.addEventListener('click', async () => {
      if (window.electronAPI && typeof window.electronAPI.getDiagnostics === 'function') {
        navigator.clipboard.writeText(await window.electronAPI.getDiagnostics());
        showToast('Diagnostics copied. Paste it into your report', 'info');
      }
    });
  }

  var btnOpenLogs = document.getElementById('btn-open-logs');
  if (btnOpenLogs) {
    btnOpenLogs.addEventListener('click', () => {
      if (window.electronAPI && typeof window.electronAPI.openLogsFolder === 'function') {
        window.electronAPI.openLogsFolder();
      }
    });
  }

  var trackArtCurrentTrack = null;


  function getSidebarOrder() {
    try {
      const raw = localStorage.getItem('riff_sidebar_order');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const valid = parsed.filter(id => DEFAULT_SIDEBAR_ORDER.includes(id));
          DEFAULT_SIDEBAR_ORDER.forEach(id => {
            if (!valid.includes(id)) valid.push(id);
          });
          return valid;
        }
      }
    } catch (_) {}
    return [...DEFAULT_SIDEBAR_ORDER];
  }

  function applySidebarOrder(order) {
    const currentOrder = order || getSidebarOrder();
    const nav = document.querySelector('#sidebar .sidebar-nav');
    const divider = nav ? nav.querySelector('.rail-divider') : null;
    if (!nav || !divider) return;
    currentOrder.forEach(viewId => {
      const btn = nav.querySelector(`.nav-item[data-view="${viewId}"]`);
      if (btn) {
        divider.parentNode.insertBefore(btn, divider);
      }
    });
    if (typeof updateNavIndicator === 'function') {
      requestAnimationFrame(() => updateNavIndicator(false));
    }
  }

  var DEFAULT_HOME_ORDER = [
    'sp-chart-sec',
    'sp-community-sec',
    'sp-made-sec',
    'sp-similar-artists-sec',
    'sp-trend-sec',
    'sp-artists-sec'
  ];

  var HOME_SECTION_DEFS = {
    'sp-chart-sec': { name: 'Top chart', icon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M10.0909 11.9629L19.3636 8.63087V14.1707C18.8126 13.8538 18.1574 13.67 17.4545 13.67C15.4964 13.67 13.9091 15.096 13.9091 16.855C13.9091 18.614 15.4964 20.04 17.4545 20.04C19.4126 20.04 21 18.614 21 16.855L21 7.49236C21 6.37238 21 5.4331 20.9123 4.68472C20.8999 4.57895 20.8852 4.4738 20.869 4.37569C20.7845 3.86441 20.6352 3.38745 20.347 2.98917C19.6621 2.36679 18.0233 1.93852 17.1298 2.14305C16.2657 2.34086 15.1944 2.74368 13.8808 3.23763L11.5963 4.09656C10.0494 4.72734 8.95707 5.57828 8.50501 6.81203C8.4545 7.22978 8.45452 7.7378 8.45455 8.33743V16.1307C7.90347 15.8138 7.24835 15.63 6.54545 15.63C4.58735 15.63 3 17.056 3 18.815C3 20.574 4.58735 22 6.54545 22C8.50355 22 10.0909 20.574 10.0909 18.815L10.0909 11.9629Z"/></svg>' },
    'sp-community-sec': { name: 'Community picks', icon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M8.50989 2.00001H15.49C17.1643 2.12352 18.0711 2.78958 18.4556 3.68678H5.54428C5.92879 2.78958 6.83555 2.12352 8.50989 2.00001Z"/><path fill="currentColor" d="M6.31052 4.72312C4.91989 4.72312 3.77963 5.56287 3.37629 6.74693C5.68865 6.35531 7.05399 6.35538 8.64002 6.35547H15.5321C17.1181 6.35538 18.4835 6.35531 20.7958 6.74693C20.3925 5.56287 19.2522 4.72312 17.8616 4.72312H6.31052Z"/><path fill="currentColor" fill-rule="evenodd" d="M15.3276 7.54204H8.67239C5.29758 7.54204 3.61017 7.54204 2.66232 8.52887C1.71447 9.5157 1.93748 11.0403 2.38351 14.0896L2.80648 16.9811C3.15626 19.3724 3.33115 20.568 4.22834 21.284C5.12553 22 6.4488 22 9.09534 22H14.9046C17.5512 22 18.8745 22 19.7717 21.284C20.6689 20.568 20.8437 19.3724 21.1935 16.9811L21.6165 14.0896C22.0625 11.0404 22.2855 9.51569 21.3377 8.52887C20.3898 7.54204 18.7024 7.54204 15.3276 7.54204Z" clip-rule="evenodd"/></svg>' },
    'sp-made-sec': { name: 'Picked for you', advKey: 'my_wave', icon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M19.2021 2.4873C20.0211 2.27862 20.8163 2.2453 21.5234 2.71582L21.5322 2.72168C21.5733 2.74929 21.6132 2.77817 21.6514 2.80762C21.8555 2.96498 22.0193 3.14846 22.1514 3.35156C22.4154 3.75783 22.5524 4.24417 22.6299 4.76562C22.6447 4.86568 22.6586 4.9732 22.6699 5.08105C22.7504 5.84471 22.75 6.80345 22.75 7.94629V17.5C22.75 19.2949 21.2949 20.75 19.5 20.75C17.7051 20.75 16.25 19.2949 16.25 17.5C16.25 15.7051 17.7051 14.25 19.5 14.25C20.1443 14.25 20.7449 14.4374 21.25 14.7607V9.1084L12.75 12.5078V19.5C12.75 21.2949 11.2949 22.75 9.5 22.75C7.70507 22.75 6.25 21.2949 6.25 19.5C6.25 17.7051 7.70507 16.25 9.5 16.25C10.1443 16.25 10.7449 16.4374 11.25 16.7607V8.80859C11.25 8.19672 11.2496 7.67822 11.2959 7.25195C11.3452 6.79843 11.453 6.38079 11.7109 5.99316C11.9689 5.60562 12.3126 5.34552 12.7119 5.125C13.0872 4.91773 13.5655 4.71764 14.1299 4.48145L16.2236 3.60449C17.4278 3.10046 18.4101 2.68915 19.2021 2.4873Z"/><path fill="currentColor" d="M7 1.25C7.41421 1.25 7.75 1.58579 7.75 2C7.75 2.79785 8.07852 3.34048 8.51172 3.69824C8.96643 4.07376 9.54565 4.25 10 4.25C10.4142 4.25 10.75 4.58579 10.75 5C10.75 5.41421 10.4142 5.75 10 5.75C9.27961 5.75 8.44848 5.50942 7.75 5.00488V10.5C7.75 12.2949 6.29493 13.75 4.5 13.75C2.70507 13.75 1.25 12.2949 1.25 10.5C1.25 8.70507 2.70507 7.25 4.5 7.25C5.14429 7.25 5.74487 7.43736 6.25 7.76074V2C6.25 1.58579 6.58579 1.25 7 1.25Z"/></svg>' },
    'sp-similar-artists-sec': { name: 'Similar artists', icon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M9 12C11.2091 12 13 10.2091 13 8C13 5.79086 11.2091 4 9 4C6.79086 4 5 5.79086 5 8C5 10.2091 6.79086 12 9 12Z"/><path fill="currentColor" d="M16.5 11.5C18.1569 11.5 19.5 10.1569 19.5 8.5C19.5 6.84315 18.1569 5.5 16.5 5.5C14.8431 5.5 13.5 6.84315 13.5 8.5C13.5 10.1569 14.8431 11.5 16.5 11.5Z"/><path fill="currentColor" d="M9 14C5.13401 14 2 15.7909 2 18C2 20.2091 5.13401 21 9 21C12.866 21 16 20.2091 16 18C16 15.7909 12.866 14 9 14Z"/><path fill="currentColor" d="M17.1636 13.6881C19.9154 14.0518 22 15.4694 22 17.5C22 19.0484 20.2145 19.9039 17.5565 20.2647C17.8442 19.6317 18 18.8672 18 18C18 16.2156 17.6512 14.773 17.1636 13.6881Z"/></svg>' },
    'sp-trend-sec': { name: 'Trending now', icon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M12.8324 21.8013C15.9583 21.1747 20 18.926 20 13.1112C20 7.8196 16.1267 4.29593 13.3415 2.67685C12.7235 2.31757 12 2.79006 12 3.50492V5.3334C12 6.77526 11.3938 9.40711 9.70932 10.5018C8.84932 11.0607 7.92052 10.2242 7.816 9.20388L7.73017 8.36604C7.6304 7.39203 6.63841 6.80075 5.85996 7.3946C4.46147 8.46144 3 10.3296 3 13.1112C3 20.2223 8.28889 22.0001 10.9333 22.0001C11.0871 22.0001 11.2488 21.9955 11.4171 21.9858C10.1113 21.8742 8 21.064 8 18.4442C8 16.3949 9.49507 15.0085 10.631 14.3346C10.9365 14.1533 11.2941 14.3887 11.2941 14.7439V15.3331C11.2941 15.784 11.4685 16.4889 11.8836 16.9714C12.3534 17.5174 13.0429 16.9454 13.0985 16.2273C13.1161 16.0008 13.3439 15.8564 13.5401 15.9711C14.1814 16.3459 15 17.1465 15 18.4442C15 20.4922 13.871 21.4343 12.8324 21.8013Z"/></svg>' },
    'sp-artists-sec': { name: 'Favorite artists', advKey: 'fav_artists', icon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M22 12C22 17.5228 17.5228 22 12 22C6.47715 22 2 17.5228 2 12C2 6.47715 6.47715 2 12 2C17.5228 2 22 6.47715 22 12ZM15 9C15 10.6569 13.6569 12 12 12C10.3431 12 9 10.6569 9 9C9 7.34315 10.3431 6 12 6C13.6569 6 15 7.34315 15 9ZM12 20.5C13.784 20.5 15.4397 19.9504 16.8069 19.0112C17.4108 18.5964 17.6688 17.8062 17.3178 17.1632C16.59 15.8303 15.0902 15 11.9999 15C8.90969 15 7.40997 15.8302 6.68214 17.1632C6.33105 17.8062 6.5891 18.5963 7.19296 19.0111C8.56018 19.9503 10.2159 20.5 12 20.5Z" clip-rule="evenodd"/></svg>' }
  };

  function getHomeHiddenSections() {
    const set = new Set();
    try {
      const raw = localStorage.getItem('riff_home_hidden_sections');
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) arr.forEach(id => set.add(String(id)));
      }
    } catch (_) {}
    if (typeof getAdv === 'function') {
      if (!getAdv('my_wave', true)) set.add('sp-made-sec');
      if (!getAdv('fav_artists', true)) set.add('sp-artists-sec');
    }
    return set;
  }

  function setHomeSectionHidden(secId, hidden) {
    const set = getHomeHiddenSections();
    if (hidden) set.add(secId);
    else set.delete(secId);
    localStorage.setItem('riff_home_hidden_sections', JSON.stringify(Array.from(set)));
    const def = HOME_SECTION_DEFS[secId];
    if (def && def.advKey && typeof setAdv === 'function') {
      setAdv(def.advKey, !hidden);
      document.querySelectorAll(`.effect-switch-btn[data-adv="${def.advKey}"]`).forEach(b => b.classList.toggle('active', !hidden));
    }
    applyHomeSectionsOrder();
  }

  function getHomeSectionsOrder() {
    try {
      const raw = localStorage.getItem('riff_home_order');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const valid = parsed.filter(id => DEFAULT_HOME_ORDER.includes(id));
          DEFAULT_HOME_ORDER.forEach(id => {
            if (!valid.includes(id)) valid.push(id);
          });
          return valid;
        }
      }
    } catch (_) {}
    return [...DEFAULT_HOME_ORDER];
  }

  var _applyingHomeOrderGuard = false;

  function applyHomeSectionsOrder(order) {
    if (_applyingHomeOrderGuard) return;
    const currentOrder = order || getHomeSectionsOrder();
    const container = document.getElementById('sp-home');
    if (!container) return;
    _applyingHomeOrderGuard = true;
    try {
      const hiddenSet = getHomeHiddenSections();
      const promo = document.getElementById('spotify-promo');
      if (promo) promo.style.order = '-1';
      const desiredSections = [];
      currentOrder.forEach((secId, index) => {
        const secEl = document.getElementById(secId);
        if (secEl && secEl.parentNode === container) {
          secEl.style.order = String(index + 1);
          secEl.classList.toggle('home-sec-user-hidden', hiddenSet.has(secId));
          desiredSections.push(secEl);
        }
      });
      const allSections = Array.from(container.querySelectorAll(':scope > .sp-section'));
      allSections.forEach((secEl, idx) => {
        if (!desiredSections.includes(secEl)) {
          secEl.style.order = String(currentOrder.length + idx + 1);
          desiredSections.push(secEl);
        }
      });
      let needsDomMove = allSections.length !== desiredSections.length;
      if (!needsDomMove) {
        for (let i = 0; i < desiredSections.length; i++) {
          if (allSections[i] !== desiredSections[i]) {
            needsDomMove = true;
            break;
          }
        }
      }
      if (needsDomMove) {
        desiredSections.forEach(secEl => {
          container.appendChild(secEl);
        });
      }
    } finally {
      _applyingHomeOrderGuard = false;
    }
  }
  window.applyHomeSectionsOrder = applyHomeSectionsOrder;

  function ensureSpHomeOrderObserver() {
    const container = document.getElementById('sp-home');
    if (!container || container._homeOrderObsBound) return;
    container._homeOrderObsBound = true;
    const obs = new MutationObserver(() => {
      if (!_applyingHomeOrderGuard) {
        applyHomeSectionsOrder();
      }
    });
    obs.observe(container, { childList: true });
  }

  function makeCustomizerList(container, getOrderFn, saveKey, defsMap, applyFn) {
    if (!container) return () => {};
    const isHomeList = saveKey === 'riff_home_order';
    const isPerfMode = () => typeof document !== 'undefined' && document.body && document.body.classList.contains('perf');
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

    const render = (highlightId = '') => {
      const currentOrder = getOrderFn();
      const hiddenSet = isHomeList ? getHomeHiddenSections() : new Set();
      container.innerHTML = '';
      currentOrder.forEach((id, index) => {
        const def = defsMap[id] || { name: id, icon: '' };
        const isSecHidden = isHomeList && hiddenSet.has(id);
        const row = document.createElement('div');
        row.className = 'customizer-drag-row' + (isSecHidden ? ' is-hidden-sec' : '') + (highlightId === id ? ' just-moved' : '');
        row.setAttribute('data-id', id);
        const visBtnHtml = isHomeList ? `
          <button type="button" class="btn-icon-pill btn-toggle-sec-vis${isSecHidden ? ' is-off' : ''}" style="width:24px;height:24px;padding:0;min-width:24px;" data-tooltip="${isSecHidden ? 'Show section' : 'Hide section'}">
            ${isSecHidden
              ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>'
              : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>'}
          </button>
        ` : '';
        row.innerHTML = `
          <span class="drag-handle" data-tooltip="Drag to reorder">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="9" cy="5" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="9" cy="19" r="1.5"/><circle cx="15" cy="5" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="15" cy="19" r="1.5"/></svg>
          </span>
          <span class="customizer-icon">${def.icon}</span>
          <span style="flex:1; font-weight:500;">${escapeHtml(def.name)}</span>
          <div style="display:flex; gap:4px; align-items:center;">
            ${visBtnHtml}
            <button type="button" class="btn-icon-pill btn-move-up" style="width:24px;height:24px;padding:0;min-width:24px;" data-tooltip="Move up" ${index === 0 ? 'disabled' : ''}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="18 15 12 9 6 15"/></svg>
            </button>
            <button type="button" class="btn-icon-pill btn-move-down" style="width:24px;height:24px;padding:0;min-width:24px;" data-tooltip="Move down" ${index === currentOrder.length - 1 ? 'disabled' : ''}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>
            </button>
          </div>
        `;

        if (highlightId === id) {
          setTimeout(() => row.classList.remove('just-moved'), 420);
        }

        const btnVis = row.querySelector('.btn-toggle-sec-vis');
        if (btnVis) {
          btnVis.addEventListener('click', (e) => {
            e.stopPropagation();
            const nextHidden = !getHomeHiddenSections().has(id);
            setHomeSectionHidden(id, nextHidden);
            render(id);
          });
        }

        const btnUp = row.querySelector('.btn-move-up');
        if (btnUp) {
          btnUp.addEventListener('click', (e) => {
            e.stopPropagation();
            const prev = row.previousElementSibling;
            if (prev) {
              container.insertBefore(row, prev);
              saveAndApply(id);
            }
          });
        }

        const btnDown = row.querySelector('.btn-move-down');
        if (btnDown) {
          btnDown.addEventListener('click', (e) => {
            e.stopPropagation();
            const next = row.nextElementSibling;
            if (next) {
              container.insertBefore(next, row);
              saveAndApply(id);
            }
          });
        }

        let ptrActive = false;
        let ptrMoved = false;
        let startY = 0;
        let startX = 0;
        let lastY = 0;
        let items = [];
        let origOrder = [];
        let rafId = 0;
        let activePtrId = null;
        let suppressNextClick = false;
        const scrollParent = container.closest('.modal-body, .content-view, .main-content') || container;

        const getRowTop = (r) => container.getBoundingClientRect().top + (r.offsetTop - container.offsetTop);

        const swapInPlace = () => {
          let curIdx = items.indexOf(row);
          if (curIdx === -1) return;
          const touched = new Map();
          const recordVisual = (el) => {
            if (!el || touched.has(el)) return;
            touched.set(el, el.getBoundingClientRect().top);
          };
          while (curIdx > 0) {
            const prevEl = items[curIdx - 1];
            const prevMid = getRowTop(prevEl) + prevEl.offsetHeight / 2;
            if (lastY < prevMid) {
              recordVisual(row);
              recordVisual(prevEl);
              container.insertBefore(row, prevEl);
              items[curIdx] = prevEl;
              items[curIdx - 1] = row;
              curIdx--;
            } else {
              break;
            }
          }
          while (curIdx < items.length - 1) {
            const nextEl = items[curIdx + 1];
            const nextMid = getRowTop(nextEl) + nextEl.offsetHeight / 2;
            if (lastY > nextMid) {
              recordVisual(row);
              recordVisual(nextEl);
              container.insertBefore(nextEl, row);
              items[curIdx] = nextEl;
              items[curIdx + 1] = row;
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
        };

        const autoScroll = () => {
          if (!ptrMoved || !scrollParent || scrollParent === container) {
            rafId = 0;
            return;
          }
          const rect = scrollParent.getBoundingClientRect();
          const edge = 48;
          let speed = 0;
          if (lastY < rect.top + edge) {
            speed = -Math.round(3 + Math.min(1, (rect.top + edge - lastY) / edge) * 10);
          } else if (lastY > rect.bottom - edge) {
            speed = Math.round(3 + Math.min(1, (lastY - (rect.bottom - edge)) / edge) * 10);
          }
          if (speed !== 0) {
            const prev = scrollParent.scrollTop;
            scrollParent.scrollTop += speed;
            if (scrollParent.scrollTop !== prev) swapInPlace();
          }
          rafId = requestAnimationFrame(autoScroll);
        };

        const onKeyDown = (ev) => {
          if (ev.key === 'Escape' && ptrActive) {
            ev.preventDefault();
            finishPtrDrag(ev, true);
          }
        };

        const onPtrMove = (e) => {
          if (!ptrActive) return;
          lastY = e.clientY;
          if (!ptrMoved) {
            const dy = Math.abs(e.clientY - startY);
            const dx = Math.abs(e.clientX - startX);
            if (dy >= 5 && dy >= dx * 0.65) {
              ptrMoved = true;
              suppressNextClick = true;
              items = Array.from(container.querySelectorAll('.customizer-drag-row'));
              origOrder = items.slice();
              container.style.userSelect = 'none';
              container.style.cursor = 'grabbing';
              try { row.setPointerCapture(e.pointerId); } catch (_) {}
              if (scrollParent && scrollParent !== container) rafId = requestAnimationFrame(autoScroll);
            } else {
              return;
            }
          }
          swapInPlace();
        };

        const finishPtrDrag = (e, cancelled = false) => {
          if (!ptrActive) return;
          if (rafId) {
            cancelAnimationFrame(rafId);
            rafId = 0;
          }
          window.removeEventListener('pointermove', onPtrMove);
          window.removeEventListener('pointerup', onPtrUp);
          window.removeEventListener('pointercancel', onPtrCancel);
          window.removeEventListener('keydown', onKeyDown, true);
          ptrActive = false;
          const wasMoved = ptrMoved;
          ptrMoved = false;
          try {
            if (activePtrId !== null && row.hasPointerCapture && row.hasPointerCapture(activePtrId)) {
              row.releasePointerCapture(activePtrId);
            }
          } catch (_) {}
          activePtrId = null;
          if (wasMoved) {
            if (cancelled && origOrder.length > 0) {
              const frag = document.createDocumentFragment();
              origOrder.forEach(r => {
                clearRowFlip(r);
                frag.appendChild(r);
              });
              container.appendChild(frag);
            } else {
              items.forEach(clearRowFlip);
              saveAndApply(id);
            }
            container.style.userSelect = '';
            container.style.cursor = '';
            setTimeout(() => { suppressNextClick = false; }, 100);
          } else {
            suppressNextClick = false;
          }
        };
        const onPtrUp = (e) => finishPtrDrag(e, false);
        const onPtrCancel = (e) => finishPtrDrag(e, true);

        row.addEventListener('click', (e) => {
          if (suppressNextClick) {
            e.preventDefault();
            e.stopImmediatePropagation();
            suppressNextClick = false;
          }
        }, true);

        row.addEventListener('pointerdown', (e) => {
          if (e.button !== 0 || e.target.closest('button')) return;
          ptrActive = true;
          ptrMoved = false;
          startY = e.clientY;
          startX = e.clientX;
          lastY = e.clientY;
          activePtrId = e.pointerId;
          window.addEventListener('pointermove', onPtrMove);
          window.addEventListener('pointerup', onPtrUp);
          window.addEventListener('pointercancel', onPtrCancel);
          window.addEventListener('keydown', onKeyDown, true);
        });

        container.appendChild(row);
      });
    };

    function saveAndApply(highlightId = '') {
      const newOrder = Array.from(container.querySelectorAll('.customizer-drag-row')).map(c => c.getAttribute('data-id')).filter(Boolean);
      localStorage.setItem(saveKey, JSON.stringify(newOrder));
      applyFn(newOrder);
      render(highlightId);
    }

    render();
    return render;
  }

  function initSidebarOrderCustomizer() {
    ensureSpHomeOrderObserver();
    const sidebarContainer = document.getElementById('settings-sidebar-replica');
    const homeContainer = document.getElementById('settings-home-order-list');
    const resetBtn = document.getElementById('btn-reset-sidebar-order');

    let renderSidebar, renderHome;
    if (sidebarContainer) {
      renderSidebar = makeCustomizerList(
        sidebarContainer,
        getSidebarOrder,
        'riff_sidebar_order',
        SIDEBAR_ITEM_DEFS,
        applySidebarOrder
      );
    }
    if (homeContainer) {
      renderHome = makeCustomizerList(
        homeContainer,
        getHomeSectionsOrder,
        'riff_home_order',
        HOME_SECTION_DEFS,
        applyHomeSectionsOrder
      );
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        localStorage.removeItem('riff_sidebar_order');
        localStorage.removeItem('riff_home_order');
        localStorage.removeItem('riff_home_hidden_sections');
        if (typeof setAdv === 'function') {
          setAdv('jump_back', true);
          setAdv('my_wave', true);
          setAdv('fav_artists', true);
          ['jump_back', 'my_wave', 'fav_artists'].forEach(k => {
            document.querySelectorAll(`.effect-switch-btn[data-adv="${k}"]`).forEach(b => b.classList.add('active'));
          });
        }
        applySidebarOrder(DEFAULT_SIDEBAR_ORDER);
        applyHomeSectionsOrder(DEFAULT_HOME_ORDER);
        if (renderSidebar) renderSidebar();
        if (renderHome) renderHome();
      });
    }
  }

  var currentSearchFilter = 'all';
  var searchSortMode = 'relevance';


  function applySearchFilter(filter) {
    if (filter) currentSearchFilter = filter;
    const chips = document.querySelectorAll('#search-filter-chips .search-chip[data-filter]');
    chips.forEach(chip => {
      chip.classList.toggle('active', chip.getAttribute('data-filter') === currentSearchFilter);
    });

    const spotifyTop = document.getElementById('search-spotify-top');
    const artistCol = document.getElementById('search-top-result-col');
    const songsCol = document.getElementById('search-top-songs-col');
    const artistContainer = document.getElementById('search-artist-card-container');
    const albumsContainer = document.getElementById('search-albums-container');
    const playlistsContainer = document.getElementById('search-playlists-container');
    const tracksList = document.getElementById('search-tracks-list');

    const showArtist = (currentSearchFilter === 'all' || currentSearchFilter === 'artists');
    const showAlbums = (currentSearchFilter === 'all' || currentSearchFilter === 'albums');
    const showPlaylists = (currentSearchFilter === 'all' || currentSearchFilter === 'playlists');
    const showSongs = (currentSearchFilter === 'all' || currentSearchFilter === 'songs');

    if (spotifyTop) {
      if (currentSearchFilter === 'all') {
        spotifyTop.style.display = '';
        if (artistCol) artistCol.style.display = '';
        if (songsCol) songsCol.style.display = '';
      } else if (currentSearchFilter === 'songs') {
        spotifyTop.style.display = '';
        if (artistCol) artistCol.style.display = 'none';
        if (songsCol) songsCol.style.display = '';
      } else if (currentSearchFilter === 'artists') {
        spotifyTop.style.display = '';
        if (artistCol) artistCol.style.display = '';
        if (songsCol) songsCol.style.display = 'none';
      } else {
        spotifyTop.style.display = 'none';
      }
    }
    if (artistContainer) {
      artistContainer.style.display = showArtist ? '' : 'none';
    }
    if (albumsContainer) {
      albumsContainer.style.display = showAlbums ? '' : 'none';
    }
    if (playlistsContainer) {
      playlistsContainer.style.display = showPlaylists ? '' : 'none';
    }
    if (tracksList) {
      tracksList.style.display = showSongs ? '' : 'none';
    }
  }



  function initSpotifyPromo() {
    const card = document.getElementById('spotify-promo');
    const btnImport = document.getElementById('btn-spotify-promo-import');
    const btnClose = document.getElementById('btn-spotify-promo-close');
    if (!card || !btnImport || !btnClose) return;
    const isDismissed = localStorage.getItem('riff_spotify_promo_dismissed') === '1' || (Array.isArray(state.playlists) && state.playlists.length > 0);
    const dismissForever = () => {
      card.hidden = true;
      card.classList.add('hidden');
      localStorage.setItem('riff_spotify_promo_dismissed', '1');
      try {
        if (window.electronAPI?.storageSaveSync && window.__RIFF_STORAGE_MAP__) {
          window.__RIFF_STORAGE_MAP__['riff_spotify_promo_dismissed'] = '1';
          window.electronAPI.storageSaveSync(window.__RIFF_STORAGE_MAP__);
        }
      } catch (_) {}
    };
    if (isDismissed) {
      dismissForever();
      return;
    }
    card.hidden = false;
    card.classList.remove('hidden');
    const syncOrbitPaused = () => {
      const stage = card.querySelector('.riff-orbit-stage');
      if (stage) stage.classList.toggle('orbit-paused', document.hidden);
    };
    document.addEventListener('visibilitychange', syncOrbitPaused);
    if (window.electronAPI && window.electronAPI.onWindowVisibility) {
      window.electronAPI.onWindowVisibility(visible => {
        const stage = card.querySelector('.riff-orbit-stage');
        if (stage) stage.classList.toggle('orbit-paused', !visible || document.hidden);
      });
    }
    btnImport.addEventListener('click', () => {
      dismissForever();
      localStorage.setItem('riff_settings_cat', 'integrations');
      switchView('settings');
      if (typeof showSettingsCategory === 'function') showSettingsCategory('integrations');
    });
    btnClose.addEventListener('click', dismissForever);
  }


  function getActiveSearchPlatform() {
    try {
      const saved = localStorage.getItem('riff_search_platform') || 'all';
      return ['all', 'soundcloud', 'youtube', 'ytmusic'].includes(saved) ? saved : 'all';
    } catch (_) {
      return 'all';
    }
  }

  function getSearchApiPlatform() {
    const plat = getActiveSearchPlatform();
    return plat === 'all' ? 'rifflibrary' : plat;
  }

  function getSearchPlatformDefs() {
    return [
      {
        key: 'all',
        label: 'Riff Library',
        iconHtml: '<span class="search-plat-icon search-plat-icon-riff" aria-hidden="true"></span>'
      },
      {
        key: 'soundcloud',
        label: 'SoundCloud',
        iconHtml: '<svg class="search-plat-svg" viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M1.2 13c.33 0 .6.27.6.6v3.3a.6.6 0 0 1-1.2 0v-3.3c0-.33.27-.6.6-.6zm2.2-1.6c.33 0 .6.27.6.6v4.9a.6.6 0 0 1-1.2 0V12c0-.33.27-.6.6-.6zm2.2-2c.33 0 .6.27.6.6v6.9a.6.6 0 0 1-1.2 0V10c0-.33.27-.6.6-.6zm2.2.6c.33 0 .6.27.6.6v6.3a.6.6 0 0 1-1.2 0v-6.3c0-.33.27-.6.6-.6zm2.2-1.2c.33 0 .6.27.6.6v7.5a.6.6 0 0 1-1.2 0V9.4c0-.33.27-.6.6-.6zm2.2 8.7H20.5A3 3 0 1 0 19.3 11.75A4.51 4.51 0 0 0 11.8 8.65V17.1a.4.4 0 0 0 .4.4z"/></svg>'
      },
      {
        key: 'youtube',
        label: 'YouTube',
        iconHtml: '<svg class="search-plat-svg" viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>'
      },
      {
        key: 'ytmusic',
        label: 'YouTube Music',
        iconHtml: '<svg class="search-plat-svg" viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M12 0C5.376 0 0 5.376 0 12s5.376 12 12 12 12-5.376 12-12S18.624 0 12 0zm0 19.104c-3.924 0-7.104-3.18-7.104-7.104S8.076 4.896 12 4.896s7.104 3.18 7.104 7.104-3.18 7.104-7.104 7.104zm0-13.332c-3.432 0-6.228 2.796-6.228 6.228S8.568 18.228 12 18.228s6.228-2.796 6.228-6.228S15.432 5.772 12 5.772zM9.684 15.54V8.46L15.816 12l-6.132 3.54z"/></svg>'
      }
    ];
  }

  function syncSearchPlatformChipsUI(activeKey) {
    document.querySelectorAll('#search-filter-chips .search-platform-chip').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-platform') === activeKey);
    });
    document.querySelectorAll('#quick-search-results .qs-platform-chip').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-platform') === activeKey);
    });
  }

  function initSearchFilterChips() {
    const container = document.getElementById('search-filter-chips');
    if (!container) return;
    const chips = container.querySelectorAll('.search-chip[data-filter]');
    chips.forEach(chip => {
      chip.addEventListener('click', () => {
        const filter = chip.getAttribute('data-filter') || 'all';
        applySearchFilter(filter);
      });
    });

    if (!container.querySelector('.search-platform-chips')) {
      const platGroup = document.createElement('div');
      platGroup.className = 'search-platform-chips';
      const activePlat = getActiveSearchPlatform();
      getSearchPlatformDefs().forEach((p) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'search-platform-chip' + (activePlat === p.key ? ' active' : '');
        btn.setAttribute('data-platform', p.key);
        btn.innerHTML = p.iconHtml;
        const lbl = typeof t === 'function' ? t(p.label) : p.label;
        btn.setAttribute('data-tooltip', lbl);
        btn.setAttribute('aria-label', lbl);
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          try { localStorage.setItem('riff_search_platform', p.key); } catch (_) {}
          syncSearchPlatformChipsUI(p.key);
          if (state.searchQuery && state.searchQuery.trim()) {
            performSearch(state.searchQuery);
          }
        });
        platGroup.appendChild(btn);
      });
      container.appendChild(platGroup);
    }

    if (!document.getElementById('btn-search-sort-plays')) {
      const sortBtn = document.createElement('button');
      sortBtn.type = 'button';
      sortBtn.id = 'btn-search-sort-plays';
      sortBtn.className = 'search-chip';
      sortBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" style="margin-right:5px;vertical-align:-2px;"><line x1="12" y1="5" x2="12" y2="19"/><polyline points="19 12 12 19 5 12"/></svg><span data-i18n>By plays</span>';
      sortBtn.addEventListener('click', () => {
        searchSortMode = searchSortMode === 'plays' ? 'relevance' : 'plays';
        sortBtn.classList.toggle('active', searchSortMode === 'plays');
        if (state.searchQuery && state.searchQuery.trim()) {
          performSearch(state.searchQuery);
        }
      });
      container.appendChild(sortBtn);
    }
  }

  function initMouseNavInterceptor() {
    const handleMouseNav = (e) => {
      if (e.button === 3) {
        e.preventDefault();
        e.stopPropagation();
        const target = (state.previousView && state.previousView !== state.currentView) ? state.previousView : 'discover';
        switchView(target);
      } else if (e.button === 4) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('mouseup', handleMouseNav, true);
    window.addEventListener('auxclick', handleMouseNav, true);
  }

  function initDesktopShortcutSetting() {
    const btn = document.getElementById('btn-create-shortcut');
    if (!btn) return;
    btn.addEventListener('click', async () => {
      if (window.electronAPI && window.electronAPI.installLauncher) {
        try {
          btn.disabled = true;
          btn.textContent = 'Creating...';
          const res = await window.electronAPI.installLauncher();
          if (res && res.ok) {
            showToast('Shortcut created on Desktop & App Menu', 'success');
          } else {
            showToast('Failed to create shortcut: ' + ((res && res.error) || 'unknown error'), 'error');
          }
        } catch (err) {
          showToast('Error creating shortcut: ' + (err.message || err));
        } finally {
          btn.disabled = false;
          btn.textContent = 'Create shortcut';
        }
      } else {
        showToast('Shortcut installer is not supported in this environment');
      }
    });
  }

  function initDefaultSettingsStudio() {
    const studioEl = document.getElementById('setting-default-studio');
    const port = (window.state && window.state.serverPort) || (typeof state !== 'undefined' && state.serverPort) || 38472;
    fetch(`http://127.0.0.1:${port}/api/default-settings`)
      .then(res => res.json())
      .then(data => {
        if (data && data.isOwnerEnv === true && studioEl) {
          studioEl.classList.remove('hidden');
          studioEl.style.display = '';
        }
      })
      .catch(() => {});

    const btnSave = document.getElementById('btn-save-as-defaults');
    const btnTest = document.getElementById('btn-test-new-user');
    const btnRestore = document.getElementById('btn-restore-owner-profile');

    if (btnRestore) {
      if (localStorage.getItem('riff_owner_profile_backup')) {
        btnRestore.classList.remove('hidden');
        btnRestore.style.display = '';
      } else {
        btnRestore.classList.add('hidden');
        btnRestore.style.display = 'none';
      }

      btnRestore.addEventListener('click', async () => {
        try {
          const backupRaw = localStorage.getItem('riff_owner_profile_backup');
          if (!backupRaw) return;
          const backupObj = JSON.parse(backupRaw);
          localStorage.clear();
          for (const [k, v] of Object.entries(backupObj)) {
            if (k !== 'riff_owner_profile_backup') {
              localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
            }
          }
          localStorage.removeItem('riff_owner_profile_backup');
          if (typeof window.__riffFlushIdbStorage === 'function') {
            try { await window.__riffFlushIdbStorage(); } catch (_) {}
          } else if (window.electronAPI && typeof window.electronAPI.storageSaveSync === 'function') {
            const diskMap = window.__RIFF_STORAGE_MAP__ || {};
            window.electronAPI.storageSaveSync(diskMap);
          }
          window.location.reload();
        } catch (err) {
          showToast('Error restoring profile: ' + (err.message || err), 'error');
        }
      });
    }

    const isSensitiveDefaultExportKey = (key) => {
      const k = String(key || '').trim();
      if (!k || k === 'undefined' || k === 'null') return true;
      if (typeof isExcludedPersonalKey === 'function' && isExcludedPersonalKey(k)) return true;
      if (typeof EXCLUDED_PERSONAL_KEYS !== 'undefined' && EXCLUDED_PERSONAL_KEYS && EXCLUDED_PERSONAL_KEYS.has(k)) return true;
      const low = k.toLowerCase();
      const blockedExact = new Set([
        'recaparchive',
        'riff_recap_archive',
        'devsize_recap_archive',
        'devsize_recap_html_template',
        'riff_recap_log',
        'listens_v1',
        'devsize_listens_v1',
        'muriel_listens_v1',
        'devsize_track_stats',
        'riff_track_stats',
        'history',
        'devsize_history',
        'riff_history',
        'muriel_history',
        'playlists',
        'devsize_playlists',
        'riff_playlists',
        'riff_playlist_folders',
        'devsize_playlist_folders',
        'liked',
        'devsize_liked',
        'riff_liked',
        'favorites',
        'devsize_favorites',
        'riff_favorites',
        'profile',
        'riff_profile',
        'devsize_profile',
        'riff_user_nickname',
        'riff_user_avatar',
        'riff_owner_profile_backup',
        'riff_last_playback_state',
        'devsize_queue_state',
        'lastfm',
        'cookies',
        'tokens'
      ]);
      if (blockedExact.has(low)) return true;
      if (
        low.includes('recap') ||
        low.includes('listens_v1') ||
        low.includes('track_stats') ||
        low.includes('history') ||
        low.includes('favorites') ||
        low.includes('profile') ||
        low.includes('lastfm') ||
        low.includes('cookie') ||
        low.includes('token') ||
        low.includes('oauth') ||
        low.includes('session_key') ||
        low === 'liked' ||
        low.startsWith('riff_liked_') ||
        low.startsWith('devsize_liked_') ||
        low.endsWith('_liked') ||
        low === 'playlists' ||
        low.endsWith('_playlists') ||
        low.includes('playlist_folders') ||
        low.includes('pinned_playlists') ||
        low.startsWith('riff_custom_lyrics_') ||
        low.startsWith('riff_user_')
      ) {
        return true;
      }
      return false;
    };

    if (btnSave) {
      btnSave.addEventListener('click', async () => {
        try {
          const defs = {};
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (isSensitiveDefaultExportKey(k)) continue;
            if (k.startsWith('riff_i18n_') || k.startsWith('riff_audio_analysis_') || k.startsWith('riff_cache_') || k.startsWith('riff_artist_profile_cache_') || k.startsWith('riff_trending_') || k.startsWith('riff_wave_') || k.startsWith('riff_community_playlists_cache_')) continue;
            const val = localStorage.getItem(k);
            if (typeof val === 'string' && (val.includes('/home/') || val.includes('/Users/') || val.includes('C:\\Users\\') || val.includes('D:\\Users\\'))) continue;
            defs[k] = val;
          }

          const port = (window.state && window.state.serverPort) || (typeof state !== 'undefined' && state.serverPort) || 38472;
          const token = (window.electronAPI && window.electronAPI.serverToken) || '';
          const res = await fetch(`http://127.0.0.1:${port}/api/save-default-settings`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { 'X-Riff-Token': token } : {})
            },
            body: JSON.stringify({ defaults: defs })
          });
          const data = await res.json();
          if (data && data.success) {
            showToast('Saved current settings to defaults.json!', 'success');
          } else {
            showToast('Failed to save defaults: ' + ((data && data.error) || 'unknown error'), 'error');
          }
        } catch (err) {
          showToast('Error saving defaults: ' + (err.message || err), 'error');
        }
      });
    }

    if (btnTest) {
      btnTest.addEventListener('click', async () => {
        try {
          const allLocalStorage = {};
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k) allLocalStorage[k] = localStorage.getItem(k);
          }
          const backup = JSON.stringify(allLocalStorage);
          localStorage.clear();
          localStorage.setItem('riff_owner_profile_backup', backup);
          localStorage.setItem('riff_user_initialized_v1', '1');

          const defs = getDefaultsJsonSync() || {};
          for (const [k, v] of Object.entries(defs)) {
            if (k !== 'riff_owner_profile_backup' && !isSensitiveDefaultExportKey(k)) {
              localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
            }
          }

          if (typeof window.__riffFlushIdbStorage === 'function') {
            try { await window.__riffFlushIdbStorage(); } catch (_) {}
          } else if (window.electronAPI && typeof window.electronAPI.storageSaveSync === 'function') {
            const diskMap = window.__RIFF_STORAGE_MAP__ || {};
            window.electronAPI.storageSaveSync(diskMap);
          }
          window.location.reload();
        } catch (err) {
          showToast('Error switching to new user: ' + (err.message || err), 'error');
        }
      });
    }
  }

  function initLikeAlbumTracksSetting() {
    const btn = document.getElementById('btn-like-album-tracks');
    if (!btn) return;
    const isEnabled = localStorage.getItem('riff_like_album_tracks') === '1';
    btn.classList.toggle('active', isEnabled);
    btn.addEventListener('click', () => {
      const nextState = !btn.classList.contains('active');
      btn.classList.toggle('active', nextState);
      localStorage.setItem('riff_like_album_tracks', nextState ? '1' : '0');
    });
  }

  var SIDEBAR_PINNED_TRACKS_KEY = 'riff_sidebar_pinned_tracks';

  function initSidebarResizeAndLibrary() {
    const edge = document.getElementById('sidebar-resize-edge');
    const sidebar = document.getElementById('sidebar');
    const feed = document.getElementById('sidebar-library-feed');
    if (!edge || !sidebar) return;

    if (feed && !feed._scrollMaskBound) {
      feed._scrollMaskBound = true;
      let feedScrollRaf = 0;
      feed.addEventListener('scroll', () => {
        if (feedScrollRaf) return;
        feedScrollRaf = requestAnimationFrame(() => {
          feedScrollRaf = 0;
          const needFade = feed.scrollTop > 6;
          if (feed._lastFadeTop !== needFade) {
            feed._lastFadeTop = needFade;
            feed.classList.toggle('fade-top', needFade);
          }
        });
      }, { passive: true });
    }

    if (feed && !feed._reorderInit) {
      feed._reorderInit = true;
      initListReordering({
        container: feed,
        itemSelector: '.sb-lib-row[data-sb-group]',
        isFilterActive: () => currentSidebarLibFilter !== 'playlists',
        setOrder: (fromIdx, toIdx) => {
          const rows = Array.from(feed.querySelectorAll('.sb-lib-row[data-sb-group]'));

          const currentPinned = getSidebarPinnedTracks();
          const orderedKeys = rows
            .filter(r => r.dataset.sbGroup === 'pinned-track')
            .map(r => r.dataset.sbKey)
            .filter(Boolean);
          if (orderedKeys.length > 0 && currentPinned.length > 0) {
            const trackMap = new Map();
            currentPinned.forEach(t => {
              const k = getTrackCanonicalId(t);
              if (k && !trackMap.has(k)) trackMap.set(k, t);
            });
            const reorderedPinned = [];
            orderedKeys.forEach(k => {
              if (trackMap.has(k)) {
                reorderedPinned.push(trackMap.get(k));
                trackMap.delete(k);
              }
            });
            trackMap.forEach(t => reorderedPinned.push(t));
            localStorage.setItem('riff_sidebar_pinned_tracks', JSON.stringify(reorderedPinned.slice(0, 50)));
          }

          const currentLibTracks = getSidebarLibraryTracks();
          const orderedUnpinnedTrackKeys = rows
            .filter(r => r.dataset.sbGroup === 'unpinned-track')
            .map(r => r.dataset.sbKey)
            .filter(Boolean);
          if (orderedUnpinnedTrackKeys.length > 0 && currentLibTracks.length > 0) {
            const libMap = new Map();
            currentLibTracks.forEach(t => {
              const k = getTrackCanonicalId(t);
              if (k && !libMap.has(k)) libMap.set(k, t);
            });
            const reorderedLib = [];
            orderedUnpinnedTrackKeys.forEach(k => {
              if (libMap.has(k)) {
                reorderedLib.push(libMap.get(k));
                libMap.delete(k);
              }
            });
            libMap.forEach(t => reorderedLib.push(t));
            try { localStorage.setItem(SIDEBAR_LIBRARY_TRACKS_KEY, JSON.stringify(reorderedLib.slice(0, 200))); } catch (_) {}
            localStorage.setItem('riff_sb_lib_sort', 'Custom');
            const sortLbl = document.getElementById('sb-lib-sort-label');
            if (sortLbl) sortLbl.textContent = typeof t === 'function' ? t('Custom') : 'Custom';
          }

          const orderedPinnedPlIds = rows
            .filter(r => r.dataset.sbGroup === 'pinned-pl')
            .map(r => r.dataset.playlistId)
            .filter(Boolean);
          localStorage.setItem('riff_pinned_playlists', JSON.stringify(orderedPinnedPlIds));

          const orderedUnpinnedPlIds = rows
            .filter(r => r.dataset.sbGroup === 'unpinned-pl')
            .map(r => r.dataset.playlistId)
            .filter(Boolean);
          const orderedAllPlIds = [...orderedPinnedPlIds, ...orderedUnpinnedPlIds];
          if (orderedAllPlIds.length > 0) {
            localStorage.setItem('riff_sidebar_custom_order', JSON.stringify(orderedAllPlIds));
            localStorage.setItem('riff_sb_lib_sort', 'Custom');
            const sortLbl = document.getElementById('sb-lib-sort-label');
            if (sortLbl) sortLbl.textContent = typeof t === 'function' ? t('Custom') : 'Custom';
          }
          if (Array.isArray(state.playlists) && orderedAllPlIds.length > 0) {
            const plMap = new Map(state.playlists.map(p => [String(p.id), p]));
            const reorderedPlaylists = [];
            orderedAllPlIds.forEach(id => {
              const pl = plMap.get(String(id));
              if (pl) {
                reorderedPlaylists.push(pl);
                plMap.delete(String(id));
              }
            });
            plMap.forEach(p => reorderedPlaylists.push(p));
            state.playlists = reorderedPlaylists;
            localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists));
            if (typeof renderPlaylistsList === 'function') renderPlaylistsList();
          }

          feed._lastSig = '';
          if (typeof renderSidebarLibraryFeed === 'function') {
            renderSidebarLibraryFeed(false);
          }
        }
      });
    }

    const btnSbPresets = document.getElementById('btn-sb-presets');
    const btnSbNewPl = document.getElementById('btn-sb-new-playlist');
    const btnSbSettings = document.getElementById('btn-sb-settings');

    if (btnSbPresets) {
      btnSbPresets.addEventListener('click', (e) => {
        e.stopPropagation();
        openDrawerState = openDrawerState === 'presets' ? null : 'presets';
        applyDrawerState(btnSbPresets);
      });
    }
    if (btnSbNewPl) {
      btnSbNewPl.addEventListener('click', (e) => {
        e.stopPropagation();
        setCpmTab('new', false);
        if (el.btnNewPlaylist) el.btnNewPlaylist.click();
      });
    }
    if (btnSbSettings) {
      btnSbSettings.addEventListener('click', (e) => {
        e.stopPropagation();
        switchView('settings');
      });
    }

    function updateSidebarSplitCovers() {
      const urls = [];
      const pushFromList = (list) => {
        if (!Array.isArray(list)) return;
        for (const item of list) {
          if (urls.length >= 4) break;
          if (!item) continue;
          const u = (typeof getTrackThumbUrl === 'function') ? getTrackThumbUrl(item) : (item.thumbnail || item.cover || '');
          if (u && !urls.includes(u)) {
            urls.push(u);
          }
        }
      };

      pushFromList(state.favorites);
      if (urls.length < 4 && typeof myWaveCurrentTracks !== 'undefined') pushFromList(myWaveCurrentTracks);
      if (urls.length < 4 && Array.isArray(state.history)) pushFromList(state.history);

      const firstCover = urls[0] || '';

      for (let i = 1; i <= 4; i++) {
        const img = document.getElementById(`sb-split-img-${i}`);
        if (!img) continue;
        const url = urls[i - 1] || firstCover;
        if (url) {
          if (img.getAttribute('src') !== url) {
            img.src = url;
          }
          img.style.display = 'block';
          img.onerror = () => {
            img.onerror = null;
            if (firstCover && img.src !== firstCover) {
              img.src = firstCover;
            } else {
              img.style.display = 'none';
            }
          };
        } else {
          img.style.display = 'none';
        }
      }
    }
    window.updateSidebarSplitCovers = updateSidebarSplitCovers;

    const btnSbRadio = document.getElementById('btn-sb-banner-radio');
    if (btnSbRadio) {
      btnSbRadio.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        playMyWave();
      });
    }

    updateSidebarSplitCovers();

    const EXPAND_THRESHOLD = 180;
    const applySidebarWidth = (w, save = false) => {
      invalidateNavCoordsCache();
      if (w >= EXPAND_THRESHOLD) {
        if (typeof closeCompactSidebarPopovers === 'function') closeCompactSidebarPopovers();
        const clamped = Math.max(256, Math.min(390, Math.round(w)));
        document.documentElement.style.setProperty('--sidebar-w', `${clamped}px`);
        document.body.classList.add('sidebar-expanded');
        renderSidebarLibraryFeed();
        if (typeof window.syncSidebarLibTabs === 'function') {
          requestAnimationFrame(() => window.syncSidebarLibTabs(false));
        }
        if (save) localStorage.setItem('riff_sidebar_width', String(clamped));
      } else {
        document.documentElement.style.setProperty('--sidebar-w', '84px');
        document.body.classList.remove('sidebar-expanded');
        const sheet = document.getElementById('sb-inline-presets-sheet');
        if (sheet) sheet.classList.remove('open');
        if (save) localStorage.setItem('riff_sidebar_width', '84');
        requestAnimationFrame(() => {
          invalidateNavCoordsCache();
          updateNavIndicator(false);
          if (typeof resizeCanvases === 'function') resizeCanvases();
        });
      }
      if (typeof window.syncSidebarLibTabs === 'function') {
        requestAnimationFrame(() => window.syncSidebarLibTabs(false));
      }
      if (typeof resizeCanvases === 'function') requestAnimationFrame(resizeCanvases);
    };

    if (localStorage.getItem('riff_sidebar_default_wide_v2') !== '1') {
      localStorage.setItem('riff_sidebar_default_wide_v2', '1');
      localStorage.setItem('riff_sidebar_width', '288');
    }
    const savedW = parseInt(localStorage.getItem('riff_sidebar_width') || '288', 10);
    applySidebarWidth(savedW, false);

    let startX = 0, startW = 84, dragging = false;
    edge.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      dragging = true;
      startX = e.clientX;
      startW = sidebar.getBoundingClientRect().width;
      edge.setPointerCapture(e.pointerId);
      edge.classList.add('dragging');
      document.body.classList.add('is-resizing-panel');
      e.preventDefault();
    });

    edge.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      applySidebarWidth(startW + (e.clientX - startX), false);
    });

    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      try { edge.releasePointerCapture(e.pointerId); } catch (_) {}
      edge.classList.remove('dragging');
      document.body.classList.remove('is-resizing-panel');
      const finalW = document.body.classList.contains('sidebar-expanded')
        ? parseInt(getComputedStyle(document.documentElement).getPropertyValue('--sidebar-w'), 10) || 288
        : 84;
      applySidebarWidth(finalW, true);
    };
    edge.addEventListener('pointerup', endDrag);
    edge.addEventListener('pointercancel', endDrag);

    edge.addEventListener('dblclick', () => {
      const isExp = document.body.classList.contains('sidebar-expanded');
      applySidebarWidth(isExp ? 84 : 288, true);
    });

    const tabsWrap = document.getElementById('sidebar-lib-chips');
    if (tabsWrap) tabsWrap.style.display = 'none';

    let iconTabsWrap = document.getElementById('sb-lib-tabs-icons');
    if (!iconTabsWrap) {
      const searchWrap = document.getElementById('sb-lib-search-wrap');
      if (searchWrap) {
        iconTabsWrap = document.createElement('div');
        iconTabsWrap.id = 'sb-lib-tabs-icons';
        iconTabsWrap.className = 'sb-lib-tabs-icons';
        iconTabsWrap.innerHTML = `
          <button type="button" class="sb-lib-icon-tab active" data-lib-filter="playlists" data-tooltip="Playlists / Home" aria-label="Playlists">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M2.5192 7.82274C2 8.77128 2 9.91549 2 12.2039V13.725C2 17.6258 2 19.5763 3.17157 20.7881C4.34315 22 6.22876 22 10 22H14C17.7712 22 19.6569 22 20.8284 20.7881C22 19.5763 22 17.6258 22 13.725V12.2039C22 9.91549 22 8.77128 21.4808 7.82274C20.9616 6.87421 20.0131 6.28551 18.116 5.10812L16.116 3.86687C14.1106 2.62229 13.1079 2 12 2C10.8921 2 9.88939 2.62229 7.88403 3.86687L5.88403 5.10813C3.98695 6.28551 3.0384 6.87421 2.5192 7.82274ZM11.25 18C11.25 18.4142 11.5858 18.75 12 18.75C12.4142 18.75 12.75 18.4142 12.75 18V15C12.75 14.5858 12.4142 14.25 12 14.25C11.5858 14.25 11.25 14.5858 11.25 15V18Z" clip-rule="evenodd"/></svg>
          </button>
          <button type="button" class="sb-lib-icon-tab" data-lib-filter="albums" data-tooltip="Albums" aria-label="Albums">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" d="M4.92893 19.0711C8.83418 22.9763 15.1658 22.9763 19.0711 19.0711C22.9763 15.1658 22.9763 8.83418 19.0711 4.92893C15.1658 1.02369 8.83418 1.02369 4.92893 4.92893C1.02369 8.83418 1.02369 15.1658 4.92893 19.0711ZM17.1265 6.87348C16.8336 6.58058 16.3588 6.58058 16.0659 6.87348C15.773 7.16637 15.773 7.64124 16.0659 7.93414C18.3114 10.1797 18.3114 13.8203 16.0659 16.0659C15.773 16.3588 15.773 16.8336 16.0659 17.1265C16.3588 17.4194 16.8336 17.4194 17.1265 17.1265C19.9578 14.2952 19.9578 9.70478 17.1265 6.87348ZM9.34835 9.34835C10.8128 7.88388 13.1872 7.88388 14.6517 9.34835C16.1161 10.8128 16.1161 13.1872 14.6517 14.6517C13.1872 16.1161 10.8128 16.1161 9.34835 14.6517C7.88388 13.1872 7.88388 10.8128 9.34835 9.34835ZM10.409 10.409C11.2877 9.53033 12.7123 9.53033 13.591 10.409C14.4697 11.2877 14.4697 12.7123 13.591 13.591C12.7123 14.4697 11.2877 14.4697 10.409 13.591C9.53033 12.7123 9.53033 11.2877 10.409 10.409ZM7.93414 7.93414C8.22703 7.64124 8.22703 7.16637 7.93414 6.87348C7.64124 6.58058 7.16637 6.58058 6.87348 6.87348C4.04217 9.70478 4.04217 14.2952 6.87348 17.1265C7.16637 17.4194 7.64124 17.4194 7.93414 17.1265C8.22703 16.8336 8.22703 16.3588 7.93414 16.0659C5.68862 13.8203 5.68862 10.1797 7.93414 7.93414Z" clip-rule="evenodd"/></svg>
          </button>
          <button type="button" class="sb-lib-icon-tab" data-lib-filter="queue" data-tooltip="Queue" aria-label="Queue">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" d="M15.75 6C15.75 6.41421 15.4142 6.75 15 6.75H3C2.58579 6.75 2.25 6.41421 2.25 6C2.25 5.58579 2.58579 5.25 3 5.25H15C15.4142 5.25 15.75 5.58579 15.75 6Z" clip-rule="evenodd"/><path fill-rule="evenodd" d="M13.75 10C13.75 10.4142 13.4142 10.75 13 10.75H3C2.58579 10.75 2.25 10.4142 2.25 10C2.25 9.58579 2.58579 9.25 3 9.25H13C13.4142 9.25 13.75 9.58579 13.75 10Z" clip-rule="evenodd"/><path fill-rule="evenodd" d="M9.75 14C9.75 14.4142 9.41421 14.75 9 14.75H3C2.58579 14.75 2.25 14.4142 2.25 14C2.25 13.5858 2.58579 13.25 3 13.25H9C9.41421 13.25 9.75 13.5858 9.75 14Z" clip-rule="evenodd"/><path fill-rule="evenodd" d="M8.75 18C8.75 18.4142 8.41421 18.75 8 18.75H3C2.58579 18.75 2.25 18.4142 2.25 18C2.25 17.5858 2.58579 17.25 3 17.25H8C8.41421 17.25 8.75 17.5858 8.75 18Z" clip-rule="evenodd"/><path d="M17 7.25C17.4142 7.25 17.75 7.58579 17.75 8C17.75 9.79493 19.2051 11.25 21 11.25C21.4142 11.25 21.75 11.5858 21.75 12C21.75 12.4142 21.4142 12.75 21 12.75C19.7428 12.75 18.5997 12.2616 17.75 11.4641V16.5C17.75 18.2949 16.2949 19.75 14.5 19.75C12.7051 19.75 11.25 18.2949 11.25 16.5C11.25 14.7051 12.7051 13.25 14.5 13.25C15.1443 13.25 15.7449 13.4375 16.25 13.7609V8C16.25 7.58579 16.5858 7.25 17 7.25Z"/></svg>
          </button>
        `;
        searchWrap.insertAdjacentElement('afterend', iconTabsWrap);
      }
    }

    const iconTabBtns = iconTabsWrap ? Array.from(iconTabsWrap.querySelectorAll('.sb-lib-icon-tab')) : [];
    let iconTabIndicator = iconTabsWrap ? iconTabsWrap.querySelector('.sb-lib-tabs-indicator') : null;
    if (iconTabsWrap && !iconTabIndicator) {
      iconTabIndicator = document.createElement('span');
      iconTabIndicator.className = 'sb-lib-tabs-indicator';
      iconTabIndicator.setAttribute('aria-hidden', 'true');
      iconTabsWrap.prepend(iconTabIndicator);
    }
    let iconTabSyncRaf = 0;
    let iconTabRetryCount = 0;
    const measureAndApplyIconTabIndicator = (animate = true) => {
      let activeBtn = null;
      iconTabBtns.forEach((b) => {
        const isAct = b.dataset.libFilter === currentSidebarLibFilter;
        b.classList.toggle('active', isAct);
        if (isAct) activeBtn = b;
      });
      const legacyBtns = tabsWrap ? Array.from(tabsWrap.querySelectorAll('.sb-horiz-tab')) : [];
      legacyBtns.forEach(b => b.classList.toggle('active', b.dataset.libFilter === currentSidebarLibFilter));
      if (!iconTabIndicator || !iconTabsWrap || !activeBtn) return;

      const trackRect = iconTabsWrap.getBoundingClientRect();
      const btnRect = activeBtn.getBoundingClientRect();
      const trackOffsetW = iconTabsWrap.offsetWidth;
      const btnOffsetW = activeBtn.offsetWidth;

      if (trackOffsetW > 0 && btnOffsetW > 0 && trackRect.width > 0 && btnRect.width > 0) {
        iconTabRetryCount = 0;
        const scale = trackRect.width / trackOffsetW;
        const x = Math.round(((btnRect.left - trackRect.left) / (scale || 1)) * 100) / 100;
        const w = btnOffsetW;
        const shouldSnap = !animate || iconTabIndicator.dataset.ready !== '1';
        if (shouldSnap) {
          iconTabIndicator.classList.add('no-anim');
          iconTabIndicator.style.width = `${w}px`;
          iconTabIndicator.style.transform = `translate3d(${x}px, 0, 0)`;
          iconTabIndicator.dataset.ready = '1';
          requestAnimationFrame(() => {
            if (iconTabIndicator) iconTabIndicator.classList.remove('no-anim');
          });
        } else {
          iconTabIndicator.style.width = `${w}px`;
          iconTabIndicator.style.transform = `translate3d(${x}px, 0, 0)`;
        }
      } else if (document.body.classList.contains('sidebar-expanded') && !document.body.classList.contains('mini') && iconTabRetryCount < 20) {
        iconTabRetryCount++;
        if (iconTabSyncRaf) cancelAnimationFrame(iconTabSyncRaf);
        iconTabSyncRaf = requestAnimationFrame(() => {
          iconTabSyncRaf = 0;
          measureAndApplyIconTabIndicator(false);
        });
      }
    };

    const syncActiveIconTabs = (animate = true) => {
      measureAndApplyIconTabIndicator(animate);
      if (iconTabSyncRaf) cancelAnimationFrame(iconTabSyncRaf);
      iconTabSyncRaf = requestAnimationFrame(() => {
        iconTabSyncRaf = 0;
        measureAndApplyIconTabIndicator(animate);
      });
    };

    iconTabBtns.forEach((tabBtn) => {
      tabBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        currentSidebarLibFilter = tabBtn.dataset.libFilter || 'playlists';
        syncActiveIconTabs(true);
        const f = document.getElementById('sidebar-library-feed');
        if (f) f._lastSig = '';
        renderSidebarLibraryFeed(true);
      });
    });

    if (typeof ResizeObserver === 'function' && iconTabsWrap && !iconTabsWrap._roBound) {
      iconTabsWrap._roBound = true;
      const ro = new ResizeObserver(() => {
        measureAndApplyIconTabIndicator(false);
      });
      ro.observe(iconTabsWrap);
      if (sidebar) ro.observe(sidebar);
    }

    syncActiveIconTabs(false);
    window.syncSidebarLibTabs = syncActiveIconTabs;

    window.applySidebarWidth = applySidebarWidth;

    const btnSbCollapse = document.getElementById('btn-sb-collapse');
    if (btnSbCollapse) {
      btnSbCollapse.addEventListener('click', (e) => {
        e.stopPropagation();
        applySidebarWidth(84, true);
      });
    }

    let btnRailExpandLib = document.getElementById('btn-rail-expand-lib');
    if (!btnRailExpandLib) {
      const railActionGroup = document.querySelector('.rail-action-group');
      if (railActionGroup) {
        btnRailExpandLib = document.createElement('button');
        btnRailExpandLib.className = 'rail-icon-btn';
        btnRailExpandLib.id = 'btn-rail-expand-lib';
        btnRailExpandLib.setAttribute('data-tooltip', typeof t === 'function' ? t('Expand Your Library') : 'Expand Your Library');
        btnRailExpandLib.setAttribute('aria-label', 'Expand Your Library');
        btnRailExpandLib.setAttribute('type', 'button');
        btnRailExpandLib.innerHTML = `
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M9.75 3L14 3C17.7712 3 19.6566 3.0003 20.8281 4.17187C21.9997 5.34345 22 7.22876 22 11L22 13C22 16.7712 21.9997 18.6566 20.8281 19.8281C19.6566 20.9997 17.7712 21 14 21L9.75 21L9.75 3ZM13.7227 15.5693C14.037 15.8388 14.5106 15.8024 14.7803 15.4883L17.3525 12.4883C17.593 12.2075 17.593 11.7925 17.3525 11.5117L14.7813 8.51172C14.5117 8.19747 14.0381 8.1614 13.7236 8.43066C13.4093 8.70025 13.3731 9.17384 13.6426 9.48828L15.7949 12L13.6426 14.5117C13.3731 14.8261 13.4086 15.2997 13.7227 15.5693Z" clip-rule="evenodd"/><path fill="currentColor" d="M8.25 20.9941C5.61409 20.9665 4.14621 20.8025 3.17188 19.8281C2.0003 18.6566 2 16.7712 2 13L2 11C2 7.22876 2.0003 5.34345 3.17188 4.17187C4.14621 3.19754 5.61409 3.03347 8.25 3.00586L8.25 20.9941Z"/></svg>
        `;
        railActionGroup.insertBefore(btnRailExpandLib, railActionGroup.firstChild);
      }
    }
    if (btnRailExpandLib) {
      btnRailExpandLib.addEventListener('click', (e) => {
        if (!document.body.classList.contains('sidebar-expanded')) {
          e.stopPropagation();
          e.preventDefault();
          const prevW = parseInt(localStorage.getItem('riff_sidebar_width') || '288', 10);
          applySidebarWidth(prevW > 84 ? prevW : 288, true);
        }
      }, true);
    }

    const btnCreatePill = document.getElementById('btn-sb-create-pill');
    const createPopover = document.getElementById('sb-create-popover');
    if (createPopover) createPopover.classList.add('hidden');
    if (btnCreatePill) {
      btnCreatePill.addEventListener('click', (e) => {
        showInAppContextMenu(e, [
          {
            label: 'Create playlist',
            icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M10.0909 11.9629L19.3636 8.63087V14.1707C18.8126 13.8538 18.1574 13.67 17.4545 13.67C15.4964 13.67 13.9091 15.096 13.9091 16.855C13.9091 18.614 15.4964 20.04 17.4545 20.04C19.4126 20.04 21 18.614 21 16.855C21 16.855 21 16.8551 21 16.855L21 7.49236C21 6.37238 21 5.4331 20.9123 4.68472C20.8999 4.57895 20.8852 4.4738 20.869 4.37569C20.7845 3.86441 20.6352 3.38745 20.347 2.98917C20.2028 2.79002 20.024 2.61055 19.8012 2.45628C19.7594 2.42736 19.716 2.39932 19.6711 2.3722L19.6621 2.36679C18.8906 1.90553 18.0233 1.93852 17.1298 2.14305C16.2657 2.34086 15.1944 2.74368 13.8808 3.23763L11.5963 4.09656C10.9806 4.32806 10.4589 4.52419 10.0494 4.72734C9.61376 4.94348 9.23849 5.1984 8.95707 5.57828C8.67564 5.95817 8.55876 6.36756 8.50501 6.81203C8.4545 7.22978 8.45452 7.7378 8.45455 8.33743V16.1307C7.90347 15.8138 7.24835 15.63 6.54545 15.63C4.58735 15.63 3 17.056 3 18.815C3 20.574 4.58735 22 6.54545 22C8.50355 22 10.0909 20.574 10.0909 18.815C10.0909 18.815 10.0909 18.8151 10.0909 18.815L10.0909 11.9629Z"/></svg>',
            action: () => {
              const cpm = document.getElementById('create-playlist-modal');
              if (cpm) {
                setCpmTab('new', false);
                openModal(cpm);
              }
            }
          },
          {
            label: 'Import playlist',
            icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
            action: () => {
              const cpm = document.getElementById('create-playlist-modal');
              if (cpm) {
                setCpmTab('import', false);
                openModal(cpm);
              }
            }
          },
          {
            label: 'Pin current track',
            icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M19.1835 7.80516L16.2188 4.83755C14.1921 2.8089 13.1788 1.79457 12.0904 2.03468C11.0021 2.2748 10.5086 3.62155 9.5217 6.31506L8.85373 8.1381C8.59063 8.85617 8.45908 9.2152 8.22239 9.49292C8.11619 9.61754 7.99536 9.72887 7.86251 9.82451C7.56644 10.0377 7.19811 10.1392 6.46145 10.3423C4.80107 10.8 3.97088 11.0289 3.65804 11.5721C3.5228 11.8069 3.45242 12.0735 3.45413 12.3446C3.45809 12.9715 4.06698 13.581 5.28476 14.8L6.69935 16.2163L2.22345 20.6964C1.92552 20.9946 1.92552 21.4782 2.22345 21.7764C2.52138 22.0746 3.00443 22.0746 3.30236 21.7764L7.77841 17.2961L9.24441 18.7635C10.4699 19.9902 11.0827 20.6036 11.7134 20.6045C11.9792 20.6049 12.2404 20.5358 12.4713 20.4041C13.0192 20.0914 13.2493 19.2551 13.7095 17.5825C13.9119 16.8472 14.013 16.4795 14.2254 16.1835C14.3184 16.054 14.4262 15.9358 14.5468 15.8314C14.8221 15.593 15.1788 15.459 15.8922 15.191L17.7362 14.4981C20.4 13.4973 21.7319 12.9969 21.9667 11.9115C22.2014 10.826 21.1954 9.81905 19.1835 7.80516Z"/></svg>',
            action: () => {
              if (state.currentTrack) togglePinTrackToSidebar(state.currentTrack);
              else showToast(typeof t === 'function' ? t('No track playing') : 'No track playing', 'info');
            }
          }
        ]);
      });
    }

    const promoCard = document.getElementById('sb-import-promo-card');
    if (promoCard) {
      if (localStorage.getItem('riff_sb_promo_dismissed_v1') === '1') {
        promoCard.classList.add('hidden');
      }
      const btnClosePromo = document.getElementById('btn-close-sb-import-promo');
      if (btnClosePromo) {
        btnClosePromo.addEventListener('click', (e) => {
          e.stopPropagation();
          localStorage.setItem('riff_sb_promo_dismissed_v1', '1');
          promoCard.classList.add('hidden');
        });
      }
      const btnOpenPromo = document.getElementById('btn-sb-import-promo-open');
      if (btnOpenPromo) {
        btnOpenPromo.addEventListener('click', (e) => {
          e.stopPropagation();
          const cpm = document.getElementById('create-playlist-modal');
          if (cpm) {
            setCpmTab('import', false);
            openModal(cpm);
          }
        });
      }
    }

    const btnSbSearch = document.getElementById('btn-sb-lib-search');
    const searchWrap = document.getElementById('sb-lib-search-wrap');
    const searchInput = document.getElementById('sb-lib-search-input');
    const btnSbSort = document.getElementById('btn-sb-lib-sort');
    const sortLabel = document.getElementById('sb-lib-sort-label');

    function applySidebarLibFilter() {
      const q = (searchInput?.value || '').trim().toLowerCase();
      const f = document.getElementById('sidebar-library-feed');
      if (!f) return;
      const rows = f.querySelectorAll('.sb-lib-row');
      let visibleCount = 0;
      rows.forEach(r => {
        if (!q) {
          r.style.display = '';
          visibleCount++;
        } else {
          const title = r.querySelector('.sb-lib-title')?.textContent?.toLowerCase() || '';
          const sub = r.querySelector('.sb-lib-sub')?.textContent?.toLowerCase() || '';
          const match = title.includes(q) || sub.includes(q);
          r.style.display = match ? '' : 'none';
          if (match) visibleCount++;
        }
      });
      f.classList.toggle('sb-feed-sparse', visibleCount <= 4);
    }
    window.applySidebarLibFilter = applySidebarLibFilter;

    const updateSidebarSortWidth = () => {
      if (!btnSbSort || !searchWrap) return;
      const w = btnSbSort.offsetWidth || 76;
      searchWrap.style.setProperty('--sb-sort-w', `${w + 8}px`);
    };

    if (btnSbSearch && searchWrap && searchInput) {
      btnSbSearch.addEventListener('click', (e) => {
        e.stopPropagation();
        updateSidebarSortWidth();
        const isOpen = searchWrap.classList.toggle('sb-search-open');
        if (isOpen) {
          searchInput.focus();
        } else {
          if (searchInput.value) {
            searchInput.value = '';
            applySidebarLibFilter();
          }
        }
      });

      searchInput.addEventListener('input', () => {
        applySidebarLibFilter();
      });

      searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          searchInput.value = '';
          searchWrap.classList.remove('sb-search-open');
          applySidebarLibFilter();
          searchInput.blur();
        }
      });

      document.addEventListener('pointerdown', (e) => {
        if (!searchWrap.classList.contains('sb-search-open')) return;
        if (searchWrap.contains(e.target) || (btnSbSearch && btnSbSearch.contains(e.target))) return;
        if (!searchInput.value.trim()) {
          searchWrap.classList.remove('sb-search-open');
          searchInput.blur();
        }
      });
    }

    const updateSortLabel = () => {
      const mode = localStorage.getItem('riff_sb_lib_sort') || 'Recents';
      if (sortLabel) sortLabel.textContent = typeof t === 'function' ? t(mode) : mode;
      updateSidebarSortWidth();
      if (typeof window.syncSidebarLibTabs === 'function') {
        requestAnimationFrame(() => window.syncSidebarLibTabs(false));
      }
    };
    updateSortLabel();

    const checkSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';

    const setSortMode = (mode) => {
      localStorage.setItem('riff_sb_lib_sort', mode);
      updateSortLabel();
      const f = document.getElementById('sidebar-library-feed');
      if (f) f._lastSig = '';
      renderSidebarLibraryFeed(false);
    };

    if (btnSbSort) {
      btnSbSort.addEventListener('click', (e) => {
        e.stopPropagation();
        const curMode = localStorage.getItem('riff_sb_lib_sort') || 'Recents';
        const sortOptions = [
          {
            label: 'Recents',
            active: curMode === 'Recents',
            rightIcon: curMode === 'Recents' ? checkSvg : '',
            action: () => setSortMode('Recents')
          },
          {
            label: 'Recently Added',
            active: curMode === 'Recently Added',
            rightIcon: curMode === 'Recently Added' ? checkSvg : '',
            action: () => setSortMode('Recently Added')
          },
          {
            label: 'Alphabetical',
            active: curMode === 'Alphabetical',
            rightIcon: curMode === 'Alphabetical' ? checkSvg : '',
            action: () => setSortMode('Alphabetical')
          },
          {
            label: 'Custom',
            active: curMode === 'Custom',
            rightIcon: curMode === 'Custom' ? checkSvg : '',
            action: () => setSortMode('Custom')
          }
        ];
        showInAppContextMenu(e, sortOptions);
      });
    }
  }


  function setOfflineBannerVisible(offline) {
    const banner = document.getElementById('offline-top-banner');
    if (banner) {
      banner.classList.toggle('hidden', !offline);
    }
  }
  window.setOfflineBannerVisible = setOfflineBannerVisible;

  async function checkAndShowOfflineMode(isStartup = false) {
    const modal = document.getElementById('offline-mode-modal');
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setOfflineBannerVisible(true);
      if (modal) openModal(modal);
      return;
    }
    try {
      const port = state.serverPort || 38472;
      const res = await fetch(`http://127.0.0.1:${port}/api/net-check`);
      const data = await res.json();
      if (data && data.online === false) {
        setOfflineBannerVisible(true);
        if (modal) openModal(modal);
      } else if (data && data.online) {
        setOfflineBannerVisible(false);
      }
    } catch (_) {
      if (!isStartup) {
        setOfflineBannerVisible(true);
        if (modal) openModal(modal);
      }
    }
  }

  async function verifyOnlineConnection() {
    try {
      const port = state.serverPort || 38472;
      const res = await fetch(`http://127.0.0.1:${port}/api/net-check`, { signal: AbortSignal.timeout(4500) });
      const data = await res.json();
      if (data && data.online) return true;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      try {
        const directRes = await fetch('https://itunes.apple.com/search?term=a&limit=1', { signal: AbortSignal.timeout(3500) });
        if (directRes.ok) return true;
      } catch (_) {}
    }
    return false;
  }

  function reloadOnlineContentAfterReconnect() {
    const modal = document.getElementById('offline-mode-modal');
    setOfflineBannerVisible(false);
    if (modal) closeModal(modal);
    ['sp-community', 'sp-something-new', 'sp-similar-artists', 'sp-made', 'sp-trend', 'sp-chart', 'sp-artists'].forEach(id => {
      const node = document.getElementById(id);
      if (node) node._lastHomeSig = '';
    });
    fetchPersonalVibe(true).catch(() => {});
    if (typeof window.loadHomeDiscoveryShelves === 'function') window.loadHomeDiscoveryShelves(true);
    if (typeof renderSpotifyHome === 'function') renderSpotifyHome();
    if (typeof renderTrending === 'function') renderTrending();
    if (typeof loadCountryChart === 'function') loadCountryChart(true);
    if (typeof generateDailyMixes === 'function') generateDailyMixes(false);
    const activeSearch = (el.searchInput && el.searchInput.value.trim()) || state.searchQuery || '';
    if (activeSearch && state.currentView === 'discover' && el.searchResultsContainer && !el.searchResultsContainer.classList.contains('hidden')) {
      performSearch(activeSearch);
    }
  }

  function initOfflineMode() {
    const modal = document.getElementById('offline-mode-modal');
    const btnOk = document.getElementById('btn-offline-ok');
    const btnRetry = document.getElementById('btn-offline-retry');
    const btnTopRetry = document.getElementById('btn-offline-top-retry');

    if (btnOk && modal) {
      btnOk.addEventListener('click', () => {
        closeModal(modal);
        switchView('local');
      });
    }

    const handleOfflineRetryClick = async (btnEl) => {
      if (btnEl) btnEl.disabled = true;
      try {
        const isOnline = await verifyOnlineConnection();
        if (isOnline) {
          reloadOnlineContentAfterReconnect();
          if (state.currentView === 'local') goHome();
          showToast(typeof t === 'function' ? t('Connected') : 'Connected', 'success');
        } else {
          setOfflineBannerVisible(true);
          showToast(typeof t === 'function' ? t('Still offline') : 'Still offline', 'warning');
        }
      } catch (_) {
        setOfflineBannerVisible(true);
        showToast(typeof t === 'function' ? t('Still offline') : 'Still offline', 'warning');
      } finally {
        if (btnEl) btnEl.disabled = false;
      }
    };

    if (btnRetry) {
      btnRetry.addEventListener('click', () => handleOfflineRetryClick(btnRetry));
    }

    if (btnTopRetry) {
      btnTopRetry.addEventListener('click', () => handleOfflineRetryClick(btnTopRetry));
    }

    window.addEventListener('offline', () => {
      setOfflineBannerVisible(true);
      checkAndShowOfflineMode(false);
    });

    window.addEventListener('online', async () => {
      const ok = await verifyOnlineConnection();
      if (ok) reloadOnlineContentAfterReconnect();
    });

    checkAndShowOfflineMode(true);
  }


  function deduplicateSidebarNavIcons() {
    const curPack = localStorage.getItem('riff_icon_pack') || 'solar';
    const isMaterial = curPack.startsWith('material');
    document.querySelectorAll('.sidebar-nav .nav-item .nav-indicator').forEach(indicator => {
      const msIcons = Array.from(indicator.querySelectorAll('.ms-injected-icon, [class*="material-symbols-"]'));
      if (msIcons.length > 1) {
        for (let i = 1; i < msIcons.length; i++) msIcons[i].remove();
      }
      const svgs = Array.from(indicator.querySelectorAll('svg'));
      if (svgs.length > 1) {
        for (let i = 1; i < svgs.length; i++) svgs[i].remove();
      }
      if (!isMaterial || msIcons.length === 0) {
        if (!isMaterial) msIcons.forEach(icon => icon.remove());
        if (svgs[0]) svgs[0].style.removeProperty('display');
      } else {
        if (svgs[0]) svgs[0].style.setProperty('display', 'none', 'important');
      }
    });
  }
  window.deduplicateSidebarNavIcons = deduplicateSidebarNavIcons;

  function cleanSidebarNavIcons() {
    document.querySelectorAll('.sidebar-nav .nav-item').forEach(item => {
      Array.from(item.children).forEach(child => {
        if (child.tagName && (child.tagName.toLowerCase() === 'svg' || child.classList.contains('material-symbols-outlined') || child.classList.contains('ms-injected-icon') || child.tagName.toLowerCase() === 'i')) {
          child.remove();
        }
      });
    });
    deduplicateSidebarNavIcons();
  }


  cleanSidebarNavIcons();
  initHomeHero();
  applyHomeLayout();
  requestAnimationFrame(() => {
    document.body?.classList.remove('app-skeleton-boot');
  });
  applySidebarOrder();
  applyHomeSectionsOrder();
  initSidebarOrderCustomizer();
  initSidebarResizeAndLibrary();
  initOfflineMode();
  initLyricsCallout();
  syncOnboardingCallouts();
  initLyricsWarningsSetting();
  if (!state.currentTrack) {
    const saved = safeJson('riff_last_playback_state', null);
    const restoreTrack = (saved && saved.track && saved.track.title) ? saved.track : ((state.history && state.history[0]) || null);
    if (restoreTrack) {
      state.currentTrack = restoreTrack;
      state.queue = (saved && Array.isArray(saved.queue) && saved.queue.length) ? saved.queue : [restoreTrack];
      state.queueIndex = (saved && saved.queueIndex >= 0 && saved.queueIndex < state.queue.length) ? saved.queueIndex : 0;
      state.isPlaying = false;
      state._pendingResumeTime = (saved && saved.currentTime > 2) ? saved.currentTime : 0;
      updateNowPlayingUI(restoreTrack);
      updateQueueBadge();
      if (state._pendingResumeTime > 0 && restoreTrack.duration > 0) {
        if (el.timeCurrent) el.timeCurrent.textContent = formatDuration(state._pendingResumeTime);
        scrubProgress = Math.max(0, Math.min(1, state._pendingResumeTime / restoreTrack.duration));
        hasDrawnPausedFrame = false;
        startVisualizers();
      }
      loadSyncedLyrics(restoreTrack.title, restoreTrack.artist, state.loadToken);
    }
  }
  if (typeof dismissBootSkeleton === 'function') dismissBootSkeleton();
  initSearchFilterChips();
  initSearchHistory();
  initQuickSearch();
  initQueuePanel();
  initMouseNavInterceptor();
  initLikeAlbumTracksSetting();
  resizeCanvases();
  hasDrawnPausedFrame = false;
  if (typeof startVisualizers === 'function') startVisualizers();
  if (!state.currentTrack) setLyricsEmpty(true);
  updateLyricsTranslationUI();
  applyCustomStyles();
  var initCat = localStorage.getItem('riff_settings_cat');
  if (initCat && initCat !== 'overview') {
    try { localStorage.setItem('riff_settings_cat', initCat); } catch (_) {}
  }
  refreshStacks();
  requestAnimationFrame(() => requestAnimationFrame(refreshStacks));
  if (typeof m3cInit === 'function') m3cInit();
  requestAnimationFrame(() => requestAnimationFrame(() => updateNavIndicator(false)));
  const runDeferredUiHydration = () => {
    renderBlockedItemsSettings();
    if (typeof initLanSync === 'function') initLanSync();
    initSpotifyPromo();
    initDesktopShortcutSetting();
    initDefaultSettingsStudio();
    updateOfflineStorageUI();
    updateMusicFolderUI();
    updateDownloadFolderUI();
    initProxyManager();
    initSongQualitySetting();
    initTvk();
  };
  requestAnimationFrame(() => {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(runDeferredUiHydration, { timeout: 300 });
    } else {
      setTimeout(runDeferredUiHydration, 0);
    }
  });

  var heroBanner = document.querySelector('.riff-hero-banner');
  if (heroBanner) {
    let heroMoveRaf = 0;
    let heroClientX = 0;
    let heroClientY = 0;
    heroBanner.addEventListener('pointermove', (e) => {
      if (document.body.classList.contains('perf')) return;
      heroClientX = e.clientX;
      heroClientY = e.clientY;
      if (heroMoveRaf) return;
      heroMoveRaf = requestAnimationFrame(() => {
        heroMoveRaf = 0;
        const rect = heroBanner.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const px = Math.max(-1, Math.min(1, ((heroClientX - rect.left) / rect.width) * 2 - 1));
        const py = Math.max(-1, Math.min(1, ((heroClientY - rect.top) / rect.height) * 2 - 1));
        heroBanner.style.setProperty('--px', px);
        heroBanner.style.setProperty('--py', py);
      });
    });
    heroBanner.addEventListener('pointerleave', () => {
      if (heroMoveRaf) {
        cancelAnimationFrame(heroMoveRaf);
        heroMoveRaf = 0;
      }
      if (document.body.classList.contains('perf')) return;
      heroBanner.style.setProperty('--px', 0);
      heroBanner.style.setProperty('--py', 0);
    });
  }

    var _slidingIndRaf = 0;

    var positionPillIndicator = (container, ind, activeBtn) => {
      if (!container || container.offsetParent === null) {
        return;
      }
      const w = activeBtn ? activeBtn.offsetWidth : 0;
      const h = activeBtn ? activeBtn.offsetHeight : 0;
      if (!activeBtn || w === 0 || h === 0) {
        ind.style.opacity = '0';
        ind.classList.remove('ready');
        if (ind.parentElement) ind.parentElement.classList.remove('pill-ready');
        ind._wasVisible = false;
        return;
      }
      const x = activeBtn.offsetLeft;
      const y = activeBtn.offsetTop;
      if (!ind._wasVisible) {
        ind.classList.add('no-anim');
        ind.style.width = `${w}px`;
        ind.style.height = `${h}px`;
        ind.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        ind.style.opacity = '1';
        ind.classList.add('ready');
        if (ind.parentElement) ind.parentElement.classList.add('pill-ready');
        ind._wasVisible = true;
        requestAnimationFrame(() => ind.classList.remove('no-anim'));
      } else {
        ind.style.width = `${w}px`;
        ind.style.height = `${h}px`;
        ind.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        ind.style.opacity = '1';
        ind.classList.add('ready');
        if (ind.parentElement) ind.parentElement.classList.add('pill-ready');
      }
    };

    var flushSlidingIndicators = () => {
      _slidingIndRaf = 0;
      const viewSettings = document.getElementById('view-settings');
      const settingsOpen = Boolean(viewSettings && viewSettings.classList.contains('active') && viewSettings.classList.contains('modal-open'));
      const nav = document.getElementById('settings-nav');

      const tasks = [];
      if (nav) {
        let ind = nav.querySelector('#settings-nav-active-pill');
        if (!ind) {
          ind = document.createElement('div');
          ind.id = 'settings-nav-active-pill';
          ind.className = 'settings-nav-active-pill';
          nav.prepend(ind);
        }
        const activeBtn = settingsOpen ? nav.querySelector('.settings-nav-btn.active') : null;
        tasks.push({ container: nav, ind, activeBtn, forceHide: !settingsOpen });
      }

      document.querySelectorAll('#speed-preset-pills, .speed-preset-pills, .hq-presets-chips').forEach(group => {
        let ind = group.querySelector('.speed-pill-sliding-indicator');
        if (!ind) {
          ind = document.createElement('div');
          ind.className = 'speed-pill-sliding-indicator';
          group.prepend(ind);
        }
        const activeBtn = group.querySelector('.speed-pill-btn.active, .hq-preset-chip.active');
        tasks.push({ container: group, ind, activeBtn, forceHide: false });
      });

      const measurements = tasks.map(t => {
        if (t.forceHide) return { ...t, visible: false, x: 0, y: 0, w: 0, h: 0 };
        if (!t.container || t.container.offsetParent === null || t.container.offsetWidth <= 0 || t.container.offsetHeight <= 0) return { ...t, skip: true };
        const w = t.activeBtn ? t.activeBtn.offsetWidth : 0;
        const h = t.activeBtn ? t.activeBtn.offsetHeight : 0;
        let x = 0;
        let y = 0;
        if (t.activeBtn && w > 0 && h > 0) {
          const cRect = t.container.getBoundingClientRect();
          const bRect = t.activeBtn.getBoundingClientRect();
          const scaleX = (t.container.offsetWidth > 0 && cRect.width > 0) ? (cRect.width / t.container.offsetWidth) : 1;
          const scaleY = (t.container.offsetHeight > 0 && cRect.height > 0) ? (cRect.height / t.container.offsetHeight) : 1;
          x = (cRect.width > 0 && bRect.width > 0) ? ((bRect.left - cRect.left) / (scaleX || 1)) : t.activeBtn.offsetLeft;
          y = (cRect.height > 0 && bRect.height > 0) ? ((bRect.top - cRect.top) / (scaleY || 1)) : t.activeBtn.offsetTop;
        }
        return { ...t, skip: false, visible: Boolean(t.activeBtn && w > 0 && h > 0), x, y, w, h };
      });

      for (let i = 0; i < measurements.length; i++) {
        const m = measurements[i];
        if (m.skip) continue;
        if (!m.visible) {
          m.ind._wasVisible = false;
          m.ind.style.opacity = '0';
          m.ind.classList.remove('ready');
          if (m.container) m.container.classList.remove('pill-ready');
        } else if (!m.ind._wasVisible) {
          m.ind.classList.add('no-anim');
          m.ind.style.width = `${m.w}px`;
          m.ind.style.height = `${m.h}px`;
          m.ind.style.transform = `translate3d(${m.x}px, ${m.y}px, 0)`;
          m.ind.style.opacity = '1';
          m.ind.classList.add('ready');
          if (m.container) m.container.classList.add('pill-ready');
          m.ind._wasVisible = true;
          requestAnimationFrame(() => m.ind.classList.remove('no-anim'));
        } else {
          m.ind.style.width = `${m.w}px`;
          m.ind.style.height = `${m.h}px`;
          m.ind.style.transform = `translate3d(${m.x}px, ${m.y}px, 0)`;
          m.ind.style.opacity = '1';
          m.ind.classList.add('ready');
          if (m.container) m.container.classList.add('pill-ready');
        }
      }
    };

    var syncSlidingIndicators = () => {
      if (_slidingIndRaf) return;
      _slidingIndRaf = requestAnimationFrame(flushSlidingIndicators);
    };

     
    document.getElementById('setting-art-font-row')?.remove();
    document.getElementById('btn-art-font')?.closest('.setting-item')?.remove();
    document.body.classList.remove('art-font-on');

    var ensureCompactFavIcon = () => {
      const favBtn = document.getElementById('nav-favorites');
      if (!favBtn) return;
      favBtn.classList.remove('nav-collapsed');
      ['display', 'opacity', 'visibility', 'transform'].forEach(p => favBtn.style.removeProperty(p));
      let ind = favBtn.querySelector('.nav-indicator');
      if (!ind) {
        ind = document.createElement('div');
        ind.className = 'nav-indicator';
        favBtn.prepend(ind);
      }
      ['display', 'opacity', 'visibility', 'transform', 'color'].forEach(p => ind.style.removeProperty(p));
      let svg = ind.querySelector('svg');
      if (!svg) {
        svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('width', '24');
        svg.setAttribute('height', '24');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '2');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        svg.innerHTML = '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>';
        ind.prepend(svg);
      } else {
        ['opacity', 'visibility', 'transform', 'color'].forEach(p => svg.style.removeProperty(p));
      }
      const pack = document.body.getAttribute('data-icon-pack') || localStorage.getItem('riff_icon_pack') || 'solar';
      if (pack.startsWith('material')) {
        let ms = ind.querySelector('.ms-injected-icon');
        if (!ms) {
          ms = document.createElement('span');
          ind.appendChild(ms);
        }
        const msClass = pack === 'material-sharp' ? 'material-symbols-sharp' : (pack === 'material' ? 'material-symbols-outlined' : 'material-symbols-rounded');
        ms.className = `ms-injected-icon ${msClass}`;
        ms.textContent = 'favorite';
        ['display', 'opacity', 'visibility', 'transform', 'color', 'font-size', 'font-variation-settings'].forEach(p => ms.style.removeProperty(p));
      }
    };
    ensureCompactFavIcon();
    setTimeout(ensureCompactFavIcon, 250);

    window.syncSpeedPillsIndicator = syncSlidingIndicators;
    window.syncSettingsNavIndicator = syncSlidingIndicators;

    var handleIndicatorClick = (e) => {
      const spBtn = e.target.closest('#speed-preset-pills .speed-pill-btn, .speed-pill-btn');
      if (spBtn && spBtn.dataset.speedVal) {
        const targetVal = parseFloat(spBtn.dataset.speedVal);
        if (Math.abs(getEffectiveSpeed() - targetVal) >= 0.005) {
          setUnifiedSpeed(targetVal);
        }
        syncSlidingIndicators();
        return;
      }
      if (e.target.closest('#settings-nav, .hq-presets-chips, .audio-menu-card')) {
        syncSlidingIndicators();
      }
    };
    document.addEventListener('click', handleIndicatorClick, false);
    var audioCardForInd = document.querySelector('.audio-menu-card');
    if (audioCardForInd) {
      audioCardForInd.addEventListener('input', () => syncSlidingIndicators(), false);
    }
    document.addEventListener('input', (e) => {
      if (e.target && e.target.closest && e.target.closest('#view-settings')) {
        syncSlidingIndicators();
      }
    }, false);
    window.addEventListener('resize', () => requestAnimationFrame(syncSlidingIndicators));
    var settingsNavForRO = document.getElementById('settings-nav');
    if (settingsNavForRO && typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => requestAnimationFrame(syncSlidingIndicators)).observe(settingsNavForRO);
    }

    var viewSettingsEl = document.getElementById('view-settings');
    if (viewSettingsEl) {
      new MutationObserver(() => {
        requestAnimationFrame(syncSlidingIndicators);
      }).observe(viewSettingsEl, { attributes: true, attributeFilter: ['class'] });
    }
    var audioMenuCardEl = document.querySelector('.audio-menu-card');
    if (audioMenuCardEl) {
      new MutationObserver(() => {
        if (!audioMenuCardEl.classList.contains('connected-editor') && (!el.audioSettingsModal || el.audioSettingsModal.classList.contains('hidden'))) {
          audioMenuCardEl.querySelectorAll('.speed-pill-sliding-indicator, .audio-tab-sliding-indicator').forEach(i => { i._wasVisible = false; });
        } else {
          requestAnimationFrame(syncSlidingIndicators);
        }
      }).observe(audioMenuCardEl, { attributes: true, attributeFilter: ['class'] });
    }
    document.querySelectorAll('.setting-item').forEach((item) => {
      if (item.querySelector('.setting-hint, .setting-desc, details, input[type="text"], .proxy-manager-box')) {
        item.classList.add('has-detail-row');
      }
      if (item.querySelector('.effect-switch-btn')) {
        item.classList.add('has-effect-switch');
        if (item.querySelector('.pill-range, .sl')) item.classList.add('has-effect-slider');
      }
    });

     
    var autoCollapsed = false;
    var checkAutoCompactSidebar = () => {
      if (typeof window.applySidebarWidth !== 'function') return;
      if (window.innerWidth <= 980) {
        if (document.body.classList.contains('sidebar-expanded')) {
          autoCollapsed = true;
          window.applySidebarWidth(84, false);
        }
      } else if (autoCollapsed) {
        autoCollapsed = false;
        const w = parseInt(localStorage.getItem('riff_sidebar_width') || '288', 10);
        if (w >= 180) window.applySidebarWidth(w, false);
      }
    };
    window.addEventListener('resize', checkAutoCompactSidebar);
    checkAutoCompactSidebar();

     
    localStorage.removeItem('riff_tvk_viscosity');
    var oldViscSlider = document.getElementById('tvk-viscosity');
    if (oldViscSlider) {
      const row = oldViscSlider.closest('.tvk-row');
      if (row) row.remove();
    }

     
    window.addEventListener('error', (ev) => {
      const tgt = ev && ev.target;
      if (tgt && tgt.tagName === 'IMG') {
        const s = tgt.getAttribute('src') || '';
        if ((s === '/assets/likedytm.png' || s === 'assets/likedytm.png') && !tgt.dataset.ytmLikedFb) {
          ev.stopImmediatePropagation();
          ev.preventDefault();
          tgt.dataset.ytmLikedFb = '1';
          tgt.src = '../../assets/likedytm.png';
        } else if (s === '../../assets/likedytm.png' && !tgt.dataset.ytmLikedFb) {
          ev.stopImmediatePropagation();
          ev.preventDefault();
          tgt.dataset.ytmLikedFb = '1';
          tgt.src = '/assets/likedytm.png';
        }
      }
    }, true);

    if (Array.isArray(state.playlists)) {
      let migratedYtmPl = false;
      state.playlists.forEach(p => {
        if (p && (p.isYtmLikedSongs || p.cover === '/assets/likedytm.png' || p.cover === '../../assets/likedytm.png' || p.name === 'YouTube Music Liked Songs')) {
          if (p.name !== 'Liked Songs') {
            p.name = 'Liked Songs';
            migratedYtmPl = true;
          }
          if (p.cover !== '../../assets/likedytm.png') {
            p.cover = '../../assets/likedytm.png';
            migratedYtmPl = true;
          }
          p.customCover = '../../assets/likedytm.png';
          p.isYtmLikedSongs = true;
        }
      });
      if (migratedYtmPl) {
        localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists));
        if (typeof renderPlaylistsList === 'function') renderPlaylistsList();
        if (typeof renderSidebarLibraryFeed === 'function') renderSidebarLibraryFeed();
        if (typeof renderUnifiedLibraryView === 'function') renderUnifiedLibraryView();
      }
    }

    var ytmLikedPromptOpen = false;
    var ytmLikedPrechecking = false;
    var prefetchedYtmLikedTracks = null;
    var maybePromptYtmLikedSongsImport = async () => {
      if (ytmLikedPromptOpen || ytmLikedPrechecking) return;
      if (localStorage.getItem('riff_ytm_liked_prompt_handled') === '1') return;
      if (document.getElementById('ytm-liked-top-popup')) return;
      const alreadyImported = Array.isArray(state.playlists) && state.playlists.some(p => p && (p.isYtmLikedSongs || p.cover === '/assets/likedytm.png' || p.cover === '../../assets/likedytm.png'));
      if (alreadyImported) {
        localStorage.setItem('riff_ytm_liked_prompt_handled', '1');
        return;
      }
      if (!state.serverPort) return;
      ytmLikedPrechecking = true;
      try {
        const checkResp = await fetch(`http://127.0.0.1:${state.serverPort}/api/ytm-liked-songs`).then(r => r.json()).catch(() => null);
        if (!checkResp || !checkResp.success || !Array.isArray(checkResp.tracks) || checkResp.tracks.length === 0) {
          ytmLikedPrechecking = false;
          return;
        }
        prefetchedYtmLikedTracks = checkResp.tracks;
      } catch (_) {
        ytmLikedPrechecking = false;
        return;
      }
      ytmLikedPrechecking = false;
      if (ytmLikedPromptOpen || localStorage.getItem('riff_ytm_liked_prompt_handled') === '1' || document.getElementById('ytm-liked-top-popup')) {
        return;
      }
      ytmLikedPromptOpen = true;
      const popup = document.createElement('div');
      popup.id = 'ytm-liked-top-popup';
      popup.className = 'ytm-liked-top-popup';
      const askLabel = typeof t === 'function' ? t('Import YouTube Music liked songs?') : 'Import YouTube Music liked songs?';
      const yesLabel = typeof t === 'function' ? t('Yes') : 'Yes';
      const noLabel = typeof t === 'function' ? t('No') : 'No';
      popup.innerHTML = `
        <div class="ytm-liked-top-popup-inner">
          <span class="ytm-liked-top-popup-text">${escapeHtml(askLabel)}</span>
          <div class="ytm-liked-top-popup-actions">
            <button type="button" class="ytm-liked-btn ytm-liked-btn-yes">${escapeHtml(yesLabel)}</button>
            <button type="button" class="ytm-liked-btn ytm-liked-btn-no">${escapeHtml(noLabel)}</button>
          </div>
        </div>
      `;
      document.body.appendChild(popup);

      const morphPopupContent = (innerHtml) => {
        const prevW = popup.offsetWidth;
        if (prevW > 0) popup.style.width = `${prevW}px`;
        popup.innerHTML = innerHtml;
        popup.style.width = 'auto';
        const nextW = popup.offsetWidth;
        if (prevW > 0 && nextW > 0 && prevW !== nextW) {
          popup.style.width = `${prevW}px`;
          void popup.offsetWidth;
          popup.style.width = `${nextW}px`;
          setTimeout(() => {
            if (popup.isConnected) popup.style.width = '';
          }, 240);
        } else {
          popup.style.width = '';
        }
      };

      const closePopup = () => {
        if (!popup.isConnected) return;
        popup.classList.add('is-leaving');
        setTimeout(() => {
          popup.remove();
          ytmLikedPromptOpen = false;
        }, 200);
      };

      const btnNo = popup.querySelector('.ytm-liked-btn-no');
      const btnYes = popup.querySelector('.ytm-liked-btn-yes');

      if (btnNo) {
        btnNo.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          localStorage.setItem('riff_ytm_liked_prompt_handled', '1');
          closePopup();
        });
      }

      if (btnYes) {
        btnYes.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          runYtmLikedSongsImportInPopup(popup, morphPopupContent, closePopup, prefetchedYtmLikedTracks);
        });
      }
    };

    var runYtmLikedSongsImportInPopup = async (popup, morphPopupContent, closePopup, cachedTracks) => {
      const importingPrefix = typeof t === 'function' ? t('Importing...') : 'Importing...';
      let rawTracks = Array.isArray(cachedTracks) && cachedTracks.length > 0 ? cachedTracks : null;
      const initialTotal = rawTracks ? rawTracks.length : 0;
      morphPopupContent(`
        <div class="ytm-liked-top-popup-inner is-importing">
          <svg class="riff-g-spinner sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" pathLength="100" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>
          <span class="ytm-liked-top-popup-text" id="ytm-liked-progress-text">${escapeHtml(importingPrefix)} (0/${initialTotal})</span>
        </div>
      `);
      const statusEl = popup.querySelector('#ytm-liked-progress-text');
      const setProgress = (cur, tot) => {
        if (statusEl) {
          statusEl.textContent = `${importingPrefix} (${cur}/${tot})`;
        }
      };
      try {
        if (!rawTracks) {
          const resp = await fetch(`http://127.0.0.1:${state.serverPort}/api/ytm-liked-songs`).then(r => r.json()).catch(() => null);
          if (resp && resp.needAuth) {
            const loginMsg = typeof t === 'function' ? t('Log in to YouTube first') : 'Log in to YouTube first';
            morphPopupContent(`
              <div class="ytm-liked-top-popup-inner is-done">
                <span class="ytm-liked-top-popup-text">${escapeHtml(loginMsg)}</span>
              </div>
            `);
            setTimeout(closePopup, 2400);
            return;
          }
          rawTracks = (resp && resp.success && Array.isArray(resp.tracks)) ? resp.tracks : [];
        }
        const total = rawTracks.length;
        setProgress(0, total);
        if (total === 0) {
          localStorage.setItem('riff_ytm_liked_prompt_handled', '1');
          const emptyMsg = typeof t === 'function' ? t('No liked songs found on YouTube Music') : 'No liked songs found on YouTube Music';
          morphPopupContent(`
            <div class="ytm-liked-top-popup-inner is-done">
              <span class="ytm-liked-top-popup-text">${escapeHtml(emptyMsg)}</span>
            </div>
          `);
          setTimeout(closePopup, 2400);
          return;
        }
        const importedTracks = [];
        const baseNow = Date.now();
        const stepDelay = Math.max(12, Math.min(40, Math.floor(850 / Math.max(1, total))));
        for (let i = 0; i < total; i++) {
          const tr = rawTracks[i];
          if (tr) {
            importedTracks.push(Object.assign({}, tr, {
              addedAt: baseNow - i * 1000
            }));
          }
          setProgress(i + 1, total);
          await new Promise(r => setTimeout(r, stepDelay));
        }
        const plName = 'Liked Songs';
        const ytmCoverPath = '../../assets/likedytm.png';
        const existingPl = Array.isArray(state.playlists)
          ? state.playlists.find(p => p && (p.isYtmLikedSongs || p.cover === '/assets/likedytm.png' || p.cover === '../../assets/likedytm.png' || (p.name === 'Liked Songs' && p.importedPlatform === 'ytmusic')))
          : null;
        if (existingPl) {
          existingPl.name = plName;
          existingPl.tracks = importedTracks;
          existingPl.cover = ytmCoverPath;
          existingPl.customCover = ytmCoverPath;
          existingPl.importedPlatform = 'ytmusic';
          existingPl.importedAt = Date.now();
          existingPl.isYtmLikedSongs = true;
          localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists));
        } else if (typeof createPlaylist === 'function') {
          createPlaylist(plName, importedTracks, ytmCoverPath, {
            customCover: ytmCoverPath,
            importedPlatform: 'ytmusic',
            importedAt: Date.now(),
            isYtmLikedSongs: true,
            skipOpen: true
          });
        }
        localStorage.setItem('riff_ytm_liked_prompt_handled', '1');
        if (typeof renderPlaylistsList === 'function') renderPlaylistsList();
        if (typeof renderSidebarLibraryFeed === 'function') renderSidebarLibraryFeed();
        if (typeof renderUnifiedLibraryView === 'function') renderUnifiedLibraryView();
        const doneMsg = (typeof t === 'function' ? t('Playlist added to your library') : 'Playlist added to your library') + ` (${importedTracks.length})`;
        morphPopupContent(`
          <div class="ytm-liked-top-popup-inner is-done">
            <span class="ytm-liked-top-popup-text">${escapeHtml(doneMsg)}</span>
          </div>
        `);
        setTimeout(closePopup, 2400);
      } catch (_) {
        const errMsg = typeof t === 'function' ? t('Failed to import YouTube Music liked songs') : 'Failed to import YouTube Music liked songs';
        morphPopupContent(`
          <div class="ytm-liked-top-popup-inner is-done">
            <span class="ytm-liked-top-popup-text">${escapeHtml(errMsg)}</span>
          </div>
        `);
        setTimeout(closePopup, 2400);
      }
    };

    var triggerManualYtmLikedSongsImport = () => {
      if (!state.serverPort) return;
      let popup = document.getElementById('ytm-liked-top-popup');
      if (popup) {
        popup.remove();
      }
      ytmLikedPromptOpen = true;
      popup = document.createElement('div');
      popup.id = 'ytm-liked-top-popup';
      popup.className = 'ytm-liked-top-popup';
      document.body.appendChild(popup);
      const morphPopupContent = (innerHtml) => {
        const prevW = popup.offsetWidth;
        if (prevW > 0) popup.style.width = `${prevW}px`;
        popup.innerHTML = innerHtml;
        popup.style.width = 'auto';
        const nextW = popup.offsetWidth;
        if (prevW > 0 && nextW > 0 && prevW !== nextW) {
          popup.style.width = `${prevW}px`;
          void popup.offsetWidth;
          popup.style.width = `${nextW}px`;
          setTimeout(() => {
            if (popup.isConnected) popup.style.width = '';
          }, 240);
        } else {
          popup.style.width = '';
        }
      };
      const closePopup = () => {
        if (!popup.isConnected) return;
        popup.classList.add('is-leaving');
        setTimeout(() => {
          popup.remove();
          ytmLikedPromptOpen = false;
        }, 200);
      };
      runYtmLikedSongsImportInPopup(popup, morphPopupContent, closePopup, null);
    };

    var btnManualYtmLiked = document.getElementById('btn-import-ytm-liked');
    if (btnManualYtmLiked) {
      btnManualYtmLiked.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        triggerManualYtmLikedSongsImport();
      });
    }

    window.maybePromptYtmLikedSongsImport = maybePromptYtmLikedSongsImport;
    window.triggerManualYtmLikedSongsImport = triggerManualYtmLikedSongsImport;

    var syncYtAccountBadge = async () => {
      if (!state.serverPort) return;
      try {
        const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/youtube-account-info`).then(r => r.json()).catch(() => null);
        if (res && res.loggedIn) {
          const u = res.user || {};
          const badgeHtml = (u.name || u.avatar) ? `
            <span class="yt-auth-user-badge">
              ${u.avatar ? `<img class="yt-auth-avatar" src="${escapeHtml(u.avatar)}" alt="" onerror="this.style.display='none'">` : ''}
              <span class="yt-auth-user-text">
                <span class="yt-auth-user-name">${escapeHtml(u.name || 'YouTube')}</span>
                ${u.handle ? `<span class="yt-auth-user-handle">${escapeHtml(u.handle)}</span>` : ''}
              </span>
            </span>
          ` : escapeHtml(t('Connected to YouTube'));
          ['yt-playback-auth-status', 'adv-yt-auth-status', 'google-login-status'].forEach(id => {
            const node = document.getElementById(id);
            if (node) {
              node.innerHTML = badgeHtml;
              node.style.color = 'var(--md-sys-color-primary)';
            }
          });
          document.getElementById('btn-adv-yt-logout')?.classList.remove('hidden');
          document.getElementById('btn-google-logout')?.classList.remove('hidden');
          maybePromptYtmLikedSongsImport();
        }
      } catch (_) {}
    };
    setTimeout(syncYtAccountBadge, 600);
    var lastYtFocusSyncAt = 0;
    window.addEventListener('focus', () => {
      if (localStorage.getItem('riff_ytm_liked_prompt_handled') === '1') return;
      const now = Date.now();
      if (now - lastYtFocusSyncAt < 3000) return;
      lastYtFocusSyncAt = now;
      syncYtAccountBadge();
    });

    var handleBrowserCookieSync = async (btnEl) => {
      if (!state.serverPort) return;
      if (btnEl) btnEl.disabled = true;
      try {
        const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/yt-cookies-from-browser`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' }
        }).then(r => r.json());
        if (res && res.success) {
          await syncYtAccountBadge();
          showToast(`Connected YouTube account (${res.browser || 'browser'})`, 'success');
        } else {
          showToast((res && res.error) || 'Could not import YouTube cookies from browser', 'error');
        }
      } catch (err) {
        showToast('Failed to import browser cookies', 'error');
      } finally {
        if (btnEl) btnEl.disabled = false;
      }
    };

    ['btn-adv-yt-browser-sync', 'btn-google-browser-sync'].forEach(id => {
      const b = document.getElementById(id);
      if (b) b.addEventListener('click', () => handleBrowserCookieSync(b));
    });

     
    var currentTopChartTracks = [];
    var currentHomeCategoryType = null;

    var closeSpHomeCategory = () => {
      currentHomeCategoryType = null;
      const catEl = document.getElementById('sp-category-detail');
      const spHome = document.getElementById('sp-home');
      if (catEl) catEl.classList.add('hidden');
      if (spHome) spHome.classList.remove('hidden');
    };
    window.closeSpHomeCategory = closeSpHomeCategory;

    var openSpHomeCategory = (secId) => {
      const spHome = document.getElementById('sp-home');
      const discoverHome = document.getElementById('discover-home') || spHome?.parentElement;
      if (!spHome || !discoverHome) return;

      let catEl = document.getElementById('sp-category-detail');
      if (!catEl) {
        catEl = document.createElement('div');
        catEl.id = 'sp-category-detail';
        catEl.className = 'sp-category-detail hidden';
        catEl.innerHTML = `
          <div class="artist-category-header">
            <button type="button" class="btn-icon-pill btn-back-artist-cat" id="btn-back-sp-cat" data-tooltip="Back" aria-label="Back">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
            </button>
            <div class="artist-category-info">
              <h2 class="artist-category-title" id="sp-category-title"></h2>
              <span class="artist-category-sub" id="sp-category-sub"></span>
            </div>
          </div>
          <div class="artist-category-body">
            <div class="tracks-list" id="sp-cat-tracks-list"></div>
            <div class="sp-cat-cards-grid hidden" id="sp-cat-cards-grid"></div>
          </div>
        `;
        discoverHome.appendChild(catEl);
        catEl.querySelector('#btn-back-sp-cat')?.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          closeSpHomeCategory();
        });
      }

      currentHomeCategoryType = secId;
      spHome.classList.add('hidden');
      catEl.classList.remove('hidden');

      const titleEl = catEl.querySelector('#sp-category-title');
      const subEl = catEl.querySelector('#sp-category-sub');
      const tracksEl = catEl.querySelector('#sp-cat-tracks-list');
      const gridEl = catEl.querySelector('#sp-cat-cards-grid');

      if (secId === 'sp-quick-sec') {
        if (titleEl) titleEl.textContent = t('Jump back in') || 'Recently played';
        const recent = (state.history || []).filter(Boolean).slice(0, 50);
        if (subEl) subEl.textContent = `${recent.length} tracks`;
        if (gridEl) gridEl.classList.add('hidden');
        if (tracksEl) {
          tracksEl.classList.remove('hidden');
          renderTracks(tracksEl, recent, 'history');
        }
      } else if (secId === 'sp-trend-sec') {
        if (titleEl) titleEl.textContent = t('Trending now') || 'Trending now';
        const rawCurated = safeJson('riff_trending_cache_v3', null);
        const memTrend = window.HomeCache && window.HomeCache.get('home_trending_v3');
        const cached = (memTrend && Array.isArray(memTrend.tracks) ? memTrend.tracks : null) || (rawCurated && Array.isArray(rawCurated.tracks) ? rawCurated.tracks : null) || [];
        if (subEl) subEl.textContent = `${cached.length} tracks`;
        if (gridEl) gridEl.classList.add('hidden');
        if (tracksEl) {
          tracksEl.classList.remove('hidden');
          renderTracks(tracksEl, cached, 'search');
        }
      } else if (secId === 'sp-chart-sec') {
        if (titleEl) titleEl.textContent = t('Top chart') || 'Top chart';
        if (subEl) subEl.textContent = `${currentTopChartTracks.length} tracks`;
        if (gridEl) gridEl.classList.add('hidden');
        if (tracksEl) {
          tracksEl.classList.remove('hidden');
          renderTracks(tracksEl, currentTopChartTracks, 'search');
        }
      } else if (secId === 'sp-made-sec') {
        if (titleEl) titleEl.textContent = t('Picked for you') || 'Picked for you';
        if (subEl) subEl.textContent = 'Picked for you & Daily Mixes';
        if (tracksEl) tracksEl.classList.add('hidden');
        if (gridEl) {
          gridEl.classList.remove('hidden');
          gridEl.innerHTML = '';
          const srcRow = document.getElementById('sp-made');
          if (srcRow) {
            Array.from(srcRow.children).forEach(card => {
              const clone = card.cloneNode(true);
              clone.addEventListener('click', () => card.click());
              gridEl.appendChild(clone);
            });
          }
        }
      } else if (secId === 'sp-artists-sec') {
        if (titleEl) titleEl.textContent = t('Favorite artists') || 'Favorite artists';
        const artists = getFavoriteArtistsList();
        if (subEl) subEl.textContent = `${artists.length} artists`;
        if (tracksEl) tracksEl.classList.add('hidden');
        if (gridEl) {
          gridEl.classList.remove('hidden');
          gridEl.innerHTML = '';
          artists.forEach(a => gridEl.appendChild(buildFavArtistCircleCard(a, false, 0, true)));
        }
      }

      const scrollParent = document.querySelector('.main-content');
      if (scrollParent) scrollParent.scrollTop = 0;
    };

    var upgradeSpRowCards = (row) => {
      if (!row || row.id === 'sp-chart') return;
      row.querySelectorAll('.sp-card').forEach((card, idx) => {
        card.style.setProperty('--elem-idx', String(idx));
        const badge = card.querySelector('.sp-trend-listeners');
        const subEl = card.querySelector('.sp-card-sub');
        if (badge && subEl && !subEl.classList.contains('sp-card-sub-split')) {
          const viewsTxt = badge.textContent.trim();
          const artistTxt = subEl.textContent.trim();
          subEl.classList.add('sp-card-sub-split');
          subEl.classList.remove('sp-fade');
          subEl.innerHTML = `
            <span class="sp-card-sub-artist">${escapeHtml(artistTxt)}</span>
            <span class="sp-card-sub-views"><svg viewBox="0 0 24 24" width="10" height="10" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg><span>${escapeHtml(viewsTxt)}</span></span>
          `;
          badge.remove();
        }
      });
    };

    var chartLoadToken = 0;
    var chartRetryCount = 0;
    var loadCountryChart = async (force = false) => {
      const row = document.getElementById('sp-chart');
      if (!row) return;
      row.className = 'sp-row hd-row sp-chart-row';
      const port = state.serverPort || 38472;
      const cacheKey = 'home_chart_riff_v1';
      const cached = !force && window.HomeCache && window.HomeCache.get(cacheKey, 6 * 3600 * 1000);
      if (cached && Array.isArray(cached) && cached.length > 0) {
        currentTopChartTracks = cached;
        row._lastHomeSig = '';
        renderTrendingCards(row, cached);
        return;
      }
      const myToken = ++chartLoadToken;
      if (row.children.length === 0 || force) {
        row._lastHomeSig = '';
        renderCarouselCardSkeleton(row, 10);
      }
      try {
        const res = await fetch(`http://127.0.0.1:${port}/api/top-chart${force ? '?force=1' : ''}`, {
          signal: AbortSignal.timeout(12000)
        }).then(r => r.json());
        if (myToken !== chartLoadToken) return;
        if (res && res.success && Array.isArray(res.tracks) && res.tracks.length > 0) {
          chartRetryCount = 0;
          currentTopChartTracks = res.tracks;
          if (window.HomeCache) window.HomeCache.set(cacheKey, res.tracks);
          row._lastHomeSig = '';
          renderTrendingCards(row, res.tracks);
          if (currentHomeCategoryType === 'sp-chart-sec') {
            openSpHomeCategory('sp-chart-sec');
          }
          return;
        }
        throw new Error('Empty chart');
      } catch (_) {
        if (myToken !== chartLoadToken) return;
        if (chartRetryCount < 3) {
          chartRetryCount++;
          setTimeout(() => loadCountryChart(false), 1500);
          return;
        }
        row.innerHTML = '<div class="my-wave-retry-container" style="display:flex;align-items:center;gap:10px;padding:16px 4px;color:var(--md-sys-color-on-surface-variant);font-size:13px;"><span>Could not load chart</span><button type="button" class="btn-outline-pill" id="btn-retry-top-chart" style="height:30px;padding:0 12px;font-size:12px;">Retry</button></div>';
        row.querySelector('#btn-retry-top-chart')?.addEventListener('click', () => {
          chartRetryCount = 0;
          loadCountryChart(true);
        });
      }
    };

    var COMM_TTL_MS = 6 * 60 * 60 * 1000;
    var COMM_RECENT_IDS_KEY = 'riff_comm_recent_ids';
    var COMM_RECENT_MAX = 60;
    var SIM_RECENT_SEEDS_KEY = 'riff_similar_recent_seeds';
    var SIM_RECENT_MAX = 15;
    var commLoadToken = 0;

    var getLocalDayKey = () => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };

    var hashStr32 = (str) => {
      let h = 2166136261 >>> 0;
      const s = String(str || '');
      for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
      }
      return h >>> 0;
    };

    var readRecentCommIds = () => {
      const arr = safeArray(COMM_RECENT_IDS_KEY);
      return arr.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim().toLowerCase()).slice(-COMM_RECENT_MAX);
    };

    var recordRecentCommIds = (playlists) => {
      if (!Array.isArray(playlists) || playlists.length === 0) return;
      const cur = readRecentCommIds();
      const set = new Set(cur);
      const next = cur.slice();
      for (const pl of playlists) {
        const id = String((pl && (pl.playlistId || pl.browseId)) || '').trim().toLowerCase();
        if (!id) continue;
        if (set.has(id)) {
          const idx = next.indexOf(id);
          if (idx !== -1) next.splice(idx, 1);
        } else {
          set.add(id);
        }
        next.push(id);
      }
      try {
        localStorage.setItem(COMM_RECENT_IDS_KEY, JSON.stringify(next.slice(-COMM_RECENT_MAX)));
      } catch (_) {}
    };

    var readRecentSimSeeds = () => {
      const arr = safeArray(SIM_RECENT_SEEDS_KEY);
      return arr.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim().toLowerCase()).slice(-SIM_RECENT_MAX);
    };

    var recordRecentSimSeed = (seedKey, maxCap = SIM_RECENT_MAX) => {
      const clean = String(seedKey || '').trim().toLowerCase();
      if (!clean) return;
      const cur = readRecentSimSeeds().filter(x => x !== clean);
      cur.push(clean);
      try {
        localStorage.setItem(SIM_RECENT_SEEDS_KEY, JSON.stringify(cur.slice(-Math.max(1, maxCap))));
      } catch (_) {}
    };

    var formatCommViewsOnly = (pl) => {
      const num = parseCommViewsCount(pl && (pl.viewCount || pl.views));
      if (num > 0) {
        let compact = String(num);
        try {
          compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: num >= 1e6 ? 1 : 0 }).format(num);
        } catch (_) {
          if (num >= 1e6) compact = (num / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
          else if (num >= 1e3) compact = Math.round(num / 1e3) + 'K';
        }
        return `${compact} views`;
      }
      if (pl && typeof pl.views === 'string') {
        const cleaned = pl.views.split(/[•·]/)[0].trim();
        if (cleaned) return cleaned;
      }
      if (pl && Number(pl.trackCount) > 0) return `${Number(pl.trackCount)} tracks`;
      if (pl && pl.author && pl.author !== 'Community') return String(pl.author).trim();
      return 'Playlist';
    };

    var CLIENT_COLLISION_RE = /(?:\bo\.?s\.?t\.?\b|\boriginal\s+(?:game\s+|motion\s+picture\s+)?(?:soundtrack|score)\b|\bsoundtrack\b|\bgame\s+(?:music|theme|soundtrack|ost|audio|songs)\b|\bvideo\s*game\b|\bgameplay\b|\bboss\s+theme\b|\bbattle\s+theme\b|\bmenu\s+music\b|\bloading\s+screen\b|\bbgm\b|\bsfx\b|\bsound\s+effects?\b|\broulette\b|\bundertale\b|\bminecraft\b|\broblox\b|\bfnf\b|\bfnaf\b|\bgeometry\s+dash\b|\bterraria\b|\bgenshin\b|\bvalorant\b|\bfortnite\b|\bopening\s+theme\b|\bending\s+theme\b|\banime\s+(?:op|ed|opening|ending)\b|\bkaraoke\b|\b8[\s-]?bit\b|\bchiptune\b|\bringtone\b|\bpodcast\b|\baudiobook\b|\basmr\b|\bwhite\s+noise\b|\brain\s+sounds?\b|\btutorial\b|\breview\b|\breaction\b|\bwalkthrough\b|\bplaythrough\b|\bspeedrun\b|\btrailer\b|\bteaser\b|саундтрек|игров(?:ая|ой)\s+музык|меню\s+музык|босс\s+тем|из\s+игр[ы]?)/i;
    var CLIENT_EDIT_NOISE_RE = /(?:\btik\s*tok\s*(?:slowed|sped|remix|hits|songs|edit)\b|\bslowed\s*(?:\+|&|and|n)?\s*reverb\b|\bsped\s*up\b|\bnightcore\b)/i;

    var isClientCommunityNoise = (pl, seedCorpus = '') => {
      if (!pl || !pl.title) return true;
      const text = `${pl.title || ''} ${pl.author || ''} ${pl.description || ''}`;
      const corpus = String(seedCorpus || '').toLowerCase();
      if (CLIENT_COLLISION_RE.test(text)) {
        const m = text.toLowerCase().match(CLIENT_COLLISION_RE);
        const term = m && m[0] ? m[0].trim() : '';
        if (!term || !corpus.includes(term)) return true;
      }
      if (CLIENT_EDIT_NOISE_RE.test(text) && !CLIENT_EDIT_NOISE_RE.test(corpus)) return true;
      return false;
    };

    var upgradeCommImgUrl = (raw, size) => {
      if (!raw || typeof raw !== 'string') return '';
      let u = raw.trim();
      if (!u) return '';
      if (u[0] === '/' && u[1] === '/') u = 'https:' + u;
      u = u.replace(/=w\d+-h\d+[^?&#]*/i, `=w${size}-h${size}-l90-rj`);
      u = u.replace(/=s\d+([^?&#]*)/i, `=s${size}$1`);
      if (/i\.ytimg\.com\/vi\/[^/]+\/(?:default|mqdefault|sddefault)\.jpg/i.test(u)) {
        u = u.replace(/\/(?:default|mqdefault|sddefault)\.jpg/i, '/hqdefault.jpg');
      }
      return u;
    };

    var parseCommViewsCount = (str) => {
      if (typeof str === 'number') return Number.isFinite(str) && str > 0 ? Math.round(str) : 0;
      if (!str) return 0;
      if (typeof window.parseListenerCount === 'function') return window.parseListenerCount(str);
      const s = String(str).replace(/[\u00a0\u202f\s]+/g, ' ').trim();
      if (!s) return 0;
      const m = s.match(/(?<![\d.,])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d{1,3}(?:\s\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)(?!\d)(?:\s*(k|m|b|t|тыс\.?|тис\.?|млн\.?|млрд\.?|трлн\.?|thousand|million|billion|trillion)(?![a-zа-яё]))?/i);
      if (!m) return 0;
      let numStr = m[1].trim();
      const suf = (m[2] || '').toLowerCase().replace(/\.$/, '');
      let mult = 1;
      if (suf === 'k' || suf === 'тыс' || suf === 'тис' || suf === 'thousand') mult = 1e3;
      else if (suf === 'm' || suf === 'млн' || suf === 'million') mult = 1e6;
      else if (suf === 'b' || suf === 'млрд' || suf === 'billion') mult = 1e9;
      else if (suf === 't' || suf === 'трлн' || suf === 'trillion') mult = 1e12;
      if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(numStr)) numStr = numStr.replace(/,/g, '');
      else if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(numStr)) numStr = numStr.replace(/\./g, '').replace(',', '.');
      else if (/^\d{1,3}(?:\s\d{3})+(?:[.,]\d+)?$/.test(numStr)) numStr = numStr.replace(/\s+/g, '').replace(',', '.');
      else numStr = numStr.replace(/\s+/g, '').replace(',', '.');
      const num = parseFloat(numStr);
      return Number.isFinite(num) && num > 0 ? Math.round(num * mult) : 0;
    };

    var getCommunityTastePayload = () => {
      const region = detectUserMusicRegion();
      const artistWeights = new Map();
      const artistDisplay = new Map();
      const artistTracks = new Map();
      const addArtist = (rawArtist, weight, rawTitle) => {
        if (!rawArtist || typeof rawArtist !== 'string') return;
        const primary = rawArtist
          .replace(/\s*-\s*Topic$/i, '')
          .replace(/\bVEVO$/i, '')
          .split(/[,;&\/×]|\s+(?:feat\.?|ft\.?|with|x)\s+/i)[0]
          .trim();
        if (!primary || primary.length < 2) return;
        const low = primary.toLowerCase();
        if (/^(?:unknown\s+artist|various\s+artists|unknown|community)$/i.test(low)) return;
        artistWeights.set(low, (artistWeights.get(low) || 0) + weight);
        if (!artistDisplay.has(low)) artistDisplay.set(low, primary);
        if (rawTitle && typeof rawTitle === 'string') {
          const cleanTitle = rawTitle.replace(/\s*[\(\[][^\)\]]*[\)\]]/g, '').trim();
          if (cleanTitle && cleanTitle.length >= 2 && cleanTitle.length <= 42) {
            if (!artistTracks.has(low)) artistTracks.set(low, []);
            const arr = artistTracks.get(low);
            if (!arr.includes(cleanTitle) && arr.length < 4) arr.push(cleanTitle);
          }
        }
      };

      const favs = Array.isArray(state.favorites) ? state.favorites : [];
      const hist = Array.isArray(state.history) ? state.history.slice(0, 80) : [];
      const pls = Array.isArray(state.playlists) ? state.playlists : [];
      const locals = Array.isArray(state.localTracks) ? state.localTracks.slice(0, 100) : [];

      favs.forEach(tr => tr && addArtist(tr.artist || tr.uploader, 3, tr.title));
      hist.forEach(tr => tr && addArtist(tr.artist || tr.uploader, 2, tr.title));
      let plTrackBudget = 160;
      for (const pl of pls) {
        if (!pl || !Array.isArray(pl.tracks)) continue;
        for (const tr of pl.tracks) {
          if (plTrackBudget-- <= 0) break;
          if (tr) addArtist(tr.artist || tr.uploader, 1.5, tr.title);
        }
        if (plTrackBudget <= 0) break;
      }
      locals.forEach(tr => tr && addArtist(tr.artist || tr.uploader, 1, tr.title));

      const allRanked = [...artistWeights.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 28)
        .map(([k]) => ({ key: k, name: artistDisplay.get(k), tracks: artistTracks.get(k) || [] }))
        .filter(x => x.name);

      const dayKey = getLocalDayKey();
      const dayShift = allRanked.length > 1 ? (hashStr32(dayKey) % allRanked.length) : 0;
      const picked = [];
      if (allRanked.length <= 8) {
        allRanked.forEach(x => picked.push(x));
      } else {
        const stride = Math.max(1, Math.floor(allRanked.length / 6));
        const usedIdx = new Set();
        for (let i = 0; i < 8 && picked.length < 8; i++) {
          let idx = (dayShift + i * stride) % allRanked.length;
          while (usedIdx.has(idx)) idx = (idx + 1) % allRanked.length;
          usedIdx.add(idx);
          picked.push(allRanked[idx]);
        }
      }

      const topArtists = picked.map(x => x.name);
      const seedPairs = picked
        .filter(x => x.tracks.length > 0)
        .map(x => ({
          artist: x.name,
          track: x.tracks[(hashStr32(dayKey + x.key)) % x.tracks.length]
        }));

      const vibeCorpus = [
        ...pls.map(p => (p && p.name) || ''),
        ...favs.slice(0, 40).map(tr => `${(tr && tr.title) || ''} ${(tr && tr.artist) || ''}`),
        ...hist.slice(0, 40).map(tr => `${(tr && tr.title) || ''} ${(tr && tr.artist) || ''}`)
      ].join(' ').toLowerCase();

      const vibeRules = [
        { re: /\b(?:phonk|фонк|drift\s*phonk|memphis)\b/i, tag: 'phonk' },
        { re: /\b(?:hyperpop|гиперпоп|glitchcore)\b/i, tag: 'hyperpop' },
        { re: /\b(?:post[\s-]?punk|пост[\s-]?панк|coldwave)\b/i, tag: 'post punk' },
        { re: /\b(?:breakcore|брейккор|dnb|drum\s*(?:and|&|n)\s*bass)\b/i, tag: 'breakcore dnb' },
        { re: /\b(?:shoegaze|шугейз|dream\s*pop)\b/i, tag: 'shoegaze' },
        { re: /\b(?:pluggnb|rage\s*rap|opium|underground\s*rap)\b/i, tag: 'underground rap' },
        { re: /\b(?:metal|метал|nu\s*metal|metalcore|deathcore)\b/i, tag: 'metal' },
        { re: /\b(?:rock|рок|alt\s*rock|grunge|punk|панк)\b/i, tag: 'alt rock' },
        { re: /\b(?:indie|инди)\b/i, tag: 'indie' },
        { re: /\b(?:techno|техно|house|хаус|electronic|edm|rave)\b/i, tag: 'electronic' },
        { re: /\b(?:synthwave|retrowave|darkwave)\b/i, tag: 'synthwave' },
        { re: /\b(?:drill|дрилл|grime|trap|трэп)\b/i, tag: 'trap' },
        { re: /\b(?:r&b|rnb|soul)\b/i, tag: 'alt r&b' },
        { re: /\b(?:jazz|джаз)\b/i, tag: 'jazz' },
        { re: /\b(?:рэп|русский\s*рэп|хип[\s-]?хоп)\b/i, tag: 'русский рэп' }
      ];

      const vibes = [];
      for (const rule of vibeRules) {
        if (rule.re.test(vibeCorpus) && !vibes.includes(rule.tag)) {
          vibes.push(rule.tag);
          if (vibes.length >= 3) break;
        }
      }

      const tasteKey = [
        dayKey,
        region,
        ...topArtists.map(a => a.toLowerCase()),
        ...vibes.map(v => v.toLowerCase())
      ].join('|');

      const seedCorpus = [
        ...topArtists,
        ...vibes,
        ...seedPairs.map(p => p.track)
      ].join(' ');

      return { artists: topArtists, seedPairs, vibes, region, dayKey, tasteKey, seedCorpus };
    };

    var HD_CACHE_KEY = 'riff_home_discovery_cache_v3';
    var HD_REQ_TIMEOUT_MS = 12000;
    var HD_TTL_MS = 6 * 3600 * 1000;
    var HD_FRESH_DROPS_TTL_MS = 2 * 3600 * 1000;
    var HD_PLAY_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke-width="1.5" class="solar solar-play-bold"><path d="M20.4086 9.35258C22.5305 10.5065 22.5305 13.4935 20.4086 14.6474L7.59662 21.6145C5.53435 22.736 3 21.2763 3 18.9671L3 5.0329C3 2.72368 5.53435 1.26402 7.59661 2.38548L20.4086 9.35258Z" fill="currentColor"/></svg>';
    var HD_PAUSE_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke-width="1.5" class="solar solar-pause-bold"><path d="M2 6C2 4.11438 2 3.17157 2.58579 2.58579C3.17157 2 4.11438 2 6 2C7.88562 2 8.82843 2 9.41421 2.58579C10 3.17157 10 4.11438 10 6V18C10 19.8856 10 20.8284 9.41421 21.4142C8.82843 22 7.88562 22 6 22C4.11438 22 3.17157 22 2.58579 21.4142C2 20.8284 2 19.8856 2 18V6Z" fill="currentColor"/><path d="M14 6C14 4.11438 14 3.17157 14.5858 2.58579C15.1716 2 16.1144 2 18 2C19.8856 2 20.8284 2 21.4142 2.58579C22 3.17157 22 4.11438 22 6V18C22 19.8856 22 20.8284 21.4142 21.4142C20.8284 22 19.8856 22 18 22C16.1144 22 15.1716 22 14.5858 21.4142C14 20.8284 14 19.8856 14 18V6Z" fill="currentColor"/></svg>';
    var HD_ADD_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12.75 6C12.75 5.58579 12.4142 5.25 12 5.25C11.5858 5.25 11.25 5.58579 11.25 6V11.25H6C5.58579 11.25 5.25 11.5858 5.25 12C5.25 12.4142 5.58579 12.75 6 12.75H11.25V18C11.25 18.4142 11.5858 18.75 12 18.75C12.4142 18.75 12.75 18.4142 12.75 18V12.75H18C18.4142 12.75 18.75 12.4142 18.75 12C18.75 11.5858 18.4142 11.25 18 11.25H12.75V6Z"/></svg>';

    var hdFetchJson = (url, options = {}, timeoutMs = HD_REQ_TIMEOUT_MS) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      return fetch(url, Object.assign({}, options, { signal: ctrl.signal }))
        .then(r => r.json())
        .finally(() => clearTimeout(timer));
    };

    var _lastHdPlayingTrackKey = '';
    var syncHdTrackCardPlayButtons = () => {
      if (typeof syncHomeCompactPlayingState === 'function') {
        syncHomeCompactPlayingState();
      }
      const container = document.getElementById('sp-something-new');
      if (!container) return;
      const curTrack = state.currentTrack;
      const curKey = curTrack ? ((typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(curTrack) : '') || curTrack.id || '') : '';
      const activePlaying = Boolean(state.isPlaying && !isPauseFading);
      const applyBtnState = (btn, showPause) => {
        if (!btn) return;
        btn.classList.toggle('is-playing', showPause);
        btn.innerHTML = showPause ? HD_PAUSE_ICON : HD_PLAY_ICON;
        const lbl = showPause ? (typeof t === 'function' ? t('Pause') : 'Pause') : (typeof t === 'function' ? t('Play') : 'Play');
        btn.setAttribute('data-tooltip', lbl);
        btn.setAttribute('aria-label', lbl);
      };
      if (_lastHdPlayingTrackKey && _lastHdPlayingTrackKey !== curKey) {
        const escPrev = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(_lastHdPlayingTrackKey) : _lastHdPlayingTrackKey.replace(/"/g, '\\"');
        container.querySelectorAll(`.hd-play-btn[data-track-key="${escPrev}"]`).forEach(btn => applyBtnState(btn, false));
      } else if (!curKey) {
        container.querySelectorAll('.hd-play-btn.is-playing').forEach(btn => applyBtnState(btn, false));
      }
      if (curKey) {
        const escCur = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(curKey) : curKey.replace(/"/g, '\\"');
        container.querySelectorAll(`.hd-play-btn[data-track-key="${escCur}"]`).forEach(btn => applyBtnState(btn, activePlaying));
      }
      _lastHdPlayingTrackKey = curKey;
    };
    window.syncHdTrackCardPlayButtons = syncHdTrackCardPlayButtons;

    var updateDiscoveryRowArrows = (rowId, prevId, nextId) => {
      const row = document.getElementById(rowId);
      const prevBtn = document.getElementById(prevId);
      const nextBtn = document.getElementById(nextId);
      if (!row || !prevBtn || !nextBtn) return;
      const maxScroll = Math.max(0, row.scrollWidth - row.clientWidth);
      prevBtn.disabled = row.scrollLeft <= 2;
      nextBtn.disabled = maxScroll <= 2 || row.scrollLeft >= maxScroll - 2;
    };

    var updateCommunityArrows = () => {
      updateDiscoveryRowArrows('sp-chart', 'btn-chart-prev', 'btn-chart-next');
      updateDiscoveryRowArrows('sp-community', 'btn-comm-prev', 'btn-comm-next');
      updateDiscoveryRowArrows('sp-something-new', 'btn-snew-prev', 'btn-snew-next');
      updateDiscoveryRowArrows('sp-similar-artists', 'btn-simart-prev', 'btn-simart-next');
      const spHome = document.getElementById('sp-home');
      if (spHome) {
        spHome.querySelectorAll('.sp-row, .hd-row, .comm-row, .sp-chart-row, .sp-fresh-row, .fav-artists-row').forEach(r => updateRowFade(r));
      }
    };

    var bindDiscoveryRowControls = (rowId, prevId, nextId) => {
      const row = document.getElementById(rowId);
      const prevBtn = document.getElementById(prevId);
      const nextBtn = document.getElementById(nextId);
      if (!row || !prevBtn || !nextBtn || row._hdArrowsBound) return;
      row._hdArrowsBound = true;
      prevBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const step = Math.max(340, Math.round(row.clientWidth * 0.78));
        row.scrollBy({ left: -step, behavior: 'smooth' });
      });
      nextBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const step = Math.max(340, Math.round(row.clientWidth * 0.78));
        row.scrollBy({ left: step, behavior: 'smooth' });
      });
      row.addEventListener('scroll', () => updateDiscoveryRowArrows(rowId, prevId, nextId), { passive: true });
    };

    var readHomeDiscoveryCache = () => {
      const raw = safeJson(HD_CACHE_KEY, null);
      if (!raw || typeof raw !== 'object') return null;
      return {
        timestamp: Number(raw.timestamp) || 0,
        dayKey: typeof raw.dayKey === 'string' ? raw.dayKey : '',
        somethingNewTs: Number(raw.somethingNewTs) || 0,
        seedSignature: typeof raw.seedSignature === 'string' ? raw.seedSignature : '',
        seedArtist: typeof raw.seedArtist === 'string' ? raw.seedArtist : '',
        communityMade: Array.isArray(raw.communityMade) ? raw.communityMade : [],
        similarArtists: Array.isArray(raw.similarArtists) ? raw.similarArtists : [],
        somethingNew: Array.isArray(raw.somethingNew) ? raw.somethingNew : []
      };
    };

    var writeHomeDiscoveryCache = (data) => {
      const payload = {
        timestamp: Number(data.timestamp) || Date.now(),
        dayKey: typeof data.dayKey === 'string' && data.dayKey ? data.dayKey : getLocalDayKey(),
        somethingNewTs: Number(data.somethingNewTs) || Number(data.timestamp) || Date.now(),
        seedSignature: typeof data.seedSignature === 'string' ? data.seedSignature : '',
        seedArtist: typeof data.seedArtist === 'string' ? data.seedArtist : '',
        communityMade: Array.isArray(data.communityMade) ? data.communityMade : [],
        similarArtists: Array.isArray(data.similarArtists) ? data.similarArtists : [],
        somethingNew: Array.isArray(data.somethingNew) ? data.somethingNew : []
      };
      state.homeDiscovery = payload;
      try {
        localStorage.setItem(HD_CACHE_KEY, JSON.stringify(payload));
      } catch (_) {}
      return payload;
    };

    var isHomeDiscoveryCacheFresh = (cached, expectedSig = '') => {
      if (!cached || !cached.timestamp) return false;
      if (cached.dayKey !== getLocalDayKey()) return false;
      if (expectedSig && cached.seedSignature !== expectedSig) return false;
      if (Date.now() - cached.timestamp >= HD_TTL_MS) return false;
      return cached.communityMade.length > 0 && cached.similarArtists.length > 0;
    };

    var hdNormText = (str) => String(str || '')
      .toLowerCase()
      .replace(/\s*[\(\[][^\)\]]*[\)\]]/g, '')
      .replace(/[^\p{L}\p{N}\s]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();

    var hdCleanPrimaryArtist = (raw) => {
      if (!raw || typeof raw !== 'string') return '';
      const cleaned = raw
        .replace(/\s*-\s*Topic$/i, '')
        .replace(/\bVEVO$/i, '')
        .split(/[,;&\/×]|\s+(?:feat\.?|ft\.?|featuring|with|x)\s+/i)[0]
        .trim();
      if (!cleaned || cleaned.length < 2) return '';
      if (/^(?:unknown\s+artist|various\s+artists|unknown|community|topic)$/i.test(cleaned.toLowerCase())) return '';
      return cleaned;
    };

    var hdBuildKnownTrackSets = () => {
      const ids = new Set();
      const keys = new Set();
      const register = (tr) => {
        if (!tr) return;
        const cid = typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(tr) : '';
        if (cid) ids.add(String(cid).toLowerCase());
        if (tr.id) ids.add(String(tr.id).toLowerCase());
        const a = hdNormText(hdCleanPrimaryArtist(tr.artist || tr.uploader || ''));
        const tt = hdNormText(tr.title || '');
        if (a && tt) keys.add(a + '::' + tt);
        else if (tt) keys.add(tt);
      };
      (Array.isArray(state.favorites) ? state.favorites : []).forEach(register);
      (Array.isArray(state.localTracks) ? state.localTracks : []).forEach(register);
      (Array.isArray(state.playlists) ? state.playlists : []).forEach((pl) => {
        if (pl && Array.isArray(pl.tracks)) pl.tracks.forEach(register);
      });
      return { ids, keys };
    };

    var hdCompactTrack = (tr) => {
      const thumb = (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(tr) : '') || tr.thumbnail || tr.cover || '';
      return {
        id: tr.id || '',
        title: tr.title || '',
        artist: tr.artist || tr.uploader || 'Unknown artist',
        album: tr.album || '',
        duration: tr.duration || 0,
        thumbnail: thumb,
        url: tr.url || '',
        platform: tr.platform || 'ytmusic',
        isExplicit: Boolean(tr.isExplicit),
        searchQuery: tr.searchQuery || ''
      };
    };

    var hdShuffleArray = (items) => {
      const arr = Array.isArray(items) ? items.slice() : [];
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = arr[i];
        arr[i] = arr[j];
        arr[j] = tmp;
      }
      return arr;
    };

    var renderCommunityCards = (row, playlists) => {
      const sec = document.getElementById('sp-community-sec');
      if (!row || !sec) return;
      const list = Array.isArray(playlists) ? playlists.filter(p => p && p.title && (p.browseId || p.playlistId)).slice() : [];
      if (list.length === 0) {
        sec.hidden = true;
        sec.style.display = 'none';
        row.innerHTML = '';
        row._lastHomeSig = '';
        return;
      }
      sec.hidden = false;
      sec.style.display = '';
      const sig = list.map(p => p.playlistId || p.browseId).join(',');
      if (row._lastHomeSig === sig && row.children.length > 0) {
        updateDiscoveryRowArrows('sp-community', 'btn-comm-prev', 'btn-comm-next');
        return;
      }
      row._lastHomeSig = sig;
      row.innerHTML = '';
      const frag = document.createDocumentFragment();
      list.forEach((pl, idx) => {
        const card = document.createElement('div');
        card.className = 'hd-card comm-card';
        card.setAttribute('role', 'button');
        card.setAttribute('tabindex', '0');
        card.style.setProperty('--elem-idx', String(idx));

        const coverWrap = document.createElement('div');
        coverWrap.className = 'hd-card-cover dm-cover-wrap comm-halftone-wrap';

        const htImg = document.createElement('img');
        htImg.className = 'mix-halftone-img';
        htImg.alt = '';
        htImg.decoding = 'async';
        htImg.setAttribute('aria-hidden', 'true');
        coverWrap.appendChild(htImg);

        let activeHalftoneUrls = [];
        let activeHalftoneSingle = true;
        const isPlaceholderCover = (u) => !u || /default_playlist|no_thumbnail|empty_playlist|playlist_placeholder|s\.ytimg\.com\/yts\/img/i.test(String(u));
        const renderFourTrackGrid = async () => {
          let thumbs4 = Array.isArray(pl.trackThumbnails) ? pl.trackThumbnails.filter(Boolean).slice(0, 4) : [];
          if (thumbs4.length < 4 && Array.isArray(pl.tracks) && pl.tracks.length > 0) {
            thumbs4 = pl.tracks.map(t => t && (t.thumbnail || t.cover)).filter(Boolean).slice(0, 4);
          }
          if (thumbs4.length < 4 && (pl.browseId || pl.playlistId) && state.serverPort) {
            try {
              const resp = typeof window.prefetchCommunityPlaylistTracks === 'function'
                ? await window.prefetchCommunityPlaylistTracks(pl)
                : await fetch(`http://127.0.0.1:${state.serverPort}/api/community-playlist-tracks?id=${encodeURIComponent(pl.browseId || pl.playlistId)}`).then(r => r.json()).catch(() => null);
              if (resp && Array.isArray(resp.tracks) && resp.tracks.length > 0) {
                const seenT = new Set();
                const collected = [];
                for (const tr of resp.tracks) {
                  const tu = upgradeCommImgUrl((tr && (tr.thumbnail || tr.cover)) || '', 300);
                  if (tu && !seenT.has(tu)) {
                    seenT.add(tu);
                    collected.push(tu);
                    if (collected.length >= 4) break;
                  }
                }
                if (collected.length > 0) {
                  while (collected.length < 4) collected.push(collected[collected.length % collected.length]);
                  thumbs4 = collected.slice(0, 4);
                  pl.trackThumbnails = thumbs4;
                }
              }
            } catch (_) {}
          }
          coverWrap.querySelectorAll('.hd-card-img, .comm-cover-grid, .cover-placeholder').forEach(n => n.remove());
          if (thumbs4.length >= 4) {
            activeHalftoneUrls = thumbs4.slice(0, 4);
            activeHalftoneSingle = false;
            const grid = document.createElement('div');
            grid.className = 'comm-cover-grid';
            thumbs4.slice(0, 4).forEach(u => {
              const gImg = document.createElement('img');
              gImg.src = u;
              gImg.alt = '';
              gImg.loading = 'lazy';
              gImg.decoding = 'async';
              grid.appendChild(gImg);
            });
            coverWrap.insertBefore(grid, coverWrap.firstChild);
            if (typeof window.applyMixHalftone === 'function') {
              window.applyMixHalftone(coverWrap, activeHalftoneUrls, { single: false });
            }
          } else {
            showCoverPlaceholder(coverWrap);
          }
        };

        const lastThumb = Array.isArray(pl.thumbnails) && pl.thumbnails.length > 0 ? pl.thumbnails[pl.thumbnails.length - 1] : '';
        const coverSrc = upgradeCommImgUrl(pl.thumbnail || lastThumb || '', 544);
        if (!isPlaceholderCover(coverSrc) && !(Array.isArray(pl.trackThumbnails) && pl.trackThumbnails.length >= 4 && !pl.thumbnail)) {
          activeHalftoneUrls = [coverSrc];
          activeHalftoneSingle = true;
          const img = document.createElement('img');
          img.className = 'hd-card-img';
          img.alt = pl.title || '';
          img.loading = 'lazy';
          img.decoding = 'async';
          img.src = coverSrc;
          img.addEventListener('error', () => {
            img.remove();
            renderFourTrackGrid();
          });
          coverWrap.insertBefore(img, htImg);
          if (typeof window.applyMixHalftone === 'function') {
            window.applyMixHalftone(coverWrap, activeHalftoneUrls, { single: true });
          }
        } else {
          renderFourTrackGrid();
        }

        const titleEl = document.createElement('div');
        titleEl.className = 'hd-card-title';
        titleEl.textContent = pl.title || 'Community Playlist';
        titleEl.setAttribute('data-tooltip', pl.title || '');

        const subText = formatCommViewsOnly(pl);
        const subEl = document.createElement('div');
        subEl.className = 'hd-card-sub';
        subEl.textContent = subText;
        subEl.setAttribute('data-tooltip', subText);

        card.appendChild(coverWrap);
        card.appendChild(titleEl);
        card.appendChild(subEl);

        if (typeof window.attachCardTextHoverScroll === 'function') {
          window.attachCardTextHoverScroll(card, [titleEl]);
        }

        const avatarSrc = upgradeCommImgUrl(pl.authorAvatar || '', 120);
        const openAction = () => {
          if (typeof openCommunityPlaylist === 'function') {
            openCommunityPlaylist(Object.assign({}, pl, {
              thumbnail: coverSrc,
              authorAvatar: avatarSrc,
              halftoneUrls: activeHalftoneUrls.slice(),
              halftoneSingle: activeHalftoneSingle
            }));
          }
        };
        const triggerPrefetch = () => {
          if (typeof window.prefetchCommunityPlaylistTracks === 'function') {
            window.prefetchCommunityPlaylistTracks(pl);
          }
        };
        card.addEventListener('pointerenter', triggerPrefetch, { passive: true });
        card.addEventListener('focus', triggerPrefetch, { passive: true });
        card.addEventListener('click', openAction);
        card.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            openAction();
          }
        });
        frag.appendChild(card);
      });
      row.appendChild(frag);
      bindHorizontalWheel(row);
      const prefetchQueue = list.slice(0, 6);
      if (prefetchQueue.length > 0 && typeof window.prefetchCommunityPlaylistTracks === 'function') {
        const curSig = sig;
        setTimeout(() => {
          if (row._lastHomeSig !== curSig) return;
          let qi = 0;
          const runWorker = async () => {
            while (qi < prefetchQueue.length && row._lastHomeSig === curSig) {
              const item = prefetchQueue[qi++];
              try {
                await window.prefetchCommunityPlaylistTracks(item);
              } catch (_) {}
            }
          };
          runWorker();
          if (prefetchQueue.length > 1) runWorker();
        }, 250);
      }
      requestAnimationFrame(() => {
        updateDiscoveryRowArrows('sp-community', 'btn-comm-prev', 'btn-comm-next');
        updateRowFade(row);
        refreshOverflowFades(row);
      });
    };

    var renderSimilarArtistsShelf = (seedArtist, artists) => {
      const sec = document.getElementById('sp-similar-artists-sec');
      const row = document.getElementById('sp-similar-artists');
      const titleNode = document.getElementById('sp-similar-artists-title');
      if (!sec || !row) return;
      const seenNames = new Set();
      const seenIds = new Set();
      const seedNorm = hdNormText(hdCleanPrimaryArtist(seedArtist || '')).replace(/\s+/g, '');
      const list = (Array.isArray(artists) ? artists : []).filter(a => {
        if (!a || !a.name) return false;
        if (typeof isArtistBlocked === 'function' && isArtistBlocked(a.name)) return false;
        const nKey = hdNormText(hdCleanPrimaryArtist(a.name)).replace(/\s+/g, '');
        if (!nKey || (seedNorm && nKey === seedNorm) || seenNames.has(nKey)) return false;
        const aId = String(a.id || a.browseId || a.channelId || '').trim().toLowerCase();
        if (aId && seenIds.has(aId)) return false;
        seenNames.add(nKey);
        if (aId) seenIds.add(aId);
        return true;
      });
      if (list.length === 0) {
        sec.hidden = true;
        row.innerHTML = '';
        row._lastHomeSig = '';
        return;
      }
      if (titleNode) {
        const prefix = typeof t === 'function' ? t('Similar to') : 'Similar to';
        titleNode.textContent = seedArtist ? `${prefix} ${seedArtist}` : (typeof t === 'function' ? t('Similar artists') : 'Similar artists');
      }
      sec.hidden = false;
      const sig = (seedArtist || '') + '|' + list.map(a => a.name).join(',');
      if (row._lastHomeSig === sig && row.children.length > 0) {
        updateDiscoveryRowArrows('sp-similar-artists', 'btn-simart-prev', 'btn-simart-next');
        return;
      }
      row._lastHomeSig = sig;
      row.innerHTML = '';
      const frag = document.createDocumentFragment();
      list.forEach((artistObj, idx) => {
        const card = document.createElement('div');
        card.className = 'hd-artist-card';
        card.setAttribute('role', 'button');
        card.setAttribute('tabindex', '0');
        card.style.setProperty('--elem-idx', String(idx));

        const avatarWrap = document.createElement('div');
        avatarWrap.className = 'hd-artist-avatar-wrap';
        const avatarSrc = upgradeCommImgUrl(artistObj.avatar || '', 300);
        if (avatarSrc) {
          const img = document.createElement('img');
          img.className = 'hd-artist-avatar';
          img.alt = artistObj.name;
          img.loading = 'lazy';
          img.decoding = 'async';
          img.src = avatarSrc;
          img.addEventListener('error', () => {
            img.remove();
            showCoverPlaceholder(avatarWrap);
          });
          avatarWrap.appendChild(img);
        } else {
          showCoverPlaceholder(avatarWrap);
        }

        const nameEl = document.createElement('div');
        nameEl.className = 'hd-artist-name';
        nameEl.textContent = artistObj.name;
        nameEl.setAttribute('data-tooltip', artistObj.name);

        const subEl = document.createElement('div');
        subEl.className = 'hd-artist-sub';
        if (artistObj.fans && Number(artistObj.fans) > 0 && typeof formatCount === 'function') {
          subEl.textContent = `${formatCount(artistObj.fans)} ${typeof t === 'function' ? t('listeners') : 'listeners'}`;
        } else {
          subEl.textContent = typeof t === 'function' ? t('Artist') : 'Artist';
        }

        card.appendChild(avatarWrap);
        card.appendChild(nameEl);
        card.appendChild(subEl);

        const openAction = () => {
          if (typeof openArtistProfile === 'function') {
            openArtistProfile(artistObj.name);
          }
        };
        card.addEventListener('click', openAction);
        card.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            openAction();
          }
        });
        frag.appendChild(card);
      });
      row.appendChild(frag);
      bindHorizontalWheel(row);
      requestAnimationFrame(() => {
        updateDiscoveryRowArrows('sp-similar-artists', 'btn-simart-prev', 'btn-simart-next');
        updateRowFade(row);
      });
    };

    var renderSomethingNewShelf = (tracks) => {
      const sec = document.getElementById('sp-something-new-sec');
      const row = document.getElementById('sp-something-new');
      if (!sec || !row) return;
      const list = (Array.isArray(tracks) ? tracks : []).filter(tr => {
        if (!isPlayableHomeTrack(tr)) return false;
        if (typeof isTrackBlocked === 'function' && isTrackBlocked(tr)) return false;
        if (typeof isArtistBlocked === 'function' && isArtistBlocked(tr.artist)) return false;
        if (typeof isTrackFailedOrUnavailable === 'function' && isTrackFailedOrUnavailable(tr)) return false;
        return Boolean((typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(tr) : '') || tr.thumbnail || tr.cover);
      }).slice(0, 16);
      if (list.length === 0) {
        sec.hidden = true;
        sec.style.display = 'none';
        row.innerHTML = '';
        row._lastHomeSig = '';
        return;
      }
      sec.hidden = false;
      sec.style.display = '';
      row.className = 'sp-row hd-row sp-fresh-row';
      const sig = 'fresh|' + list.map(tr => (tr.id || (tr.artist + ':' + tr.title)) + ':' + (tr.duration || 0)).join(',');
      if (row._lastHomeSig === sig && row.children.length > 0) {
        updateDiscoveryRowArrows('sp-something-new', 'btn-snew-prev', 'btn-snew-next');
        updateRowFade(row);
        return;
      }
      row._lastHomeSig = sig;
      row.innerHTML = '';
      const frag = document.createDocumentFragment();
      list.forEach((tr, idx) => {
        const card = spCard({
          cover: (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(tr) : '') || tr.thumbnail || tr.cover || '',
          title: tr.title || 'Untitled',
          sub: tr.artist || tr.uploader || 'Unknown artist',
          isExplicit: typeof isTrackExplicit === 'function' && isTrackExplicit(tr),
          onClick: () => {
            if (state.currentTrack && typeof isSameTrack === 'function' && isSameTrack(state.currentTrack, tr)) {
              if (typeof togglePlayPause === 'function') togglePlayPause();
              return;
            }
            if (typeof playTrack === 'function') {
              state.isRadioQueue = false;
              playTrack(tr, list.slice(), idx, 'discover');
            }
          }
        });
        frag.appendChild(card);
      });
      row.appendChild(frag);
      bindHorizontalWheel(row);
      requestAnimationFrame(() => {
        updateDiscoveryRowArrows('sp-something-new', 'btn-snew-prev', 'btn-snew-next');
        updateRowFade(row);
        refreshOverflowFades(row);
      });
    };

    var fetchCommunityMadeList = async (taste, force) => {
      const port = state.serverPort || 38472;
      let pageRot = 0;
      try {
        pageRot = (parseInt(localStorage.getItem('riff_comm_page_rot') || '0', 10) + 1) % 8;
        localStorage.setItem('riff_comm_page_rot', String(pageRot));
      } catch (_) {}
      const rotSlice = (arr, step) => {
        if (!Array.isArray(arr) || arr.length <= 1) return Array.isArray(arr) ? arr.slice() : [];
        const off = step % arr.length;
        return arr.slice(off).concat(arr.slice(0, off));
      };
      const rotArtists = rotSlice(taste.artists, pageRot);
      const rotVibes = rotSlice(taste.vibes, pageRot);
      const recentIds = readRecentCommIds();
      const qs = new URLSearchParams();
      if (rotArtists.length > 0) qs.set('artists', rotArtists.join(','));
      if (rotVibes.length > 0) qs.set('vibes', rotVibes.join(','));
      if (Array.isArray(taste.seedPairs) && taste.seedPairs.length > 0) {
        qs.set('pairs', JSON.stringify(taste.seedPairs.slice(0, 8)));
      }
      if (recentIds.length > 0) qs.set('exclude', recentIds.join(','));
      if (taste.region) qs.set('region', taste.region);
      qs.set('page', String(pageRot));
      if (force) qs.set('refresh', '1');

      const seedPairs = Array.isArray(taste.seedPairs) ? taste.seedPairs : [];
      const fallbackMods = ['playlist', 'mix playlist', 'essentials', 'songs playlist'];
      let fallbackQ = '';
      if (rotArtists.length > 0) {
        const art = rotArtists[pageRot % rotArtists.length];
        fallbackQ = `${art} ${fallbackMods[pageRot % fallbackMods.length]}`;
      } else if (seedPairs.length > 0) {
        const pair = seedPairs[pageRot % seedPairs.length];
        fallbackQ = `${pair.artist} ${fallbackMods[pageRot % fallbackMods.length]}`;
      } else if (rotVibes.length > 0) {
        fallbackQ = `${rotVibes[0]} ${fallbackMods[pageRot % fallbackMods.length]}`;
      }
      const fallbackOffset = (pageRot % 3) * 6;
      const reqs = [
        hdFetchJson(`http://127.0.0.1:${port}/api/community-playlists?${qs.toString()}`, {}, HD_REQ_TIMEOUT_MS),
        fallbackQ
          ? hdFetchJson(`http://127.0.0.1:${port}/api/search?q=${encodeURIComponent(fallbackQ)}&platform=ytmusic&limit=14&offset=${fallbackOffset}`, {}, HD_REQ_TIMEOUT_MS)
          : Promise.resolve(null)
      ];
      const [commRes, fallbackRes] = await Promise.allSettled(reqs);
      const combined = [];
      const seenKeys = new Set();
      const authorCounts = new Map();
      const recentSet = new Set(recentIds);
      const seedCorpus = taste.seedCorpus || [...rotArtists, ...rotVibes].join(' ');
      const pushList = (arr, isFallback) => {
        if (!Array.isArray(arr)) return;
        for (const p of arr) {
          if (!p || !p.title || (!p.browseId && !p.playlistId)) continue;
          if (isFallback && isClientCommunityNoise(p, seedCorpus)) continue;
          const k = String(p.playlistId || p.browseId).toLowerCase();
          if (seenKeys.has(k)) continue;
          const authorLow = String(p.author || '').trim().toLowerCase();
          if (authorLow && authorLow !== 'community' && authorLow !== 'unknown') {
            const cnt = authorCounts.get(authorLow) || 0;
            if (cnt >= 2) continue;
            authorCounts.set(authorLow, cnt + 1);
          }
          seenKeys.add(k);
          combined.push(Object.assign({}, p, { _isRecent: recentSet.has(k) }));
        }
      };
      if (commRes.status === 'fulfilled' && commRes.value && commRes.value.success) {
        pushList(commRes.value.playlists, false);
      }
      if (fallbackRes.status === 'fulfilled' && fallbackRes.value && fallbackRes.value.success) {
        pushList(fallbackRes.value.playlists, true);
      }
      const freshItems = combined.filter(p => !p._isRecent);
      const oldItems = combined.filter(p => p._isRecent);
      const ordered = [...hdShuffleArray(freshItems), ...hdShuffleArray(oldItems)];
      return ordered
        .slice(0, 16)
        .map(p => ({
          title: p.title || '',
          browseId: p.browseId || '',
          playlistId: p.playlistId || '',
          thumbnail: p.thumbnail || (Array.isArray(p.thumbnails) && p.thumbnails.length ? p.thumbnails[p.thumbnails.length - 1] : ''),
          author: p.author || '',
          authorAvatar: p.authorAvatar || '',
          views: p.views || '',
          viewCount: p.viewCount || 0,
          trackCount: p.trackCount || 0
        }));
    };

    var fetchSimilarArtistsData = async (taste, excludeSeed = '') => {
      const port = state.serverPort || 38472;
      const blockedCheck = (name) => typeof isArtistBlocked === 'function' && isArtistBlocked(name);
      const normArtistKey = (raw) => hdNormText(hdCleanPrimaryArtist(raw || '')).replace(/\s+/g, '');

      const likedCounts = new Map();
      const seedWeights = new Map();
      const seedDisplay = new Map();
      const favs = Array.isArray(state.favorites) ? state.favorites : [];
      const hist = Array.isArray(state.history) ? state.history.slice(0, 120) : [];
      const pls = Array.isArray(state.playlists) ? state.playlists : [];

      favs.forEach(tr => {
        if (!tr) return;
        const name = hdCleanPrimaryArtist(tr.artist || tr.uploader || '');
        const key = normArtistKey(name);
        if (!name || !key || blockedCheck(name)) return;
        likedCounts.set(key, (likedCounts.get(key) || 0) + 1);
        seedWeights.set(key, (seedWeights.get(key) || 0) + 3);
        if (!seedDisplay.has(key)) seedDisplay.set(key, name);
      });

      hist.forEach(tr => {
        if (!tr) return;
        const name = hdCleanPrimaryArtist(tr.artist || tr.uploader || '');
        const key = normArtistKey(name);
        if (!name || !key || blockedCheck(name)) return;
        seedWeights.set(key, (seedWeights.get(key) || 0) + 2);
        if (!seedDisplay.has(key)) seedDisplay.set(key, name);
      });

      if (seedDisplay.size < 15) {
        let plBudget = 120;
        for (const pl of pls) {
          if (!pl || !Array.isArray(pl.tracks)) continue;
          for (const tr of pl.tracks) {
            if (plBudget-- <= 0) break;
            if (!tr) continue;
            const name = hdCleanPrimaryArtist(tr.artist || tr.uploader || '');
            const key = normArtistKey(name);
            if (!name || !key || blockedCheck(name)) continue;
            seedWeights.set(key, (seedWeights.get(key) || 0) + 1);
            if (!seedDisplay.has(key)) seedDisplay.set(key, name);
          }
          if (plBudget <= 0) break;
        }
      }

      const followedRaw = safeArray('riff_favorite_artists');
      const followedSet = new Set();
      followedRaw.forEach(item => {
        const n = hdCleanPrimaryArtist(typeof item === 'string' ? item : (item && item.name) || '');
        const k = normArtistKey(n);
        if (k) followedSet.add(k);
      });

      const allEligible = [...seedWeights.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([k]) => ({ key: k, name: seedDisplay.get(k) }))
        .filter(x => x.name);

      let seedEntry = null;
      if (allEligible.length > 0) {
        const recentKeys = readRecentSimSeeds();
        const recentSet = new Set(recentKeys);
        const excludeKey = normArtistKey(excludeSeed);
        let pool = allEligible.filter(x => !recentSet.has(x.key) && (!excludeKey || x.key !== excludeKey));
        if (pool.length === 0) {
          const lastTwo = new Set(recentKeys.slice(-Math.min(2, Math.max(0, allEligible.length - 1))));
          if (excludeKey) lastTwo.add(excludeKey);
          pool = allEligible.filter(x => !lastTwo.has(x.key));
          if (pool.length === 0) pool = allEligible;
        }
        seedEntry = pool[Math.floor(Math.random() * pool.length)];
      } else {
        const fallbackSeeds = (taste.artists || []).filter(a => a && !blockedCheck(a));
        if (fallbackSeeds.length > 0) {
          const fb = fallbackSeeds[Math.floor(Math.random() * fallbackSeeds.length)];
          seedEntry = { key: normArtistKey(fb), name: fb };
        } else if (Array.isArray(state.vibeTracks) && state.vibeTracks.length > 0) {
          for (const vt of state.vibeTracks) {
            const cand = hdCleanPrimaryArtist(vt && vt.artist);
            if (cand && !blockedCheck(cand)) {
              seedEntry = { key: normArtistKey(cand), name: cand };
              break;
            }
          }
        }
      }
      if (!seedEntry || !seedEntry.name) return { seedArtist: '', artists: [] };

      const seedArtist = seedEntry.name;
      const seedLow = seedArtist.toLowerCase();
      const seedKey = seedEntry.key || normArtistKey(seedArtist);
      const freshCandMap = new Map();
      const lightCandMap = new Map();
      const seenCandIds = new Set();

      const addCand = (rawName, avatarFallback, fansFallback, rawId) => {
        const name = hdCleanPrimaryArtist(rawName);
        if (!name) return;
        const low = name.toLowerCase();
        const normKey = normArtistKey(name);
        if (!normKey || normKey === seedKey || low === seedLow || low.includes(seedLow) || seedLow.includes(low) || blockedCheck(name)) return;
        if (followedSet.has(normKey)) return;
        const idClean = String(rawId || '').trim().toLowerCase();
        if (idClean && seenCandIds.has(idClean)) return;
        const likedCount = likedCounts.get(normKey) || 0;
        if (likedCount >= 2) return;
        const targetMap = likedCount === 0 ? freshCandMap : lightCandMap;
        if (!targetMap.has(normKey)) {
          targetMap.set(normKey, { id: idClean, name, avatar: avatarFallback || '', fans: Number(fansFallback) || 0 });
          if (idClean) seenCandIds.add(idClean);
        } else {
          const existing = targetMap.get(normKey);
          if (!existing.avatar && avatarFallback) existing.avatar = avatarFallback;
          if (!existing.fans && fansFallback) existing.fans = Number(fansFallback) || 0;
          if (!existing.id && idClean) {
            existing.id = idClean;
            seenCandIds.add(idClean);
          }
        }
      };

      const [artistRes, vibeRes, ytmSearchRes, scSearchRes] = await Promise.allSettled([
        hdFetchJson(`http://127.0.0.1:${port}/api/artist?name=${encodeURIComponent(seedArtist)}`, {}, HD_REQ_TIMEOUT_MS),
        hdFetchJson(`http://127.0.0.1:${port}/api/vibe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ seeds: [seedArtist], history: [], favorites: [], platform: 'ytmusic', limit: 24 })
        }, HD_REQ_TIMEOUT_MS),
        hdFetchJson(`http://127.0.0.1:${port}/api/search?q=${encodeURIComponent(seedArtist + ' similar artists')}&platform=ytmusic&limit=18`, {}, HD_REQ_TIMEOUT_MS),
        hdFetchJson(`http://127.0.0.1:${port}/api/search?q=${encodeURIComponent(seedArtist)}&platform=soundcloud&limit=18`, {}, HD_REQ_TIMEOUT_MS)
      ]);

      if (artistRes.status === 'fulfilled' && artistRes.value && artistRes.value.success && artistRes.value.artist) {
        const aObj = artistRes.value.artist;
        const rel = aObj.relatedArtists || aObj.similarArtists || aObj.related || [];
        if (Array.isArray(rel)) {
          rel.forEach(item => {
            if (typeof item === 'string') addCand(item, '', 0, '');
            else if (item && item.name) addCand(item.name, item.avatar || item.thumbnail || '', item.fans || item.nb_fan || 0, item.id || item.browseId || item.channelId || '');
          });
        }
        if (Array.isArray(aObj.tracks)) {
          aObj.tracks.forEach(tr => {
            if (!tr) return;
            const tokens = typeof splitArtistTokens === 'function' ? splitArtistTokens(tr.artist || '') : [];
            tokens.forEach(tok => {
              if (tok && tok.type === 'artist') addCand(tok.value, tr.thumbnail || tr.cover || '', 0, '');
            });
          });
        }
      }

      if (vibeRes.status === 'fulfilled' && vibeRes.value && vibeRes.value.success && Array.isArray(vibeRes.value.tracks)) {
        vibeRes.value.tracks.forEach(tr => {
          if (!tr) return;
          addCand(tr.artist || tr.uploader || '', tr.thumbnail || tr.cover || '', 0, tr.artistId || '');
        });
      }

      if (ytmSearchRes.status === 'fulfilled' && ytmSearchRes.value && ytmSearchRes.value.success && Array.isArray(ytmSearchRes.value.tracks)) {
        ytmSearchRes.value.tracks.forEach(tr => {
          if (!tr) return;
          addCand(tr.artist || tr.uploader || '', tr.thumbnail || tr.cover || '', 0, tr.artistId || '');
        });
      }

      if (scSearchRes.status === 'fulfilled' && scSearchRes.value && scSearchRes.value.success && Array.isArray(scSearchRes.value.tracks)) {
        scSearchRes.value.tracks.forEach(tr => {
          if (!tr) return;
          addCand(tr.artist || tr.uploader || '', tr.thumbnail || tr.cover || '', 0, tr.artistId || '');
        });
      }

      const candidates = Array.from(freshCandMap.values()).slice(0, 12);
      if (candidates.length < 6) {
        for (const item of lightCandMap.values()) {
          if (!candidates.some(c => normArtistKey(c.name) === normArtistKey(item.name))) {
            candidates.push(item);
          }
          if (candidates.length >= 12) break;
        }
      }

      const metaCache = safeJson('riff_artist_meta_cache', {});
      let metaDirty = false;
      const toFetch = [];
      candidates.forEach(c => {
        const hit = metaCache[c.name.toLowerCase()];
        if (hit && hit.avatar) {
          c.avatar = hit.avatar;
          if (hit.fans) c.fans = hit.fans;
        } else {
          toFetch.push(c);
        }
      });

      if (toFetch.length > 0) {
        await Promise.allSettled(toFetch.slice(0, 8).map(async (c) => {
          const r = await hdFetchJson(`http://127.0.0.1:${port}/api/artist?name=${encodeURIComponent(c.name)}`, {}, HD_REQ_TIMEOUT_MS);
          if (r && r.success && r.artist) {
            const av = r.artist.avatar || r.artist.banner || '';
            const fn = r.artist.fans || r.artist.nb_fan || 0;
            const rid = r.artist.id || r.artist.browseId || r.artist.channelId || '';
            if (av) c.avatar = av;
            if (fn) c.fans = fn;
            if (rid && !c.id) c.id = rid;
            metaCache[c.name.toLowerCase()] = {
              avatar: c.avatar || '',
              fans: c.fans || 0,
              plays: (metaCache[c.name.toLowerCase()] && metaCache[c.name.toLowerCase()].plays) || 0
            };
            metaDirty = true;
          }
        }));
      }
      if (metaDirty) {
        try { localStorage.setItem('riff_artist_meta_cache', JSON.stringify(metaCache)); } catch (_) {}
      }

      if (candidates.length > 0) {
        recordRecentSimSeed(seedKey, Math.min(SIM_RECENT_MAX, Math.max(1, allEligible.length - 1)));
      }

      return {
        seedArtist,
        artists: candidates.map(c => ({ id: c.id || '', name: c.name, avatar: c.avatar || '', fans: c.fans || 0 }))
      };
    };

    var fetchSomethingNewTracks = async (taste) => {
      const port = state.serverPort || 38472;
      const known = hdBuildKnownTrackSets();
      const year = new Date().getFullYear();
      const qYtm = taste.vibes[0]
        ? `${taste.vibes[0]} new releases ${year}`
        : (taste.artists[0] ? `${taste.artists[0]} similar new songs` : `new music ${year}`);
      const qSc = taste.artists[1]
        ? `${taste.artists[1]} type`
        : (taste.vibes[0] || taste.artists[0] || `indie fresh ${year}`);

      const reqs = [
        hdFetchJson(`http://127.0.0.1:${port}/api/vibe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            history: (state.history || []).slice(0, 20),
            favorites: (state.favorites || []).slice(0, 20),
            platform: 'ytmusic',
            limit: 24,
            seeds: (taste.artists || []).slice(0, 4),
            avoid: typeof getWaveAvoid === 'function' ? getWaveAvoid() : []
          })
        }, HD_REQ_TIMEOUT_MS),
        hdFetchJson(`http://127.0.0.1:${port}/api/search?q=${encodeURIComponent(qYtm)}&platform=ytmusic&limit=14`, {}, HD_REQ_TIMEOUT_MS),
        hdFetchJson(`http://127.0.0.1:${port}/api/search?q=${encodeURIComponent(qSc)}&platform=soundcloud&limit=12`, {}, HD_REQ_TIMEOUT_MS)
      ];

      const settled = await Promise.allSettled(reqs);
      const rawPool = [];
      settled.forEach(item => {
        if (item.status === 'fulfilled' && item.value && item.value.success && Array.isArray(item.value.tracks)) {
          rawPool.push(...item.value.tracks);
        }
      });

      const seenIds = new Set();
      const seenKeys = new Set();
      const fresh = [];

      for (const tr of rawPool) {
        if (!tr || !tr.title) continue;
        if (typeof isTrackBlocked === 'function' && isTrackBlocked(tr)) continue;
        if (typeof isArtistBlocked === 'function' && isArtistBlocked(tr.artist)) continue;
        if (typeof isTrackFailedOrUnavailable === 'function' && isTrackFailedOrUnavailable(tr)) continue;
        const thumb = (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(tr) : '') || tr.thumbnail || tr.cover || '';
        if (!thumb) continue;

        const cid = typeof getTrackCanonicalId === 'function' ? String(getTrackCanonicalId(tr) || '').toLowerCase() : '';
        const tid = String(tr.id || '').toLowerCase();
        const aNorm = hdNormText(hdCleanPrimaryArtist(tr.artist || tr.uploader || ''));
        const tNorm = hdNormText(tr.title || '');
        const pairKey = aNorm && tNorm ? (aNorm + '::' + tNorm) : tNorm;

        if ((cid && (known.ids.has(cid) || seenIds.has(cid))) || (tid && (known.ids.has(tid) || seenIds.has(tid)))) continue;
        if (pairKey && (known.keys.has(pairKey) || seenKeys.has(pairKey))) continue;

        if (cid) seenIds.add(cid);
        if (tid) seenIds.add(tid);
        if (pairKey) seenKeys.add(pairKey);

        fresh.push(hdCompactTrack(tr));
        if (fresh.length >= 16) break;
      }

      return fresh;
    };

    var filterValidFreshDrops = (rawList, userArtists, known, extraSeenIds, extraSeenKeys) => {
      const fresh = [];
      const seenIds = extraSeenIds || new Set();
      const seenKeys = extraSeenKeys || new Set();
      for (const tr of (Array.isArray(rawList) ? rawList : [])) {
        if (!tr || !tr.title) continue;
        if (typeof isTrackBlocked === 'function' && isTrackBlocked(tr)) continue;
        if (typeof isArtistBlocked === 'function' && isArtistBlocked(tr.artist)) continue;
        if (typeof isTrackFailedOrUnavailable === 'function' && isTrackFailedOrUnavailable(tr)) continue;
        if (isIrrelevantRecommendationClientTrack(tr, userArtists)) continue;
        const thumb = (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(tr) : '') || tr.thumbnail || tr.cover || '';
        if (!thumb) continue;
        const cid = typeof getTrackCanonicalId === 'function' ? String(getTrackCanonicalId(tr) || '').toLowerCase() : '';
        const tid = String(tr.id || '').toLowerCase();
        const aNorm = hdNormText(hdCleanPrimaryArtist(tr.artist || tr.uploader || ''));
        const tNorm = hdNormText(tr.title || '');
        const pairKey = aNorm && tNorm ? (aNorm + '::' + tNorm) : tNorm;
        if ((cid && (known.ids.has(cid) || seenIds.has(cid))) || (tid && (known.ids.has(tid) || seenIds.has(tid)))) continue;
        if (pairKey && (known.keys.has(pairKey) || seenKeys.has(pairKey))) continue;
        if (cid) seenIds.add(cid);
        if (tid) seenIds.add(tid);
        if (pairKey) seenKeys.add(pairKey);
        fresh.push(hdCompactTrack(tr));
        if (fresh.length >= 16) break;
      }
      return fresh;
    };

    var fetchFreshDropsTracks = async (taste, force = false) => {
      const port = state.serverPort || 38472;
      const known = hdBuildKnownTrackSets();
      const topArtists = getUserTopArtistsForHome(8);
      const artists = topArtists.length > 0 ? topArtists : (Array.isArray(taste.artists) ? taste.artists : []);
      const excludeList = Array.from(known.ids).slice(0, 30);
      const qs = new URLSearchParams();
      qs.set('region', taste.region || detectUserMusicRegion());
      if (artists.length > 0) qs.set('artists', artists.join(','));
      if (excludeList.length > 0) qs.set('exclude', excludeList.join(','));
      if (force) qs.set('refresh', '1');
      let rawTracks = [];
      try {
        const res = await hdFetchJson(`http://127.0.0.1:${port}/api/fresh-drops?${qs.toString()}`, {}, HD_REQ_TIMEOUT_MS);
        if (res && res.success && Array.isArray(res.tracks)) {
          rawTracks = res.tracks;
        }
      } catch (_) {}
      if (rawTracks.length < 6) {
        try {
          const fallback = await fetchSomethingNewTracks(taste);
          if (Array.isArray(fallback)) rawTracks = rawTracks.concat(fallback);
        } catch (_) {}
      }
      return filterValidFreshDrops(rawTracks, artists, known);
    };

    var loadHomeDiscoveryShelves = (force = false) => {
      const commRow = document.getElementById('sp-community');
      const cached = readHomeDiscoveryCache();
      const taste = getCommunityTastePayload();
      const topArtists = getUserTopArtistsForHome(8);
      const seedSignature = `${taste.tasteKey || ''}::${topArtists.map((a) => a.toLowerCase()).join(',')}`;
      const known = hdBuildKnownTrackSets();
      const cleanCachedNew = cached ? filterValidFreshDrops(cached.somethingNew, topArtists, known) : [];

      const needSimRotate = force || !window._simSeedRotatedThisSession || (cached && cached.dayKey !== getLocalDayKey());
      const needCommRefresh = force || !isHomeDiscoveryCacheFresh(cached, seedSignature);

      if (cached && (cached.communityMade.length > 0 || cached.similarArtists.length > 0 || cleanCachedNew.length > 0)) {
        if (cached.communityMade.length > 0) {
          renderCommunityCards(commRow, cached.communityMade);
        }
        if (cached.similarArtists.length > 0) {
          renderSimilarArtistsShelf(cached.seedArtist, cached.similarArtists);
        }
        renderSomethingNewShelf(cleanCachedNew);
      } else {
        renderSomethingNewShelf([]);
      }

      if (!needCommRefresh && !needSimRotate) {
        return;
      }

      if (needSimRotate) {
        window._simSeedRotatedThisSession = true;
      }

      const myToken = ++commLoadToken;
      const merged = {
        timestamp: Date.now(),
        dayKey: getLocalDayKey(),
        somethingNewTs: (cached && cached.somethingNewTs) || 0,
        seedSignature,
        seedArtist: cached ? cached.seedArtist : '',
        communityMade: cached ? cached.communityMade : [],
        similarArtists: cached ? cached.similarArtists : [],
        somethingNew: cleanCachedNew
      };

      const pComm = needCommRefresh
        ? fetchCommunityMadeList(taste, force).then((list) => {
          if (myToken !== commLoadToken) return;
          if (Array.isArray(list) && list.length > 0) {
            merged.communityMade = list;
            recordRecentCommIds(list);
            renderCommunityCards(commRow, merged.communityMade);
          } else if (!merged.communityMade || merged.communityMade.length === 0) {
            renderCommunityCards(commRow, []);
          }
        })
        : Promise.resolve();

      const pSim = needSimRotate
        ? fetchSimilarArtistsData(taste, cached ? cached.seedArtist : '').then((simObj) => {
          if (myToken !== commLoadToken) return;
          const nextArtists = (simObj && Array.isArray(simObj.artists)) ? simObj.artists : [];
          if (nextArtists.length > 0) {
            merged.seedArtist = (simObj && simObj.seedArtist) || '';
            merged.similarArtists = nextArtists;
            renderSimilarArtistsShelf(merged.seedArtist, merged.similarArtists);
          }
        })
        : Promise.resolve();

      const pNew = fetchFreshDropsTracks(taste, force).then((tracks) => {
        if (myToken !== commLoadToken) return;
        if (Array.isArray(tracks) && tracks.length > 0) {
          merged.somethingNew = tracks;
          merged.somethingNewTs = Date.now();
          renderSomethingNewShelf(merged.somethingNew);
        }
      });

      Promise.allSettled([pComm, pSim, pNew]).then(() => {
        if (myToken !== commLoadToken) return;
        if (merged.communityMade.length > 0 || merged.similarArtists.length > 0 || merged.somethingNew.length > 0) {
          merged.timestamp = Date.now();
          merged.dayKey = getLocalDayKey();
          writeHomeDiscoveryCache(merged);
        }
      });
    };
    window.loadHomeDiscoveryShelves = loadHomeDiscoveryShelves;
    window.loadCommunityPlaylists = (force = false) => loadHomeDiscoveryShelves(force);

    var setupSpHomeEnhancements = () => {
      const spHome = document.getElementById('sp-home');
      if (!spHome) return;
      const oldQuickSec = document.getElementById('sp-quick-sec');
      if (oldQuickSec) oldQuickSec.remove();
      const commSec = document.getElementById('sp-community-sec');
      const newSec = document.getElementById('sp-something-new-sec');
      const simSec = document.getElementById('sp-similar-artists-sec');
      const madeSec = document.getElementById('sp-made-sec');
      let chartSec = document.getElementById('sp-chart-sec');
      if (!chartSec) {
        chartSec = document.createElement('section');
        chartSec.className = 'sp-section';
        chartSec.id = 'sp-chart-sec';
        chartSec.innerHTML = `
          <div class="sp-sec-head hd-sec-head sp-sec-clickable">
            <h2>
              <svg class="sp-ico" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M10.0909 11.9629L19.3636 8.63087V14.1707C18.8126 13.8538 18.1574 13.67 17.4545 13.67C15.4964 13.67 13.9091 15.096 13.9091 16.855C13.9091 18.614 15.4964 20.04 17.4545 20.04C19.4126 20.04 21 18.614 21 16.855C21 16.855 21 16.8551 21 16.855L21 7.49236C21 6.37238 21 5.4331 20.9123 4.68472C20.8999 4.57895 20.8852 4.4738 20.869 4.37569C20.7845 3.86441 20.6352 3.38745 20.347 2.98917C20.2028 2.79002 20.024 2.61055 19.8012 2.45628C19.7594 2.42736 19.716 2.39932 19.6711 2.3722L19.6621 2.36679C18.8906 1.90553 18.0233 1.93852 17.1298 2.14305C16.2657 2.34086 15.1944 2.74368 13.8808 3.23763L11.5963 4.09656C10.9806 4.32806 10.4589 4.52419 10.0494 4.72734C9.61376 4.94348 9.23849 5.1984 8.95707 5.57828C8.67564 5.95817 8.55876 6.36756 8.50501 6.81203C8.4545 7.22978 8.45452 7.7378 8.45455 8.33743V16.1307C7.90347 15.8138 7.24835 15.63 6.54545 15.63C4.58735 15.63 3 17.056 3 18.815C3 20.574 4.58735 22 6.54545 22C8.50355 22 10.0909 20.574 10.0909 18.815C10.0909 18.815 10.0909 18.8151 10.0909 18.815L10.0909 11.9629Z"/></svg>
              <span data-i18n>${escapeHtml(t('Top chart'))}</span>
            </h2>
            <div class="hd-nav-arrows">
              <button type="button" class="hd-nav-btn" id="btn-chart-prev" aria-label="Scroll left" disabled><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg></button>
              <button type="button" class="hd-nav-btn" id="btn-chart-next" aria-label="Scroll right"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg></button>
              <button type="button" class="artist-section-arrow-btn sp-sec-open-btn" aria-label="Show all"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg></button>
            </div>
          </div>
          <div class="sp-row hd-row sp-chart-row" id="sp-chart"></div>
        `;
        spHome.appendChild(chartSec);
      }
      if (!chartSec._chartInitLoaded) {
        chartSec._chartInitLoaded = true;
        loadCountryChart(false);
      }
      const firstSec = spHome.querySelector('.sp-section');
      if (chartSec && chartSec.parentNode === spHome && firstSec && firstSec !== chartSec) {
        spHome.insertBefore(chartSec, firstSec);
      }
      if (commSec && chartSec && chartSec.parentNode === spHome) {
        spHome.insertBefore(commSec, chartSec.nextSibling);
      } else if (commSec && madeSec && madeSec.parentNode === spHome) {
        spHome.insertBefore(commSec, madeSec);
      }
      if (newSec && madeSec && madeSec.parentNode === spHome) {
        spHome.insertBefore(newSec, madeSec.nextSibling);
      }
      if (simSec && newSec && newSec.parentNode === spHome) {
        spHome.insertBefore(simSec, newSec.nextSibling);
      }
      bindDiscoveryRowControls('sp-chart', 'btn-chart-prev', 'btn-chart-next');
      bindDiscoveryRowControls('sp-community', 'btn-comm-prev', 'btn-comm-next');
      bindDiscoveryRowControls('sp-something-new', 'btn-snew-prev', 'btn-snew-next');
      bindDiscoveryRowControls('sp-similar-artists', 'btn-simart-prev', 'btn-simart-next');
      if (!spHome._hdResizeBound) {
        spHome._hdResizeBound = true;
        window.addEventListener('resize', updateCommunityArrows);
      }
      loadHomeDiscoveryShelves(false);

      spHome.querySelectorAll('.sp-section').forEach(sec => {
        if (sec.id === 'sp-community-sec' || sec.id === 'sp-something-new-sec' || sec.id === 'sp-similar-artists-sec') return;
        const oldArrows = sec.querySelector('.sp-sec-nav-arrows');
        if (oldArrows) oldArrows.remove();

        let head = sec.querySelector('.sp-sec-head');
        const h2 = sec.querySelector(':scope > h2');
        if (!head && h2) {
          head = document.createElement('div');
          head.className = 'sp-sec-head';
          sec.insertBefore(head, h2);
          head.appendChild(h2);
        }
        if (head && !head.querySelector('.sp-sec-open-btn')) {
          head.classList.add('sp-sec-clickable');
          const openBtn = document.createElement('button');
          openBtn.type = 'button';
          openBtn.className = 'artist-section-arrow-btn sp-sec-open-btn';
          openBtn.setAttribute('aria-label', 'Show all');
          openBtn.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>';
          head.appendChild(openBtn);
        }
        if (head && !head._boundOpenCat) {
          head._boundOpenCat = true;
          head.addEventListener('click', (e) => {
            if (e.target.closest('#btn-regen-mixes, .hd-nav-btn, .hd-nav-arrows')) return;
            openSpHomeCategory(sec.id);
          });
        }
      });

      upgradeSpRowCards(document.getElementById('sp-trend'));

      spHome.querySelectorAll('.sp-row, .hd-row, .comm-row, .sp-chart-row, .sp-fresh-row, .fav-artists-row').forEach(r => {
        bindHorizontalWheel(r);
        requestAnimationFrame(() => updateRowFade(r));
      });

      const spArtists = document.getElementById('sp-artists');
      if (spArtists) {
        if (typeof bindHorizontalWheel === 'function') bindHorizontalWheel(spArtists);
        spArtists.querySelectorAll('.fav-artist-card').forEach(card => {
          const img = card.querySelector('.fav-artist-img');
          const nameEl = card.querySelector('.fav-artist-name');
          const artistName = nameEl ? nameEl.textContent.trim() : '';
          if (img && artistName && (!img.src || /i\.ytimg\.com\/vi\/|data:image\/svg/i.test(img.src))) {
            if (!card._fetchingRealAvatar) {
              card._fetchingRealAvatar = true;
              fetchFavArtistMeta({ name: artistName }, card);
            }
          }
        });
      }
    };

    setupSpHomeEnhancements();
  


  function syncTvkSaveButton() {
    const rpBtn = document.getElementById('btn-rp-save-track');
    const tvkBtn = document.getElementById('btn-tvk-save-track');
    if (!tvkBtn) return;
    if (!state.currentTrack) {
      tvkBtn.style.display = 'none';
      return;
    }
    tvkBtn.style.display = '';
    if (rpBtn) {
      tvkBtn.className = rpBtn.className.replace('rp-track-save-btn', 'rp-track-save-btn tvk-track-save-btn');
      tvkBtn.innerHTML = rpBtn.innerHTML;
    } else {
      const inFav = typeof isTrackFavorited === 'function' ? isTrackFavorited(state.currentTrack) : (state.favorites || []).some(f => (typeof isSameTrack === 'function' ? isSameTrack(f, state.currentTrack) : (f.id === state.currentTrack.id)));
      const inPl = (state.playlists || []).some(p => (p.tracks || []).some(t => (typeof isSameTrack === 'function' ? isSameTrack(t, state.currentTrack) : (t.id === state.currentTrack.id))));
      const saved = inFav || inPl;
      tvkBtn.classList.toggle('is-saved', saved);
      tvkBtn.innerHTML = saved
        ? '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" height="24px" width="24px" fill="currentColor"><path d="M10.53,12.93l-1.5-1.5Q8.6,11 7.98,11T6.93,11.43T6.51,12.48t0.44,1.05L9.4,15.98q0.48,0.47 1.13,0.47t1.12-0.47l5.28-5.28q0.43-0.43 0.43-1.04T16.93,8.63T15.88,8.2T14.83,8.63l-4.3,4.3ZM12,22.85q-2.27,0-4.25-0.85T4.31,19.69T2,16.25T1.15,12T2,7.75T4.31,4.31T7.75,2T12,1.15q2.28,0 4.25,0.85t3.44,2.31T22,7.75Q22.85,9.73 22.85,12q0,2.27-0.85,4.25t-2.31,3.44T16.25,22T12,22.85Z"/></svg>'
        : '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" height="24px" width="24px" fill="currentColor"><path d="M10.8,13.2V16q0,0.51 0.35,0.86T12,17.2t0.85-0.34T13.2,16V13.2H16q0.51,0 0.86-0.35T17.2,12t-0.34-0.85T16,10.8H13.2V8q0-0.51-0.35-0.86T12,6.8T11.15,7.14T10.8,8v2.8H8q-0.51,0-0.86,0.35T6.8,12t0.34,0.85T8,13.2h2.8ZM12,22.85q-2.27,0-4.25-0.85T4.31,19.69T2,16.25T1.15,12T2,7.75T4.31,4.31T7.75,2T12,1.15q2.28,0 4.25,0.85t3.44,2.31T22,7.75Q22.85,9.73 22.85,12q0,2.27-0.85,4.25t-2.31,3.44T16.25,22T12,22.85Z"/></svg>';
    }
  }
  window.syncTvkSaveButton = syncTvkSaveButton;

  function initBatch5TvkPlaybar() {
    
    const handlePlaybarOpenTvk = (e) => {
      if (isPlaybarModeScrubbing || (window._suppressPlaybarTvkOpenUntil && performance.now() < window._suppressPlaybarTvkOpenUntil)) {
        if (e) {
          e.stopPropagation();
          e.preventDefault();
        }
        return;
      }
      if (e && e.target && e.target.closest('button, a, input, select, .artist-link-part, [data-artist], #playbar-artist, .playbar-artist, .track-artist')) return;
      if (typeof window.openTvKaraoke === 'function') {
        window.openTvKaraoke();
      }
    };
    const pbArtWrap = document.getElementById('playbar-artwork-wrapper');
    if (pbArtWrap && !pbArtWrap._boundTvkOpen) {
      pbArtWrap._boundTvkOpen = true;
      pbArtWrap.addEventListener('click', handlePlaybarOpenTvk);
    }
    const pbTitle = el.playbarTitle || document.getElementById('playbar-title');
    if (pbTitle && !pbTitle._boundTvkOpen) {
      pbTitle._boundTvkOpen = true;
      pbTitle.addEventListener('click', handlePlaybarOpenTvk);
    }
    const pbArtist = el.playbarArtist || document.getElementById('playbar-artist');
    if (pbArtist && !pbArtist._boundTvkOpen) {
      pbArtist._boundTvkOpen = true;
      pbArtist.addEventListener('click', (e) => {
        if (isPlaybarModeScrubbing || (window._suppressPlaybarTvkOpenUntil && performance.now() < window._suppressPlaybarTvkOpenUntil)) {
          e.stopPropagation();
          e.preventDefault();
          return;
        }
        if (e.target && e.target.closest('.artist-link-part, [data-artist]')) return;
        const cur = state && state.currentTrack;
        if (!cur || !cur.artist || cur.platform === 'local' || String(cur.id || '').startsWith('local_')) return;
        e.stopPropagation();
        if (typeof window.isSameAsActiveArtistView === 'function' && window.isSameAsActiveArtistView(cur.artist)) return;
        if (typeof openArtistProfile === 'function') {
          openArtistProfile(cur.artist, cur);
        }
      });
    }

    
    const tvkVolSlider = document.getElementById('tvk-volume-slider');
    if (tvkVolSlider && !tvkVolSlider._boundTvk) {
      tvkVolSlider._boundTvk = true;
      tvkVolSlider.addEventListener('input', (e) => {
        state.volume = parseFloat(e.target.value);
        state.isMuted = false;
        tvkVolSlider.style.setProperty('--v', String(state.volume));
        if (el.volumeSlider) el.volumeSlider.value = String(state.volume);
        syncVolumeMuteUI();
        persistVolumeState();
        applyAudioSettings();
      });
      const tvkVolRow = document.getElementById('tvk-volume-row') || tvkVolSlider;
      tvkVolRow.addEventListener('wheel', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const step = e.deltaY < 0 ? 0.05 : -0.05;
        state.volume = Math.max(0, Math.min(1, Math.round((state.volume + step) * 100) / 100));
        if (state.volume > 0 && state.isMuted) state.isMuted = false;
        tvkVolSlider.value = String(state.volume);
        if (el.volumeSlider) el.volumeSlider.value = String(state.volume);
        syncVolumeMuteUI();
        persistVolumeState();
        applyAudioSettings();
      }, { passive: false });
    }

    const tvkVolMuteBtn = document.getElementById('btn-tvk-vol-mute');
    if (tvkVolMuteBtn && !tvkVolMuteBtn._boundTvk) {
      tvkVolMuteBtn._boundTvk = true;
      tvkVolMuteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const mainMute = el.btnVolumeMute || document.getElementById('btn-volume-mute');
        if (mainMute) {
          mainMute.click();
        } else {
          state.isMuted = !state.isMuted;
          syncVolumeMuteUI();
          persistVolumeState();
          applyAudioSettings();
        }
      });
    }

    
    const btnMore = document.getElementById('btn-tvk-more');
    const moreMenu = document.getElementById('tvk-more-menu');
    if (btnMore && moreMenu && !btnMore._boundTvk) {
      btnMore._boundTvk = true;
      btnMore.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = moreMenu.classList.toggle('open');
        moreMenu.classList.toggle('hidden', !isOpen);
        if (isOpen) {
          const coverModeSpan = document.querySelector('#tvk-menu-cover-mode span');
          if (coverModeSpan) {
            const isCoverMode = el.tvKaraoke && (el.tvKaraoke.classList.contains('tv-cover-mode') || el.tvKaraoke.classList.contains('tv-nolyrics'));
            coverModeSpan.textContent = isCoverMode ? 'Show text' : 'Hide text';
          }
          const trItem = document.getElementById('tvk-menu-translate-lyrics');
          if (trItem) {
            trItem.classList.toggle('active', !!state.trActive);
          }
        }
      });

      document.addEventListener('click', (e) => {
        if (!moreMenu.classList.contains('open')) return;
        if (e.target && (moreMenu.contains(e.target) || btnMore.contains(e.target))) return;
        moreMenu.classList.remove('open');
        moreMenu.classList.add('hidden');
      });

      const bindMenuItem = (itemId, targetBtnId) => {
        const item = document.getElementById(itemId);
        if (item) {
          item.addEventListener('click', (e) => {
            e.stopPropagation();
            moreMenu.classList.remove('open');
            moreMenu.classList.add('hidden');
            if (typeof targetBtnId === 'function') {
              targetBtnId();
            } else if (typeof targetBtnId === 'string') {
              const targetBtn = document.getElementById(targetBtnId);
              if (targetBtn) targetBtn.click();
            }
          });
        }
      };

      bindMenuItem('tvk-menu-edit-lyrics', 'btn-tvk-edit-lyrics');
      bindMenuItem('tvk-menu-sync-lyrics', 'btn-tvk-sync-lyrics');
      bindMenuItem('tvk-menu-translate-lyrics', () => {
        const btnTranslate = el.btnTranslateLyrics || document.getElementById('btn-translate-lyrics');
        if (btnTranslate) btnTranslate.click();
      });
      bindMenuItem('tvk-menu-research-lyrics', () => {
        if (typeof researchCurrentTrackLyrics === 'function') researchCurrentTrackLyrics();
        else if (typeof window.researchCurrentTrackLyrics === 'function') window.researchCurrentTrackLyrics();
      });
      bindMenuItem('tvk-menu-settings', 'btn-tvk-settings');
      bindMenuItem('tvk-menu-cover-mode', 'btn-tvk-cover-mode');
    }

    
    const btnRpMore = document.getElementById('btn-rp-more');
    const rpMoreMenu = document.getElementById('rp-more-menu');
    if (btnRpMore && rpMoreMenu && !btnRpMore._boundRpMore) {
      btnRpMore._boundRpMore = true;
      if (rpMoreMenu.parentElement !== document.body) {
        document.body.appendChild(rpMoreMenu);
      }

      const positionRpMenu = () => {
        if (!rpMoreMenu.classList.contains('open')) return;
        const rect = btnRpMore.getBoundingClientRect();
        const menuWidth = rpMoreMenu.offsetWidth || 200;
        const menuHeight = rpMoreMenu.offsetHeight || 230;

        let left = rect.right - menuWidth;
        if (left < 8) left = 8;
        if (left + menuWidth > window.innerWidth - 8) {
          left = window.innerWidth - menuWidth - 8;
        }

        let top = rect.bottom + 6;
        if (top + menuHeight > window.innerHeight - 8) {
          top = Math.max(8, rect.top - menuHeight - 6);
        }

        rpMoreMenu.style.left = `${Math.round(left)}px`;
        rpMoreMenu.style.top = `${Math.round(top)}px`;
        rpMoreMenu.style.right = 'auto';
        rpMoreMenu.style.bottom = 'auto';
      };

      btnRpMore.addEventListener('click', (e) => {
        e.stopPropagation();
        if (rpMoreMenu.parentElement !== document.body) {
          document.body.appendChild(rpMoreMenu);
        }
        const willOpen = !rpMoreMenu.classList.contains('open');
        rpMoreMenu.classList.toggle('hidden', !willOpen);
        rpMoreMenu.classList.toggle('open', willOpen);
        if (willOpen) {
          positionRpMenu();
          requestAnimationFrame(positionRpMenu);
          const coverModeSpan = document.querySelector('#rp-menu-cover-mode span');
          if (coverModeSpan) {
            const isHidden = document.body.classList.contains('lyrics-fullscreen-only');
            coverModeSpan.textContent = isHidden ? 'Show text' : 'Hide text';
          }
          const trItem = document.getElementById('rp-menu-translate-lyrics');
          if (trItem) {
            trItem.classList.toggle('active', !!state.trActive);
          }
        }
      });

      window.addEventListener('resize', positionRpMenu);
      window.addEventListener('scroll', positionRpMenu, true);

      document.addEventListener('click', (e) => {
        if (!rpMoreMenu.classList.contains('open')) return;
        if (e.target && (rpMoreMenu.contains(e.target) || btnRpMore.contains(e.target))) return;
        rpMoreMenu.classList.remove('open');
        rpMoreMenu.classList.add('hidden');
      });

      const bindRpItem = (itemId, action) => {
        const item = document.getElementById(itemId);
        if (item) {
          item.addEventListener('click', (e) => {
            e.stopPropagation();
            rpMoreMenu.classList.remove('open');
            rpMoreMenu.classList.add('hidden');
            if (typeof action === 'function') {
              action();
            } else if (typeof action === 'string') {
              const target = document.getElementById(action);
              if (target) target.click();
            }
          });
        }
      };

      bindRpItem('rp-menu-edit-lyrics', 'btn-add-custom-lyrics');
      bindRpItem('rp-menu-sync-lyrics', 'btn-sync-lyrics');
      bindRpItem('rp-menu-translate-lyrics', () => {
        const btnTranslate = el.btnTranslateLyrics || document.getElementById('btn-translate-lyrics');
        if (btnTranslate) btnTranslate.click();
      });
      bindRpItem('rp-menu-research-lyrics', () => {
        if (typeof researchCurrentTrackLyrics === 'function') researchCurrentTrackLyrics();
        else if (typeof window.researchCurrentTrackLyrics === 'function') window.researchCurrentTrackLyrics();
      });
      bindRpItem('rp-menu-settings', () => {
        const btnSettings = document.getElementById('btn-open-settings') || document.getElementById('btn-sb-settings');
        if (btnSettings) btnSettings.click();
      });
      bindRpItem('rp-menu-cover-mode', () => {
        const btnOnly = document.getElementById('btn-lyrics-fullscreen-only');
        if (btnOnly) {
          btnOnly.click();
        } else {
          const btnMode = document.getElementById('btn-lyrics-mode');
          if (btnMode) btnMode.click();
        }
      });
    }

    
    const tvkSaveBtn = document.getElementById('btn-tvk-save-track');
    if (tvkSaveBtn && !tvkSaveBtn._boundTvk) {
      tvkSaveBtn._boundTvk = true;
      tvkSaveBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const rpBtn = document.getElementById('btn-rp-save-track');
        if (rpBtn) {
          rpBtn.click();
          syncTvkSaveButton();
        } else if (state.currentTrack) {
          if (typeof toggleFavoriteTrack === 'function') toggleFavoriteTrack(state.currentTrack);
          if (typeof openAddToPlaylistModal === 'function') openAddToPlaylistModal(state.currentTrack);
          syncTvkSaveButton();
        }
      });
      const rpBtn = document.getElementById('btn-rp-save-track');
      if (rpBtn) {
        new MutationObserver(() => syncTvkSaveButton()).observe(rpBtn, { attributes: true, childList: true, subtree: true });
      }
      syncTvkSaveButton();
    }

    
    const origOpen = window.openTvKaraoke;
    window.openTvKaraoke = function() {
      if (typeof origOpen === 'function') origOpen.apply(this, arguments);
      syncTvkSaveButton();
      updateVolumeSliderFill();
    };

    const origClose = window.closeTvKaraoke;
    window.closeTvKaraoke = function() {
      if (moreMenu) {
        moreMenu.classList.remove('open');
        moreMenu.classList.add('hidden');
      }
      if (typeof origClose === 'function') origClose.apply(this, arguments);
    };

    
    updateVolumeSliderFill();
    syncVolumeMuteUI();
    syncTvkSaveButton();
  }

  var MKT_BASE = 'https://rootscripts.github.io/riff-marketplace/';
  var MKT_API = 'https://rootscripts.github.io/riff-marketplace/items.json';
  var mktState = { tab: 'themes', items: [], themes: [], loaded: false, loading: false, error: '', busy: new Set() };
  var mktSnap = null;
  var mktTimer = null;
  var mktHideTimer = null;

  function mktUrl(u) {
    if (!u || typeof u !== 'string') return '';
    const s = u.trim();
    if (!s) return '';
    if (s.startsWith('data:')) return s;
    try {
      return new URL(s, MKT_BASE).href;
    } catch (_) {
      return '';
    }
  }

  async function mktFetch(url) {
    if (window.electronAPI && typeof window.electronAPI.mktFetch === 'function') {
      const r = await window.electronAPI.mktFetch(url);
      if (r && r.ok) return r.text;
    }
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.text();
  }

  function mktFile(item) {
    const rawUrl = item.download_url || '';
    let base = '';
    try {
      const p = new URL(rawUrl).pathname;
      base = p.split('/').pop() || '';
    } catch (_) {
      base = rawUrl.split('/').pop() || '';
    }
    base = base.split('?')[0].replace(/[^a-zA-Z0-9._\- ]+/g, '-').replace(/\.{2,}/g, '.').trim();
    if (!base || !base.toLowerCase().endsWith('.js')) {
      const slug = String(item.name || item.id || 'plugin').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
      base = 'mkt-' + (slug || 'plugin') + '.js';
    }
    return base;
  }

  function mktNorm(raw) {
    const list = [];
    const pushItem = (it, forcedType) => {
      if (!it || typeof it !== 'object') return;
      const dl = mktUrl(it.download_url || it.file_url || it.url || '');
      const rawType = String(forcedType || it.type || it.category || it.kind || '').toLowerCase();
      const type = (rawType.includes('plug') || /\.js($|\?)/i.test(dl)) ? 'plugins' : 'themes';
      list.push({
        id: String(it.id || it.slug || dl || it.name || list.length),
        type,
        name: String(it.name || it.title || 'Untitled'),
        author: String(it.author || it.creator || ''),
        version: it.version ? String(it.version).replace(/^v/i, '') : '',
        description: String(it.description || it.desc || ''),
        cover: mktUrl(it.cover_url || it.cover || it.image || it.thumbnail || it.preview_url || ''),
        download_url: dl
      });
    };
    if (Array.isArray(raw)) {
      raw.forEach((it) => pushItem(it, ''));
    } else if (raw && typeof raw === 'object') {
      if (Array.isArray(raw.items)) raw.items.forEach((it) => pushItem(it, ''));
      else if (Array.isArray(raw.data)) raw.data.forEach((it) => pushItem(it, ''));
      else {
        if (Array.isArray(raw.themes)) raw.themes.forEach((it) => pushItem(it, 'themes'));
        if (Array.isArray(raw.plugins)) raw.plugins.forEach((it) => pushItem(it, 'plugins'));
      }
    }
    return list;
  }

  function mktTab(tab) {
    const next = tab === 'plugins' ? 'plugins' : 'themes';
    if (mktState.tab === next) return;
    mktState.tab = next;
    const tabsEl = document.getElementById('mkt-tabs');
    if (tabsEl) {
      tabsEl.setAttribute('data-active', next);
      tabsEl.querySelectorAll('.mkt-tab').forEach((b) => {
        const active = b.dataset.mktTab === next;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', active ? 'true' : 'false');
      });
    }
    requestAnimationFrame(() => requestAnimationFrame(() => mktRender()));
  }

  function mktMatch(item) {
    const lowName = item.name.toLowerCase();
    const lowAuth = item.author.toLowerCase();
    if (item.type === 'themes') {
      return (mktState.themes || []).find((x) =>
        (x.marketId && String(x.marketId) === item.id) ||
        (x.name && x.name.toLowerCase() === lowName && (!lowAuth || !x.author || x.author.toLowerCase() === lowAuth))
      ) || null;
    }
    const fname = mktFile(item).toLowerCase();
    return (pluginsCache || []).find((x) =>
      (x.file && x.file.toLowerCase() === fname) ||
      (x.name && x.name.toLowerCase() === lowName)
    ) || null;
  }

  async function mktSyncLocal() {
    try {
      if (window.electronAPI && window.electronAPI.listThemes) {
        mktState.themes = await window.electronAPI.listThemes();
      }
      if (window.electronAPI && window.electronAPI.listPlugins) {
        pluginsCache = await window.electronAPI.listPlugins();
      }
    } catch (_) {}
  }

  async function mktLoad(force) {
    if (mktState.loading) return;
    if (mktState.loaded && !force) {
      mktRender();
      await mktSyncLocal();
      mktRender();
      return;
    }
    mktState.loading = true;
    mktState.error = '';
    mktRender();
    try {
      const [txt] = await Promise.all([mktFetch(MKT_API), mktSyncLocal()]);
      const data = JSON.parse(txt);
      mktState.items = mktNorm(data);
      mktState.loaded = true;
      mktState.error = '';
    } catch (err) {
      mktState.error = (err && err.message) ? err.message : 'Failed to load marketplace';
    } finally {
      mktState.loading = false;
      mktRender();
    }
  }

  function mktRender() {
    const grid = document.getElementById('mkt-grid');
    if (!grid) return;
    grid.innerHTML = '';

    if (mktState.loading) {
      let skelCards = '';
      for (let i = 0; i < 6; i++) {
        skelCards += '<div class="riff-skel-mkt-card" aria-hidden="true"><div class="riff-skel riff-skel-mkt-cover"></div><div class="riff-skel-mkt-body"><div class="riff-skel riff-skel-line" style="width:68%;"></div><div class="riff-skel riff-skel-line sm" style="width:42%;margin-top:8px;"></div><div class="riff-skel riff-skel-line sm" style="width:88%;margin-top:10px;"></div></div></div>';
      }
      grid.innerHTML = skelCards;
      return;
    }

    if (mktState.error) {
      const box = document.createElement('div');
      box.className = 'mkt-state';
      box.innerHTML = '<span>' + escapeHtml(mktState.error) + '</span><button type="button" class="mkt-retry-btn">Retry</button>';
      box.querySelector('.mkt-retry-btn').addEventListener('click', () => mktLoad(true));
      grid.appendChild(box);
      return;
    }

    const filtered = mktState.items.filter((it) => it.type === mktState.tab);
    if (!filtered.length) {
      grid.innerHTML = '<div class="mkt-state"><span>No items found</span></div>';
      return;
    }

    const frag = document.createDocumentFragment();
    filtered.forEach((item) => {
      const inst = mktMatch(item);
      const isApplied = !!(inst && inst.enabled);
      const isBusy = mktState.busy.has(item.id);
      const card = document.createElement('div');
      card.className = 'mkt-card';
      card.innerHTML =
        '<div class="mkt-cover-wrap">' +
          '<span class="mkt-cover-fallback" aria-hidden="true"></span>' +
          (item.cover ? '<img class="mkt-cover" src="' + escapeHtml(item.cover) + '" alt="' + escapeHtml(item.name) + '" loading="lazy">' : '') +
        '</div>' +
        '<div class="mkt-card-body">' +
          '<div class="mkt-card-head">' +
            '<span class="mkt-card-name" data-tooltip="' + escapeHtml(item.name) + '">' + escapeHtml(item.name) + '</span>' +
            (item.version ? '<span class="mkt-badge">v' + escapeHtml(item.version) + '</span>' : '') +
          '</div>' +
          (item.author ? '<span class="mkt-card-author">by ' + escapeHtml(item.author) + '</span>' : '') +
          '<div class="mkt-card-desc">' + escapeHtml(item.description || '') + '</div>' +
          '<div class="mkt-card-foot">' +
            '<button type="button" class="mkt-apply-btn' + (isApplied ? ' is-applied' : '') + '">' + (isBusy ? '<svg class="riff-g-spinner sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" pathLength="100" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>' : (isApplied ? 'Applied' : 'Apply')) + '</button>' +
          '</div>' +
        '</div>';

      const img = card.querySelector('.mkt-cover');
      if (img) {
        img.addEventListener('error', () => { img.style.display = 'none'; });
      }
      const btn = card.querySelector('.mkt-apply-btn');
      if (btn) {
        btn.disabled = isBusy;
        btn.addEventListener('click', () => mktApply(item, btn));
      }
      frag.appendChild(card);
    });
    grid.appendChild(frag);
  }

  function mktCloseUndo() {
    if (mktTimer) { clearTimeout(mktTimer); mktTimer = null; }
    if (mktHideTimer) { clearTimeout(mktHideTimer); mktHideTimer = null; }
    const bar = document.getElementById('mkt-undo-bar');
    const fill = document.getElementById('mkt-undo-fill');
    if (fill) fill.classList.remove('running');
    if (!bar || bar.classList.contains('hidden')) return;
    bar.classList.add('leaving');
    mktHideTimer = setTimeout(() => {
      bar.classList.add('hidden');
      bar.classList.remove('leaving');
      mktHideTimer = null;
    }, 180);
  }

  function mktShowUndo(name) {
    if (mktTimer) { clearTimeout(mktTimer); mktTimer = null; }
    if (mktHideTimer) { clearTimeout(mktHideTimer); mktHideTimer = null; }
    const bar = document.getElementById('mkt-undo-bar');
    const text = document.getElementById('mkt-undo-text');
    const fill = document.getElementById('mkt-undo-fill');
    if (!bar || !text) return;
    text.textContent = 'Applied "' + name + '"';
    bar.classList.remove('hidden', 'leaving');
    if (fill) {
      fill.classList.remove('running');
      void fill.offsetWidth;
      fill.classList.add('running');
    }
    mktTimer = setTimeout(() => {
      mktSnap = null;
      mktCloseUndo();
    }, 3000);
  }

  var RECAP_REMOTE_HTML_URL = 'https://raw.githubusercontent.com/rootscripts/riffrecap/main/index.html';
  var RECAP_ARCHIVE_KEY = 'devsize_recap_archive';
  var RECAP_HTML_TEMPLATE_KEY = 'devsize_recap_html_template';
  var recapActivePeriod = 'monthly';
  var recapActiveStatsPayload = null;
  var _recapTemplateFetchPromise = null;

  function hasRecapListeningHistory() {
    if (typeof window.hasUserListeningHistory === 'function') {
      return Boolean(window.hasUserListeningHistory());
    }
    const hasListens = (raw) => {
      if (!raw) return false;
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.length > 0;
        if (parsed && typeof parsed === 'object') {
          return Object.keys(parsed).some((k) => {
            const v = parsed[k];
            if (typeof v === 'number') return v > 0;
            if (v && typeof v === 'object') return Number(v.plays || v.count || v.totalMs || 0) > 0 || Object.keys(v).length > 0;
            return Boolean(v);
          });
        }
      } catch (_) {}
      return false;
    };
    const hasArr = (raw) => {
      if (!raw) return false;
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) && parsed.length > 0;
      } catch (_) {
        return false;
      }
    };
    try {
      if (hasListens(localStorage.getItem('devsize_listens_v1'))) return true;
      if (hasListens(localStorage.getItem('listens_v1'))) return true;
      if (hasArr(localStorage.getItem('devsize_history'))) return true;
      if (hasArr(localStorage.getItem('history'))) return true;
      if (typeof window.getTrackStatsMap === 'function') {
        const statsMap = window.getTrackStatsMap();
        if (statsMap && typeof statsMap === 'object') {
          for (const k of Object.keys(statsMap)) {
            const entry = statsMap[k];
            if (entry && (Number(entry.plays) > 0 || Number(entry.totalMs) > 0)) return true;
          }
        }
      }
    } catch (_) {}
    return false;
  }

  function clearLeftoverRecapArchiveIfFreshUser() {
    if (hasRecapListeningHistory()) return false;
    const leftoverKeys = ['recapArchive', 'riff_recap_archive', 'devsize_recap_archive', 'riff_recap_log', RECAP_ARCHIVE_KEY];
    let cleared = false;
    try {
      leftoverKeys.forEach((k) => {
        if (localStorage.getItem(k) !== null) {
          localStorage.removeItem(k);
          cleared = true;
        }
        if (window.__RIFF_STORAGE_MAP__ && Object.prototype.hasOwnProperty.call(window.__RIFF_STORAGE_MAP__, k)) {
          delete window.__RIFF_STORAGE_MAP__[k];
          cleared = true;
        }
      });
      if (cleared && window.electronAPI && window.electronAPI.storageSaveBatch && window.__RIFF_STORAGE_MAP__) {
        window.electronAPI.storageSaveBatch(window.__RIFF_STORAGE_MAP__);
      }
    } catch (_) {}
    return cleared;
  }

  function getRecapArchiveMap() {
    if (!hasRecapListeningHistory()) {
      clearLeftoverRecapArchiveIfFreshUser();
      return {};
    }
    try {
      const raw = localStorage.getItem(RECAP_ARCHIVE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function saveRecapArchiveMap(map) {
    if (!map || typeof map !== 'object') return;
    try {
      const serialized = JSON.stringify(map);
      localStorage.setItem(RECAP_ARCHIVE_KEY, serialized);
      if (window.electronAPI && window.electronAPI.storageSaveBatch && window.__RIFF_STORAGE_MAP__) {
        window.__RIFF_STORAGE_MAP__[RECAP_ARCHIVE_KEY] = serialized;
        window.electronAPI.storageSaveBatch(window.__RIFF_STORAGE_MAP__);
      }
    } catch (_) {}
  }

  async function fetchOrGetCachedRecapHtmlTemplate() {
    if (_recapTemplateFetchPromise) return _recapTemplateFetchPromise;
    _recapTemplateFetchPromise = (async () => {
      try {
        const ctrl = new AbortController();
        const tId = setTimeout(() => ctrl.abort(), 6500);
        const res = await fetch(`${RECAP_REMOTE_HTML_URL}?_t=${Date.now()}`, { signal: ctrl.signal });
        clearTimeout(tId);
        if (res && res.ok) {
          const txt = await res.text();
          if (txt && txt.includes('<html')) {
            try { localStorage.setItem(RECAP_HTML_TEMPLATE_KEY, txt); } catch (_) {}
            return txt;
          }
        }
      } catch (_) {}
      try {
        const cached = localStorage.getItem(RECAP_HTML_TEMPLATE_KEY);
        if (cached && cached.includes('<html')) return cached;
      } catch (_) {}
      const archive = getRecapArchiveMap();
      for (const k of Object.keys(archive)) {
        if (archive[k] && typeof archive[k].html === 'string' && archive[k].html.includes('<html')) {
          return archive[k].html;
        }
      }
      return '';
    })().finally(() => {
      _recapTemplateFetchPromise = null;
    });
    return _recapTemplateFetchPromise;
  }

  function buildRenderedRecapHtmlSnapshot(templateHtml, stats) {
    if (!templateHtml || typeof templateHtml !== 'string') return '';
    if (!stats || typeof stats !== 'object') return templateHtml;
    const safeJsonPayload = JSON.stringify(stats).replace(/<\//g, '<\\/');
    const bootstrapScript = `<script>(function(){var d=${safeJsonPayload};window.__RIFF_RECAP_DATA__=d;function s(){try{window.postMessage({type:'riff-recap-data',payload:d},'*');}catch(_){}}if(document.readyState==='loading'){document.addEventListener('DOMContentLoaded',function(){s();setTimeout(s,120);});}else{s();setTimeout(s,120);}window.addEventListener('load',function(){s();setTimeout(s,200);});})();</script>`;
    const cleaned = templateHtml.replace(/<script>\(function\(\)\{var d=[\s\S]*?window\.__RIFF_RECAP_DATA__=[\s\S]*?<\/script>/g, '');
    if (cleaned.includes('</body>')) {
      return cleaned.replace('</body>', `${bootstrapScript}</body>`);
    }
    return cleaned + bootstrapScript;
  }

  function persistRecapToArchive(stats, templateHtml) {
    if (!stats || !stats.isEligible || !(stats.playedTrackCount >= 15)) return null;
    const periodId = String(stats.periodId || '');
    if (!periodId) return null;
    const archive = getRecapArchiveMap();
    const existing = archive[periodId] || {};
    const baseHtml = templateHtml || existing.html || localStorage.getItem(RECAP_HTML_TEMPLATE_KEY) || '';
    const renderedHtml = baseHtml ? buildRenderedRecapHtmlSnapshot(baseHtml, stats) : '';
    const cover = stats.cover
      || (stats.topTracks && stats.topTracks[0] && stats.topTracks[0].cover)
      || (stats.topArtists && stats.topArtists[0] && stats.topArtists[0].cover)
      || existing.cover
      || '';
    const entry = {
      id: periodId,
      period: stats.period || (/^\d{4}$/.test(periodId) ? 'yearly' : 'monthly'),
      cardTitle: stats.cardTitle || (/^\d{4}$/.test(periodId) ? `RECAP ${periodId}` : periodId),
      periodLabel: stats.periodLabel || '',
      cover,
      savedAt: existing.savedAt || Date.now(),
      updatedAt: Date.now(),
      data: stats,
      html: renderedHtml
    };
    archive[periodId] = entry;
    saveRecapArchiveMap(archive);
    return entry;
  }

  async function backfillMissedRecapsToArchive() {
    if (typeof window.getEligibleRecapPeriodIds !== 'function') return;
    const archive = getRecapArchiveMap();
    let changed = false;
    Object.keys(archive).forEach(k => {
      const item = archive[k];
      const count = Number(item && item.data && (item.data.playedTrackCount || item.data.totalPlayEvents || (Array.isArray(item.data.topTracks) ? item.data.topTracks.length : 0))) || 0;
      if (count < 15 && (!item || !item.data || !item.data.isEligible)) {
        delete archive[k];
        changed = true;
      }
    });
    if (changed) saveRecapArchiveMap(archive);

    const eligibleStatsList = window.getEligibleRecapPeriodIds();
    if (!Array.isArray(eligibleStatsList) || eligibleStatsList.length === 0) return;

    const needsTemplate = eligibleStatsList.some(st => {
      const ex = archive[st.periodId];
      return !ex || !ex.html || !ex.html.includes('<html');
    });
    const templateHtml = needsTemplate ? await fetchOrGetCachedRecapHtmlTemplate() : (localStorage.getItem(RECAP_HTML_TEMPLATE_KEY) || '');

    for (const st of eligibleStatsList) {
      if (!st || !st.periodId || !st.isEligible || !(st.playedTrackCount >= 15)) continue;
      const existing = archive[st.periodId];
      if (!existing || !existing.data || !existing.html) {
        persistRecapToArchive(st, templateHtml);
      }
    }
  }
  window.backfillMissedRecapsToArchive = backfillMissedRecapsToArchive;

  function renderAccountRecapsArchive() {
    const section = document.getElementById('account-recaps-section');
    const grid = document.getElementById('account-recaps-grid');
    if (!section || !grid) return;
    const archive = getRecapArchiveMap();
    const entries = Object.values(archive).filter(item => {
      if (!item || !item.id || !item.data) return false;
      const d = item.data;
      const eligible = Boolean(d.isEligible || (Number(d.playedTrackCount) >= 15));
      return eligible && Array.isArray(d.topTracks) && d.topTracks.length > 0;
    });

    if (entries.length === 0) {
      grid.innerHTML = '';
      section.classList.add('hidden');
      return;
    }

    entries.sort((a, b) => {
      const aYearly = /^\d{4}$/.test(String(a.id));
      const bYearly = /^\d{4}$/.test(String(b.id));
      if (aYearly !== bYearly) return aYearly ? -1 : 1;
      return String(b.id).localeCompare(String(a.id));
    });

    section.classList.remove('hidden');
    grid.innerHTML = '';
    const frag = document.createDocumentFragment();
    const watchText = typeof t === 'function' ? t('Click to watch') : 'Click to watch';

    entries.forEach(item => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'account-recap-card';
      card.dataset.recapId = String(item.id);
      const cover = String(item.cover || (item.data && item.data.cover) || (item.data && item.data.topTracks && item.data.topTracks[0] && item.data.topTracks[0].cover) || '').trim();
      const rawTitle = String(item.cardTitle || (item.data && item.data.cardTitle) || item.id).toUpperCase();
      card.innerHTML = `
        <div class="account-recap-card-bg">
          ${cover ? `<img class="account-recap-card-img" src="${escapeHtml(cover)}" alt="" loading="lazy" draggable="false">` : ''}
        </div>
        <div class="account-recap-card-shade"></div>
        <div class="account-recap-card-hover">
          <span class="account-recap-card-watch">${escapeHtml(watchText)}</span>
        </div>
        <span class="account-recap-card-title">${escapeHtml(rawTitle)}</span>
      `;
      const img = card.querySelector('.account-recap-card-img');
      if (img) {
        img.addEventListener('error', () => { img.remove(); });
      }
      card.addEventListener('click', () => {
        if (typeof closeSettingsModal === 'function') closeSettingsModal();
        openRiffRecapStory(item.id);
      });
      frag.appendChild(card);
    });
    grid.appendChild(frag);
  }
  window.renderAccountRecapsArchive = renderAccountRecapsArchive;

  function getRecapSeenStorageKey(period) {
    if (typeof window.resolveRecapPeriodSpec === 'function') {
      const spec = window.resolveRecapPeriodSpec(period);
      if (spec && spec.periodId) {
        return `riff_recap_seen_${spec.periodId}`;
      }
    }
    const now = new Date();
    const isYearly = period === 'yearly' || now.getMonth() === 11;
    if (isYearly) {
      return `riff_recap_seen_yearly_${now.getFullYear()}`;
    }
    return `riff_recap_seen_monthly_${now.getFullYear()}_${now.getMonth()}`;
  }

  function markRecapPeriodSeen(period) {
    try {
      const key = getRecapSeenStorageKey(period);
      localStorage.setItem(key, '1');
      if (window.electronAPI && window.electronAPI.storageSaveBatch && window.__RIFF_STORAGE_MAP__) {
        window.__RIFF_STORAGE_MAP__[key] = '1';
        window.electronAPI.storageSaveBatch(window.__RIFF_STORAGE_MAP__);
      }
    } catch (_) {}
  }

  function ensureRecapInviteBannerPC() {
    let banner = document.getElementById('riff-recap-pc-banner');
    if (banner) return banner;
    banner = document.createElement('div');
    banner.id = 'riff-recap-pc-banner';
    banner.className = 'riff-recap-pc-banner hidden';
    banner.innerHTML = `
      <div class="riff-recap-halftone-bg" aria-hidden="true">
        <span class="riff-recap-dot dot-1"></span>
        <span class="riff-recap-dot dot-2"></span>
        <span class="riff-recap-dot dot-3"></span>
        <span class="riff-recap-halftone-pattern"></span>
      </div>
      <div class="riff-recap-pc-content">
        <div class="riff-recap-pc-left">
          <img class="riff-recap-bare-logo" src="../../assets/riff.svg" alt="Riff" draggable="false">
          <div class="riff-recap-text-col">
            <span class="riff-recap-badge" id="riff-recap-pc-period">2026 YEARLY RECAP</span>
            <h3 class="riff-recap-title" data-i18n>Your Riff Recap is here</h3>
            <p class="riff-recap-sub" id="riff-recap-pc-sub" data-i18n>See your top tracks, artists, and presets.</p>
          </div>
        </div>
        <div class="riff-recap-pc-actions">
          <button type="button" class="riff-recap-btn-later" id="btn-recap-pc-later" data-i18n>Later</button>
          <button type="button" class="riff-recap-btn-watch" id="btn-recap-pc-watch" data-i18n>Watch</button>
        </div>
      </div>
    `;
    document.body.appendChild(banner);
    banner.querySelector('#btn-recap-pc-later').addEventListener('click', () => {
      dismissRecapInvite(true);
    });
    banner.querySelector('#btn-recap-pc-watch').addEventListener('click', () => {
      dismissRecapInvite(true);
      openRiffRecapStory(recapActivePeriod);
    });
    return banner;
  }

  function showRecapInvite(period = 'monthly') {
    const spec = typeof window.resolveRecapPeriodSpec === 'function'
      ? window.resolveRecapPeriodSpec(period)
      : { period: (period === 'yearly' || new Date().getMonth() === 11) ? 'yearly' : 'monthly', periodId: period, periodLabel: period === 'yearly' ? '2026 Yearly Recap' : 'Monthly Recap' };
    const stats = typeof window.computeRecapStats === 'function' ? window.computeRecapStats(spec.periodId || period) : null;
    if (!stats || !stats.isEligible || !(stats.playedTrackCount >= 15)) {
      return false;
    }
    recapActivePeriod = spec.periodId || spec.period;
    recapActiveStatsPayload = stats;
    markRecapPeriodSeen(recapActivePeriod);
    fetchOrGetCachedRecapHtmlTemplate().then(tpl => {
      if (tpl) {
        persistRecapToArchive(stats, tpl);
        renderAccountRecapsArchive();
      }
    }).catch(() => {});
    const banner = ensureRecapInviteBannerPC();
    const periodEl = banner.querySelector('#riff-recap-pc-period');
    const subEl = banner.querySelector('#riff-recap-pc-sub');
    if (periodEl) {
      periodEl.textContent = stats.periodLabel || (spec.period === 'yearly' ? '2026 Yearly Recap' : 'Monthly Recap');
    }
    if (subEl) {
      subEl.textContent = typeof t === 'function' ? t('See your top tracks, artists, and presets.') : 'See your top tracks, artists, and presets.';
    }
    banner.classList.remove('hidden');
    requestAnimationFrame(() => banner.classList.add('visible'));
    return true;
  }
  window.showRecapInvite = showRecapInvite;

  function dismissRecapInvite(markSeen = true) {
    if (markSeen) {
      markRecapPeriodSeen(recapActivePeriod);
    }
    const banner = document.getElementById('riff-recap-pc-banner');
    if (banner) {
      banner.classList.remove('visible');
      setTimeout(() => banner.classList.add('hidden'), 220);
    }
  }

  function closeRiffRecapStory() {
    const overlay = document.getElementById('riff-recap-story-overlay');
    const wasOpen = Boolean(overlay);
    if (overlay) overlay.remove();
    if (!wasOpen) return;
    if (el.nativeAudio) {
      el.nativeAudio.muted = false;
      try {
        el.nativeAudio.pause();
        el.nativeAudio.currentTime = 0;
        el.nativeAudio.removeAttribute('src');
        el.nativeAudio.load();
      } catch (_) {}
    }
    if (typeof window.stopAndResetPlayback === 'function') {
      window.stopAndResetPlayback();
    } else {
      state.currentTrack = null;
      state.isPlaying = false;
      state.isLoadingTrack = false;
      document.body.classList.remove('is-playing');
      if (typeof updateNowPlayingUI === 'function') updateNowPlayingUI(null);
      if (typeof updatePlayPauseButton === 'function') updatePlayPauseButton(false, false);
    }
  }
  window.closeRiffRecapStory = closeRiffRecapStory;

  async function openRiffRecapStory(period = 'monthly') {
    const existing = document.getElementById('riff-recap-story-overlay');
    if (existing) existing.remove();

    const archive = getRecapArchiveMap();
    const spec = typeof window.resolveRecapPeriodSpec === 'function'
      ? window.resolveRecapPeriodSpec(period)
      : { periodId: String(period || 'monthly'), period };
    const periodId = String(spec.periodId || period || '');
    const archivedEntry = archive[periodId] || archive[String(period)] || null;

    let stats = typeof window.computeRecapStats === 'function'
      ? window.computeRecapStats(periodId || period)
      : null;

    if ((!stats || !stats.isEligible || !(stats.playedTrackCount >= 15)) && archivedEntry && archivedEntry.data) {
      stats = archivedEntry.data;
    }

    if (!stats || !stats.isEligible || !(stats.playedTrackCount >= 15)) {
      return false;
    }

    if (el.viewSettings && el.viewSettings.classList.contains('active') && typeof closeSettingsModal === 'function') {
      closeSettingsModal();
    }

    recapActivePeriod = periodId || period;
    recapActiveStatsPayload = stats;
    markRecapPeriodSeen(recapActivePeriod);

    const overlay = document.createElement('div');
    overlay.id = 'riff-recap-story-overlay';
    overlay.className = 'riff-recap-story-overlay';

    let htmlDoc = (archivedEntry && typeof archivedEntry.html === 'string' && archivedEntry.html.includes('<html'))
      ? archivedEntry.html
      : '';

    if (!htmlDoc) {
      const templateHtml = await fetchOrGetCachedRecapHtmlTemplate();
      if (templateHtml) {
        const saved = persistRecapToArchive(stats, templateHtml);
        htmlDoc = (saved && saved.html) ? saved.html : buildRenderedRecapHtmlSnapshot(templateHtml, stats);
        renderAccountRecapsArchive();
      }
    } else {
      persistRecapToArchive(stats, htmlDoc);
      renderAccountRecapsArchive();
    }

    if (!htmlDoc) {
      overlay.innerHTML = `
        <div class="riff-recap-error-screen">
          <button type="button" class="riff-recap-error-close" id="btn-recap-error-close" aria-label="Close">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M18.4765 4.46967C18.7694 4.17683 19.2442 4.1768 19.5371 4.46967C19.8299 4.76255 19.8299 5.23734 19.5371 5.53022L13.0634 12.0029L19.5302 18.4697C19.823 18.7626 19.8231 19.2374 19.5302 19.5302C19.2374 19.8231 18.7626 19.823 18.4697 19.5302L12.0029 13.0634L5.53705 19.5302C5.24417 19.823 4.76938 19.823 4.47651 19.5302C4.18363 19.2373 4.18367 18.7626 4.47651 18.4697L10.9423 12.0029L4.46967 5.53022C4.17678 5.23732 4.17678 4.76256 4.46967 4.46967C4.76256 4.17678 5.23732 4.17678 5.53022 4.46967L12.0029 10.9423L18.4765 4.46967Z"/></svg>
          </button>
          <span class="riff-recap-error-text">Couldn't load Riff Recap.</span>
        </div>
      `;
      document.body.appendChild(overlay);
      overlay.querySelector('#btn-recap-error-close').addEventListener('click', () => closeRiffRecapStory());
      return false;
    }

    const iframe = document.createElement('iframe');
    iframe.id = 'riff-recap-iframe';
    iframe.className = 'riff-recap-iframe';
    iframe.setAttribute('allow', 'autoplay');
    iframe.srcdoc = htmlDoc;
    overlay.appendChild(iframe);
    document.body.appendChild(overlay);

    const sendPayload = () => {
      try {
        if (iframe.contentWindow) {
          iframe.contentWindow.postMessage({ type: 'riff-recap-data', payload: stats }, '*');
        }
      } catch (_) {}
    };
    iframe.addEventListener('load', () => {
      sendPayload();
      setTimeout(sendPayload, 250);
    });
    return true;
  }
  window.openRiffRecapStory = openRiffRecapStory;

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.getElementById('riff-recap-story-overlay')) {
      closeRiffRecapStory();
    }
  });

  window.addEventListener('message', (e) => {
    const data = e && e.data;
    if (!data || typeof data !== 'object' || typeof data.type !== 'string') return;
    if (data.type === 'riff-recap-ready') {
      const iframe = document.getElementById('riff-recap-iframe');
      const stats = recapActiveStatsPayload || (typeof window.computeRecapStats === 'function' ? window.computeRecapStats(recapActivePeriod) : null);
      if (iframe && iframe.contentWindow && stats) {
        iframe.contentWindow.postMessage({ type: 'riff-recap-data', payload: stats }, '*');
      }
    } else if (data.type === 'riff-recap-play') {
      const tr = data.track;
      if (tr && typeof window.playTrack === 'function') {
        const matchFromHist = (state.history || []).find(h => h && ((tr.id && h.id === tr.id) || (h.title === tr.title && h.artist === tr.artist)));
        const target = matchFromHist || {
          id: tr.id || '',
          title: tr.title || 'Untitled',
          artist: tr.artist || '',
          thumbnail: tr.cover || tr.thumbnail || '',
          cover: tr.cover || tr.thumbnail || '',
          url: tr.url || '',
          platform: tr.platform || state.platform || 'ytmusic'
        };
        const audio = el.nativeAudio;
        const seekRatio = (typeof data.progress === 'number' && data.progress > 0 && data.progress < 1) ? data.progress : 0.45;
        const wantsMidSeek = data.seekMiddle !== false;
        const bindRecapMidSeek = () => {
          if (!audio) return;
          if (audio._recapSeekHandler) {
            audio.removeEventListener('loadedmetadata', audio._recapSeekHandler);
            audio.removeEventListener('canplay', audio._recapSeekHandler);
            audio._recapSeekHandler = null;
          }
          const onReady = () => {
            if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
            audio.currentTime = Math.floor(audio.duration * seekRatio);
            if (audio._recapSeekHandler) {
              audio.removeEventListener('loadedmetadata', audio._recapSeekHandler);
              audio.removeEventListener('canplay', audio._recapSeekHandler);
              audio._recapSeekHandler = null;
            }
          };
          audio._recapSeekHandler = onReady;
          audio.addEventListener('loadedmetadata', onReady);
          audio.addEventListener('canplay', onReady);
        };

        if (!state.currentTrack || !isSameTrack(state.currentTrack, target)) {
          if (wantsMidSeek) bindRecapMidSeek();
          window.playTrack(target, [target], 0, 'recap');
        } else {
          if ((data.seekMiddle || typeof data.progress === 'number') && audio) {
            if (Number.isFinite(audio.duration) && audio.duration > 0) {
              audio.currentTime = Math.floor(audio.duration * seekRatio);
            } else {
              bindRecapMidSeek();
            }
          }
          if (audio && audio.paused && typeof window.playSmooth === 'function') {
            window.playSmooth();
          }
        }
      }
    } else if (data.type === 'riff-recap-mute') {
      if (el.nativeAudio) {
        el.nativeAudio.muted = Boolean(data.muted);
      }
    } else if (data.type === 'riff-recap-close') {
      closeRiffRecapStory();
    }
  });

  function initRecapDevTriggerAndAutoCheck() {
    let clickCount = 0;
    let firstClickTs = 0;
    const bindVersionEl = (node) => {
      if (!node || node._recapDevBound) return;
      node._recapDevBound = true;
      node.style.cursor = 'default';
      node.addEventListener('click', () => {
        const now = Date.now();
        if (now - firstClickTs > 2500) {
          clickCount = 0;
          firstClickTs = now;
        }
        if (clickCount === 0) firstClickTs = now;
        clickCount++;
        if (clickCount >= 5) {
          clickCount = 0;
          firstClickTs = 0;
          const curMonth = new Date().getMonth();
          const targetPeriod = curMonth === 11 ? 'yearly' : 'monthly';
          if (typeof window.isRecapPeriodEligible === 'function' && !window.isRecapPeriodEligible(targetPeriod)) {
            if (typeof showToast === 'function') {
              showToast(typeof t === 'function' ? t('Listen to at least 15 tracks to unlock Recap') : 'Listen to at least 15 tracks to unlock Recap');
            }
            return;
          }
          if (typeof closeSettingsModal === 'function') closeSettingsModal();
          showRecapInvite(targetPeriod);
        }
      });
    };
    ['about-version', 'about-banner-version'].forEach(id => bindVersionEl(document.getElementById(id)));
    document.querySelectorAll('.settings-version-tag, .riff-hero-banner-version').forEach(bindVersionEl);

    clearLeftoverRecapArchiveIfFreshUser();

    const runRecapAutoBackfill = async () => {
      clearLeftoverRecapArchiveIfFreshUser();
      await backfillMissedRecapsToArchive();
      renderAccountRecapsArchive();
      const now = new Date();
      if (now.getMonth() === 11 || (now.getMonth() === 0 && now.getDate() <= 10)) {
        const yPeriod = now.getMonth() === 0 ? String(now.getFullYear() - 1) : String(now.getFullYear());
        if (typeof window.isRecapPeriodEligible === 'function' && window.isRecapPeriodEligible(yPeriod)) {
          const yKey = getRecapSeenStorageKey(yPeriod);
          if (!localStorage.getItem(yKey) && !localStorage.getItem('riff_recap_seen_yearly_2026') && !localStorage.getItem(`riff_recap_seen_year_${yPeriod}`)) {
            showRecapInvite(yPeriod);
          }
        }
        return;
      }
      if (now.getDate() <= 5) {
        const prevMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        const mPeriod = `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, '0')}`;
        if (typeof window.isRecapPeriodEligible === 'function' && window.isRecapPeriodEligible(mPeriod)) {
          const mKey = getRecapSeenStorageKey(mPeriod);
          if (!localStorage.getItem(mKey) && !localStorage.getItem(`riff_recap_seen_month_${now.getFullYear()}_${now.getMonth()}`)) {
            showRecapInvite(mPeriod);
          }
        }
      }
    };
    setTimeout(() => {
      if (typeof requestIdleCallback === 'function') {
        requestIdleCallback(() => { runRecapAutoBackfill(); }, { timeout: 2000 });
      } else {
        setTimeout(runRecapAutoBackfill, 0);
      }
    }, 3500);
  }
  initRecapDevTriggerAndAutoCheck();

  async function mktApply(item, btn) {
    if (!item || !item.download_url || mktState.busy.has(item.id)) return;
    mktState.busy.add(item.id);
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<svg class="riff-g-spinner sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" pathLength="100" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>';
    }
    try {
      const content = await mktFetch(item.download_url);
      if (!content) throw new Error('Empty file');

      if (item.type === 'themes') {
        if (!window.electronAPI || !window.electronAPI.installThemeRaw) throw new Error('Unavailable');
        const before = await window.electronAPI.listThemes();
        const prevEnabled = before.filter((x) => x.enabled).map((x) => x.id);
        const existing = before.find((x) =>
          (x.marketId && String(x.marketId) === item.id) ||
          (x.name && x.name.toLowerCase() === item.name.toLowerCase())
        ) || null;
        window.electronAPI.disableAllThemes();
        const saved = await window.electronAPI.installThemeRaw({
          id: existing ? existing.id : '',
          css: content,
          name: item.name,
          author: item.author,
          description: item.description,
          enabled: true,
          marketId: item.id
        });
        if (!saved) throw new Error('Install failed');
        mktState.themes = await window.electronAPI.listThemes();
        if (typeof loadCustomThemes === 'function') await loadCustomThemes();
        else if (typeof applyCustomStyles === 'function') applyCustomStyles();
        if (typeof renderThemeCards === 'function') renderThemeCards();
        mktSnap = {
          type: 'themes',
          id: saved.id,
          name: item.name,
          existed: !!existing,
          prevCss: existing ? existing.css : null,
          prevMeta: existing ? { name: existing.name, author: existing.author, description: existing.description, marketId: existing.marketId } : null,
          prevEnabled
        };
      } else {
        if (!window.electronAPI || !window.electronAPI.installPluginRaw) throw new Error('Unavailable');
        const before = await window.electronAPI.listPlugins();
        const fname = mktFile(item);
        const existing = before.find((x) =>
          (x.file && x.file.toLowerCase() === fname.toLowerCase()) ||
          (x.name && x.name.toLowerCase() === item.name.toLowerCase())
        ) || null;
        const targetFile = existing ? existing.file : fname;
        if (existing) stopPlugin(existing, true);
        const saved = await window.electronAPI.installPluginRaw({
          file: targetFile,
          code: content,
          enabled: true
        });
        if (!saved) throw new Error('Install failed');
        pluginsCache = await window.electronAPI.listPlugins();
        const live = pluginsCache.find((x) => x.file === saved.file) || saved;
        runPlugin(live);
        renderPluginCards();
        mktSnap = {
          type: 'plugins',
          file: saved.file,
          name: item.name,
          existed: !!existing,
          prevEnabled: existing ? !!existing.enabled : false,
          prevCode: existing ? existing.code : null,
          plugin: live
        };
      }

      mktShowUndo(item.name);
    } catch (err) {
      showToast('Failed to apply ' + item.name, 'error');
    } finally {
      mktState.busy.delete(item.id);
      mktRender();
    }
  }

  async function mktUndo() {
    if (!mktSnap) return;
    const snap = mktSnap;
    mktSnap = null;
    mktCloseUndo();
    try {
      if (snap.type === 'themes') {
        window.electronAPI.disableAllThemes();
        if (snap.existed && snap.prevCss !== null) {
          await window.electronAPI.installThemeRaw({
            id: snap.id,
            css: snap.prevCss,
            name: snap.prevMeta.name,
            author: snap.prevMeta.author,
            description: snap.prevMeta.description,
            enabled: false,
            marketId: snap.prevMeta.marketId
          });
        } else {
          window.electronAPI.removeTheme(snap.id);
        }
        snap.prevEnabled.forEach((id) => window.electronAPI.setThemeEnabled(id, true));
        mktState.themes = await window.electronAPI.listThemes();
        if (typeof loadCustomThemes === 'function') await loadCustomThemes();
        else if (typeof applyCustomStyles === 'function') applyCustomStyles();
        if (typeof renderThemeCards === 'function') renderThemeCards();
      } else {
        stopPlugin(snap.plugin || { file: snap.file, name: snap.name }, true);
        if (snap.existed && snap.prevCode !== null) {
          const restored = await window.electronAPI.installPluginRaw({
            file: snap.file,
            code: snap.prevCode,
            enabled: snap.prevEnabled
          });
          pluginsCache = await window.electronAPI.listPlugins();
          if (snap.prevEnabled) {
            const live = pluginsCache.find((x) => x.file === snap.file) || restored;
            runPlugin(live);
          }
        } else {
          window.electronAPI.removePlugin(snap.file);
          pluginsCache = await window.electronAPI.listPlugins();
        }
        renderPluginCards();
      }
      mktRender();
      showToast('Reverted', 'info');
    } catch (_) {
      showToast('Failed to undo', 'error');
    }
  }

  function mktInit() {
    const tabsEl = document.getElementById('mkt-tabs');
    if (tabsEl) {
      tabsEl.addEventListener('click', (e) => {
        const b = e.target.closest('.mkt-tab[data-mkt-tab]');
        if (b) mktTab(b.dataset.mktTab);
      });
    }
    const undoBtn = document.getElementById('mkt-undo-btn');
    if (undoBtn) undoBtn.addEventListener('click', () => mktUndo());
  }

  window.mktLoad = mktLoad;
  window.mktRender = mktRender;
  window.mktApply = mktApply;
  window.mktUndo = mktUndo;
  window.mktTab = mktTab;

  function getQuickSearchState() {
    if (!quickSearchState || typeof quickSearchState !== 'object') {
      quickSearchState = {
        open: false,
        syncingHistory: false,
        panel: null,
        origParent: null,
        origNext: null,
        debounceTimer: null,
        token: 0,
        query: '',
        filter: 'all',
        loading: false,
        error: '',
        tracks: [],
        artists: [],
        albums: [],
        playlists: []
      };
    }
    return quickSearchState;
  }

  var quickSearchState = getQuickSearchState();

  function isQuickSearchOpen() {
    const qs = getQuickSearchState();
    return Boolean(qs && qs.open);
  }

  function getQuickSearchResultsHost() {
    let host = document.getElementById('quick-search-results');
    if (!host) {
      const dialog = el.quickSearchDialog || document.getElementById('quick-search-dialog');
      if (dialog) {
        host = document.createElement('div');
        host.id = 'quick-search-results';
        host.className = 'quick-search-results hidden';
        dialog.appendChild(host);
      }
    }
    return host;
  }

  function filterQuickSearchHistory(query) {
    const host = el.quickSearchHistory || document.getElementById('quick-search-history');
    if (!host) return;
    const panel = host.querySelector('.search-history-panel');
    if (!panel) return;
    const term = (query || '').trim().toLowerCase();
    let visible = 0;
    panel.querySelectorAll('.sh-row').forEach((row) => {
      if (!term) {
        row.style.display = '';
        visible++;
      } else {
        const match = (row.textContent || '').toLowerCase().includes(term);
        row.style.display = match ? '' : 'none';
        if (match) visible++;
      }
    });
    panel.classList.toggle('qs-no-matches', visible === 0);
    host.classList.toggle('qs-no-matches', visible === 0);
  }

  function extractQuickSearchArtists(query, tracks, albums, apiArtists) {
    const qLower = String(query || '').trim().toLowerCase();
    const map = new Map();
    const pushArtist = (name, thumb, verified) => {
      const clean = String(name || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!map.has(key)) {
        map.set(key, { name: clean, thumb: thumb || '', verified: !!verified });
      } else {
        const cur = map.get(key);
        if (!cur.thumb && thumb) cur.thumb = thumb;
        if (verified) cur.verified = true;
      }
    };
    if (Array.isArray(apiArtists)) {
      apiArtists.forEach((a) => {
        if (!a) return;
        pushArtist(a.name || a.title, a.avatar || a.image || a.thumbnail || a.cover || '', !!a.verified);
      });
    }
    if (Array.isArray(tracks)) {
      tracks.forEach((tr) => {
        if (!tr || !tr.artist) return;
        const thumb = tr.artistImage || tr.artistAvatar || (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(tr) : (tr.thumbnail || tr.cover || ''));
        const parts = String(tr.artist).split(/\s*(?:,|&|feat\.|ft\.|×)\s*/i);
        parts.forEach((p, idx) => {
          if (idx < 2) pushArtist(p, thumb, false);
        });
      });
    }
    if (Array.isArray(albums)) {
      albums.forEach((alb) => {
        if (!alb || !alb.artist) return;
        pushArtist(alb.artist, alb.cover || '', false);
      });
    }
    const list = Array.from(map.values());
    list.sort((a, b) => {
      const aExact = a.name.toLowerCase() === qLower ? 2 : (a.name.toLowerCase().includes(qLower) ? 1 : 0);
      const bExact = b.name.toLowerCase() === qLower ? 2 : (b.name.toLowerCase().includes(qLower) ? 1 : 0);
      return bExact - aExact;
    });
    return list.slice(0, 8);
  }

  function renderQuickSearchResults() {
    const resultsHost = getQuickSearchResultsHost();
    if (!resultsHost) return;
    if (!quickSearchState.query) {
      resultsHost.classList.add('hidden');
      resultsHost.innerHTML = '';
      return;
    }

    resultsHost.classList.remove('hidden');
    resultsHost.innerHTML = '';

    const chips = [
      { key: 'all', label: typeof t === 'function' ? t('All') : 'All' },
      { key: 'songs', label: typeof t === 'function' ? t('Songs') : 'Songs' },
      { key: 'artists', label: typeof t === 'function' ? t('Artists') : 'Artists' },
      { key: 'albums', label: typeof t === 'function' ? t('Albums') : 'Albums' },
      { key: 'playlists', label: typeof t === 'function' ? t('Playlists') : 'Playlists' }
    ];

    const chipsBar = document.createElement('div');
    chipsBar.className = 'qs-filter-chips';
    chips.forEach((ch) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'qs-chip' + (quickSearchState.filter === ch.key ? ' active' : '');
      btn.textContent = ch.label;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        quickSearchState.filter = ch.key;
        renderQuickSearchResults();
      });
      chipsBar.appendChild(btn);
    });

    const qsPlatGroup = document.createElement('div');
    qsPlatGroup.className = 'qs-platform-chips';
    const activeQsPlat = getActiveSearchPlatform();
    getSearchPlatformDefs().forEach((p) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'qs-platform-chip' + (activeQsPlat === p.key ? ' active' : '');
      btn.setAttribute('data-platform', p.key);
      btn.innerHTML = p.iconHtml;
      const lbl = typeof t === 'function' ? t(p.label) : p.label;
      btn.setAttribute('data-tooltip', lbl);
      btn.setAttribute('aria-label', lbl);
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        try { localStorage.setItem('riff_search_platform', p.key); } catch (_) {}
        syncSearchPlatformChipsUI(p.key);
        if (quickSearchState.query && quickSearchState.query.trim()) {
          executeQuickSearch(quickSearchState.query);
        } else {
          renderQuickSearchResults();
        }
      });
      qsPlatGroup.appendChild(btn);
    });
    chipsBar.appendChild(qsPlatGroup);

    resultsHost.appendChild(chipsBar);

    const body = document.createElement('div');
    body.className = 'qs-results-body';
    resultsHost.appendChild(body);

    const hasAny = quickSearchState.tracks.length > 0 ||
      quickSearchState.artists.length > 0 ||
      quickSearchState.albums.length > 0 ||
      quickSearchState.playlists.length > 0;

    if (quickSearchState.loading && !hasAny) {
      body.innerHTML = buildTrackListSkeletonHtml(4);
      return;
    }

    if (quickSearchState.error && !hasAny) {
      const errEl = document.createElement('div');
      errEl.className = 'qs-status';
      errEl.textContent = quickSearchState.error;
      body.appendChild(errEl);
      return;
    }

    const filter = quickSearchState.filter || 'all';
    const frag = document.createDocumentFragment();
    let renderedCount = 0;

    const addSectionLabel = (text) => {
      if (filter !== 'all') return;
      const lbl = document.createElement('div');
      lbl.className = 'qs-section-label';
      lbl.textContent = text;
      frag.appendChild(lbl);
    };

    const showArtists = (filter === 'all' || filter === 'artists') && quickSearchState.artists.length > 0;
    if (showArtists) {
      addSectionLabel(typeof t === 'function' ? t('Artists') : 'Artists');
      const items = filter === 'all' ? quickSearchState.artists.slice(0, 3) : quickSearchState.artists;
      items.forEach((artist) => {
        renderedCount++;
        const row = document.createElement('div');
        row.className = 'qs-row qs-row-artist';
        row.innerHTML = `
          <div class="qs-thumb round">
            ${artist.thumb ? `<img src="${escapeHtml(artist.thumb)}" alt="" loading="lazy" onerror="this.remove()">` : '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" d="M12 2.25a5.25 5.25 0 100 10.5 5.25 5.25 0 000-10.5zm-7.5 16.5a7.5 7.5 0 0115 0v.75a.75.75 0 01-.75.75h-13.5a.75.75 0 01-.75-.75v-.75z" clip-rule="evenodd"/></svg>'}
          </div>
          <div class="qs-info">
            <div class="qs-title"><span>${escapeHtml(artist.name)}</span>${artist.verified && typeof VERIFIED_CHECK_SVG !== 'undefined' ? VERIFIED_CHECK_SVG : ''}</div>
            <div class="qs-sub">${escapeHtml(typeof t === 'function' ? t('Artist') : 'Artist')}</div>
          </div>
        `;
        row.addEventListener('click', () => {
          if (typeof recordSearchArtist === 'function') recordSearchArtist(artist.name, artist.thumb, artist.verified);
          if (typeof recordSearchQuery === 'function') recordSearchQuery(quickSearchState.query, artist.thumb);
          closeQuickSearch();
          if (typeof openArtistProfile === 'function') openArtistProfile(artist.name);
        });
        frag.appendChild(row);
      });
    }

    const showTracks = (filter === 'all' || filter === 'songs') && quickSearchState.tracks.length > 0;
    if (showTracks) {
      addSectionLabel(typeof t === 'function' ? t('Songs') : 'Songs');
      const items = filter === 'all' ? quickSearchState.tracks.slice(0, 6) : quickSearchState.tracks;
      items.forEach((tr, idx) => {
        renderedCount++;
        const thumb = typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(tr) : (tr.thumbnail || tr.cover || '');
        const explicit = typeof isTrackExplicit === 'function' && isTrackExplicit(tr);
        const durText = tr.duration && typeof formatDuration === 'function' ? formatDuration(tr.duration) : '';
        const row = document.createElement('div');
        row.className = 'qs-row qs-row-track';
        row.innerHTML = `
          <div class="qs-thumb">
            ${thumb ? `<img src="${escapeHtml(thumb)}" alt="" loading="lazy" onerror="this.remove()">` : '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M19.5 3.75v11.25a3.75 3.75 0 11-2.25-3.435V6.75h-9v10.5A3.75 3.75 0 116 13.815V3a.75.75 0 01.75-.75h12a.75.75 0 01.75.75z"/></svg>'}
          </div>
          <div class="qs-info">
            <div class="qs-title"><span>${escapeHtml(tr.title || 'Untitled')}</span>${explicit ? '<span class="explicit-badge">E</span>' : ''}</div>
            <div class="qs-sub">${escapeHtml(tr.artist || 'Unknown artist')}</div>
          </div>
          ${durText ? `<span class="qs-dur">${escapeHtml(durText)}</span>` : ''}
        `;
        row.addEventListener('click', () => {
          const exactList = quickSearchState.tracks.map(x => ({ ...x, exact: true, source: x.platform || state.platform }));
          state.currentTrackContext = 'search';
          if (typeof recordSearchTrack === 'function') recordSearchTrack(tr);
          if (typeof recordSearchQuery === 'function') recordSearchQuery(quickSearchState.query, thumb);
          closeQuickSearch();
          playTrack(exactList[idx], exactList, idx, 'search');
        });
        row.addEventListener('contextmenu', (e) => {
          if (typeof openTrackContextMenu === 'function') openTrackContextMenu(e, tr, { row, index: idx });
        });
        frag.appendChild(row);
      });
    }

    const showAlbums = (filter === 'all' || filter === 'albums') && quickSearchState.albums.length > 0;
    if (showAlbums) {
      addSectionLabel(typeof t === 'function' ? t('Albums') : 'Albums');
      const items = filter === 'all' ? quickSearchState.albums.slice(0, 4) : quickSearchState.albums;
      items.forEach((alb) => {
        renderedCount++;
        const sub = alb.year ? `${alb.artist || ''} · ${alb.year}` : (alb.artist || (typeof t === 'function' ? t('Album') : 'Album'));
        const row = document.createElement('div');
        row.className = 'qs-row qs-row-album';
        row.innerHTML = `
          <div class="qs-thumb">
            ${alb.cover ? `<img src="${escapeHtml(alb.cover)}" alt="" loading="lazy" onerror="this.remove()">` : '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 100 20 10 10 0 000-20zm0 13a3 3 0 110-6 3 3 0 010 6z"/></svg>'}
          </div>
          <div class="qs-info">
            <div class="qs-title"><span>${escapeHtml(alb.title || 'Album')}</span></div>
            <div class="qs-sub">${escapeHtml(sub)}</div>
          </div>
        `;
        row.addEventListener('click', () => {
          if (typeof recordSearchQuery === 'function') recordSearchQuery(quickSearchState.query, alb.cover || '');
          closeQuickSearch();
          if (typeof openAlbum === 'function') openAlbum(alb);
        });
        frag.appendChild(row);
      });
    }

    const showPlaylists = (filter === 'all' || filter === 'playlists') && quickSearchState.playlists.length > 0;
    if (showPlaylists) {
      addSectionLabel(typeof t === 'function' ? t('Playlists') : 'Playlists');
      const items = filter === 'all' ? quickSearchState.playlists.slice(0, 4) : quickSearchState.playlists;
      items.forEach((pl) => {
        renderedCount++;
        const sub = pl.author ? `By ${pl.author}` : (pl.trackCount ? `${pl.trackCount} songs` : 'Playlist');
        const row = document.createElement('div');
        row.className = 'qs-row qs-row-playlist';
        row.innerHTML = `
          <div class="qs-thumb">
            ${pl.cover ? `<img src="${escapeHtml(pl.cover)}" alt="" loading="lazy" onerror="this.remove()">` : '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M19.5 3.75v11.25a3.75 3.75 0 11-2.25-3.435V6.75h-9v10.5A3.75 3.75 0 116 13.815V3a.75.75 0 01.75-.75h12a.75.75 0 01.75.75z"/></svg>'}
          </div>
          <div class="qs-info">
            <div class="qs-title"><span>${escapeHtml(pl.title || 'Playlist')}</span></div>
            <div class="qs-sub">${escapeHtml(sub)}</div>
          </div>
        `;
        row.addEventListener('click', () => {
          if (typeof recordSearchQuery === 'function') recordSearchQuery(quickSearchState.query, pl.cover || '');
          closeQuickSearch();
          if (typeof openAlbum === 'function') {
            openAlbum({
              id: pl.id || ('remote_pl_' + encodeURIComponent(pl.url || pl.title || '')),
              title: pl.title || 'Playlist',
              artist: pl.author || 'Public Playlist',
              cover: pl.cover || '',
              trackCount: pl.trackCount || 0,
              type: 'Playlist',
              remotePlaylistUrl: pl.url
            });
          }
        });
        frag.appendChild(row);
      });
    }

    if (renderedCount === 0) {
      const empty = document.createElement('div');
      empty.className = 'qs-status';
      empty.textContent = quickSearchState.loading
        ? (typeof t === 'function' ? t('Searching...') : 'Searching...')
        : (typeof t === 'function' ? t('No results found') : 'No results found');
      body.appendChild(empty);
      return;
    }

    body.appendChild(frag);
  }

  async function executeQuickSearch(query) {
    const token = ++quickSearchState.token;
    quickSearchState.query = query;
    quickSearchState.loading = true;
    quickSearchState.error = '';
    quickSearchState.tracks = [];
    quickSearchState.artists = [];
    quickSearchState.albums = [];
    quickSearchState.playlists = [];
    renderQuickSearchResults();

    if (!navigator.onLine) {
      quickSearchState.loading = false;
      quickSearchState.error = typeof t === 'function' ? t('Offline: no internet connection') : 'Offline: no internet connection';
      renderQuickSearchResults();
      return;
    }

    const searchPlat = getSearchApiPlatform();
    const tracksPromise = fetch(`http://127.0.0.1:${state.serverPort}/api/search?q=${encodeURIComponent(query)}&platform=${searchPlat}&limit=12&offset=0&sort=relevance`)
      .then(r => r.json())
      .then((data) => {
        if (quickSearchState.token !== token) return;
        if (data && data.success && Array.isArray(data.tracks)) {
          let tracks = data.tracks;
          if (!data.serverRanked && typeof rankSearchTracks === 'function') {
            tracks = rankSearchTracks(query, tracks);
          }
          if (typeof markSearch === 'function') markSearch(tracks);
          quickSearchState.tracks = tracks;
          quickSearchState.artists = extractQuickSearchArtists(query, tracks, quickSearchState.albums, data.artists);
          if (typeof prefetchVisibleTracks === 'function') prefetchVisibleTracks(tracks.slice(0, 6));
        }
        quickSearchState.loading = false;
        renderQuickSearchResults();
      })
      .catch(() => {
        if (quickSearchState.token !== token) return;
        quickSearchState.loading = false;
        quickSearchState.error = typeof t === 'function' ? t('Failed to load search results') : 'Failed to load search results';
        renderQuickSearchResults();
      });

    const albumsPromise = query.length >= 2
      ? fetch(`http://127.0.0.1:${state.serverPort}/api/albums/search?q=${encodeURIComponent(query)}`)
          .then(r => r.json())
          .then((data) => {
            if (quickSearchState.token !== token) return;
            if (data && data.success && Array.isArray(data.albums)) {
              quickSearchState.albums = data.albums;
              quickSearchState.artists = extractQuickSearchArtists(query, quickSearchState.tracks, data.albums, null);
              renderQuickSearchResults();
            }
          })
          .catch(() => {})
      : Promise.resolve();

    const playlistsPromise = query.length >= 2
      ? fetch(`http://127.0.0.1:${state.serverPort}/api/playlists/search?q=${encodeURIComponent(query)}`)
          .then(r => r.json())
          .then((data) => {
            if (quickSearchState.token !== token) return;
            if (data && data.success && Array.isArray(data.playlists)) {
              quickSearchState.playlists = data.playlists;
              renderQuickSearchResults();
            }
          })
          .catch(() => {})
      : Promise.resolve();

    await Promise.all([tracksPromise, albumsPromise, playlistsPromise]);
  }

  function scheduleQuickSearch(rawQuery, immediate = false) {
    if (quickSearchState.debounceTimer) {
      clearTimeout(quickSearchState.debounceTimer);
      quickSearchState.debounceTimer = null;
    }
    const q = String(rawQuery || '').trim();
    const historyHost = el.quickSearchHistory || document.getElementById('quick-search-history');
    const resultsHost = getQuickSearchResultsHost();

    if (!q) {
      quickSearchState.token++;
      quickSearchState.query = '';
      quickSearchState.loading = false;
      quickSearchState.error = '';
      quickSearchState.tracks = [];
      quickSearchState.artists = [];
      quickSearchState.albums = [];
      quickSearchState.playlists = [];
      const prevResultsH = resultsHost && !resultsHost.classList.contains('hidden') ? resultsHost.getBoundingClientRect().height : 0;
      if (resultsHost) {
        resultsHost.classList.add('hidden');
        resultsHost.innerHTML = '';
        resultsHost.style.height = '';
      }
      if (historyHost) {
        if (prevResultsH > 0) historyHost._lastMeasuredHeight = prevResultsH;
        historyHost.classList.remove('hidden');
        const panel = historyHost.querySelector('.search-history-panel');
        if (panel) {
          panel.classList.remove('hidden', 'qs-no-matches');
          panel.classList.add('open');
        }
      }
      filterQuickSearchHistory('');
      if (typeof syncSearchShortcutBadges === 'function') syncSearchShortcutBadges();
      return;
    }

    const prevHistoryH = historyHost && !historyHost.classList.contains('hidden') ? historyHost.getBoundingClientRect().height : 0;
    if (historyHost) historyHost.classList.add('hidden');
    if (resultsHost) {
      if (prevHistoryH > 0 && resultsHost.classList.contains('hidden')) {
        resultsHost._lastMeasuredHeight = prevHistoryH;
      }
      resultsHost.classList.remove('hidden');
    }
    if (typeof syncSearchShortcutBadges === 'function') syncSearchShortcutBadges();

    if (immediate) {
      executeQuickSearch(q);
    } else {
      quickSearchState.debounceTimer = setTimeout(() => {
        quickSearchState.debounceTimer = null;
        executeQuickSearch(q);
      }, 250);
    }
  }

  function runQuickSearchQuery(query) {
    const q = String(query || '').trim();
    const input = el.quickSearchInput || document.getElementById('quick-search-input');
    const clearBtn = el.quickSearchClearBtn || document.getElementById('quick-search-clear-btn');
    if (!quickSearchState.open) {
      openQuickSearchWithQuery(q);
      return;
    }
    if (input) {
      input.value = q;
      input.focus();
    }
    if (clearBtn) clearBtn.classList.toggle('hidden', !q);
    quickSearchState.filter = 'all';
    scheduleQuickSearch(q, true);
  }

  function openQuickSearchWithQuery(query) {
    const q = String(query || '').trim();
    openQuickSearch();
    const input = el.quickSearchInput || document.getElementById('quick-search-input');
    const clearBtn = el.quickSearchClearBtn || document.getElementById('quick-search-clear-btn');
    if (input) input.value = q;
    if (clearBtn) clearBtn.classList.toggle('hidden', !q);
    quickSearchState.filter = 'all';
    scheduleQuickSearch(q, true);
  }

  function openQuickSearch() {
    if (document.body.classList.contains('mini')) return;
    const overlay = el.quickSearchOverlay || document.getElementById('quick-search-overlay');
    const input = el.quickSearchInput || document.getElementById('quick-search-input');
    const clearBtn = el.quickSearchClearBtn || document.getElementById('quick-search-clear-btn');
    const historyHost = el.quickSearchHistory || document.getElementById('quick-search-history');
    const resultsHost = getQuickSearchResultsHost();
    if (!overlay || !input) return;

    if (quickSearchState.open) {
      input.focus();
      return;
    }

    input.value = '';
    quickSearchState.filter = 'all';
    quickSearchState.query = '';
    if (clearBtn) clearBtn.classList.add('hidden');
    if (resultsHost) {
      resultsHost.classList.add('hidden');
      resultsHost.innerHTML = '';
    }
    if (historyHost) historyHost.classList.remove('hidden');

    if (el.searchInput) {
      const savedVal = el.searchInput.value;
      quickSearchState.syncingHistory = true;
      try {
        el.searchInput.value = '';
        el.searchInput.dispatchEvent(new Event('focus'));
        el.searchInput.value = savedVal;
      } finally {
        quickSearchState.syncingHistory = false;
      }
    }

    const panel = document.querySelector('.search-history-panel');
    if (panel && historyHost && panel.parentNode !== historyHost) {
      quickSearchState.panel = panel;
      quickSearchState.origParent = panel.parentNode;
      quickSearchState.origNext = panel.nextSibling;
      historyHost.appendChild(panel);
    }
    if (panel) {
      panel.classList.remove('hidden', 'qs-no-matches');
      panel.classList.add('open');
      panel.querySelectorAll('.sh-row').forEach((row) => {
        row.style.display = '';
      });
    }

    quickSearchState.open = true;
    overlay.classList.remove('hidden');
    if (typeof syncSearchShortcutBadges === 'function') syncSearchShortcutBadges();
    requestAnimationFrame(() => {
      overlay.classList.add('open');
      input.focus();
      if (typeof syncSearchShortcutBadges === 'function') syncSearchShortcutBadges();
    });
  }

  function closeQuickSearch() {
    const overlay = el.quickSearchOverlay || document.getElementById('quick-search-overlay');
    const input = el.quickSearchInput || document.getElementById('quick-search-input');
    const resultsHost = document.getElementById('quick-search-results');
    const historyHost = el.quickSearchHistory || document.getElementById('quick-search-history');
    if (quickSearchState.debounceTimer) {
      clearTimeout(quickSearchState.debounceTimer);
      quickSearchState.debounceTimer = null;
    }
    quickSearchState.token++;
    quickSearchState.query = '';
    if (!quickSearchState.open && (!overlay || overlay.classList.contains('hidden'))) return;
    quickSearchState.open = false;

    if (resultsHost) {
      resultsHost.classList.add('hidden');
      resultsHost.innerHTML = '';
      resultsHost.style.height = '';
      resultsHost._lastMeasuredHeight = 0;
    }
    if (historyHost) {
      historyHost.classList.remove('hidden');
      historyHost.style.height = '';
      historyHost._lastMeasuredHeight = 0;
    }

    const panel = quickSearchState.panel;
    if (panel) {
      panel.querySelectorAll('.sh-row').forEach((row) => {
        row.style.display = '';
      });
      panel.classList.remove('open', 'qs-no-matches');
      panel.classList.add('hidden');
      if (quickSearchState.origParent) {
        if (quickSearchState.origNext && quickSearchState.origNext.parentNode === quickSearchState.origParent) {
          quickSearchState.origParent.insertBefore(panel, quickSearchState.origNext);
        } else {
          quickSearchState.origParent.appendChild(panel);
        }
      }
      quickSearchState.panel = null;
      quickSearchState.origParent = null;
      quickSearchState.origNext = null;
    }

    if (overlay) {
      overlay.classList.remove('open');
      overlay.classList.add('hidden');
    }
    if (input) input.blur();
    if (typeof syncSearchShortcutBadges === 'function') syncSearchShortcutBadges();
  }

  function toggleQuickSearch() {
    if (isQuickSearchOpen()) {
      closeQuickSearch();
    } else {
      openQuickSearch();
    }
  }

  function submitQuickSearch() {
    return;
  }

  function initCompactRailTooltips() {
    const staleTip = document.getElementById('rail-callout-tip');
    if (staleTip) staleTip.remove();
    window.__riffCompactRailTooltipsInit = true;
  }

  function syncSearchShortcutBadges() {
    const qs = getQuickSearchState();
    const topBadge = document.getElementById('search-shortcut-badge');
    const qsBadge = document.getElementById('quick-search-shortcut-badge');
    const topInput = el.searchInput || document.getElementById('search-input');
    const qsInput = el.quickSearchInput || document.getElementById('quick-search-input');
    const isTopActive = Boolean(
      (qs && qs.open) ||
      document.activeElement === topInput ||
      document.activeElement === qsInput ||
      (topInput && topInput.value.trim().length > 0) ||
      (qsInput && qsInput.value.trim().length > 0)
    );
    if (topBadge) {
      topBadge.classList.toggle('is-esc', isTopActive);
      const nextHtml = isTopActive
        ? '<span class="search-kbd-chip">ESC</span>'
        : '<span class="search-kbd-chip">Ctrl</span><span class="search-kbd-chip">K</span>';
      if (topBadge.innerHTML !== nextHtml) topBadge.innerHTML = nextHtml;
    }
    if (qsBadge) {
      const escHtml = '<span class="search-kbd-chip">ESC</span>';
      if (qsBadge.innerHTML !== escHtml) qsBadge.innerHTML = escHtml;
      qsBadge.classList.add('is-esc');
    }
  }

  function animateQuickSearchHostHeight(hostEl) {
    const qs = getQuickSearchState();
    if (!hostEl || !qs || !qs.open || hostEl.classList.contains('hidden')) return;
    if (hostEl._animatingLock) return;
    const prevH = hostEl._lastMeasuredHeight || hostEl.getBoundingClientRect().height || 0;
    hostEl._animatingLock = true;
    hostEl.style.height = 'auto';
    const computedMax = parseFloat(getComputedStyle(hostEl).maxHeight);
    const rawH = hostEl.scrollHeight;
    const nextH = Number.isFinite(computedMax) && computedMax > 0 ? Math.min(rawH, computedMax) : rawH;
    hostEl._lastMeasuredHeight = nextH;
    if (prevH > 0 && Math.abs(nextH - prevH) > 2) {
      hostEl.style.height = `${prevH}px`;
      void hostEl.offsetHeight;
      hostEl.style.height = `${nextH}px`;
      clearTimeout(hostEl._heightAnimTimer);
      hostEl._heightAnimTimer = setTimeout(() => {
        hostEl.style.height = '';
        hostEl._animatingLock = false;
      }, 245);
    } else {
      hostEl.style.height = '';
      hostEl._animatingLock = false;
    }
  }

  function initQuickSearch() {
    const qs = getQuickSearchState();
    initCompactRailTooltips();
    const overlay = el.quickSearchOverlay || document.getElementById('quick-search-overlay');
    const input = el.quickSearchInput || document.getElementById('quick-search-input');
    const clearBtn = el.quickSearchClearBtn || document.getElementById('quick-search-clear-btn');
    const iconBtn = el.quickSearchIconBtn || document.getElementById('quick-search-icon-btn');
    const historyHost = el.quickSearchHistory || document.getElementById('quick-search-history');
    const resultsHost = getQuickSearchResultsHost();
    if (!overlay || !input) return;

    const topBadge = document.getElementById('search-shortcut-badge');
    const qsBadge = document.getElementById('quick-search-shortcut-badge');

    if (topBadge) {
      topBadge.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      topBadge.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (isQuickSearchOpen() || topBadge.classList.contains('is-esc')) {
          if (input) input.value = '';
          closeQuickSearch();
          restoreDiscoverHomeState(true);
          syncSearchShortcutBadges();
        } else {
          openQuickSearch();
        }
      });
    }

    if (qsBadge) {
      qsBadge.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      qsBadge.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (input) input.value = '';
        if (clearBtn) clearBtn.classList.add('hidden');
        closeQuickSearch();
        syncSearchShortcutBadges();
      });
    }

    if (typeof MutationObserver !== 'undefined') {
      [resultsHost, historyHost].forEach((host) => {
        if (!host) return;
        const obs = new MutationObserver(() => {
          animateQuickSearchHostHeight(host);
        });
        obs.observe(host, { childList: true, subtree: true });
      });
    }

    syncSearchShortcutBadges();

    const topSearchBox = el.searchInput ? el.searchInput.closest('.search-box') : document.querySelector('.top-nav .search-box');
    if (topSearchBox) {
      topSearchBox.addEventListener('mousedown', (e) => {
        if (e.target.closest('#search-clear-btn') || e.target.closest('#search-shortcut-badge')) return;
        e.preventDefault();
        openQuickSearch();
      });
      topSearchBox.addEventListener('click', (e) => {
        if (e.target.closest('#search-clear-btn') || e.target.closest('#search-shortcut-badge')) return;
        if (!quickSearchState.open) openQuickSearch();
      });
    }

    if (el.searchInput) {
      el.searchInput.addEventListener('focus', () => {
        if (quickSearchState.open || quickSearchState.syncingHistory) return;
        el.searchInput.blur();
        openQuickSearch();
      });
    }

    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay) {
        e.preventDefault();
        closeQuickSearch();
      }
    });

    input.addEventListener('input', () => {
      if (clearBtn) clearBtn.classList.toggle('hidden', !input.value);
      scheduleQuickSearch(input.value, false);
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.code === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
      } else if (e.key === 'Escape' || e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeQuickSearch();
      }
    });

    if (iconBtn) {
      iconBtn.addEventListener('click', (e) => {
        e.preventDefault();
        input.focus();
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        input.value = '';
        clearBtn.classList.add('hidden');
        scheduleQuickSearch('', false);
        input.focus();
      });
    }

    if (historyHost) {
      historyHost.addEventListener('click', (e) => {
        const row = e.target.closest('.sh-row');
        if (row && !row.classList.contains('sh-row-query') && !e.target.closest('.sh-remove') && !e.target.closest('.sh-more')) {
          setTimeout(() => {
            if (quickSearchState.open) closeQuickSearch();
          }, 0);
        }
      }, true);
    }
  }

  const scheduleUiBottomIdle = (fn) => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(fn, { timeout: 350 });
    else setTimeout(fn, 0);
  };
  requestAnimationFrame(() => scheduleUiBottomIdle(() => {
    initCompactRailTooltips();
    mktInit();
    initBatch5TvkPlaybar();
  }));

  emitPluginEvent('ready');



window.switchView = switchView;
window.renderTracks = renderTracks;
window.updateNowPlayingUI = updateNowPlayingUI;
window.createTrackRow = createTrackRow;
window.openTrackContextMenu = openTrackContextMenu;
window.openSettingsModal = openSettingsModal;
window.closeSettingsModal = closeSettingsModal;
window.loadHomePage = loadHomePage;
window.setPlayPauseState = setPlayPauseState;
window.updatePlayPauseButton = updatePlayPauseButton;
window.formatDuration = formatDuration;


window.goHome = goHome;
window.performSearch = performSearch;
window.openQuickSearch = openQuickSearch;
window.closeQuickSearch = closeQuickSearch;
window.toggleQuickSearch = toggleQuickSearch;
window.isQuickSearchOpen = isQuickSearchOpen;
window.runQuickSearchQuery = runQuickSearchQuery;
window.openQuickSearchWithQuery = openQuickSearchWithQuery;

