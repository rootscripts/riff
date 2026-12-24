
'use strict';

var streamPrefetchQueue = window.streamPrefetchQueue || [];
window.streamPrefetchQueue = streamPrefetchQueue;
var audioEngine = window.audioEngine || (window.RiffAudioEngine ? new window.RiffAudioEngine() : null);
window.audioEngine = audioEngine;
var activeStreamRecovery = window.activeStreamRecovery || null;
window.activeStreamRecovery = activeStreamRecovery;
var isDraggingScrubber = window.isDraggingScrubber || false;
var isHoveringScrubber = window.isHoveringScrubber || false;
var isHoveringTvkScrubber = window.isHoveringTvkScrubber || false;
var isPauseFading = window.isPauseFading || false;
var frozenCurTime = window.frozenCurTime || 0;
var currentAudioOutputDeviceId = window.currentAudioOutputDeviceId || 'default';

var activeStreamRecovery = window.activeStreamRecovery || null;
window.activeStreamRecovery = activeStreamRecovery;
var initialLoadWatchdogTimer = null;
var initialLoadWatchdogToken = -1;
function clearInitialLoadWatchdog() {
      if (initialLoadWatchdogTimer) clearTimeout(initialLoadWatchdogTimer);
      initialLoadWatchdogTimer = null;
      initialLoadWatchdogToken = -1;
    }

function isTrackExactFromSearch(track, ctxOverride) {
  if (!track || !track.exact) return false;
  const ctx = ctxOverride || (typeof state !== 'undefined' && state ? state.currentTrackContext : null);
  if (ctx && ctx !== 'search' && ctx !== 'queue') return false;
  if (ctx === 'search') return true;
  return Boolean(track._fromSearch === true || (typeof searchSet !== 'undefined' && searchSet && searchSet.has(track)));
}
function clearPlaybackLoadingUI(isPlayingState) {
      state.isLoadingTrack = false;
      clearInitialLoadWatchdog();
      clearPlaybackStallTimer();
      if (el.trackLoadingOverlay) el.trackLoadingOverlay.classList.add('hidden');
      if (el.btnPlayPause) el.btnPlayPause.classList.remove('buffering');
      if (el.playbarSpinner) el.playbarSpinner.classList.add('hidden');
      updatePlayPauseButton(Boolean(isPlayingState), false);
    }
function watchInitialTrackLoad(token, timeoutMs = 4500) {
      if (syncState && syncState.active) return;
      if (token !== state.loadToken) return;
      clearInitialLoadWatchdog();
      initialLoadWatchdogToken = token;
      initialLoadWatchdogTimer = setTimeout(() => {
        initialLoadWatchdogTimer = null;
        initialLoadWatchdogToken = -1;
        if (syncState && syncState.active) return;
        if (token !== state.loadToken) return;
        const cur = state.currentTrack;
        if (!cur || cur._gaveUp || !el.nativeAudio) return;
        if (!el.nativeAudio.paused && el.nativeAudio.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
          if (el.nativeAudio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA || el.nativeAudio.currentTime > 0) {
            clearPlaybackLoadingUI(true);
            return;
          }
        }
        if (el.nativeAudio.paused && state.isPlaying && el.nativeAudio.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && el.nativeAudio.getAttribute('src')) {
          if (!cur._playKickRetried) {
            cur._playKickRetried = true;
            playSmooth();
            watchInitialTrackLoad(token, 4000);
            return;
          }
        }
        if (cur.platform === 'local') {
          if (!cur._localRetried && el.nativeAudio.getAttribute('src')) {
            cur._localRetried = true;
            try { el.nativeAudio.load(); } catch (_) {}
            playSmooth();
            watchInitialTrackLoad(token, 4000);
            return;
          }
          clearPlaybackLoadingUI(false);
          state.isPlaying = false;
          document.body.classList.remove('is-playing');
          setPlayPauseState(false, false);
          return;
        }
        recoverCurrentStream((el.nativeAudio && Number.isFinite(el.nativeAudio.currentTime)) ? el.nativeAudio.currentTime : 0);
      }, timeoutMs);
    }
function startAudioElementSource(streamUrl, options = {}) {
      const isHls = Boolean(options.isHls);
      const token = typeof options.token === 'number' ? options.token : state.loadToken;
      const resumePos = Number.isFinite(options.resumePos) ? options.resumePos : 0;
      if (token !== state.loadToken || !el.nativeAudio || !streamUrl) return;
      if (hlsInstance) {
        try { hlsInstance.destroy(); } catch (_) {}
        hlsInstance = null;
      }
      try { el.nativeAudio.pause(); } catch (_) {}
      el.nativeAudio.preload = 'auto';
      const applySeekIfNeeded = () => {
        if (!(resumePos > 1 && Number.isFinite(resumePos) && el.nativeAudio)) return;
        if (el.nativeAudio.readyState >= 1) {
          try { el.nativeAudio.currentTime = resumePos; } catch (_) {}
        } else {
          const onMeta = () => {
            if (token !== state.loadToken || !el.nativeAudio) return;
            try { el.nativeAudio.currentTime = resumePos; } catch (_) {}
          };
          el.nativeAudio.addEventListener('loadedmetadata', onMeta, { once: true });
        }
      };
      if (isHls && window.Hls && Hls.isSupported()) {
        let hlsFatalRetries = 0;
        const hls = new Hls({ enableWorker: true, lowLatencyMode: true, maxBufferLength: 10, maxMaxBufferLength: 20, maxBufferSize: 4 * 1024 * 1024 });
        hlsInstance = hls;
        hls.on(Hls.Events.ERROR, (_, errData) => {
          if (!errData || !errData.fatal) return;
          if (token !== state.loadToken || hlsInstance !== hls) return;
          hlsFatalRetries++;
          if (hlsFatalRetries <= 1 && errData.type === Hls.ErrorTypes.NETWORK_ERROR) {
            hls.startLoad();
            return;
          }
          if (hlsFatalRetries <= 1 && errData.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
            return;
          }
          try { hls.destroy(); } catch (_) {}
          if (hlsInstance === hls) hlsInstance = null;
          recoverCurrentStream(resumePos);
        });
        if (Hls.Events.FRAG_BUFFERED) {
          hls.on(Hls.Events.FRAG_BUFFERED, () => {
            if (token === state.loadToken && hlsInstance === hls) updateAudioBufferUI();
          });
        }
        if (Hls.Events.BUFFER_APPENDED) {
          hls.on(Hls.Events.BUFFER_APPENDED, () => {
            if (token === state.loadToken && hlsInstance === hls) updateAudioBufferUI();
          });
        }
        hls.loadSource(streamUrl);
        hls.attachMedia(el.nativeAudio);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (token === state.loadToken && hlsInstance === hls) {
            applySeekIfNeeded();
            playSmooth();
            updateAudioBufferUI();
          }
        });
        watchInitialTrackLoad(token, 5500);
      } else {
        el.nativeAudio.src = streamUrl;
        applySeekIfNeeded();
        playSmooth();
        updateAudioBufferUI(true);
        watchInitialTrackLoad(token, 4500);
      }
    }

function recoverCurrentStream(resumePos = 0) {
      if (syncState && syncState.active) return Promise.resolve();
      const token = state.loadToken;
      if (activeStreamRecovery && activeStreamRecovery.token === token) return activeStreamRecovery.promise;
      const promise = recoverCurrentStreamOnce(resumePos, token).finally(() => {
        if (activeStreamRecovery && activeStreamRecovery.promise === promise) activeStreamRecovery = null;
      });
      activeStreamRecovery = { token, promise };
      return promise;
    }

var lastStreamErrorToastTime = 0;

async function recoverCurrentStreamOnce(resumePos, myToken) {
      if (syncState && syncState.active) return;
      if (myToken !== state.loadToken) return;
      clearInitialLoadWatchdog();
      clearPlaybackStallTimer();
      if (el.trackLoadingOverlay) el.trackLoadingOverlay.classList.add('hidden');
      const cur = state.currentTrack;
      if (!cur || cur._gaveUp) {
        clearPlaybackLoadingUI(false);
        setPlayPauseState(false, false);
        return;
      }
      if (cur.platform === 'local') {
        clearPlaybackLoadingUI(false);
        setPlayPauseState(false, false);
        showToast('File missing from library', 'error');
        return;
      }

      var d = null;
      cur.isCached = false;
      delete cur._cachedId;
      delete cur._preloadedStreamUrl;
      delete cur._preloadedAt;
      if (typeof evictRamPrefetchEntry === 'function' && typeof getTrackStatId === 'function') {
        evictRamPrefetchEntry(getTrackStatId(cur));
      }

      resetAudioBufferUI();
      const isExactTrack = isTrackExactFromSearch(cur);
      const maxRetries = isExactTrack ? 1 : 2;
      while ((cur._retryCount || 0) < maxRetries) {
        if (myToken !== state.loadToken) return;
        cur._retryCount = (cur._retryCount || 0) + 1;
        state.isLoadingTrack = true;
        updatePlayPauseButton(false, true);
        d = null;
        try {
          const qQuality = encodeURIComponent(localStorage.getItem('riff_audio_quality') || 'medium');
          const qSearch = encodeURIComponent(cur.searchQuery || ((cur.artist ? cur.artist + ' - ' : '') + (cur.title || '')));
          const isRiffStream = localStorage.getItem('riff_library_streaming') === '1' ? '&riffStream=1' : '';
          const forceYtDlpParam = (isExactTrack || cur._retryCount >= 2) ? '&forceYtDlp=1' : '';
          const exactParam = isExactTrack ? '&exact=1' : '';
          const retryTimeoutMs = (isExactTrack || cur._retryCount >= 2) ? 16000 : 10000;
          const reqId = isExactTrack ? (cur.id || '') : (cur.resolvedYtId || cur.id || '');
          const retryUrl = `http://127.0.0.1:${state.serverPort}/api/stream-info?url=${encodeURIComponent(cur.url || '')}&id=${encodeURIComponent(reqId)}&platform=${encodeURIComponent(cur.platform || state.platform)}&title=${encodeURIComponent(cur.title || '')}&artist=${encodeURIComponent(cur.artist || '')}&duration=${encodeURIComponent(cur.duration || 0)}&quality=${qQuality}&q=${qSearch}${forceYtDlpParam}${exactParam}${isRiffStream}&bust=${Date.now()}`;
          const r = await fetch(retryUrl, { signal: AbortSignal.timeout(retryTimeoutMs) });
          d = await r.json();
          if (myToken !== state.loadToken) return;
          if (d && d.success && d.streamUrl) {
            releaseActiveRamBlobIfStale(null);
            if (d.rawStreamUrl) cur._lastRawStreamUrl = d.rawStreamUrl;
            cur._preloadedStreamUrl = d.streamUrl;
            cur._preloadedAt = Date.now();
            startAudioElementSource(d.streamUrl, { isHls: Boolean(d.isHls), token: myToken, resumePos });
            return;
          }
          if (isExactTrack || (d && d.exact)) break;
        } catch (_) {
          if (myToken !== state.loadToken) return;
        }
      }

      if (myToken !== state.loadToken) return;
      cur._gaveUp = true;
      cur._unavailNotice = true;
      recordFailedTrack(cur);
      clearPlaybackLoadingUI(false);
      state.isPlaying = false;
      document.body.classList.remove('is-playing');
      setPlayPauseState(false, false);
      window.__riffLogError?.('ERROR', `Stream failed [stage=${cur._retryCount}] id=${cur.id || ''} title="${cur.title || ''}" mediaErr=${el.nativeAudio?.error?.code || 'none'} src=${(el.nativeAudio?.getAttribute('src') || '').slice(0, 120)} apiErr=${d?.error || 'none'}`);
      resetAudioBufferUI();
      try {
        if (el.nativeAudio) {
          el.nativeAudio.pause();
          el.nativeAudio.removeAttribute('src');
        }
      } catch (_) {}
      const now = Date.now();
      if (now - lastStreamErrorToastTime > 5000) {
        lastStreamErrorToastTime = now;
        showToast('Could not load audio stream', 'error');
      }
    }

var playbackStallTimer = null;
var playbackStallToken = -1;
function clearPlaybackStallTimer() {
      if (playbackStallTimer) clearTimeout(playbackStallTimer);
      playbackStallTimer = null;
      playbackStallToken = -1;
    }
function watchPlaybackStall() {
      if (syncState && syncState.active) return;
      const token = state.loadToken;
      if (playbackStallTimer && playbackStallToken === token) return;
      clearPlaybackStallTimer();
      playbackStallToken = token;
      const stallPos = (el.nativeAudio && Number.isFinite(el.nativeAudio.currentTime)) ? el.nativeAudio.currentTime : 0;
      playbackStallTimer = setTimeout(() => {
        playbackStallTimer = null;
        playbackStallToken = -1;
        if (syncState && syncState.active) return;
        if (token !== state.loadToken) return;
        if (!el.nativeAudio) return;
        if (state.isLoadingTrack) {
          if (!el.nativeAudio.paused && el.nativeAudio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA && el.nativeAudio.currentTime > stallPos + 0.1) {
            clearPlaybackLoadingUI(true);
            return;
          }
          recoverCurrentStream(Number.isFinite(el.nativeAudio.currentTime) ? el.nativeAudio.currentTime : 0);
          return;
        }
        if (el.nativeAudio.paused || el.nativeAudio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) return;
        if (Math.abs((el.nativeAudio.currentTime || 0) - stallPos) > 0.5) return;
        recoverCurrentStream(el.nativeAudio.currentTime || 0);
      }, 10000);
    }


function prefetchNextQueueTrack() {
      prefetchUpcomingQueueStreams();
    }


    window.getReliableTrackDuration = getReliableTrackDuration;
function getReliableTrackDuration() {
      const audio = el.nativeAudio;
      if (!state.audioDurationStale && audio && Number.isFinite(audio.duration) && audio.duration > 1) {
        return audio.duration;
      }
      const ct = state.currentTrack;
      const metaDur = (ct && Number.isFinite(ct.duration) && ct.duration > 0)
        ? ct.duration
        : ((ct && Number.isFinite(ct.durationMs) && ct.durationMs > 0)
            ? ct.durationMs / 1000
            : ((ct && Number.isFinite(ct.duration_ms) && ct.duration_ms > 0)
                ? ct.duration_ms / 1000
                : 0));
      return metaDur > 0 ? metaDur : 0;
    }

function isTrackDurationCompatible() {
      return true;
    }

var lastReportedBufferRatio = -1;

function computeAudioBufferedRatio(audioEl) {
      const audio = audioEl || (el && el.nativeAudio) || document.getElementById('native-audio');
      if (!audio) return 0;
      const src = String(audio.currentSrc || audio.getAttribute('src') || '');
      const curTrack = state && state.currentTrack;
      if (!curTrack || !src) return 0;
      const isLocalOrCached = Boolean(
        curTrack.platform === 'local' ||
        curTrack.isCached ||
        (typeof isStaticTikTokTrack === 'function' && isStaticTikTokTrack(curTrack)) ||
        src.startsWith('blob:') ||
        src.startsWith('file:') ||
        src.startsWith('capacitor:') ||
        src.includes('/api/local-track') ||
        src.includes('/api/library-file')
      );
      if (isLocalOrCached) return 1;
      const dur = getReliableTrackDuration();
      if (!(dur > 0)) return 0;
      const ranges = audio.buffered;
      if (!ranges || ranges.length === 0) return 0;
      const curTime = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
      let bufferedEnd = 0;
      let maxEnd = 0;
      for (let i = 0; i < ranges.length; i++) {
        let start = 0;
        let end = 0;
        try {
          start = ranges.start(i);
          end = ranges.end(i);
        } catch (_) {
          continue;
        }
        if (!Number.isFinite(end)) continue;
        if (end > maxEnd) maxEnd = end;
        if (curTime >= start - 0.5 && curTime <= end + 0.5) {
          if (end > bufferedEnd) bufferedEnd = end;
        }
      }
      const targetEnd = bufferedEnd > 0 ? bufferedEnd : maxEnd;
      if (!(targetEnd > 0)) return 0;
      const ratio = Math.max(0, Math.min(1, targetEnd / dur));
      return ratio >= 0.995 ? 1 : ratio;
    }

function applyAudioBufferRatio(ratio, immediate = false) {
      const clamped = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
      state.bufferedRatio = clamped;
      window.__riffBufferedRatio = clamped;
      if (immediate) {
        window.__riffBufferedImmediate = true;
      }
      if (!immediate && Math.abs(clamped - lastReportedBufferRatio) < 0.002) return;
      lastReportedBufferRatio = clamped;
      const pct = `${(clamped * 100).toFixed(2)}%`;
      if (el.scrubberTrack) el.scrubberTrack.style.setProperty('--buffered-pct', pct);
      const tvkRow = document.getElementById('tvk-progress-row');
      if (tvkRow) tvkRow.style.setProperty('--buffered-pct', pct);
      if (el.playbar) el.playbar.style.setProperty('--buffered-pct', pct);
      if (typeof window.onAudioBufferUpdated === 'function') {
        window.onAudioBufferUpdated(clamped, immediate);
      }
    }

function resetAudioBufferUI() {
      lastReportedBufferRatio = -1;
      applyAudioBufferRatio(0, true);
    }

function updateAudioBufferUI(immediate = false) {
      const ratio = computeAudioBufferedRatio(el.nativeAudio);
      applyAudioBufferRatio(ratio, immediate);
    }


window.computeAudioBufferedRatio = computeAudioBufferedRatio;
window.resetAudioBufferUI = resetAudioBufferUI;
window.updateAudioBufferUI = updateAudioBufferUI;
window.clearInitialLoadWatchdog = clearInitialLoadWatchdog;
window.watchInitialTrackLoad = watchInitialTrackLoad;
window.clearPlaybackStallTimer = clearPlaybackStallTimer;
window.watchPlaybackStall = watchPlaybackStall;
window.prefetchNextQueueTrack = prefetchNextQueueTrack;
window.recoverCurrentStream = recoverCurrentStream;
window.recoverCurrentStreamOnce = recoverCurrentStreamOnce;
window.getReliableTrackDuration = getReliableTrackDuration;
window.isTrackDurationCompatible = isTrackDurationCompatible;
window.rememberWaveShown = window.rememberWaveShown || function(fresh) {};

  function sendDiscordRpcUpdate(track, isPlaying) {
    if (!window.electronAPI || !window.electronAPI.discordRpcUpdate) return;
    if (!state.discordRpcEnabled) return;
    if (!track || !isPlaying) {
      if (window.electronAPI.discordRpcClear) window.electronAPI.discordRpcClear();
      return;
    }
    track.artist = stripYoutubeTopic(track.artist);
    applyTrackRenames(track);
    const customArt = typeof getTrackArt === 'function' ? getTrackArt(track) : null;
    const isHttpUrl = (u) => typeof u === 'string' && (u.startsWith('http://') || u.startsWith('https://')) && !u.includes('127.0.0.1');
    let rpcThumb = '';
    if (customArt && isHttpUrl(customArt.cover)) rpcThumb = customArt.cover;
    else if (isHttpUrl(track.thumbnail)) rpcThumb = track.thumbnail;
    else if (isHttpUrl(track.cover)) rpcThumb = track.cover;
    const shareUrl = buildRiffShareUrl(track, '', '', 500);
    const curSec = (el.nativeAudio && Number.isFinite(el.nativeAudio.currentTime)) ? el.nativeAudio.currentTime : 0;
    const isLocalTrack = !!(track.isLocal || track.local || track.source === 'local' || track.platform === 'local' || track.filePath || (typeof track.id === 'string' && track.id.startsWith('local_')));
    const rawTrackUrl = String(track.url || track.webpage_url || '');
    let detectedSource = track.source || track.platform || '';
    if (isLocalTrack) {
      detectedSource = 'local';
    } else if (!detectedSource) {
      if (rawTrackUrl.includes('soundcloud.com') || (typeof track.id === 'string' && track.id.startsWith('sc_'))) {
        detectedSource = 'soundcloud';
      } else if (rawTrackUrl.includes('music.youtube.com') || track.isYtMusic) {
        detectedSource = 'ytmusic';
      } else if (rawTrackUrl.includes('youtube.com') || rawTrackUrl.includes('youtu.be') || state.platform === 'youtube' || state.platform === 'ytmusic') {
        detectedSource = state.platform === 'ytmusic' ? 'ytmusic' : 'youtube';
      } else {
        detectedSource = state.platform || 'youtube';
      }
    }
    window.electronAPI.discordRpcUpdate({
      title: track.title || 'Unknown Track',
      artist: track.artist || 'Unknown Artist',
      artistInStatus: localStorage.getItem('riff_discord_artist_status') !== '0',
      showSourceIcon: localStorage.getItem('riff_discord_rpc_source_icon') !== '0',
      duration: track.duration || 0,
      thumbnail: rpcThumb,
      url: shareUrl,
      trackUrl: rawTrackUrl,
      isLocal: isLocalTrack,
      source: detectedSource,
      platform: detectedSource,
      startTimestamp: Math.floor(Date.now() / 1000 - curSec)
    });
  }

  function sendStateToServer(currentWordText = '', wordIndex = -1, lineIndex = -1) {
    if (!state.currentTrack) return;
    fetch(`http://127.0.0.1:${state.serverPort}/api/state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: state.currentTrack.title,
        artist: state.currentTrack.artist,
        isPlaying: state.isPlaying,
        word: currentWordText,
        wordIndex: wordIndex,
        lineIndex: lineIndex
      })
    }).catch(() => {});
  }

  var lastSendStateTime = 0;
  var pendingSendStateArgs = null;
  var sendStateTimer = null;
  function throttledSendStateToServer(wordText = '', wordIdx = -1, lineIdx = -1) {
    const now = performance.now();
    if (now - lastSendStateTime > 350) {
      lastSendStateTime = now;
      sendStateToServer(wordText, wordIdx, lineIdx);
    } else {
      pendingSendStateArgs = [wordText, wordIdx, lineIdx];
      if (!sendStateTimer) {
        sendStateTimer = setTimeout(() => {
          sendStateTimer = null;
          lastSendStateTime = performance.now();
          if (pendingSendStateArgs) {
            sendStateToServer(...pendingSendStateArgs);
            pendingSendStateArgs = null;
          }
        }, 350);
      }
    }
  }


  function getMediaArtwork(thumb) {
    if (!thumb || typeof thumb !== 'string') return [];
    let trimmed = thumb.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(trimmed)) {
      trimmed = 'file://' + (trimmed.startsWith('/') ? '' : '/') + trimmed.replace(/\\/g, '/');
    }
    if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://') && !trimmed.startsWith('file://') && !trimmed.startsWith('data:')) {
      return [];
    }
    let type = 'image/jpeg';
    if (trimmed.startsWith('data:image/png') || /\.png(\?|$)/i.test(trimmed)) type = 'image/png';
    else if (trimmed.startsWith('data:image/webp') || /\.webp(\?|$)/i.test(trimmed)) type = 'image/webp';
    else if (trimmed.startsWith('data:image/gif') || /\.gif(\?|$)/i.test(trimmed)) type = 'image/gif';
    return [
      { src: trimmed, sizes: '256x256', type },
      { src: trimmed, sizes: '512x512', type }
    ];
  }

  function updateMediaPositionState() {
    if (!('mediaSession' in navigator) || typeof navigator.mediaSession.setPositionState !== 'function') return;
    try {
      const audio = (state.secondaryAudio && !state.secondaryAudio.paused) ? state.secondaryAudio : el.nativeAudio;
      let duration = (audio && Number.isFinite(audio.duration) && audio.duration > 0)
        ? audio.duration
        : (state.currentTrack && Number.isFinite(state.currentTrack.duration) && state.currentTrack.duration > 0 ? state.currentTrack.duration : 0);
      let position = (audio && Number.isFinite(audio.currentTime) && audio.currentTime >= 0) ? audio.currentTime : 0;
      let playbackRate = (audio && Number.isFinite(audio.playbackRate) && audio.playbackRate > 0) ? audio.playbackRate : 1.0;
      if (duration > 0) {
        if (position > duration) position = duration;
        navigator.mediaSession.setPositionState({
          duration,
          playbackRate,
          position
        });
      } else {
        navigator.mediaSession.setPositionState();
      }
    } catch (_) {}
  }

  function updateMediaSession(track) {
    if (!('mediaSession' in navigator)) return;
    const current = track || state.currentTrack;
    if (current) {
      const rawTitle = (typeof current.title === 'string' ? current.title.trim() : '');
      const rawArtist = (typeof current.artist === 'string' ? current.artist.trim() : '');
      const title = rawTitle || 'Unknown track';
      const artist = rawArtist || 'Unknown artist';
      const album = current.album || 'Riff';
      const thumb = (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(current) : '') || current.thumbnail || current.cover || '';
      const artwork = getMediaArtwork(thumb);
      navigator.mediaSession.metadata = new MediaMetadata({
        title,
        artist,
        album,
        artwork
      });
      updateMediaPositionState();
    } else {
      navigator.mediaSession.metadata = null;
    }
    navigator.mediaSession.playbackState = state.isPlaying ? 'playing' : 'paused';
  }

  var MEDIA_GROUP = { toggle: 'pp', play: 'pp', pause: 'pp', next: 'next', prev: 'prev', stop: 'stop' };
  var lastMedia = { g: '', t: 0 };
  var hasNotifiedMediaKeysActive = false;
  function handleMediaCommand(cmd, src) {
    const g = MEDIA_GROUP[cmd];
    if (!g) return;
    const now = performance.now();
    if (lastMedia.g === g && now - lastMedia.t < 350) return;
    lastMedia = { g, t: now };
    if (cmd === 'toggle') togglePlayPause();
    else if (cmd === 'play') { if (!state.isPlaying) playSmooth(); }
    else if (cmd === 'pause') { if (state.isPlaying) pauseSmooth(); }
    else if (cmd === 'next') playNext();
    else if (cmd === 'prev') playPrev();
    else if (cmd === 'stop') { if (state.isPlaying) pauseSmooth(); }
  }

  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.setActionHandler('play', () => handleMediaCommand('play', 'session'));
      navigator.mediaSession.setActionHandler('pause', () => handleMediaCommand('pause', 'session'));
      navigator.mediaSession.setActionHandler('previoustrack', () => handleMediaCommand('prev', 'session'));
      navigator.mediaSession.setActionHandler('nexttrack', () => handleMediaCommand('next', 'session'));
      navigator.mediaSession.setActionHandler('stop', () => handleMediaCommand('stop', 'session'));
      navigator.mediaSession.setActionHandler('seekbackward', (details) => {
        const offset = (details && details.seekOffset) || 10;
        const audio = (state.secondaryAudio && !state.secondaryAudio.paused) ? state.secondaryAudio : el.nativeAudio;
        if (audio) {
          audio.currentTime = Math.max(0, (audio.currentTime || 0) - offset);
          if (typeof updateSyncedLyricsHighlight === 'function') {
            updateSyncedLyricsHighlight(audio.currentTime);
          }
          updateMediaPositionState();
        }
      });
      navigator.mediaSession.setActionHandler('seekforward', (details) => {
        const offset = (details && details.seekOffset) || 10;
        const audio = (state.secondaryAudio && !state.secondaryAudio.paused) ? state.secondaryAudio : el.nativeAudio;
        if (audio) {
          const maxDur = (audio.duration && Number.isFinite(audio.duration) && audio.duration > 0) ? audio.duration : Infinity;
          audio.currentTime = Math.min(maxDur, (audio.currentTime || 0) + offset);
          if (typeof updateSyncedLyricsHighlight === 'function') {
            updateSyncedLyricsHighlight(audio.currentTime);
          }
          updateMediaPositionState();
        }
      });
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (details.seekTime !== undefined && details.seekTime !== null) {
          const audio = (state.secondaryAudio && !state.secondaryAudio.paused) ? state.secondaryAudio : el.nativeAudio;
          if (audio) audio.currentTime = details.seekTime;
          if (typeof updateSyncedLyricsHighlight === 'function') {
            updateSyncedLyricsHighlight(details.seekTime);
          }
          updateMediaPositionState();
        }
      });
    } catch (_) {}
  }


  var resumeAudioOnce = () => {
    if (typeof initAudioContext !== 'function') return;
    initAudioContext();
    document.removeEventListener('click', resumeAudioOnce);
    document.removeEventListener('keydown', resumeAudioOnce);
  };
  document.addEventListener('click', resumeAudioOnce);
  document.addEventListener('keydown', resumeAudioOnce);

  document.addEventListener('click', (e) => {
    if (openDrawerState && railDrawer) {
      const btnSbPresets = document.getElementById('btn-sb-presets');
      const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
      const inDrawer = railDrawer.contains(e.target) || path.includes(railDrawer);
      if (!inDrawer &&
        (!btnTogglePresets || !btnTogglePresets.contains(e.target)) &&
        (!btnTogglePlaylists || !btnTogglePlaylists.contains(e.target)) &&
        (!btnSbPresets || !btnSbPresets.contains(e.target))) {
        closeDrawer();
      }
    }
  });

  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('button, .chip-btn, .mix-card, .track-row, .rail-icon-btn, .preset-chip');
    if (!el || el.closest('.settings-nav-btn')) return;
    el.classList.add('pressed');
    const release = () => {
      document.removeEventListener('pointerup', release, true);
      document.removeEventListener('pointercancel', release, true);
      el.classList.remove('pressed');
    };
    document.addEventListener('pointerup', release, true);
    document.addEventListener('pointercancel', release, true);
  }, true);


  var audioEngine = new window.RiffAudioEngine();
  window.audioEngine = audioEngine;
  var hlsInstance = null;
  animationFrameId = null;

  var lastKnownAudioTime = 0;
  var lastAudioTimePerf = 0;
  function getSmoothAudioTime() {
    if (!el.nativeAudio) {
      return (audioEngine && audioEngine.getCurrentTime) ? audioEngine.getCurrentTime() : 0;
    }
    const raw = Number.isFinite(el.nativeAudio.currentTime) ? el.nativeAudio.currentTime : 0;
    const now = performance.now();
    if (!state.isPlaying || el.nativeAudio.paused) {
      lastKnownAudioTime = raw;
      lastAudioTimePerf = now;
      return raw;
    }
    if (Math.abs(raw - lastKnownAudioTime) > 0.001) {
      lastKnownAudioTime = raw;
      lastAudioTimePerf = now;
      return raw;
    }
    const dt = Math.max(0, (now - lastAudioTimePerf) / 1000);
    const playbackRate = el.nativeAudio.playbackRate || 1.0;
    return lastKnownAudioTime + Math.min(dt * playbackRate, 0.25);
  }

  var levelAvgDb = -120;
  var levelWatcherTimer = null;
  function normalizeEnabled() { return localStorage.getItem('riff_audio_normalize') === '1'; }
  function resetLevelWatcher() { levelAvgDb = -120; if (audioEngine && audioEngine.setNormalizeGainDb) audioEngine.setNormalizeGainDb(0); }
  function syncLevelWatcher() {
    const audio = el && el.nativeAudio;
    const shouldRun = Boolean(state && state.isPlaying && state.isWindowVisible !== false && audio && !audio.paused && !document.hidden && normalizeEnabled());
    if (!shouldRun) {
      if (levelWatcherTimer) {
        clearInterval(levelWatcherTimer);
        levelWatcherTimer = null;
      }
      if (!normalizeEnabled() && levelAvgDb > -120) {
        resetLevelWatcher();
      }
      return;
    }
    if (levelWatcherTimer) return;
    levelWatcherTimer = setInterval(() => {
      const curAudio = el && el.nativeAudio;
      if (!audioEngine || !audioEngine.getLevelDb || !curAudio || curAudio.paused || !state.isPlaying || state.isWindowVisible === false || document.hidden || !normalizeEnabled()) {
        syncLevelWatcher();
        return;
      }
      const db = audioEngine.getLevelDb();
      if (db > -50) {
        levelAvgDb = levelAvgDb <= -120 ? db : levelAvgDb + (db - levelAvgDb) * 0.05;
        const gainDb = Math.max(-9, Math.min(9, -17 - levelAvgDb));
        audioEngine.setNormalizeGainDb(gainDb);
      }
    }, 150);
  }
  window.syncLevelWatcher = syncLevelWatcher;
  document.addEventListener('visibilitychange', syncLevelWatcher);


  var lastfmState = {
    enabled: localStorage.getItem('riff_lastfm_enabled') !== 'false',
    sessionKey: localStorage.getItem('riff_lastfm_sk') || '',
    username: localStorage.getItem('riff_lastfm_user') || '',
    apiKey: localStorage.getItem('riff_lastfm_apikey') || '',
    apiSecret: localStorage.getItem('riff_lastfm_apisecret') || '',
    currentTrackKey: '',
    startedAtUnix: 0,
    playedSeconds: 0,
    lastTickTime: 0,
    scrobbled: false,
    nowPlayingSent: false,
    npTimer: null,
    pollTimer: null
  };

  function cleanLastFmMeta(track) {
    if (!track) return { artist: '', title: '', album: '' };
    if (typeof applyTrackRenames === 'function') applyTrackRenames(track);
    let title = String(track.title || '').trim();
    let artist = String(track.artist || '').replace(/VEVO$/i, '').trim();
    artist = stripYoutubeTopic(artist);
    const noiseRe = new RegExp('\\s*[\\(\\[]\\s*(?:official\\s*(?:music\\s*)?(?:video|audio|lyric\\s*video|visualizer)|lyrics?|audio|hd|hq|4k|remastered|explicit|clean|visualizer|mv|clip\\s*officiel|slowed(?:\\s*\\+\\s*reverb)?|sped\\s*up|nightcore)\\s*[\\)\\]]', 'gi');
    title = title.replace(noiseRe, '').trim();
    if (title.includes(' - ')) {
      const parts = title.split(' - ');
      const left = parts[0].trim();
      const right = parts.slice(1).join(' - ').trim();
      if (left && right && (!artist || artist.toLowerCase() === 'unknown artist' || !artist.toLowerCase().includes(left.toLowerCase()))) {
        artist = left;
        title = right;
      }
    }
    artist = stripYoutubeTopic(artist);
    if (typeof splitArtistTokens === 'function') {
      const toks = splitArtistTokens(artist).filter(t => t.type === 'artist');
      if (toks.length > 0 && toks[0].value) artist = toks[0].value;
    }
    return { artist: artist || 'Unknown Artist', title: title || 'Untitled', album: String(track.album || '').trim() };
  }

  function syncLastFmUI() {
    const statusEl = document.getElementById('lastfm-status-label');
    const toggleBtn = document.getElementById('btn-lastfm-toggle');
    const openBtn = document.getElementById('btn-lastfm-open-modal');
    const connBox = document.getElementById('lastfm-modal-connected-box');
    const authBox = document.getElementById('lastfm-modal-auth-box');
    const userEl = document.getElementById('lastfm-modal-user');
    const connected = !!(lastfmState.sessionKey && lastfmState.username);
    if (statusEl) {
      statusEl.textContent = connected
        ? (lastfmState.enabled ? ('Scrobbling as @' + lastfmState.username) : ('Paused (@' + lastfmState.username + ')'))
        : 'Not connected';
    }
    if (toggleBtn) toggleBtn.classList.toggle('active', connected && lastfmState.enabled);
    if (openBtn) openBtn.textContent = connected ? 'Account' : 'Connect';
    if (connBox) connBox.classList.toggle('hidden', !connected);
    if (authBox) authBox.style.display = connected ? 'none' : 'flex';
    if (userEl && connected) userEl.textContent = '@' + lastfmState.username;
  }

  async function sendLastFmNowPlaying(track) {
    if (!lastfmState.enabled || !lastfmState.sessionKey || !track) return;
    const meta = cleanLastFmMeta(track);
    if (!meta.title || !meta.artist) return;
    const dur = typeof getReliableTrackDuration === 'function' ? getReliableTrackDuration() : (track.duration || 0);
    try {
      const r = await fetch('http://127.0.0.1:' + (state.serverPort || 38472) + '/api/lastfm/now-playing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sk: lastfmState.sessionKey,
          apiKey: lastfmState.apiKey,
          apiSecret: lastfmState.apiSecret,
          artist: meta.artist,
          track: meta.title,
          album: meta.album,
          duration: dur
        })
      });
      const d = await r.json();
      if (d && d.success) {
        const statusEl = document.getElementById('lastfm-status-label');
        if (statusEl) statusEl.textContent = `Now playing: ${meta.artist} — ${meta.title} (@${lastfmState.username})`;
      }
    } catch (_) {}
  }

  async function sendLastFmScrobble(track, timestamp) {
    if (!lastfmState.enabled || !lastfmState.sessionKey || !track) return;
    const meta = cleanLastFmMeta(track);
    if (!meta.title || !meta.artist) return;
    const dur = typeof getReliableTrackDuration === 'function' ? getReliableTrackDuration() : (track.duration || 0);
    try {
      const r = await fetch('http://127.0.0.1:' + (state.serverPort || 38472) + '/api/lastfm/scrobble', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sk: lastfmState.sessionKey,
          apiKey: lastfmState.apiKey,
          apiSecret: lastfmState.apiSecret,
          artist: meta.artist,
          track: meta.title,
          album: meta.album,
          duration: dur,
          timestamp: timestamp || Math.floor(Date.now() / 1000)
        })
      });
      const d = await r.json();
      if (d && d.success) {
        const statusEl = document.getElementById('lastfm-status-label');
        if (statusEl) statusEl.textContent = `Scrobbled: ${meta.artist} — ${meta.title} (@${lastfmState.username})`;
      }
    } catch (_) {}
  }

  function onLastFmTrackStart(track) {
    if (!track) return;
    const key = (track.id || '') + '::' + (track.title || '') + '::' + (track.artist || '');
    if (lastfmState.currentTrackKey !== key) {
      lastfmState.currentTrackKey = key;
      lastfmState.startedAtUnix = Math.floor(Date.now() / 1000);
      lastfmState.playedSeconds = 0;
      lastfmState.scrobbled = false;
      lastfmState.nowPlayingSent = false;
    }
    lastfmState.lastTickTime = performance.now();
    if (lastfmState.npTimer) clearTimeout(lastfmState.npTimer);
    lastfmState.npTimer = setTimeout(() => {
      if (state.currentTrack && !el.nativeAudio?.paused && !lastfmState.nowPlayingSent) {
        lastfmState.nowPlayingSent = true;
        sendLastFmNowPlaying(state.currentTrack);
      }
    }, 1500);
  }

  function onLastFmTimeUpdate() {
    if (!lastfmState.enabled || !lastfmState.sessionKey || !state.currentTrack || !el.nativeAudio || el.nativeAudio.paused) {
      lastfmState.lastTickTime = performance.now();
      return;
    }
    if (!lastfmState.nowPlayingSent && el.nativeAudio.currentTime > 1.0) {
      lastfmState.nowPlayingSent = true;
      sendLastFmNowPlaying(state.currentTrack);
    }
    const now = performance.now();
    const dt = (now - (lastfmState.lastTickTime || now)) / 1000;
    lastfmState.lastTickTime = now;
    if (dt > 0 && dt < 2.5) {
      lastfmState.playedSeconds += dt;
    }
    if (lastfmState.scrobbled) {
      if (el.nativeAudio.currentTime < 3 && lastfmState.playedSeconds > 25) {
        lastfmState.currentTrackKey = '';
        onLastFmTrackStart(state.currentTrack);
      }
      return;
    }
    const dur = typeof getReliableTrackDuration === 'function' ? getReliableTrackDuration() : (state.currentTrack.duration || 0);
    const effDur = dur > 0 ? dur : 180;
    if (effDur < 25) return;
    const targetSeconds = Math.min(240, Math.max(25, effDur * 0.5));
    if (lastfmState.playedSeconds >= targetSeconds) {
      lastfmState.scrobbled = true;
      sendLastFmScrobble(state.currentTrack, lastfmState.startedAtUnix);
    }
  }

  var preloadedTrack10sFired = false;
  var preloadAudioEl = null;

  var TRACK_STATS_KEY = 'riff_track_stats';
  var _trackStatsMem = null;

  function getTrackStatsMap() {
    if (_trackStatsMem && typeof _trackStatsMem === 'object') return _trackStatsMem;
    try {
      const raw = localStorage.getItem(TRACK_STATS_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      _trackStatsMem = (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
    } catch (_) {
      _trackStatsMem = {};
    }
    return _trackStatsMem;
  }

  function saveTrackStatsMap() {
    if (!_trackStatsMem) return;
    try {
      localStorage.setItem(TRACK_STATS_KEY, JSON.stringify(_trackStatsMem));
    } catch (_) {}
  }

  function getTrackStatId(track) {
    if (!track) return '';
    if (typeof getTrackCanonicalId === 'function') {
      const cid = getTrackCanonicalId(track);
      if (cid) return cid;
    }
    if (track.id) return String(track.id);
    const a = String(track.artist || '').trim().toLowerCase();
    const t = String(track.title || '').trim().toLowerCase();
    return t ? `${a}:${t}` : '';
  }

  function getTrackPlayStats(track) {
    const key = getTrackStatId(track);
    if (!key) return { plays: 0, lastPlayed: 0, totalMs: 0 };
    const map = getTrackStatsMap();
    const entry = map[key];
    if (!entry || typeof entry !== 'object') return { plays: 0, lastPlayed: 0, totalMs: 0 };
    return {
      plays: Number(entry.plays) || 0,
      lastPlayed: Number(entry.lastPlayed) || 0,
      totalMs: Number(entry.totalMs) || 0
    };
  }
  window.getTrackStatsMap = getTrackStatsMap;
  window.getTrackPlayStats = getTrackPlayStats;

  var RECAP_LOG_KEY = 'riff_recap_log';
  var RECAP_BUILT_IN_PRESET_NAMES = {
    p_default: 'Normal',
    p_slowed: 'Slowed + Reverb',
    p_nightcore: 'Nightcore',
    p_bass: 'Bass Boost',
    p_lofi: 'Lo-Fi',
    p_8d: '8D Audio',
    p_vaporwave: 'Vaporwave',
    p_concert: 'Concert Hall',
    p_vocal: 'Vocal Boost',
    p_daycore: 'Daycore'
  };

  function getActivePresetLabel() {
    const pid = (typeof state !== 'undefined' && state && state.activePresetId) || localStorage.getItem('riff_active_preset') || 'p_default';
    if (RECAP_BUILT_IN_PRESET_NAMES[pid]) return RECAP_BUILT_IN_PRESET_NAMES[pid];
    if (typeof state !== 'undefined' && state && Array.isArray(state.customPresets)) {
      const found = state.customPresets.find(p => p && String(p.id) === String(pid));
      if (found && found.name) return String(found.name).trim();
    }
    try {
      const raw = JSON.parse(localStorage.getItem('devsize_custom_presets') || '[]');
      if (Array.isArray(raw)) {
        const found = raw.find(p => p && String(p.id) === String(pid));
        if (found && found.name) return String(found.name).trim();
      }
    } catch (_) {}
    const activeChip = document.querySelector('#presets-container .preset-chip.active, #sb-inline-presets-list .preset-chip.active');
    if (activeChip && activeChip.textContent) return activeChip.textContent.trim();
    return 'Normal';
  }
  window.getActivePresetLabel = getActivePresetLabel;

  function hasUserListeningHistory() {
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
      const statsMap = getTrackStatsMap();
      if (statsMap && typeof statsMap === 'object') {
        for (const k of Object.keys(statsMap)) {
          const entry = statsMap[k];
          if (entry && (Number(entry.plays) > 0 || Number(entry.totalMs) > 0)) return true;
        }
      }
    } catch (_) {}
    return false;
  }
  window.hasUserListeningHistory = hasUserListeningHistory;

  function getRecapLogEntries() {
    try {
      if (!hasUserListeningHistory()) {
        ['recapArchive', 'riff_recap_archive', 'devsize_recap_archive', RECAP_LOG_KEY].forEach((k) => {
          try { localStorage.removeItem(k); } catch (_) {}
          if (window.__RIFF_STORAGE_MAP__ && Object.prototype.hasOwnProperty.call(window.__RIFF_STORAGE_MAP__, k)) {
            delete window.__RIFF_STORAGE_MAP__[k];
          }
        });
        return [];
      }
      const raw = localStorage.getItem(RECAP_LOG_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function recordRecapListeningEntry(track, listenedSec, presetName) {
    if (!track || !(listenedSec >= 15)) return;
    const title = String(track.title || '').trim();
    if (!title) return;
    const artist = String(track.artist || 'Unknown Artist').trim();
    const id = getTrackStatId(track) || String(track.id || `${artist}:${title}`);
    const cover = (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(track) : '') || track.thumbnail || track.cover || '';
    const preset = String(presetName || getActivePresetLabel() || 'Normal').trim();
    const list = getRecapLogEntries();
    list.push({
      ts: Date.now(),
      id,
      title,
      artist,
      cover,
      sec: Math.round(listenedSec),
      preset
    });
    if (list.length > 2500) {
      list.splice(0, list.length - 2500);
    }
    try {
      localStorage.setItem(RECAP_LOG_KEY, JSON.stringify(list));
    } catch (_) {}
  }

  var RECAP_MIN_PLAYED_TRACKS = 15;
  var RECAP_MONTH_SHORT_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  var RECAP_MONTH_FULL_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  function resolveRecapPeriodSpec(periodSpec = 'monthly') {
    const now = new Date();
    if (periodSpec && typeof periodSpec === 'object' && periodSpec.periodId) {
      return periodSpec;
    }
    const raw = String(periodSpec || 'monthly').trim();
    const ymMatch = raw.match(/^(\d{4})-(\d{1,2})$/);
    if (ymMatch) {
      const year = parseInt(ymMatch[1], 10);
      const monthNum = Math.max(1, Math.min(12, parseInt(ymMatch[2], 10)));
      const monthIdx = monthNum - 1;
      const paddedMonth = String(monthNum).padStart(2, '0');
      const startTs = new Date(year, monthIdx, 1).getTime();
      const endTs = new Date(year, monthIdx + 1, 1).getTime();
      return {
        period: 'monthly',
        periodId: `${year}-${paddedMonth}`,
        year,
        month: monthIdx,
        startTs,
        endTs,
        cardTitle: `${RECAP_MONTH_SHORT_NAMES[monthIdx]} ${year}`,
        periodLabel: `${RECAP_MONTH_FULL_NAMES[monthIdx]} ${year} Recap`
      };
    }
    const yMatch = raw.match(/^(\d{4})$/);
    if (yMatch || raw === 'yearly' || (raw === 'auto' && now.getMonth() === 11)) {
      const year = yMatch ? parseInt(yMatch[1], 10) : (now.getMonth() === 0 && now.getDate() <= 10 ? now.getFullYear() - 1 : now.getFullYear());
      const startTs = new Date(year, 0, 1).getTime();
      const endTs = new Date(year + 1, 0, 1).getTime();
      return {
        period: 'yearly',
        periodId: String(year),
        year,
        month: -1,
        startTs,
        endTs,
        cardTitle: `RECAP ${year}`,
        periodLabel: `${year} Yearly Recap`
      };
    }
    const targetDate = now.getDate() <= 7 ? new Date(now.getFullYear(), now.getMonth() - 1, 1) : new Date(now.getFullYear(), now.getMonth(), 1);
    const year = targetDate.getFullYear();
    const monthIdx = targetDate.getMonth();
    const paddedMonth = String(monthIdx + 1).padStart(2, '0');
    const startTs = new Date(year, monthIdx, 1).getTime();
    const endTs = new Date(year, monthIdx + 1, 1).getTime();
    return {
      period: 'monthly',
      periodId: `${year}-${paddedMonth}`,
      year,
      month: monthIdx,
      startTs,
      endTs,
      cardTitle: `${RECAP_MONTH_SHORT_NAMES[monthIdx]} ${year}`,
      periodLabel: `${RECAP_MONTH_FULL_NAMES[monthIdx]} ${year} Recap`
    };
  }
  window.resolveRecapPeriodSpec = resolveRecapPeriodSpec;

  function computeRecapStats(period = 'monthly') {
    const spec = resolveRecapPeriodSpec(period);
    const startTs = spec.startTs;
    const endTs = spec.endTs;
    const periodLabel = spec.periodLabel;

    const allLogs = getRecapLogEntries();
    const entries = allLogs.filter(e => e && Number(e.ts) >= startTs && Number(e.ts) < endTs);

    let totalSec = 0;
    const todSec = [0, 0, 0, 0];
    const presetCounts = new Map();
    const artistMap = new Map();
    const trackMap = new Map();
    let totalPlayEvents = 0;

    for (const item of entries) {
      const sec = Math.max(15, Number(item.sec) || 0);
      totalSec += sec;
      totalPlayEvents += 1;
      const d = new Date(Number(item.ts) || Date.now());
      const hr = d.getHours();
      if (hr >= 6 && hr < 12) todSec[0] += sec;
      else if (hr >= 12 && hr < 18) todSec[1] += sec;
      else if (hr >= 18 && hr < 24) todSec[2] += sec;
      else todSec[3] += sec;

      const pName = String(item.preset || 'Normal').trim() || 'Normal';
      presetCounts.set(pName, (presetCounts.get(pName) || 0) + 1);

      const rawArtist = String(item.artist || 'Unknown Artist').trim();
      const primaryArtist = rawArtist.split(/,|&| feat\.? | ft\.? /i)[0].trim() || rawArtist;
      const aKey = primaryArtist.toLowerCase();
      if (aKey) {
        const prevA = artistMap.get(aKey) || { name: primaryArtist, cover: item.cover || '', plays: 0, sec: 0 };
        prevA.plays += 1;
        prevA.sec += sec;
        if (!prevA.cover && item.cover) prevA.cover = item.cover;
        artistMap.set(aKey, prevA);
      }

      const tKey = String(item.id || `${aKey}:${String(item.title || '').toLowerCase()}`);
      const prevT = trackMap.get(tKey) || {
        id: item.id || tKey,
        title: item.title || 'Untitled',
        artist: item.artist || 'Unknown Artist',
        cover: item.cover || '',
        plays: 0,
        sec: 0
      };
      prevT.plays += 1;
      prevT.sec += sec;
      if (!prevT.cover && item.cover) prevT.cover = item.cover;
      trackMap.set(tKey, prevT);
    }

    const statsMap = getTrackStatsMap();
    const historyList = (typeof state !== 'undefined' && state && Array.isArray(state.history)) ? state.history : [];
    const byKey = new Map();
    historyList.forEach(t => {
      if (!t) return;
      const k = getTrackStatId(t);
      if (k && !byKey.has(k)) byKey.set(k, t);
    });

    Object.keys(statsMap).forEach(k => {
      const st = statsMap[k];
      if (!st) return;
      const lastPlayed = Number(st.lastPlayed) || 0;
      const plays = Number(st.plays) || 0;
      if (!(plays > 0) || !(lastPlayed >= startTs && lastPlayed < endTs)) return;
      if (trackMap.has(k)) return;
      const tr = byKey.get(k);
      if (!tr || !tr.title) return;
      const sec = Math.max(plays * 165, Math.round((Number(st.totalMs) || 0) / 1000));
      totalSec += sec;
      totalPlayEvents += plays;
      const hr = new Date(lastPlayed).getHours();
      if (hr >= 6 && hr < 12) todSec[0] += sec;
      else if (hr >= 12 && hr < 18) todSec[1] += sec;
      else if (hr >= 18 && hr < 24) todSec[2] += sec;
      else todSec[3] += sec;
      const cover = (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(tr) : '') || tr.thumbnail || tr.cover || '';
      const rawArtist = String(tr.artist || 'Unknown Artist').trim();
      const primaryArtist = rawArtist.split(/,|&| feat\.? | ft\.? /i)[0].trim() || rawArtist;
      const aKey = primaryArtist.toLowerCase();
      if (aKey) {
        const prevA = artistMap.get(aKey) || { name: primaryArtist, cover, plays: 0, sec: 0 };
        prevA.plays += plays;
        prevA.sec += sec;
        if (!prevA.cover && cover) prevA.cover = cover;
        artistMap.set(aKey, prevA);
      }
      trackMap.set(k, {
        id: tr.id || k,
        title: tr.title || 'Untitled',
        artist: rawArtist,
        cover,
        plays,
        sec,
        url: tr.url || '',
        platform: tr.platform || 'ytmusic'
      });
    });

    historyList.forEach(tr => {
      if (!tr || !tr.title) return;
      const playedAt = Number(tr.playedAt) || 0;
      if (!(playedAt >= startTs && playedAt < endTs)) return;
      const k = getTrackStatId(tr) || String(tr.id || `${String(tr.artist || '').toLowerCase()}:${String(tr.title || '').toLowerCase()}`);
      if (!k || trackMap.has(k)) return;
      const sec = Math.max(120, Number(tr.duration) || 180);
      totalSec += sec;
      totalPlayEvents += 1;
      const hr = new Date(playedAt).getHours();
      if (hr >= 6 && hr < 12) todSec[0] += sec;
      else if (hr >= 12 && hr < 18) todSec[1] += sec;
      else if (hr >= 18 && hr < 24) todSec[2] += sec;
      else todSec[3] += sec;
      const cover = (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(tr) : '') || tr.thumbnail || tr.cover || '';
      const rawArtist = String(tr.artist || 'Unknown Artist').trim();
      const primaryArtist = rawArtist.split(/,|&| feat\.? | ft\.? /i)[0].trim() || rawArtist;
      const aKey = primaryArtist.toLowerCase();
      if (aKey) {
        const prevA = artistMap.get(aKey) || { name: primaryArtist, cover, plays: 0, sec: 0 };
        prevA.plays += 1;
        prevA.sec += sec;
        if (!prevA.cover && cover) prevA.cover = cover;
        artistMap.set(aKey, prevA);
      }
      trackMap.set(k, {
        id: tr.id || k,
        title: tr.title,
        artist: rawArtist,
        cover,
        plays: 1,
        sec,
        url: tr.url || '',
        platform: tr.platform || 'ytmusic'
      });
    });

    if (presetCounts.size === 0 && trackMap.size > 0) {
      presetCounts.set(getActivePresetLabel(), trackMap.size);
    }

    const todSum = todSec.reduce((a, b) => a + b, 0) || 1;
    const timeOfDay = todSec.map(v => Math.round((v / todSum) * 100));

    let topPresetName = getActivePresetLabel() || 'Normal';
    let topPresetCount = 0;
    let totalPresetCount = 0;
    presetCounts.forEach((cnt, name) => {
      totalPresetCount += cnt;
      if (cnt > topPresetCount) {
        topPresetCount = cnt;
        topPresetName = name;
      }
    });
    const topPresetPct = totalPresetCount > 0 ? Math.round((topPresetCount / totalPresetCount) * 100) : 100;

    const topArtists = Array.from(artistMap.values())
      .sort((a, b) => (b.plays - a.plays) || (b.sec - a.sec))
      .slice(0, 5)
      .map(a => ({ name: a.name, cover: a.cover, plays: a.plays }));

    const topTracks = Array.from(trackMap.values())
      .sort((a, b) => (b.plays - a.plays) || (b.sec - a.sec))
      .slice(0, 5)
      .map(t => ({
        id: t.id,
        title: t.title,
        artist: t.artist,
        cover: t.cover,
        plays: t.plays,
        url: t.url || '',
        platform: t.platform || 'ytmusic'
      }));

    const playedTrackCount = Math.max(trackMap.size, totalPlayEvents);
    const isEligible = trackMap.size >= RECAP_MIN_PLAYED_TRACKS || (trackMap.size >= 5 && totalPlayEvents >= RECAP_MIN_PLAYED_TRACKS);
    const minutes = totalSec > 0 ? Math.max(1, Math.round(totalSec / 60)) : 0;
    const hours = Number((minutes / 60).toFixed(1));
    const cover = (topTracks[0] && topTracks[0].cover) || (topArtists[0] && topArtists[0].cover) || '';

    return {
      period: spec.period,
      periodId: spec.periodId,
      cardTitle: spec.cardTitle,
      periodLabel,
      year: spec.year,
      month: spec.month,
      playedTrackCount,
      uniqueTrackCount: trackMap.size,
      totalPlayEvents,
      isEligible,
      cover,
      minutes,
      hours,
      timeOfDay,
      topPreset: { name: topPresetName, count: topPresetCount, pct: topPresetPct },
      topArtists,
      topTracks
    };
  }

  function isRecapPeriodEligible(period = 'monthly') {
    const stats = computeRecapStats(period);
    return Boolean(stats && stats.isEligible && stats.playedTrackCount >= RECAP_MIN_PLAYED_TRACKS && Array.isArray(stats.topTracks) && stats.topTracks.length > 0);
  }

  function getEligibleRecapPeriodIds() {
    const candidateSpecs = new Map();
    const addCandidateFromTs = (ts) => {
      const n = Number(ts);
      if (!(n > 946684800000)) return;
      const d = new Date(n);
      const y = d.getFullYear();
      const m = d.getMonth() + 1;
      const mId = `${y}-${String(m).padStart(2, '0')}`;
      if (!candidateSpecs.has(mId)) candidateSpecs.set(mId, mId);
      const yId = String(y);
      if (!candidateSpecs.has(yId)) candidateSpecs.set(yId, yId);
    };

    const allLogs = getRecapLogEntries();
    allLogs.forEach(e => {
      if (e && e.ts) addCandidateFromTs(e.ts);
    });
    const statsMap = getTrackStatsMap();
    Object.keys(statsMap).forEach(k => {
      const st = statsMap[k];
      if (st && st.lastPlayed) addCandidateFromTs(st.lastPlayed);
    });
    const historyList = (typeof state !== 'undefined' && state && Array.isArray(state.history)) ? state.history : [];
    historyList.forEach(tr => {
      if (tr && tr.playedAt) addCandidateFromTs(tr.playedAt);
    });

    const eligible = [];
    candidateSpecs.forEach((periodId) => {
      const st = computeRecapStats(periodId);
      if (st && st.isEligible && st.playedTrackCount >= RECAP_MIN_PLAYED_TRACKS && st.topTracks && st.topTracks.length > 0) {
        eligible.push(st);
      }
    });
    return eligible;
  }

  window.computeRecapStats = computeRecapStats;
  window.isRecapPeriodEligible = isRecapPeriodEligible;
  window.getEligibleRecapPeriodIds = getEligibleRecapPeriodIds;
  window.recordRecapListeningEntry = recordRecapListeningEntry;

  var trackStatsSession = {
    key: '',
    track: null,
    accumulatedMs: 0,
    lastTickMs: 0,
    countedPlay: false,
    flushedMs: 0,
    diskCacheNotified: false,
    recapLoggedSec: 0,
    presetName: 'Normal'
  };

  function extractRawStreamUrlForTrack(track) {
    if (track && track._lastRawStreamUrl) return String(track._lastRawStreamUrl);
    if (track && track._preloadedRawStreamUrl) return String(track._preloadedRawStreamUrl);
    const curSrc = el.nativeAudio && el.nativeAudio.src ? String(el.nativeAudio.src) : '';
    if (curSrc.includes('/api/audio-proxy?')) {
      try {
        const u = new URL(curSrc);
        const target = u.searchParams.get('url') || '';
        if (target) return target;
      } catch (_) {}
    }
    return '';
  }

  function triggerSmartDiskCacheIfEligible(track, statsEntry) {
    if (!track || trackStatsSession.diskCacheNotified) return;
    const isLocalTrack = track.platform === 'local' || isStaticTikTokTrack(track);
    const isFav = typeof isTrackFavorited === 'function' && isTrackFavorited(track);
    const playCount = Number(statsEntry && statsEntry.plays) || 0;
    const shouldCache = Boolean(!isLocalTrack && !track.isCached && (isFav || playCount >= 2));
    if (shouldCache) trackStatsSession.diskCacheNotified = true;
    const rawStreamUrl = shouldCache ? extractRawStreamUrlForTrack(track) : '';
    const port = state.serverPort || 38472;
    fetch(`http://127.0.0.1:${port}/api/cache-track`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: track.id || '',
        resolvedId: track.resolvedYtId || track._sourceMeta?.id || '',
        url: track.url || '',
        platform: track.platform || state.platform || 'ytmusic',
        title: track.title || '',
        artist: track.artist || '',
        duration: Number(track.duration) || 0,
        thumbnail: track.thumbnail || track.cover || '',
        sourceMeta: track._sourceMeta || null,
        rawStreamUrl: rawStreamUrl,
        quality: localStorage.getItem('riff_audio_quality') || 'medium',
        shouldCache: Boolean(shouldCache && (rawStreamUrl || isFav)),
        isFavorite: Boolean(isFav),
        resolveIfMissing: Boolean(isFav && !rawStreamUrl)
      })
    }).then((r) => (r && r.ok ? r.json() : null)).then((d) => {
      if (d && d.success && d.cached && d.id) {
        track.isCached = true;
        track._cachedId = d.id;
        if (typeof cachedTrackIds !== 'undefined' && cachedTrackIds instanceof Set) {
          cachedTrackIds.add(cleanTrackId(d.id));
          if (track.id) cachedTrackIds.add(cleanTrackId(track.id));
        }
      }
    }).catch(() => {});
  }

  function resetTrackStatsSession(track) {
    trackStatsSession.key = getTrackStatId(track);
    trackStatsSession.track = track || null;
    trackStatsSession.accumulatedMs = 0;
    trackStatsSession.lastTickMs = 0;
    trackStatsSession.countedPlay = false;
    trackStatsSession.flushedMs = 0;
    trackStatsSession.diskCacheNotified = false;
    trackStatsSession.recapLoggedSec = 0;
    trackStatsSession.presetName = getActivePresetLabel();
  }

  function flushTrackStatsSession(forceComplete = false) {
    if (!trackStatsSession.key || !trackStatsSession.track) return;
    const totalSecNow = Math.round(trackStatsSession.accumulatedMs / 1000);
    const unloggedSec = totalSecNow - (trackStatsSession.recapLoggedSec || 0);
    if (totalSecNow >= 15 && unloggedSec >= 15) {
      recordRecapListeningEntry(trackStatsSession.track, unloggedSec, getActivePresetLabel() || trackStatsSession.presetName);
      trackStatsSession.recapLoggedSec = totalSecNow;
    }
    const durSec = typeof getReliableTrackDuration === 'function' ? getReliableTrackDuration() : (Number(trackStatsSession.track.duration) || 0);
    const playThresholdMs = (durSec > 0 && durSec < 40) ? Math.max(8000, Math.round(durSec * 600)) : 25000;
    const audioPos = (el.nativeAudio && Number.isFinite(el.nativeAudio.currentTime)) ? el.nativeAudio.currentTime : 0;
    const reachedEnd = Boolean(forceComplete && (trackStatsSession.accumulatedMs >= 5000 || (durSec > 0 && audioPos >= Math.max(5, durSec - 5))));
    if (!trackStatsSession.countedPlay && (trackStatsSession.accumulatedMs >= playThresholdMs || reachedEnd)) {
      trackStatsSession.countedPlay = true;
      const map = getTrackStatsMap();
      const prev = map[trackStatsSession.key] || { plays: 0, lastPlayed: 0, totalMs: 0 };
      const deltaMs = Math.max(0, Math.round(trackStatsSession.accumulatedMs - trackStatsSession.flushedMs));
      const next = {
        plays: (Number(prev.plays) || 0) + 1,
        lastPlayed: Date.now(),
        totalMs: (Number(prev.totalMs) || 0) + deltaMs
      };
      map[trackStatsSession.key] = next;
      trackStatsSession.flushedMs = trackStatsSession.accumulatedMs;
      saveTrackStatsMap();
      triggerSmartDiskCacheIfEligible(trackStatsSession.track, next);
      return;
    }
    if (trackStatsSession.countedPlay) {
      const deltaMs = Math.max(0, Math.round(trackStatsSession.accumulatedMs - trackStatsSession.flushedMs));
      if (deltaMs >= 1000) {
        const map = getTrackStatsMap();
        const prev = map[trackStatsSession.key] || { plays: 1, lastPlayed: Date.now(), totalMs: 0 };
        map[trackStatsSession.key] = {
          plays: Math.max(1, Number(prev.plays) || 1),
          lastPlayed: Date.now(),
          totalMs: (Number(prev.totalMs) || 0) + deltaMs
        };
        trackStatsSession.flushedMs = trackStatsSession.accumulatedMs;
        saveTrackStatsMap();
      }
    }
  }

  function accumulateTrackStatsTick(nowMs) {
    const curTrack = state.currentTrack;
    if (!curTrack) return;
    const curKey = getTrackStatId(curTrack);
    if (!curKey) return;
    if (trackStatsSession.key !== curKey) {
      resetTrackStatsSession(curTrack);
      trackStatsSession.lastTickMs = nowMs;
      return;
    }
    if (trackStatsSession.lastTickMs > 0) {
      const dt = nowMs - trackStatsSession.lastTickMs;
      if (dt > 0 && dt <= 5000) {
        trackStatsSession.accumulatedMs += dt;
      }
    }
    trackStatsSession.lastTickMs = nowMs;
    const durSec = typeof getReliableTrackDuration === 'function' ? getReliableTrackDuration() : (Number(curTrack.duration) || 0);
    const playThresholdMs = (durSec > 0 && durSec < 40) ? Math.max(8000, Math.round(durSec * 600)) : 25000;
    if (!trackStatsSession.countedPlay && trackStatsSession.accumulatedMs >= playThresholdMs) {
      flushTrackStatsSession(false);
    } else if (trackStatsSession.countedPlay && (trackStatsSession.accumulatedMs - trackStatsSession.flushedMs) >= 10000) {
      flushTrackStatsSession(false);
    }
  }

  var RAM_PREFETCH_MAX_TRACKS = 2;
  var RAM_PREFETCH_MAX_BYTES = 16 * 1024 * 1024;
  var RAM_PREFETCH_SINGLE_CAP = 10 * 1024 * 1024;
  var ramPrefetchCache = new Map();
  var ramPrefetchBytes = 0;
  var ramPrefetchInflight = new Map();
  var activeRamBlobUrl = null;
  var pendingRevokeBlobUrls = new Set();

  function releaseActiveRamBlobIfStale(nextSrc) {
    if (activeRamBlobUrl && activeRamBlobUrl !== nextSrc) {
      let stillCached = false;
      for (const entry of ramPrefetchCache.values()) {
        if (entry && entry.blobUrl === activeRamBlobUrl) {
          stillCached = true;
          break;
        }
      }
      if (!stillCached) {
        try { URL.revokeObjectURL(activeRamBlobUrl); } catch (_) {}
      }
      activeRamBlobUrl = null;
    }
    for (const staleUrl of Array.from(pendingRevokeBlobUrls)) {
      if (staleUrl !== nextSrc) {
        try { URL.revokeObjectURL(staleUrl); } catch (_) {}
        pendingRevokeBlobUrls.delete(staleUrl);
      }
    }
  }

  function evictRamPrefetchEntry(key) {
    const entry = ramPrefetchCache.get(key);
    if (!entry) return;
    ramPrefetchCache.delete(key);
    ramPrefetchBytes = Math.max(0, ramPrefetchBytes - (Number(entry.bytes) || 0));
    if (entry.blobUrl) {
      if (entry.blobUrl === activeRamBlobUrl) {
        pendingRevokeBlobUrls.add(entry.blobUrl);
      } else {
        try { URL.revokeObjectURL(entry.blobUrl); } catch (_) {}
      }
    }
  }

  function putRamPrefetchEntry(key, entry) {
    if (!key || !entry) return;
    if (ramPrefetchCache.has(key)) {
      evictRamPrefetchEntry(key);
    }
    const size = Number(entry.bytes) || 0;
    if (size > RAM_PREFETCH_MAX_BYTES) {
      if (entry.blobUrl && entry.blobUrl !== activeRamBlobUrl) {
        try { URL.revokeObjectURL(entry.blobUrl); } catch (_) {}
      }
      return;
    }
    while (ramPrefetchCache.size >= RAM_PREFETCH_MAX_TRACKS || (ramPrefetchBytes + size) > RAM_PREFETCH_MAX_BYTES) {
      const oldestKey = ramPrefetchCache.keys().next().value;
      if (!oldestKey) break;
      evictRamPrefetchEntry(oldestKey);
    }
    ramPrefetchCache.set(key, entry);
    ramPrefetchBytes += size;
  }

  function getRamPrefetchedEntry(track, quality) {
    if (!track) return null;
    const key = getTrackStatId(track);
    if (!key || !ramPrefetchCache.has(key)) return null;
    const entry = ramPrefetchCache.get(key);
    if (!entry) return null;
    if (quality && entry.quality && entry.quality !== quality) {
      evictRamPrefetchEntry(key);
      return null;
    }
    if (!entry.blobUrl && (!entry.ts || (Date.now() - entry.ts > 180000))) {
      evictRamPrefetchEntry(key);
      return null;
    }
    ramPrefetchCache.delete(key);
    ramPrefetchCache.set(key, entry);
    return entry;
  }

  function pruneRamPrefetchForQueue() {
    const keepKeys = new Set();
    if (state.currentTrack) {
      const curKey = getTrackStatId(state.currentTrack);
      if (curKey) keepKeys.add(curKey);
    }
    if (Array.isArray(state.queue) && state.queueIndex >= 0) {
      for (let i = 1; i <= RAM_PREFETCH_MAX_TRACKS; i++) {
        const idx = typeof getSmartPeekNextIndex === 'function' ? getSmartPeekNextIndex(i) : (state.queueIndex + i);
        const t = (idx >= 0 && idx < state.queue.length) ? state.queue[idx] : null;
        if (t) {
          const k = getTrackStatId(t);
          if (k) keepKeys.add(k);
        }
      }
    }
    for (const k of Array.from(ramPrefetchCache.keys())) {
      if (!keepKeys.has(k)) {
        evictRamPrefetchEntry(k);
        prefetchedTrackKeys.delete(k);
      }
    }
    for (const [k, ctrl] of Array.from(ramPrefetchInflight.entries())) {
      if (!keepKeys.has(k)) {
        try { ctrl.abort(); } catch (_) {}
        ramPrefetchInflight.delete(k);
      }
    }
  }

  function clearRamPrefetchCache() {
    for (const ctrl of ramPrefetchInflight.values()) {
      try { ctrl.abort(); } catch (_) {}
    }
    ramPrefetchInflight.clear();
    for (const k of Array.from(ramPrefetchCache.keys())) {
      evictRamPrefetchEntry(k);
    }
    releaseActiveRamBlobIfStale(null);
  }

  function trimIdleAudioCaches() {
    if (!state || !state.isPlaying) {
      clearRamPrefetchCache();
      clearQueuedStreamPrefetch();
    }
  }
  window.trimIdleAudioCaches = trimIdleAudioCaches;

  window.addEventListener('beforeunload', () => {
    flushTrackStatsSession(false);
    clearRamPrefetchCache();
  });

  async function warmUpNextAudioBuffer(streamUrl, track, quality) {
    if (!streamUrl || typeof streamUrl !== 'string') return;
    if (streamUrl.includes('.m3u8') || streamUrl.includes('/api/local-track') || streamUrl.startsWith('blob:') || streamUrl.startsWith('file:')) return;
    const key = getTrackStatId(track);
    if (!key) return;
    const existing = ramPrefetchCache.get(key);
    if (existing && existing.blobUrl && existing.quality === quality) return;
    if (ramPrefetchInflight.has(key)) return;
    const ctrl = new AbortController();
    ramPrefetchInflight.set(key, ctrl);
    const timeoutId = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 25000);
    try {
      const resp = await fetch(streamUrl, { cache: 'no-store', signal: ctrl.signal });
      if (!resp || !resp.ok) return;
      const contentLen = parseInt(resp.headers.get('content-length') || '0', 10);
      if (contentLen > RAM_PREFETCH_SINGLE_CAP) return;
      const contentType = resp.headers.get('content-type') || 'audio/mp4';
      let blob = null;
      let total = 0;
      if (resp.body && typeof resp.body.getReader === 'function') {
        const reader = resp.body.getReader();
        const chunks = [];
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength) {
            total += value.byteLength;
            if (total > RAM_PREFETCH_SINGLE_CAP) {
              try { reader.cancel(); } catch (_) {}
              return;
            }
            chunks.push(value);
          }
        }
        if (total < 16384) return;
        blob = new Blob(chunks, { type: contentType });
      } else {
        const ab = await resp.arrayBuffer();
        total = ab ? ab.byteLength : 0;
        if (total < 16384 || total > RAM_PREFETCH_SINGLE_CAP) return;
        blob = new Blob([ab], { type: contentType });
      }
      if (!blob || ctrl.signal.aborted) return;
      const blobUrl = URL.createObjectURL(blob);
      const curEntry = ramPrefetchCache.get(key) || {
        key,
        streamUrl,
        rawStreamUrl: (track && track._preloadedRawStreamUrl) || '',
        quality: quality || 'medium',
        sourceMeta: (track && track._preloadedSourceMeta) || null,
        resolvedId: (track && track.resolvedYtId) || '',
        isHls: false,
        ts: Date.now()
      };
      putRamPrefetchEntry(key, {
        ...curEntry,
        blobUrl,
        bytes: total,
        ts: Date.now()
      });
      if (track) {
        track._preloadedStreamUrl = blobUrl;
        track._preloadedAt = Date.now();
        track._preloadedStreamQuality = quality || 'medium';
      }
    } catch (_) {
    } finally {
      clearTimeout(timeoutId);
      if (ramPrefetchInflight.get(key) === ctrl) {
        ramPrefetchInflight.delete(key);
      }
    }
  }

  var streamInfoClientInflight = new Map();

  function getStreamInflightKey(track, quality) {
    if (!track) return '';
    const base = (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(track) : '')
      || track.resolvedYtId
      || track.id
      || track.url
      || `${track.artist || ''}::${track.title || ''}`;
    return base ? `${String(base).toLowerCase()}::${quality || 'medium'}` : '';
  }

  async function preloadNextTrackStream() {
    if (!state.queue || state.queueIndex < 0) return;
    const nextIdx = getSmartPeekNextIndex(1);
    const nextTrack = (nextIdx >= 0 && nextIdx < state.queue.length) ? state.queue[nextIdx] : null;
    if (!nextTrack || nextTrack.isCached || nextTrack.platform === 'local' || isStaticTikTokTrack(nextTrack)) return;
    const curQuality = localStorage.getItem('riff_audio_quality') || 'medium';
    const cachedRam = getRamPrefetchedEntry(nextTrack, curQuality);
    if (cachedRam && cachedRam.blobUrl) {
      nextTrack._preloadedStreamUrl = cachedRam.blobUrl;
      nextTrack._preloadedRawStreamUrl = cachedRam.rawStreamUrl || '';
      nextTrack._preloadedAt = cachedRam.ts;
      nextTrack._preloadedStreamQuality = curQuality;
      return;
    }
    if (nextTrack._preloadedStreamUrl && nextTrack._preloadedStreamQuality === curQuality) {
      warmUpNextAudioBuffer(nextTrack._preloadedStreamUrl, nextTrack, curQuality);
      return;
    }
    const inflightKey = getStreamInflightKey(nextTrack, curQuality);
    if (inflightKey && streamInfoClientInflight.has(inflightKey)) return;
    const ctrl = new AbortController();
    const isNextExact = isTrackExactFromSearch(nextTrack, nextTrack._userQueued ? 'queue' : null);
    const resolvedId = isNextExact ? nextTrack.id : (nextTrack.resolvedYtId || nextTrack.id);
    const qQuality = encodeURIComponent(curQuality);
    const qFallback = encodeURIComponent(nextTrack.searchQuery || ((nextTrack.artist ? nextTrack.artist + ' - ' : '') + (nextTrack.title || '')));
    const isRiffStream = localStorage.getItem('riff_library_streaming') === '1' ? '&riffStream=1' : '';
    const exactParam = isNextExact ? '&exact=1' : '';
    const fetchUrl = `http://127.0.0.1:${state.serverPort}/api/stream-info?id=${encodeURIComponent(resolvedId || '')}&url=${encodeURIComponent(nextTrack.url || '')}&platform=${encodeURIComponent(nextTrack.platform || 'ytmusic')}&title=${encodeURIComponent(nextTrack.title || '')}&artist=${encodeURIComponent(nextTrack.artist || '')}&duration=${encodeURIComponent(nextTrack.duration || 0)}&q=${qFallback}&quality=${qQuality}${exactParam}${isRiffStream}&prefetch=1`;
    const runPromise = (async () => {
      try {
        const res = await fetch(fetchUrl, { signal: ctrl.signal });
        const data = await res.json();
        if (data && data.success && data.streamUrl) {
          if (data.isLocal) {
            nextTrack.isCached = true;
            if (data.cachedId) nextTrack._cachedId = data.cachedId;
            if (nextTrack.id) cachedTrackIds.add(cleanTrackId(nextTrack.id));
          }
          if (data.sourceMeta) {
            nextTrack._preloadedSourceMeta = data.sourceMeta;
          }
          nextTrack._preloadedStreamUrl = data.streamUrl;
          nextTrack._preloadedRawStreamUrl = data.rawStreamUrl || '';
          nextTrack._preloadedAt = Date.now();
          nextTrack._preloadedStreamQuality = curQuality;
          if (!isNextExact && data.resolvedId && /^[a-zA-Z0-9_-]{11}$/.test(data.resolvedId)) {
            nextTrack.resolvedYtId = data.resolvedId;
          }
          if (!data.isLocal) {
            const ramKey = getTrackStatId(nextTrack);
            if (ramKey) {
              putRamPrefetchEntry(ramKey, {
                key: ramKey,
                streamUrl: data.streamUrl,
                rawStreamUrl: data.rawStreamUrl || '',
                quality: curQuality,
                sourceMeta: data.sourceMeta || null,
                resolvedId: data.resolvedId || '',
                isHls: Boolean(data.isHls),
                blobUrl: '',
                bytes: 0,
                ts: Date.now()
              });
            }
            if (!state.currentTrack || !isSameTrack(state.currentTrack, nextTrack)) {
              warmUpNextAudioBuffer(data.streamUrl, nextTrack, curQuality);
            }
          }
          return data;
        }
        return null;
      } catch (_) {
        return null;
      } finally {
        if (inflightKey && streamInfoClientInflight.get(inflightKey)?.promise === runPromise) {
          streamInfoClientInflight.delete(inflightKey);
        }
      }
    })();
    if (inflightKey) {
      streamInfoClientInflight.set(inflightKey, { promise: runPromise, controller: ctrl });
    }
    await runPromise;
  }

  function prefetchUpcomingQueueStreams() {
    if (!state.queue || state.queueIndex < 0) return;
    pruneRamPrefetchForQueue();
    preloadNextTrackStream();
  }

  var cfTailAudio = null;
  var cfTailTimer = null;

  function stopCrossfadeTail() {
    if (cfTailTimer) { clearInterval(cfTailTimer); cfTailTimer = null; }
    if (cfTailAudio) {
      try { cfTailAudio.pause(); cfTailAudio.removeAttribute('src'); cfTailAudio.load(); } catch (_) {}
    }
  }
  function startCrossfadeTailFromCurrent(fadeSec) {
    if (!el.nativeAudio || !el.nativeAudio.src || el.nativeAudio.paused) return;
    const src = el.nativeAudio.src;
    if (src.startsWith('blob:')) return;
    stopCrossfadeTail();
    if (!cfTailAudio) {
      cfTailAudio = new Audio();
      cfTailAudio.crossOrigin = 'anonymous';
    }
    const startVol = state.isMuted ? 0 : Math.max(0, Math.min(1, state.volume * state.volume * (state.audioSettings?.volume || 1)));
    if (startVol <= 0.01) return;
    try {
      cfTailAudio.src = src;
      cfTailAudio.playbackRate = el.nativeAudio.playbackRate || 1;
      cfTailAudio.currentTime = el.nativeAudio.currentTime || 0;
      cfTailAudio.volume = startVol;
      if (currentAudioOutputDeviceId && currentAudioOutputDeviceId !== 'default' && typeof cfTailAudio.setSinkId === 'function') {
        cfTailAudio.setSinkId(currentAudioOutputDeviceId).catch(() => {});
      }
      const prevAudio = el.nativeAudio;
      cfTailAudio.play().then(() => {
        try {
          if (prevAudio && prevAudio.src === src && !prevAudio.paused) {
            prevAudio.pause();
          }
        } catch (_) {}
      }).catch(() => {});
      const t0 = performance.now();
      const durMs = Math.max(500, fadeSec * 1000);
      cfTailTimer = setInterval(() => {
        const p = Math.min(1, (performance.now() - t0) / durMs);
        cfTailAudio.volume = Math.max(0, startVol * Math.cos(p * Math.PI * 0.5));
        if (p >= 1) stopCrossfadeTail();
      }, 40);
    } catch (_) {
      stopCrossfadeTail();
    }
  }


  function saveLastPlaybackState() {
    if (!state.currentTrack) return;
    try {
      localStorage.setItem('riff_last_playback_state', JSON.stringify({
        track: state.currentTrack,
        currentTime: (el.nativeAudio && Number.isFinite(el.nativeAudio.currentTime)) ? el.nativeAudio.currentTime : 0,
        queue: (state.queue || []).slice(0, 40),
        queueIndex: state.queueIndex
      }));
    } catch (_) {}
  }


  async function playTrack(track, queueList = null, startIndex = -1, context = null) {
    if (track) {
      track._retryCount = 0;
      track._gaveUp = false;
      track._playKickRetried = false;
      track._localRetried = false;
      track.isUnavailable = false;
      delete track._unavailNotice;
      delete track._errorRetryStage;
      delete track._playNextPriority;
      delete track._playNext;
      delete track._userQueued;
      if (typeof removeFailedTrack === 'function') {
        removeFailedTrack(track);
      }
      if (!(Number(track.duration) > 0)) {
        track._hadNoDurationOnImport = true;
      }
      repairTikTokTrack(track);
    }
    const prevStatsSession = trackStatsSession.key && trackStatsSession.track
      ? { ...trackStatsSession }
      : null;
    resetTrackStatsSession(track);
    const ramQuality = localStorage.getItem('riff_audio_quality') || 'medium';
    const ramHit = track ? getRamPrefetchedEntry(track, ramQuality) : null;
    if (track && ramHit) {
      if (ramHit.blobUrl) {
        track._preloadedStreamUrl = ramHit.blobUrl;
        track._preloadedStreamQuality = ramHit.quality || ramQuality;
        track._preloadedAt = ramHit.ts || Date.now();
      } else if (!track._preloadedStreamUrl && ramHit.streamUrl) {
        track._preloadedStreamUrl = ramHit.streamUrl;
        track._preloadedStreamQuality = ramHit.quality || ramQuality;
        track._preloadedAt = ramHit.ts || Date.now();
      }
      if (ramHit.rawStreamUrl) track._preloadedRawStreamUrl = ramHit.rawStreamUrl;
      if (ramHit.sourceMeta && !track._preloadedSourceMeta) track._preloadedSourceMeta = ramHit.sourceMeta;
      if (ramHit.resolvedId && !track.resolvedYtId && /^[a-zA-Z0-9_-]{11}$/.test(ramHit.resolvedId)) {
        track.resolvedYtId = ramHit.resolvedId;
      }
    }
    const isLocalUrl = track && track._preloadedStreamUrl && (track._preloadedStreamUrl.includes('/api/local-track') || track._preloadedStreamUrl.startsWith('file:') || track._preloadedStreamUrl.startsWith('blob:'));
    if (track && !isLocalUrl && (!track._preloadedAt || (Date.now() - track._preloadedAt > 180000))) {
      delete track._preloadedStreamUrl;
      delete track._preloadedStreamQuality;
      delete track._preloadedAt;
    }
    if (track && !track._errorRetryStage) track._errorRetryStage = 0;
    if (track && track.artist) track.artist = stripYoutubeTopic(track.artist);
    if (track && track._preloadedStreamUrl && !String(track._preloadedStreamUrl).startsWith('http') && !String(track._preloadedStreamUrl).startsWith('blob:')) {
      delete track._preloadedStreamUrl;
      delete track._preloadedStreamQuality;
    }
    preloadedTrack10sFired = false;
    lastDisplayedSec = -1;
    lastDisplayedDur = -1;
    if (typeof lastTimeupdateSec !== 'undefined') lastTimeupdateSec = -1;
    if (syncState && syncState.active) {
      const overlay = document.getElementById('sync-mode-overlay');
      if (!overlay || overlay.classList.contains('hidden')) {
        syncState.active = false;
      } else {
        return;
      }
    }
    applyTrackRenames(track);
    if (typeof queueList === "number") { startIndex = queueList; queueList = state.queue; }
    if (!track || !el.nativeAudio) return;
    const selectedQuality = localStorage.getItem('riff_audio_quality') || 'medium';
    if (track._preloadedStreamQuality && track._preloadedStreamQuality !== selectedQuality) {
      delete track._preloadedStreamUrl;
      delete track._preloadedStreamQuality;
    }
    prioritizeTrackStream(track);
    state.isLoadingTrack = true;
    resetLevelWatcher();
    vizPrev = null;
    if (state.currentTrack && state.currentTrack.id !== track.id && !navigatingBack) pushPlayHistory(state.currentTrack);

    if (!state._isNaturalEnding && state.myWaveActive && state.currentTrack && !isSameTrack(state.currentTrack, track)) {
      const curId = (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(state.currentTrack) : '') || state.currentTrack.id;
      if (state._skipRecordedFor !== curId) {
        const cur = (el.nativeAudio && typeof el.nativeAudio.currentTime === 'number') ? el.nativeAudio.currentTime : 0;
        if (cur < 12 && typeof recordWaveSkip === 'function') {
          recordWaveSkip(state.currentTrack);
        }
      }
    }
    state._skipRecordedFor = null;

    if (el.nativeAudio && !crossfadeFadeInPending) {
      try {
        if (!el.nativeAudio.paused) el.nativeAudio.pause();
        el.nativeAudio.currentTime = 0;
      } catch (_) {}
    }

    if (context !== 'album') currentAlbumPlayRunId++;
    state._streamRecoverCount = 0;
    if (context === 'album' || context === 'playlist' || context === 'favorites' || context === 'search' || context === 'history' || context === 'artist' || context === 'local' || (track && track.platform === 'local')) {
      state.isRadioQueue = false;
      state.myWaveActive = false;
    }
    crossfadeTriggered = false;
    state.nextTrackPrefetched = false;
    state._autoplayNearEndChecked = false;
    initAudioContext();
    el.nativeAudio.preload = 'auto';

    try { if (el.nativeAudio && !el.nativeAudio.paused && !crossfadeFadeInPending) el.nativeAudio.pause(); } catch (_) {}

    if (hlsInstance) {
      try { hlsInstance.destroy(); } catch (e) {}
      hlsInstance = null;
    }

    state.isPlaying = false;
    updatePlayPauseButton(false, true);

    state.isLoadingLyrics = true;
    state.lyricsLoaded = false;
    if (state.isTvKaraokeOpen && typeof updateTvkLyricsStatus === 'function') updateTvkLyricsStatus();

    if (el.lyricsContainer) el.lyricsContainer.scrollTop = 0;
    if (typeof lyricsScrollRaf !== 'undefined' && lyricsScrollRaf) {
      cancelAnimationFrame(lyricsScrollRaf);
      lyricsScrollRaf = 0;
    }
    state.lastActiveLyricIdx = -1;
    state.forceLyricsScroll = true;
    state.forceSnapLyrics = true;

    if (el.timeCurrent) el.timeCurrent.textContent = '0:00';
    if (el.tvkTimeCurrent) el.tvkTimeCurrent.textContent = '0:00';
    if (el.timeDuration) el.timeDuration.textContent = formatDuration(track.duration || 0);
    if (el.tvkTimeDuration) el.tvkTimeDuration.textContent = formatDuration(track.duration || 0);
    if (el.tvkSeekSlider) el.tvkSeekSlider.value = 0;
    scrubPrevKnobX = null;
    if (typeof window.triggerScrubberReset === 'function') {
      window.triggerScrubberReset(0);
    } else {
      scrubProgress = 0;
      if (typeof window.syncPlaybarProgressModeRender === 'function') window.syncPlaybarProgressModeRender(0);
    }
    resetAudioBufferUI();
    if (!el.progressEl || !el.progressEl.isConnected) {
      el.progressEl = document.getElementById('scrubber-track');
    }
    if (!el.scrubberCanvas || !el.scrubberCanvas.isConnected) {
      el.scrubberCanvas = document.getElementById('squiggly-canvas');
    }
    if (!el.ccPlayhead || !el.ccPlayhead.isConnected) {
      el.ccPlayhead = document.getElementById('cc-playhead');
    }
    if (typeof refreshCachedSpinners === 'function') refreshCachedSpinners();

    const isCachedOrLocal = isTrackLocallyCached(track);
    if (isCachedOrLocal) track.isCached = true;

    if (!isCachedOrLocal && !track._preloadedStreamUrl && track.platform !== 'local') {
      if (el.trackLoadingOverlay) {
        if (el.trackLoadingTitle) el.trackLoadingTitle.textContent = track.title || 'loading track...';
        if (el.trackLoadingSub) el.trackLoadingSub.textContent = track.artist ? `${track.artist} • buffering stream` : 'buffering audio stream';
        el.trackLoadingOverlay.classList.remove('hidden');
      }
    } else {
      if (el.trackLoadingOverlay) el.trackLoadingOverlay.classList.add('hidden');
    }

    state.loadToken++;
    const currentToken = state.loadToken;
    if (typeof smoothFadeToken === 'number') smoothFadeToken++;
    clearInitialLoadWatchdog();
    clearPlaybackStallTimer();
    activeStreamRecovery = null;

    const prevAbortController = state.currentAbortController;
    const fetchController = new AbortController();
    state.currentAbortController = fetchController;
    if (prevAbortController) {
      try { prevAbortController.abort(); } catch (_) {}
    }
    const signal = fetchController.signal;
    let didTimeoutAbort = false;
    const fetchAbortTimeout = setTimeout(() => {
      didTimeoutAbort = true;
      try { fetchController.abort(); } catch (_) {}
    }, 22000);
    const activeStatKey = getTrackStatId(track);
    if (activeStatKey && ramPrefetchInflight.has(activeStatKey) && (!track._preloadedStreamUrl || !String(track._preloadedStreamUrl).startsWith('blob:'))) {
      try { ramPrefetchInflight.get(activeStatKey).abort(); } catch (_) {}
      ramPrefetchInflight.delete(activeStatKey);
    }

    state.audioDurationStale = true;
    state.currentTrack = track;
    if (context !== null) state.currentTrackContext = context;
    if (startIndex !== -1) state.currentTrackIndexInContext = startIndex;
    else if (state.queueIndex >= 0) state.currentTrackIndexInContext = state.queueIndex;

    const isFreshQueue = Boolean(queueList && queueList !== state.queue && context !== 'queue' && (!track || !track._isAutoplay));
    if (isFreshQueue) {
      state.queue = [...queueList];
      if (startIndex >= 0 && startIndex < state.queue.length && isSameTrack(state.queue[startIndex], track)) {
        state.queueIndex = startIndex;
      } else {
        state.queueIndex = state.queue.findIndex(t => isSameTrack(t, track));
      }
      if (state.queueIndex === -1) {
        state.queue.unshift(track);
        state.queueIndex = 0;
      }
      state.queueHistory = [state.queueIndex];
      state._autoplayEpoch = (state._autoplayEpoch || 0) + 1;
      state._autoplayBuffering = false;
      state._autoplayPool = [];
      state._autoplayPromise = null;
      state._autoplayKey = '';
      state._autoplayLastAttemptKey = '';
      state._autoplayAnchorSeeds = null;
      if (context !== 'radio') {
        state._trackRadioLoading = false;
        state._trackRadioToken = (state._trackRadioToken || 0) + 1;
      }
    } else {
      let existingIndex = -1;
      if (queueList === state.queue && startIndex >= 0 && startIndex < state.queue.length) {
        existingIndex = startIndex;
      } else if (startIndex >= 0 && startIndex < state.queue.length && isSameTrack(state.queue[startIndex], track)) {
        existingIndex = startIndex;
      } else if (state.queueIndex >= 0 && state.queueIndex < state.queue.length && isSameTrack(state.queue[state.queueIndex], track)) {
        existingIndex = state.queueIndex;
      } else {
        existingIndex = state.queue.findIndex(t => isSameTrack(t, track));
      }
      if (existingIndex === -1) {
        state.queue.push(track);
        state.queueIndex = state.queue.length - 1;
      } else {
        state.queueIndex = existingIndex;
      }
      recordPlayedIndex(state.queueIndex);
    }

    updateNowPlayingUI(track);
    updatePlayPauseButton(false, true);

    const scheduleAfterPaint = (fn) => {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => setTimeout(fn, 0));
      } else {
        setTimeout(fn, 0);
      }
    };
    scheduleAfterPaint(() => {
      if (prevStatsSession) {
        const savedSession = trackStatsSession;
        trackStatsSession = prevStatsSession;
        try { flushTrackStatsSession(false); } catch (_) {}
        trackStatsSession = savedSession;
      }
      if (currentToken !== state.loadToken) return;
      sendStateToServer();
      saveLastPlaybackState();
      emitPluginEvent('trackchange', track);
      if (typeof updateTopMomentPin === 'function') updateTopMomentPin();
      if (isFreshQueue || !state._shufflePlayedIndices || !state._shufflePlayedIds) {
        state._shufflePlayedIndices = new Set();
        state._shufflePlayedIds = new Set();
      }
      if (isFreshQueue) {
        state._shuffleOrder = [];
        state._shuffleOrderPos = -1;
      }
      if (state.queueIndex >= 0) state._shufflePlayedIndices.add(state.queueIndex);
      const curCanIdForShuffle = getShuffleTrackId(track, state.queueIndex);
      if (curCanIdForShuffle) state._shufflePlayedIds.add(curCanIdForShuffle);
      if (!navigatingBack) {
        recordSmartShuffleTrack(track, state.queueIndex);
      }
      if (state.isShuffle && state.queue.length > 0 && state.queueIndex >= 0) {
        syncSmartShuffleAfterPlay(state.queueIndex, isFreshQueue);
      }
      if (track && !track._isAutoplay) {
        if (isFreshQueue) {
          state._autoplayPool = [];
        }
        const seeds = [{
          artist: track.artist || '',
          title: track.title || '',
          id: track.id || '',
          weight: 3
        }];
        const otherTracks = (state.queue || []).filter(t => t && !t._isAutoplay && !isSameTrack(t, track));
        for (const t of otherTracks.slice(0, 2)) {
          seeds.push({
            artist: t.artist || '',
            title: t.title || '',
            id: t.id || '',
            weight: 3
          });
        }
        state._autoplayAnchorSeeds = seeds;
      }
      updateQueueBadge();
      if (typeof window.refreshCompactSidebarPopovers === 'function') window.refreshCompactSidebarPopovers();
      if (state.currentView === 'queue') renderQueueView();
      if (typeof maybePrepareAutoplay === 'function') maybePrepareAutoplay();

      track.playedAt = Date.now();
      state.history = state.history.filter(t => !isSameTrack(t, track));
      state.history.unshift(track);
      if (state.history.length > 100) state.history.pop();
      try { localStorage.setItem('devsize_history', JSON.stringify(state.history)); } catch (_) {}
      updateHistoryBadge();
      if (state.currentView === 'history') renderHistoryView();
      pruneRamPrefetchForQueue();
    });

    if (!track.thumbnail && track.platform !== 'local') {
      fetch(`http://127.0.0.1:${state.serverPort}/api/track-cover?artist=${encodeURIComponent(track.artist || '')}&title=${encodeURIComponent(track.title || '')}`)
        .then(res => res.ok ? res.json() : null)
        .then(data => {
          if (data && data.cover) {
            track.thumbnail = data.cover;
            if (currentToken === state.loadToken && state.currentTrack && isSameTrack(state.currentTrack, track)) {
              updateNowPlayingUI(track);
            }
          }
        })
        .catch(() => {});
    }

    if (window._lyricsLoadDebounceTimer) {
      clearTimeout(window._lyricsLoadDebounceTimer);
      window._lyricsLoadDebounceTimer = null;
    }
    const lyricsSourcePref = localStorage.getItem('riff_lyrics_source') || 'auto';
    const lyricsTrackIdKey = `${(track && track.id) || `${track.artist || ''}:${track.title || ''}`}:${lyricsSourcePref}`;
    const hasSessionLyrics = typeof lyricsSessionCache !== 'undefined' && lyricsSessionCache && lyricsSessionCache.has(lyricsTrackIdKey);
    if (hasSessionLyrics) {
      loadSyncedLyrics(track.title, track.artist, currentToken);
    } else {
      window._lyricsLoadDebounceTimer = setTimeout(() => {
        window._lyricsLoadDebounceTimer = null;
        if (currentToken === state.loadToken && state.currentTrack && isSameTrack(state.currentTrack, track)) {
          loadSyncedLyrics(track.title, track.artist, currentToken);
        }
      }, 850);
    }

    try {
      const activeCtx = context || state.currentTrackContext;
      const isExactSearchTrack = isTrackExactFromSearch(track, activeCtx);
      const canUseCachedLocal = isExactSearchTrack
        ? (isStaticTikTokTrack(track) || (track.id && cachedTrackIds.has(cleanTrackId(track.id))))
        : (isTrackLocallyCached(track));
      if (canUseCachedLocal) {
        track.isCached = true;
        repairTikTokTrack(track);
        const clean = isExactSearchTrack
          ? cleanTrackId(track.id || '')
          : cleanTrackId(track._cachedId || track.resolvedYtId || track.id || '');
        const localExactParam = isExactSearchTrack ? '&exact=1' : '';
        const localStreamUrl = `http://127.0.0.1:${state.serverPort}/api/local-track?id=${encodeURIComponent(clean)}&title=${encodeURIComponent(track.title || '')}&artist=${encodeURIComponent(track.artist || '')}${localExactParam}`;
        if (currentToken !== state.loadToken) return;
        releaseActiveRamBlobIfStale(null);
        if (el.trackLoadingOverlay) el.trackLoadingOverlay.classList.add('hidden');
        startAudioElementSource(localStreamUrl, { isHls: false, token: currentToken });
        applyAudioSettings();
        return;
      }

      if (track.platform === 'local') {
        const streamUrl = track.url || (track.path ? (track.path.startsWith('file:') ? track.path : 'file://' + encodeURI(track.path)) : `http://127.0.0.1:${state.serverPort}/api/library-file?id=${encodeURIComponent(track.id)}`);
        if (currentToken !== state.loadToken) return;
        releaseActiveRamBlobIfStale(null);
        startAudioElementSource(streamUrl, { isHls: false, token: currentToken });
        applyAudioSettings();
        return;
      }

      if (track._preloadedStreamUrl && !(track._errorRetryStage > 0)) {
        const preloadedUrl = track._preloadedStreamUrl;
        if (track._preloadedRawStreamUrl) {
          track._lastRawStreamUrl = track._preloadedRawStreamUrl;
        }
        const isRamBlob = String(preloadedUrl).startsWith('blob:');
        releaseActiveRamBlobIfStale(isRamBlob ? preloadedUrl : null);
        if (isRamBlob) activeRamBlobUrl = preloadedUrl;
        if (track._preloadedSourceMeta) {
          track._sourceMeta = track._preloadedSourceMeta;
          delete track._preloadedSourceMeta;
        }
        delete track._preloadedStreamUrl;
        delete track._preloadedAt;
        if (currentToken !== state.loadToken) return;
        if (preloadAudioEl && preloadedUrl && preloadAudioEl.src !== preloadedUrl) {
          try { preloadAudioEl.removeAttribute('src'); preloadAudioEl.load(); } catch (_) {}
        }
        startAudioElementSource(preloadedUrl, { isHls: preloadedUrl.includes('.m3u8'), token: currentToken });
        applyAudioSettings();
        return;
      }

      let resolvedUrl = track.url;
      let resolvedId = isExactSearchTrack ? track.id : (track.resolvedYtId || track.id);

      const qQuality = encodeURIComponent(selectedQuality);
      const qSearch = encodeURIComponent(track.searchQuery || ((track.artist ? track.artist + ' - ' : '') + track.title));
      const isRiffStream = localStorage.getItem('riff_library_streaming') === '1' ? '&riffStream=1' : '';
      const resolvedPlat = (track.platform && track.platform !== 'riff')
        ? track.platform
        : ((state.platform === 'soundcloud' && (!track.url || !/youtube\.com|youtu\.be/i.test(track.url))) ? 'soundcloud' : (track.platform || state.platform || 'ytmusic'));
      const exactParam = isExactSearchTrack ? '&exact=1' : '';
      const streamInfoUrl = `http://127.0.0.1:${state.serverPort}/api/stream-info?url=${encodeURIComponent(resolvedUrl || '')}&id=${encodeURIComponent(resolvedId || '')}&platform=${encodeURIComponent(resolvedPlat)}&title=${encodeURIComponent(track.title || '')}&artist=${encodeURIComponent(track.artist || '')}&duration=${encodeURIComponent(track.duration || 0)}&thumbnail=${encodeURIComponent(track.thumbnail || '')}&quality=${qQuality}&q=${qSearch}${exactParam}${isRiffStream}`;

      let data = null;
      const inflightKey = getStreamInflightKey(track, selectedQuality);
      const inflightEntry = inflightKey ? streamInfoClientInflight.get(inflightKey) : null;
      if (inflightEntry && inflightEntry.promise && !inflightEntry.controller?.signal?.aborted) {
        let onAbortWait = null;
        let capTimer = null;
        const waited = await Promise.race([
          inflightEntry.promise.catch(() => null),
          new Promise((resolve) => {
            onAbortWait = () => resolve(null);
            if (signal.aborted) return resolve(null);
            signal.addEventListener('abort', onAbortWait, { once: true });
            capTimer = setTimeout(() => resolve(null), 10000);
          })
        ]);
        if (capTimer) clearTimeout(capTimer);
        if (onAbortWait) signal.removeEventListener('abort', onAbortWait);
        if (currentToken !== state.loadToken) return;
        if (waited && waited.success && waited.streamUrl) {
          data = waited;
        }
      }

      const fetchStreamInfoJson = async (url) => {
        let res;
        try {
          res = await fetch(url, { signal });
        } catch (fetchErr) {
          if (fetchErr instanceof TypeError && !signal.aborted) {
            await new Promise(r => setTimeout(r, 400));
            res = await fetch(url, { signal });
          } else {
            throw fetchErr;
          }
        }
        return await res.json();
      };

      if (!data) {
        try {
          data = await fetchStreamInfoJson(streamInfoUrl);
        } catch (firstErr) {
          if (currentToken !== state.loadToken || signal.aborted) throw firstErr;
          data = await fetchStreamInfoJson(`${streamInfoUrl}&bust=${Date.now()}`);
        }
        if (currentToken !== state.loadToken) return;
        if ((!data || !data.success || !data.streamUrl) && !(data && data.exact) && !isExactSearchTrack && navigator.onLine && !signal.aborted) {
          try {
            const retriedData = await fetchStreamInfoJson(`${streamInfoUrl}&bust=${Date.now()}`);
            if (retriedData && retriedData.success && retriedData.streamUrl) {
              data = retriedData;
            }
          } catch (_) {}
        }
      }

      if (currentToken !== state.loadToken) return;
      if (data && data.sourceMeta) {
        track._sourceMeta = data.sourceMeta;
        if (!track.thumbnail && data.sourceMeta.thumbnail) {
          track.thumbnail = data.sourceMeta.thumbnail;
          if (state.currentTrack && isSameTrack(state.currentTrack, track) && typeof updateActiveCoverBg === 'function') {
            updateActiveCoverBg();
          }
        }
      }
      if (data && data.cachedId) {
        track._cachedId = data.cachedId;
      }
      releaseActiveRamBlobIfStale(null);
      if (data && data.rawStreamUrl) {
        track._lastRawStreamUrl = data.rawStreamUrl;
      }
      if (data && data.isLocal) {
        track.isCached = true;
        if (track.id) cachedTrackIds.add(cleanTrackId(track.id));
        if (data.cachedId) cachedTrackIds.add(cleanTrackId(data.cachedId));
      }
      if (!isExactSearchTrack && track.title && typeof getTrackNormalizedKey === 'function') {
        const metaTrack = track;
        const metaData = data;
        const metaToken = currentToken;
        setTimeout(() => {
          if (metaToken !== state.loadToken) return;
          const normKey = getTrackNormalizedKey(metaTrack.artist, metaTrack.title);
          const isSyntheticItemId = (idStr) => !idStr || /^(cand_|dz_|it_|sp_|ym_|alb_|local_|track_|dz-|it-|gn_|lfm_|mb_|ia_|tt_|vk_|trk_)/i.test(String(idStr));
          const syncTrackMetaInList = (list) => {
            if (!Array.isArray(list)) return false;
            let changed = false;
            for (const item of list) {
              if (!item || !item.title) continue;
              if (isSameTrack(item, metaTrack) || (!isExactSearchTrack && getTrackNormalizedKey(item.artist, item.title) === normKey && isSyntheticItemId(item.id))) {
                if (metaTrack._sourceMeta) item._sourceMeta = metaTrack._sourceMeta;
                if (metaTrack._cachedId) item._cachedId = metaTrack._cachedId;
                if (metaTrack.isCached) item.isCached = true;
                if (metaData?.resolvedId && /^[a-zA-Z0-9_-]{11}$/.test(metaData.resolvedId) && (isSyntheticItemId(item.id) || isSameTrack(item, metaTrack))) {
                  item.resolvedYtId = metaData.resolvedId;
                }
                changed = true;
              }
            }
            return changed;
          };
          if (syncTrackMetaInList(state.favorites)) {
            try { localStorage.setItem('devsize_favorites', JSON.stringify(state.favorites)); } catch (_) {}
          }
          if (Array.isArray(state.playlists)) {
            let plUpdated = false;
            for (const pl of state.playlists) {
              if (pl && syncTrackMetaInList(pl.tracks)) plUpdated = true;
            }
            if (plUpdated) {
              try { localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists)); } catch (_) {}
            }
          }
        }, 0);
      }

      if (!data || !data.success || !data.streamUrl) {
        if (!navigator.onLine) {
          showToast('Offline: this track is not available in local cache');
          throw new Error('Offline: track not cached locally');
        }
        throw new Error((data && data.error) || 'Failed to extract audio stream');
      }

      if (!isExactSearchTrack && !isStaticTikTokTrack(track) && data.resolvedId && /^[a-zA-Z0-9_-]{11}$/.test(data.resolvedId)) {
        const prevTrackId = track.id;
        const resolvedIdForPin = data.resolvedId;
        const pinTrackRef = track;
        const pinToken = currentToken;
        track.resolvedYtId = data.resolvedId;
        track.id = data.resolvedId;

        setTimeout(() => {
          if (pinToken !== state.loadToken) return;
          try {
            const pinnedList = safeJson('riff_sidebar_pinned_tracks', []);
            if (Array.isArray(pinnedList) && pinnedList.length > 0) {
              let updated = false;
              const isTarget = t => (prevTrackId && t.id === prevTrackId) ||
                                    isSameTrack(t, pinTrackRef) ||
                                    (t.title && pinTrackRef.title && typeof getTrackNormalizedKey === 'function' &&
                                     getTrackNormalizedKey(t.artist, t.title) === getTrackNormalizedKey(pinTrackRef.artist, pinTrackRef.title));
              if (state.currentTrackContext === 'sidebar-pinned' || pinnedList.some(isTarget)) {
                pinnedList.forEach(item => {
                  if (isTarget(item)) {
                    item.id = resolvedIdForPin;
                    updated = true;
                  }
                });
                if (updated) {
                  localStorage.setItem('riff_sidebar_pinned_tracks', JSON.stringify(pinnedList.slice(0, 50)));
                }
              }
            }
          } catch (_) {}
        }, 0);
      }

      if (preloadAudioEl && track._preloadedStreamUrl && preloadAudioEl.src !== track._preloadedStreamUrl) {
        try { preloadAudioEl.removeAttribute('src'); preloadAudioEl.load(); } catch (_) {}
      }
      startAudioElementSource(data.streamUrl, { isHls: Boolean(data.isHls), token: currentToken });
      applyAudioSettings();
    } catch (err) {
      if (currentToken !== state.loadToken) return;
      if (err && err.name === 'AbortError' && !didTimeoutAbort) return;
      console.warn('Track playback notice:', err);
      clearPlaybackLoadingUI(false);
      state.isPlaying = false;
      document.body.classList.remove('is-playing');
      showToast(didTimeoutAbort ? 'Stream request timed out' : (err.message || 'Could not load audio stream'), 'error');
    } finally {
      clearTimeout(fetchAbortTimeout);
      if (state.currentAbortController === fetchController) {
        state.currentAbortController = null;
      }
    }
    if (state.isRadioQueue && state.queue.length - 1 - state.queueIndex <= 3) ensureInfiniteWaveQueue();
    if (typeof maybePrepareAutoplay === 'function') maybePrepareAutoplay();
  }


  function pauseSmooth() {
    if (isAppClosing) saveLastPlaybackState();
    stopCrossfadeTail();
    clearInitialLoadWatchdog();
    clearPlaybackStallTimer();
    state.isLoadingTrack = false;
    const curToken = ++smoothFadeToken;
    isPauseFading = true;
    frozenCurTime = (el.nativeAudio && Number.isFinite(el.nativeAudio.currentTime)) ? el.nativeAudio.currentTime : 0;
    state.isPlaying = false;
    document.body.classList.remove('is-playing');
    setPlayPauseState(false, true);
    if (el.btnPlayPause) el.btnPlayPause.classList.remove('buffering');
    if (el.playbarSpinner) el.playbarSpinner.classList.add('hidden');
    if (el.playIcon) el.playIcon.classList.remove('hidden');
    if (el.pauseIcon) el.pauseIcon.classList.remove('hidden');
    stopVisualizers();
    if (el.coverContainer) el.coverContainer.classList.remove('spinning');
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = state.isPlaying ? 'playing' : 'paused';
    }
    if (isAppClosing) {
      sendDiscordRpcUpdate(null, false);
      sendStateToServer();
      updateMediaSession();
    } else {
      const deferPause = () => {
        if (curToken !== smoothFadeToken) return;
        saveLastPlaybackState();
        sendDiscordRpcUpdate(null, false);
        sendStateToServer();
        updateMediaSession();
      };
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => setTimeout(deferPause, 0));
      } else {
        setTimeout(deferPause, 0);
      }
    }

    const audio = el.nativeAudio;
    if (isAppClosing || !audio || audio.paused) {
      isPauseFading = false;
      if (audioEngine && audioEngine.fadeGain && audioEngine.ctx) {
        try {
          audioEngine.fadeGain.gain.cancelScheduledValues(audioEngine.ctx.currentTime);
          audioEngine.fadeGain.gain.setValueAtTime(0, audioEngine.ctx.currentTime);
        } catch (e) {}
      }
      if (audio) {
        try { audio.pause(); } catch (e) {}
      }
      if (state.secondaryAudio) {
        try { state.secondaryAudio.pause(); } catch (e) {}
      }
      if (audioEngine && audioEngine.flushEffects) {
        audioEngine.flushEffects();
      }
      return;
    }

    if (audioEngine && audioEngine.fadeGain && audioEngine.ctx) {
      try {
        const ct = audioEngine.ctx.currentTime;
        audioEngine.fadeGain.gain.cancelScheduledValues(ct);
        audioEngine.fadeGain.gain.setTargetAtTime(0, ct, 0.035);
      } catch (e) {}
    }

    setTimeout(() => {
      if (curToken !== smoothFadeToken) return;
      if (audio) {
        try { audio.pause(); } catch (e) {}
      }
      if (state.secondaryAudio) {
        try { state.secondaryAudio.pause(); } catch (e) {}
      }
      if (audioEngine && audioEngine.flushEffects) {
        audioEngine.flushEffects();
      }
    }, 170);
  }

  async function playSmooth() {
    const curToken = ++smoothFadeToken;
    const myLoadToken = state.loadToken;
    isPauseFading = false;
    state.isPlaying = true;
    document.body.classList.add('is-playing');
    setPlayPauseState(true, true);
    if (el.nativeAudio && el.nativeAudio.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      if (el.btnPlayPause) el.btnPlayPause.classList.remove('buffering');
      if (el.playbarSpinner) el.playbarSpinner.classList.add('hidden');
      updatePlayPauseButton(true, false);
    } else {
      setPlayPauseState(true, true);
    }
    if (el.playIcon) el.playIcon.classList.remove('hidden');
    if (el.pauseIcon) el.pauseIcon.classList.remove('hidden');

    initAudioContext();
    if (audioEngine && audioEngine.ctx && (audioEngine.ctx.state === 'suspended' || audioEngine.ctx.state === 'interrupted')) {
      audioEngine.ctx.resume().catch(() => {});
    }

    if (audioEngine && audioEngine.fadeGain && audioEngine.ctx) {
      try {
        const ct = audioEngine.ctx.currentTime;
        audioEngine.fadeGain.gain.cancelScheduledValues(ct);
        audioEngine.fadeGain.gain.setValueAtTime(1, ct);
      } catch (_) {}
    }

    applyAudioSettings();

    if (el.nativeAudio) {
      const attemptPlay = (isRetry) => {
        if (!el.nativeAudio || curToken !== smoothFadeToken || myLoadToken !== state.loadToken) return;
        if (!el.nativeAudio.getAttribute('src') || !state.currentTrack || state.currentTrack._gaveUp) return;
        try {
          const playPromise = el.nativeAudio.play();
          if (playPromise && typeof playPromise.then === 'function') {
            playPromise.then(() => {
              if (curToken !== smoothFadeToken || myLoadToken !== state.loadToken) return;
              if (el.nativeAudio && !el.nativeAudio.paused && el.nativeAudio.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
                clearPlaybackLoadingUI(true);
              }
            }).catch(e => {
              if (!el.nativeAudio || !el.nativeAudio.getAttribute('src') || !state.currentTrack || state.currentTrack._gaveUp) return;
              if (curToken !== smoothFadeToken || myLoadToken !== state.loadToken) return;
              if (!el.nativeAudio.paused) return;
              const errName = (e && e.name) ? e.name : '';
              const errMsg = (e && e.message) ? e.message : '';
              if (errName === 'AbortError') {
                if (!isRetry) {
                  setTimeout(() => {
                    if (curToken !== smoothFadeToken || myLoadToken !== state.loadToken) return;
                    if (!el.nativeAudio || !el.nativeAudio.paused || !state.isPlaying || !el.nativeAudio.getAttribute('src')) return;
                    if (el.nativeAudio.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
                      attemptPlay(true);
                    } else {
                      const onCanPlayRetry = () => {
                        if (curToken !== smoothFadeToken || myLoadToken !== state.loadToken) return;
                        if (el.nativeAudio && el.nativeAudio.paused && state.isPlaying && el.nativeAudio.getAttribute('src')) {
                          attemptPlay(true);
                        }
                      };
                      el.nativeAudio.addEventListener('canplay', onCanPlayRetry, { once: true });
                      watchInitialTrackLoad(myLoadToken, 7000);
                    }
                  }, 80);
                } else if (!activeStreamRecovery) {
                  recoverCurrentStream((el.nativeAudio && Number.isFinite(el.nativeAudio.currentTime)) ? el.nativeAudio.currentTime : 0);
                }
                return;
              }
              if (errName === 'NotSupportedError' || /no supported source|failed to load/i.test(errMsg)) {
                if (!activeStreamRecovery) {
                  recoverCurrentStream((el.nativeAudio && Number.isFinite(el.nativeAudio.currentTime)) ? el.nativeAudio.currentTime : 0);
                }
                return;
              }
              console.warn('Play error:', e);
              clearPlaybackLoadingUI(false);
              state.isPlaying = false;
              document.body.classList.remove('is-playing');
            });
          }
        } catch (e) {
          console.warn('Play error:', e);
        }
      };
      attemptPlay(false);
    }

    hasDrawnPausedFrame = false;
    startVisualizers();
    if (el.coverContainer && state.vfx.vinylSpin) el.coverContainer.classList.add('spinning');
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = state.isPlaying ? 'playing' : 'paused';
    }
    sendDiscordRpcUpdate(state.currentTrack, true);
    sendStateToServer();
    updateMediaSession();
    if (el.nativeAudio && el.nativeAudio.readyState < 3) {
      watchPlaybackStall();
    }
  }

  function stopAndResetPlayback() {
    state.loadToken = (state.loadToken || 0) + 1;
    if (state.currentAbortController) {
      try { state.currentAbortController.abort(); } catch (_) {}
      state.currentAbortController = null;
    }
    if (window._lyricsLoadDebounceTimer) {
      clearTimeout(window._lyricsLoadDebounceTimer);
      window._lyricsLoadDebounceTimer = null;
    }
    stopCrossfadeTail();
    clearInitialLoadWatchdog();
    clearPlaybackStallTimer();
    if (hlsInstance) {
      try { hlsInstance.destroy(); } catch (_) {}
      hlsInstance = null;
    }
    smoothFadeToken++;
    isPauseFading = false;
    frozenCurTime = 0;
    state.currentTrack = null;
    state.isPlaying = false;
    state.isLoadingTrack = false;
    state.audioDurationStale = true;
    state._pendingResumeTime = 0;
    if (el.nativeAudio) {
      try {
        el.nativeAudio.pause();
        el.nativeAudio.currentTime = 0;
        el.nativeAudio.removeAttribute('src');
        el.nativeAudio.load();
      } catch (_) {}
    }
    resetAudioBufferUI();
    if (typeof window.syncPlaybarProgressModeRender === 'function') window.syncPlaybarProgressModeRender(0);
    try { localStorage.removeItem('riff_last_playback_state'); } catch (_) {}
    document.body.classList.remove('is-playing');
    if (el.coverContainer) el.coverContainer.classList.remove('spinning');
    if (typeof stopVisualizers === 'function') stopVisualizers();
    clearPlaybackLoadingUI(false);
    if (typeof setPlayPauseState === 'function') setPlayPauseState(false, false);
    if (typeof updatePlayPauseButton === 'function') updatePlayPauseButton(false, false);
    if (typeof window.updateNowPlayingUI === 'function') window.updateNowPlayingUI(null);
    else if (typeof updateNowPlayingUI === 'function') updateNowPlayingUI(null);
    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.playbackState = 'none';
        navigator.mediaSession.metadata = null;
      } catch (_) {}
    }
    try {
      if (window.electronAPI && typeof window.electronAPI.discordRpcClear === 'function') {
        window.electronAPI.discordRpcClear();
      } else if (typeof sendDiscordRpcUpdate === 'function') {
        sendDiscordRpcUpdate(null, false);
      }
    } catch (_) {}
    if (typeof window.refreshQueuePanel === 'function') {
      try { window.refreshQueuePanel(); } catch (_) {}
    }
    if (typeof renderSidebarLibraryFeed === 'function') renderSidebarLibraryFeed(false);
  }

  window.stopAndResetPlayback = stopAndResetPlayback;
  window.pauseSmooth = pauseSmooth;
  window.playSmooth = playSmooth;

  async function startWaveIfIdle() {
    if (state.currentTrack) return false;
    if (!Array.isArray(state.vibeTracks) || state.vibeTracks.length === 0) {
      if (typeof fetchPersonalVibe === 'function') {
        await fetchPersonalVibe();
      }
    }
    if (Array.isArray(state.vibeTracks) && state.vibeTracks.length > 0) {
      state.queue = [...state.vibeTracks];
      state.queueIndex = 0;
      state.isRadioQueue = true;
      playTrack(state.queue[0], state.queue, 0);
      return true;
    }
    return false;
  }

  function togglePlayPause() {
    if (!state.currentTrack) {
      startWaveIfIdle();
      return;
    }
    if (state.currentTrack && (!el.nativeAudio || !el.nativeAudio.getAttribute('src'))) {
      const resumeSec = state._pendingResumeTime || 0;
      state._pendingResumeTime = 0;
      playTrack(state.currentTrack, state.queue, state.queueIndex).then(() => {
        if (resumeSec > 0 && el.nativeAudio) {
          const applyResume = () => { try { el.nativeAudio.currentTime = resumeSec; } catch (_) {} };
          if (el.nativeAudio.readyState >= 1) applyResume();
          else el.nativeAudio.addEventListener('loadedmetadata', applyResume, { once: true });
        }
      });
      return;
    }
    if (state.isLoadingTrack) {
      if (state.currentAbortController) {
        try { state.currentAbortController.abort(); } catch (_) {}
      }
      clearPlaybackLoadingUI(false);
      pauseSmooth();
      updatePlayPauseButton(false, false);
      return;
    }
    if (state.isPlaying) {
      pauseSmooth();
    } else {
      playSmooth();
    }
  }

  window.addEventListener('keydown', (e) => {
    if (e.code === 'MediaPlayPause' || e.key === 'MediaPlayPause') {
      e.preventDefault();
      e.stopImmediatePropagation();
      togglePlayPause();
      return;
    }
    if (e.code === 'MediaTrackNext' || e.key === 'MediaTrackNext') {
      e.preventDefault();
      e.stopImmediatePropagation();
      playNext();
      return;
    }
    if (e.code === 'MediaTrackPrevious' || e.key === 'MediaTrackPrevious') {
      e.preventDefault();
      e.stopImmediatePropagation();
      playPrev();
      return;
    }
    if (e.code === 'MediaStop' || e.key === 'MediaStop') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (state.isPlaying) pauseSmooth();
      return;
    }

    const isMod = e.ctrlKey || e.metaKey;
    if (isMod && (e.shiftKey || e.altKey)) {
      if (e.code === 'Space') {
        e.preventDefault();
        e.stopImmediatePropagation();
        togglePlayPause();
        return;
      }
      if (e.code === 'ArrowRight') {
        e.preventDefault();
        e.stopImmediatePropagation();
        playNext();
        return;
      }
      if (e.code === 'ArrowLeft') {
        e.preventDefault();
        e.stopImmediatePropagation();
        playPrev();
        return;
      }
      if (e.code === 'ArrowUp') {
        e.preventDefault();
        e.stopImmediatePropagation();
        const audio = (state.secondaryAudio && !state.secondaryAudio.paused) ? state.secondaryAudio : el.nativeAudio;
        if (audio) audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 5);
        return;
      }
      if (e.code === 'ArrowDown') {
        e.preventDefault();
        e.stopImmediatePropagation();
        const audio = (state.secondaryAudio && !state.secondaryAudio.paused) ? state.secondaryAudio : el.nativeAudio;
        if (audio) audio.currentTime = Math.max(0, audio.currentTime - 5);
        return;
      }
    }

    if (typeof window.runKeyboardShortcut !== 'function' || !window.runKeyboardShortcut(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const active = document.activeElement;
    if (active && (active.tagName === 'BUTTON' || active.classList.contains('track-row')) && typeof active.blur === 'function') active.blur();
  }, true);

  function recordPlayedIndex(idx) {
    if (typeof idx !== 'number' || idx < 0) return;
    const h = state.queueHistory;
    if (h[h.length - 1] !== idx) h.push(idx);
    if (h.length > 200) h.shift();
  }


  function autoplayEnabled() {
    if (typeof getAdv === 'function') return Boolean(getAdv('autoplay', true));
    return localStorage.getItem('riff_autoplay') !== '0';
  }

  function autoplayArtistList(track) {
    return String((track && track.artist) || '')
      .split(/,|&| feat\.? | ft\.? | x /i)
      .map(a => a.trim())
      .filter(Boolean);
  }

  async function buildAutoplayCandidates() {
    const port = state.serverPort || 38472;
    const queue = (state.queue || []).filter(Boolean);
    const current = state.currentTrack || queue[queue.length - 1];
    if (!current) return [];

    const queueIds = new Set();
    const queueKeys = new Set();
    const recentIds = new Set();
    const recentKeys = new Set();
    const pickedIds = new Set();
    const pickedKeys = new Set();
    const pickedList = [];

    const getTid = (t) => (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(t) : '') || (t && t.id ? String(t.id) : '');
    const getTkey = (t) => (t && t.title && typeof getTrackNormalizedKey === 'function') ? getTrackNormalizedKey(t.artist, t.title) : '';

    queue.forEach(t => {
      const id = getTid(t);
      if (id) queueIds.add(id);
      const k = getTkey(t);
      if (k) queueKeys.add(k);
    });
    if (current) {
      const cid = getTid(current);
      if (cid) queueIds.add(cid);
      const ck = getTkey(current);
      if (ck) queueKeys.add(ck);
    }
    (state.history || []).slice(0, 35).forEach(t => {
      if (!t) return;
      const id = getTid(t);
      if (id) recentIds.add(id);
      const k = getTkey(t);
      if (k) recentKeys.add(k);
    });

    const isUsable = (t, allowRecent = false) => {
      if (!t || !t.title) return false;
      if (typeof isTrackBlocked === 'function' && isTrackBlocked(t)) return false;
      if (typeof isArtistBlocked === 'function' && isArtistBlocked(t.artist)) return false;
      if (typeof isTrackFailedOrUnavailable === 'function' && isTrackFailedOrUnavailable(t)) return false;
      const id = getTid(t);
      const k = getTkey(t);
      if ((id && (queueIds.has(id) || pickedIds.has(id))) || (k && (queueKeys.has(k) || pickedKeys.has(k)))) return false;
      if (!allowRecent && ((id && recentIds.has(id)) || (k && recentKeys.has(k)))) return false;
      if (typeof isDuplicateOrVariantTrack === 'function') {
        if (queue.some(q => q && isDuplicateOrVariantTrack(t, q))) return false;
        if (pickedList.some(p => p && isDuplicateOrVariantTrack(t, p))) return false;
      }
      return true;
    };

    const rememberPicked = (t) => {
      const id = getTid(t);
      if (id) pickedIds.add(id);
      const k = getTkey(t);
      if (k) pickedKeys.add(k);
      pickedList.push(t);
    };

    const ordered = [];
    const counts = new Map();
    autoplayArtistList(current).forEach(a => ordered.push(a));
    queue.forEach(t => autoplayArtistList(t).forEach(a => counts.set(a, (counts.get(a) || 0) + 1)));
    Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).forEach(([a]) => {
      if (!ordered.some(x => x.toLowerCase() === a.toLowerCase())) ordered.push(a);
    });

    const seeds = Array.isArray(state._autoplayAnchorSeeds) && state._autoplayAnchorSeeds.length
      ? state._autoplayAnchorSeeds.slice(0, 3)
      : [];
    if (!seeds.some(s => (s.id && current.id && s.id === current.id) || (s.title === current.title && s.artist === current.artist))) {
      seeds.unshift({
        artist: current.artist || '',
        title: current.title || '',
        id: current.id || '',
        weight: 3
      });
    }
    if (!state._autoplayAnchorSeeds || !state._autoplayAnchorSeeds.length) {
      state._autoplayAnchorSeeds = seeds.slice(0, 3);
    }

    const avoidPayload = {
      ids: Array.from(new Set([...queueIds, ...recentIds])),
      keys: Array.from(new Set([...queueKeys, ...recentKeys])),
      artists: typeof getBlockedArtists === 'function' ? getBlockedArtists() : []
    };

    const fetchJson = async (url, options, ms) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), ms);
      try {
        const res = await fetch(url, Object.assign({ signal: ctrl.signal }, options || {}));
        return await res.json();
      } finally {
        clearTimeout(timer);
      }
    };

    const seedVibeJob = fetchJson(`http://127.0.0.1:${port}/api/vibe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        platform: 'youtube',
        limit: 15,
        refresh: true,
        history: [],
        favorites: [],
        seeds: seeds.slice(0, 4),
        avoid: avoidPayload
      })
    }, 8000)
      .then(data => (data && data.success && Array.isArray(data.tracks)) ? data.tracks : [])
      .catch(() => []);

    const artistJobs = ordered.slice(0, 3).map(name =>
      fetchJson(`http://127.0.0.1:${port}/api/artist?name=${encodeURIComponent(name)}`, null, 7000)
        .then(data => (data && data.success && data.artist && Array.isArray(data.artist.tracks)) ? data.artist.tracks : [])
        .catch(() => [])
    );

    const [seedVibeTracks, ...artistResults] = await Promise.all([seedVibeJob, ...artistJobs]);

    const sameArtist = [];
    artistResults.forEach(list => {
      const nonFav = list.filter(t => isUsable(t, false) && !(typeof isTrackFavorited === 'function' && isTrackFavorited(t)));
      const source = nonFav.length > 0 ? nonFav : list.filter(t => isUsable(t, false));
      source.slice(0, 3).forEach(t => {
        if (isUsable(t, false)) {
          sameArtist.push(t);
          rememberPicked(t);
        }
      });
    });

    const vibeTracks = [];
    seedVibeTracks.forEach(t => {
      if (isUsable(t, false)) {
        vibeTracks.push(t);
        rememberPicked(t);
      }
    });

    let combined = sameArtist.slice(0, 2).concat(vibeTracks, sameArtist.slice(2));

    if (combined.length < 3) {
      try {
        const taste = typeof computeTasteProfile === 'function' ? await computeTasteProfile() : { seeds: [] };
        const data = await fetchJson(`http://127.0.0.1:${port}/api/vibe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            platform: 'youtube',
            limit: 12,
            refresh: true,
            clientProfile: taste,
            seeds: (taste && Array.isArray(taste.seeds) && taste.seeds.length) ? taste.seeds : seeds.slice(0, 4),
            avoid: avoidPayload
          })
        }, 8000);
        if (data && data.success && Array.isArray(data.tracks)) {
          const allowRecent = combined.length === 0;
          data.tracks.forEach(t => {
            if (isUsable(t, allowRecent)) {
              combined.push(t);
              rememberPicked(t);
            }
          });
        }
      } catch (_) {}
    }

    if (combined.length === 0) {
      seedVibeTracks.forEach(t => {
        if (isUsable(t, true)) {
          combined.push(t);
          rememberPicked(t);
        }
      });
      artistResults.forEach(list => {
        list.forEach(t => {
          if (combined.length < 10 && isUsable(t, true)) {
            combined.push(t);
            rememberPicked(t);
          }
        });
      });
    }

    if (combined.length === 0) {
      const q = (ordered[0] || current.artist || current.title || '').trim();
      if (q) {
        try {
          const sData = await fetchJson(`http://127.0.0.1:${port}/api/search?q=${encodeURIComponent(q)}&platform=ytmusic&limit=12`, null, 7000);
          const list = (sData && (sData.tracks || sData.results)) || [];
          list.forEach(t => {
            if (combined.length < 10 && isUsable(t, true)) {
              combined.push(t);
              rememberPicked(t);
            }
          });
        } catch (_) {}
      }
    }

    return combined.slice(0, 10);
  }

  function findNextUserQueuedIndex() {
    if (!Array.isArray(state.queue) || state.queue.length === 0) return -1;
    const start = Math.max(0, state.queueIndex + 1);
    for (let i = start; i < state.queue.length; i++) {
      const tr = state.queue[i];
      if (tr && (tr._userQueued || tr._playNext || tr._playNextPriority)) {
        if (isTrackBlocked(tr) || isArtistBlocked(tr.artist)) {
          delete tr._userQueued;
          delete tr._playNext;
          delete tr._playNextPriority;
          continue;
        }
        return i;
      }
    }
    return -1;
  }

  function hasRemainingSequentialTracks() {
    if (!Array.isArray(state.queue) || state.queue.length === 0) return false;
    for (let i = Math.max(0, state.queueIndex + 1); i < state.queue.length; i++) {
      const tr = state.queue[i];
      if (tr && !isTrackBlocked(tr) && !isArtistBlocked(tr.artist)) return true;
    }
    return false;
  }

  function hasUnplayedShuffleTracks() {
    if (!Array.isArray(state.queue) || state.queue.length === 0) return false;
    const playedIdx = state._shufflePlayedIndices || new Set();
    const playedIds = state._shufflePlayedIds || new Set();
    for (let i = 0; i < state.queue.length; i++) {
      if (i === state.queueIndex || playedIdx.has(i)) continue;
      const tr = state.queue[i];
      if (!tr || isTrackBlocked(tr) || isArtistBlocked(tr.artist)) continue;
      const cid = getShuffleTrackId(tr, i);
      if (cid && playedIds.has(cid)) continue;
      return true;
    }
    return false;
  }

  function isQueueAtEnd() {
    if (findNextUserQueuedIndex() >= 0) return false;
    if (state.isShuffle) return !hasUnplayedShuffleTracks();
    return !hasRemainingSequentialTracks();
  }

  function getAutoplayAttemptKey() {
    const curId = state.currentTrack ? (getTrackCanonicalId(state.currentTrack) || state.currentTrack.id || state.currentTrack.title || '') : '';
    return `${curId}|${state.queueIndex}|${(state.queue || []).length}|${state.isShuffle ? 1 : 0}`;
  }

  function appendAutoplayTracks(candidates, epoch, startedWithQueue) {
    if (!Array.isArray(candidates) || candidates.length === 0) return 0;
    if (epoch !== (state._autoplayEpoch || 0)) return 0;
    if (!autoplayEnabled() || !state.currentTrack || state.myWaveActive) return 0;
    if (!Array.isArray(state.queue)) state.queue = [];
    if (startedWithQueue && state.queue.length === 0) return 0;

    const seenIds = new Set();
    const seenKeys = new Set();
    const addSeen = (t) => {
      if (!t) return;
      const id = (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(t) : '') || (t.id ? String(t.id) : '');
      if (id) seenIds.add(id);
      const k = (t.title && typeof getTrackNormalizedKey === 'function') ? getTrackNormalizedKey(t.artist, t.title) : '';
      if (k) seenKeys.add(k);
    };
    state.queue.forEach(addSeen);
    addSeen(state.currentTrack);

    const toAdd = [];
    for (const tr of candidates) {
      if (!tr || !tr.title) continue;
      if (typeof isTrackBlocked === 'function' && isTrackBlocked(tr)) continue;
      if (typeof isArtistBlocked === 'function' && isArtistBlocked(tr.artist)) continue;
      if (typeof isTrackFailedOrUnavailable === 'function' && isTrackFailedOrUnavailable(tr)) continue;
      const id = (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(tr) : '') || (tr.id ? String(tr.id) : '');
      const k = (tr.title && typeof getTrackNormalizedKey === 'function') ? getTrackNormalizedKey(tr.artist, tr.title) : '';
      if ((id && seenIds.has(id)) || (k && seenKeys.has(k))) continue;
      if (typeof isDuplicateOrVariantTrack === 'function' && (state.queue.some(q => q && isDuplicateOrVariantTrack(tr, q)) || toAdd.some(q => q && isDuplicateOrVariantTrack(tr, q)))) continue;
      if (id) seenIds.add(id);
      if (k) seenKeys.add(k);
      const copy = Object.assign({}, tr, { _isAutoplay: true });
      delete copy._userQueued;
      delete copy._playNext;
      delete copy._playNextPriority;
      toAdd.push(copy);
      if (toAdd.length >= 10) break;
    }

    if (toAdd.length === 0) return 0;
    state.queue.push(...toAdd);
    if (state.isShuffle && typeof extendSmartShuffleOrder === 'function') {
      extendSmartShuffleOrder(false);
    }
    if (typeof updateQueueBadge === 'function') updateQueueBadge();
    if (state.currentView === 'queue' && typeof renderQueueView === 'function') renderQueueView();
    if (typeof window.refreshQueuePanel === 'function') {
      try { window.refreshQueuePanel(); } catch (_) {}
    }
    if (typeof currentSidebarLibFilter !== 'undefined' && currentSidebarLibFilter === 'queue' && typeof renderSidebarLibraryFeed === 'function') {
      renderSidebarLibraryFeed(false);
    }
    if (typeof prefetchUpcomingQueueStreams === 'function') {
      try { prefetchUpcomingQueueStreams(); } catch (_) {}
    }
    return toAdd.length;
  }

  async function ensureAutoplayBuffer(force = false) {
    if (state._trackRadioLoading) return 0;
    if (!autoplayEnabled() || !state.currentTrack || state.myWaveActive) return 0;
    if (!force && state.isRepeat) return 0;
    if (!Array.isArray(state.queue)) state.queue = [];
    if (!force && state.queue.length === 0) return 0;
    if (!isQueueAtEnd()) {
      if (state.queueIndex >= 0 && state.queueIndex < state.queue.length - 1) prefetchUpcomingQueueStreams();
      return 0;
    }

    const attemptKey = getAutoplayAttemptKey();
    if (state._autoplayPromise && state._autoplayKey === attemptKey) {
      return state._autoplayPromise;
    }
    if (!force && state._autoplayLastAttemptKey === attemptKey) {
      return 0;
    }

    const epoch = state._autoplayEpoch || 0;
    const startedWithQueue = state.queue.length > 0;
    state._autoplayKey = attemptKey;
    state._autoplayLastAttemptKey = attemptKey;
    state._autoplayBuffering = true;
    if (typeof window.refreshQueuePanel === 'function') {
      try { window.refreshQueuePanel(); } catch (_) {}
    }

    const run = (async () => {
      try {
        const candidates = await buildAutoplayCandidates();
        if (epoch !== (state._autoplayEpoch || 0)) return 0;
        return appendAutoplayTracks(candidates, epoch, startedWithQueue);
      } catch (err) {
        console.warn('Autoplay buffer error:', err);
        return 0;
      } finally {
        if (state._autoplayPromise === run) {
          state._autoplayPromise = null;
          state._autoplayKey = '';
        }
        state._autoplayBuffering = false;
        if (typeof window.refreshQueuePanel === 'function') {
          try { window.refreshQueuePanel(); } catch (_) {}
        }
      }
    })();

    state._autoplayPromise = run;
    return run;
  }

  function prepareAutoplay() {
    return ensureAutoplayBuffer(false);
  }

  function maybePrepareAutoplay(force = false) {
    if (state._trackRadioLoading) return;
    if (!autoplayEnabled() || state.myWaveActive) return;
    if (!force && state.isRepeat) return;
    if (!state.currentTrack || !Array.isArray(state.queue)) return;
    if (!force && state.queue.length === 0) return;
    if (!isQueueAtEnd()) return;
    ensureAutoplayBuffer(force);
  }

  async function startAutoplay() {
    if (!autoplayEnabled() || !state.currentTrack) return false;

    const pickNextAutoplayIndex = () => {
      if (!Array.isArray(state.queue) || state.queue.length === 0) return -1;
      if (state.isShuffle) {
        const playedIdx = state._shufflePlayedIndices || new Set();
        const playedIds = state._shufflePlayedIds || new Set();
        for (let i = 0; i < state.queue.length; i++) {
          if (i === state.queueIndex || playedIdx.has(i)) continue;
          const tr = state.queue[i];
          if (!tr || isTrackBlocked(tr) || isArtistBlocked(tr.artist)) continue;
          const cid = getShuffleTrackId(tr, i);
          if (cid && playedIds.has(cid)) continue;
          return i;
        }
        return -1;
      }
      for (let i = Math.max(0, state.queueIndex + 1); i < state.queue.length; i++) {
        const tr = state.queue[i];
        if (tr && !isTrackBlocked(tr) && !isArtistBlocked(tr.artist)) return i;
      }
      return -1;
    };

    let targetIdx = pickNextAutoplayIndex();
    if (targetIdx < 0) {
      const pending = state._autoplayPromise || ensureAutoplayBuffer(true);
      if (pending) {
        await Promise.race([pending, new Promise(r => setTimeout(() => r(0), 12000))]);
      }
      targetIdx = pickNextAutoplayIndex();
    }
    if (targetIdx < 0) return false;

    if (state.isShuffle) {
      ensureSmartShuffleState();
      state._shufflePlayedIndices.add(targetIdx);
      const cid = getShuffleTrackId(state.queue[targetIdx], targetIdx);
      if (cid) state._shufflePlayedIds.add(cid);
    }
    state.queueIndex = targetIdx;
    recordPlayedIndex(targetIdx);
    playTrack(state.queue[targetIdx], state.queue, targetIdx, state.currentTrackContext);
    return true;
  }

  function getTrackRadioVideoId(track) {
    if (!track || typeof track !== 'object') return '';
    const extract = (val) => {
      const s = String(val || '').trim();
      if (!s) return '';
      if (/^[a-zA-Z0-9_-]{11}$/.test(s)) return s;
      const urlMatch = s.match(/(?:[?&]v=|youtu\.be\/|\/embed\/|\/shorts\/)([a-zA-Z0-9_-]{11})/);
      if (urlMatch) return urlMatch[1];
      const prefMatch = s.match(/^(?:yt|ytm|ytmusic|youtube)[_: -]([a-zA-Z0-9_-]{11})$/i);
      if (prefMatch) return prefMatch[1];
      return '';
    };
    return extract(track.videoId)
      || extract(track.resolvedYtId)
      || extract(track._sourceMeta && track._sourceMeta.id)
      || extract(track.id)
      || extract(track.url)
      || extract(track._sourceMeta && track._sourceMeta.url)
      || '';
  }

  function trackRadioLabel(en, ru) {
    const tr = typeof t === 'function' ? t(en) : en;
    if (tr && tr !== en) return tr;
    const lang = String(localStorage.getItem('riff_ui_lang') || '').toLowerCase();
    return lang.startsWith('ru') ? ru : en;
  }

  async function startTrackRadio(track) {
    if (!track || typeof track !== 'object') return false;
    const isSameAsCurrent = Boolean(state.currentTrack && isSameTrack(state.currentTrack, track));
    const vid = getTrackRadioVideoId(track) || (isSameAsCurrent ? getTrackRadioVideoId(state.currentTrack) : '');
    if (track.platform === 'local' || track.isLocal || track.filePath || track.path || !vid) {
      if (typeof showToast === 'function') {
        showToast(trackRadioLabel('Radio is not available for local tracks', 'Радио недоступно для локальных треков'), 'warn');
      }
      return false;
    }

    const radioToken = (state._trackRadioToken || 0) + 1;
    state._trackRadioToken = radioToken;
    state._trackRadioLoading = true;
    state.isRadioQueue = false;
    state.myWaveActive = false;
    state._autoplayEpoch = (state._autoplayEpoch || 0) + 1;
    state._autoplayBuffering = false;
    state._autoplayPool = [];
    state._autoplayPromise = null;
    state._autoplayKey = '';
    state._autoplayLastAttemptKey = '';

    const isAlreadyActiveLoaded = Boolean(isSameAsCurrent && el.nativeAudio && el.nativeAudio.getAttribute('src'));
    let activeSeed;
    if (isAlreadyActiveLoaded) {
      activeSeed = state.currentTrack;
      state.queue = [activeSeed];
      state.queueIndex = 0;
      state.queueHistory = [0];
      state.currentTrackContext = 'radio';
      state._shufflePlayedIndices = new Set([0]);
      state._shufflePlayedIds = new Set();
      const seedShuffleCid = getShuffleTrackId(activeSeed, 0);
      if (seedShuffleCid) state._shufflePlayedIds.add(seedShuffleCid);
      state._shuffleOrder = state.isShuffle ? [0] : [];
      state._shuffleOrderPos = state.isShuffle ? 0 : -1;
      state._autoplayAnchorSeeds = [{
        artist: activeSeed.artist || '',
        title: activeSeed.title || '',
        id: vid,
        weight: 3
      }];
      if (el.nativeAudio.paused && !state.isLoadingTrack && typeof playSmooth === 'function') {
        playSmooth();
      }
      if (typeof updateQueueBadge === 'function') updateQueueBadge();
      if (state.currentView === 'queue' && typeof renderQueueView === 'function') renderQueueView();
      if (typeof window.refreshQueuePanel === 'function') {
        try { window.refreshQueuePanel(); } catch (_) {}
      }
      if (typeof currentSidebarLibFilter !== 'undefined' && currentSidebarLibFilter === 'queue' && typeof renderSidebarLibraryFeed === 'function') {
        renderSidebarLibraryFeed(false);
      }
    } else {
      activeSeed = Object.assign({}, track);
      delete activeSeed._isAutoplay;
      delete activeSeed._userQueued;
      delete activeSeed._playNext;
      delete activeSeed._playNextPriority;
      playTrack(activeSeed, [activeSeed], 0, 'radio');
      state._autoplayAnchorSeeds = [{
        artist: activeSeed.artist || '',
        title: activeSeed.title || '',
        id: vid,
        weight: 3
      }];
    }

    const port = state.serverPort || 38472;
    const getTid = (tr) => (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(tr) : '') || (tr && tr.id ? String(tr.id) : '');
    const getTkey = (tr) => (tr && tr.title && typeof getTrackNormalizedKey === 'function') ? getTrackNormalizedKey(tr.artist, tr.title) : '';
    const seedTid = getTid(activeSeed);
    const seedTkey = getTkey(activeSeed);
    const blockedArtists = typeof getBlockedArtists === 'function' ? getBlockedArtists() : [];

    const fetchWithTimeout = async (url, options, ms) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), ms);
      try {
        const res = await fetch(url, Object.assign({ signal: ctrl.signal }, options || {}));
        return await res.json();
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      let rawTracks = [];
      try {
        const data = await fetchWithTimeout(`http://127.0.0.1:${port}/api/track-radio`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: activeSeed.id || vid,
            videoId: vid,
            resolvedYtId: activeSeed.resolvedYtId || vid,
            url: activeSeed.url || '',
            title: activeSeed.title || '',
            artist: activeSeed.artist || '',
            limit: 25,
            avoid: {
              ids: [vid, seedTid].filter(Boolean),
              keys: seedTkey ? [seedTkey] : [],
              artists: blockedArtists
            }
          })
        }, 10000);
        if (data && data.success && Array.isArray(data.tracks)) {
          rawTracks = data.tracks;
        }
      } catch (_) {}

      if (state._trackRadioToken !== radioToken) return false;

      if (rawTracks.length === 0) {
        try {
          const vibeData = await fetchWithTimeout(`http://127.0.0.1:${port}/api/vibe`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              platform: 'youtube',
              limit: 20,
              refresh: true,
              history: [],
              favorites: [],
              seeds: [{
                artist: activeSeed.artist || '',
                title: activeSeed.title || '',
                id: vid,
                weight: 3
              }],
              avoid: {
                ids: [vid, seedTid].filter(Boolean),
                keys: seedTkey ? [seedTkey] : [],
                artists: blockedArtists
              }
            })
          }, 8000);
          if (vibeData && vibeData.success && Array.isArray(vibeData.tracks)) {
            rawTracks = vibeData.tracks;
          }
        } catch (_) {}
      }

      if (state._trackRadioToken !== radioToken) return false;
      if (!state.currentTrack || !isSameTrack(state.currentTrack, activeSeed)) return false;

      const seenIds = new Set([vid]);
      const seenKeys = new Set();
      const addSeen = (tr) => {
        if (!tr) return;
        const cid = getTid(tr);
        if (cid) seenIds.add(cid);
        const rvid = getTrackRadioVideoId(tr);
        if (rvid) seenIds.add(rvid);
        const k = getTkey(tr);
        if (k) seenKeys.add(k);
      };
      addSeen(activeSeed);
      (state.queue || []).forEach(addSeen);

      const radioTracks = [];
      for (const tr of rawTracks) {
        if (!tr || !tr.title) continue;
        if (typeof isTrackBlocked === 'function' && isTrackBlocked(tr)) continue;
        if (typeof isArtistBlocked === 'function' && isArtistBlocked(tr.artist)) continue;
        if (typeof isTrackFailedOrUnavailable === 'function' && isTrackFailedOrUnavailable(tr)) continue;
        const cid = getTid(tr);
        const rvid = getTrackRadioVideoId(tr);
        const k = getTkey(tr);
        if ((cid && seenIds.has(cid)) || (rvid && seenIds.has(rvid)) || (k && seenKeys.has(k))) continue;
        if (typeof isDuplicateOrVariantTrack === 'function') {
          if (isDuplicateOrVariantTrack(tr, activeSeed)) continue;
          if ((state.queue || []).some(q => q && isDuplicateOrVariantTrack(tr, q))) continue;
          if (radioTracks.some(p => p && isDuplicateOrVariantTrack(tr, p))) continue;
        }
        if (cid) seenIds.add(cid);
        if (rvid) seenIds.add(rvid);
        if (k) seenKeys.add(k);
        const copy = Object.assign({}, tr, { _isTrackRadio: true });
        delete copy._isAutoplay;
        delete copy._userQueued;
        delete copy._playNext;
        delete copy._playNextPriority;
        radioTracks.push(copy);
        if (radioTracks.length >= 25) break;
      }

      if (radioTracks.length === 0) {
        if (typeof showToast === 'function') {
          showToast(trackRadioLabel('Could not find radio tracks', 'Не удалось подобрать треки для радио'), 'warn');
        }
        return false;
      }

      if (!Array.isArray(state.queue)) state.queue = [activeSeed];
      state.queue.push(...radioTracks);
      if (state.isShuffle && typeof extendSmartShuffleOrder === 'function') {
        extendSmartShuffleOrder(false);
      }
      if (typeof updateQueueBadge === 'function') updateQueueBadge();
      if (state.currentView === 'queue' && typeof renderQueueView === 'function') renderQueueView();
      if (typeof window.refreshQueuePanel === 'function') {
        try { window.refreshQueuePanel(); } catch (_) {}
      }
      if (typeof currentSidebarLibFilter !== 'undefined' && currentSidebarLibFilter === 'queue' && typeof renderSidebarLibraryFeed === 'function') {
        renderSidebarLibraryFeed(false);
      }
      if (typeof prefetchUpcomingQueueStreams === 'function') {
        try { prefetchUpcomingQueueStreams(); } catch (_) {}
      }

      return true;
    } catch (_) {
      if (state._trackRadioToken === radioToken && typeof showToast === 'function') {
        showToast(trackRadioLabel('Could not start radio', 'Не удалось запустить радио'), 'error');
      }
      return false;
    } finally {
      if (state._trackRadioToken === radioToken) {
        state._trackRadioLoading = false;
        if (typeof window.refreshQueuePanel === 'function') {
          try { window.refreshQueuePanel(); } catch (_) {}
        }
      }
    }
  }

  function triggerQueueStartRadio() {
    if (state.isRepeat) {
      state.isRepeat = false;
      try { localStorage.setItem('riff_repeat', '0'); } catch (_) {}
      if (el.btnRepeat) el.btnRepeat.classList.remove('active');
      const tvkRep = document.getElementById('btn-tvk-repeat');
      if (tvkRep) tvkRep.classList.remove('active');
    }
    const seed = state.currentTrack
      || (Array.isArray(state.queue) && state.queue[state.queueIndex])
      || (Array.isArray(state.queue) && state.queue[0])
      || (Array.isArray(state.history) && state.history[0])
      || null;
    if (seed && !(seed.platform === 'local' || seed.isLocal || seed.filePath || seed.path) && getTrackRadioVideoId(seed)) {
      return startTrackRadio(seed);
    }
    if (typeof playMyWave === 'function') {
      return playMyWave();
    }
    if (seed) return startTrackRadio(seed);
    return false;
  }

  window.getTrackRadioVideoId = getTrackRadioVideoId;
  window.startTrackRadio = startTrackRadio;
  window.triggerQueueStartRadio = triggerQueueStartRadio;

  function getShuffleTrackId(track, fallbackIdx) {
    if (!track) return typeof fallbackIdx === 'number' && fallbackIdx >= 0 ? String(fallbackIdx) : '';
    const cid = typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(track) : '';
    if (cid) return String(cid);
    if (track.id) return String(track.id);
    if (track.url) return String(track.url);
    const title = String(track.title || '').trim().toLowerCase();
    const artist = String(track.artist || '').trim().toLowerCase();
    if (title || artist) return `${artist}::${title}`;
    return typeof fallbackIdx === 'number' && fallbackIdx >= 0 ? String(fallbackIdx) : '';
  }

  function getShuffleArtistKey(track) {
    if (!track) return '';
    const raw = String(track.artist || track.albumArtist || track.uploader || '').trim().toLowerCase();
    if (!raw) return '';
    const cleaned = raw
      .replace(/\s*-\s*topic$/i, '')
      .replace(/\b(vevo|official|records)\b/gi, '')
      .split(/[,;&\/×]|\s+(?:feat\.?|ft\.?|featuring|with|x)\s+/i)[0]
      .replace(/\s+/g, ' ')
      .trim();
    return cleaned || raw;
  }

  function getShuffleCooldownWindowSize(queueLength) {
    return Math.min(Math.floor((queueLength || 0) * 0.6), 25);
  }

  function ensureSmartShuffleState() {
    if (!Array.isArray(state.recentShuffledIds)) state.recentShuffledIds = [];
    if (!Array.isArray(state.recentShuffledArtists)) state.recentShuffledArtists = [];
    if (!Array.isArray(state._shuffleOrder)) state._shuffleOrder = [];
    if (typeof state._shuffleOrderPos !== 'number') state._shuffleOrderPos = -1;
    if (!(state._shufflePlayedIndices instanceof Set)) state._shufflePlayedIndices = new Set();
    if (!(state._shufflePlayedIds instanceof Set)) state._shufflePlayedIds = new Set();
  }

  function recordSmartShuffleTrack(track, fallbackIdx) {
    if (!track) return;
    ensureSmartShuffleState();
    const tid = getShuffleTrackId(track, fallbackIdx);
    const art = getShuffleArtistKey(track);
    const maxWin = Math.max(1, getShuffleCooldownWindowSize(state.queue ? state.queue.length : 0));
    if (tid) {
      const existingAt = state.recentShuffledIds.indexOf(tid);
      if (existingAt >= 0) state.recentShuffledIds.splice(existingAt, 1);
      state.recentShuffledIds.push(tid);
      while (state.recentShuffledIds.length > maxWin) {
        state.recentShuffledIds.shift();
      }
    }
    if (art) {
      state.recentShuffledArtists.push(art);
      while (state.recentShuffledArtists.length > 2) {
        state.recentShuffledArtists.shift();
      }
    }
  }

  function isShuffleEligibleIndex(index, list) {
    const q = list || state.queue;
    if (!Array.isArray(q) || index < 0 || index >= q.length) return false;
    const tr = q[index];
    if (!tr) return false;
    if (typeof isTrackBlocked === 'function' && isTrackBlocked(tr)) return false;
    if (typeof isArtistBlocked === 'function' && isArtistBlocked(tr.artist)) return false;
    return true;
  }

  function pickWeightedShuffleCandidate(candidates, artistByIdx, remainingArtistCounts) {
    if (candidates.length === 1) return candidates[0];
    let totalWeight = 0;
    const weights = new Array(candidates.length);
    for (let i = 0; i < candidates.length; i++) {
      const idx = candidates[i];
      const art = artistByIdx[idx] || '';
      const count = art ? (remainingArtistCounts.get(art) || 1) : 1;
      const w = (1 + count * 0.5) * (0.6 + Math.random() * 0.8);
      weights[i] = w;
      totalWeight += w;
    }
    let r = Math.random() * totalWeight;
    for (let i = 0; i < candidates.length; i++) {
      r -= weights[i];
      if (r <= 0) return candidates[i];
    }
    return candidates[candidates.length - 1];
  }

  function buildSmartShuffleBatch(list, candidateIndices, initialRecentIds, initialRecentArtists, lastIdx, maxCount) {
    if (!Array.isArray(candidateIndices) || candidateIndices.length === 0) {
      return { picked: [], relaxedFirst: false };
    }
    const pool = candidateIndices.slice();
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const idByIdx = {};
    const artistByIdx = {};
    const remainingArtistCounts = new Map();
    for (let i = 0; i < pool.length; i++) {
      const idx = pool[i];
      idByIdx[idx] = getShuffleTrackId(list[idx], idx);
      const art = getShuffleArtistKey(list[idx]);
      artistByIdx[idx] = art;
      if (art) remainingArtistCounts.set(art, (remainingArtistCounts.get(art) || 0) + 1);
    }
    const cooldownSize = getShuffleCooldownWindowSize(list.length);
    let simRecentIds = initialRecentIds.slice(-Math.max(1, cooldownSize));
    const simRecentArtists = initialRecentArtists.slice(-2);
    let prevIdx = lastIdx;
    let prevId = (prevIdx >= 0 && list[prevIdx]) ? getShuffleTrackId(list[prevIdx], prevIdx) : (simRecentIds[simRecentIds.length - 1] || '');
    const picked = [];
    const targetCount = Math.min(pool.length, maxCount || pool.length);
    let relaxedFirst = false;

    while (picked.length < targetCount && pool.length > 0) {
      const cooldownSet = new Set(cooldownSize > 0 ? simRecentIds.slice(-cooldownSize) : []);
      let eligible = [];
      for (let i = 0; i < pool.length; i++) {
        const idx = pool[i];
        const tid = idByIdx[idx];
        if (!tid || !cooldownSet.has(tid)) {
          eligible.push(idx);
        }
      }
      if (eligible.length === 0) {
        if (picked.length === 0) relaxedFirst = true;
        simRecentIds = prevId ? [prevId] : [];
        for (let i = 0; i < pool.length; i++) {
          const idx = pool[i];
          if (idx !== prevIdx && (!prevId || idByIdx[idx] !== prevId)) {
            eligible.push(idx);
          }
        }
        if (eligible.length === 0) {
          eligible = pool.slice();
        }
      }
      const curArtist = simRecentArtists.length > 0 ? simRecentArtists[simRecentArtists.length - 1] : '';
      const prevArtist = simRecentArtists.length > 1 ? simRecentArtists[simRecentArtists.length - 2] : '';
      let tier = [];
      if (curArtist || prevArtist) {
        for (let i = 0; i < eligible.length; i++) {
          const art = artistByIdx[eligible[i]];
          if (!art || (art !== curArtist && art !== prevArtist)) {
            tier.push(eligible[i]);
          }
        }
      }
      if (tier.length === 0 && curArtist) {
        for (let i = 0; i < eligible.length; i++) {
          const art = artistByIdx[eligible[i]];
          if (!art || art !== curArtist) {
            tier.push(eligible[i]);
          }
        }
      }
      if (tier.length === 0) {
        tier = eligible;
      }
      const chosen = pickWeightedShuffleCandidate(tier, artistByIdx, remainingArtistCounts);
      picked.push(chosen);
      const posInPool = pool.indexOf(chosen);
      if (posInPool >= 0) pool.splice(posInPool, 1);
      const chosenId = idByIdx[chosen];
      const chosenArt = artistByIdx[chosen];
      if (chosenArt) {
        const nextCnt = (remainingArtistCounts.get(chosenArt) || 1) - 1;
        if (nextCnt <= 0) remainingArtistCounts.delete(chosenArt);
        else remainingArtistCounts.set(chosenArt, nextCnt);
      }
      prevIdx = chosen;
      prevId = chosenId;
      if (chosenId) {
        const ex = simRecentIds.indexOf(chosenId);
        if (ex >= 0) simRecentIds.splice(ex, 1);
        simRecentIds.push(chosenId);
        const maxWin = Math.max(1, cooldownSize);
        while (simRecentIds.length > maxWin) simRecentIds.shift();
      }
      if (chosenArt) {
        simRecentArtists.push(chosenArt);
        while (simRecentArtists.length > 2) simRecentArtists.shift();
      }
    }
    return { picked, relaxedFirst };
  }

  function smartShuffleList(tracks) {
    if (!Array.isArray(tracks) || tracks.length <= 1) return Array.isArray(tracks) ? tracks.slice() : [];
    ensureSmartShuffleState();
    const indices = [];
    for (let i = 0; i < tracks.length; i++) {
      if (isShuffleEligibleIndex(i, tracks)) indices.push(i);
    }
    if (indices.length <= 1) return tracks.slice();
    const { picked } = buildSmartShuffleBatch(
      tracks,
      indices,
      state.recentShuffledIds,
      state.recentShuffledArtists,
      -1,
      indices.length
    );
    const pickedSet = new Set(picked);
    const result = picked.map(i => tracks[i]);
    for (let i = 0; i < tracks.length; i++) {
      if (!pickedSet.has(i)) result.push(tracks[i]);
    }
    return result;
  }
  window.smartShuffleList = smartShuffleList;

  function extendSmartShuffleOrder(resetCycleIfExhausted = false) {
    ensureSmartShuffleState();
    const q = state.queue;
    if (!Array.isArray(q) || q.length === 0) return 0;
    const eligible = [];
    for (let i = 0; i < q.length; i++) {
      if (isShuffleEligibleIndex(i, q)) eligible.push(i);
    }
    if (eligible.length === 0) return 0;

    const scheduledFuture = new Set();
    const scheduledFutureIds = new Set();
    for (let i = Math.max(0, state._shuffleOrderPos + 1); i < state._shuffleOrder.length; i++) {
      const idx = state._shuffleOrder[i];
      if (idx >= 0 && idx < q.length) {
        scheduledFuture.add(idx);
        const sid = getShuffleTrackId(q[idx], idx);
        if (sid) scheduledFutureIds.add(sid);
      }
    }

    let unplayed = eligible.filter(idx => {
      if (state._shufflePlayedIndices.has(idx) || scheduledFuture.has(idx)) return false;
      const cid = getShuffleTrackId(q[idx], idx);
      if (cid && (state._shufflePlayedIds.has(cid) || scheduledFutureIds.has(cid))) return false;
      return true;
    });

    if (unplayed.length === 0) {
      if (!resetCycleIfExhausted) return 0;
      state._shufflePlayedIndices.clear();
      state._shufflePlayedIds.clear();
      unplayed = eligible.slice();
    }

    const tailRecentIds = state.recentShuffledIds.slice();
    const tailRecentArtists = state.recentShuffledArtists.slice();
    let anchorIdx = state.queueIndex;
    const cooldownSize = getShuffleCooldownWindowSize(q.length);
    for (let i = Math.max(0, state._shuffleOrderPos + 1); i < state._shuffleOrder.length; i++) {
      const idx = state._shuffleOrder[i];
      if (idx >= 0 && idx < q.length && q[idx]) {
        anchorIdx = idx;
        const tid = getShuffleTrackId(q[idx], idx);
        const art = getShuffleArtistKey(q[idx]);
        if (tid) {
          const ex = tailRecentIds.indexOf(tid);
          if (ex >= 0) tailRecentIds.splice(ex, 1);
          tailRecentIds.push(tid);
          const maxWin = Math.max(1, cooldownSize);
          while (tailRecentIds.length > maxWin) tailRecentIds.shift();
        }
        if (art) {
          tailRecentArtists.push(art);
          while (tailRecentArtists.length > 2) tailRecentArtists.shift();
        }
      }
    }

    const chunkLimit = Math.min(unplayed.length, 60);
    const { picked, relaxedFirst } = buildSmartShuffleBatch(q, unplayed, tailRecentIds, tailRecentArtists, anchorIdx, chunkLimit);
    if (relaxedFirst && state._shuffleOrderPos >= state._shuffleOrder.length - 1) {
      const prevId = (anchorIdx >= 0 && q[anchorIdx]) ? getShuffleTrackId(q[anchorIdx], anchorIdx) : '';
      state.recentShuffledIds = prevId ? [prevId] : [];
    }
    if (picked.length > 0) {
      state._shuffleOrder.push(...picked);
    }
    return picked.length;
  }

  function syncSmartShuffleAfterPlay(currentIdx, isFreshQueue) {
    if (navigatingBack) return;
    ensureSmartShuffleState();
    if (isFreshQueue || state._shuffleOrder.length === 0 || state._shuffleOrderPos < 0) {
      state._shuffleOrder = currentIdx >= 0 ? [currentIdx] : [];
      state._shuffleOrderPos = state._shuffleOrder.length - 1;
      extendSmartShuffleOrder(false);
      return;
    }
    if (state._shuffleOrder[state._shuffleOrderPos] === currentIdx) {
      if (state._shuffleOrderPos > 100) {
        const trim = state._shuffleOrderPos - 50;
        state._shuffleOrder.splice(0, trim);
        state._shuffleOrderPos -= trim;
      }
      if (state._shuffleOrder.length - 1 - state._shuffleOrderPos < 3) {
        extendSmartShuffleOrder(false);
      }
      return;
    }
    const future = state._shuffleOrder.slice(state._shuffleOrderPos + 1).filter(i => i !== currentIdx);
    state._shuffleOrder = state._shuffleOrder.slice(0, state._shuffleOrderPos + 1);
    state._shuffleOrder.push(currentIdx);
    state._shuffleOrderPos = state._shuffleOrder.length - 1;
    const curArt = state.queue[currentIdx] ? getShuffleArtistKey(state.queue[currentIdx]) : '';
    const nextArt = future.length > 0 && state.queue[future[0]] ? getShuffleArtistKey(state.queue[future[0]]) : '';
    if (future.length > 0 && (!curArt || nextArt !== curArt)) {
      state._shuffleOrder.push(...future);
    }
    if (state._shuffleOrder.length - 1 - state._shuffleOrderPos < 3) {
      extendSmartShuffleOrder(false);
    }
  }

  function onShuffleModeChanged(enabled) {
    ensureSmartShuffleState();
    if (!enabled) {
      state._shuffleOrder = [];
      state._shuffleOrderPos = -1;
      return;
    }
    state._shufflePlayedIndices.clear();
    state._shufflePlayedIds.clear();
    state._shuffleOrder = [];
    state._shuffleOrderPos = -1;
    if (state.queue && state.queue.length > 0 && state.queueIndex >= 0 && state.queueIndex < state.queue.length) {
      const cur = state.queue[state.queueIndex];
      state._shufflePlayedIndices.add(state.queueIndex);
      const cid = getShuffleTrackId(cur, state.queueIndex);
      if (cid) state._shufflePlayedIds.add(cid);
      if (state.recentShuffledIds[state.recentShuffledIds.length - 1] !== cid) {
        recordSmartShuffleTrack(cur, state.queueIndex);
      }
      state._shuffleOrder = [state.queueIndex];
      state._shuffleOrderPos = 0;
      extendSmartShuffleOrder(false);
      if (typeof prefetchUpcomingQueueStreams === 'function') {
        prefetchUpcomingQueueStreams();
      }
    }
  }
  window.onShuffleModeChanged = onShuffleModeChanged;

  function advanceSmartShuffleOrder() {
    ensureSmartShuffleState();
    const q = state.queue;
    if (!Array.isArray(q) || q.length === 0) return -1;
    if (state.queueIndex >= 0 && state.queueIndex < q.length) {
      state._shufflePlayedIndices.add(state.queueIndex);
      const curCid = getShuffleTrackId(q[state.queueIndex], state.queueIndex);
      if (curCid) state._shufflePlayedIds.add(curCid);
    }
    if (state._shuffleOrder.length === 0 || state._shuffleOrderPos < 0 || state._shuffleOrder[state._shuffleOrderPos] !== state.queueIndex) {
      const foundPos = state._shuffleOrder.lastIndexOf(state.queueIndex);
      if (foundPos >= 0) {
        state._shuffleOrderPos = foundPos;
      } else {
        state._shuffleOrder = state.queueIndex >= 0 ? [state.queueIndex] : [];
        state._shuffleOrderPos = state._shuffleOrder.length - 1;
      }
    }

    const pickNextFromOrder = () => {
      for (let pos = state._shuffleOrderPos + 1; pos < state._shuffleOrder.length; pos++) {
        const candIdx = state._shuffleOrder[pos];
        if (!isShuffleEligibleIndex(candIdx, q)) continue;
        if (q.length > 1 && candIdx === state.queueIndex) continue;
        state._shuffleOrderPos = pos;
        return candIdx;
      }
      return -1;
    };

    let nextIdx = pickNextFromOrder();
    if (nextIdx < 0) {
      extendSmartShuffleOrder(true);
      nextIdx = pickNextFromOrder();
    }
    if (nextIdx < 0) {
      for (let i = 0; i < q.length; i++) {
        if (isShuffleEligibleIndex(i, q)) {
          nextIdx = i;
          state._shuffleOrder.push(i);
          state._shuffleOrderPos = state._shuffleOrder.length - 1;
          break;
        }
      }
    }
    if (nextIdx >= 0) {
      state._shufflePlayedIndices.add(nextIdx);
      const nextCid = getShuffleTrackId(q[nextIdx], nextIdx);
      if (nextCid) state._shufflePlayedIds.add(nextCid);
      if (state._shuffleOrder.length - 1 - state._shuffleOrderPos < 3) {
        extendSmartShuffleOrder(false);
      }
    }
    return nextIdx;
  }

  function getSmartPeekNextIndex(offset = 1) {
    if (!state.queue || state.queueIndex < 0) return -1;
    if (offset === 1) {
      const userQueuedIdx = findNextUserQueuedIndex();
      if (userQueuedIdx >= 0) return userQueuedIdx;
    }
    if (state.isShuffle) {
      if (Array.isArray(state._shuffleOrder) && state._shuffleOrderPos >= 0) {
        const targetPos = state._shuffleOrderPos + offset;
        if (targetPos >= 0 && targetPos < state._shuffleOrder.length) {
          const idx = state._shuffleOrder[targetPos];
          if (isShuffleEligibleIndex(idx, state.queue)) return idx;
        }
      }
      return -1;
    }
    return state.queueIndex + offset;
  }

  var _isSkippingNext = false;
  async function playNext() {
    if (_isSkippingNext) return;
    if (syncState && syncState.active) return;
    if (state.queue.length === 0) {
      if (state.currentTrack && autoplayEnabled() && !state.myWaveActive) {
        _isSkippingNext = true;
        try {
          await startAutoplay();
        } finally {
          setTimeout(() => { _isSkippingNext = false; }, 320);
        }
      }
      return;
    }
    _isSkippingNext = true;

    try {
      if (!state._isNaturalEnding && state.myWaveActive && state.currentTrack) {
        const cur = (el.nativeAudio && typeof el.nativeAudio.currentTime === 'number') ? el.nativeAudio.currentTime : 0;
        if (cur < 12 && typeof recordWaveSkip === 'function') {
          recordWaveSkip(state.currentTrack);
          state._skipRecordedFor = (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(state.currentTrack) : '') || state.currentTrack.id;
        }
      }

      const userQueuedIdx = findNextUserQueuedIndex();
      if (userQueuedIdx >= 0) {
        const nextTrack = state.queue[userQueuedIdx];
        delete nextTrack._userQueued;
        delete nextTrack._playNext;
        delete nextTrack._playNextPriority;
        state.queueIndex = userQueuedIdx;
        recordPlayedIndex(userQueuedIdx);
        playTrack(nextTrack, state.queue, userQueuedIdx, state.currentTrackContext);
        return;
      }

      if (state.isShuffle) {
        ensureSmartShuffleState();
        if (state.queueIndex >= 0 && state.queueIndex < state.queue.length) {
          state._shufflePlayedIndices.add(state.queueIndex);
        }
        if (state.currentTrack) {
          const curCid = getShuffleTrackId(state.currentTrack, state.queueIndex);
          if (curCid) state._shufflePlayedIds.add(curCid);
        }

        const eligible = state.queue.map((_, index) => index)
          .filter(index => isShuffleEligibleIndex(index, state.queue));
        if (eligible.length === 0) return;

        let pool = eligible.filter(index => {
          if (state._shufflePlayedIndices.has(index)) return false;
          const cid = getShuffleTrackId(state.queue[index], index);
          if (cid && state._shufflePlayedIds.has(cid)) return false;
          return true;
        });

        if (pool.length === 0) {
          if (state.isRadioQueue) {
            await ensureInfiniteWaveQueue(true);
            const refreshedEligible = state.queue.map((_, index) => index)
              .filter(index => isShuffleEligibleIndex(index, state.queue));
            pool = refreshedEligible.filter(index => {
              if (state._shufflePlayedIndices.has(index)) return false;
              const cid = getShuffleTrackId(state.queue[index], index);
              if (cid && state._shufflePlayedIds.has(cid)) return false;
              return true;
            });
          }
          if (pool.length === 0 && !state.myWaveActive && autoplayEnabled()) {
            if (await startAutoplay()) return;
          }
        }

        const provider = shuffleProvider;
        let nextIdx = -1;
        if (provider && pool.length > 0) {
          try {
            const pick = await provider.fn({
              queue: state.queue.slice(),
              queueIndex: state.queueIndex,
              context: state.currentTrackContext,
              current: state.currentTrack
            });
            if (pick) nextIdx = state.queue.findIndex(track => isSameTrack(track, pick));
            if (nextIdx >= 0 && (isTrackBlocked(state.queue[nextIdx]) || isArtistBlocked(state.queue[nextIdx]?.artist))) {
              nextIdx = -1;
            }
          } catch (e) {
            reportPluginError(provider.file, e);
          }
        }
        if (state.queue.length === 0) return;
        if (nextIdx < 0) {
          nextIdx = advanceSmartShuffleOrder();
          if (nextIdx < 0) return;
        }
        state._shufflePlayedIndices.add(nextIdx);
        const nextCid = getShuffleTrackId(state.queue[nextIdx], nextIdx);
        if (nextCid) state._shufflePlayedIds.add(nextCid);
        state.queueIndex = nextIdx;
        recordPlayedIndex(nextIdx);
        playTrack(state.queue[nextIdx], state.queue, nextIdx, state.currentTrackContext);
        return;
      }

      let nextIdx = state.queueIndex + 1;
      while (nextIdx < state.queue.length && (!state.queue[nextIdx] || isTrackBlocked(state.queue[nextIdx]) || isArtistBlocked(state.queue[nextIdx].artist))) {
        nextIdx++;
      }

      if (nextIdx >= state.queue.length) {
        if (state.isRadioQueue) {
          await ensureInfiniteWaveQueue(true);
          while (nextIdx < state.queue.length && (!state.queue[nextIdx] || isTrackBlocked(state.queue[nextIdx]) || isArtistBlocked(state.queue[nextIdx].artist))) {
            nextIdx++;
          }
          if (nextIdx < state.queue.length) {
            state.queueIndex = nextIdx;
            recordPlayedIndex(nextIdx);
            playTrack(state.queue[nextIdx], state.queue, nextIdx, state.currentTrackContext);
            return;
          }
        }

        if (state.myWaveActive && typeof extendMyWaveQueue === 'function') {
          const added = await extendMyWaveQueue();
          if (added) {
            while (nextIdx < state.queue.length && (!state.queue[nextIdx] || isTrackBlocked(state.queue[nextIdx]) || isArtistBlocked(state.queue[nextIdx].artist))) {
              nextIdx++;
            }
            if (nextIdx < state.queue.length) {
              state.queueIndex = nextIdx;
              recordPlayedIndex(nextIdx);
              playTrack(state.queue[nextIdx], state.queue, nextIdx, state.currentTrackContext);
              return;
            }
          }
        }

        if (!state.myWaveActive && autoplayEnabled()) {
          if (await startAutoplay()) return;
        }

        nextIdx = 0;
        let attempts = 0;
        while (attempts < state.queue.length) {
          const candidate = state.queue[nextIdx];
          if (candidate && !isTrackBlocked(candidate) && !isArtistBlocked(candidate.artist)) break;
          nextIdx++;
          attempts++;
        }
        if (nextIdx >= state.queue.length) return;
      }

      state.queueIndex = nextIdx;
      recordPlayedIndex(nextIdx);
      playTrack(state.queue[nextIdx], state.queue, nextIdx, state.currentTrackContext);

      if (state.myWaveActive && state.queueIndex >= state.queue.length - 3 && typeof extendMyWaveQueue === 'function') {
        extendMyWaveQueue();
      }
    } finally {
      setTimeout(() => { _isSkippingNext = false; }, 320);
    }
  }

  function playPrev() {
    if (syncState && syncState.active) return;
    if (el.nativeAudio && el.nativeAudio.currentTime > 3) {
      el.nativeAudio.currentTime = 0;
      return;
    }
    if (state.isShuffle && Array.isArray(state._shuffleOrder) && state._shuffleOrderPos > 0) {
      let prevPos = state._shuffleOrderPos - 1;
      while (prevPos >= 0 && !isShuffleEligibleIndex(state._shuffleOrder[prevPos], state.queue)) {
        prevPos--;
      }
      if (prevPos >= 0) {
        const prevIdx = state._shuffleOrder[prevPos];
        state._shuffleOrderPos = prevPos;
        const ph = state.playHistory || [];
        if (ph.length && isSameTrack(ph[ph.length - 1], state.queue[prevIdx])) {
          ph.pop();
        }
        if (Array.isArray(state.queueHistory) && state.queueHistory.length > 1) {
          state.queueHistory.pop();
        }
        state.queueIndex = prevIdx;
        navigatingBack = true;
        try {
          playTrack(state.queue[prevIdx], state.queue, prevIdx, state.currentTrackContext);
        } finally {
          navigatingBack = false;
        }
        return;
      }
    }
    {
      const h = state.playHistory || [];
      if (h.length) {
        const prev = h.pop();
        navigatingBack = true;
        try { playTrack(prev); } finally { navigatingBack = false; }
        const prevIdx = state.queue.findIndex(t => t.id === prev.id || isSameTrack(t, prev));
        if (prevIdx !== -1) state.queueIndex = prevIdx;
        return;
      }
    }
    if (state.queue.length === 0) return;

    const h = state.queueHistory;
    if (h.length > 1) {
      h.pop();
      const prevIdx = h[h.length - 1];
      if (prevIdx >= 0 && prevIdx < state.queue.length) {
        state.queueIndex = prevIdx;
        playTrack(state.queue[prevIdx]);
        return;
      }
      h.push(state.queueIndex);
    }


    let prevIdx = state.queueIndex - 1;
    if (prevIdx < 0) prevIdx = state.queue.length - 1;
    state.queueIndex = prevIdx;
    state.queueHistory = [prevIdx];
    playTrack(state.queue[prevIdx]);
  }

  if (el.nativeAudio) {
    el.nativeAudio.addEventListener('volumechange', () => {
      if (!el.nativeAudio) return;
      const extMuted = !!el.nativeAudio.muted;
      const extVol = Math.round(el.nativeAudio.volume * 100) / 100;
      

      

      if (audioEngine && Number.isFinite(audioEngine.appliedElementVolume) &&
          Math.abs(el.nativeAudio.volume - audioEngine.appliedElementVolume) < 0.005) return;
      if (extMuted !== state.isMuted || (!extMuted && Math.abs(extVol - state.volume * state.volume) > 0.015)) {
        state.isMuted = extMuted;
        if (!extMuted) state.volume = Math.sqrt(extVol);
        if (el.volumeSlider) el.volumeSlider.value = String(state.volume);
        if (typeof syncVolumeMuteUI === 'function') {
          syncVolumeMuteUI();
        } else {
          if (el.volumeIcon) el.volumeIcon.classList.toggle('hidden', state.isMuted);
          if (el.volumeMutedIcon) el.volumeMutedIcon.classList.toggle('hidden', !state.isMuted);
        }
        persistVolumeState();
        if (typeof updateVolumeSliderFill === 'function') updateVolumeSliderFill();
        if (audioEngine) {
          audioEngine.volume = state.volume;
          audioEngine.isMuted = state.isMuted;
        }
      }
    });

    el.nativeAudio.addEventListener('error', () => {
      if (!el.nativeAudio.getAttribute('src') || !state.currentTrack || state.currentTrack._gaveUp) return;
      clearInitialLoadWatchdog();
      clearPlaybackStallTimer();
      const pos = (el.nativeAudio && Number.isFinite(el.nativeAudio.currentTime)) ? el.nativeAudio.currentTime : 0;
      recoverCurrentStream(pos);
    });

    el.nativeAudio.addEventListener('waiting', () => {
      updatePlayPauseButton(state.isPlaying, true);
      if (!el.nativeAudio.paused) watchPlaybackStall();
    });

    el.nativeAudio.addEventListener('stalled', () => {
      if (!el.nativeAudio.paused) watchPlaybackStall();
    });

    el.nativeAudio.addEventListener('progress', () => {
      updateAudioBufferUI();
    });

    el.nativeAudio.addEventListener('emptied', () => {
      resetAudioBufferUI();
    });

    el.nativeAudio.addEventListener('playing', () => {
      clearPlaybackLoadingUI(true);
      state.isPlaying = true;
      trackStatsSession.lastTickMs = Date.now();
      state.consecutivePlayFailures = 0;
      if (state.currentTrack) {
        state.currentTrack._retryCount = 0;
        state.currentTrack._playKickRetried = false;
        state.currentTrack._localRetried = false;
      }
      preloadedTrack10sFired = true;
      applyAudioSettings();
      updateAudioBufferUI();
      prefetchUpcomingQueueStreams();
      document.body.classList.add('is-playing');
    });

    el.nativeAudio.addEventListener('canplay', () => {
      applyAudioSettings();
      updateAudioBufferUI();
      if (state.isPlaying && el.nativeAudio && el.nativeAudio.paused && el.nativeAudio.getAttribute('src') && !isPauseFading && !activeStreamRecovery) {
        const retryToken = state.loadToken;
        const retryFade = smoothFadeToken;
        const p = el.nativeAudio.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            if (retryToken === state.loadToken && retryFade === smoothFadeToken && el.nativeAudio && el.nativeAudio.paused && state.isPlaying && !activeStreamRecovery) {
              recoverCurrentStream((el.nativeAudio && Number.isFinite(el.nativeAudio.currentTime)) ? el.nativeAudio.currentTime : 0);
            }
          });
        }
      }
      if (state.isLoadingTrack && el.nativeAudio && !el.nativeAudio.paused && el.nativeAudio.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        clearPlaybackLoadingUI(true);
        return;
      }
      updatePlayPauseButton(state.isPlaying, false);
    });

    el.nativeAudio.addEventListener('loadstart', () => {
      state.audioDurationStale = true;
      const ratio = computeAudioBufferedRatio(el.nativeAudio);
      if (ratio >= 1) applyAudioBufferRatio(1, true);
      else resetAudioBufferUI();
    });

    el.nativeAudio.addEventListener('loadedmetadata', () => {
      state.audioDurationStale = false;
      applyAudioSettings();
      updateAudioBufferUI();
      try {
        const tr = getTrackTrim(state.currentTrack);
        if (tr && Number.isFinite(tr.end) && tr.end > (tr.start || 0) + 1.5 && el.nativeAudio.currentTime < tr.start) {
          el.nativeAudio.currentTime = tr.start;
        }
      } catch (_) {}
      const audio = el.nativeAudio;
      const metaDur = (state.currentTrack && Number.isFinite(state.currentTrack.duration) && state.currentTrack.duration > 0) ? state.currentTrack.duration : 0;
      const audioDur = (audio && Number.isFinite(audio.duration) && audio.duration > 1) ? audio.duration : 0;
      if (state.currentTrack && audioDur > 1 && isTrackDurationCompatible(metaDur, audioDur)) {
        const newDur = Math.round(audioDur);
        state.currentTrack.duration = newDur;
        const tid = state.currentTrack.id;
        if (Array.isArray(state.queue)) {
          state.queue.forEach((t) => { if (t && t.id === tid) t.duration = newDur; });
        }
        if (Array.isArray(state.playlists)) {
          state.playlists.forEach((p) => {
            if (p && Array.isArray(p.tracks)) {
              p.tracks.forEach((t) => { if (t && t.id === tid) t.duration = newDur; });
            }
          });
        }
      }
      const d = formatDuration(getReliableTrackDuration());
      if (el.timeDuration) el.timeDuration.textContent = d;
      if (el.tvkTimeDuration) el.tvkTimeDuration.textContent = d;
      if (typeof updateTopMomentPin === 'function') updateTopMomentPin();
      if (typeof window.syncPlaybarProgressModeRender === 'function') window.syncPlaybarProgressModeRender();
    });

    el.nativeAudio.addEventListener('play', () => {
      try { onLastFmTrackStart(state.currentTrack); } catch (_) {}
      try {
        const tr = getTrackTrim(state.currentTrack);
        if (tr && Number.isFinite(tr.end) && tr.end > (tr.start || 0) + 1.5 && el.nativeAudio.currentTime < tr.start) {
          el.nativeAudio.currentTime = tr.start;
        }
      } catch (_) {}
      emitPluginEvent('play');
      if (!hasNotifiedMediaKeysActive) {
        hasNotifiedMediaKeysActive = true;
        if (window.electronAPI && window.electronAPI.mediaKeysActive) {
          window.electronAPI.mediaKeysActive();
        }
      }
      updatePlayPauseButton(true, false);
      if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = state.isPlaying ? 'playing' : 'paused';
      }
      if (!state.isPlaying) {
        state.isPlaying = true;
        document.body.classList.add('is-playing');
        if (el.coverContainer && state.vfx.vinylSpin) el.coverContainer.classList.add('spinning');
        if ('mediaSession' in navigator) {
          navigator.mediaSession.playbackState = state.isPlaying ? 'playing' : 'paused';
        }
        sendDiscordRpcUpdate(state.currentTrack, true);
        sendStateToServer();
        updateMediaSession();
      }
      updateMediaPositionState();
      if (el.trackLoadingOverlay) el.trackLoadingOverlay.classList.add('hidden');
      hasDrawnPausedFrame = false;
      if (!animationFrameId) startVisualizers();
      if (audioEngine) {
        if (audioEngine.resumeAudioContext) audioEngine.resumeAudioContext();
        audioEngine._applyMasterVolume();
      }
      syncLevelWatcher();
      if (crossfadeFadeInPending) {
        crossfadeFadeInPending = false;
        const X = parseInt(localStorage.getItem('riff_crossfade') || '0', 10);
        if (X > 0 && audioEngine) audioEngine.fadeIn(X);
      }
      if (typeof m3cStart === 'function') m3cStart();
    });

    el.nativeAudio.addEventListener('pause', () => {
      if (state.isLoadingTrack || activeStreamRecovery) return;
      accumulateTrackStatsTick(Date.now());
      trackStatsSession.lastTickMs = 0;
      flushTrackStatsSession(false);
      clearPlaybackStallTimer();
      isPauseFading = false;
      emitPluginEvent('pause');
      updatePlayPauseButton(false, false);
      if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = state.isPlaying ? 'playing' : 'paused';
      }
      if (state.isPlaying) {
        state.isPlaying = false;
        document.body.classList.remove('is-playing');
        if (el.coverContainer) el.coverContainer.classList.remove('spinning');
        if ('mediaSession' in navigator) {
          navigator.mediaSession.playbackState = state.isPlaying ? 'playing' : 'paused';
        }
        sendDiscordRpcUpdate(null, false);
        sendStateToServer();
        updateMediaSession();
      }
      updateMediaPositionState();
      syncLevelWatcher();
      if (typeof stopVisualizers === 'function') stopVisualizers();
      if (audioEngine) {
        if (audioEngine.suspendAudioContextDebounced) audioEngine.suspendAudioContextDebounced(5000);
        if (audioEngine.setAnalyserEnabled) audioEngine.setAnalyserEnabled(false);
      }
      if (typeof applyM3Cover === 'function') applyM3Cover();
    });

    el.nativeAudio.addEventListener('ended', () => {
      if (state.isLoadingTrack) return;
      accumulateTrackStatsTick(Date.now());
      trackStatsSession.lastTickMs = 0;
      flushTrackStatsSession(true);
      updatePlayPauseButton(false, false);
      syncLevelWatcher();
      if (state.sleepTimer && state.sleepTimer.mode === 'end') {
        state.sleepTimer = null;
        updateSleepTimerUI();
        if (typeof stopVisualizers === 'function') stopVisualizers();
        return;
      }
      if (audioEngine) {
        if (audioEngine.suspendAudioContextDebounced) audioEngine.suspendAudioContextDebounced(5000);
        if (audioEngine.setAnalyserEnabled) audioEngine.setAnalyserEnabled(false);
      }
      if (syncState && syncState.active) {
        pauseSmooth();
        return;
      }
      if (state.isRepeat) {
        resetTrackStatsSession(state.currentTrack);
        el.nativeAudio.currentTime = 0;
        playSmooth();
      } else {
        const expectedDur = getReliableTrackDuration();
        const pos = el.nativeAudio.currentTime || 0;
        if (state.currentTrack && state.currentTrack.platform !== 'local' && expectedDur > 25 && pos < expectedDur - 12 && (state._streamRecoverCount || 0) < 2) {
          state._streamRecoverCount = (state._streamRecoverCount || 0) + 1;
          delete state.currentTrack._preloadedStreamUrl;
          recoverCurrentStream(pos);
          return;
        }
        state._isNaturalEnding = true;
        try {
          playNext();
        } finally {
          state._isNaturalEnding = false;
        }
      }
    });

    el.nativeAudio.addEventListener('durationchange', () => {
      const audio = el.nativeAudio;
      const metaDur = (state.currentTrack && Number.isFinite(state.currentTrack.duration) && state.currentTrack.duration > 0) ? state.currentTrack.duration : 0;
      const audioDur = (!state.audioDurationStale && audio && Number.isFinite(audio.duration) && audio.duration > 1) ? audio.duration : 0;
      if (state.currentTrack && audioDur > 1 && isTrackDurationCompatible(metaDur, audioDur)) {
        const newDur = Math.round(audioDur);
        state.currentTrack.duration = newDur;
        const tid = state.currentTrack.id;
        if (Array.isArray(state.queue)) {
          state.queue.forEach((t) => { if (t && t.id === tid) t.duration = newDur; });
        }
        if (Array.isArray(state.playlists)) {
          state.playlists.forEach((p) => {
            if (p && Array.isArray(p.tracks)) {
              p.tracks.forEach((t) => { if (t && t.id === tid) t.duration = newDur; });
            }
          });
        }
      }
      if (el.timeDuration) el.timeDuration.textContent = formatDuration(getReliableTrackDuration());
      if (el.tvkTimeDuration) el.tvkTimeDuration.textContent = formatDuration(getReliableTrackDuration());
      updateAudioBufferUI();
      updateMediaPositionState();
      if (typeof updateTopMomentPin === 'function') updateTopMomentPin();
      if (typeof window.syncPlaybarProgressModeRender === 'function') window.syncPlaybarProgressModeRender();
    });

    el.nativeAudio.addEventListener('seeked', () => {
      lastKnownAudioTime = el.nativeAudio.currentTime || 0;
      lastAudioTimePerf = performance.now();
      updateAudioBufferUI();
      updateMediaPositionState();
      if (typeof window.syncPlaybarProgressModeRender === 'function') window.syncPlaybarProgressModeRender();
      state.forceLyricsScroll = true;
      state.forceSnapLyrics = true;
      state.lastActiveLyricIdx = -1;
      state.tvkLyricsAutoScrolled = (el.nativeAudio.currentTime || 0) < 5 ? false : true;
      if (state.isRightPanelOpen || state.isTvKaraokeOpen) {
        updateSyncedLyricsHighlight(el.nativeAudio.currentTime || 0);
      }
      sendDiscordRpcUpdate(state.currentTrack, true);
    });

    var cachedCrossfadeSec = parseInt(localStorage.getItem('riff_crossfade') || '0', 10) || 0;
    window.__setCachedCrossfadeSec = (v) => { cachedCrossfadeSec = parseInt(v, 10) || 0; };

    el.nativeAudio.addEventListener('pause', () => {
      saveLastPlaybackState();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) saveLastPlaybackState();
    });

    var lastTimeupdateSec = -1;
    var lastCurFormatted = '';
    var lastDurFormatted = '';
    var lastMediaPosUpdateMs = 0;
    var lastPlaybackStateSaveTime = 0;
    el.nativeAudio.addEventListener('timeupdate', () => {
      updateAudioBufferUI();
      if (state.isLoadingTrack) return;
      lastKnownAudioTime = el.nativeAudio.currentTime || 0;
      lastAudioTimePerf = performance.now();
      const nowMs = Date.now();
      if (nowMs - lastPlaybackStateSaveTime >= 15000) {
        lastPlaybackStateSaveTime = nowMs;
        saveLastPlaybackState();
      }
      if (state.isPlaying && el.nativeAudio && !el.nativeAudio.paused && state.currentTrack) {
        accumulateTrackStatsTick(nowMs);
      }
      if (!preloadedTrack10sFired && el.nativeAudio && el.nativeAudio.currentTime >= 10) {
        preloadedTrack10sFired = true;
        prefetchUpcomingQueueStreams();
      }
      try { onLastFmTimeUpdate(); } catch (_) {}
      if (nowMs - lastMediaPosUpdateMs >= 2000) {
        lastMediaPosUpdateMs = nowMs;
        updateMediaPositionState();
      }
      try {
        const activeTrim = state.currentTrack ? getTrackTrim(state.currentTrack) : null;
        if (!state.isLoadingTrack && state.isPlaying && activeTrim && Number.isFinite(activeTrim.end) && activeTrim.end > (activeTrim.start || 0) + 1.5 && el.nativeAudio && !isDraggingScrubber) {
          if (activeTrim.start > 0 && el.nativeAudio.currentTime < activeTrim.start - 0.25) {
            el.nativeAudio.currentTime = activeTrim.start;
          } else if (activeTrim.end > activeTrim.start && el.nativeAudio.currentTime >= activeTrim.end) {
            if (state.isRepeat) {
              el.nativeAudio.currentTime = activeTrim.start;
              playSmooth();
            } else {
              state._isNaturalEnding = true;
              try { playNext(); } finally { state._isNaturalEnding = false; }
            }
            return;
          }
        }
      } catch (_) {}

      const cur = (el.nativeAudio && Number.isFinite(el.nativeAudio.currentTime)) ? el.nativeAudio.currentTime : 0;
      const dur = getReliableTrackDuration();

      const X = cachedCrossfadeSec;
      if (!state.isLoadingTrack && state.isPlaying && X > 0 && !crossfadeTriggered && !state.isRepeat && dur > Math.max(X * 2, 20) && cur >= dur - X && (!audioEngine || !audioEngine.isLiveStream(el.nativeAudio))) {
        crossfadeTriggered = true;
        crossfadeFadeInPending = true;
        accumulateTrackStatsTick(Date.now());
        trackStatsSession.lastTickMs = 0;
        flushTrackStatsSession(true);
        startCrossfadeTailFromCurrent(X);
        state._isNaturalEnding = true;
        try {
          playNext();
        } finally {
          state._isNaturalEnding = false;
        }
      }

      if (state.isPlaying && cur > 5 && !state.nextTrackPrefetched) {
        state.nextTrackPrefetched = true;
        prefetchNextQueueTrack();
        maybePrepareAutoplay();
      }

      if (state.isPlaying && dur > 0 && cur >= Math.max(0, dur - 15) && !state._autoplayNearEndChecked) {
        state._autoplayNearEndChecked = true;
        maybePrepareAutoplay();
      }

      if (!state.isPlaying && typeof m3cDraw === 'function' && typeof m3cEnabled === 'function' && m3cEnabled()) {
        m3cDraw(performance.now());
      }
      if (document.body.getAttribute('data-playbar-progress') === 'fill' && typeof window.syncPlaybarProgressModeRender === 'function') {
        window.syncPlaybarProgressModeRender();
      }

      if (isPauseFading || isDraggingScrubber) return;
      const roundedSec = Math.floor(cur);
      if (lastTimeupdateSec === roundedSec) return;
      lastTimeupdateSec = roundedSec;
      if (state.isRightPanelOpen || state.isTvKaraokeOpen) {
        updateSyncedLyricsHighlight(cur);
      }
      const curFormatted = formatDuration(cur);
      if (curFormatted !== lastCurFormatted) {
        lastCurFormatted = curFormatted;
        if (el.timeCurrent && el.timeCurrent.textContent !== curFormatted) el.timeCurrent.textContent = curFormatted;
        if (el.tvkTimeCurrent && el.tvkTimeCurrent.textContent !== curFormatted) el.tvkTimeCurrent.textContent = curFormatted;
      }
      const durFormatted = formatDuration(dur);
      if (durFormatted !== lastDurFormatted) {
        lastDurFormatted = durFormatted;
        if (el.timeDuration && el.timeDuration.textContent !== durFormatted) el.timeDuration.textContent = durFormatted;
        if (el.tvkTimeDuration && el.tvkTimeDuration.textContent !== durFormatted) el.tvkTimeDuration.textContent = durFormatted;
      }
      if (el.tvkSeekSlider && !isDraggingTvkSeek && dur > 0) {
        const sliderVal = Math.round((cur / dur) * 1000);
        if (Number(el.tvkSeekSlider.value) !== sliderVal) el.tvkSeekSlider.value = sliderVal;
      }
    });
  }

  var isDraggingScrubber = false;
  var isHoveringScrubber = false;
  var isHoveringTvkScrubber = false;


  var streamPrefetchQueue = [];
  var streamPrefetchActive = 0;
  var STREAM_PREFETCH_MAX = 2;
  var SEARCH_STREAM_PREFETCH_LIMIT = 4;
  var prefetchedTrackKeys = new Set();

  function pumpStreamPrefetch() {
    while (streamPrefetchActive < STREAM_PREFETCH_MAX && streamPrefetchQueue.length) {
      const { run } = streamPrefetchQueue.shift();
      streamPrefetchActive++;
      run().finally(() => { streamPrefetchActive--; pumpStreamPrefetch(); });
    }
  }

  function clearQueuedStreamPrefetch() {
    streamPrefetchQueue.splice(0).forEach(({ key }) => prefetchedTrackKeys.delete(key));
  }

  function prioritizeTrackStream(track) {
    if (!track || track._preloadedStreamUrl) return;
    const key = getTrackCanonicalId ? getTrackCanonicalId(track) : (track.id || track.url || (track.artist + '_' + track.title));
    const queuedIndex = streamPrefetchQueue.findIndex(job => job.key === key);
    if (queuedIndex < 0) return;
    streamPrefetchQueue.splice(queuedIndex, 1);
    prefetchedTrackKeys.delete(key);
  }

  function enqueueStreamPrefetch(track) {
    if (!track || track.platform === 'local' || isStaticTikTokTrack(track)) return;
    if (track._preloadedStreamUrl) return;
    const key = getTrackCanonicalId ? getTrackCanonicalId(track) : (track.id || track.url || (track.artist + '_' + track.title));
    if (!key || prefetchedTrackKeys.has(key)) return;
    prefetchedTrackKeys.add(key);
    streamPrefetchQueue.push({ key, run: () => {
      const quality = localStorage.getItem('riff_audio_quality') || 'medium';
      const inflightKey = getStreamInflightKey(track, quality);
      if (inflightKey && streamInfoClientInflight.has(inflightKey)) {
        return streamInfoClientInflight.get(inflightKey).promise.catch(() => null);
      }
      const ctrl = new AbortController();
      const isPrefExact = isTrackExactFromSearch(track, (track && (track._fromSearch === true || (typeof searchSet !== 'undefined' && searchSet && searchSet.has(track)))) ? 'search' : null);
      const qQuality = encodeURIComponent(quality);
      const qSearch = encodeURIComponent(track.searchQuery || ((track.artist ? track.artist + ' - ' : '') + (track.title || '')));
      const isRiffStream = localStorage.getItem('riff_library_streaming') === '1' ? '&riffStream=1' : '';
      const exactParam = isPrefExact ? '&exact=1' : '';
      const u = `http://127.0.0.1:${state.serverPort}/api/stream-info?url=${encodeURIComponent(track.url || '')}&id=${encodeURIComponent(track.id || '')}&platform=${track.platform || state.platform}&title=${encodeURIComponent(track.title || '')}&artist=${encodeURIComponent(track.artist || '')}&duration=${encodeURIComponent(track.duration || 0)}&thumbnail=${encodeURIComponent(track.thumbnail || '')}&quality=${qQuality}&q=${qSearch}${exactParam}${isRiffStream}&prefetch=1`;
      const runPromise = fetch(u, { signal: ctrl.signal })
        .then((r) => r.json())
        .then((d) => {
          if (d && d.success && d.streamUrl) {
            track._preloadedStreamUrl = d.streamUrl;
            track._preloadedRawStreamUrl = d.rawStreamUrl || '';
            track._preloadedStreamQuality = quality;
            track._preloadedAt = Date.now();
            if (d.sourceMeta) track._preloadedSourceMeta = d.sourceMeta;
            if (!isPrefExact && d.resolvedId && /^[a-zA-Z0-9_-]{11}$/.test(d.resolvedId)) track.resolvedYtId = d.resolvedId;
            return d;
          }
          prefetchedTrackKeys.delete(key);
          return null;
        })
        .catch(() => {
          prefetchedTrackKeys.delete(key);
          return null;
        })
        .finally(() => {
          if (inflightKey && streamInfoClientInflight.get(inflightKey)?.promise === runPromise) {
            streamInfoClientInflight.delete(inflightKey);
          }
        });
      if (inflightKey) {
        streamInfoClientInflight.set(inflightKey, { promise: runPromise, controller: ctrl });
      }
      return runPromise;
    } });
    pumpStreamPrefetch();
  }

  function prefetchVisibleTracks(tracks) {
    if (!Array.isArray(tracks) || !tracks.length) return;
    tracks
      .filter(track => track && track.platform === 'soundcloud')
      .slice(0, SEARCH_STREAM_PREFETCH_LIMIT)
      .forEach(enqueueStreamPrefetch);
  }

  function setSearchIconCover(thumb) {
    const btn = document.getElementById('search-icon-btn');
    if (!btn) return;
    let img = btn.querySelector('.search-icon-cover');
    if (!thumb) { if (img) img.remove(); const svg = btn.querySelector('.search-icon'); if (svg) svg.classList.remove('hidden'); return; }
    const svg = btn.querySelector('.search-icon');
    if (!img) { img = document.createElement('img'); img.className = 'search-icon-cover'; img.alt = ''; btn.appendChild(img); }
    img.src = thumb;
    if (svg) svg.classList.add('hidden');
  }


  function insertIntoUserQueue(track, atFront) {
    if (!track) return;
    const isFromSearch = Boolean(track._fromSearch === true || (typeof searchSet !== 'undefined' && searchSet && searchSet.has(track)));
    const cloned = Object.assign({}, track);
    delete cloned._isAutoplay;
    if (isFromSearch && (track.exact === true || (typeof hasNativeId === 'function' && hasNativeId(track.id, track.url, track.source || track.platform)))) {
      cloned.exact = true;
      try { Object.defineProperty(cloned, '_fromSearch', { value: true, enumerable: false, configurable: true, writable: true }); } catch (_) { cloned._fromSearch = true; }
    } else {
      delete cloned.exact;
      delete cloned._fromSearch;
    }
    if (!state.currentTrack || !Array.isArray(state.queue) || state.queue.length === 0) {
      delete cloned._userQueued;
      delete cloned._playNext;
      delete cloned._playNextPriority;
      state.queue = [cloned];
      state.queueIndex = 0;
      if (el.queueCount) el.queueCount.textContent = '1';
      playTrack(cloned, state.queue, 0, 'queue');
      return;
    }

    cloned._userQueued = true;
    if (atFront) {
      cloned._playNext = true;
      cloned._playNextPriority = true;
    } else {
      delete cloned._playNext;
      delete cloned._playNextPriority;
    }

    let curIdx = state.queueIndex;
    if (curIdx < 0 || curIdx >= state.queue.length || !isSameTrack(state.queue[curIdx], state.currentTrack)) {
      curIdx = state.queue.findIndex(t => isSameTrack(t, state.currentTrack));
    }

    const baseIdx = (curIdx >= 0 && curIdx < state.queue.length)
      ? curIdx
      : (state.queueIndex >= 0 && state.queueIndex < state.queue.length ? state.queueIndex : -1);

    let insertIdx = baseIdx + 1;
    if (!atFront) {
      while (insertIdx < state.queue.length && state.queue[insertIdx] && (state.queue[insertIdx]._userQueued || state.queue[insertIdx]._playNext || state.queue[insertIdx]._playNextPriority)) {
        insertIdx++;
      }
    }

    state.queue.splice(insertIdx, 0, cloned);

    if (Array.isArray(state.queueHistory)) {
      state.queueHistory = state.queueHistory.map(idx => (idx >= insertIdx ? idx + 1 : idx));
    }
    if (state._shufflePlayedIndices && state._shufflePlayedIndices instanceof Set) {
      const updated = new Set();
      for (const idx of state._shufflePlayedIndices) {
        updated.add(idx >= insertIdx ? idx + 1 : idx);
      }
      state._shufflePlayedIndices = updated;
    }
    if (Array.isArray(state._shuffleOrder) && state._shuffleOrder.length > 0) {
      state._shuffleOrder = state._shuffleOrder.map(idx => (idx >= insertIdx ? idx + 1 : idx));
    }
    if (typeof state.queueIndex === 'number' && state.queueIndex >= insertIdx) {
      state.queueIndex++;
    }

    if (el.queueCount) el.queueCount.textContent = String(state.queue.length);
    updateQueueBadge();

    if (state.currentView === 'queue' && typeof renderQueueView === 'function') {
      renderQueueView();
      if (el.queueTracksList) {
        const row = el.queueTracksList.querySelector(`.track-row[data-track-index="${insertIdx}"]`);
        if (row) {
          row.classList.add('track-row-adding');
          setTimeout(() => row.classList.remove('track-row-adding'), 280);
        }
      }
    }
    if (typeof window.refreshQueuePanel === 'function') {
      try { window.refreshQueuePanel(); } catch (_) {}
    }
    if (typeof currentSidebarLibFilter !== 'undefined' && currentSidebarLibFilter === 'queue' && typeof renderSidebarLibraryFeed === 'function') {
      renderSidebarLibraryFeed(false);
    }
    if (typeof prefetchUpcomingQueueStreams === 'function') {
      try { prefetchUpcomingQueueStreams(); } catch (_) {}
    }
  }

  function addTrackToQueue(track) {
    insertIntoUserQueue(track, false);
  }
  window.addTrackToQueue = addTrackToQueue;

  function playTrackNext(track) {
    insertIntoUserQueue(track, true);
  }
  window.playTrackNext = playTrackNext;
  window.addTrackToQueueNext = playTrackNext;



  async function resetTrackAudioSource(track) {
    if (!track) return;
    let blockedSources = [];
    try { blockedSources = JSON.parse(localStorage.getItem('riff_blocked_audio_sources') || '[]'); } catch (_) {}
    const addBlock = (val) => {
      const s = String(val || '').trim();
      if (s && !/^(sp_|dz_|it_|ym_|vk_|alb_|gn_|lfm_|cand_|riff-)/i.test(s) && !blockedSources.includes(s)) {
        blockedSources.push(s);
      }
    };
    addBlock(track.resolvedYtId);
    addBlock(track._sourceMeta?.id);
    addBlock(track._sourceMeta?.url);
    addBlock(track.id);
    addBlock(track.url);
    try { localStorage.setItem('riff_blocked_audio_sources', JSON.stringify(blockedSources.slice(-300))); } catch (_) {}

    const prevId = track.resolvedYtId || track._sourceMeta?.id || track.id || '';
    evictRamPrefetchEntry(getTrackStatId(track));
    delete track._preloadedStreamUrl;
    delete track._preloadedRawStreamUrl;
    delete track._lastRawStreamUrl;
    delete track._preloadedStreamQuality;
    delete track._preloadedAt;
    delete track.streamUrl;
    delete track.resolvedYtId;
    track.isCached = false;
    if (typeof cachedTrackIds !== 'undefined' && cachedTrackIds instanceof Set) {
      if (track.id) cachedTrackIds.delete(track.id);
      if (prevId) cachedTrackIds.delete(prevId);
    }

    delete track._cachedId;
    delete track._preloadedSourceMeta;
    await fetch(`http://127.0.0.1:${state.serverPort}/api/offline-delete?id=${encodeURIComponent(prevId || track.id || '')}&title=${encodeURIComponent(track.title || '')}&artist=${encodeURIComponent(track.artist || '')}`, { method: 'POST' }).catch(() => {});

    try {
      const q = `${track.artist ? track.artist + ' - ' : ''}${track.title || ''}`.trim();
      const platforms = track.fromGenius
        ? ['soundcloud', 'ytmusic', 'youtube']
        : ['ytmusic', 'soundcloud', 'youtube'];

      const reqTitleLower = String(track.title || '').toLowerCase();
      const unwantedVariantRe = /\b(karaoke|cover|tribute|instrumental|backing\s+track|slowed|sped\s*up|speed\s*up|nightcore|8d|remix|reverb|lofi|lo-fi|live|acoustic|concert|перевод|кавер|караоке|минус)\b/i;
      const reqHasUnwanted = unwantedVariantRe.test(reqTitleLower);
      let chosen = null;
      for (const plat of platforms) {
        const sRes = await fetch(`http://127.0.0.1:${state.serverPort}/api/search?q=${encodeURIComponent(q)}&platform=${plat}&limit=15`).catch(() => null);
        if (!sRes || !sRes.ok) continue;
        const sData = await sRes.json().catch(() => ({}));
        const results = (sData && (sData.tracks || sData.results)) || [];
        const isNotBlocked = (c) => {
          if (!c) return false;
          const cid = String(c.id || c.videoId || '').trim();
          const curl = String(c.url || '').trim();
          if (!cid && !curl) return false;
          if (cid && blockedSources.includes(cid)) return false;
          if (curl && blockedSources.includes(curl)) return false;
          return true;
        };
        const cand = results.find(c => {
          if (!isNotBlocked(c)) return false;
          if (!reqHasUnwanted && unwantedVariantRe.test(`${c.title || ''} ${c.artist || ''}`)) return false;
          return true;
        }) || results.find(isNotBlocked);
        if (cand) {
          chosen = { ...cand, platform: cand.platform || plat };
          break;
        }
      }

      if (chosen) {
        const cid = String(chosen.id || chosen.videoId || '').trim();
        addBlock(cid);
        addBlock(chosen.url);
        try { localStorage.setItem('riff_blocked_audio_sources', JSON.stringify(blockedSources.slice(-300))); } catch (_) {}

        delete track.exact;
        delete track._fromSearch;
        track._sourceMeta = {
          id: cid,
          title: chosen.title || track.title,
          artist: chosen.artist || track.artist,
          thumbnail: chosen.thumbnail || chosen.cover || '',
          platform: chosen.platform,
          url: chosen.url || ''
        };
        if (chosen.platform === 'soundcloud') {
          track.platform = 'soundcloud';
          track.url = chosen.url || '';
          track.id = cid || track.id;
        } else {
          track.platform = chosen.platform || 'ytmusic';
          track.resolvedYtId = cid;
          track.url = chosen.url || (cid ? `https://www.youtube.com/watch?v=${cid}` : '');
        }
        if (chosen.duration && (!track.duration || track._hadNoDurationOnImport)) {
          track.duration = chosen.duration;
        }
        await fetch(`http://127.0.0.1:${state.serverPort}/api/save-track-source`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            artist: track.artist || '',
            title: track.title || '',
            resolvedId: cid,
            url: track.url || '',
            platform: track.platform || 'ytmusic',
            sourceMeta: track._sourceMeta
          })
        }).catch(() => {});
        if (state.currentTrack && isSameTrack(state.currentTrack, track)) {
          playTrack(track, state.queue, state.queueIndex, state.currentTrackContext);
        }
      } else {
        showToast(typeof t === 'function' ? t('No alternative audio source found') : 'No alternative audio source found', 'warn');
      }
    } catch (err) {
      showToast((typeof t === 'function' ? t('Failed to search new audio source') : 'Failed to search new audio source') + ': ' + err.message, 'error');
    }
  }


  function updateQueueBadge() {
    setNavCount(el.queueCount, state.queue.length);
    if (typeof renderSidebarLibraryFeed === 'function') renderSidebarLibraryFeed();
  }

  function removeQueueTracks(indices, sourceRow = null) {
    const removedIndices = Array.from(new Set(indices.filter(index =>
      Number.isInteger(index) && index >= 0 && index < state.queue.length
    ))).sort((a, b) => a - b);
    if (removedIndices.length === 0) return;

    const removedOnlyAutoplay = removedIndices.every(i => state.queue[i] && state.queue[i]._isAutoplay === true);
    const removed = new Set(removedIndices);
    const oldQueueIndex = state.queueIndex;
    const removedBefore = (index) => {
      let count = 0;
      for (const removedIndex of removedIndices) {
        if (removedIndex >= index) break;
        count++;
      }
      return count;
    };
    const remapIndex = (index) => removed.has(index) ? -1 : index - removedBefore(index);

    const removedCurrent = oldQueueIndex >= 0 && removed.has(oldQueueIndex);
    state.queue = state.queue.filter((_, index) => !removed.has(index));
    if (oldQueueIndex < 0) {
      state.queueIndex = -1;
    } else if (removedCurrent) {
      state.queueIndex = oldQueueIndex - removedBefore(oldQueueIndex) - 1;
    } else {
      state.queueIndex = remapIndex(oldQueueIndex);
    }
    state.queueHistory = (Array.isArray(state.queueHistory) ? state.queueHistory : [])
      .map(remapIndex)
      .filter(index => index >= 0 && index < state.queue.length);

    if (state._shufflePlayedIndices && state._shufflePlayedIndices instanceof Set) {
      const updatedPlayed = new Set();
      for (const idx of state._shufflePlayedIndices) {
        const mapped = remapIndex(idx);
        if (mapped >= 0 && mapped < state.queue.length) updatedPlayed.add(mapped);
      }
      state._shufflePlayedIndices = updatedPlayed;
    }
    if (Array.isArray(state._shuffleOrder) && state._shuffleOrder.length > 0) {
      let removedBeforePos = 0;
      const nextOrder = [];
      for (let i = 0; i < state._shuffleOrder.length; i++) {
        const mapped = remapIndex(state._shuffleOrder[i]);
        if (mapped >= 0 && mapped < state.queue.length) {
          nextOrder.push(mapped);
        } else if (i <= state._shuffleOrderPos) {
          removedBeforePos++;
        }
      }
      state._shuffleOrder = nextOrder;
      state._shuffleOrderPos = Math.max(-1, Math.min(state._shuffleOrder.length - 1, state._shuffleOrderPos - removedBeforePos));
    }

    if (removedCurrent) {
      stopAndResetPlayback();
    }
    updateQueueBadge();
    if (typeof window.refreshQueuePanel === 'function') {
      try { window.refreshQueuePanel(); } catch (_) {}
    }
    if (!removedOnlyAutoplay && state.queue.length > 0 && state.currentTrack) {
      state._autoplayLastAttemptKey = '';
      if (typeof maybePrepareAutoplay === 'function') maybePrepareAutoplay(false);
    }

    if (state.currentView === 'queue' && el.queueTracksList) {
      const allRows = Array.from(el.queueTracksList.querySelectorAll('.track-row:not(.track-row-removing)'));
      const targetRows = new Set();
      if (sourceRow && sourceRow.isConnected && sourceRow.classList && sourceRow.classList.contains('track-row') && el.queueTracksList.contains(sourceRow)) {
        targetRows.add(sourceRow);
      }
      removedIndices.forEach(idx => {
        if (allRows[idx]) targetRows.add(allRows[idx]);
      });

      if (targetRows.size > 0) {
        targetRows.forEach(row => row.classList.add('track-row-removing'));
        setTimeout(() => {
          targetRows.forEach(row => row.remove());
          let idx = 0;
          el.queueTracksList.querySelectorAll('.track-row:not(.track-row-removing)').forEach(row => {
            row.dataset.trackIndex = String(idx);
            row.style.setProperty('--row-idx', String(idx));
            const numEl = row.querySelector('.track-row-num');
            if (numEl) numEl.textContent = String(idx + 1);
            idx++;
          });
          if (state.queue.length === 0) {
            el.queueTracksList.innerHTML = `<div class="empty-hint">${typeof t === 'function' ? t('No tracks to show') : 'No tracks to show'}</div>`;
          }
          highlightPlayingRow();
        }, 260);
        return;
      }
    }

    renderQueueView();
  }

  function removeTrackFromQueue(qIdx, sourceRow = null) {
    if (!Number.isInteger(qIdx) || qIdx < 0 || qIdx >= state.queue.length) return;
    removeQueueTracks([qIdx], sourceRow);
  }
  var renderQueue = renderQueueView;
  window.renderQueue = renderQueue;
  window.removeTrackFromQueue = removeTrackFromQueue;

  function buildQueueRepeatStateHtml() {
    const lbl = typeof t === 'function' ? t('Repeat enabled') : 'Repeat enabled';
    const safeLbl = typeof escapeHtml === 'function' ? escapeHtml(lbl) : String(lbl).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return `<div class="queue-repeat-state"><svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" viewBox="0 0 24 24" fill="currentColor" class="solar solar-repeat-bold" aria-hidden="true"><path d="M8.46967 2.46967C8.76256 2.17678 9.23744 2.17678 9.53033 2.46967L11.5303 4.46967C11.7448 4.68417 11.809 5.00676 11.6929 5.28701C11.5768 5.56727 11.3033 5.75 11 5.75H9C5.54822 5.75 2.75 8.54822 2.75 12C2.75 15.4517 5.54846 18.25 9.00028 18.25H9.5C9.91421 18.25 10.25 18.5858 10.25 19C10.25 19.4142 9.91421 19.75 9.5 19.75H9.00028C4.72011 19.75 1.25 16.2802 1.25 12C1.25 7.71979 4.71979 4.25 9 4.25H9.18934L8.46967 3.53033C8.17678 3.23744 8.17678 2.76256 8.46967 2.46967ZM13.75 5C13.75 4.58579 14.0858 4.25 14.5 4.25H15C19.2802 4.25 22.75 7.71979 22.75 12C22.75 16.2802 19.2802 19.75 15 19.75H14.8107L15.5303 20.4697C15.8232 20.7626 15.8232 21.2374 15.5303 21.5303C15.2374 21.8232 14.7626 21.8232 14.4697 21.5303L12.4697 19.5303C12.2552 19.3158 12.191 18.9932 12.3071 18.713C12.4232 18.4327 12.6967 18.25 13 18.25H15C18.4518 18.25 21.25 15.4518 21.25 12C21.25 8.54822 18.4518 5.75 15 5.75H14.5C14.0858 5.75 13.75 5.41421 13.75 5Z" fill-rule="evenodd" clip-rule="evenodd" fill="currentColor"/></svg><span>${safeLbl}</span></div>`;
  }
  window.buildQueueRepeatStateHtml = buildQueueRepeatStateHtml;

  function renderQueueView() {
    updateQueueBadge();
    if (!el.queueTracksList) return;
    renderTracks(el.queueTracksList, state.queue, 'queue');

    if (!el.queueTracksList._sortEnabled) {
      el.queueTracksList._sortEnabled = true;
      const sortFn = (typeof enableTrackSort === 'function')
        ? enableTrackSort
        : ((typeof window !== 'undefined' && (window.enableTrackSort || (window.TrackSort && window.TrackSort.enableTrackSort))) || null);
      if (typeof sortFn === 'function') {
        sortFn(el.queueTracksList, (fromIdx, toIdx) => {
          if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= state.queue.length || toIdx >= state.queue.length) return;
          const [moved] = state.queue.splice(fromIdx, 1);
          state.queue.splice(toIdx, 0, moved);
          const remapIndex = (index) => {
            if (index === fromIdx) return toIdx;
            if (fromIdx < toIdx && index > fromIdx && index <= toIdx) return index - 1;
            if (fromIdx > toIdx && index >= toIdx && index < fromIdx) return index + 1;
            return index;
          };
          state.queueIndex = remapIndex(state.queueIndex);
          state.queueHistory = state.queueHistory.map(remapIndex);
          if (state._shufflePlayedIndices && state._shufflePlayedIndices instanceof Set) {
            state._shufflePlayedIndices = new Set(Array.from(state._shufflePlayedIndices).map(remapIndex));
          }
          if (Array.isArray(state._shuffleOrder) && state._shuffleOrder.length > 0) {
            state._shuffleOrder = state._shuffleOrder.map(remapIndex);
          }
          if (moved) {
            if (toIdx <= state.queueIndex) {
              delete moved._userQueued;
              delete moved._playNext;
              delete moved._playNextPriority;
            } else {
              let hasUserQueuedAfter = false;
              for (let i = toIdx + 1; i < state.queue.length; i++) {
                if (state.queue[i] && (state.queue[i]._userQueued || state.queue[i]._playNext || state.queue[i]._playNextPriority)) {
                  hasUserQueuedAfter = true;
                  break;
                }
              }
              const prevTrack = toIdx - 1 > state.queueIndex ? state.queue[toIdx - 1] : null;
              const prevIsNormal = prevTrack && !prevTrack._userQueued && !prevTrack._playNext && !prevTrack._playNextPriority;
              if (hasUserQueuedAfter) {
                moved._userQueued = true;
              } else if (prevIsNormal) {
                delete moved._userQueued;
                delete moved._playNext;
                delete moved._playNextPriority;
              }
            }
          }
          renderQueueView();
          if (typeof window.refreshQueuePanel === 'function') window.refreshQueuePanel();
        });
      }
    }
  }
  window.renderQueueView = renderQueueView;


  var sliderCrossfade = document.getElementById('slider-crossfade');
  var valCrossfade = document.getElementById('val-crossfade');
  if (sliderCrossfade) {
    const cf = parseInt(localStorage.getItem('riff_crossfade') || '0', 10);
    sliderCrossfade.value = cf;
    if (valCrossfade) valCrossfade.textContent = cf > 0 ? `${cf}s` : 'Off';
    sliderCrossfade.addEventListener('input', (e) => {
      const v = parseInt(e.target.value, 10);
      if (valCrossfade) valCrossfade.textContent = v > 0 ? `${v}s` : 'Off';
      if (typeof window.__setCachedCrossfadeSec === 'function') window.__setCachedCrossfadeSec(v);
      localStorage.setItem('riff_crossfade', String(v));
    });
  }

  if (el.btnTrEnabled) {
    el.btnTrEnabled.addEventListener('click', () => {
      state.trEnabled = !state.trEnabled;
      localStorage.setItem('riff_tr_enabled', String(state.trEnabled));
      updateLyricsTranslationUI();
      if (typeof window.syncAllSettingsVisibility === 'function') window.syncAllSettingsVisibility(false);
      if (!state.trEnabled) {
        state.trActive = false;
        state.currentTranslations = null;
        renderLyricsView();
        if (el.nativeAudio) updateSyncedLyricsHighlight(el.nativeAudio.currentTime || 0);
      } else if (state.trAuto) {
        state.trActive = true;
        updateLyricsTranslationUI();
        fetchAndApplyTranslation();
      }
    });
  }

  var trLangDropdown = document.getElementById('tr-lang-dropdown');
  var trLangTrigger = document.getElementById('tr-lang-trigger');
  var trLangLabel = document.getElementById('tr-lang-label');
  var trLangMenu = document.getElementById('tr-lang-menu');
  var trLangList = document.getElementById('tr-lang-list');
  var trLangSearch = document.getElementById('tr-lang-search');

  if (trLangDropdown && trLangTrigger && trLangMenu) {
    const curLang = state.trLang || 'en';
    if (trLangList) {
      trLangList.innerHTML = '';
      const frag = document.createDocumentFragment();
      TRANSLATION_LANGUAGES.forEach(item => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'm3-dropdown-option';
        btn.dataset.value = item.code;
        const text = `${item.flag} ${item.name} (${item.code})`;
        btn.textContent = text;
        if (item.code === curLang) {
          btn.classList.add('selected');
          if (trLangLabel) trLangLabel.textContent = text;
        }
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          state.trLang = item.code;
          state.lyricsTranslationLang = item.code;
          localStorage.setItem('riff_tr_lang', state.trLang);
          if (trLangLabel) trLangLabel.textContent = text;
          trLangMenu.querySelectorAll('.m3-dropdown-option').forEach(o => o.classList.remove('selected'));
          btn.classList.add('selected');
          if (el.selectTrLang) el.selectTrLang.value = item.code;
          trLangDropdown.classList.remove('open');
          if (state.trActive) {
            fetchAndApplyTranslation();
          }
        });
        frag.appendChild(btn);
      });
      trLangList.appendChild(frag);

      if (el.selectTrLang) {
        el.selectTrLang.innerHTML = '';
        TRANSLATION_LANGUAGES.forEach(item => {
          const opt = document.createElement('option');
          opt.value = item.code;
          opt.textContent = `${item.flag} ${item.name} (${item.code})`;
          el.selectTrLang.appendChild(opt);
        });
        el.selectTrLang.value = curLang;
      }
    }

    if (trLangSearch) {
      trLangSearch.addEventListener('click', (e) => e.stopPropagation());
      trLangSearch.addEventListener('input', (e) => {
        const q = e.target.value.toLowerCase().trim();
        if (!trLangList) return;
        trLangList.querySelectorAll('.m3-dropdown-option').forEach(opt => {
          const text = (opt.textContent || '').toLowerCase();
          const code = (opt.dataset.value || '').toLowerCase();
          opt.style.display = (!q || text.includes(q) || code.includes(q)) ? '' : 'none';
        });
      });
      trLangSearch.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          trLangDropdown.classList.remove('open');
        } else if (e.key === 'Enter') {
          e.preventDefault();
          const firstVisible = trLangList ? trLangList.querySelector('.m3-dropdown-option:not([style*="display: none"])') : null;
          if (firstVisible) firstVisible.click();
        }
      });
    }

    trLangTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = trLangDropdown.classList.toggle('open');
      if (isOpen && trLangSearch) {
        trLangSearch.value = '';
        if (trLangList) {
          trLangList.querySelectorAll('.m3-dropdown-option').forEach(opt => opt.style.display = '');
        }
        setTimeout(() => trLangSearch.focus(), 50);
      }
    });

    document.addEventListener('click', () => {
      trLangDropdown.classList.remove('open');
    });
  }

  var uiLangDropdown = document.getElementById('ui-lang-dropdown');
  var uiLangTrigger = document.getElementById('ui-lang-trigger');
  var uiLangLabel = document.getElementById('ui-lang-label');
  var uiLangMenu = document.getElementById('ui-lang-menu');
  var uiLangList = document.getElementById('ui-lang-list');
  var uiLangSearch = document.getElementById('ui-lang-search');

  if (uiLangDropdown && uiLangTrigger && uiLangMenu) {
    const curLang = getSupportedUiLanguage(localStorage.getItem('riff_ui_lang') || 'en');
    const foundCur = UI_TRANSLATION_LANGUAGES.find(l => l.code === curLang);
    if (foundCur && uiLangLabel) {
      uiLangLabel.setAttribute('data-i18n-fixed', 'true');
      uiLangLabel.textContent = `${foundCur.flag} ${foundCur.name} (${foundCur.code})`;
    }

    if (uiLangList) {
      uiLangList.innerHTML = '';
      const frag = document.createDocumentFragment();
      UI_TRANSLATION_LANGUAGES.forEach(item => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'm3-dropdown-option';
        btn.dataset.value = item.code;
        btn.setAttribute('data-i18n-fixed', 'true');
        const text = `${item.flag} ${item.name} (${item.code})`;
        btn.textContent = text;
        if (item.code === curLang) {
          btn.classList.add('selected');
        }
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const prevLang = localStorage.getItem('riff_ui_lang') || 'en';
          if (uiLangDropdown) uiLangDropdown.classList.remove('open');
          if (typeof syncUiLangOpenState === 'function') syncUiLangOpenState(false);
          uiLangMenu.querySelectorAll('.m3-dropdown-option').forEach(o => o.classList.remove('selected'));
          btn.classList.add('selected');
          if (uiLangLabel) {
            uiLangLabel.setAttribute('data-i18n-fixed', 'true');
            uiLangLabel.textContent = text;
          }
          if (item.code === prevLang) return;

          localStorage.setItem('riff_ui_lang', item.code);
          if (window.electronAPI && window.electronAPI.storageSaveSync && window.__RIFF_STORAGE_MAP__) {
            window.__RIFF_STORAGE_MAP__['riff_ui_lang'] = item.code;
            window.electronAPI.storageSaveBatch(window.__RIFF_STORAGE_MAP__);
          }
          const result = await runWithI18nLoadingOverlay(() => applyI18n(item.code));
          if (item.code !== 'en' && (!result || result.ok === false)) {
            localStorage.setItem('riff_ui_lang', prevLang);
            if (window.__RIFF_STORAGE_MAP__) {
              window.__RIFF_STORAGE_MAP__['riff_ui_lang'] = prevLang;
              if (window.electronAPI && window.electronAPI.storageSaveBatch) {
                window.electronAPI.storageSaveBatch(window.__RIFF_STORAGE_MAP__);
              }
            }
            if (uiLangMenu) {
              uiLangMenu.querySelectorAll('.m3-dropdown-option').forEach(o => {
                o.classList.toggle('selected', o.dataset.value === prevLang);
              });
            }
            if (uiLangLabel) {
              const prevItem = UI_TRANSLATION_LANGUAGES.find(l => l.code === prevLang);
              if (prevItem) {
                uiLangLabel.setAttribute('data-i18n-fixed', 'true');
                uiLangLabel.textContent = `${prevItem.flag} ${prevItem.name} (${prevItem.code})`;
              }
            }
            await applyI18n(prevLang);
            showToast('Could not translate interface', 'error');
          }
        });
        frag.appendChild(btn);
      });
      uiLangList.appendChild(frag);
    }

    if (uiLangSearch) {
      uiLangSearch.addEventListener('click', (e) => e.stopPropagation());
      uiLangSearch.addEventListener('input', (e) => {
        const q = e.target.value.toLowerCase().trim();
        if (!uiLangList) return;
        uiLangList.querySelectorAll('.m3-dropdown-option').forEach(opt => {
          const text = (opt.textContent || '').toLowerCase();
          const code = (opt.dataset.value || '').toLowerCase();
          opt.style.display = (!q || text.includes(q) || code.includes(q)) ? '' : 'none';
        });
      });
      uiLangSearch.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          uiLangDropdown.classList.remove('open');
          syncUiLangOpenState(false);
        } else if (e.key === 'Enter') {
          e.preventDefault();
          const firstVisible = uiLangList ? uiLangList.querySelector('.m3-dropdown-option:not([style*="display: none"])') : null;
          if (firstVisible) firstVisible.click();
        }
      });
    }

    const syncUiLangOpenState = (open) => {
      const row = uiLangDropdown.closest('.setting-item');
      const grp = uiLangDropdown.closest('.m3-group');
      const sec = uiLangDropdown.closest('.settings-section');
      if (row) row.classList.toggle('is-dropdown-open', open);
      if (row) row.classList.toggle('dropdown-parent-open', open);
      if (grp) grp.classList.toggle('is-dropdown-open', open);
      if (grp) grp.classList.toggle('dropdown-parent-open', open);
      if (sec) sec.classList.toggle('is-dropdown-open', open);
      if (sec) sec.classList.toggle('dropdown-parent-open', open);
    };

    uiLangTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = uiLangDropdown.classList.toggle('open');
      syncUiLangOpenState(isOpen);
      if (isOpen && uiLangSearch) {
        uiLangSearch.value = '';
        if (uiLangList) {
          uiLangList.querySelectorAll('.m3-dropdown-option').forEach(opt => opt.style.display = '');
        }
        setTimeout(() => uiLangSearch.focus(), 50);
      }
    });

    document.addEventListener('click', () => {
      uiLangDropdown.classList.remove('open');
      syncUiLangOpenState(false);
    });
  }

  var inputDeeplApiKey = document.getElementById('input-deepl-api-key');
  if (inputDeeplApiKey) {
    inputDeeplApiKey.value = localStorage.getItem('riff_deepl_api_key') || '';
    inputDeeplApiKey.addEventListener('input', (e) => {
      const val = e.target.value.trim();
      if (val) {
        localStorage.setItem('riff_deepl_api_key', val);
      } else {
        localStorage.removeItem('riff_deepl_api_key');
      }
    });
  }

  if (el.btnTrAuto) {
    el.btnTrAuto.addEventListener('click', () => {
      state.trAuto = !state.trAuto;
      localStorage.setItem('riff_tr_auto', String(state.trAuto));
      updateLyricsTranslationUI();
      if (state.trEnabled && state.trAuto && !state.trActive) {
        state.trActive = true;
        updateLyricsTranslationUI();
        fetchAndApplyTranslation();
      }
    });
  }

  var LANG_RESTART_TEXT = {
    en: {
      title: 'Restart required',
      msg: 'Changes will take effect after restarting the app',
      cancel: 'Cancel',
      restart: 'Restart'
    },
    ru: {
      title: 'Необходимо перезагрузить приложение',
      msg: 'Изменения войдут после перезагрузки приложения',
      cancel: 'Отмена',
      restart: 'Перезагрузить'
    }
  };

  var langRestartModal = document.getElementById('lang-restart-modal');


  var btnDiscordRpc = document.getElementById('btn-discord-rpc');
  var badgeDiscordRpc = document.getElementById('badge-discord-rpc');

  function syncDiscordRpcUI() {
    btnDiscordRpc = btnDiscordRpc || document.getElementById('btn-discord-rpc');
    badgeDiscordRpc = badgeDiscordRpc || document.getElementById('badge-discord-rpc');
    const enabled = state.discordRpcEnabled !== false;
    if (btnDiscordRpc) {
      btnDiscordRpc.classList.toggle('active', enabled);
    }
    if (badgeDiscordRpc) {
      badgeDiscordRpc.textContent = enabled ? 'on' : 'off';
      badgeDiscordRpc.classList.toggle('active', enabled);
    }
    const card = document.getElementById('card-discord-rpc');
    if (card) card.classList.toggle('enabled', enabled);
    if (typeof window.syncAllSettingsVisibility === 'function') window.syncAllSettingsVisibility(false);
  }
  window.syncDiscordRpcUI = syncDiscordRpcUI;

  if (btnDiscordRpc && !btnDiscordRpc._riffDiscordBound) {
    btnDiscordRpc._riffDiscordBound = true;
    btnDiscordRpc.addEventListener('click', () => {
      const next = !state.discordRpcEnabled;
      state.discordRpcEnabled = next;
      syncDiscordRpcUI();
      localStorage.setItem('riff_discord_rpc', JSON.stringify(next));
      localStorage.setItem('devsize_discord_rpc', JSON.stringify(next));
      if (typeof window.flushSync === 'function') window.flushSync();
      if (window.electronAPI && window.electronAPI.discordRpcSetEnabled) {
        window.electronAPI.discordRpcSetEnabled(next);
      }
      if (next && state.isPlaying && state.currentTrack) {
        sendDiscordRpcUpdate(state.currentTrack, true);
      }
    });
  }

  var btnDiscordReconnect = document.getElementById('btn-discord-reconnect');
  if (btnDiscordReconnect) {
    btnDiscordReconnect.addEventListener('click', async () => {
      if (!state.discordRpcEnabled) return;
      if (window.electronAPI && window.electronAPI.discordRpcReconnect) {
        const ok = await window.electronAPI.discordRpcReconnect();
        if (!ok) return;
        if (state.discordRpcEnabled && state.isPlaying && state.currentTrack) {
          sendDiscordRpcUpdate(state.currentTrack, true);
        }
      }
    });
  }

  var btnDiscordArtistStatus = document.getElementById('btn-discord-artist-status');
  if (btnDiscordArtistStatus) {
    const on = localStorage.getItem('riff_discord_artist_status') !== '0';
    btnDiscordArtistStatus.classList.toggle('active', on);
    btnDiscordArtistStatus.addEventListener('click', () => {
      const next = !btnDiscordArtistStatus.classList.contains('active');
      btnDiscordArtistStatus.classList.toggle('active', next);
      localStorage.setItem('riff_discord_artist_status', next ? '1' : '0');
      if (state.discordRpcEnabled && state.isPlaying && state.currentTrack) {
        sendDiscordRpcUpdate(state.currentTrack, true);
      }
    });
  }

  var btnDiscordSourceIcon = document.getElementById('btn-discord-source-icon');
  if (btnDiscordSourceIcon) {
    const on = localStorage.getItem('riff_discord_rpc_source_icon') !== '0';
    btnDiscordSourceIcon.classList.toggle('active', on);
    btnDiscordSourceIcon.addEventListener('click', () => {
      const next = !btnDiscordSourceIcon.classList.contains('active');
      btnDiscordSourceIcon.classList.toggle('active', next);
      localStorage.setItem('riff_discord_rpc_source_icon', next ? '1' : '0');
      if (state.discordRpcEnabled && state.isPlaying && state.currentTrack) {
        sendDiscordRpcUpdate(state.currentTrack, true);
      }
    });
  }

  syncDiscordRpcUI();


  var lastfmModal = document.getElementById('lastfm-modal');
  var btnLastFmOpen = document.getElementById('btn-lastfm-open-modal');
  var btnCloseLfm = document.getElementById('btn-close-lastfm-modal');
  var btnCancelLfm = document.getElementById('btn-cancel-lastfm-modal');
  var btnLastFmToggle = document.getElementById('btn-lastfm-toggle');
  var btnLastFmWebAuth = document.getElementById('btn-lastfm-web-auth');
  var btnLastFmLoginDirect = document.getElementById('btn-lastfm-login-direct');
  var btnLastFmDisconnect = document.getElementById('btn-lastfm-disconnect');

  function closeLastFmModal() {
    if (lastfmModal) {
      if (typeof closeModal === 'function') {
        closeModal(lastfmModal);
      } else {
        lastfmModal.classList.remove('visible');
        lastfmModal.classList.add('hidden');
      }
    }
    if (lastfmState.pollTimer) {
      clearInterval(lastfmState.pollTimer);
      lastfmState.pollTimer = null;
    }
  }

  if (btnLastFmOpen && lastfmModal) {
    btnLastFmOpen.addEventListener('click', () => {
      const userInp = document.getElementById('lastfm-input-user');
      const keyInp = document.getElementById('lastfm-input-key');
      const secretInp = document.getElementById('lastfm-input-secret');
      if (userInp && !userInp.value) userInp.value = lastfmState.username || '';
      if (keyInp && !keyInp.value) keyInp.value = lastfmState.apiKey || '';
      if (secretInp && !secretInp.value) secretInp.value = lastfmState.apiSecret || '';
      const statusEl = document.getElementById('lastfm-modal-status');
      if (statusEl) {
        statusEl.textContent = '';
        statusEl.classList.add('hidden');
      }
      if (typeof openModal === 'function') {
        openModal(lastfmModal);
      } else {
        lastfmModal.classList.remove('hidden');
        lastfmModal.classList.add('visible');
      }
    });
  }

  if (btnCloseLfm) btnCloseLfm.addEventListener('click', closeLastFmModal);
  if (btnCancelLfm) btnCancelLfm.addEventListener('click', closeLastFmModal);

  if (lastfmModal) {
    lastfmModal.addEventListener('click', (e) => {
      if (e.target === lastfmModal) closeLastFmModal();
    });
  }

  if (btnLastFmToggle) {
    btnLastFmToggle.addEventListener('click', () => {
      lastfmState.enabled = !lastfmState.enabled;
      localStorage.setItem('riff_lastfm_enabled', String(lastfmState.enabled));
      syncLastFmUI();
    });
  }

  if (btnLastFmWebAuth) {
    btnLastFmWebAuth.addEventListener('click', async () => {
      const statusEl = document.getElementById('lastfm-modal-status');
      const keyInp = document.getElementById('lastfm-input-key');
      const secretInp = document.getElementById('lastfm-input-secret');
      const customKey = (keyInp?.value || '').trim();
      const customSecret = (secretInp?.value || '').trim();
      if (customKey && customSecret) {
        lastfmState.apiKey = customKey;
        lastfmState.apiSecret = customSecret;
        localStorage.setItem('riff_lastfm_apikey', customKey);
        localStorage.setItem('riff_lastfm_apisecret', customSecret);
      } else {
        lastfmState.apiKey = '';
        lastfmState.apiSecret = '';
        localStorage.removeItem('riff_lastfm_apikey');
        localStorage.removeItem('riff_lastfm_apisecret');
      }
      if (statusEl) {
        statusEl.textContent = 'Requesting Last.fm authorization...';
        statusEl.classList.remove('hidden');
      }
      try {
        const port = state.serverPort || 38472;
        const res = await fetch(`http://127.0.0.1:${port}/api/lastfm/token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            apiKey: lastfmState.apiKey,
            apiSecret: lastfmState.apiSecret
          })
        });
        const data = await res.json();
        if (!data.success || !data.token || !data.authUrl) {
          if (statusEl) statusEl.textContent = data.error || 'Failed to get auth token';
          return;
        }
        if (window.electronAPI && window.electronAPI.openExternal) window.electronAPI.openExternal(data.authUrl);
        else window.open(data.authUrl, '_blank');

        if (statusEl) {
          statusEl.textContent = 'Waiting for authorization in browser...';
          statusEl.classList.remove('hidden');
        }

        if (lastfmState.pollTimer) clearInterval(lastfmState.pollTimer);
        const token = data.token;
        lastfmState.pollTimer = setInterval(async () => {
          try {
            const sRes = await fetch(`http://127.0.0.1:${port}/api/lastfm/session`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                token,
                apiKey: lastfmState.apiKey,
                apiSecret: lastfmState.apiSecret
              })
            });
            const sData = await sRes.json();
            if (sData.success && sData.sessionKey) {
              clearInterval(lastfmState.pollTimer);
              lastfmState.pollTimer = null;
              lastfmState.sessionKey = sData.sessionKey;
              lastfmState.username = sData.username;
              localStorage.setItem('riff_lastfm_sk', sData.sessionKey);
              localStorage.setItem('riff_lastfm_user', sData.username);
              syncLastFmUI();
              closeLastFmModal();
            }
          } catch (_) {}
        }, 2500);
      } catch (err) {
        if (statusEl) {
          statusEl.textContent = 'Error: ' + err.message;
          statusEl.classList.remove('hidden');
        }
      }
    });
  }

  if (btnLastFmLoginDirect) {
    btnLastFmLoginDirect.addEventListener('click', async () => {
      const statusEl = document.getElementById('lastfm-modal-status');
      const userInp = document.getElementById('lastfm-input-user');
      const passInp = document.getElementById('lastfm-input-pass');
      const keyInp = document.getElementById('lastfm-input-key');
      const secretInp = document.getElementById('lastfm-input-secret');
      const username = (userInp?.value || '').trim();
      const password = passInp?.value || '';
      const customKey = (keyInp?.value || '').trim();
      const customSecret = (secretInp?.value || '').trim();

      if (!username || !password) {
        if (statusEl) {
          statusEl.textContent = 'Please enter username and password';
          statusEl.classList.remove('hidden');
        }
        return;
      }

      if (customKey) {
        lastfmState.apiKey = customKey;
        localStorage.setItem('riff_lastfm_apikey', customKey);
      }
      if (customSecret) {
        lastfmState.apiSecret = customSecret;
        localStorage.setItem('riff_lastfm_apisecret', customSecret);
      }

      if (statusEl) {
        statusEl.textContent = 'Signing in...';
        statusEl.classList.remove('hidden');
      }

      try {
        const port = state.serverPort || 38472;
        const res = await fetch(`http://127.0.0.1:${port}/api/lastfm/mobile-session`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username,
            password,
            apiKey: lastfmState.apiKey,
            apiSecret: lastfmState.apiSecret
          })
        });
        const data = await res.json();
        if (data.success && data.sessionKey) {
          lastfmState.sessionKey = data.sessionKey;
          lastfmState.username = data.username || username;
          localStorage.setItem('riff_lastfm_sk', data.sessionKey);
          localStorage.setItem('riff_lastfm_user', lastfmState.username);
          if (passInp) passInp.value = '';
          if (statusEl) {
            statusEl.textContent = `Connected as @${lastfmState.username}!`;
            statusEl.classList.remove('hidden');
          }
          syncLastFmUI();
        } else {
          if (statusEl) {
            statusEl.textContent = data.error || 'Authentication failed';
            statusEl.classList.remove('hidden');
          }
        }
      } catch (err) {
        if (statusEl) {
          statusEl.textContent = 'Error: ' + err.message;
          statusEl.classList.remove('hidden');
        }
      }
    });
  }

  if (btnLastFmDisconnect) {
    btnLastFmDisconnect.addEventListener('click', () => {
      lastfmState.sessionKey = '';
      lastfmState.username = '';
      localStorage.removeItem('riff_lastfm_sk');
      localStorage.removeItem('riff_lastfm_user');
      if (lastfmState.pollTimer) {
        clearInterval(lastfmState.pollTimer);
        lastfmState.pollTimer = null;
      }
      const statusEl = document.getElementById('lastfm-modal-status');
      if (statusEl) {
        statusEl.textContent = '';
        statusEl.classList.add('hidden');
      }
      syncLastFmUI();
    });
  }

  syncLastFmUI();


  function getFailedTracks() {
    try {
      const raw = localStorage.getItem(FAILED_TRACKS_KEY);
      if (!raw) return { ids: [], keys: [] };
      const parsed = JSON.parse(raw);
      return {
        ids: Array.isArray(parsed?.ids) ? parsed.ids : [],
        keys: Array.isArray(parsed?.keys) ? parsed.keys : []
      };
    } catch (_) {
      return { ids: [], keys: [] };
    }
  }

  function isTrackFailedOrUnavailable(track) {
    if (!track) return true;
    if (track._gaveUp || track.isUnavailable || track._unavailNotice) return true;
    const failed = getFailedTracks();
    const trackId = track.id ? String(track.id) : '';
    if (trackId && Array.isArray(failed.ids) && failed.ids.some(id => id && String(id) === trackId)) {
      return true;
    }
    const key = (typeof getTrackNormalizedKey === 'function')
      ? getTrackNormalizedKey(track.artist, track.title)
      : '';
    if (key && Array.isArray(failed.keys) && failed.keys.includes(key)) {
      return true;
    }
    if (track.key && Array.isArray(failed.keys) && failed.keys.includes(track.key)) {
      return true;
    }
    return false;
  }

  function recordFailedTrack(track) {
    if (!track) return;
    const trackId = track.id ? String(track.id) : '';
    const trackKey = (typeof getTrackNormalizedKey === 'function')
      ? getTrackNormalizedKey(track.artist, track.title)
      : '';
    if (!trackId && !trackKey) return;

    const failed = getFailedTracks();
    if (trackId && !failed.ids.some(id => String(id) === trackId)) {
      failed.ids.push(trackId);
    }
    if (trackKey && !failed.keys.includes(trackKey)) {
      failed.keys.push(trackKey);
    }
    if (failed.ids.length > 300) {
      failed.ids.splice(0, failed.ids.length - 300);
    }
    if (failed.keys.length > 300) {
      failed.keys.splice(0, failed.keys.length - 300);
    }
    try {
      localStorage.setItem(FAILED_TRACKS_KEY, JSON.stringify(failed));
    } catch (_) {}

    const isMatch = (t) => {
      if (!t) return true;
      if (trackId && String(t.id) === trackId) return true;
      const k = (typeof getTrackNormalizedKey === 'function')
        ? getTrackNormalizedKey(t.artist, t.title)
        : '';
      if (trackKey && k === trackKey) return true;
      return isTrackFailedOrUnavailable(t);
    };

    if (Array.isArray(state.vibeTracks)) {
      state.vibeTracks = state.vibeTracks.filter(t => !isMatch(t));
      try {
        localStorage.setItem('riff_my_wave_cache', JSON.stringify({ ts: Date.now(), tracks: state.vibeTracks }));
      } catch (_) {}
      if (window.HomeCache) {
        window.HomeCache.set('home_vibe', state.vibeTracks);
      }
    }

    if (Array.isArray(myWaveCurrentTracks)) {
      myWaveCurrentTracks = myWaveCurrentTracks.filter(t => !isMatch(t));
    }

    let cachedMixes = (window.HomeCache && window.HomeCache.get('daily_mixes', 24 * 3600 * 1000)) || safeJson('riff_daily_mixes', null);
    if (!cachedMixes) {
      try {
        const raw = localStorage.getItem('riff_daily_mixes');
        if (raw) cachedMixes = JSON.parse(raw);
      } catch (_) {}
    }
    if (cachedMixes && Array.isArray(cachedMixes.mixes)) {
      cachedMixes.mixes.forEach(m => {
        if (m && Array.isArray(m.tracks)) {
          m.tracks = m.tracks.filter(t => !isMatch(t));
        }
      });
      cachedMixes.mixes = cachedMixes.mixes.filter(m => m && Array.isArray(m.tracks) && m.tracks.length > 0);
      if (cachedMixes.mixes.length > 0) {
        try {
          localStorage.setItem('riff_daily_mixes', JSON.stringify(cachedMixes));
        } catch (_) {}
        if (window.HomeCache) {
          window.HomeCache.set('daily_mixes', cachedMixes);
        }
      } else {
        try { localStorage.removeItem('riff_daily_mixes'); } catch (_) {}
        if (window.HomeCache && window.HomeCache.store) {
          delete window.HomeCache.store['daily_mixes'];
        }
      }
    }

    if (state.currentView === 'discover') {
      const sp = (localStorage.getItem('riff_home_layout') || 'spotify') === 'spotify';
      if (sp) {
        if (typeof renderSpotifyHome === 'function') renderSpotifyHome();
      } else {
        if (typeof renderHomeCarousel === 'function') renderHomeCarousel(homeMode);
      }
    }
  }

  function removeFailedTrack(track) {
    if (!track) return;
    const trackId = track.id ? String(track.id) : '';
    const trackKey = (typeof getTrackNormalizedKey === 'function')
      ? getTrackNormalizedKey(track.artist, track.title)
      : '';
    const directKey = track.key ? String(track.key) : '';
    if (!trackId && !trackKey && !directKey) return;

    const failed = getFailedTracks();
    let changed = false;
    if (trackId && Array.isArray(failed.ids) && failed.ids.length > 0) {
      const origLen = failed.ids.length;
      failed.ids = failed.ids.filter(id => String(id) !== trackId);
      if (failed.ids.length !== origLen) changed = true;
    }
    if (Array.isArray(failed.keys) && failed.keys.length > 0) {
      const origLen = failed.keys.length;
      failed.keys = failed.keys.filter(k => {
        if (trackKey && k === trackKey) return false;
        if (directKey && k === directKey) return false;
        return true;
      });
      if (failed.keys.length !== origLen) changed = true;
    }
    if (changed) {
      try {
        localStorage.setItem(FAILED_TRACKS_KEY, JSON.stringify(failed));
      } catch (_) {}
    }
  }


  async function extendMyWaveQueue() {
    if (!state.myWaveActive || isExtendingMyWave) return false;
    isExtendingMyWave = true;
    try {
      const profile = await computeTasteProfile();
      const baseAvoid = typeof getWaveAvoid === 'function' ? getWaveAvoid() : { ids: [], keys: [], artists: [] };
      const avoidIds = new Set(Array.isArray(baseAvoid.ids) ? baseAvoid.ids : []);
      const avoidKeys = new Set(Array.isArray(baseAvoid.keys) ? baseAvoid.keys : []);
      (state.queue || []).forEach(t => {
        if (!t) return;
        const cid = (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(t) : '') || (t.id ? String(t.id).trim() : '');
        if (cid) avoidIds.add(cid);
        const k = (t.artist && t.title && typeof getTrackNormalizedKey === 'function') ? getTrackNormalizedKey(t.artist, t.title) : '';
        if (k && k !== '::') avoidKeys.add(k);
      });
      const mergedAvoid = {
        ids: Array.from(avoidIds),
        keys: Array.from(avoidKeys),
        artists: Array.isArray(baseAvoid.artists) ? baseAvoid.artists : []
      };
      const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/vibe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          history: (state.history || []).slice(0, 30),
          favorites: (state.favorites || []).slice(0, 25),
          platform: 'youtube',
          limit: 8,
          clientProfile: profile,
          seeds: profile.seeds,
          avoid: mergedAvoid
        })
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.tracks) && data.tracks.length > 0) {
        const existingIds = new Set(avoidIds);
        const existingKeys = new Set(avoidKeys);
        const newTracks = [];
        for (const t of data.tracks) {
          if (!t) continue;
          const cid = (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(t) : '') || (t.id ? String(t.id).trim() : '');
          const nkey = (t.artist && t.title && typeof getTrackNormalizedKey === 'function') ? getTrackNormalizedKey(t.artist, t.title) : '';
          if ((cid && existingIds.has(cid)) || (nkey && existingKeys.has(nkey))) continue;
          if (cid) existingIds.add(cid);
          if (nkey) existingKeys.add(nkey);
          newTracks.push(t);
        }
        if (newTracks.length > 0) {
          state.queue.push(...newTracks);
          updateQueueBadge();
          renderQueueView();
          return true;
        }
      }
      return false;
    } catch (e) {
      return false;
    } finally {
      isExtendingMyWave = false;
    }
  }

  async function ensureInfiniteWaveQueue(force = false) {
    if (!state.isRadioQueue && !force) return false;
    if (state._waveReplenishBusy) return false;
    const remaining = state.queue.length - 1 - state.queueIndex;
    if (!force && remaining > 3) return false;
    state._waveReplenishBusy = true;
    try {
      const port = state.serverPort || 38472;
      const taste = typeof computeTasteProfile === 'function' ? await computeTasteProfile() : { seeds: [], topArtists: [] };
      const baseAvoid = typeof getWaveAvoid === 'function' ? getWaveAvoid() : { ids: [], keys: [], artists: [] };
      const seenIds = new Set(Array.isArray(baseAvoid.ids) ? baseAvoid.ids : []);
      const seenKeys = new Set(Array.isArray(baseAvoid.keys) ? baseAvoid.keys : []);
      (state.queue || []).forEach(t => {
        if (!t) return;
        const cid = (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(t) : '') || (t.id ? String(t.id).trim() : '');
        if (cid) seenIds.add(cid);
        const k = (t.artist && t.title && typeof getTrackNormalizedKey === 'function') ? getTrackNormalizedKey(t.artist, t.title) : '';
        if (k && k !== '::') seenKeys.add(k);
      });
      const mergedAvoid = {
        ids: Array.from(seenIds),
        keys: Array.from(seenKeys),
        artists: Array.isArray(baseAvoid.artists) ? baseAvoid.artists : []
      };
      const res = await fetch('http://127.0.0.1:' + port + '/api/vibe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          history: (state.history || []).slice(0, 30),
          favorites: (state.favorites || []).slice(0, 25),
          platform: 'youtube',
          limit: 12,
          clientProfile: taste,
          seeds: taste.seeds || [],
          avoid: mergedAvoid
        })
      });
      const data = await res.json();
      const incoming = Array.isArray(data && data.tracks) ? data.tracks : [];
      const fresh = [];
      for (const t of incoming) {
        if (!t || !t.title || (!t.id && !t.url)) continue;
        const tid = (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(t) : '') || (t.id ? String(t.id).trim() : '');
        const tkey = (t.artist && t.title && typeof getTrackNormalizedKey === 'function') ? getTrackNormalizedKey(t.artist, t.title) : '';
        if ((tid && seenIds.has(tid)) || (tkey && seenKeys.has(tkey))) continue;
        if (tid) seenIds.add(tid);
        if (tkey) seenKeys.add(tkey);
        fresh.push(t);
      }
      if (fresh.length > 0) {
        const startIdx = state.queue.length;
        state.queue.push(...fresh);
        if (typeof rememberWaveShown === 'function') rememberWaveShown(fresh);
        if (el.queueCount) el.queueCount.textContent = String(state.queue.length);
        if (state.currentView === 'queue' && el.queueTracksList) {
          el.queueTracksList.querySelector('.empty-hint')?.remove();
          fresh.forEach((tr, i) => {
            const qIdx = startIdx + i;
            el.queueTracksList.appendChild(createTrackRow(tr, qIdx, state.currentTrack ? getTrackCanonicalId(state.currentTrack) : '', 'queue', state.queue, el.queueTracksList));
          });
        }
        return true;
      }
    } catch (_) {} finally { state._waveReplenishBusy = false; }
    return false;
  }


  function blendFavoritesIntoWave(waveTracks) {
    try {
      if (!Array.isArray(waveTracks) || waveTracks.length === 0) return waveTracks;
      const recent = (state.history || []).filter(Boolean).slice(0, 20);
      const favs = (state.favorites || []).filter(Boolean);
      if (recent.length === 0 || favs.length === 0) return waveTracks;

      const artistKeys = (name) => String(name || '').split(/,|&| feat\.? | ft\.? | x /i).map(a => normalizeArtistName(a)).filter(Boolean);
      const recentArtists = new Set();
      recent.forEach(t => artistKeys(t.artist).forEach(a => recentArtists.add(a)));
      const inWaveIds = new Set(waveTracks.map(t => getTrackCanonicalId(t)).filter(Boolean));
      const inWaveKeys = new Set(waveTracks.map(t => getTrackNormalizedKey(t.artist, t.title)).filter(Boolean));
      const justPlayedSlice = recent.slice(0, 8);
      const justPlayedIds = new Set(justPlayedSlice.map(t => getTrackCanonicalId(t)).filter(Boolean));
      const justPlayedKeys = new Set(justPlayedSlice.map(t => getTrackNormalizedKey(t.artist, t.title)).filter(Boolean));

      const seenPoolKeys = new Set();
      const seenPoolIds = new Set();
      const pool = favs.filter(t => {
        const id = getTrackCanonicalId(t);
        const key = getTrackNormalizedKey(t.artist, t.title);
        if (!id && !key) return false;
        if (id && inWaveIds.has(id)) return false;
        if (key && inWaveKeys.has(key)) return false;
        if (id && justPlayedIds.has(id)) return false;
        if (key && justPlayedKeys.has(key)) return false;
        if (id && seenPoolIds.has(id)) return false;
        if (key && seenPoolKeys.has(key)) return false;
        if (isTrackBlocked(t) || isArtistBlocked(t.artist)) return false;
        if (id) seenPoolIds.add(id);
        if (key) seenPoolKeys.add(key);
        return artistKeys(t.artist).some(a => recentArtists.has(a));
      });
      if (pool.length === 0) return waveTracks;

      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      const picks = pool.slice(0, Math.max(2, Math.floor(waveTracks.length / 4)));
      const out = [];
      let next = 0;
      waveTracks.forEach((t, i) => {
        out.push(t);
        if ((i + 1) % 3 === 0 && next < picks.length) out.push(picks[next++]);
      });
      while (next < picks.length && out.length < waveTracks.length + picks.length) out.push(picks[next++]);
      return out;
    } catch (_) {
      return waveTracks;
    }
  }

  async function playMyWave() {
    if (!myWaveCurrentTracks || myWaveCurrentTracks.length === 0) {
      const profile = await computeTasteProfile();
      if (profile.trackCount < 5) {
        showToast('Save at least 5 tracks to tune For you');
        return;
      }
      await loadHomePage();
    }
    if (myWaveCurrentTracks && myWaveCurrentTracks.length > 0) {
      state.isRadioQueue = true;
      state.myWaveActive = true;
      const startIdx = (currentWaveFocusedIndex >= 0 && currentWaveFocusedIndex < myWaveCurrentTracks.length) ? currentWaveFocusedIndex : 0;
      playTrack(myWaveCurrentTracks[startIdx], [...myWaveCurrentTracks], startIdx);
    }
  }

  var btnPlayMyWave = document.getElementById('btn-play-my-wave');
  if (btnPlayMyWave) {
    btnPlayMyWave.addEventListener('click', playMyWave);
  }

  if (el.btnRefreshVibe) {
    el.btnRefreshVibe.addEventListener('click', async () => {
      const btn = el.btnRefreshVibe;
      if (btn.classList.contains('loading')) return;

      const wrapper = document.querySelector('#section-my-wave .my-wave-carousel-wrapper');
      btn.classList.add('loading');
      if (wrapper) wrapper.classList.add('loading');

      let spinner = wrapper ? wrapper.querySelector('.my-wave-carousel-spinner') : null;
      if (!spinner && wrapper) {
        spinner = document.createElement('div');
        spinner.className = 'my-wave-carousel-spinner';
        spinner.innerHTML = '<div class="m3-spinner-container"><svg class="riff-g-spinner lg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" pathLength="100" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg></div>';
        wrapper.appendChild(spinner);
      }
      if (spinner) spinner.style.display = 'flex';

      try {
        const ok = await fetchPersonalVibe(true);
        if (!ok) {
          showToast('Could not refresh', 'error');
        }
      } catch (err) {
        showToast('Could not refresh', 'error');
      } finally {
        btn.classList.remove('loading');
        if (wrapper) wrapper.classList.remove('loading');
        if (spinner) spinner.style.display = 'none';
      }
    });
  }


  function initQueuePanel() {
    const btn = document.getElementById('btn-toggle-queue-panel');
    if (!btn || document.getElementById('np-queue-panel')) return;

    const panel = document.createElement('aside');
    panel.id = 'np-queue-panel';
    panel.className = 'np-queue-panel';
    panel.innerHTML = `
      <div class="np-queue-clip">
        <div class="np-queue-inner">
          <div class="np-queue-head">
            <div class="np-queue-title-col">
              <div class="np-queue-title-main" id="np-queue-main-title" data-i18n>Queue</div>
              <div class="np-queue-subtitle" id="np-queue-sub-title">0 tracks</div>
            </div>
            <div class="np-queue-head-actions">
              <div class="np-queue-ctrl-group">
                <button type="button" class="np-queue-ctrl-btn" id="btn-np-queue-shuffle" data-tooltip="Shuffle" aria-label="Shuffle">
                  <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" class="solar solar-shuffle-linear"><path d="M2 17H5.60286C7.26213 17 8.09177 17 8.77953 16.6106C9.46728 16.2212 9.89413 15.5098 10.7478 14.087L13.2522 9.91303C14.1059 8.49021 14.5327 7.7788 15.2205 7.3894C15.9082 7 16.7379 7 18.3971 7H22M20 5L22 7L20 9"/><path d="M2 7H6.66762C7.28299 7 7.59068 7 7.8746 7.05526C8.51417 7.17975 9.09582 7.50908 9.53163 7.99346C9.72509 8.20848 9.88339 8.47232 10.2 9M22 17H17.3324C16.717 17 16.4093 17 16.1254 16.9447C15.4858 16.8202 14.9042 16.4909 14.4684 16.0065C14.2749 15.7915 14.1166 15.5277 13.8 15M20 19L22 17L20 15"/></svg>
                </button>
                <button type="button" class="np-queue-ctrl-btn" id="btn-np-queue-repeat" data-tooltip="Repeat" aria-label="Repeat">
                  <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" stroke="none" class="solar solar-repeat-bold"><path d="M8.46967 2.46967C8.76256 2.17678 9.23744 2.17678 9.53033 2.46967L11.5303 4.46967C11.7448 4.68417 11.809 5.00676 11.6929 5.28701C11.5768 5.56727 11.3033 5.75 11 5.75H9C5.54822 5.75 2.75 8.54822 2.75 12C2.75 15.4517 5.54846 18.25 9.00028 18.25H9.5C9.91421 18.25 10.25 18.5858 10.25 19C10.25 19.4142 9.91421 19.75 9.5 19.75H9.00028C4.72011 19.75 1.25 16.2802 1.25 12C1.25 7.71979 4.71979 4.25 9 4.25H9.18934L8.46967 3.53033C8.17678 3.23744 8.17678 2.76256 8.46967 2.46967ZM13.75 5C13.75 4.58579 14.0858 4.25 14.5 4.25H15C19.2802 4.25 22.75 7.71979 22.75 12C22.75 16.2802 19.2802 19.75 15 19.75H14.8107L15.5303 20.4697C15.8232 20.7626 15.8232 21.2374 15.5303 21.5303C15.2374 21.8232 14.7626 21.8232 14.4697 21.5303L12.4697 19.5303C12.2552 19.3158 12.191 18.9932 12.3071 18.713C12.4232 18.4327 12.6967 18.25 13 18.25H15C18.4518 18.25 21.25 15.4518 21.25 12C21.25 8.54822 18.4518 5.75 15 5.75H14.5C14.0858 5.75 13.75 5.41421 13.75 5Z" fill-rule="evenodd" clip-rule="evenodd"/></svg>
                </button>
                <button type="button" class="np-queue-ctrl-btn" id="btn-queue-autoplay" data-tooltip="Autoplay" aria-label="Autoplay">
                  <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" class="np-autoplay-svg"><circle cx="12" cy="12" r="9.25" fill="none" stroke="currentColor" stroke-width="1.65"/><path d="M10.2 8.75L15.7 12L10.2 15.25V8.75Z" fill="currentColor" stroke="none"/></svg>
                </button>
              </div>
              <button type="button" class="np-queue-clear-btn" id="btn-np-queue-clear" data-tooltip="Clear queue" aria-label="Clear queue">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>
              </button>
            </div>
          </div>
          <div class="np-queue-body" id="np-queue-body"></div>
        </div>
      </div>`;
    const appLayout = document.querySelector('.app-layout');
    if (appLayout) {
      appLayout.appendChild(panel);
    } else {
      document.body.appendChild(panel);
    }

    const body = panel.querySelector('#np-queue-body');
    const subTitleEl = panel.querySelector('#np-queue-sub-title');
    const mainTitleEl = panel.querySelector('#np-queue-main-title');
    const btnQueueShuffle = panel.querySelector('#btn-np-queue-shuffle');
    const btnQueueRepeat = panel.querySelector('#btn-np-queue-repeat');
    const btnQueueClear = panel.querySelector('#btn-np-queue-clear');
    const btnAutoplay = panel.querySelector('#btn-queue-autoplay');
    let tab = 'queue';
    let signature = '';
    let isPanelOpen = false;
    let closeTimer = 0;
    let closeEndHandler = null;
    let openRenderRaf = 0;
    let overflowBatchRaf = 0;
    let idleSyncTimer = 0;
    let scrollAfterOpenTimer = 0;
    const pendingOverflowNodes = [];

    const updateTabLine = () => {};

    const syncHeadControls = () => {
      if (btnQueueShuffle) {
        btnQueueShuffle.classList.toggle('active', Boolean(state.isShuffle));
        btnQueueShuffle.setAttribute('aria-pressed', state.isShuffle ? 'true' : 'false');
      }
      if (btnQueueRepeat) {
        btnQueueRepeat.classList.toggle('active', Boolean(state.isRepeat));
        btnQueueRepeat.setAttribute('aria-pressed', state.isRepeat ? 'true' : 'false');
      }
      if (btnAutoplay && typeof autoplayEnabled === 'function') {
        const ap = autoplayEnabled();
        btnAutoplay.classList.toggle('active', ap);
        btnAutoplay.setAttribute('aria-pressed', ap ? 'true' : 'false');
      }
    };

    const flushOverflowChecks = () => {
      overflowBatchRaf = 0;
      if (!pendingOverflowNodes.length) return;
      const nodes = pendingOverflowNodes.splice(0, pendingOverflowNodes.length);
      const flags = new Array(nodes.length);
      for (let i = 0; i < nodes.length; i++) {
        const el = nodes[i];
        flags[i] = el && el.isConnected ? (el.scrollWidth > el.clientWidth + 1) : false;
      }
      for (let i = 0; i < nodes.length; i++) {
        const el = nodes[i];
        if (el && el.isConnected) el.classList.toggle('is-overflowing', flags[i]);
      }
    };

    const queueOverflowCheck = (el) => {
      if (!el) return;
      pendingOverflowNodes.push(el);
      if (!overflowBatchRaf) {
        overflowBatchRaf = requestAnimationFrame(flushOverflowChecks);
      }
    };

    const isQueueReducedMotion = () => (
      document.body.classList.contains('perf') ||
      document.body.classList.contains('disable-animations') ||
      document.body.classList.contains('force-reduced-motion') ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    );

    const getRowKey = (track, idx) => {
      const cid = typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(track) : '';
      return cid ? `${cid}__${idx}` : `idx_${idx}_${(track && track.title) || ''}`;
    };

    const getBaseKey = (track, idx) => {
      const cid = typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(track) : '';
      return cid ? `${cid}` : `idx_${idx}_${(track && track.title) || ''}`;
    };

    const gentleScrollToKeepVisible = (row) => {
      if (!row || !body) return;
      const bodyRect = body.getBoundingClientRect();
      const rowRect = row.getBoundingClientRect();
      if (bodyRect.height <= 0 || rowRect.height <= 0) return;
      const rowH = Math.max(52, rowRect.height || 56);
      const maxScroll = Math.max(0, body.scrollHeight - body.clientHeight);
      if (maxScroll <= 0) return;
      const distFromBottom = bodyRect.bottom - rowRect.bottom;
      const distFromTop = rowRect.top - bodyRect.top;
      if (distFromBottom < rowH * 1.8) {
        const targetDelta = Math.min(Math.round(rowH * 2 - distFromBottom), Math.max(0, maxScroll - body.scrollTop));
        if (targetDelta > 2) {
          body.scrollBy({ top: targetDelta, behavior: 'smooth' });
        }
      } else if (distFromTop < rowH * 0.9) {
        const targetDelta = Math.min(Math.round(rowH * 1.15 - distFromTop), Math.max(0, body.scrollTop));
        if (targetDelta > 2) {
          body.scrollBy({ top: -targetDelta, behavior: 'smooth' });
        }
      }
    };

    const activateRowInPlace = (targetRow, idx) => {
      body.querySelectorAll('.np-queue-row.playing').forEach((r) => {
        if (r !== targetRow) r.classList.remove('playing');
      });
      if (targetRow) {
        targetRow.classList.add('playing');
        gentleScrollToKeepVisible(targetRow);
      }
      state.queueIndex = idx;
      signature = currentSignature();
    };

    const makeRow = (track, playing, idx = 0) => {
      const row = document.createElement('div');
      row.className = 'np-queue-row' + (playing ? ' playing' : '');
      row.dataset.qKey = getBaseKey(track, idx);
      row.dataset.qUid = getRowKey(track, idx);
      row.dataset.qIdx = String(idx);
      const thumb = typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(track) : '';
      const art = document.createElement('div');
      art.className = 'np-queue-art';
      if (thumb) {
        const img = document.createElement('img');
        img.alt = '';
        img.loading = 'lazy';
        img.addEventListener('error', () => { img.remove(); });
        img.src = thumb;
        art.appendChild(img);
      }
      const info = document.createElement('div');
      info.className = 'np-queue-info';
      const title = document.createElement('span');
      title.className = 'np-queue-title';
      title.textContent = track.title || 'Untitled';
      const artistRow = document.createElement('div');
      artistRow.className = 'np-queue-artist-row';
      if (typeof isTrackExplicit === 'function' && isTrackExplicit(track)) {
        const exp = document.createElement('span');
        exp.className = 'explicit-badge';
        exp.textContent = 'E';
        artistRow.appendChild(exp);
      }
      const artist = document.createElement('span');
      artist.className = 'np-queue-artist';
      artist.textContent = track.artist || '';
      artistRow.appendChild(artist);
      info.append(title, artistRow);
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'np-queue-more-btn';
      moreBtn.setAttribute('aria-label', 'More');
      moreBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="none"><circle cx="12" cy="5.5" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="12" cy="18.5" r="1.7"/></svg>';
      moreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (typeof openTrackContextMenu === 'function') {
          const curIdx = Number(row.dataset.qIdx);
          openTrackContextMenu(e, track, { row, index: Number.isFinite(curIdx) ? curIdx : idx });
        }
      });
      row.append(art, info, moreBtn);
      row.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (typeof openTrackContextMenu === 'function') {
          const curIdx = Number(row.dataset.qIdx);
          openTrackContextMenu(e, track, { row, index: Number.isFinite(curIdx) ? curIdx : idx });
        }
      });
      row.addEventListener('click', () => {
        const curIdx = Number(row.dataset.qIdx);
        const targetIdx = Number.isFinite(curIdx) ? curIdx : idx;
        if (targetIdx === state.queueIndex && row.classList.contains('playing')) return;
        const targetTrack = (state.queue && state.queue[targetIdx]) || track;
        if (!targetTrack) return;
        activateRowInPlace(row, targetIdx);
        if (typeof recordPlayedIndex === 'function') recordPlayedIndex(targetIdx);
        playTrack(targetTrack, state.queue, targetIdx, 'queue');
      });
      queueOverflowCheck(title);
      queueOverflowCheck(artist);
      return row;
    };

    const updateSubtitle = (count) => {
      if (!subTitleEl) return;
      const label = typeof t === 'function' ? t('tracks') : 'tracks';
      subTitleEl.textContent = `${count} ${label === 'tracks' && count === 1 ? 'track' : label}`;
    };

    const render = (reconcile = false, useFlip = false) => {
      if (mainTitleEl) {
        mainTitleEl.textContent = typeof t === 'function' ? t('Queue') : 'Queue';
      }
      syncHeadControls();
      const q = Array.isArray(state.queue) ? state.queue : [];
      const current = state.currentTrack;
      const items = [];

      if (q.length > 0) {
        const activeIdx = Math.max(0, Math.min(q.length - 1, Number.isInteger(state.queueIndex) ? state.queueIndex : 0));
        q.forEach((tr, i) => {
          if (!tr) return;
          items.push({ track: tr, idx: i, playing: i === activeIdx });
        });
      } else if (current) {
        items.push({ track: current, idx: 0, playing: true });
      }

      updateSubtitle(items.length);

      if (items.length === 0) {
        body.innerHTML = '';
        const empty = document.createElement('div');
        empty.className = 'np-queue-empty';
        empty.textContent = typeof t === 'function' ? t('Nothing is playing') : 'Nothing is playing';
        body.appendChild(empty);
        return;
      }

      const existingRows = Array.from(body.querySelectorAll(':scope > .np-queue-row'));
      const canReconcile = reconcile && existingRows.length > 0;
      const prevTops = new Map();
      const reduceMotion = document.body.classList.contains('perf')
        || document.body.classList.contains('disable-animations')
        || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

      if (canReconcile && useFlip && !reduceMotion) {
        existingRows.forEach((r) => {
          const rect = r.getBoundingClientRect();
          if (rect.height > 0) prevTops.set(r, rect.top);
        });
      }

      if (canReconcile) {
        body.querySelectorAll(':scope > .np-queue-empty, :scope > .queue-repeat-state').forEach((el) => el.remove());
        const byKey = new Map();
        existingRows.forEach((r) => {
          const k = r.dataset.qKey || '';
          if (!byKey.has(k)) byKey.set(k, []);
          byKey.get(k).push(r);
        });
        const nextNodes = [];
        let activeRowEl = null;
        items.forEach((item) => {
          const key = getBaseKey(item.track, item.idx);
          const pool = byKey.get(key);
          let rowEl = pool && pool.length ? pool.shift() : null;
          if (rowEl) {
            rowEl.dataset.qIdx = String(item.idx);
            rowEl.classList.toggle('playing', item.playing);
          } else {
            rowEl = makeRow(item.track, item.playing, item.idx);
          }
          if (item.playing) activeRowEl = rowEl;
          nextNodes.push(rowEl);
        });
        byKey.forEach((unused) => unused.forEach((r) => r.remove()));
        let cursor = body.firstElementChild;
        nextNodes.forEach((node) => {
          if (node === cursor) {
            cursor = cursor.nextElementSibling;
          } else {
            body.insertBefore(node, cursor);
          }
        });
        while (cursor) {
          const next = cursor.nextElementSibling;
          cursor.remove();
          cursor = next;
        }
        if (useFlip && !reduceMotion && prevTops.size > 0) {
          const moved = [];
          nextNodes.forEach((node) => {
            if (!prevTops.has(node)) return;
            const oldTop = prevTops.get(node);
            const newTop = node.getBoundingClientRect().top;
            const dy = oldTop - newTop;
            if (Math.abs(dy) > 1 && Math.abs(dy) < 900) {
              node.style.transition = 'none';
              node.style.transform = `translate3d(0, ${dy.toFixed(1)}px, 0)`;
              moved.push(node);
            }
          });
          if (moved.length > 0) {
            void body.offsetHeight;
            requestAnimationFrame(() => {
              moved.forEach((node) => {
                node.style.transition = 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)';
                node.style.transform = 'translate3d(0, 0, 0)';
                setTimeout(() => {
                  if (node.style) {
                    node.style.removeProperty('transition');
                    node.style.removeProperty('transform');
                  }
                }, 280);
              });
            });
          }
        }
        if (activeRowEl) {
          gentleScrollToKeepVisible(activeRowEl);
        }
      } else {
        body.innerHTML = '';
        let activeRowEl = null;
        items.forEach((item) => {
          const rowEl = makeRow(item.track, item.playing, item.idx);
          if (item.playing) activeRowEl = rowEl;
          body.appendChild(rowEl);
        });
        if (activeRowEl) {
          requestAnimationFrame(() => gentleScrollToKeepVisible(activeRowEl));
        }
      }

      if (q.length > 0 && state.queueIndex >= q.length - 1) {
        if (typeof autoplayEnabled === 'function' && autoplayEnabled() && !state.isRepeat && !state.myWaveActive && typeof isQueueAtEnd === 'function' && isQueueAtEnd() && !state._autoplayBuffering && typeof maybePrepareAutoplay === 'function') {
          maybePrepareAutoplay(false);
        }
      }
    };

    const currentSignature = () => {
      const cur = state.currentTrack;
      const q = Array.isArray(state.queue) ? state.queue : [];
      const orderSig = q.map((track, idx) => getBaseKey(track, idx)).join(',');
      return [
        tab,
        cur ? getTrackCanonicalId(cur) : '',
        state.queueIndex,
        q.length,
        orderSig,
        state._autoplayBuffering ? 1 : 0
      ].join('|');
    };

    const syncAutoplaySwitch = () => {
      if (btnAutoplay && typeof autoplayEnabled === 'function') {
        const ap = autoplayEnabled();
        btnAutoplay.classList.toggle('active', ap);
        btnAutoplay.setAttribute('aria-pressed', ap ? 'true' : 'false');
      }
      const btnSbQueue = document.getElementById('btn-sb-queue-autoplay');
      if (btnSbQueue && typeof autoplayEnabled === 'function') {
        btnSbQueue.classList.toggle('active', autoplayEnabled());
      }
    };
    syncAutoplaySwitch();

    if (btnAutoplay) {
      btnAutoplay.addEventListener('click', (e) => {
        e.stopPropagation();
        const next = !autoplayEnabled();
        setAdv('autoplay', next);
        syncAutoplaySwitch();
        if (!next) {
          state._autoplayEpoch = (state._autoplayEpoch || 0) + 1;
          state._autoplayBuffering = false;
          const prevLen = (state.queue || []).length;
          const head = (state.queue || []).slice(0, state.queueIndex + 1);
          const tail = (state.queue || []).slice(state.queueIndex + 1).filter(t => !t || t._isAutoplay !== true);
          state.queue = [...head, ...tail];
          if (Array.isArray(state._shuffleOrder) && state._shuffleOrder.length > 0) {
            state._shuffleOrder = state._shuffleOrder.filter(idx => idx >= 0 && idx < state.queue.length);
            if (state._shuffleOrderPos >= state._shuffleOrder.length) {
              state._shuffleOrderPos = state._shuffleOrder.length - 1;
            }
          }
          state._autoplayPool = [];
          state._autoplayPromise = null;
          state._autoplayKey = '';
          state._autoplayLastAttemptKey = '';
          if (state.isRadioQueue && !state.myWaveActive) state.isRadioQueue = false;
          if (typeof updateQueueBadge === 'function') updateQueueBadge();
          if (state.currentView === 'queue' && typeof renderQueueView === 'function') {
            renderQueueView();
          }
          if (typeof currentSidebarLibFilter !== 'undefined' && currentSidebarLibFilter === 'queue' && typeof renderSidebarLibraryFeed === 'function') {
            renderSidebarLibraryFeed(false);
          }
          if (state.queue.length !== prevLen) {
            signature = currentSignature();
            render(true, false);
          }
        } else {
          state._autoplayEpoch = (state._autoplayEpoch || 0) + 1;
          state._autoplayPool = [];
          state._autoplayPromise = null;
          state._autoplayKey = '';
          state._autoplayLastAttemptKey = '';
          state._autoplayAnchorSeeds = null;
          if (typeof maybePrepareAutoplay === 'function') maybePrepareAutoplay(true);
          if (typeof updateQueueBadge === 'function') updateQueueBadge();
          if (state.currentView === 'queue' && typeof renderQueueView === 'function') {
            renderQueueView();
          }
          if (typeof currentSidebarLibFilter !== 'undefined' && currentSidebarLibFilter === 'queue' && typeof renderSidebarLibraryFeed === 'function') {
            renderSidebarLibraryFeed(false);
          }
        }
      });
    }

    const clearCloseTransition = () => {
      if (closeTimer) {
        clearTimeout(closeTimer);
        closeTimer = 0;
      }
      if (closeEndHandler) {
        panel.removeEventListener('transitionend', closeEndHandler);
        closeEndHandler = null;
      }
    };

    const cancelDeferredOpenWork = () => {
      if (openRenderRaf) {
        cancelAnimationFrame(openRenderRaf);
        openRenderRaf = 0;
      }
      if (scrollAfterOpenTimer) {
        clearTimeout(scrollAfterOpenTimer);
        scrollAfterOpenTimer = 0;
      }
    };

    const scheduleIdlePreSync = () => {
      if (idleSyncTimer) return;
      const run = () => {
        idleSyncTimer = 0;
        if (isPanelOpen || document.hidden) return;
        const sig = currentSignature();
        if (sig === signature) return;
        signature = sig;
        render(true, false);
      };
      idleSyncTimer = setTimeout(() => {
        if (typeof requestIdleCallback === 'function') {
          idleSyncTimer = 0;
          requestIdleCallback(() => {
            if (!isPanelOpen && !document.hidden) {
              const sig = currentSignature();
              if (sig !== signature) {
                signature = sig;
                render(true, false);
              }
            }
          }, { timeout: 600 });
        } else {
          run();
        }
      }, 240);
    };

    const refresh = (reconcile = true, useFlip = false, force = false) => {
      syncHeadControls();
      syncAutoplaySwitch();
      if (!force && !isPanelOpen && !panel.classList.contains('is-open')) {
        scheduleIdlePreSync();
        return;
      }
      const sig = currentSignature();
      if (!force && sig === signature) return;
      const prevOrder = signature.split('|')[4] || '';
      const nextOrder = sig.split('|')[4] || '';
      signature = sig;
      const orderChanged = prevOrder && nextOrder && prevOrder !== nextOrder;
      render(reconcile, useFlip || orderChanged);
      requestAnimationFrame(updateTabLine);
    };

    window.refreshQueuePanel = (opts) => {
      const useFlip = Boolean(opts && opts.flip);
      if (isPanelOpen) {
        signature = '';
        refresh(true, useFlip);
      } else {
        scheduleIdlePreSync();
      }
      if (typeof window.refreshCompactSidebarPopovers === 'function') window.refreshCompactSidebarPopovers();
    };

    let queuePanelTimer = null;
    const syncQueuePanelTimer = (open) => {
      if (queuePanelTimer) {
        clearInterval(queuePanelTimer);
        queuePanelTimer = null;
      }
      if (open && !document.hidden) {
        queuePanelTimer = setInterval(() => {
          if (document.hidden || !isPanelOpen) {
            syncQueuePanelTimer(false);
            return;
          }
          refresh(true, false);
        }, 1200);
      }
    };

    const finalizeClose = () => {
      clearCloseTransition();
      if (isPanelOpen) return;
      panel.classList.remove('is-closing', 'open', 'is-open');
      document.body.classList.remove('queue-panel-closing', 'queue-panel-open');
    };

    const setOpen = (open) => {
      const nextOpen = Boolean(open);
      if (nextOpen === isPanelOpen && !panel.classList.contains('is-closing')) return;
      isPanelOpen = nextOpen;
      localStorage.setItem('riff_queue_panel_open', nextOpen ? '1' : '0');
      btn.classList.toggle('active', nextOpen);
      clearCloseTransition();
      cancelDeferredOpenWork();

      if (nextOpen) {
        if (idleSyncTimer) {
          clearTimeout(idleSyncTimer);
          idleSyncTimer = 0;
        }
        panel.classList.remove('is-closing');
        document.body.classList.remove('queue-panel-closing');
        panel.classList.add('open', 'is-open');
        document.body.classList.add('queue-panel-open');
        syncAutoplaySwitch();
        syncHeadControls();
        syncQueuePanelTimer(true);
        const sig = currentSignature();
        if (sig !== signature) {
          const reduced = isQueueReducedMotion();
          if (reduced) {
            signature = sig;
            render(true, false);
          } else {
            openRenderRaf = requestAnimationFrame(() => {
              openRenderRaf = 0;
              if (!isPanelOpen) return;
              const latestSig = currentSignature();
              if (latestSig !== signature) {
                signature = latestSig;
                render(true, false);
              }
            });
          }
        }
        const activeRow = body.querySelector('.np-queue-row.playing');
        if (activeRow) {
          const delayMs = isQueueReducedMotion() ? 0 : 280;
          scrollAfterOpenTimer = setTimeout(() => {
            scrollAfterOpenTimer = 0;
            if (isPanelOpen && activeRow.isConnected) {
              gentleScrollToKeepVisible(activeRow);
            }
          }, delayMs);
        }
      } else {
        syncQueuePanelTimer(false);
        panel.classList.remove('open', 'is-open');
        if (isQueueReducedMotion()) {
          finalizeClose();
          return;
        }
        panel.classList.add('is-closing');
        document.body.classList.add('queue-panel-closing');
        document.body.classList.remove('queue-panel-open');
        closeEndHandler = (ev) => {
          if (ev.target === panel && (ev.propertyName === 'width' || ev.propertyName === 'flex-basis')) {
            finalizeClose();
          }
        };
        panel.addEventListener('transitionend', closeEndHandler);
        closeTimer = setTimeout(finalizeClose, 320);
      }
    };

    panel.addEventListener('click', (e) => {
      e.stopPropagation();
    });

    btn.addEventListener('click', () => setOpen(!isPanelOpen));
    const closeBtn = panel.querySelector('.np-queue-close');
    if (closeBtn) closeBtn.addEventListener('click', (e) => { e.stopPropagation(); setOpen(false); });
    if (btnQueueShuffle) {
      btnQueueShuffle.addEventListener('click', (e) => {
        e.stopPropagation();
        const pb = document.getElementById('btn-shuffle');
        if (pb) pb.click();
        signature = '';
        refresh(true, true);
      });
    }
    if (btnQueueRepeat) {
      btnQueueRepeat.addEventListener('click', (e) => {
        e.stopPropagation();
        state.isRepeat = !state.isRepeat;
        localStorage.setItem('riff_repeat', state.isRepeat ? '1' : '0');
        const pb = document.getElementById('btn-repeat');
        if (pb) pb.classList.toggle('active', state.isRepeat);
        syncHeadControls();
      });
    }
    if (btnQueueClear) {
      btnQueueClear.addEventListener('click', (e) => {
        e.stopPropagation();
        const clr = document.getElementById('btn-clear-queue');
        if (clr) {
          clr.click();
        } else {
          state.queue = state.currentTrack ? [state.currentTrack] : [];
          state.queueIndex = state.currentTrack ? 0 : -1;
        }
        signature = '';
        refresh(true, false);
      });
    }
    document.addEventListener('visibilitychange', () => {
      syncQueuePanelTimer(isPanelOpen && !document.hidden);
    });
    localStorage.removeItem('riff_queue_panel_open');
    scheduleIdlePreSync();
  }



window.audioEngine = audioEngine;
window.hlsInstance = hlsInstance;
window.playTrack = playTrack;
window.playSmooth = playSmooth;
window.pauseSmooth = pauseSmooth;
window.togglePlayPause = togglePlayPause;
window.playNext = playNext;
window.playPrev = playPrev;
window.addTrackToQueue = addTrackToQueue;
window.playTrackNext = playTrackNext;
window.addTrackToQueueNext = playTrackNext;
window.renderQueue = renderQueue;
window.getSmoothAudioTime = getSmoothAudioTime;

function researchCurrentTrackLyrics() {
  if (typeof window.researchCurrentTrackLyrics === 'function') {
    return window.researchCurrentTrackLyrics();
  }
}
window.researchCurrentTrackLyrics = window.researchCurrentTrackLyrics || researchCurrentTrackLyrics;


