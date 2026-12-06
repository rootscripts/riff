
const RPC = require('discord-rpc');

const CLIENT_ID = '1520100510877749358';
const RECONNECT_BASE_MS = 15000;
const RECONNECT_MAX_MS = 60000;
const LOCAL_FALLBACK_COVER_URL = 'https://raw.githubusercontent.com/rootscripts/riff/bcb9f99441569741b239965b61a882c4ec2b14a3/github/readme/Frame%2024.png';

let rpcClient = null;
let isConnected = false;
let isConnecting = false;
let isEnabled = false;
let lastTrackInfo = null;
let reconnectTimer = null;
let reconnectDelayMs = RECONNECT_BASE_MS;
let lastLoggedError = '';
let connectionSeq = 0;

function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function disposeClient(client) {
  if (!client) return;
  try { client.removeAllListeners(); } catch (_) {}
  try {
    const p = client.destroy();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch (_) {}
}

function initRPC() {
  if (!isEnabled || isConnecting || isConnected || rpcClient) return;
  clearReconnectTimer();
  isConnecting = true;
  const seq = ++connectionSeq;
  const client = new RPC.Client({ transport: 'ipc' });
  rpcClient = client;

  client.on('ready', () => {
    if (seq !== connectionSeq || rpcClient !== client || !isEnabled) {
      disposeClient(client);
      return;
    }
    isConnecting = false;
    isConnected = true;
    reconnectDelayMs = RECONNECT_BASE_MS;
    lastLoggedError = '';
    console.log('[Discord RPC] Connected as', client.user?.username || 'unknown');
    if (lastTrackInfo && isEnabled) {
      _setActivity(lastTrackInfo);
    }
  });

  client.on('disconnected', () => {
    if (seq !== connectionSeq || rpcClient !== client) return;
    const wasConnected = isConnected;
    isConnecting = false;
    isConnected = false;
    rpcClient = null;
    disposeClient(client);
    if (wasConnected) {
      console.log('[Discord RPC] Disconnected');
    }
    scheduleReconnect();
  });

  client.login({ clientId: CLIENT_ID }).catch((err) => {
    if (seq !== connectionSeq || rpcClient !== client) {
      disposeClient(client);
      return;
    }
    const msg = String(err && err.message ? err.message : err || 'unknown error');
    if (msg !== lastLoggedError) {
      lastLoggedError = msg;
      console.warn('[Discord RPC] Login failed:', msg);
    }
    isConnecting = false;
    isConnected = false;
    rpcClient = null;
    disposeClient(client);
    scheduleReconnect();
  });
}

function scheduleReconnect() {
  if (!isEnabled || isConnecting || isConnected) return;
  clearReconnectTimer();
  const delay = reconnectDelayMs;
  reconnectDelayMs = Math.min(reconnectDelayMs * 2, RECONNECT_MAX_MS);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (isEnabled && !isConnecting && !isConnected && !rpcClient) {
      initRPC();
    }
  }, delay);
}

function _resolveSourceAsset(trackInfo) {
  if (!trackInfo || trackInfo.showSourceIcon === false) return null;
  const rawSource = String(trackInfo.source || trackInfo.platform || '').toLowerCase().trim();
  const rawUrl = String(trackInfo.trackUrl || trackInfo.streamUrl || trackInfo.url || '').toLowerCase();
  if (rawSource === 'local' || trackInfo.isLocal) return null;
  if (rawSource === 'soundcloud' || rawSource === 'sc' || rawUrl.includes('soundcloud.com')) {
    return {
      small_image: 'https://cdn-icons-png.flaticon.com/512/145/145809.png',
      small_text: 'SoundCloud'
    };
  }
  if (rawSource === 'ytmusic' || rawSource === 'youtube_music' || rawSource === 'youtubemusic' || rawSource === 'ytm' || rawUrl.includes('music.youtube.com')) {
    return {
      small_image: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/6/6a/Youtube_Music_icon.svg/1280px-Youtube_Music_icon.svg.png?utm_source=commons.wikimedia.org&utm_campaign=index&utm_content=thumbnail',
      small_text: 'YouTube Music'
    };
  }
  if (rawSource === 'youtube' || rawSource === 'yt' || rawUrl.includes('youtube.com') || rawUrl.includes('youtu.be')) {
    return {
      small_image: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/8f/YouTube_social_white_circle_%282024%29.svg/3840px-YouTube_social_white_circle_%282024%29.svg.png?utm_source=commons.wikimedia.org&utm_campaign=index&utm_content=thumbnail',
      small_text: 'YouTube'
    };
  }
  return null;
}

function _resolveLargeImageKey(trackInfo) {
  if (!trackInfo) return LOCAL_FALLBACK_COVER_URL;
  const rawSource = String(trackInfo.source || trackInfo.platform || '').toLowerCase().trim();
  const rawTrackUrl = String(trackInfo.trackUrl || trackInfo.streamUrl || trackInfo.url || '').toLowerCase().trim();
  const rawId = String(trackInfo.id || '').toLowerCase().trim();
  const isLocalTrack = rawSource === 'local' ||
    Boolean(trackInfo.isLocal) ||
    rawId.startsWith('local_') ||
    rawTrackUrl.startsWith('file://') ||
    rawTrackUrl.includes('/api/local-file') ||
    rawTrackUrl.includes('/api/local-track');
  if (isLocalTrack) return LOCAL_FALLBACK_COVER_URL;

  const rawThumb = String(trackInfo.largeImageKey || trackInfo.thumbnail || trackInfo.cover || '').trim();
  if (!rawThumb || !/^https?:\/\//i.test(rawThumb)) return LOCAL_FALLBACK_COVER_URL;
  if (/^https?:\/\/(?:127\.0\.0\.1|localhost|0\.0\.0\.0|\[::1\])(?::\d+)?(?:\/|$)/i.test(rawThumb)) {
    return LOCAL_FALLBACK_COVER_URL;
  }
  if (/github\.com\/[^/]+\/[^/]+\/blob\//i.test(rawThumb)) {
    return LOCAL_FALLBACK_COVER_URL;
  }
  if (/file:\/\/|\/assets\/|local\.png/i.test(rawThumb)) {
    return LOCAL_FALLBACK_COVER_URL;
  }
  return rawThumb;
}

function _setActivity(trackInfo) {
  if (!rpcClient || !isConnected || !trackInfo) return;
  const now = Math.floor(Date.now() / 1000);
  const startEpoch = trackInfo.startTimestamp || now;
  const showArtistStatus = trackInfo.artistInStatus !== false;
  const cleanTitle = String(trackInfo.title || 'Unknown Track').substring(0, 128).padEnd(2, ' ');
  const cleanArtist = String(trackInfo.artist || 'Unknown Artist').substring(0, 128).padEnd(2, ' ');
  const sourceAsset = _resolveSourceAsset(trackInfo);
  const largeImageKey = _resolveLargeImageKey(trackInfo);
  const assets = { large_image: largeImageKey };
  if (sourceAsset) {
    assets.small_image = sourceAsset.small_image;
    assets.small_text = sourceAsset.small_text;
  }
  const baseActivity = {
    type: 2,
    details: cleanTitle,
    state: showArtistStatus ? cleanArtist : (`by ${trackInfo.artist || 'Unknown Artist'}`).substring(0, 128).padEnd(2, ' '),
    timestamps: { start: startEpoch },
    assets,
    instance: false,
  };
  if (trackInfo.duration && trackInfo.duration > 0) {
    baseActivity.timestamps.end = startEpoch + Math.floor(trackInfo.duration);
  }
  const rpcButtons = [];
  if (trackInfo.url && typeof trackInfo.url === 'string' && trackInfo.url.startsWith('https://') && trackInfo.url.length <= 512) {
    rpcButtons.push({ label: 'Listen on Riff', url: trackInfo.url });
  }
  rpcButtons.push({ label: 'Download Riff', url: 'https://riff.hs.vc' });
  baseActivity.buttons = rpcButtons.slice(0, 2);
  const primaryActivity = showArtistStatus
    ? Object.assign({}, baseActivity, { status_display_type: 1 })
    : baseActivity;
  rpcClient.request('SET_ACTIVITY', { pid: process.pid, activity: primaryActivity }).catch(() => {
    if (rpcClient && isConnected) {
      rpcClient.request('SET_ACTIVITY', { pid: process.pid, activity: baseActivity }).catch(err => {
        console.warn('[Discord RPC] SET_ACTIVITY error:', err.message || err);
      });
    }
  });
}


function updatePresence(trackInfo) {
  if (!trackInfo) return;
  lastTrackInfo = trackInfo;
  if (!isEnabled) return;
  if (isConnected && rpcClient) {
    _setActivity(trackInfo);
  } else if (!rpcClient && !isConnecting && !reconnectTimer) {
    initRPC();
  }
}

function clearPresence() {
  lastTrackInfo = null;
  if (rpcClient && isConnected) {
    rpcClient.clearActivity().catch(() => {});
  }
}

function setEnabled(enabled) {
  const next = !!enabled;
  if (next === isEnabled) {
    if (isEnabled && !rpcClient && !isConnecting && !reconnectTimer) {
      initRPC();
    } else if (isEnabled && isConnected && rpcClient && lastTrackInfo) {
      _setActivity(lastTrackInfo);
    }
    return;
  }
  isEnabled = next;
  if (isEnabled) {
    reconnectDelayMs = RECONNECT_BASE_MS;
    lastLoggedError = '';
    if (!rpcClient && !isConnecting) {
      initRPC();
    } else if (isConnected && rpcClient && lastTrackInfo) {
      _setActivity(lastTrackInfo);
    }
  } else {
    destroyRPC();
  }
}

function getEnabled() {
  return isEnabled;
}

function getConnected() {
  return isConnected;
}

function destroyRPC() {
  connectionSeq++;
  clearReconnectTimer();
  const wasConnected = isConnected;
  isConnecting = false;
  isConnected = false;
  const client = rpcClient;
  rpcClient = null;
  if (client) {
    if (wasConnected) {
      try {
        const p = client.clearActivity();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (_) {}
    }
    disposeClient(client);
  }
}

function reconnectRPC() {
  if (!isEnabled) return;
  destroyRPC();
  reconnectDelayMs = RECONNECT_BASE_MS;
  lastLoggedError = '';
  initRPC();
}

module.exports = {
  initRPC,
  updatePresence,
  clearPresence,
  setEnabled,
  getEnabled,
  getConnected,
  destroyRPC,
  reconnectRPC,
};
