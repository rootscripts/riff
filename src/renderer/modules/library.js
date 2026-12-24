
'use strict';

var backfillAddedAt = window.backfillAddedAt || function(tracks) { return tracks; };
window.backfillAddedAt = backfillAddedAt;
var sortTracks = window.sortTracks || function(tracks) { return tracks; };
window.sortTracks = sortTracks;
var enableTrackSort = window.enableTrackSort || function() {};
window.enableTrackSort = enableTrackSort;

function renderPlaylistDetailView(pl) {
  if (typeof openPlaylistDetail === 'function') {
    openPlaylistDetail(pl && pl.id ? pl.id : pl);
  }
}
window.renderPlaylistDetailView = renderPlaylistDetailView;

var HomeCache = {
  store: {},
  _writeTimer: 0,
  _dirty: false,
  async init() {
    try {
      if (window.electronAPI && window.electronAPI.readCacheFile) {
        const disk = await window.electronAPI.readCacheFile();
        if (disk && typeof disk === 'object') this.store = disk;
      }
    } catch (_) {}
  },
  get(key, maxAgeMs = 12 * 3600 * 1000) {
    const item = this.store[key];
    if (!item || !item.ts || !item.data) return null;
    if (Date.now() - item.ts > maxAgeMs) return null;
    return item.data;
  },
  flush() {
    if (this._writeTimer) {
      clearTimeout(this._writeTimer);
      this._writeTimer = 0;
    }
    if (!this._dirty) return;
    this._dirty = false;
    try {
      if (window.electronAPI && window.electronAPI.writeCacheFile) {
        window.electronAPI.writeCacheFile(this.store);
      }
    } catch (_) {}
  },
  set(key, data) {
    if (key === 'daily_mixes') {
      const valid = data && Array.isArray(data.mixes) && data.mixes.some(m => m && Array.isArray(m.tracks) && m.tracks.length > 0);
      if (!valid) {
        if (this.store && key in this.store) {
          delete this.store[key];
          this._dirty = true;
          if (this._writeTimer) clearTimeout(this._writeTimer);
          this._writeTimer = setTimeout(() => {
            this._writeTimer = 0;
            this.flush();
          }, 800);
        }
        return;
      }
    }
    this.store[key] = { ts: Date.now(), data };
    this._dirty = true;
    if (this._writeTimer) clearTimeout(this._writeTimer);
    this._writeTimer = setTimeout(() => {
      this._writeTimer = 0;
      this.flush();
    }, 800);
  }
};
window.addEventListener('beforeunload', () => HomeCache.flush());
window.addEventListener('pagehide', () => HomeCache.flush());
window.HomeCache = HomeCache;


  function migrateAddedAt() {
    if (!state) return;
    if (!Array.isArray(state.favorites)) state.favorites = [];
    if (!Array.isArray(state.playlists)) state.playlists = [];
    let favChanged = false;
    if (state.favorites.some(f => !f || typeof f !== 'object')) {
      state.favorites = state.favorites.filter(f => f && typeof f === 'object');
      favChanged = true;
    }
    for (const f of state.favorites) {
      if (repairTikTokTrack(f)) favChanged = true;
    }
    const favorites = backfillAddedAt(state.favorites, true);
    if (favChanged || favorites !== state.favorites) {
      state.favorites = favorites;
      if (typeof window.invalidateFavoritesIndex === 'function') window.invalidateFavoritesIndex();
      localStorage.setItem('devsize_favorites', JSON.stringify(state.favorites));
    }
    let playlistsChanged = false;
    for (const pl of state.playlists) {
      if (!pl || !Array.isArray(pl.tracks)) continue;
      if (pl.tracks.some(pt => !pt || typeof pt !== 'object')) {
        pl.tracks = pl.tracks.filter(pt => pt && typeof pt === 'object');
        playlistsChanged = true;
      }
      for (const pt of pl.tracks) {
        if (repairTikTokTrack(pt)) playlistsChanged = true;
      }
      const tracks = backfillAddedAt(pl.tracks, false);
      if (tracks !== pl.tracks) {
        pl.tracks = tracks;
        playlistsChanged = true;
      }
    }
    if (playlistsChanged) localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists));
  }

  migrateAddedAt();

  if (typeof applyFont === 'function' && typeof state !== 'undefined' && state) applyFont(state.riffFont);

  var cachedTrackIds = new Set();
  var cachedTrackMetaKeys = new Set();
  var cachedTrackMetaToId = new Map();
  window.cachedTrackIds = cachedTrackIds;

  function normalizeCacheMetaKey(artist, title) {
    const a = String(artist || '').trim().toLowerCase();
    const t = String(title || '').trim().toLowerCase();
    return (a && t) ? `${a}\u0000${t}` : '';
  }

  function addTrackMetaToCacheSets(t) {
    if (!t) return;
    const cleanFn = typeof cleanTrackId === 'function' ? cleanTrackId : (s) => String(s || '').replace(/[^a-zA-Z0-9_-]/g, '_');
    const cids = [t.cleanId, t.id, t.resolvedId, t._cachedId, t.resolvedYtId, t._sourceMeta && t._sourceMeta.id].filter(Boolean);
    const primaryClean = t.cleanId || (cids[0] ? cleanFn(cids[0]) : '');
    for (const raw of cids) {
      cachedTrackIds.add(String(raw));
      const c = cleanFn(raw);
      if (c) cachedTrackIds.add(c);
    }
    const mk = normalizeCacheMetaKey(t.artist, t.title);
    if (mk) {
      cachedTrackMetaKeys.add(mk);
      if (primaryClean) cachedTrackMetaToId.set(mk, primaryClean);
    }
  }

  function syncFavoritesCachedFlags() {
    if (!state || !Array.isArray(state.favorites)) return;
    for (const fav of state.favorites) {
      if (!fav) continue;
      if (isTrackLocallyCached(fav)) {
        fav.isCached = true;
        if (!fav._cachedId) {
          const mk = normalizeCacheMetaKey(fav.artist, fav.title);
          if (mk && cachedTrackMetaToId.has(mk)) fav._cachedId = cachedTrackMetaToId.get(mk);
        }
      }
    }
  }

  function queueFavoriteDiskCache(track) {
    if (!track || track.platform === 'local') return;
    if (typeof isStaticTikTokTrack === 'function' && isStaticTikTokTrack(track)) return;
    const port = (state && state.serverPort) || 38472;
    const isCur = state && state.currentTrack && typeof isSameTrack === 'function' && isSameTrack(state.currentTrack, track);
    const rawStreamUrl = (track._lastRawStreamUrl || track._preloadedRawStreamUrl || (isCur && state.currentTrack._lastRawStreamUrl) || '');
    const quality = localStorage.getItem('riff_audio_quality') || 'medium';
    fetch(`http://127.0.0.1:${port}/api/cache-track`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: track.id || '',
        resolvedId: track.resolvedYtId || (track._sourceMeta && track._sourceMeta.id) || '',
        url: track.url || '',
        platform: track.platform || (state && state.platform) || 'ytmusic',
        title: track.title || '',
        artist: track.artist || '',
        duration: Number(track.duration) || 0,
        thumbnail: track.thumbnail || track.cover || '',
        sourceMeta: track._sourceMeta || null,
        rawStreamUrl: String(rawStreamUrl || ''),
        quality,
        shouldCache: true,
        isFavorite: true,
        resolveIfMissing: true
      })
    }).then((r) => (r && r.ok ? r.json() : null)).then((d) => {
      if (d && d.success && d.id) {
        if (d.cached) {
          track.isCached = true;
          track._cachedId = d.id;
          addTrackMetaToCacheSets({ ...track, cleanId: d.id });
        } else if (d.queued) {
          setTimeout(() => { if (typeof refreshCachedTrackIds === 'function') refreshCachedTrackIds(); }, 4500);
        }
      }
    }).catch(() => {});
  }
  window.queueFavoriteDiskCache = queueFavoriteDiskCache;

  async function refreshCachedTrackIds() {
    try {
      const port = (state && state.serverPort) || 38472;
      const res = await fetch(`http://127.0.0.1:${port}/api/offline-library`);
      const data = await res.json();
      if (data && data.success && Array.isArray(data.tracks)) {
        for (const t of data.tracks) {
          addTrackMetaToCacheSets(t);
        }
        syncFavoritesCachedFlags();
      }
    } catch (_) {}
  }
  window.refreshCachedTrackIds = refreshCachedTrackIds;

  function isTrackLocallyCached(t) {
    if (!t) return false;
    if (t.isCached || (typeof isStaticTikTokTrack === 'function' && isStaticTikTokTrack(t))) return true;
    const cleanFn = typeof cleanTrackId === 'function' ? cleanTrackId : (s) => String(s || '').replace(/[^a-zA-Z0-9_-]/g, '_');
    const candidates = [t._cachedId, t.resolvedYtId, t.id, t._sourceMeta && t._sourceMeta.id].filter(Boolean);
    for (const raw of candidates) {
      if (cachedTrackIds.has(String(raw))) return true;
      const cid = cleanFn(raw);
      if (cid && cachedTrackIds.has(cid)) return true;
    }
    const mk = normalizeCacheMetaKey(t.artist, t.title);
    if (mk && cachedTrackMetaKeys.has(mk)) return true;
    return false;
  }
  window.isTrackLocallyCached = isTrackLocallyCached;


(async () => {
  if (window.electronAPI && window.electronAPI.getServerPort) {
    try {
      state.serverPort = await window.electronAPI.getServerPort();
      refreshCachedTrackIds();
    } catch (e) {
      console.warn('Failed to get server port:', e);
    }
  } else {
    refreshCachedTrackIds();
  }
})();

  const rpcEnabled = (() => {
    try {
      const v = localStorage.getItem('riff_discord_rpc') ?? localStorage.getItem('devsize_discord_rpc');
      if (v === null || v === undefined) return true;
      try { return JSON.parse(v) !== false; } catch (_) { return v !== '0' && v !== 'false'; }
    } catch (_) {
      return true;
    }
  })();
  state.discordRpcEnabled = rpcEnabled;
  if (typeof window.syncDiscordRpcUI === 'function') window.syncDiscordRpcUI();
  if (window.electronAPI && window.electronAPI.discordRpcSetEnabled) {
    window.electronAPI.discordRpcSetEnabled(rpcEnabled);
  }

  function decodeXmlEntities(str) {
    if (!str || typeof str !== 'string') return '';
    return str
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n, 10)))
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  }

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

  function parseAppleMusicFile(content, filename = '') {
    if (!content || typeof content !== 'string') return { likes: [], playlists: [] };
    const text = content.replace(/^\ufeff/, '').trim();
    const cleanFileName = filename ? filename.replace(/\.[^/.]+$/, '').trim() : 'Apple Music Playlist';

    
    if (/<plist|<\?xml|<!DOCTYPE\s+plist|<key>Tracks<\/key>/i.test(text)) {
      const tracksMap = new Map();
      const trackRegex = /<dict>[\s\S]*?<key>Track ID<\/key>\s*<integer>(\d+)<\/integer>([\s\S]*?)<\/dict>/gi;
      let match;
      while ((match = trackRegex.exec(text)) !== null) {
        const id = match[1];
        const inner = match[2];
        const nameM = inner.match(/<key>Name<\/key>\s*<string>([\s\S]*?)<\/string>/i);
        const artistM = inner.match(/<key>Artist<\/key>\s*<string>([\s\S]*?)<\/string>/i);
        const albumM = inner.match(/<key>Album<\/key>\s*<string>([\s\S]*?)<\/string>/i);
        const timeM = inner.match(/<key>Total Time<\/key>\s*<integer>(\d+)<\/integer>/i);
        const title = nameM ? decodeXmlEntities(nameM[1]).trim() : '';
        const artist = artistM ? decodeXmlEntities(artistM[1]).trim() : '';
        const album = albumM ? decodeXmlEntities(albumM[1]).trim() : '';
        const duration = timeM ? Math.round(parseInt(timeM[1], 10) / 1000) : undefined;
        if (title) {
          tracksMap.set(id, { title, artist: artist || 'Unknown Artist', album, duration });
        }
      }

      const playlists = [];
      const plSection = text.match(/<key>Playlists<\/key>\s*<array>([\s\S]*?)<\/array>\s*<\/dict>\s*<\/plist>/i) ||
                        text.match(/<key>Playlists<\/key>\s*<array>([\s\S]*?)<\/array>/i);
      if (plSection) {
        const plRegex = /<dict>[\s\S]*?<key>Name<\/key>\s*<string>([\s\S]*?)<\/string>[\s\S]*?<key>Playlist Items<\/key>\s*<array>([\s\S]*?)<\/array>[\s\S]*?<\/dict>/gi;
        let plMatch;
        while ((plMatch = plRegex.exec(plSection[1])) !== null) {
          const plName = decodeXmlEntities(plMatch[1]).trim();
          if (/^(Library|Music|Downloaded)$/i.test(plName)) continue;
          const itemsInner = plMatch[2];
          const plTracks = [];
          const itemRegex = /<key>Track ID<\/key>\s*<integer>(\d+)<\/integer>/gi;
          let itMatch;
          while ((itMatch = itemRegex.exec(itemsInner)) !== null) {
            const tr = tracksMap.get(itMatch[1]);
            if (tr) plTracks.push({ ...tr });
          }
          if (plTracks.length > 0) {
            playlists.push({ name: plName, tracks: plTracks });
          }
        }
      }

      if (playlists.length > 0) {
        return { likes: [], playlists };
      }
      const allTracks = Array.from(tracksMap.values());
      return { likes: allTracks, playlists: allTracks.length > 0 ? [{ name: cleanFileName, tracks: allTracks }] : [] };
    }

    
    if (text.startsWith('#EXTM3U') || text.includes('#EXTINF:') || /\.m3u8?$/i.test(filename)) {
      const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      const tracks = [];
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.startsWith('#EXTINF:')) {
          const commaIdx = line.indexOf(',');
          let duration = undefined;
          let trackStr = '';
          if (commaIdx !== -1) {
            const durPart = line.slice(8, commaIdx).trim();
            const durNum = parseInt(durPart, 10);
            if (!isNaN(durNum) && durNum > 0) duration = durNum;
            trackStr = line.slice(commaIdx + 1).trim();
          } else {
            trackStr = line.slice(8).trim();
          }
          let title = trackStr;
          let artist = 'Unknown Artist';
          let album = '';
          if (trackStr.includes(' - ')) {
            const dash = trackStr.indexOf(' - ');
            artist = trackStr.slice(0, dash).trim();
            title = trackStr.slice(dash + 3).trim();
          }
          if (title) {
            tracks.push({ title, artist, album, duration });
          }
        }
      }
      return { likes: tracks, playlists: tracks.length > 0 ? [{ name: cleanFileName, tracks }] : [] };
    }

    
    if (text.includes('\t') || filename.toLowerCase().endsWith('.txt')) {
      const lines = text.split(/\r?\n/).filter(l => l.trim());
      if (lines.length > 1 && lines[0].includes('\t')) {
        const headers = lines[0].split('\t').map(h => h.trim().toLowerCase().replace(/^["']|["']$/g, ''));
        const nameIdx = headers.findIndex(h => /^(name|title|track\s*name|song(\s*name)?)$/i.test(h));
        const artistIdx = headers.findIndex(h => /^(artist(\s*name)?|artist\(s\)|creator|uploader)$/i.test(h));
        const albumIdx = headers.findIndex(h => /^(album(\s*name)?|collection(\s*name)?)$/i.test(h));
        const timeIdx = headers.findIndex(h => /^(time|duration|length)$/i.test(h));

        if (nameIdx !== -1) {
          const tracks = [];
          for (let i = 1; i < lines.length; i++) {
            const cols = lines[i].split('\t').map(c => c.trim().replace(/^["']|["']$/g, ''));
            const title = cols[nameIdx] || '';
            const artist = (artistIdx !== -1 ? cols[artistIdx] : '') || 'Unknown Artist';
            const album = albumIdx !== -1 ? (cols[albumIdx] || '') : '';
            const duration = timeIdx !== -1 ? parseAppleDuration(cols[timeIdx]) : undefined;
            if (title) {
              tracks.push({ title, artist, album, duration });
            }
          }
          if (tracks.length > 0) {
            return { likes: tracks, playlists: [{ name: cleanFileName, tracks }] };
          }
        }
      }
    }

    
    if (text.startsWith('{') || text.startsWith('[')) {
      try {
        const json = JSON.parse(text);
        const likes = [];
        const playlistsMap = new Map();

        function walk(node, currentPl = '') {
          if (!node || typeof node !== 'object') return;
          if (Array.isArray(node)) {
            for (const it of node) walk(it, currentPl);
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

          const title = String(node.title || node.name || node.trackName || node['track description'] || node.song || node['track name'] || node['song name'] || '').trim();
          const artist = String(node.artistName || node.artist || node.artist_name || node['artist name'] || node['track artist'] || '').trim();
          const album = String(node.albumName || node.album || node.collectionName || node['container description'] || '').trim();
          const durRaw = node.durationInMillis || node.duration || node.duration_ms || node.time || node.trackDuration;
          const duration = parseAppleDuration(durRaw);

          if (title) {
            const track = { title, artist: artist || 'Unknown Artist', album, duration };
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
        for (const [name, tracks] of playlistsMap.entries()) {
          playlists.push({ name, tracks });
        }
        if (playlists.length === 0 && likes.length > 0) {
          playlists.push({ name: cleanFileName, tracks: likes });
        }
        return { likes, playlists };
      } catch (_) {}
    }

    
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length > 0) {
      const delim = lines[0].includes('\t') ? '\t' : (lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',');
      function splitCsvRow(row) {
        const res = [];
        let cur = '';
        let inQuotes = false;
        for (let i = 0; i < row.length; i++) {
          const c = row[i];
          if (c === '"') {
            if (inQuotes && row[i + 1] === '"') { cur += '"'; i++; }
            else inQuotes = !inQuotes;
          } else if (c === delim && !inQuotes) {
            res.push(cur.trim().replace(/^["']|["']$/g, ''));
            cur = '';
          } else cur += c;
        }
        res.push(cur.trim().replace(/^["']|["']$/g, ''));
        return res;
      }
      const headers = splitCsvRow(lines[0]).map(h => h.toLowerCase().replace(/['"]/g, '').trim());
      const titleCol = headers.find(h => /^(title|name|track\s*name|song(\s*name)?|track\s*description)$/i.test(h)) || headers.find(h => /(title|song|track)/i.test(h));
      const artistCol = headers.find(h => /^(artist(\s*name)?|artist\(s\)|creator|uploader)$/i.test(h)) || headers.find(h => /artist/i.test(h));
      const albumCol = headers.find(h => /^(album(\s*name)?|collection(\s*name)?|container(\s*description)?)$/i.test(h)) || headers.find(h => /album/i.test(h));
      const durCol = headers.find(h => /(duration|time|length)/i.test(h));
      const plCol = headers.find(h => /(playlist(\s*name)?|container(\s*description|\s*name)?)/i.test(h));

      if (titleCol) {
        const likes = [];
        const playlistsMap = new Map();
        for (let i = 1; i < lines.length; i++) {
          const cols = splitCsvRow(lines[i]);
          const row = {};
          for (let j = 0; j < headers.length; j++) row[headers[j]] = cols[j] || '';
          const title = (row[titleCol] || '').trim();
          const artist = (artistCol ? row[artistCol] : '') || 'Unknown Artist';
          const album = albumCol ? (row[albumCol] || '').trim() : '';
          const duration = durCol ? parseAppleDuration(row[durCol]) : undefined;
          const pl = plCol ? (row[plCol] || '').trim() : '';
          if (!title) continue;
          const track = { title, artist: artist.trim(), album, duration };
          if (pl) {
            if (!playlistsMap.has(pl)) playlistsMap.set(pl, []);
            playlistsMap.get(pl).push(track);
          } else {
            likes.push(track);
          }
        }
        const playlists = [];
        for (const [name, tracks] of playlistsMap.entries()) playlists.push({ name, tracks });
        if (playlists.length === 0 && likes.length > 0) {
          playlists.push({ name: cleanFileName, tracks: likes });
        }
        return { likes, playlists };
      }
    }

    return { likes: [], playlists: [] };
  }

  window.parseAppleMusicFile = parseAppleMusicFile;
  window.parseAppleExport = parseAppleMusicFile;
  window.parseAppleExportFile = parseAppleMusicFile;
  window.parseAppleExportCSV = (t) => parseAppleMusicFile(t, 'export.csv');
  window.parseAppleExportJSON = (j) => parseAppleMusicFile(typeof j === 'string' ? j : JSON.stringify(j), 'export.json');

  function setupAppleMusicFileImport() {
    const appleFileInput = document.getElementById('apple-file-input');
    if (appleFileInput) {
      appleFileInput.setAttribute('accept', '.csv,.json,.txt,.xml,.plist,.m3u,.m3u8,text/csv,application/json,text/plain,text/xml,application/xml');
    }
  }
  setupAppleMusicFileImport();
  document.addEventListener('DOMContentLoaded', setupAppleMusicFileImport);

  document.addEventListener('change', async (e) => {
    if (e.target && e.target.id === 'apple-file-input') {
      e.stopImmediatePropagation();
      const files = Array.from(e.target.files || []);
      if (!files.length) return;
      const parsedAppleExport = { likes: [], playlists: [] };
      const names = [];
      for (const file of files) {
        names.push(file.name);
        try {
          const text = await file.text();
          const res = parseAppleMusicFile(text, file.name);
          if (res.likes) parsedAppleExport.likes.push(...res.likes);
          if (res.playlists) parsedAppleExport.playlists.push(...res.playlists);
        } catch (err) {
          console.warn('Failed to parse Apple file:', file.name, err);
        }
      }
      window.parsedAppleExport = parsedAppleExport;

      const appleFileInfo = document.getElementById('apple-file-info');
      if (appleFileInfo) appleFileInfo.textContent = names.join(', ');

      const appleChkContainer = document.getElementById('apple-chk-container');
      const appleChkLikes = document.getElementById('apple-chk-likes');
      const appleChkPlaylists = document.getElementById('apple-chk-playlists');
      const appleFileSummary = document.getElementById('apple-file-summary');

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
    }
  }, true);


  function openTrackRenameDialog() {
    const target = state.renamingTrack || state.currentTrack;
    const currentTitle = target?.title || '';
    const currentArtist = target?.artist || '';
    const currentAlbum = target?.album || '';
    const currentUrl = target?.url || '';

    if (el.inputRenameTitle) el.inputRenameTitle.value = currentTitle;
    if (el.inputRenameArtist) el.inputRenameArtist.value = currentArtist;
    const albumInput = el.inputRenameAlbum || document.getElementById('rename-track-album');
    const urlInput = el.inputRenameUrl || document.getElementById('rename-track-url');
    if (albumInput) albumInput.value = currentAlbum;
    if (urlInput) urlInput.value = currentUrl;
    if (el.renameTrackModal) openModal(el.renameTrackModal);
    if (el.inputRenameTitle) el.inputRenameTitle.focus();
  }

  if (el.btnEditCurrentTrack) el.btnEditCurrentTrack.addEventListener('click', openTrackRenameDialog);
  if (el.btnCancelRenameTrack) el.btnCancelRenameTrack.addEventListener('click', () => {
    state.renamingTrack = null;
    closeModal(el.renameTrackModal);
  });

  if (el.btnConfirmRenameTrack) {
    el.btnConfirmRenameTrack.addEventListener('click', () => {
      const newTitle = el.inputRenameTitle ? el.inputRenameTitle.value.trim() || 'Untitled track' : 'Untitled track';
      const newArtist = el.inputRenameArtist ? el.inputRenameArtist.value.trim() || 'Unknown artist' : 'Unknown artist';
      const newAlbum = document.getElementById('rename-track-album')?.value.trim() || '';
      const newUrl = document.getElementById('rename-track-url')?.value.trim() || '';

      const targetTrack = state.renamingTrack || state.currentTrack;
      const prevUrl = targetTrack?.url || '';
      const urlChanged = Boolean(targetTrack && newUrl !== prevUrl);

      const ytMatch = newUrl.match(/(?:[?&]v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
      const ytId = ytMatch ? ytMatch[1] : null;

      const origCanonicalId = targetTrack ? getTrackCanonicalId(targetTrack) : '';
      if (origCanonicalId) {
        saveTrackRename(origCanonicalId, newTitle, newArtist, newAlbum, newUrl);
      }

      const applyUpdatesToTrack = (t) => {
        if (!t) return;
        t.title = newTitle;
        t.artist = newArtist;
        t.album = newAlbum;
        t.url = newUrl;
        if (urlChanged) {
          delete t._preloadedStreamUrl;
          delete t.resolvedYtId;
        }
        if (ytId) {
          t.id = ytId;
          t.resolvedYtId = ytId;
        }
      };

      if (targetTrack) {
        applyUpdatesToTrack(targetTrack);
        const newCanonicalId = getTrackCanonicalId(targetTrack);
        if (newCanonicalId && newCanonicalId !== origCanonicalId) {
          saveTrackRename(newCanonicalId, newTitle, newArtist, newAlbum, newUrl);
        }
      }

      const isCurrentPlayingTarget = state.currentTrack && targetTrack && (
        state.currentTrack === targetTrack ||
        isSameTrack(state.currentTrack, targetTrack) ||
        (origCanonicalId && getTrackCanonicalId(state.currentTrack) === origCanonicalId)
      );

      if (state.currentTrack && isCurrentPlayingTarget) {
        applyUpdatesToTrack(state.currentTrack);
        updateNowPlayingUI(state.currentTrack);
      }

      const updateArr = (arr) => {
        let updated = false;
        if (!Array.isArray(arr)) return false;
        arr.forEach(t => {
          if (!t) return;
          const matchTarget = (targetTrack?.id && t.id === targetTrack.id) ||
                              (origCanonicalId && getTrackCanonicalId(t) === origCanonicalId) ||
                              (targetTrack && isSameTrack(t, targetTrack));
          if (matchTarget) {
            applyUpdatesToTrack(t);
            updated = true;
          }
        });
        return updated;
      };

      if (updateArr(state.history)) localStorage.setItem('devsize_history', JSON.stringify(state.history));
      if (updateArr(state.favorites)) localStorage.setItem('devsize_favorites', JSON.stringify(state.favorites));
      if (updateArr(state.queue)) renderQueueView();

      if (Array.isArray(state.playlists)) {
        let plChanged = false;
        state.playlists.forEach(pl => {
          if (Array.isArray(pl.tracks) && updateArr(pl.tracks)) plChanged = true;
        });
        if (plChanged) localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists));
      }

      if (isCurrentPlayingTarget) {
        if (urlChanged) {
          playTrack(state.currentTrack);
        }
      }

      if (state.currentView === 'favorites' && typeof renderFavoritesView === 'function') renderFavoritesView();
      if (state.currentView === 'playlist-detail' && typeof renderPlaylistDetailView === 'function' && state.selectedPlaylist) renderPlaylistDetailView(state.selectedPlaylist);
      if (state.currentView === 'history' && typeof renderHistoryView === 'function') renderHistoryView();

      sendStateToServer();
      sendDiscordRpcUpdate(state.currentTrack, state.isPlaying);
      updateMediaSession();

      if (el.renameTrackModal) closeModal(el.renameTrackModal);
      state.renamingTrack = null;
    });
  }


  function getTrackCanonicalId(track) {
    if (!track) return '';
    if (isStaticTikTokTrack(track)) {
      let tid = track.id;
      if (!tid || !String(tid).startsWith('tt_')) {
        const m = String(track.url || '').match(/[?&]id=(tt_[^&]+)/) || String(track._preloadedStreamUrl || '').match(/[?&]id=(tt_[^&]+)/);
        if (m && m[1]) tid = decodeURIComponent(m[1]);
      }
      return `tiktok:${tid || 'unknown'}`;
    }
    const platform = track.platform || state.platform || 'yt';
    if (track.id) return `${platform}:${track.id}`;
    if (track.url || track.videoId) return `${platform}:${track.url || track.videoId}`;
    const t = (track.title || '').trim().toLowerCase();
    const a = (track.artist || '').trim().toLowerCase();
    const d = Math.round(Number(track.duration) || 0);
    return `${platform}:${t}|${a}|${d}`;
  }

  function isSameTrack(a, b) {
    if (!a || !b) return false;
    return getTrackCanonicalId(a) === getTrackCanonicalId(b);
  }

  function getNormalizedFavTrackKey(track) {
    if (!track) return '';
    const title = String(track.title || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const artist = String(track.artist || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!title || !artist) return '';
    return `${title}::${artist}`;
  }

  function isSameFavoriteTrack(a, b) {
    if (!a || !b) return false;
    if (isSameTrack(a, b)) return true;
    if (a.id && b.id && String(a.id) === String(b.id)) return true;
    const ka = getNormalizedFavTrackKey(a);
    const kb = getNormalizedFavTrackKey(b);
    return Boolean(ka && kb && ka === kb);
  }

  function getTrackTrims() { return safeJson('riff_track_trims', {}); }
  function getTrackTrim(track) {
    if (!track) return null;
    const cid = getTrackCanonicalId(track);
    return cid ? (getTrackTrims()[cid] || null) : null;
  }
  function saveTrackTrim(track, startSec, endSec, totalDur) {
    if (!track) return;
    const cid = getTrackCanonicalId(track);
    if (!cid) return;
    const all = getTrackTrims();
    if (startSec <= 0.15 && (!endSec || endSec >= totalDur - 0.25)) {
      delete all[cid];
    } else {
      all[cid] = { start: Math.round(startSec * 10) / 10, end: Math.round(endSec * 10) / 10, updatedAt: Date.now() };
    }
    try { localStorage.setItem('riff_track_trims', JSON.stringify(all)); } catch (_) {}
  }

  function getTrackArt(t) {
    try {
      return JSON.parse(localStorage.getItem('riff_track_art') || '{}')[getTrackCanonicalId(t)] || {};
    } catch (e) {
      return {};
    }
  }

  function setTrackArt(t, patch) {
    let all = {};
    try {
      all = JSON.parse(localStorage.getItem('riff_track_art') || '{}');
    } catch (e) {}
    const id = getTrackCanonicalId(t);
    if (!id) return;
    const cur = { ...(all[id] || {}), ...patch };
    for (const k in cur) if (cur[k] === undefined || cur[k] === null || cur[k] === '') delete cur[k];
    if (Object.keys(cur).length) all[id] = cur; else delete all[id];
    localStorage.setItem('riff_track_art', JSON.stringify(all));
  }

  function getTrackRenames() { return safeJson('riff_track_renames', {}); }
  function saveTrackRename(canonicalId, title, artist, album, url) {
    if (!canonicalId) return;
    const all = getTrackRenames();
    const prev = all[canonicalId] || {};
    const entry = { ...prev, updatedAt: Date.now() };
    if (title !== undefined) entry.title = title;
    if (artist !== undefined) entry.artist = artist;
    if (album !== undefined) entry.album = album;
    if (url !== undefined) entry.url = url;
    all[canonicalId] = entry;
    try { localStorage.setItem('riff_track_renames', JSON.stringify(all)); } catch (_) {}
  }
  function applyTrackRenames(t) {
    if (!t) return t;
    const cid = getTrackCanonicalId(t);
    const r = getTrackRenames()[cid];
    if (r) {
      if (r.title) t.title = r.title;
      if (r.artist) t.artist = r.artist;
      if (r.album !== undefined && r.album !== null && r.album !== '') t.album = r.album;
      if (r.url !== undefined && r.url !== null && r.url !== '') t.url = r.url;
    }
    return t;
  }
  function buildRiffShareUrl(track, directStream = '', resolvedUrl = '', maxLen = 0) {
    if (!track) return 'https://riff.hs.vc/share/';
    applyTrackRenames(track);
    const isHttpUrl = (u) => typeof u === 'string' && (u.startsWith('http://') || u.startsWith('https://')) && !u.includes('127.0.0.1');
    const title = track.title || 'Untitled';
    const artist = track.artist || '';
    const fallbackYt = (track.id && track.platform !== 'soundcloud' && track.platform !== 'local') ? ('https://www.youtube.com/watch?v=' + track.id) : '';
    const trackUrl = resolvedUrl || (isHttpUrl(track.url) ? track.url : fallbackYt);
    const customArt = typeof getTrackArt === 'function' ? getTrackArt(track) : null;
    const rawThumb = (customArt && isHttpUrl(customArt.cover))
      ? customArt.cover
      : (track.thumbnail || track.cover || (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(track) : '') || '');
    const params = new URLSearchParams();
    params.set('t', 'music');
    if (title) params.set('n', title);
    if (artist) params.set('a', artist);
    if (isHttpUrl(trackUrl)) params.set('url', trackUrl);
    if (directStream && isHttpUrl(directStream) && !directStream.includes('.m3u8')) params.set('stream', directStream);
    if (isHttpUrl(rawThumb)) params.set('img', rawThumb);
    if (track.duration) params.set('dur', String(Math.round(Number(track.duration))));
    let full = 'https://riff.hs.vc/share/?' + params.toString();
    if (maxLen > 0 && full.length > maxLen) {
      params.delete('stream');
      full = 'https://riff.hs.vc/share/?' + params.toString();
    }
    if (maxLen > 0 && full.length > maxLen) {
      params.delete('img');
      full = 'https://riff.hs.vc/share/?' + params.toString();
    }
    return maxLen > 0 ? full.slice(0, maxLen) : full;
  }

  var crossfadeTriggered = false;
  var crossfadeFadeInPending = false;
  var currentAlbumPlayRunId = 0;

  function pushPlayHistory(track) {
    if (!track) return;
    const h = state.playHistory || (state.playHistory = []);
    if (h.length && h[h.length - 1].id === track.id) return;
    h.push(track);
    if (h.length > 100) h.shift();
  }
  var navigatingBack = false;


  function getMixFeedback() {
    const defaultVal = { likedArtists: [], dislikedArtists: [], likedTracks: [], dislikedTracks: [], ratingsByMix: {} };
    try {
      const raw = localStorage.getItem('riff_mix_feedback');
      const val = raw ? JSON.parse(raw) : defaultVal;
      if (!val || typeof val !== 'object') return defaultVal;
      if (!Array.isArray(val.likedArtists)) val.likedArtists = [];
      if (!Array.isArray(val.dislikedArtists)) val.dislikedArtists = [];
      if (!Array.isArray(val.likedTracks)) val.likedTracks = [];
      if (!Array.isArray(val.dislikedTracks)) val.dislikedTracks = [];
      if (!val.ratingsByMix || typeof val.ratingsByMix !== 'object') val.ratingsByMix = {};
      return val;
    } catch (_) {
      return defaultVal;
    }
  }
  window.getMixFeedback = getMixFeedback;

  function saveMixFeedback(data) {
    try {
      localStorage.setItem('riff_mix_feedback', JSON.stringify(data || {}));
    } catch (_) {}
  }
  window.saveMixFeedback = saveMixFeedback;

    function syncDailyMixRatingButtons(rating) {
    const bLike = document.getElementById('btn-dm-like');
    const bDislike = document.getElementById('btn-dm-dislike');
    if (bLike) {
      bLike.classList.toggle('active', rating === 'like');
      const svg = bLike.querySelector('svg');
      if (svg) svg.setAttribute('fill', rating === 'like' ? 'currentColor' : 'none');
    }
    if (bDislike) {
      bDislike.classList.toggle('active', rating === 'dislike');
      const svg = bDislike.querySelector('svg');
      if (svg) svg.setAttribute('fill', rating === 'dislike' ? 'currentColor' : 'none');
    }
  }
  window.syncDailyMixRatingButtons = syncDailyMixRatingButtons;

  async function handleDailyMixRating(isLike) {
    if (mixFeedbackBusy) return;
    const album = currentAlbumForFeedback || state.currentAlbum;
    if (!album || !album.id) return;
    mixFeedbackBusy = true;

    try {
      const bLike = document.getElementById('btn-dm-like');
      const bDislike = document.getElementById('btn-dm-dislike');
      const mixFeedbackEl = document.getElementById('daily-mix-feedback');

      const feedback = getMixFeedback();
      if (!feedback.ratingsByMix) feedback.ratingsByMix = {};
      const currentRating = (feedback.ratingsByMix && album.id) ? feedback.ratingsByMix[album.id] : null;

      const tracks = album.tracks || album._tracks || [];
      const artists = new Set();
      if (album.artist && album.artist !== 'Daily Mix') {
        album.artist.split(',').forEach(a => { const tr = a.trim(); if (tr) artists.add(tr); });
      }
      const keyFn = typeof getTrackNormalizedKey === 'function'
        ? getTrackNormalizedKey
        : (art, tit) => String(art || '').toLowerCase().trim() + '::' + String(tit || '').toLowerCase().trim();

      const trackObjs = [];
      tracks.forEach(t => {
        if (!t) return;
        if (t.artist) { const tr = t.artist.trim(); if (tr) artists.add(tr); }
        trackObjs.push({
          id: t.id || '',
          title: t.title || '',
          artist: t.artist || '',
          key: (t.artist && t.title) ? keyFn(t.artist, t.title) : (t.id || '')
        });
      });

      if ((isLike && currentRating === 'like') || (!isLike && currentRating === 'dislike')) {
        delete feedback.ratingsByMix[album.id];
        feedback.likedTracks = feedback.likedTracks.filter(lt => !trackObjs.some(to => (to.id && lt.id === to.id) || (to.key && lt.key === to.key)));
        feedback.dislikedTracks = feedback.dislikedTracks.filter(dt => !trackObjs.some(to => (to.id && dt.id === to.id) || (to.key && dt.key === to.key)));
        feedback.likedArtists = feedback.likedArtists.filter(a => !artists.has(a));
        feedback.dislikedArtists = feedback.dislikedArtists.filter(a => !artists.has(a));
        saveMixFeedback(feedback);
        syncDailyMixRatingButtons(null);
        return;
      }

      if (currentRating) {
        if (isLike) {
          feedback.dislikedTracks = feedback.dislikedTracks.filter(dt => !trackObjs.some(to => (to.id && dt.id === to.id) || (to.key && dt.key === to.key)));
          feedback.dislikedArtists = feedback.dislikedArtists.filter(a => !artists.has(a));
        } else {
          feedback.likedTracks = feedback.likedTracks.filter(lt => !trackObjs.some(to => (to.id && lt.id === to.id) || (to.key && lt.key === to.key)));
          feedback.likedArtists = feedback.likedArtists.filter(a => !artists.has(a));
        }
      }

      feedback.ratingsByMix[album.id] = isLike ? 'like' : 'dislike';

      trackObjs.forEach(trackObj => {
        if (isLike) {
          if (!feedback.likedTracks.some(lt => (lt.id && lt.id === trackObj.id) || (lt.key && lt.key === trackObj.key))) {
            feedback.likedTracks.push(trackObj);
          }
          feedback.dislikedTracks = feedback.dislikedTracks.filter(dt => (dt.id && dt.id !== trackObj.id) && (!dt.key || dt.key !== trackObj.key));
        } else {
          if (!feedback.dislikedTracks.some(dt => (dt.id && dt.id === trackObj.id) || (dt.key && dt.key === trackObj.key))) {
            feedback.dislikedTracks.push(trackObj);
          }
          feedback.likedTracks = feedback.likedTracks.filter(lt => (lt.id && lt.id !== trackObj.id) && (!lt.key || lt.key !== trackObj.key));
        }
      });

      artists.forEach(a => {
        if (isLike) {
          if (!feedback.likedArtists.includes(a)) feedback.likedArtists.push(a);
          feedback.dislikedArtists = feedback.dislikedArtists.filter(x => x !== a);
        } else {
          if (!feedback.dislikedArtists.includes(a)) feedback.dislikedArtists.push(a);
          feedback.likedArtists = feedback.likedArtists.filter(x => x !== a);
        }
      });

      saveMixFeedback(feedback);
      syncDailyMixRatingButtons(isLike ? 'like' : 'dislike');

      if (mixFeedbackEl) {
        mixFeedbackEl.classList.add('hidden');
      }
    } finally {
      setTimeout(() => { mixFeedbackBusy = false; }, 450);
    }
  }
  window.handleDailyMixRating = handleDailyMixRating;


  var SEARCH_HISTORY_KEY = 'riff_search_history_v2';
  var VERIFIED_CHECK_SVG = '<svg class="verified-check" width="14" height="14" viewBox="0 0 24 24" aria-label="Verified artist"><circle cx="12" cy="12" r="11" fill="currentColor"></circle><path d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="var(--md-sys-color-on-primary, #000)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"></path></svg>';

  function stripFeaturing(title) {
    return String(title || '')
      .replace(/\s*[\(\[]\s*(?:feat\.?|ft\.?|featuring)\s[^\)\]]*[\)\]]/gi, '')
      .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.+$/i, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  function rankSearchTracks(query, tracks) {
    if (!Array.isArray(tracks) || tracks.length < 2) return tracks;
    const q = normalizeMatchText(stripFeaturing(query));
    if (!q) return tracks;
    const exact = [];
    const rest = [];
    tracks.forEach(t => {
      const title = normalizeMatchText(stripFeaturing(t.title));
      const artist = normalizeMatchText(t.artist);
      const hit = title === q || (artist && (q === artist + ' ' + title || q === title + ' ' + artist));
      (hit ? exact : rest).push(t);
    });
    return exact.length ? exact.concat(rest) : tracks;
  }

  function getSearchHistory() {
    const v = safeJson(SEARCH_HISTORY_KEY, []);
    return Array.isArray(v) ? v : [];
  }

  function saveSearchHistory(list) {
    try { localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(list.slice(0, 25))); } catch (_) {}
  }

  function recordSearchHistory(entry) {
    if (!entry || !entry.key) return;
    const list = getSearchHistory().filter(e => e && e.key !== entry.key);
    list.unshift(Object.assign({ ts: Date.now() }, entry));
    saveSearchHistory(list);
  }

  function recordSearchQuery(query, thumb) {
    const q = String(query || '').trim();
    if (!q) return;
    recordSearchHistory({ kind: 'query', key: 'q:' + normalizeMatchText(q), title: q, subtitle: '', query: q, thumb: thumb || '' });
  }

  function recordSearchTrack(track) {
    if (!track || !track.title) return;
    const id = getTrackCanonicalId(track);
    if (!id) return;
    let thumb = '';
    try { thumb = getTrackThumbUrl(track); } catch (_) {}
    recordSearchHistory({
      kind: 'track',
      key: 't:' + id,
      title: stripFeaturing(track.title),
      subtitle: track.artist || '',
      thumb,
      explicit: !!isTrackExplicit(track),
      track: {
        id: track.id, title: track.title, artist: track.artist, album: track.album,
        duration: track.duration, thumbnail: track.thumbnail || thumb, cover: track.cover,
        url: track.url, platform: track.platform, isExplicit: track.isExplicit,
        searchQuery: track.searchQuery
      }
    });
  }

  function recordSearchArtist(name, thumb, verified) {
    const n = String(name || '').trim();
    if (!n) return;
    recordSearchHistory({ kind: 'artist', key: 'a:' + normalizeMatchText(n), title: n, subtitle: '', thumb: thumb || '', verified: !!verified });
  }

  function initSearchHistory() {
    const wrapper = document.querySelector('.search-box-wrapper');
    const input = el.searchInput;
    if (!wrapper || !input || document.getElementById('search-history-panel')) return;

    const panel = document.createElement('div');
    panel.id = 'search-history-panel';
    panel.className = 'search-history-panel hidden';
    wrapper.appendChild(panel);

    let shCloseTimeout = null;
    const hide = () => {
      if (shCloseTimeout) {
        clearTimeout(shCloseTimeout);
        shCloseTimeout = null;
      }
      panel.classList.remove('open');
      shCloseTimeout = setTimeout(() => {
        panel.classList.add('hidden');
        shCloseTimeout = null;
      }, 200);
    };
    const show = () => {
      if (shCloseTimeout) {
        clearTimeout(shCloseTimeout);
        shCloseTimeout = null;
      }
      if (panel.classList.contains('hidden')) {
        panel.classList.remove('hidden');
        void panel.offsetWidth;
      }
      panel.classList.add('open');
    };

    const openEntry = (entry) => {
      if (entry.kind === 'track' && entry.track) {
        hide();
        const isNative = typeof hasNativeId === 'function'
          ? hasNativeId(entry.track.id, entry.track.url, entry.track.source || entry.track.platform)
          : (/^[a-zA-Z0-9_-]{11}$/.test(String(entry.track.id || '')) || /soundcloud\.com/i.test(String(entry.track.url || '')) || /^\d{6,}$/.test(String(entry.track.id || '')));
        const trackToPlay = isNative
          ? { ...entry.track, exact: true, source: entry.track.source || entry.track.platform || 'ytmusic' }
          : { ...entry.track };
        if (isNative) {
          try { Object.defineProperty(trackToPlay, '_fromSearch', { value: true, enumerable: false, configurable: true, writable: true }); } catch (_) { trackToPlay._fromSearch = true; }
        }
        playTrack(trackToPlay, [trackToPlay], 0, 'search');
        recordSearchTrack(entry.track);
      } else if (entry.kind === 'artist') {
        hide();
        input.value = '';
        if (el.searchClearBtn) el.searchClearBtn.classList.add('hidden');
        recordSearchArtist(entry.title, entry.thumb, entry.verified);
        openArtistProfile(entry.title);
      } else {
        const q = entry.query || entry.title || '';
        if (typeof window.runQuickSearchQuery === 'function') {
          window.runQuickSearchQuery(q);
        }
      }
    };

    const render = () => {
      const typed = normalizeMatchText(input.value);
      let list = getSearchHistory();
      if (typed) {
        list = list.filter(e => normalizeMatchText(e.title + ' ' + (e.subtitle || '')).includes(typed));
      }
      if (list.length === 0) {
        hide();
        return;
      }
      panel.innerHTML = '';
      const head = document.createElement('div');
      head.className = 'sh-head';
      const label = document.createElement('span');
      label.textContent = typeof t === 'function' ? t('Recent searches') : 'Recent searches';
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.className = 'sh-clear';
      clear.textContent = typeof t === 'function' ? t('Clear') : 'Clear';
      clear.addEventListener('mousedown', (ev) => ev.preventDefault());
      clear.addEventListener('click', () => { saveSearchHistory([]); hide(); });
      head.append(label, clear);
      panel.appendChild(head);

      const items = list.slice(0, 14);
      const queryItems = items.filter(e => !e.kind || e.kind === 'query');
      const richItems = items.filter(e => e.kind === 'track' || e.kind === 'artist');

      const makeRow = (entry) => {
        const row = document.createElement('div');
        row.className = 'sh-row' + (entry.kind ? ' sh-row-' + entry.kind : ' sh-row-query');
        row.addEventListener('mousedown', (ev) => ev.preventDefault());

        const isQuery = !entry.kind || entry.kind === 'query';

        if (isQuery) {
          const qIcon = document.createElement('div');
          qIcon.className = 'sh-qicon';
          qIcon.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" d="M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25zM12.75 6a.75.75 0 00-1.5 0v6c0 .2.08.39.22.53l3.75 3.75a.75.75 0 101.06-1.06l-3.53-3.53V6z" clip-rule="evenodd"/></svg>';
          row.appendChild(qIcon);
        } else {
          const thumb = document.createElement('div');
          thumb.className = 'sh-thumb' + (entry.kind === 'artist' ? ' round' : '');
          const resolvedThumb = entry.thumb || (entry.track ? getTrackThumbUrl(entry.track) : '') || (entry.track && entry.track.id && !/^(cand_|dz_|it_|sp_|ym_)/i.test(entry.track.id) ? `https://i.ytimg.com/vi/${entry.track.id}/hqdefault.jpg` : '');
          const fallbackSvg = entry.kind === 'artist'
            ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" d="M12 2.25a5.25 5.25 0 100 10.5 5.25 5.25 0 000-10.5zm-7.5 16.5a7.5 7.5 0 0115 0v.75a.75.75 0 01-.75.75h-13.5a.75.75 0 01-.75-.75v-.75z" clip-rule="evenodd"/></svg>'
            : '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M19.5 3.75v11.25a3.75 3.75 0 11-2.25-3.435V6.75h-9v10.5A3.75 3.75 0 116 13.815V3a.75.75 0 01.75-.75h12a.75.75 0 01.75.75z"/></svg>';
          thumb.innerHTML = fallbackSvg;
          if (resolvedThumb) {
            const img = document.createElement('img');
            img.alt = '';
            img.src = resolvedThumb;
            img.onerror = () => img.remove();
            thumb.appendChild(img);
          }
          row.appendChild(thumb);
        }

        const info = document.createElement('div');
        info.className = 'sh-info';
        const title = document.createElement('div');
        title.className = 'sh-title';
        title.textContent = entry.title;
        if (entry.kind === 'artist' && entry.verified) title.insertAdjacentHTML('beforeend', VERIFIED_CHECK_SVG);

        if (isQuery) {
          info.appendChild(title);
        } else {
          const sub = document.createElement('div');
          sub.className = 'sh-sub';
          if (entry.kind === 'track' && entry.explicit) {
            const badge = document.createElement('span');
            badge.className = 'explicit-badge';
            badge.textContent = 'E';
            sub.appendChild(badge);
          }
          const kindLabel = entry.kind === 'track' ? (typeof t === 'function' ? t('Song') : 'Song') : (typeof t === 'function' ? t('Artist') : 'Artist');
          const subText = entry.subtitle ? (kindLabel + ' • ' + entry.subtitle) : kindLabel;
          sub.appendChild(document.createTextNode(subText));
          info.append(title, sub);
        }
        row.appendChild(info);

        const actions = document.createElement('div');
        actions.className = 'sh-actions';

        if (entry.kind === 'track' && entry.track && entry.track.duration) {
          const dur = document.createElement('span');
          dur.className = 'sh-dur';
          dur.textContent = typeof formatDuration === 'function' ? formatDuration(entry.track.duration) : '';
          actions.appendChild(dur);
        }

        if (entry.kind === 'track' && entry.track && typeof openTrackContextMenu === 'function') {
          const moreBtn = document.createElement('button');
          moreBtn.type = 'button';
          moreBtn.className = 'sh-action-btn sh-more';
          moreBtn.setAttribute('aria-label', 'More');
          moreBtn.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';
          moreBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            ev.preventDefault();
            openTrackContextMenu(ev, entry.track, { row });
          });
          actions.appendChild(moreBtn);
        }

        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'sh-action-btn sh-remove';
        remove.setAttribute('aria-label', 'Remove');
        remove.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M18.4765 4.46967C18.7694 4.17683 19.2442 4.1768 19.5371 4.46967C19.8299 4.76255 19.8299 5.23734 19.5371 5.53022L13.0634 12.0029L19.5302 18.4697C19.823 18.7626 19.8231 19.2374 19.5302 19.5302C19.2374 19.8231 18.7626 19.823 18.4697 19.5302L12.0029 13.0634L5.53705 19.5302C5.24417 19.823 4.76938 19.823 4.47651 19.5302C4.18363 19.2373 4.18367 18.7626 4.47651 18.4697L10.9423 12.0029L4.46967 5.53022C4.17678 5.23732 4.17678 4.76256 4.46967 4.46967C4.76256 4.17678 5.23732 4.17678 5.53022 4.46967L12.0029 10.9423L18.4765 4.46967Z"/></svg>';
        remove.addEventListener('click', (ev) => {
          ev.stopPropagation();
          ev.preventDefault();
          saveSearchHistory(getSearchHistory().filter(e => e.key !== entry.key));
          render();
        });
        actions.appendChild(remove);

        row.appendChild(actions);
        row.addEventListener('click', () => openEntry(entry));
        return row;
      };

      const frag = document.createDocumentFragment();
      if (queryItems.length > 0 && richItems.length > 0) {
        queryItems.forEach(e => frag.appendChild(makeRow(e)));
        const div = document.createElement('div');
        div.className = 'sh-divider';
        frag.appendChild(div);
        richItems.forEach(e => frag.appendChild(makeRow(e)));
      } else {
        items.forEach(e => frag.appendChild(makeRow(e)));
      }
      panel.appendChild(frag);

      show();
    };

    input.addEventListener('focus', render);
    input.addEventListener('click', render);
    input.addEventListener('input', render);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === 'Escape') hide();
    });
    document.addEventListener('pointerdown', (e) => {
      if (!wrapper.contains(e.target)) hide();
    });
  }


  var _favIdxCache = null;
  function buildFavoritesIndex(list) {
    const canonSet = new Set();
    const idSet = new Set();
    const normSet = new Set();
    const arr = Array.isArray(list) ? list : [];
    for (let i = 0; i < arr.length; i++) {
      const f = arr[i];
      if (!f) continue;
      const cid = getTrackCanonicalId(f);
      if (cid) canonSet.add(cid);
      if (f.id) idSet.add(String(f.id));
      const nk = getNormalizedFavTrackKey(f);
      if (nk) normSet.add(nk);
    }
    return { canonSet, idSet, normSet };
  }
  function invalidateFavoritesIndex() {
    _favIdxCache = null;
  }
  function addTrackToFavoritesIndex(track) {
    if (!track || !_favIdxCache || _favIdxCache.ref !== state.favorites) return;
    const cid = getTrackCanonicalId(track);
    if (cid) _favIdxCache.canonSet.add(cid);
    if (track.id) _favIdxCache.idSet.add(String(track.id));
    const nk = getNormalizedFavTrackKey(track);
    if (nk) _favIdxCache.normSet.add(nk);
    _favIdxCache.len = state.favorites.length;
  }
  window.buildFavoritesIndex = buildFavoritesIndex;
  window.invalidateFavoritesIndex = invalidateFavoritesIndex;
  window.addTrackToFavoritesIndex = addTrackToFavoritesIndex;

  function isTrackFavorited(track) {
    if (!track) return false;
    const favs = state.favorites || [];
    if (favs.length === 0) return false;
    if (!_favIdxCache || _favIdxCache.ref !== favs || _favIdxCache.len !== favs.length) {
      _favIdxCache = { ref: favs, len: favs.length, ...buildFavoritesIndex(favs) };
    }
    const cid = getTrackCanonicalId(track);
    if (cid && _favIdxCache.canonSet.has(cid)) return true;
    if (track.id && _favIdxCache.idSet.has(String(track.id))) return true;
    const nk = getNormalizedFavTrackKey(track);
    return Boolean(nk && _favIdxCache.normSet.has(nk));
  }

  function toggleFavorite(track) {
    if (typeof toggleFavoriteTrack === 'function') toggleFavoriteTrack(track);
  }

  function openDownloadModalForTrack(track) {
    if (typeof openDownloadModal === 'function') openDownloadModal(track);
  }

  function openRenameTrackModal(track) {
    if (!track) return;
    state.renamingTrack = track;
    const titleInput = el.renameTitleInput || el.inputRenameTitle;
    const artistInput = el.renameArtistInput || el.inputRenameArtist;
    const albumInput = el.renameAlbumInput || el.inputRenameAlbum || document.getElementById('rename-track-album');
    const urlInput = el.renameUrlInput || el.inputRenameUrl || document.getElementById('rename-track-url');
    if (titleInput) titleInput.value = track.title || '';
    if (artistInput) artistInput.value = track.artist || '';
    if (albumInput) albumInput.value = track.album || '';
    if (urlInput) urlInput.value = track.url || '';
    if (el.renameTrackModal) openModal(el.renameTrackModal);
    if (titleInput) titleInput.focus();
  }

  var ctxMenuEl = null;
  var ctxMenuOpenedAt = 0;
  var tgTipEl = null;
  var tgTipHideTimer = null;
  var tgTipDwellTimer = null;
  var tgTipCountTimer = null;
  var lastCountedTipTs = 0;
  var lastCountedTrackKey = '';


  function getPinnedPlaylists() {
    return safeJson('riff_pinned_playlists', []);
  }

  function isPlaylistPinned(plId) {
    if (!plId) return false;
    const list = getPinnedPlaylists();
    return Array.isArray(list) && list.some(id => String(id) === String(plId));
  }

  function togglePinPlaylist(plId) {
    if (!plId) return false;
    const sId = String(plId);
    let list = getPinnedPlaylists();
    if (!Array.isArray(list)) list = [];
    const idx = list.findIndex(id => String(id) === sId);
    let pinned = false;
    if (idx >= 0) {
      list.splice(idx, 1);
      pinned = false;
    } else {
      list.unshift(sId);
      pinned = true;
    }
    localStorage.setItem('riff_pinned_playlists', JSON.stringify(list));
    if (typeof renderPlaylistsList === 'function') renderPlaylistsList();
    if (typeof renderSidebarLibraryFeed === 'function') renderSidebarLibraryFeed();
    return pinned;
  }


  async function rescanTracksToCurrentPlatform(tracksList, listName, onSave) {
    if (!Array.isArray(tracksList) || tracksList.length === 0) {
      showToast(t('No tracks to show'), 'info');
      return;
    }
    const targetPlat = (state.platform === 'soundcloud' || state.platform === 'youtube') ? state.platform : 'ytmusic';
    const platLabel = targetPlat === 'soundcloud' ? 'SoundCloud' : (targetPlat === 'youtube' ? 'YouTube' : 'YouTube Music');
    const isLocalTrackItem = (tr) => {
      if (!tr) return true;
      if (tr.platform === 'local' || tr.source === 'local' || tr.isLocal) return true;
      if (String(tr.id || '').startsWith('local_')) return true;
      if (String(tr.url || '').startsWith('file:')) return true;
      if (tr.path || tr.filePath) return true;
      if (typeof isStaticTikTokTrack === 'function' && isStaticTikTokTrack(tr)) return true;
      return false;
    };
    const streamingTracks = tracksList.filter(tr => !isLocalTrackItem(tr));
    if (streamingTracks.length === 0) {
      showToast(t('No streaming tracks to re-search (local files are ignored)'), 'info');
      return;
    }

    const total = streamingTracks.length;
    let done = 0;
    let updated = 0;
    showImportSpinnerToast(`${t('Re-searching streaming tracks')} (${platLabel})... (0/${total})`);

    await pool(streamingTracks, 3, async (tr) => {
      try {
        const q = `${tr.artist ? tr.artist + ' - ' : ''}${tr.title || ''}`.trim() || tr.searchQuery || '';
        if (!q) return;
        const prevId = tr.resolvedYtId || tr._sourceMeta?.id || tr.id || '';
        const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/search?q=${encodeURIComponent(q)}&platform=${encodeURIComponent(targetPlat)}&limit=5`).catch(() => null);
        if (!res || !res.ok) return;
        const data = await res.json().catch(() => null);
        const candidates = (data && Array.isArray(data.tracks)) ? data.tracks : [];
        const best = pickBestMatch(tr, candidates) || candidates[0];
        if (!best || !best.id) return;

        delete tr._preloadedStreamUrl;
        delete tr._preloadedStreamQuality;
        delete tr._preloadedAt;
        delete tr.streamUrl;
        delete tr.resolvedYtId;
        delete tr._gaveUp;
        delete tr._unavailNotice;
        tr.isUnavailable = false;
        tr.isCached = false;

        if (prevId) {
          if (typeof cachedTrackIds !== 'undefined' && cachedTrackIds instanceof Set) {
            cachedTrackIds.delete(prevId);
            cachedTrackIds.delete(cleanTrackId(prevId));
          }
          await fetch(`http://127.0.0.1:${state.serverPort}/api/offline-delete?id=${encodeURIComponent(prevId)}&title=${encodeURIComponent(tr.title || '')}&artist=${encodeURIComponent(tr.artist || '')}`, { method: 'POST' }).catch(() => {});
        }

        tr.id = String(best.id);
        tr.platform = targetPlat;
        tr.url = best.url || (targetPlat !== 'soundcloud' ? `https://www.youtube.com/watch?v=${best.id}` : '');
        tr.searchQuery = q;
        if (best.duration > 0) tr.duration = best.duration;
        if (best.thumbnail && (!getTrackArt(tr)?.cover)) {
          tr.thumbnail = best.thumbnail;
          tr.cover = best.thumbnail;
        }
        tr._sourceMeta = {
          id: String(best.id),
          title: best.title || tr.title,
          artist: best.artist || tr.artist,
          thumbnail: best.thumbnail || tr.thumbnail || '',
          platform: targetPlat,
          url: tr.url
        };
        await fetch(`http://127.0.0.1:${state.serverPort}/api/save-track-source`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            artist: tr.artist || '',
            title: tr.title || '',
            resolvedId: String(best.id),
            url: tr.url,
            platform: targetPlat,
            sourceMeta: tr._sourceMeta
          })
        }).catch(() => {});
        updated++;
      } catch (_) {
      } finally {
        done++;
        showImportSpinnerToast(`${t('Re-searching streaming tracks')} (${platLabel})... (${done}/${total})`);
      }
    });

    dismissImportSpinnerToast();
    if (typeof onSave === 'function') onSave();
    showToast(`${t('Updated')} ${updated}/${total} (${platLabel})`, 'success');
  }
  window.rescanTracksToCurrentPlatform = rescanTracksToCurrentPlatform;


  function getTrackSelectionKey(t) {
    if (!t) return '';
    return String(t.path || t.id || ((t.artist || '') + '::' + (t.title || ''))).trim();
  }
  window.getTrackSelectionKey = getTrackSelectionKey;

  function getLocalTracksArray() {
    if (Array.isArray(state.localTracks) && state.localTracks.length > 0) return state.localTracks;
    if (Array.isArray(state.localFiles) && state.localFiles.length > 0) return state.localFiles;
    return state.localTracks || state.localFiles || [];
  }
  window.getLocalTracksArray = getLocalTracksArray;

  function saveLocalTracks() {
    try {
      const updated = state.localTracks || state.localFiles || [];
      const serialized = JSON.stringify(updated);
      localStorage.setItem('devsize_local_tracks', serialized);
      localStorage.setItem('riff_local_tracks', serialized);
      localStorage.setItem('devsize_local_files', serialized);
      localStorage.setItem('riff_local_files', serialized);
    } catch (_) {}
  }
  window.saveLocalTracks = saveLocalTracks;

  function removeTracksFromLocalLibrary(tracksToRemove) {
    if (!Array.isArray(tracksToRemove) || tracksToRemove.length === 0) return;
    const keysToRemove = new Set(tracksToRemove.map(t => getTrackSelectionKey(t)).filter(Boolean));
    const pathsToRemove = new Set(tracksToRemove.map(t => String(t?.path || t?.filePath || t?.url || '')).filter(Boolean));
    const idsToRemove = new Set(tracksToRemove.map(t => String(t?.id || '')).filter(Boolean));

    const shouldKeep = (t) => {
      if (!t) return false;
      if (keysToRemove.has(getTrackSelectionKey(t))) return false;
      if (t.id && idsToRemove.has(String(t.id))) return false;
      const p = String(t.path || t.filePath || t.url || '');
      if (p && pathsToRemove.has(p)) return false;
      return true;
    };

    const isRemovingCurrent = Boolean(state.currentTrack && !shouldKeep(state.currentTrack));

    if (Array.isArray(state.localTracks)) {
      state.localTracks = state.localTracks.filter(shouldKeep);
    }
    if (Array.isArray(state.localFiles)) {
      state.localFiles = state.localFiles.filter(shouldKeep);
    }
    const updated = state.localTracks || state.localFiles || [];

    if (isRemovingCurrent && typeof window.stopAndResetPlayback === 'function') {
      window.stopAndResetPlayback();
    }

    fetch('http://127.0.0.1:' + state.serverPort + '/api/library-remove', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: tracksToRemove.map(t => t?.id).filter(Boolean), clearAll: (state.localFiles || []).length === 0 }) }).catch(() => {});

    try {
      const removedBlacklist = safeJson('riff_removed_local_paths', []);
      const mergedBlacklist = Array.from(new Set([...removedBlacklist, ...pathsToRemove, ...idsToRemove]));
      localStorage.setItem('riff_removed_local_paths', JSON.stringify(mergedBlacklist));
      const serialized = JSON.stringify(updated);
      localStorage.setItem('devsize_local_tracks', serialized);
      localStorage.setItem('riff_local_tracks', serialized);
      localStorage.setItem('devsize_local_files', serialized);
      localStorage.setItem('riff_local_files', serialized);
      if (typeof saveLocalTracks === 'function') saveLocalTracks();
    } catch (_) {}

    if (el.localCount) el.localCount.textContent = String(updated.length);
    if (typeof updateLocalBadge === 'function') updateLocalBadge();
    if (typeof renderLocalTracks === 'function') renderLocalTracks();
    if (typeof renderLocalFiles === 'function') renderLocalFiles();
  }
  window.removeTracksFromLocalLibrary = removeTracksFromLocalLibrary;


  function animateRemoveFavoriteTrackRow(track, sourceRow = null) {
    if (!el.favoritesTracksList) return;
    if (Array.isArray(el.favoritesTracksList._virtualTracks) && el.favoritesTracksList._virtualTracks.length > 60) {
      const mainEl = el.mainContent || document.getElementById('main-content') || document.querySelector('.main-content');
      const savedTop = mainEl ? mainEl.scrollTop : 0;
      renderFavoritesView();
      if (mainEl) mainEl.scrollTop = savedTop;
      return;
    }
    let targetRow = (sourceRow && sourceRow.isConnected && sourceRow.classList && sourceRow.classList.contains('track-row') && el.favoritesTracksList.contains(sourceRow)) ? sourceRow : null;
    if (!targetRow || !targetRow.isConnected) {
      const canId = (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(track) : '') || track.id;
      el.favoritesTracksList.querySelectorAll('.track-row').forEach(r => {
        if (!targetRow && ((r._trackData && isSameFavoriteTrack(r._trackData, track)) || (canId && r.dataset.canonicalId === canId))) {
          targetRow = r;
        }
      });
    }

    const query = el.favoritesSearchInput ? el.favoritesSearchInput.value.trim().toLowerCase() : '';
    const userNick = localStorage.getItem('riff_user_nickname') || 'User';
    const totalSec = (state.favorites || []).reduce((acc, t) => acc + (t.duration || 0), 0);
    const totalMin = Math.round(totalSec / 60);
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const totalDurStr = totalSec > 0 ? (hrs > 0 ? `, ${hrs} hr ${mins} min` : `, ${totalMin || 1} min`) : '';
    if (el.favoritesSubtitle) {
      el.favoritesSubtitle.textContent = query
        ? `${userNick} • ${state.favorites.length} of ${state.favorites.length} songs${totalDurStr}`
        : `${userNick} • ${state.favorites.length} songs${totalDurStr}`;
    }

    if (targetRow) {
      targetRow.classList.add('track-row-removing');
      setTimeout(() => {
        if (targetRow.parentNode) targetRow.remove();
        let idx = 1;
        el.favoritesTracksList.querySelectorAll('.track-row:not(.track-row-removing) .track-row-num').forEach(numEl => {
          numEl.textContent = String(idx++);
        });
        if (state.favorites.length === 0) {
          el.favoritesTracksList.innerHTML = '<div class="empty-hint">No favourites yet. Use the heart on a track to save it</div>';
        }
      }, 260);
    } else if (state.favorites.length === 0) {
      el.favoritesTracksList.innerHTML = '<div class="empty-hint">No favourites yet. Use the heart on a track to save it</div>';
    }
  }

  function animateAddFavoriteTrackRow(track) {
    if (!el.favoritesTracksList) return;
    const emptyHint = el.favoritesTracksList.querySelector('.empty-hint');
    if (emptyHint) emptyHint.remove();

    const query = el.favoritesSearchInput ? el.favoritesSearchInput.value.trim().toLowerCase() : '';
    const userNick = localStorage.getItem('riff_user_nickname') || 'User';
    const totalSec = (state.favorites || []).reduce((acc, t) => acc + (Number(t && t.duration) || 0), 0);
    const totalMin = Math.round(totalSec / 60);
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const totalDurStr = totalSec > 0 ? (hrs > 0 ? `, ${hrs} hr ${mins} min` : `, ${totalMin || 1} min`) : '';
    if (el.favoritesSubtitle) {
      el.favoritesSubtitle.textContent = query
        ? `${userNick} • ${state.favorites.length} of ${state.favorites.length} songs${totalDurStr}`
        : `${userNick} • ${state.favorites.length} songs${totalDurStr}`;
    }

    const currentCanonicalId = state.currentTrack ? getTrackCanonicalId(state.currentTrack) : '';
    const row = createTrackRow(track, 0, currentCanonicalId, 'favorites', state.favorites, el.favoritesTracksList);
    row.classList.add('track-row-adding');
    el.favoritesTracksList.prepend(row);

    let idx = 1;
    el.favoritesTracksList.querySelectorAll('.track-row:not(.track-row-removing) .track-row-num').forEach(numEl => {
      numEl.textContent = String(idx++);
    });

    setTimeout(() => {
      row.classList.remove('track-row-adding');
    }, 280);
  }

  function toggleFavoriteTrack(track, sourceRow = null) {
    if (!track) return;
    repairTikTokTrack(track);
    const exists = (state.favorites || []).some(f => isSameFavoriteTrack(f, track));
    const isRemovingCurrentFav = Boolean(
      exists &&
      state.currentTrack &&
      isSameFavoriteTrack(state.currentTrack, track) &&
      (state.currentView === 'favorites' || state.currentTrackContext === 'favorites')
    );

    if (exists) {
      state.favorites = (state.favorites || []).filter(f => !isSameFavoriteTrack(f, track));
      invalidateFavoritesIndex();
    } else {
      const stamped = stampAddedAt(track);
      state.favorites.unshift(stamped);
      addTrackToFavoritesIndex(stamped);
      queueFavoriteDiskCache(stamped);
    }

    localStorage.setItem('devsize_favorites', JSON.stringify(state.favorites));
    if (typeof window.flushSync === 'function') {
      try { window.flushSync(); } catch (_) {}
    }
    if (isRemovingCurrentFav && typeof window.stopAndResetPlayback === 'function') {
      window.stopAndResetPlayback();
    }
    const isFavNow = !exists;
    document.querySelectorAll('.track-row').forEach(r => {
      if (r._trackData && isSameFavoriteTrack(r._trackData, track)) {
        const svg = r.querySelector('.btn-row-fav svg');
        if (svg) {
          svg.setAttribute('fill', isFavNow ? 'currentColor' : 'none');
          svg.classList.toggle('is-liked', isFavNow);
        }
      }
    });
    updateFavoritesBadge();
    updateFavoriteIcon();
    updateRpSaveButton();
    if (typeof syncTvkSaveButton === 'function') syncTvkSaveButton();
    if (state.currentView === 'favorites') {
      if (exists) {
        animateRemoveFavoriteTrackRow(track, sourceRow);
      } else if (Array.isArray(el.favoritesTracksList?._virtualTracks) && el.favoritesTracksList._virtualTracks.length > 60) {
        const mainEl = el.mainContent || document.getElementById('main-content') || document.querySelector('.main-content');
        const savedTop = mainEl ? mainEl.scrollTop : 0;
        renderFavoritesView();
        if (mainEl) mainEl.scrollTop = savedTop;
      } else {
        animateAddFavoriteTrackRow(state.favorites[0]);
      }
    }
  }

  function updateFavoriteIcon() {
    if (!el.favIcon) return;
    if (!state.currentTrack) {
      el.favIcon.setAttribute('fill', 'none');
      el.favIcon.classList.remove('is-liked');
      if (el.btnToggleFav) el.btnToggleFav.classList.remove('active');
      return;
    }
    const isFav = isTrackFavorited(state.currentTrack);
    el.favIcon.setAttribute('fill', isFav ? 'currentColor' : 'none');
    el.favIcon.classList.toggle('is-liked', isFav);
    if (el.btnToggleFav) el.btnToggleFav.classList.toggle('active', isFav);
  }

  function updateRpSaveButton() {
    const btn = document.getElementById('btn-rp-save-track');
    if (!btn) return;
    if (!state.currentTrack) {
      btn.style.display = 'none';
      return;
    }
    btn.style.display = '';
    const inFav = isTrackFavorited(state.currentTrack);
    const inPl = (state.playlists || []).some(p => (p.tracks || []).some(t => isSameTrack(t, state.currentTrack)));
    const saved = inFav || inPl;
    btn.classList.toggle('is-saved', saved);
    btn.innerHTML = saved
      ? '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" height="24px" width="24px" fill="currentColor"><path d="M10.53,12.93l-1.5-1.5Q8.6,11 7.98,11T6.93,11.43T6.51,12.48t0.44,1.05L9.4,15.98q0.48,0.47 1.13,0.47t1.12-0.47l5.28-5.28q0.43-0.43 0.43-1.04T16.93,8.63T15.88,8.2T14.83,8.63l-4.3,4.3ZM12,22.85q-2.27,0-4.25-0.85T4.31,19.69T2,16.25T1.15,12T2,7.75T4.31,4.31T7.75,2T12,1.15q2.28,0 4.25,0.85t3.44,2.31T22,7.75Q22.85,9.73 22.85,12q0,2.27-0.85,4.25t-2.31,3.44T16.25,22T12,22.85Z"/></svg>'
      : '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" height="24px" width="24px" fill="currentColor"><path d="M10.8,13.2V16q0,0.51 0.35,0.86T12,17.2t0.85-0.34T13.2,16V13.2H16q0.51,0 0.86-0.35T17.2,12t-0.34-0.85T16,10.8H13.2V8q0-0.51-0.35-0.86T12,6.8T11.15,7.14T10.8,8v2.8H8q-0.51,0-0.86,0.35T6.8,12t0.34,0.85T8,13.2h2.8ZM12,22.85q-2.27,0-4.25-0.85T4.31,19.69T2,16.25T1.15,12T2,7.75T4.31,4.31T7.75,2T12,1.15q2.28,0 4.25,0.85t3.44,2.31T22,7.75Q22.85,9.73 22.85,12q0,2.27-0.85,4.25t-2.31,3.44T16.25,22T12,22.85Z"/></svg>';
  }

  var btnRpSaveTrack = document.getElementById('btn-rp-save-track');
  if (btnRpSaveTrack) {
    btnRpSaveTrack.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!state.currentTrack) return;
      const inFav = isTrackFavorited(state.currentTrack);
      const inPl = (state.playlists || []).some(p => (p.tracks || []).some(t => isSameTrack(t, state.currentTrack)));
      if (!inFav && !inPl) {
        toggleFavoriteTrack(state.currentTrack);
      }
      openAddToPlaylistModal(state.currentTrack);
      updateRpSaveButton();
    });
  }

  function setNavCount(node, count) {
    if (!node) return;
    node.textContent = count;
    const nav = node.closest('.nav-item');
    node.hidden = !count || !!(nav && nav.classList.contains('active'));
  }

  function updateFavoritesBadge() {
    setNavCount(el.favoritesCount, state.favorites.length);
    if (typeof renderSidebarLibraryFeed === 'function') renderSidebarLibraryFeed();
  }

  var TRACK_SORT_KEYS = { favorites: 'riff_favorites_sort', playlist: 'riff_playlist_sort' };

  function getTrackSortMode(kind) {
    const key = (typeof TRACK_SORT_KEYS !== 'undefined' && TRACK_SORT_KEYS && TRACK_SORT_KEYS[kind]) || (kind ? `riff_${kind}_sort` : null);
    const stored = key ? localStorage.getItem(key) : null;
    const modes = (typeof TRACK_SORT_MODES !== 'undefined' && Array.isArray(TRACK_SORT_MODES)) ? TRACK_SORT_MODES : ['manual', 'title', 'artist', 'album', 'duration', 'date'];
    return modes.includes(stored) ? stored : 'manual';
  }

  function setTrackSortMode(kind, mode) {
    localStorage.setItem(TRACK_SORT_KEYS[kind], TRACK_SORT_MODES.includes(mode) ? mode : 'manual');
  }

  var PINNED_TRACKS_KEY = 'riff_pinned_tracks';

  function pinScopeFor(kind, playlistId) {
    if (kind === 'favorites') return 'favorites';
    if (kind === 'playlist' && playlistId) return 'pl:' + playlistId;
    return '';
  }

  function getPinnedMap() {
    const v = safeJson(PINNED_TRACKS_KEY, {});
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  }

  function currentPinScope() {
    if (state.currentView === 'favorites') return 'favorites';
    if (state.currentView === 'playlist-detail' && state.currentPlaylistId) return 'pl:' + state.currentPlaylistId;
    return '';
  }

  function isTrackPinned(track, scope = currentPinScope()) {
    if (!track || !scope) return false;
    const list = getPinnedMap()[scope];
    const id = getTrackCanonicalId(track);
    return Array.isArray(list) && !!id && list.includes(id);
  }

  function togglePinTrack(track, scope = currentPinScope()) {
    const id = track ? getTrackCanonicalId(track) : '';
    if (!id || !scope) return;
    const map = getPinnedMap();
    const list = Array.isArray(map[scope]) ? map[scope] : [];
    const at = list.indexOf(id);
    if (at >= 0) list.splice(at, 1);
    else list.push(id);
    if (list.length) map[scope] = list;
    else delete map[scope];
    localStorage.setItem(PINNED_TRACKS_KEY, JSON.stringify(map));
    if (state.currentView === 'favorites') renderFavoritesView();
    else if (state.currentView === 'playlist-detail' && state.currentPlaylistId) openPlaylistDetail(state.currentPlaylistId);
  }

  function floatPinned(scope, tracks) {
    if (!scope || !Array.isArray(tracks)) return tracks;
    const ids = getPinnedMap()[scope];
    if (!Array.isArray(ids) || ids.length === 0) return tracks;
    const pinned = [];
    const rest = [];
    tracks.forEach(t => {
      const at = ids.indexOf(getTrackCanonicalId(t));
      if (at >= 0) pinned.push({ t, at });
      else rest.push(t);
    });
    if (pinned.length === 0) return tracks;
    pinned.sort((a, b) => b.at - a.at);
    return pinned.map(p => p.t).concat(rest);
  }

  function sortTracksFor(kind, tracks, playlistId) {
    return floatPinned(pinScopeFor(kind, playlistId), sortTracks(tracks, getTrackSortMode(kind)));
  }

  function stampAddedAt(track) {
    return { ...track, addedAt: Date.now() };
  }

  function renderFavoritesView() {
    document.querySelectorAll('#view-favorites #btn-save-community-playlist, #view-favorites .comm-save-lib-btn').forEach(node => node.remove());
    const query = el.favoritesSearchInput ? el.favoritesSearchInput.value.trim().toLowerCase() : '';
    if (!query && !(el.favoritesTracksList && el.favoritesTracksList._isDraggingReorder)) {
      const favMainScrollEl = el.mainContent || document.getElementById('main-content') || document.querySelector('.main-content');
      if (favMainScrollEl) favMainScrollEl.scrollTop = 0;
      const favViewScrollEl = el.viewFavorites || document.getElementById('view-favorites');
      if (favViewScrollEl) favViewScrollEl.scrollTop = 0;
    }
    let filtered = state.favorites;
    if (query) {
      filtered = state.favorites.filter(t =>
      (t.title && t.title.toLowerCase().includes(query)) ||
      (t.artist && t.artist.toLowerCase().includes(query))
      );
    }
    filtered = sortTracksFor('favorites', filtered);
    const favSortMode = getTrackSortMode('favorites');
    if (el.favoritesSort) {
      el.favoritesSort.value = favSortMode;
      const favLabel = document.getElementById('favorites-sort-label');
      const favMenu = document.getElementById('favorites-sort-menu');
      if (favMenu) {
        favMenu.querySelectorAll('.m3-dropdown-option').forEach(opt => {
          const isSel = opt.dataset.value === favSortMode;
          opt.classList.toggle('selected', isSel);
          if (isSel && favLabel) favLabel.textContent = opt.textContent;
        });
      }
    }
    if (typeof syncTableSortHeaders === 'function') syncTableSortHeaders('favorites', favSortMode);
    const totalSec = (state.favorites || []).reduce((acc, t) => acc + (Number(t && t.duration) || 0), 0);
    const totalMin = Math.round(totalSec / 60);
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const totalDurStr = totalSec > 0 ? (hrs > 0 ? `, ${hrs} hr ${mins} min` : `, ${totalMin || 1} min`) : '';
    const userNick = localStorage.getItem('riff_user_nickname') || 'User';
    if (el.favoritesSubtitle) {
      el.favoritesSubtitle.textContent = query
        ? `${userNick} • ${filtered.length} of ${state.favorites.length} songs${totalDurStr}`
        : `${userNick} • ${state.favorites.length} songs${totalDurStr}`;
    }
    if (el.favoritesTracksList) renderTracks(el.favoritesTracksList, filtered, 'favorites');
    setTimeout(() => loadFavoritesRecommendations(false), 150);
  }

  function setupSortDropdown(dropdownId, triggerId, menuId, labelId, selectEl) {
    const dropdown = document.getElementById(dropdownId);
    const trigger = document.getElementById(triggerId);
    const menu = document.getElementById(menuId);
    const label = document.getElementById(labelId);
    if (!dropdown || !trigger || !menu || !selectEl) return;

    function syncUI() {
      const val = selectEl.value;
      const opts = menu.querySelectorAll('.m3-dropdown-option');
      opts.forEach(opt => {
        const isSel = opt.dataset.value === val;
        opt.classList.toggle('selected', isSel);
        if (isSel && label) label.textContent = opt.textContent;
      });
    }

    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      dropdown.classList.toggle('open');
    });

    document.addEventListener('click', () => {
      dropdown.classList.remove('open');
    });

    menu.querySelectorAll('.m3-dropdown-option').forEach(opt => {
      opt.addEventListener('click', (e) => {
        e.stopPropagation();
        const val = opt.dataset.value;
        dropdown.classList.remove('open');
        if (selectEl.value !== val) {
          selectEl.value = val;
          selectEl.dispatchEvent(new Event('change'));
        }
        syncUI();
      });
    });

    selectEl.addEventListener('change', syncUI);
    syncUI();
  }

  var btnToggleFavoritesSearch = document.getElementById('btn-toggle-favorites-search');
  var favoritesSearchBox = document.getElementById('favorites-search-box');
  if (btnToggleFavoritesSearch && favoritesSearchBox) {
    btnToggleFavoritesSearch.addEventListener('click', () => {
      const isOpen = favoritesSearchBox.classList.toggle('open');
      if (isOpen) {
        if (el.favoritesSearchInput) el.favoritesSearchInput.focus();
      } else {
        if (el.favoritesSearchInput) {
          el.favoritesSearchInput.value = '';
          renderFavoritesView();
        }
      }
    });
  }
  if (el.favoritesSearchInput) {
    el.favoritesSearchInput.addEventListener('input', () => renderFavoritesView());
    if (favoritesSearchBox) {
      el.favoritesSearchInput.addEventListener('blur', () => {
        if (!el.favoritesSearchInput.value.trim()) {
          favoritesSearchBox.classList.remove('open');
        }
      });
    }
  }

  if (el.favoritesSort) {
    el.favoritesSort.addEventListener('change', () => {
      setTrackSortMode('favorites', el.favoritesSort.value);
      renderFavoritesView();
    });
    setupSortDropdown('favorites-sort-dropdown', 'favorites-sort-trigger', 'favorites-sort-menu', 'favorites-sort-label', el.favoritesSort);
  }

  var COL_SORT_PAIRS = {
    title: ['title-asc', 'title-desc'],
    album: ['album-asc', 'album-desc'],
    plays: ['plays-desc', 'plays-asc'],
    date: ['added-desc', 'added-asc'],
    duration: ['duration-asc', 'duration-desc']
  };

  function getSortMetaForMode(mode) {
    if (mode === 'title-asc') return { col: 'title', dir: 'asc' };
    if (mode === 'title-desc') return { col: 'title', dir: 'desc' };
    if (mode === 'album-asc') return { col: 'album', dir: 'asc' };
    if (mode === 'album-desc') return { col: 'album', dir: 'desc' };
    if (mode === 'plays-asc') return { col: 'plays', dir: 'asc' };
    if (mode === 'plays-desc') return { col: 'plays', dir: 'desc' };
    if (mode === 'added-asc') return { col: 'date', dir: 'asc' };
    if (mode === 'added-desc') return { col: 'date', dir: 'desc' };
    if (mode === 'duration-asc') return { col: 'duration', dir: 'asc' };
    if (mode === 'duration-desc') return { col: 'duration', dir: 'desc' };
    return { col: '', dir: '' };
  }

  function syncTableSortHeaders(kind, mode) {
    const head = document.querySelector(`.sp-tracks-table-head[data-sort-kind="${kind}"]`);
    if (!head) return;
    const meta = getSortMetaForMode(mode);
    head.querySelectorAll('.sp-th-sortable').forEach(cell => {
      const isMatch = Boolean(meta.col && cell.dataset.sortCol === meta.col);
      cell.classList.toggle('is-sorted', isMatch);
      cell.classList.toggle('is-sorted-asc', isMatch && meta.dir === 'asc');
      cell.classList.toggle('is-sorted-desc', isMatch && meta.dir === 'desc');
    });
  }

  var TABLE_COL_STORAGE_KEY = 'riff_table_col_widths';
  var TABLE_COL_DEFAULTS = { title: 2.2, album: 1.05, plays: 0.58, date: 0.9, dur: 54 };
  var TABLE_COL_MINS = { title: 130, album: 88, plays: 64, date: 112, dur: 46 };
  var TABLE_COL_MAXS = { title: 820, album: 480, plays: 240, date: 280, dur: 110 };
  var tableColState = { ...TABLE_COL_DEFAULTS };
  var lastColResizeAt = 0;

  function applyTableColWidths(cfg) {
    const root = document.documentElement;
    if (!root || !cfg) return;
    root.style.setProperty('--col-title', `${Number(cfg.title) || TABLE_COL_DEFAULTS.title}fr`);
    root.style.setProperty('--col-album', `${Number(cfg.album) || TABLE_COL_DEFAULTS.album}fr`);
    root.style.setProperty('--col-plays', `${Number(cfg.plays) || TABLE_COL_DEFAULTS.plays}fr`);
    root.style.setProperty('--col-date', `${Number(cfg.date) || TABLE_COL_DEFAULTS.date}fr`);
    root.style.setProperty('--col-dur', `${Math.round(Number(cfg.dur) || TABLE_COL_DEFAULTS.dur)}px`);
  }

  function loadTableColWidths() {
    try {
      const raw = localStorage.getItem(TABLE_COL_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        ['title', 'album', 'plays', 'date'].forEach(k => {
          const v = Number(parsed[k]);
          if (Number.isFinite(v) && v >= 0.15 && v <= 12) tableColState[k] = v;
        });
        const dv = Number(parsed.dur);
        if (Number.isFinite(dv) && dv >= TABLE_COL_MINS.dur && dv <= TABLE_COL_MAXS.dur) {
          tableColState.dur = Math.round(dv);
        }
        applyTableColWidths(tableColState);
      }
    } catch (_) {}
  }

  function saveTableColWidths() {
    try {
      localStorage.setItem(TABLE_COL_STORAGE_KEY, JSON.stringify(tableColState));
    } catch (_) {}
  }

  function resetTableColWidths() {
    tableColState = { ...TABLE_COL_DEFAULTS };
    const root = document.documentElement;
    if (root) {
      root.style.removeProperty('--col-title');
      root.style.removeProperty('--col-album');
      root.style.removeProperty('--col-plays');
      root.style.removeProperty('--col-date');
      root.style.removeProperty('--col-dur');
    }
    try {
      localStorage.removeItem(TABLE_COL_STORAGE_KEY);
    } catch (_) {}
  }

  function initTrackTableHeaderInteractions() {
    if (window.__riffTableHeadInit) return;
    window.__riffTableHeadInit = true;
    loadTableColWidths();

    const triggerColumnSort = (cell) => {
      if (!cell || Date.now() - lastColResizeAt < 250) return;
      const head = cell.closest('.sp-tracks-table-head[data-sort-kind]');
      if (!head) return;
      const kind = head.dataset.sortKind;
      const col = cell.dataset.sortCol;
      const pair = COL_SORT_PAIRS[col];
      if (!kind || !pair) return;
      const current = getTrackSortMode(kind);
      const next = current === pair[0] ? pair[1] : pair[0];
      setTrackSortMode(kind, next);
      if (kind === 'favorites') {
        if (el.favoritesSort) el.favoritesSort.value = next;
        renderFavoritesView();
      } else if (kind === 'playlist' && state.currentPlaylistId) {
        if (el.playlistSort) el.playlistSort.value = next;
        openPlaylistDetail(state.currentPlaylistId);
      }
    };

    document.addEventListener('click', (e) => {
      if (e.target.closest('.sp-col-resizer')) return;
      const cell = e.target.closest('.sp-tracks-table-head[data-sort-kind] .sp-th-sortable');
      if (!cell) return;
      e.stopPropagation();
      triggerColumnSort(cell);
    });

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const cell = e.target.closest('.sp-tracks-table-head[data-sort-kind] .sp-th-sortable');
      if (!cell) return;
      e.preventDefault();
      e.stopPropagation();
      triggerColumnSort(cell);
    });

    document.addEventListener('dblclick', (e) => {
      const resizer = e.target.closest('.sp-col-resizer');
      if (!resizer) return;
      e.preventDefault();
      e.stopPropagation();
      lastColResizeAt = Date.now();
      resetTableColWidths();
    });

    document.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const resizer = e.target.closest('.sp-col-resizer');
      if (!resizer) return;
      const head = resizer.closest('.sp-tracks-table-head');
      const col = resizer.dataset.resizeCol;
      if (!head || !col) return;
      e.preventDefault();
      e.stopPropagation();

      const startX = e.clientX;
      resizer.classList.add('is-resizing');
      document.body.classList.add('is-col-resizing');

      if (col === 'dur') {
        const durEl = head.querySelector('.sp-th-dur');
        const startW = durEl ? durEl.getBoundingClientRect().width : tableColState.dur;
        const onMove = (ev) => {
          const nextW = Math.round(Math.max(TABLE_COL_MINS.dur, Math.min(TABLE_COL_MAXS.dur, startW + (ev.clientX - startX))));
          tableColState.dur = nextW;
          document.documentElement.style.setProperty('--col-dur', `${nextW}px`);
        };
        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onUp);
          resizer.classList.remove('is-resizing');
          document.body.classList.remove('is-col-resizing');
          lastColResizeAt = Date.now();
          saveTableColWidths();
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
        return;
      }

      const flexOrder = ['title', 'album', 'plays', 'date'];
      const colEls = {
        title: head.querySelector('.sp-th-title'),
        album: head.querySelector('.sp-th-album'),
        plays: head.querySelector('.sp-th-plays'),
        date: head.querySelector('.sp-th-date')
      };
      const visibleCols = flexOrder.filter(k => colEls[k] && colEls[k].offsetWidth > 0);
      const colIdx = visibleCols.indexOf(col);
      if (colIdx < 0 || visibleCols.length < 2) {
        resizer.classList.remove('is-resizing');
        document.body.classList.remove('is-col-resizing');
        return;
      }

      const startWidths = {};
      let totalVisW = 0;
      let sumFr = 0;
      visibleCols.forEach(k => {
        const w = colEls[k].getBoundingClientRect().width;
        startWidths[k] = w;
        totalVisW += w;
        sumFr += Number(tableColState[k]) || TABLE_COL_DEFAULTS[k];
      });
      if (totalVisW <= 0) totalVisW = 1;
      if (sumFr <= 0) sumFr = 4.73;

      const partnerKey = colIdx < visibleCols.length - 1 ? visibleCols[colIdx + 1] : visibleCols[0];

      const onMove = (ev) => {
        const dx = ev.clientX - startX;
        const minA = TABLE_COL_MINS[col] || 64;
        const maxA = TABLE_COL_MAXS[col] || 500;
        const minB = TABLE_COL_MINS[partnerKey] || 64;
        const maxB = TABLE_COL_MAXS[partnerKey] || 500;
        const minDx = Math.max(minA - startWidths[col], startWidths[partnerKey] - maxB);
        const maxDx = Math.min(maxA - startWidths[col], startWidths[partnerKey] - minB);
        const clampedDx = Math.max(minDx, Math.min(maxDx, dx));

        const nextWidths = { ...startWidths };
        nextWidths[col] = startWidths[col] + clampedDx;
        nextWidths[partnerKey] = startWidths[partnerKey] - clampedDx;

        visibleCols.forEach(k => {
          const fr = Number(((nextWidths[k] / totalVisW) * sumFr).toFixed(4));
          tableColState[k] = Math.max(0.2, fr);
          document.documentElement.style.setProperty(`--col-${k}`, `${tableColState[k]}fr`);
        });
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        resizer.classList.remove('is-resizing');
        document.body.classList.remove('is-col-resizing');
        lastColResizeAt = Date.now();
        saveTableColWidths();
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });
  }

  initTrackTableHeaderInteractions();
  syncTableSortHeaders('favorites', getTrackSortMode('favorites'));
  syncTableSortHeaders('playlist', getTrackSortMode('playlist'));

  var favoritesRecsCached = null;
  var isAddingFavRec = false;

  function renderFavoritesRecsRows(recs, listEl, sec) {
    if (!listEl) return;
    if (listEl._renderedRecs === recs && listEl.children.length > 0) return;
    listEl._renderedRecs = recs;
    listEl.innerHTML = '';
    if (!recs || recs.length === 0) {
      if (sec) sec.classList.add('hidden');
      return;
    }
    if (sec) sec.classList.remove('hidden');

    const currentCanonicalId = state.currentTrack ? getTrackCanonicalId(state.currentTrack) : '';
    const frag = document.createDocumentFragment();
    recs.forEach((track, idx) => {
      const row = createTrackRow(track, idx, currentCanonicalId, 'favorites-rec', recs, listEl);
      row._recAddLabel = typeof t === 'function' ? t('Add to Liked Songs') : 'Add to Liked Songs';
      row._recAddHandler = () => {
        if (Array.isArray(favoritesRecsCached)) {
          const cIdx = favoritesRecsCached.findIndex(t => isSameFavoriteTrack(t, track));
          if (cIdx !== -1) favoritesRecsCached.splice(cIdx, 1);
        }
        row.remove();
        if (listEl.querySelectorAll('.track-row').length === 0 && sec) {
          sec.classList.add('hidden');
        }
        isAddingFavRec = true;
        try {
          toggleFavoriteTrack(track);
        } finally {
          isAddingFavRec = false;
        }
      };
      frag.appendChild(row);
    });
    listEl.appendChild(frag);
  }

  async function loadFavoritesRecommendations(forceRefresh = false) {
    const sec = document.getElementById('favorites-recs-section');
    const listEl = document.getElementById('favorites-recs-list');
    if (!sec || !listEl) return;
    if (isAddingFavRec) return;

    if (localStorage.getItem('riff_show_fav_recs') === '0' || !state.favorites || !state.favorites.length) {
      sec.classList.add('hidden');
      return;
    }

    sec.classList.remove('hidden');

    if (!forceRefresh && favoritesRecsCached) {
      renderFavoritesRecsRows(favoritesRecsCached, listEl, sec);
      return;
    }

    const rawSeeds = [...state.favorites.slice(0, 3), ...state.favorites.slice(-3)];
    const seedMap = new Map();
    for (const t of rawSeeds) {
      if (!t) continue;
      const cid = (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(t) : '') || t.id || `${t.artist}-${t.title}`;
      if (!seedMap.has(cid)) {
        seedMap.set(cid, {
          artist: t.artist || '',
          title: t.title || '',
          id: t.id || cid,
          weight: 3
        });
      }
    }
    const seeds = Array.from(seedMap.values());

    const avoid = {
      ids: state.favorites.map(t => t && t.id).filter(Boolean),
      keys: state.favorites.map(t => t && (typeof getTrackNormalizedKey === 'function' ? getTrackNormalizedKey(t.artist, t.title) : `${t.artist} - ${t.title}`)).filter(Boolean)
    };

    const refreshBtn = document.getElementById('btn-refresh-favorites-recs');
    if (refreshBtn && forceRefresh) refreshBtn.classList.add('is-refreshing');
    let recs = [];
    try {
      const port = state.serverPort || 38472;
      const res = await fetch(`http://127.0.0.1:${port}/api/vibe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seeds, avoid, limit: 10, refresh: forceRefresh })
      });
      const data = await res.json();
      if (data && data.success && Array.isArray(data.tracks)) {
        const existingIds = new Set(state.favorites.map(t => t && t.id).filter(Boolean));
        const existingCanon = new Set(state.favorites.map(t => t && (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(t) : t.id)).filter(Boolean));
        const existingKeys = new Set(state.favorites.map(t => t && (typeof getTrackNormalizedKey === 'function' ? getTrackNormalizedKey(t.artist, t.title) : '')).filter(Boolean));

        recs = data.tracks.filter(t => {
          if (!t) return false;
          const cid = typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(t) : t.id;
          const k = typeof getTrackNormalizedKey === 'function' ? getTrackNormalizedKey(t.artist, t.title) : '';
          if (t.id && existingIds.has(t.id)) return false;
          if (cid && existingCanon.has(cid)) return false;
          if (k && existingKeys.has(k)) return false;
          return true;
        }).slice(0, 10);
      }
    } catch (err) {
      console.error('Failed to fetch favorites recommendations', err);
    } finally {
      if (refreshBtn && forceRefresh) refreshBtn.classList.remove('is-refreshing');
    }

    favoritesRecsCached = recs;
    if (state.currentView === 'favorites') {
      renderFavoritesRecsRows(recs, listEl, sec);
    }
  }

  var btnRefreshFavoritesRecs = document.getElementById('btn-refresh-favorites-recs');
  if (btnRefreshFavoritesRecs) {
    btnRefreshFavoritesRecs.addEventListener('click', () => {
      loadFavoritesRecommendations(true);
    });
  }

  var btnPlayFavorites = document.getElementById('btn-play-favorites');
  if (btnPlayFavorites) {
    btnPlayFavorites.addEventListener('click', () => {
      if (!state.favorites || !state.favorites.length) return;
      const list = sortTracksFor('favorites', state.favorites);
      state.isRadioQueue = false;
      state.queueHistory = [];
      if (state.isShuffle) {
        state.isShuffle = false;
        localStorage.setItem('riff_shuffle', '0');
        if (el.btnShuffle) el.btnShuffle.classList.remove('active');
        const tvkShuffle = document.getElementById('btn-tvk-shuffle');
        if (tvkShuffle) tvkShuffle.classList.remove('active');
      }
      playTrack(list[0], list, 0, 'favorites');
    });
  }

  var btnShuffleFavorites = document.getElementById('btn-shuffle-favorites');
  if (btnShuffleFavorites) {
    btnShuffleFavorites.addEventListener('click', () => {
      if (!state.favorites || !state.favorites.length) return;
      const list = sortTracksFor('favorites', state.favorites);
      const shuffled = typeof window.smartShuffleList === 'function' ? window.smartShuffleList(list) : [...list];
      state.isRadioQueue = false;
      state.queueHistory = [];
      if (!state.isShuffle) {
        state.isShuffle = true;
        localStorage.setItem('riff_shuffle', '1');
        if (el.btnShuffle) el.btnShuffle.classList.add('active');
        const tvkShuffle = document.getElementById('btn-tvk-shuffle');
        if (tvkShuffle) tvkShuffle.classList.add('active');
      }
      playTrack(shuffled[0], shuffled, 0, 'favorites');
    });
  }

  function openFavoritesInAppMenu(e) {
    const items = [
      {
        id: 'rescan-source',
        label: 'Re-search streaming tracks',
        icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M12.0789 2.25C7.28537 2.25 3.34474 5.913 2.96052 10.5833H1.99999C1.69611 10.5833 1.42226 10.7667 1.30652 11.0477C1.19078 11.3287 1.25603 11.6517 1.47175 11.8657L3.15156 13.5324C3.44397 13.8225 3.91564 13.8225 4.20805 13.5324L5.88786 11.8657C6.10358 11.6517 6.16883 11.3287 6.05309 11.0477C5.93735 10.7667 5.6635 10.5833 5.35961 10.5833H4.46677C4.84649 6.75167 8.10476 3.75 12.0789 3.75C14.8484 3.75 17.2727 5.20845 18.6156 7.39279C18.8325 7.74565 19.2944 7.85585 19.6473 7.63892C20.0001 7.42199 20.1103 6.96007 19.8934 6.60721C18.287 3.99427 15.3873 2.25 12.0789 2.25Z"/><path fill="currentColor" d="M20.8411 10.4666C20.5489 10.1778 20.0788 10.1778 19.7867 10.4666L18.1004 12.1333C17.8841 12.3471 17.8183 12.6703 17.9339 12.9517C18.0495 13.233 18.3235 13.4167 18.6277 13.4167H19.5268C19.1455 17.2462 15.8759 20.25 11.8827 20.25C9.10023 20.25 6.66583 18.7903 5.31793 16.6061C5.10039 16.2536 4.6383 16.1442 4.2858 16.3618C3.93331 16.5793 3.8239 17.0414 4.04143 17.3939C5.65404 20.007 8.56403 21.75 11.8827 21.75C16.6906 21.75 20.6474 18.0892 21.0331 13.4167H22.0001C22.3043 13.4167 22.5783 13.233 22.6939 12.9517C22.8094 12.6703 22.7437 12.3471 22.5273 12.1333L20.8411 10.4666Z"/></svg>',
        action: () => {
          rescanTracksToCurrentPlatform(state.favorites, 'Liked Songs', () => {
            localStorage.setItem('devsize_favorites', JSON.stringify(state.favorites));
            if (state.currentView === 'favorites') renderFavoritesView();
          });
        }
      },
      {
        id: 'download',
        label: 'Download all',
        icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M12 1.25C11.5858 1.25 11.25 1.58579 11.25 2V12.9726L9.56944 11.0119C9.29988 10.6974 8.8264 10.661 8.51191 10.9306C8.19741 11.2001 8.16099 11.6736 8.43056 11.9881L11.4306 15.4881C11.573 15.6543 11.7811 15.75 12 15.75C12.2189 15.75 12.427 15.6543 12.5694 15.4881L15.5694 11.9881C15.839 11.6736 15.8026 11.2001 15.4881 10.9306C15.1736 10.661 14.7001 10.6974 14.4306 11.0119L12.75 12.9726L12.75 2C12.75 1.58579 12.4142 1.25 12 1.25Z" clip-rule="evenodd"/><path fill="currentColor" d="M14.25 9V9.37828C14.9836 9.11973 15.8312 9.2491 16.4642 9.79167C17.4077 10.6004 17.517 12.0208 16.7083 12.9643L13.7083 16.4643C13.2808 16.963 12.6568 17.25 12 17.25C11.3431 17.25 10.7191 16.963 10.2916 16.4643L7.29163 12.9643C6.48293 12.0208 6.5922 10.6004 7.53568 9.79167C8.16868 9.2491 9.01637 9.11973 9.74996 9.37828V9H8C5.17157 9 3.75736 9 2.87868 9.87868C2 10.7574 2 12.1716 2 15V16C2 18.8284 2 20.2426 2.87868 21.1213C3.75736 22 5.17157 22 7.99999 22H16C18.8284 22 20.2426 22 21.1213 21.1213C22 20.2426 22 18.8284 22 16V15C22 12.1716 22 10.7574 21.1213 9.87868C20.2426 9 18.8284 9 16 9H14.25Z"/></svg>',
        action: () => document.getElementById('btn-download-favorites')?.click()
      }
    ];
    showInAppContextMenu(e, items);
  }
  window.openFavoritesInAppMenu = openFavoritesInAppMenu;

  var btnFavoritesMore = document.getElementById('btn-favorites-more');
  if (btnFavoritesMore) {
    btnFavoritesMore.addEventListener('click', (e) => {
      openFavoritesInAppMenu(e);
    });
  }

  var favoritesPlaylistHeader = document.getElementById('favorites-playlist-header');
  if (favoritesPlaylistHeader) {
    favoritesPlaylistHeader.addEventListener('contextmenu', (e) => {
      openFavoritesInAppMenu(e);
    });
  }

  var btnDownloadFavorites = document.getElementById('btn-download-favorites');
  if (btnDownloadFavorites) {
    btnDownloadFavorites.addEventListener('click', () => {
      openDownloadAllModal({ name: 'Liked Songs', tracks: state.favorites });
    });
  }


  function updateHistoryBadge() {
    setNavCount(el.historyCount, state.history.length);
    if (typeof renderSidebarLibraryFeed === 'function') renderSidebarLibraryFeed();
    if (typeof window.refreshCompactSidebarPopovers === 'function') window.refreshCompactSidebarPopovers();
  }

  function renderHistoryView() {
    updateHistoryBadge();
    if (el.historyTracksList) renderTracks(el.historyTracksList, state.history, 'history');
  }


  function updateLocalBadge() {
    setNavCount(el.localCount, (state.localTracks && state.localTracks.length) || 0);
  }

  function refreshNavBadges() {
    if (typeof updateFavoritesBadge === 'function') updateFavoritesBadge();
    if (typeof updateAlbumsCount === 'function') updateAlbumsCount();
    if (typeof updateLocalBadge === 'function') updateLocalBadge();
    if (typeof updateHistoryBadge === 'function') updateHistoryBadge();
    if (typeof updateQueueBadge === 'function') updateQueueBadge();
  }

  function mergeLocalFiles(newTracks) {
    if (!Array.isArray(newTracks) || newTracks.length === 0) return;
    if (!Array.isArray(state.localFiles)) state.localFiles = [];
    if (!Array.isArray(state.localTracks)) state.localTracks = [];

    

    try {
      const removedBlacklist = safeJson('riff_removed_local_paths', []);
      if (Array.isArray(removedBlacklist) && removedBlacklist.length > 0) {
        const addedSet = new Set();
        for (const t of newTracks) {
          if (!t) continue;
          if (t.path) addedSet.add(String(t.path));
          if (t.filePath) addedSet.add(String(t.filePath));
          if (t.url) addedSet.add(String(t.url));
          if (t.id) addedSet.add(String(t.id));
        }
        const updatedBlacklist = removedBlacklist.filter(p => !addedSet.has(String(p)));
        localStorage.setItem('riff_removed_local_paths', JSON.stringify(updatedBlacklist));
      }
    } catch (_) {}

    const existingPaths = new Set(
      [...(state.localFiles || []), ...(state.localTracks || [])]
        .map(t => t.path || t.filePath || t.url)
        .filter(Boolean)
    );
    let added = 0;
    for (const track of newTracks) {
      const p = track && (track.path || track.filePath || track.url);
      if (track && p && !existingPaths.has(p)) {
        state.localFiles.push(track);
        existingPaths.add(p);
        added++;
      }
    }
    state.localTracks = state.localFiles;
    const serialized = JSON.stringify(state.localFiles);
    try {
      localStorage.setItem('riff_local_files', serialized);
      localStorage.setItem('devsize_local_files', serialized);
      localStorage.setItem('riff_local_tracks', serialized);
      localStorage.setItem('devsize_local_tracks', serialized);
      if (typeof saveLocalTracks === 'function') saveLocalTracks();
    } catch (_) {}
    renderLocalFiles();
  }

  async function addLocalFolder() {
    if (!window.electronAPI || !window.electronAPI.pickLocalFolder) return;
    try {
      const tracks = await window.electronAPI.pickLocalFolder();
      if (tracks && tracks.length > 0) {
        mergeLocalFiles(tracks);
      }
    } catch (e) {
      console.warn('Pick local folder error:', e);
    }
  }

  async function addLocalFiles() {
    if (window.electronAPI && window.electronAPI.pickLocalFiles) {
      try {
        const tracks = await window.electronAPI.pickLocalFiles();
        if (tracks && tracks.length > 0) {
          mergeLocalFiles(tracks);
        }
      } catch (e) {
        console.warn('Pick local files error:', e);
      }
    }
  }

  var localRescanDone = false;

  async function renderLocalFiles(forceFetch = false) {
    if (!Array.isArray(state.localFiles)) {
      state.localFiles = safeArray('riff_local_files');
    }

    const removedBlacklist = new Set(safeJson('riff_removed_local_paths', []).map(String));
    const shouldKeepLocal = (t) => {
      if (!t) return false;
      const p = String(t.path || t.filePath || t.url || '');
      const id = String(t.id || '');
      return (!p || !removedBlacklist.has(p)) && (!id || !removedBlacklist.has(id));
    };

    if (removedBlacklist.size > 0) {
      if (Array.isArray(state.localFiles)) state.localFiles = state.localFiles.filter(shouldKeepLocal);
      if (Array.isArray(state.localTracks)) state.localTracks = state.localTracks.filter(shouldKeepLocal);
    }

    if (state.localFiles.length > 0) {
      state.localTracks = state.localFiles;
    } else if (Array.isArray(state.localTracks) && state.localTracks.length > 0) {
      state.localFiles = state.localTracks;
    }

    if (!localRescanDone && window.electronAPI && window.electronAPI.rescanLocalMetadata && state.localFiles.length > 0 && state.localFiles.length <= 150) {
      localRescanDone = true;
      const needRescan = state.localFiles.filter(t => t.path && (forceFetch || !t.thumbnail || t.artist === 'Unknown Artist')).slice(0, 60);
      if (needRescan.length > 0) {
        const paths = needRescan.map(t => t.path);
        window.electronAPI.rescanLocalMetadata(paths).then(rescannedTracks => {
          if (Array.isArray(rescannedTracks) && rescannedTracks.length > 0) {
            const map = new Map(rescannedTracks.filter(shouldKeepLocal).map(t => [t.path, t]));
            let updated = false;
            state.localFiles.forEach((t, i) => {
              if (t.path && map.has(t.path)) {
                const fresh = map.get(t.path);
                state.localFiles[i] = { ...t, ...fresh };
                updated = true;
              }
            });
            if (updated) {
              const serialized = JSON.stringify(state.localFiles);
              localStorage.setItem('riff_local_files', serialized);
              localStorage.setItem('devsize_local_files', serialized);
              localStorage.setItem('riff_local_tracks', serialized);
              localStorage.setItem('devsize_local_tracks', serialized);
              state.localTracks = state.localFiles;
              if (state.currentView === 'local') {
                renderLocalFiles();
              }
            }
          }
        }).catch(err => console.warn('Rescan local metadata error:', err));
      }
    }

    const isAimpMode = localStorage.getItem('riff_local_view_mode') === 'aimp';
    const viewLocalEl = el.viewLocal || document.getElementById('view-local');
    if (viewLocalEl) viewLocalEl.classList.toggle('aimp-local-mode', isAimpMode);

    const localAlbumsRow = el.localAlbumsRow || document.getElementById('local-albums-row');
    if (localAlbumsRow && isAimpMode) {
      localAlbumsRow.style.display = 'none';
      localAlbumsRow.innerHTML = '';
    } else if (localAlbumsRow) {
      const albumMap = new Map();
      (state.localFiles || []).forEach(t => {
        const albName = (t.album || '').trim();
        if (!albName) return;
        if (!albumMap.has(albName)) {
          albumMap.set(albName, {
            name: albName,
            artist: t.artist || '',
            cover: t.cover || t.thumbnail || '',
            tracks: []
          });
        }
        const albObj = albumMap.get(albName);
        if (!albObj.cover && (t.cover || t.thumbnail)) {
          albObj.cover = t.cover || t.thumbnail;
        }
        albObj.tracks.push(t);
      });

      for (const [key, alb] of Array.from(albumMap.entries())) {
        if (!(alb.tracks.length >= 2 || alb.cover)) {
          albumMap.delete(key);
        }
      }

      if (albumMap.size > 0) {
        localAlbumsRow.style.display = 'flex';
        localAlbumsRow.innerHTML = Array.from(albumMap.values()).slice(0, 30).map(alb => {
          const count = alb.tracks.length;
          const sub = alb.artist ? `${escapeHtml(alb.artist)} · ${count} track${count === 1 ? '' : 's'}` : `${count} track${count === 1 ? '' : 's'}`;
          return `
            <div class="search-album-card" role="button" tabindex="0" data-album="${escapeHtml(alb.name)}">
              <div class="search-album-cover-box">
                <div class="search-album-fallback" style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;background:var(--md-sys-color-surface-container-high);">
                  <svg width="48" height="48" viewBox="0 0 24 24" fill="currentColor" style="color:var(--md-sys-color-outline);opacity:0.65;"><circle cx="12" cy="12" r="10" fill="currentColor"/></svg>
                </div>
                ${alb.cover ? `<img class="search-album-cover" src="${escapeHtml(alb.cover)}" alt="${escapeHtml(alb.name)}" loading="lazy" onerror="this.remove()" />` : ''}
              </div>
              <div class="search-album-info">
                <span class="search-album-title" data-tooltip="${escapeHtml(alb.name)}">${escapeHtml(alb.name)}</span>
                <span class="search-album-sub" data-tooltip="${sub}">${sub}</span>
              </div>
            </div>
          `;
        }).join('');

        localAlbumsRow.querySelectorAll('.search-album-card').forEach(card => {
          const albName = card.dataset.album;
          const alb = albumMap.get(albName);
          if (!alb) return;
          const openThisAlbum = () => {
            const sortedTracks = [...alb.tracks].sort((a, b) => (a.trackNumber || 0) - (b.trackNumber || 0));
            openAlbum({
              id: 'local_alb_' + alb.name,
              title: alb.name,
              artist: alb.artist,
              cover: alb.cover,
              tracks: sortedTracks,
              type: 'Local Album'
            });
          };
          card.addEventListener('click', openThisAlbum);
          card.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              openThisAlbum();
            }
          });
        });
      } else {
        localAlbumsRow.style.display = 'none';
        localAlbumsRow.innerHTML = '';
      }
    }

    updateLocalBadge();
    const query = el.localSearchInput ? el.localSearchInput.value.trim().toLowerCase() : '';
    const allTracks = (state.localFiles && state.localFiles.length > 0) ? state.localFiles : (state.localTracks || []);
    let filtered = allTracks;
    if (query) {
      filtered = filtered.filter(t =>
        (t.title && t.title.toLowerCase().includes(query)) ||
        (t.artist && t.artist.toLowerCase().includes(query)) ||
        (t.album && t.album.toLowerCase().includes(query))
      );
    }
    const localSortMode = localStorage.getItem('riff_local_sort') || 'manual';
    if (localSortMode === 'title-asc') {
      filtered = [...filtered].sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    } else if (localSortMode === 'added-desc') {
      filtered = [...filtered].reverse();
    } else if (localSortMode === 'added-asc') {
      filtered = [...filtered];
    }
    const localSortEl = el.localSort || document.getElementById('local-sort');
    if (localSortEl) {
      localSortEl.value = localSortMode;
      const localLabel = document.getElementById('local-sort-label');
      const localMenu = document.getElementById('local-sort-menu');
      if (localMenu) {
        localMenu.querySelectorAll('.m3-dropdown-option').forEach(opt => {
          const isSel = opt.dataset.value === localSortMode;
          opt.classList.toggle('selected', isSel);
          if (isSel && localLabel) localLabel.textContent = opt.textContent;
        });
      }
    }
    if (el.localSubtitle) {
      const totalSec = allTracks.reduce((acc, t) => acc + (Number(t && t.duration) || 0), 0);
      const durStr = totalSec > 0 && typeof formatPlaylistDuration === 'function' ? ` • ${formatPlaylistDuration(totalSec)}` : '';
      el.localSubtitle.textContent = (query
        ? `${filtered.length} of ${allTracks.length} tracks`
        : `${allTracks.length} tracks`) + durStr;
    }
    if (el.localTracksList) {
      let aimpGridEl = document.getElementById('local-aimp-grid');
      if (!aimpGridEl && el.localTracksList.parentElement) {
        aimpGridEl = document.createElement('div');
        aimpGridEl.id = 'local-aimp-grid';
        el.localTracksList.parentElement.appendChild(aimpGridEl);
      }
      if (allTracks.length === 0) {
        if (aimpGridEl) {
          aimpGridEl.style.display = 'none';
          aimpGridEl.classList.remove('aimp-local-grid');
          aimpGridEl.innerHTML = '';
        }
        el.localTracksList.style.display = '';
        el.localTracksList.classList.remove('aimp-local-grid');
        el.localTracksList.style.removeProperty('padding-top');
        el.localTracksList.style.removeProperty('padding-bottom');
        el.localTracksList.innerHTML = `
          <div class="empty-hint" style="display:flex;flex-direction:column;align-items:center;gap:12px;">
            <span>No local tracks in library yet.</span>
            <div style="display:inline-flex;align-items:center;gap:10px;">
              <button class="btn-pill-primary" id="btn-add-local-files-empty">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M12.0205 3.25C12.4347 3.25005 12.7705 3.58582 12.7705 4V11.25H20C20.4142 11.25 20.75 11.5858 20.75 12C20.75 12.4142 20.4142 12.75 20 12.75H12.7705V20C12.7705 20.4142 12.4347 20.75 12.0205 20.75C11.6063 20.75 11.2705 20.4142 11.2705 20V12.75H4C3.58579 12.75 3.25 12.4142 3.25 12C3.25 11.5858 3.58579 11.25 4 11.25H11.2705V4C11.2705 3.58579 11.6063 3.25 12.0205 3.25Z"/></svg>
                Add files
              </button>
              <button class="btn-outline-pill" id="btn-add-local-folder-empty" type="button" style="display:inline-flex;align-items:center;gap:6px;"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M2.06935 5.00839C2 5.37595 2 5.81722 2 6.69975V13.75C2 17.5212 2 19.4069 3.17157 20.5784C4.34315 21.75 6.22876 21.75 10 21.75H14C17.7712 21.75 19.6569 21.75 20.8284 20.5784C22 19.4069 22 17.5212 22 13.75V11.5479C22 8.91554 22 7.59935 21.2305 6.74383C21.1598 6.66514 21.0849 6.59024 21.0062 6.51946C20.1506 5.75 18.8345 5.75 16.2021 5.75H15.8284C14.6747 5.75 14.0979 5.75 13.5604 5.59678C13.2651 5.5126 12.9804 5.39471 12.7121 5.24543C12.2237 4.97367 11.8158 4.56578 11 3.75L10.4497 3.19975C10.1763 2.92633 10.0396 2.78961 9.89594 2.67051C9.27652 2.15704 8.51665 1.84229 7.71557 1.76738C7.52976 1.75 7.33642 1.75 6.94975 1.75C6.06722 1.75 5.62595 1.75 5.25839 1.81935C3.64031 2.12464 2.37464 3.39031 2.06935 5.00839ZM12 11C12.4142 11 12.75 11.3358 12.75 11.75V13H14C14.4142 13 14.75 13.3358 14.75 13.75C14.75 14.1642 14.4142 14.5 14 14.5H12.75V15.75C12.75 16.1642 12.4142 16.5 12 16.5C11.5858 16.5 11.25 16.1642 11.25 15.75V14.5H10C9.58579 14.5 9.25 14.1642 9.25 13.75C9.25 13.3358 9.58579 13 10 13H11.25V11.75C11.25 11.3358 11.5858 11 12 11Z" clip-rule="evenodd"/></svg><span>Add folder</span></button>
            </div>
          </div>`;
        const emptyBtn = el.localTracksList.querySelector('#btn-add-local-files-empty');
        if (emptyBtn) emptyBtn.addEventListener('click', addLocalFiles);
        const emptyFolderBtn = el.localTracksList.querySelector('#btn-add-local-folder-empty');
        if (emptyFolderBtn) emptyFolderBtn.addEventListener('click', addLocalFolder);
      } else if (isAimpMode && aimpGridEl) {
        el.localTracksList.style.display = 'none';
        el.localTracksList.classList.remove('aimp-local-grid');
        el.localTracksList.style.removeProperty('padding-top');
        el.localTracksList.style.removeProperty('padding-bottom');
        el.localTracksList._virtualTracks = null;
        el.localTracksList._lastStartIndex = -1;
        el.localTracksList._lastEndIndex = -1;
        el.localTracksList.innerHTML = '';

        aimpGridEl.style.display = '';
        aimpGridEl.innerHTML = '';
        if (filtered.length === 0) {
          aimpGridEl.classList.remove('aimp-local-grid');
          aimpGridEl.innerHTML = `<div class="empty-hint">${escapeHtml(typeof t === 'function' ? t('No matching tracks') : 'No matching tracks')}</div>`;
        } else {
          aimpGridEl.classList.add('aimp-local-grid');
          const currentCanonicalId = state.currentTrack && typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(state.currentTrack) : '';
          const frag = document.createDocumentFragment();
          filtered.forEach((track, idx) => {
            if (!track) return;
            if (typeof applyTrackRenames === 'function') applyTrackRenames(track);
            const thumb = typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(track) : (track.cover || track.thumbnail || '');
            const canonicalId = typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(track) : String(track.id || '');
            const durText = Number(track.duration) > 0 && typeof formatDuration === 'function' ? formatDuration(track.duration) : '';
            const yearText = track.year ? String(track.year).trim() : '';
            let extText = String(track.format || track.ext || track.codec || '').replace(/^\./, '').trim().toUpperCase();
            if (!extText) {
              const rawPath = String(track.path || track.filePath || track.filename || '');
              const extMatch = rawPath.match(/\.([a-zA-Z0-9]{2,5})(?:[?#].*)?$/);
              if (extMatch) extText = extMatch[1].toUpperCase();
            }
            const metaParts = [durText, yearText, extText].filter(Boolean);
            const metaText = metaParts.length > 0 ? metaParts.join(' · ') : (track.album ? String(track.album).trim() : 'Local');

            const card = document.createElement('div');
            card.className = 'aimp-local-card' + (currentCanonicalId && canonicalId === currentCanonicalId ? ' playing' : '');
            card.role = 'button';
            card.tabIndex = 0;
            card._trackData = track;
            card.dataset.trackIndex = String(idx);
            card.dataset.canonicalId = canonicalId;
            card.setAttribute('data-tooltip', `${track.title || 'Unknown Title'}${track.artist ? ' — ' + track.artist : ''}`);
            card.innerHTML = `
              <div class="aimp-card-cover-wrap">
                <div class="aimp-card-cover-fallback">
                  <svg width="36" height="36" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M4.92893 19.0711C8.83418 22.9763 15.1658 22.9763 19.0711 19.0711C22.9763 15.1658 22.9763 8.83418 19.0711 4.92893C15.1658 1.02369 8.83418 1.02369 4.92893 4.92893C1.02369 8.83418 1.02369 15.1658 4.92893 19.0711ZM17.1265 6.87348C16.8336 6.58058 16.3588 6.58058 16.0659 6.87348C15.773 7.16637 15.773 7.64124 16.0659 7.93414C18.3114 10.1797 18.3114 13.8203 16.0659 16.0659C15.773 16.3588 15.773 16.8336 16.0659 17.1265C16.3588 17.4194 16.8336 17.4194 17.1265 17.1265C19.9578 14.2952 19.9578 9.70478 17.1265 6.87348ZM9.34835 9.34835C10.8128 7.88388 13.1872 7.88388 14.6517 9.34835C16.1161 10.8128 16.1161 13.1872 14.6517 14.6517C13.1872 16.1161 10.8128 16.1161 9.34835 14.6517C7.88388 13.1872 7.88388 10.8128 9.34835 9.34835ZM10.409 10.409C11.2877 9.53033 12.7123 9.53033 13.591 10.409C14.4697 11.2877 14.4697 12.7123 13.591 13.591C12.7123 14.4697 11.2877 14.4697 10.409 13.591C9.53033 12.7123 9.53033 11.2877 10.409 10.409ZM7.93414 7.93414C8.22703 7.64124 8.22703 7.16637 7.93414 6.87348C7.64124 6.58058 7.16637 6.58058 6.87348 6.87348C4.04217 9.70478 4.04217 14.2952 6.87348 17.1265C7.16637 17.4194 7.64124 17.4194 7.93414 17.1265C8.22703 16.8336 8.22703 16.3588 7.93414 16.0659C5.68862 13.8203 5.68862 10.1797 7.93414 7.93414Z" clip-rule="evenodd"/></svg>
                </div>
                ${thumb ? `<img class="aimp-card-cover" src="${escapeHtml(thumb)}" alt="${escapeHtml(track.title || '')}" loading="lazy" decoding="async" onerror="this.remove()">` : ''}
                <button type="button" class="aimp-card-more-btn" aria-label="More options" data-tooltip="More options">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>
                </button>
              </div>
              <div class="aimp-card-info">
                <div class="aimp-card-title">${escapeHtml(track.title || 'Unknown Title')}</div>
                <div class="aimp-card-artist">${escapeHtml(track.artist || 'Unknown Artist')}</div>
                <div class="aimp-card-meta">${escapeHtml(metaText)}</div>
              </div>
            `;

            const moreBtn = card.querySelector('.aimp-card-more-btn');
            if (moreBtn) {
              moreBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (typeof openTrackContextMenu === 'function') {
                  openTrackContextMenu(e, track, { row: card, index: idx });
                }
              });
            }

            card.addEventListener('click', (e) => {
              if (e.target.closest('.aimp-card-more-btn')) return;
              if (typeof setExact === 'function') setExact(null);
              if (typeof playTrack === 'function') {
                playTrack(track, filtered, idx, 'local');
              }
              aimpGridEl.querySelectorAll('.aimp-local-card.playing').forEach(c => c.classList.remove('playing'));
              card.classList.add('playing');
            });

            card.addEventListener('keydown', (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                card.click();
              }
            });

            card.addEventListener('contextmenu', (e) => {
              if (typeof openTrackContextMenu === 'function') {
                openTrackContextMenu(e, track, { row: card, index: idx });
              }
            });

            frag.appendChild(card);
          });
          aimpGridEl.appendChild(frag);
        }
      } else {
        if (aimpGridEl) {
          aimpGridEl.style.display = 'none';
          aimpGridEl.classList.remove('aimp-local-grid');
          aimpGridEl.innerHTML = '';
        }
        el.localTracksList.style.display = '';
        el.localTracksList.classList.remove('aimp-local-grid');
        el.localTracksList._lastStartIndex = -1;
        el.localTracksList._lastEndIndex = -1;
        el.localTracksList.innerHTML = '';
        renderTracks(el.localTracksList, filtered, 'local');
      }
    }
  }

  var renderLocalTracks = renderLocalFiles;
  window.renderLocalTracks = renderLocalTracks;
  var renderLocalView = renderLocalFiles;
  window.renderLocalFiles = renderLocalFiles;
  window.renderLocalView = renderLocalView;

  var btnToggleLocalSearch = document.getElementById('btn-toggle-local-search');
  var localSearchBox = document.getElementById('local-search-box');
  if (btnToggleLocalSearch && localSearchBox) {
    btnToggleLocalSearch.addEventListener('click', () => {
      const isOpen = localSearchBox.classList.toggle('open');
      if (isOpen) {
        if (el.localSearchInput) el.localSearchInput.focus();
      } else {
        if (el.localSearchInput) {
          el.localSearchInput.value = '';
          renderLocalFiles(false);
        }
      }
    });
  }
  if (el.localSearchInput) {
    el.localSearchInput.addEventListener('input', () => renderLocalView(false));
    if (localSearchBox) {
      el.localSearchInput.addEventListener('blur', () => {
        if (!el.localSearchInput.value.trim()) {
          localSearchBox.classList.remove('open');
        }
      });
    }
  }

  var localSortSelect = document.getElementById('local-sort');
  if (localSortSelect) {
    localSortSelect.value = localStorage.getItem('riff_local_sort') || 'manual';
    localSortSelect.addEventListener('change', () => {
      const val = localSortSelect.value;
      localStorage.setItem('riff_local_sort', val);
      renderLocalFiles(false);
    });
    setupSortDropdown('local-sort-dropdown', 'local-sort-trigger', 'local-sort-menu', 'local-sort-label', localSortSelect);
  }

  var btnRescanLocal = document.getElementById('btn-rescan-local');
  if (btnRescanLocal) {
    btnRescanLocal.addEventListener('click', () => {
      localRescanDone = false;
      renderLocalFiles(true);
    });
  }

  async function importLocalFiles() {
    if (!window.electronAPI || !window.electronAPI.importAudioFiles) return;
    try {
      const items = await window.electronAPI.importAudioFiles();
      if (!items || items.length === 0) return;

      await fetch(`http://127.0.0.1:${state.serverPort}/api/library-add`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items })
      });

      if (state.currentView === 'local') renderLocalView(true);

      let idx = 0;
      async function worker() {
        while (idx < items.length) {
          const item = items[idx++];
          if (!item || !item.id) continue;
          await new Promise(resolve => {
            const url = `http://127.0.0.1:${state.serverPort}/api/library-file?id=${encodeURIComponent(item.id)}`;
            const a = new Audio(url);
            a.preload = 'metadata';
            let done = false;
            const finish = () => {
              if (done) return;
              done = true;
              a.src = '';
              resolve();
            };
            a.onloadedmetadata = async () => {
              const dur = Math.round(a.duration || 0);
              if (dur > 0) {
                try {
                  await fetch(`http://127.0.0.1:${state.serverPort}/api/library-update`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ id: item.id, duration: dur })
                  });
                } catch (e) {}
              }
              finish();
            };
            a.onerror = () => finish();
            setTimeout(finish, 5000);
          });
        }
      }
      await Promise.all([worker(), worker()]);

      await renderLocalView(true);
    } catch (e) {
      console.warn('Import audio files error:', e);
    }
  }

  function proxiedThumb(src) {
    if (!src || typeof src !== 'string') return '';
    return src;
  }

  function getTrackThumbUrl(track) {
    if (!track) return '';
    const o = getTrackArt(track).cover;
    if (o) return proxiedThumb(o, track);
    if (track.localThumbnail) return track.localThumbnail;
    const base = track.thumbnail || track.cover || track.image || track.artworkUrl || '';
    if (base) return proxiedThumb(base, track);
    if (track.id && /^[a-zA-Z0-9_-]{11}$/.test(track.id)) {
      return `https://i.ytimg.com/vi/${track.id}/hqdefault.jpg`;
    }
    return '';
  }


  function renderPlaylistCover(container, playlist, size = 64) {
    if (!container) return;
    container.innerHTML = '';
    container.classList.add('playlist-cover-art');

    function renderFallback() {
      container.innerHTML = '';
      container.classList.remove('cover-single', 'cover-empty');
      const tracks = (playlist && playlist.tracks) ? playlist.tracks : [];
      let firstThumb = null;
      for (const t of tracks) {
        const src = getTrackThumbUrl(t);
        if (src) {
          firstThumb = src;
          break;
        }
      }

      if (firstThumb) {
        container.classList.add('cover-single');
        const img = document.createElement('img');
        img.className = 'cover-single-img';
        img.src = firstThumb;
        img.alt = '';
        img.loading = 'lazy';
        img.decoding = 'async';
        img.style.objectFit = 'cover';
        img.onerror = () => {
          container.classList.remove('cover-single');
          container.classList.add('cover-empty');
          container.innerHTML = `<svg width="${Math.round(size * 0.45)}" height="${Math.round(size * 0.45)}" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M13.75 2C13.75 1.58579 13.4142 1.25 13 1.25C12.5858 1.25 12.25 1.58579 12.25 2V14.5359C11.4003 13.7384 10.2572 13.25 9 13.25C6.37665 13.25 4.25 15.3766 4.25 18C4.25 20.6234 6.37665 22.75 9 22.75C11.6234 22.75 13.75 20.6234 13.75 18V6.243C14.9875 7.77225 16.8795 8.75 19 8.75C19.4142 8.75 19.75 8.41421 19.75 8C19.75 7.58579 19.4142 7.25 19 7.25C16.1005 7.25 13.75 4.8995 13.75 2Z"/></svg>`;
        };
        container.appendChild(img);
      } else {
        container.classList.add('cover-empty');
        container.innerHTML = `
          <svg width="${Math.round(size * 0.45)}" height="${Math.round(size * 0.45)}" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M13.75 2C13.75 1.58579 13.4142 1.25 13 1.25C12.5858 1.25 12.25 1.58579 12.25 2V14.5359C11.4003 13.7384 10.2572 13.25 9 13.25C6.37665 13.25 4.25 15.3766 4.25 18C4.25 20.6234 6.37665 22.75 9 22.75C11.6234 22.75 13.75 20.6234 13.75 18V6.243C14.9875 7.77225 16.8795 8.75 19 8.75C19.4142 8.75 19.75 8.41421 19.75 8C19.75 7.58579 19.4142 7.25 19 7.25C16.1005 7.25 13.75 4.8995 13.75 2Z"/></svg>
        `;
      }
    }

    if (playlist && playlist.cover && typeof playlist.cover === 'string' && playlist.cover.trim()) {
      let cleanCoverUrl = playlist.cover.trim();
      if (/lh3\.googleusercontent\.com|yt3\.ggpht\.com/i.test(cleanCoverUrl)) {
        cleanCoverUrl = cleanCoverUrl.replace(/=w\d+-h\d+[^&?]*/i, '=w544-h544-l90-rj').replace(/=s\d+[^&?]*/i, '=s544');
      }
      container.classList.add('cover-single');
      const img = document.createElement('img');
      img.className = 'cover-single-img';
      img.src = cleanCoverUrl;
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.style.objectFit = 'cover';
      img.style.objectPosition = 'center';
      img.onerror = () => {
        renderFallback();
      };
      container.appendChild(img);
      return;
    }

    renderFallback();
  }

  var FOLDER_STORAGE_KEY = typeof PLAYLIST_FOLDERS_KEY !== 'undefined' ? PLAYLIST_FOLDERS_KEY : 'riff_playlist_folders';
  var SOLAR_FOLDER_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M2.06935 5.00839C2 5.37595 2 5.81722 2 6.69975V13.75C2 17.5212 2 19.4069 3.17157 20.5784C4.34315 21.75 6.22876 21.75 10 21.75H14C17.7712 21.75 19.6569 21.75 20.8284 20.5784C22 19.4069 22 17.5212 22 13.75V11.5479C22 8.91554 22 7.59935 21.2305 6.74383C21.1598 6.66514 21.0849 6.59024 21.0062 6.51946C20.1506 5.75 18.8345 5.75 16.2021 5.75H15.8284C14.6747 5.75 14.0979 5.75 13.5604 5.59678C13.2651 5.5126 12.9804 5.39471 12.7121 5.24543C12.2237 4.97367 11.8158 4.56578 11 3.75L10.4497 3.19975C10.1763 2.92633 10.0396 2.78961 9.89594 2.67051C9.27652 2.15704 8.51665 1.84229 7.71557 1.76738C7.52976 1.75 7.33642 1.75 6.94975 1.75C6.06722 1.75 5.62595 1.75 5.25839 1.81935C3.64031 2.12464 2.37464 3.39031 2.06935 5.00839Z"/></svg>';
  var SOLAR_FOLDER_ADD_SVG = '<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M2.06935 5.00839C2 5.37595 2 5.81722 2 6.69975V13.75C2 17.5212 2 19.4069 3.17157 20.5784C4.34315 21.75 6.22876 21.75 10 21.75H14C17.7712 21.75 19.6569 21.75 20.8284 20.5784C22 19.4069 22 17.5212 22 13.75V11.5479C22 8.91554 22 7.59935 21.2305 6.74383C21.1598 6.66514 21.0849 6.59024 21.0062 6.51946C20.1506 5.75 18.8345 5.75 16.2021 5.75H15.8284C14.6747 5.75 14.0979 5.75 13.5604 5.59678C13.2651 5.5126 12.9804 5.39471 12.7121 5.24543C12.2237 4.97367 11.8158 4.56578 11 3.75L10.4497 3.19975C10.1763 2.92633 10.0396 2.78961 9.89594 2.67051C9.27652 2.15704 8.51665 1.84229 7.71557 1.76738C7.52976 1.75 7.33642 1.75 6.94975 1.75C6.06722 1.75 5.62595 1.75 5.25839 1.81935C3.64031 2.12464 2.37464 3.39031 2.06935 5.00839ZM12 11C12.4142 11 12.75 11.3358 12.75 11.75V13H14C14.4142 13 14.75 13.3358 14.75 13.75C14.75 14.1642 14.4142 14.5 14 14.5H12.75V15.75C12.75 16.1642 12.4142 16.5 12 16.5C11.5858 16.5 11.25 16.1642 11.25 15.75V14.5H10C9.58579 14.5 9.25 14.1642 9.25 13.75C9.25 13.3358 9.58579 13 10 13H11.25V11.75C11.25 11.3358 11.5858 11 12 11Z" clip-rule="evenodd"/></svg>';
  var SOLAR_CHEVRON_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M8.51192 4.43057C8.82641 4.161 9.29989 4.19743 9.56946 4.51192L15.5695 11.5119C15.8102 11.7928 15.8102 12.2072 15.5695 12.4881L9.56946 19.4881C9.29989 19.8026 8.82641 19.839 8.51192 19.5695C8.19743 19.2999 8.161 18.8264 8.43057 18.5119L14.0122 12L8.43057 5.48811C8.161 5.17361 8.19743 4.70014 8.51192 4.43057Z"/></svg>';
  var SOLAR_CHECK_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M18.4697 6.46967C18.7626 6.17678 19.2373 6.17678 19.5302 6.46967C19.8231 6.76256 19.8231 7.23732 19.5302 7.53022L9.53022 17.5302C9.23732 17.8231 8.76256 17.8231 8.46967 17.5302L4.46967 13.5302C4.17678 13.2373 4.17678 12.7626 4.46967 12.4697C4.76256 12.1768 5.23732 12.1768 5.53022 12.4697L8.99994 15.9394L18.4697 6.46967Z"/></svg>';
  var SOLAR_PEN_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M13.94 5L19 10.06L9.062 20a2.25 2.25 0 0 1-.999.58l-5.116 1.395a.75.75 0 0 1-.92-.921l1.395-5.116a2.25 2.25 0 0 1 .58-.999L13.938 5zm7.09-2.03a3.578 3.578 0 0 1 0 5.06l-.97.97L15 3.94l.97-.97a3.578 3.578 0 0 1 5.06 0z"/></svg>';
  var SOLAR_TRASH_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M9.1709 4C9.58273 2.83481 10.694 2 12.0002 2C13.3064 2 14.4177 2.83481 14.8295 4H18.5002C18.9144 4 19.2502 4.33579 19.2502 4.75C19.2502 5.16421 18.9144 5.5 18.5002 5.5H5.5002C5.08598 5.5 4.7502 5.16421 4.7502 4.75C4.7502 4.33579 5.08598 4 5.5002 4H9.1709ZM6.5 7.5H17.5L16.7124 18.5262C16.5724 20.4868 14.9412 22 12.9756 22H11.0244C9.05882 22 7.42764 20.4868 7.2876 18.5262L6.5 7.5Z"/></svg>';
  var SOLAR_PLAY_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="currentColor" class="solar solar-play-bold"><path d="M20.4086 9.35258C22.5305 10.5065 22.5305 13.4935 20.4086 14.6474L7.59662 21.6145C5.53435 22.736 3 21.2763 3 18.9671L3 5.0329C3 2.72368 5.53435 1.26402 7.59661 2.38548L20.4086 9.35258Z" fill="currentColor"/></svg>';
  var SOLAR_CLOSE_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M18.4765 4.46967C18.7694 4.17683 19.2442 4.1768 19.5371 4.46967C19.8299 4.76255 19.8299 5.23734 19.5371 5.53022L13.0634 12.0029L19.5302 18.4697C19.823 18.7626 19.8231 19.2374 19.5302 19.5302C19.2374 19.8231 18.7626 19.823 18.4697 19.5302L12.0029 13.0634L5.53705 19.5302C5.24417 19.823 4.76938 19.823 4.47651 19.5302C4.18363 19.2373 4.18367 18.7626 4.47651 18.4697L10.9423 12.0029L4.46967 5.53022C4.17678 5.23732 4.17678 4.76256 4.46967 4.46967C4.76256 4.17678 5.23732 4.17678 5.53022 4.46967L12.0029 10.9423L18.4765 4.46967Z"/></svg>';
  var SOLAR_GALLERY_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M2 12C2 7.28595 2 4.92893 3.46447 3.46447C4.92893 2 7.28595 2 12 2C16.714 2 19.0711 2 20.5355 3.46447C22 4.92893 22 7.28595 20.5355 20.5355C19.0711 22 16.714 22 12 22C7.28595 22 4.92893 22 3.46447 20.5355C2 19.0711 2 16.714 2 12ZM16 10C17.1046 10 18 9.10457 18 8C18 6.89543 17.1046 6 16 6C14.8954 6 14 6.89543 14 8C14 9.10457 14.8954 10 16 10ZM4.5 16.5C4.5 17.3284 5.17157 18 6 18H18C18.8284 18 19.5 17.3284 19.5 16.5C19.5 16.1211 19.357 15.756 19.0997 15.4777L16.3204 12.4706C15.7644 11.869 14.8286 11.8256 14.2194 12.3738L12.6604 13.7769C12.0637 14.3139 11.1476 14.2738 10.6003 13.6867L8.91827 11.882C8.32924 11.2499 7.33573 11.2244 6.71452 11.8256L4.95645 13.5269C4.66473 13.8092 4.5 14.1977 4.5 14.6036V16.5Z"/></svg>';
  var pendingRenameFolderId = null;

  (function injectPlaylistFolderStyles() {
    if (document.getElementById('riff-playlist-folders-style')) return;
    const style = document.createElement('style');
    style.id = 'riff-playlist-folders-style';
    style.textContent = [
      '.pl-folder-group{display:flex;flex-direction:column;border-radius:10px;transition:background 160ms ease;font-family:var(--font-ui,"Inter",system-ui,-apple-system,"Segoe UI",sans-serif);}',
      '.pl-folder-group.pl-folder-drop-target{background:color-mix(in srgb,var(--md-sys-color-primary) 16%,transparent);}',
      '.pl-folder-header{cursor:pointer;user-select:none;border-radius:10px;display:flex;align-items:center;transition:background 160ms ease;}',
      '.pl-folder-header:hover{background:color-mix(in srgb,var(--md-sys-color-on-surface) 8%,transparent);}',
      '.pl-folder-drawer .pl-folder-header{gap:10px;padding:6px 8px;}',
      '.pl-folder-icon-box{position:relative;overflow:hidden;display:flex;align-items:center;justify-content:center;border-radius:8px;background:color-mix(in srgb,var(--md-sys-color-primary) 14%,var(--md-sys-color-surface-container-high,rgba(255,255,255,0.06)));color:var(--md-sys-color-primary);flex-shrink:0;}',
      '.pl-folder-icon-box.has-cover{background:var(--md-sys-color-surface-container-high,rgba(255,255,255,0.06));}',
      '.pl-folder-icon-box.has-cover > svg{display:none;}',
      '.pl-folder-cover-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:inherit;display:block;}',
      '.pl-folder-chevron{margin-left:auto;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;color:var(--md-sys-color-on-surface-variant);flex-shrink:0;transform:rotate(90deg);transition:transform 200ms cubic-bezier(0.2,0,0,1),color 160ms ease;}',
      '.pl-folder-group.is-collapsed .pl-folder-chevron{transform:rotate(0deg);}',
      '.pl-folder-collapse-wrap{display:grid;grid-template-rows:1fr;opacity:1;transition:grid-template-rows 220ms cubic-bezier(0.2,0,0,1),opacity 180ms ease;}',
      '.pl-folder-group.is-collapsed .pl-folder-collapse-wrap{grid-template-rows:0fr;opacity:0;pointer-events:none;}',
      '.pl-folder-children{overflow:hidden;min-height:0;padding-left:14px;display:flex;flex-direction:column;gap:2px;}',
      '.pl-folder-empty{padding:8px 10px;font-size:calc(12px * var(--font-scale,1));color:var(--md-sys-color-on-surface-variant);opacity:0.65;border-radius:8px;user-select:none;}',
      '.pl-folder-rename-input{appearance:none;border:none;outline:none;width:100%;padding:2px 6px;margin:-2px -6px;border-radius:6px;background:color-mix(in srgb,var(--md-sys-color-on-surface) 11%,transparent);color:var(--md-sys-color-on-surface);font-family:var(--font-ui,"Inter",system-ui,-apple-system,"Segoe UI",sans-serif);font-size:inherit;font-weight:500;line-height:1.3;}',
      '.pl-dragging-item{opacity:0.45;}',
      '.pl-root-drop-active{background:color-mix(in srgb,var(--md-sys-color-primary) 8%,transparent);border-radius:10px;}',
      '.pl-drag-ghost{position:fixed;z-index:99999;pointer-events:none;padding:7px 12px;border-radius:8px;background:var(--md-sys-color-surface-container-highest,#282a2e);color:var(--md-sys-color-on-surface,#fff);font-family:var(--font-ui,"Inter",system-ui,-apple-system,"Segoe UI",sans-serif);font-size:13px;font-weight:500;max-width:210px;overflow:hidden;text-overflow:clip;white-space:nowrap;-webkit-mask-image:linear-gradient(to right,#000 calc(100% - 22px),transparent 100%);mask-image:linear-gradient(to right,#000 calc(100% - 22px),transparent 100%);}',
      '.pl-folder-edit-backdrop{position:fixed;inset:0;z-index:10050;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(0,0,0,0.52);backdrop-filter:blur(10px);opacity:0;transition:opacity 180ms ease;font-family:var(--font-ui,"Inter",system-ui,-apple-system,"Segoe UI",sans-serif);}',
      '.pl-folder-edit-backdrop.open{opacity:1;}',
      '.pl-folder-edit-modal{width:100%;max-width:420px;border-radius:22px;background:var(--md-sys-color-surface-container-solid,#1b1b1b);color:var(--md-sys-color-on-surface-solid,#e2e2e2);padding:20px;display:flex;flex-direction:column;gap:16px;transform:translateY(8px) scale(0.98);transition:transform 200ms cubic-bezier(0.2,0,0,1);}',
      '.pl-folder-edit-backdrop.open .pl-folder-edit-modal{transform:translateY(0) scale(1);}',
      '.pl-folder-edit-head{display:flex;align-items:center;justify-content:space-between;gap:12px;}',
      '.pl-folder-edit-title{font-size:16px;font-weight:600;font-variation-settings:"wght" 600;letter-spacing:-0.01em;color:var(--md-sys-color-on-surface-solid,#e2e2e2);}',
      '.pl-folder-edit-close{appearance:none;border:none;outline:none;width:30px;height:30px;border-radius:10px;background:transparent;color:var(--md-sys-color-on-surface-variant);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;transition:background 150ms ease,color 150ms ease;}',
      '.pl-folder-edit-close:hover{background:color-mix(in srgb,var(--md-sys-color-on-surface) 9%,transparent);color:var(--md-sys-color-on-surface);}',
      '.pl-folder-edit-body{display:flex;flex-direction:column;gap:14px;}',
      '.pl-folder-edit-top{display:flex;align-items:flex-start;gap:14px;}',
      '.pl-folder-edit-preview{position:relative;width:108px;height:108px;border-radius:14px;overflow:hidden;flex-shrink:0;display:flex;align-items:center;justify-content:center;background:color-mix(in srgb,var(--md-sys-color-primary) 14%,var(--md-sys-color-surface-container-high-solid,#232323));color:var(--md-sys-color-primary);cursor:pointer;user-select:none;}',
      '.pl-folder-edit-preview > svg{width:38px;height:38px;}',
      '.pl-folder-edit-preview.has-cover{background:var(--md-sys-color-surface-container-high-solid,#232323);}',
      '.pl-folder-edit-preview.has-cover > svg{display:none;}',
      '.pl-folder-edit-preview-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:none;}',
      '.pl-folder-edit-preview.has-cover .pl-folder-edit-preview-img{display:block;}',
      '.pl-folder-edit-preview-overlay{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.48);color:#fff;opacity:0;transition:opacity 160ms ease;}',
      '.pl-folder-edit-preview:hover .pl-folder-edit-preview-overlay{opacity:1;}',
      '.pl-folder-edit-fields{flex:1;min-width:0;display:flex;flex-direction:column;gap:8px;}',
      '.pl-folder-edit-label{font-size:12px;font-weight:500;font-variation-settings:"wght" 500;color:var(--md-sys-color-on-surface-variant-solid,#a8a8a8);margin-bottom:-4px;}',
      '.pl-folder-edit-input{appearance:none;border:none;outline:none;width:100%;box-sizing:border-box;padding:10px 12px;border-radius:11px;background:color-mix(in srgb,var(--md-sys-color-surface-container-highest-solid,#2a2a2a) 94%,var(--md-sys-color-on-surface-solid,#e2e2e2) 6%);color:var(--md-sys-color-on-surface-solid,#e2e2e2);font-family:var(--font-ui,"Inter",system-ui,-apple-system,"Segoe UI",sans-serif);font-size:13px;font-weight:500;font-variation-settings:"wght" 500;transition:background 150ms ease;}',
      '.pl-folder-edit-input:focus{background:color-mix(in srgb,var(--md-sys-color-surface-container-highest-solid,#2a2a2a) 86%,var(--md-sys-color-on-surface-solid,#e2e2e2) 14%);}',
      '.pl-folder-edit-input::placeholder{color:color-mix(in srgb,var(--md-sys-color-on-surface-variant-solid,#a0a0a0) 88%,transparent);}',
      '.pl-folder-edit-cover-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}',
      '.pl-folder-edit-footer{display:flex;align-items:center;justify-content:flex-end;gap:8px;margin-top:2px;}',
      '.pl-folder-edit-btn{appearance:none;border:none;outline:none;height:36px;padding:0 15px;border-radius:11px;display:inline-flex;align-items:center;justify-content:center;gap:6px;font-family:var(--font-ui,"Inter",system-ui,-apple-system,"Segoe UI",sans-serif);font-size:13px;font-weight:500;font-variation-settings:"wght" 500;cursor:pointer;transition:background 150ms ease,color 150ms ease,opacity 150ms ease;}',
      '.pl-folder-edit-btn:disabled{opacity:0.4;cursor:default;}',
      '.pl-folder-edit-btn-subtle{background:color-mix(in srgb,var(--md-sys-color-surface-container-highest-solid,#2a2a2a) 94%,var(--md-sys-color-on-surface-solid,#e2e2e2) 6%);color:var(--md-sys-color-on-surface-solid,#e2e2e2);}',
      '.pl-folder-edit-btn-subtle:hover:not(:disabled){background:color-mix(in srgb,var(--md-sys-color-surface-container-highest-solid,#2a2a2a) 86%,var(--md-sys-color-on-surface-solid,#e2e2e2) 14%);}',
      '.pl-folder-edit-btn-cancel{background:transparent;color:var(--md-sys-color-on-surface-variant);}',
      '.pl-folder-edit-btn-cancel:hover{background:color-mix(in srgb,var(--md-sys-color-on-surface) 8%,transparent);color:var(--md-sys-color-on-surface);}',
      '.pl-folder-edit-btn-save{background:var(--md-sys-color-primary,#a8c7fa);color:var(--md-sys-color-on-primary,#000);font-weight:600;font-variation-settings:"wght" 600;}',
      '.pl-folder-edit-btn-save:hover{opacity:0.9;}'
    ].join('');
    document.head.appendChild(style);
  })();

  function renderFolderThumbHtml(folder) {
    const cover = folder && typeof folder.cover === 'string' && folder.cover.trim() ? folder.cover.trim() : '';
    if (cover) {
      return `${SOLAR_FOLDER_SVG}<img class="pl-folder-cover-img" src="${escapeHtml(cover)}" alt="" loading="lazy" onerror="this.parentNode&&this.parentNode.classList.remove('has-cover');this.remove();">`;
    }
    return SOLAR_FOLDER_SVG;
  }

  function getPlaylistFolders() {
    const raw = safeArray(FOLDER_STORAGE_KEY);
    const normalized = raw
      .filter(f => f && typeof f === 'object' && f.id)
      .map(f => ({
        id: String(f.id),
        name: String(f.name || 'New Folder'),
        cover: typeof f.cover === 'string' && f.cover.trim() ? f.cover.trim() : null,
        collapsed: Boolean(f.collapsed),
        playlistIds: Array.isArray(f.playlistIds) ? Array.from(new Set(f.playlistIds.map(String))) : []
      }));
    state.playlistFolders = normalized;
    return normalized;
  }

  function getFoldersStructureSig(folders) {
    return (folders || []).map(f => `${f.id}:${f.name}:${f.cover || ''}:${(f.playlistIds || []).join(',')}`).join(';');
  }

  function savePlaylistFolders(folders, rerender = true) {
    const clean = (Array.isArray(folders) ? folders : []).map(f => ({
      id: String(f.id),
      name: String(f.name || 'New Folder').trim() || 'New Folder',
      cover: typeof f.cover === 'string' && f.cover.trim() ? f.cover.trim() : null,
      collapsed: Boolean(f.collapsed),
      playlistIds: Array.isArray(f.playlistIds) ? Array.from(new Set(f.playlistIds.map(String))) : []
    }));
    state.playlistFolders = clean;
    try {
      localStorage.setItem(FOLDER_STORAGE_KEY, JSON.stringify(clean));
    } catch (_) {}
    if (rerender) {
      lastPlaylistsSig = '';
      const feed = document.getElementById('sidebar-library-feed');
      if (feed) feed._lastSig = '';
      renderPlaylistsList();
    }
    return clean;
  }

  function getFolderForPlaylist(playlistId) {
    if (!playlistId) return null;
    const sid = String(playlistId);
    return getPlaylistFolders().find(f => f.playlistIds.includes(sid)) || null;
  }

  function removePlaylistFromAllFoldersSilent(playlistId) {
    if (!playlistId) return;
    const sid = String(playlistId);
    const folders = getPlaylistFolders();
    let changed = false;
    folders.forEach(f => {
      const idx = f.playlistIds.indexOf(sid);
      if (idx >= 0) {
        f.playlistIds.splice(idx, 1);
        changed = true;
      }
    });
    if (changed) savePlaylistFolders(folders, false);
  }

  function createPlaylistFolder(name = '', initialPlaylistIds = [], autoRename = true) {
    const folders = getPlaylistFolders();
    let finalName = String(name || '').trim();
    if (!finalName) {
      const base = typeof t === 'function' ? t('New Folder') : 'New Folder';
      finalName = base;
      let n = 2;
      const existingNames = new Set(folders.map(f => f.name.toLowerCase()));
      while (existingNames.has(finalName.toLowerCase())) {
        finalName = `${base} ${n++}`;
      }
    }
    const cleanIds = Array.isArray(initialPlaylistIds) ? initialPlaylistIds.map(String).filter(Boolean) : [];
    if (cleanIds.length > 0) {
      const idSet = new Set(cleanIds);
      folders.forEach(f => {
        f.playlistIds = f.playlistIds.filter(id => !idSet.has(id));
      });
    }
    const folder = {
      id: 'fld_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: finalName,
      cover: null,
      collapsed: false,
      playlistIds: cleanIds
    };
    folders.push(folder);
    if (autoRename) pendingRenameFolderId = folder.id;
    savePlaylistFolders(folders, true);
    if (autoRename) {
      requestAnimationFrame(() => startFolderInlineRename(folder.id));
    }
    return folder;
  }

  function updatePlaylistFolder(folderId, patch = {}) {
    if (!folderId) return null;
    const folders = getPlaylistFolders();
    const target = folders.find(f => f.id === String(folderId));
    if (!target) return null;
    if (Object.prototype.hasOwnProperty.call(patch, 'name')) {
      const trimmed = String(patch.name || '').trim();
      if (trimmed) target.name = trimmed;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'cover')) {
      target.cover = typeof patch.cover === 'string' && patch.cover.trim() ? patch.cover.trim() : null;
    }
    savePlaylistFolders(folders, true);
    return target;
  }

  function renamePlaylistFolder(folderId, newName) {
    if (!folderId) return;
    const folders = getPlaylistFolders();
    const target = folders.find(f => f.id === String(folderId));
    if (!target) return;
    const trimmed = String(newName || '').trim();
    if (trimmed && trimmed !== target.name) {
      target.name = trimmed;
      savePlaylistFolders(folders, true);
    } else {
      lastPlaylistsSig = '';
      const feed = document.getElementById('sidebar-library-feed');
      if (feed) feed._lastSig = '';
      renderPlaylistsList();
    }
  }

  function compressFolderCoverFile(file) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type || !file.type.startsWith('image/')) {
        reject(new Error('Invalid image'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Read failed'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Decode failed'));
        img.onload = () => {
          const maxDim = 256;
          let w = img.naturalWidth || img.width || maxDim;
          let h = img.naturalHeight || img.height || maxDim;
          if (w > maxDim || h > maxDim) {
            const scale = Math.min(maxDim / w, maxDim / h);
            w = Math.max(1, Math.round(w * scale));
            h = Math.max(1, Math.round(h * scale));
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          let out = '';
          try {
            out = canvas.toDataURL('image/webp', 0.84);
          } catch (_) {}
          if (!out || !out.startsWith('data:image/webp')) {
            out = canvas.toDataURL('image/jpeg', 0.84);
          }
          resolve(out);
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  function openEditFolderModal(folderId) {
    const folder = getPlaylistFolders().find(f => f.id === String(folderId));
    if (!folder) return;
    const existing = document.getElementById('pl-folder-edit-backdrop');
    if (existing) existing.remove();

    const tr = (s) => (typeof t === 'function' ? t(s) : s);
    let draftCover = folder.cover || null;

    const backdrop = document.createElement('div');
    backdrop.id = 'pl-folder-edit-backdrop';
    backdrop.className = 'pl-folder-edit-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.innerHTML = `
      <div class="pl-folder-edit-modal">
        <div class="pl-folder-edit-head">
          <span class="pl-folder-edit-title">${escapeHtml(tr('Edit Folder'))}</span>
          <button type="button" class="pl-folder-edit-close" aria-label="Close">${SOLAR_CLOSE_SVG}</button>
        </div>
        <div class="pl-folder-edit-body">
          <div class="pl-folder-edit-top">
            <div class="pl-folder-edit-preview" data-tooltip="${escapeHtml(tr('Choose Image'))}">
              ${SOLAR_FOLDER_SVG}
              <img class="pl-folder-edit-preview-img" alt="">
              <div class="pl-folder-edit-preview-overlay">${SOLAR_GALLERY_SVG}</div>
            </div>
            <div class="pl-folder-edit-fields">
              <label class="pl-folder-edit-label">${escapeHtml(tr('Folder name'))}</label>
              <input type="text" class="pl-folder-edit-input pl-folder-edit-name" placeholder="${escapeHtml(tr('Folder name'))}">
              <label class="pl-folder-edit-label">${escapeHtml(tr('Cover image URL'))}</label>
              <input type="text" class="pl-folder-edit-input pl-folder-edit-url" placeholder="https://...">
            </div>
          </div>
          <div class="pl-folder-edit-cover-actions">
            <input type="file" accept="image/*" class="pl-folder-edit-file" style="display:none">
            <button type="button" class="pl-folder-edit-btn pl-folder-edit-btn-subtle pl-folder-edit-upload">${SOLAR_GALLERY_SVG}<span>${escapeHtml(tr('Choose Image'))}</span></button>
            <button type="button" class="pl-folder-edit-btn pl-folder-edit-btn-subtle pl-folder-edit-reset">${SOLAR_CLOSE_SVG}<span>${escapeHtml(tr('Reset Cover'))}</span></button>
          </div>
        </div>
        <div class="pl-folder-edit-footer">
          <button type="button" class="pl-folder-edit-btn pl-folder-edit-btn-cancel">${escapeHtml(tr('Cancel'))}</button>
          <button type="button" class="pl-folder-edit-btn pl-folder-edit-btn-save">${escapeHtml(tr('Save'))}</button>
        </div>
      </div>
    `;

    const previewBox = backdrop.querySelector('.pl-folder-edit-preview');
    const previewImg = backdrop.querySelector('.pl-folder-edit-preview-img');
    const nameInput = backdrop.querySelector('.pl-folder-edit-name');
    const urlInput = backdrop.querySelector('.pl-folder-edit-url');
    const fileInput = backdrop.querySelector('.pl-folder-edit-file');
    const uploadBtn = backdrop.querySelector('.pl-folder-edit-upload');
    const resetBtn = backdrop.querySelector('.pl-folder-edit-reset');
    const closeBtn = backdrop.querySelector('.pl-folder-edit-close');
    const cancelBtn = backdrop.querySelector('.pl-folder-edit-btn-cancel');
    const saveBtn = backdrop.querySelector('.pl-folder-edit-btn-save');

    nameInput.value = folder.name || 'New Folder';
    if (draftCover && !draftCover.startsWith('data:')) {
      urlInput.value = draftCover;
    } else if (draftCover) {
      urlInput.value = '';
      urlInput.placeholder = tr('Custom image selected');
    }

    const syncPreview = () => {
      if (draftCover) {
        previewImg.src = draftCover;
        previewBox.classList.add('has-cover');
      } else {
        previewImg.removeAttribute('src');
        previewBox.classList.remove('has-cover');
      }
      resetBtn.disabled = !draftCover;
    };

    previewImg.addEventListener('error', () => {
      previewBox.classList.remove('has-cover');
    });

    syncPreview();

    let closed = false;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeModalBox();
      }
    };

    const closeModalBox = () => {
      if (closed) return;
      closed = true;
      window.removeEventListener('keydown', onKeyDown, true);
      backdrop.classList.remove('open');
      setTimeout(() => {
        if (backdrop.parentNode) backdrop.remove();
      }, 190);
    };

    const commitSave = () => {
      const nextName = nameInput.value.trim() || folder.name || 'New Folder';
      updatePlaylistFolder(folder.id, { name: nextName, cover: draftCover });
      closeModalBox();
    };

    [nameInput, urlInput].forEach(inp => {
      inp.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          commitSave();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          closeModalBox();
        }
      });
    });

    urlInput.addEventListener('input', () => {
      const val = urlInput.value.trim();
      draftCover = val || null;
      urlInput.placeholder = 'https://...';
      syncPreview();
    });

    const triggerFilePick = () => fileInput.click();
    previewBox.addEventListener('click', triggerFilePick);
    uploadBtn.addEventListener('click', triggerFilePick);

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files && fileInput.files[0];
      fileInput.value = '';
      if (!file) return;
      try {
        const dataUrl = await compressFolderCoverFile(file);
        draftCover = dataUrl;
        urlInput.value = '';
        urlInput.placeholder = tr('Custom image selected');
        syncPreview();
      } catch (_) {
        if (typeof showToast === 'function') showToast(tr('Could not load image'), 'error');
      }
    });

    resetBtn.addEventListener('click', () => {
      draftCover = null;
      urlInput.value = '';
      urlInput.placeholder = 'https://...';
      fileInput.value = '';
      syncPreview();
    });

    closeBtn.addEventListener('click', closeModalBox);
    cancelBtn.addEventListener('click', closeModalBox);
    saveBtn.addEventListener('click', commitSave);
    backdrop.addEventListener('mousedown', (e) => {
      if (e.target === backdrop) closeModalBox();
    });

    window.addEventListener('keydown', onKeyDown, true);
    document.body.appendChild(backdrop);
    requestAnimationFrame(() => {
      backdrop.classList.add('open');
      nameInput.focus();
      nameInput.select();
    });
  }

  function togglePlaylistFolderCollapsed(folderId) {
    if (!folderId) return;
    const folders = getPlaylistFolders();
    const target = folders.find(f => f.id === String(folderId));
    if (!target) return;
    target.collapsed = !target.collapsed;
    savePlaylistFolders(folders, false);
    document.querySelectorAll(`.pl-folder-group[data-folder-id="${CSS.escape(target.id)}"]`).forEach(group => {
      group.classList.toggle('is-collapsed', target.collapsed);
    });
  }

  function deletePlaylistFolder(folderId) {
    if (!folderId) return;
    const folders = getPlaylistFolders();
    const next = folders.filter(f => f.id !== String(folderId));
    if (next.length === folders.length) return;
    savePlaylistFolders(next, true);
  }

  function clearFolderDragIndicators() {
    document.querySelectorAll('.pl-drag-ghost').forEach(n => n.remove());
    document.querySelectorAll('.pl-folder-drop-target').forEach(n => n.classList.remove('pl-folder-drop-target'));
    document.querySelectorAll('.pl-root-drop-active').forEach(n => n.classList.remove('pl-root-drop-active'));
    document.querySelectorAll('.pl-dragging-item').forEach(n => n.classList.remove('pl-dragging-item'));
    document.querySelectorAll('.riff-tooltip.visible, #riff-tooltip.visible, .sb-tooltip.visible, .custom-tooltip.visible').forEach(n => {
      n.classList.remove('visible');
      n.style.opacity = '0';
      n.style.pointerEvents = 'none';
    });
  }

  function movePlaylistToFolder(playlistId, targetFolderId) {
    if (!playlistId) {
      clearFolderDragIndicators();
      return false;
    }
    const sid = String(playlistId);
    const folders = getPlaylistFolders();
    const prevFolder = folders.find(f => f.playlistIds.includes(sid)) || null;
    const targetId = targetFolderId ? String(targetFolderId) : '';
    if (!targetId && !prevFolder) {
      clearFolderDragIndicators();
      return false;
    }
    if (targetId && prevFolder && prevFolder.id === targetId) {
      clearFolderDragIndicators();
      return false;
    }
    folders.forEach(f => {
      f.playlistIds = f.playlistIds.filter(id => id !== sid);
    });
    let targetFolder = null;
    if (targetId) {
      targetFolder = folders.find(f => f.id === targetId) || null;
      if (targetFolder) {
        targetFolder.playlistIds.push(sid);
        targetFolder.collapsed = false;
      }
    }
    savePlaylistFolders(folders, true);
    return true;
  }

  function startFolderInlineRename(folderId, preferredHeader = null) {
    if (!folderId) return;
    const folders = getPlaylistFolders();
    const folder = folders.find(f => f.id === String(folderId));
    if (!folder) return;
    let header = preferredHeader;
    if (!header || !header.isConnected) {
      const sel = `.pl-folder-group[data-folder-id="${CSS.escape(folder.id)}"] > .pl-folder-header`;
      const expandedFeed = document.getElementById('sidebar-library-feed');
      if (document.body.classList.contains('sidebar-expanded') && expandedFeed) {
        header = expandedFeed.querySelector(sel);
      }
      if (!header && el.playlistsList) {
        header = el.playlistsList.querySelector(sel);
      }
      if (!header) header = document.querySelector(sel);
    }
    if (!header) return;
    const nameEl = header.querySelector('.pl-folder-name');
    if (!nameEl || nameEl.querySelector('.pl-folder-rename-input')) return;
    pendingRenameFolderId = null;

    const origName = folder.name || 'New Folder';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'pl-folder-rename-input';
    input.value = origName;
    nameEl.textContent = '';
    nameEl.appendChild(input);

    let finished = false;
    const finish = (commit) => {
      if (finished) return;
      finished = true;
      const val = commit ? (input.value.trim() || origName) : origName;
      if (commit && val !== origName) {
        renamePlaylistFolder(folder.id, val);
      } else {
        nameEl.textContent = origName;
      }
    };

    ['click', 'dblclick', 'mousedown', 'pointerdown'].forEach(evName => {
      input.addEventListener(evName, (ev) => ev.stopPropagation());
    });
    input.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter') {
        ev.preventDefault();
        finish(true);
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        finish(false);
      }
    });
    input.addEventListener('blur', () => finish(true));
    input.focus();
    input.select();
  }

  function openFolderInAppMenu(e, folderId, headerEl) {
    const folder = getPlaylistFolders().find(f => f.id === String(folderId));
    if (!folder || typeof showInAppContextMenu !== 'function') return;
    const byId = new Map((state.playlists || []).map(p => [String(p.id), p]));
    const folderPlaylists = folder.playlistIds.map(id => byId.get(id)).filter(Boolean);
    const allTracks = folderPlaylists.reduce((acc, pl) => acc.concat(pl.tracks || []), []);
    const items = [];
    if (allTracks.length > 0) {
      items.push({
        id: 'folder-play-all',
        label: typeof t === 'function' ? t('Play') : 'Play',
        icon: SOLAR_PLAY_SVG,
        action: () => {
          state.isRadioQueue = false;
          state.queueHistory = [];
          playTrack(allTracks[0], allTracks, 0, 'playlist');
        }
      });
    }
    items.push({
      id: 'folder-edit',
      label: typeof t === 'function' ? t('Edit Folder') : 'Edit Folder',
      icon: SOLAR_PEN_SVG,
      action: () => setTimeout(() => openEditFolderModal(folder.id), 10)
    });
    items.push({
      id: 'folder-toggle',
      label: folder.collapsed ? (typeof t === 'function' ? t('Expand') : 'Expand') : (typeof t === 'function' ? t('Collapse') : 'Collapse'),
      icon: SOLAR_CHEVRON_SVG,
      action: () => togglePlaylistFolderCollapsed(folder.id)
    });
    items.push({
      id: 'folder-delete',
      label: typeof t === 'function' ? t('Delete folder') : 'Delete folder',
      icon: SOLAR_TRASH_SVG,
      action: () => deletePlaylistFolder(folder.id)
    });
    showInAppContextMenu(e, items);
  }

  function openMoveToFolderPicker(plId, anchorEv) {
    let ax = typeof anchorEv?.clientX === 'number' ? anchorEv.clientX : 0;
    let ay = typeof anchorEv?.clientY === 'number' ? anchorEv.clientY : 0;
    if (!ax && !ay && anchorEv?.currentTarget?.getBoundingClientRect) {
      const r = anchorEv.currentTarget.getBoundingClientRect();
      ax = Math.round(r.left + r.width / 2);
      ay = Math.round(r.bottom + 4);
    }
    if (!ax && !ay) {
      ax = 180;
      ay = 180;
    }
    setTimeout(() => {
      const folders = getPlaylistFolders();
      const currentFolder = getFolderForPlaylist(plId);
      const subItems = folders.map(f => ({
        id: 'folder-pick-' + f.id,
        label: f.name || 'New Folder',
        icon: currentFolder && currentFolder.id === f.id ? SOLAR_CHECK_SVG : SOLAR_FOLDER_SVG,
        action: () => movePlaylistToFolder(plId, f.id)
      }));
      if (currentFolder) {
        subItems.push({
          id: 'folder-pick-root',
          label: typeof t === 'function' ? t('Remove from folder') : 'Remove from folder',
          icon: SOLAR_CLOSE_SVG,
          action: () => movePlaylistToFolder(plId, null)
        });
      }
      subItems.push({
        id: 'folder-pick-new',
        label: typeof t === 'function' ? t('New Folder') : 'New Folder',
        icon: SOLAR_FOLDER_ADD_SVG,
        action: () => createPlaylistFolder('', [plId], true)
      });
      const synEv = {
        clientX: ax,
        clientY: ay,
        pageX: ax,
        pageY: ay,
        target: anchorEv?.target || document.body,
        currentTarget: anchorEv?.currentTarget || document.body,
        preventDefault() {},
        stopPropagation() {}
      };
      if (typeof showInAppContextMenu === 'function') {
        showInAppContextMenu(synEv, subItems);
      }
    }, 20);
  }

  function appendFolderItemsToPlaylistMenu(items, plId, ev) {
    if (!Array.isArray(items) || !plId) return items;
    if (items.some(it => it && it.id === 'move-to-folder')) return items;
    const out = items.slice();
    const currentFolder = getFolderForPlaylist(plId);
    const delIdx = out.findIndex(it => it && (it.id === 'delete' || it.id === 'delete-playlist'));
    const folderActions = [
      {
        id: 'move-to-folder',
        label: typeof t === 'function' ? t('Move to folder') : 'Move to folder',
        icon: SOLAR_FOLDER_SVG,
        action: () => openMoveToFolderPicker(plId, ev)
      }
    ];
    if (currentFolder) {
      folderActions.push({
        id: 'remove-from-folder',
        label: typeof t === 'function' ? t('Remove from folder') : 'Remove from folder',
        icon: SOLAR_CLOSE_SVG,
        action: () => movePlaylistToFolder(plId, null)
      });
    }
    if (delIdx >= 0) {
      out.splice(delIdx, 0, ...folderActions);
    } else {
      out.push(...folderActions);
    }
    return out;
  }

  function installPlaylistFolderContextMenuHook() {
    if (typeof window.openPlaylistInAppMenu !== 'function' || window.openPlaylistInAppMenu._riffFolderWrapped) return;
    const origOpen = window.openPlaylistInAppMenu;
    const wrapped = function(e, plId) {
      const origShow = window.showInAppContextMenu;
      let intercepted = false;
      if (typeof origShow === 'function') {
        window.showInAppContextMenu = function(ev, items, ...rest) {
          intercepted = true;
          window.showInAppContextMenu = origShow;
          const nextItems = appendFolderItemsToPlaylistMenu(items, plId, ev || e);
          return origShow.call(this, ev, nextItems, ...rest);
        };
      }
      try {
        return origOpen.apply(this, arguments);
      } finally {
        if (typeof origShow === 'function' && !intercepted) {
          window.showInAppContextMenu = origShow;
        }
      }
    };
    wrapped._riffFolderWrapped = true;
    window.openPlaylistInAppMenu = wrapped;
  }

  function ensureNewFolderButtons() {
    const leakedDrawerBtn = document.getElementById('btn-new-playlist-folder');
    if (leakedDrawerBtn) leakedDrawerBtn.remove();
    const leakedBottomBtn = document.getElementById('btn-sb-new-folder');
    if (leakedBottomBtn) leakedBottomBtn.remove();

    const btnPopoverFolder = document.getElementById('btn-popover-folder');
    if (btnPopoverFolder && !btnPopoverFolder._riffFolderBound) {
      btnPopoverFolder._riffFolderBound = true;
      btnPopoverFolder.addEventListener('click', (e) => {
        e.stopPropagation();
        const popover = document.getElementById('sb-create-popover');
        if (popover) popover.classList.add('hidden');
        if (currentSidebarLibFilter !== 'playlists') {
          const plIconTab = document.querySelector('#sb-lib-tabs-icons .sb-lib-icon-tab[data-lib-filter="playlists"]');
          if (plIconTab) {
            plIconTab.click();
          } else {
            currentSidebarLibFilter = 'playlists';
          }
        }
        createPlaylistFolder('', [], true);
      });
    }
  }

  function bindFolderHtml5Drop(groupEl, folderId) {
    groupEl.addEventListener('dragover', (e) => {
      e.preventDefault();
      groupEl.classList.add('pl-folder-drop-target');
    });
    groupEl.addEventListener('dragleave', (e) => {
      if (!groupEl.contains(e.relatedTarget)) {
        groupEl.classList.remove('pl-folder-drop-target');
      }
    });
    groupEl.addEventListener('drop', (e) => {
      e.preventDefault();
      clearFolderDragIndicators();
      const pid = (e.dataTransfer && (e.dataTransfer.getData('application/x-riff-playlist') || e.dataTransfer.getData('text/plain'))) || '';
      if (pid && (state.playlists || []).some(p => String(p.id) === String(pid))) {
        movePlaylistToFolder(pid, folderId);
      }
    });
  }

  (function initSidebarFolderPointerDnd() {
    if (window.__riffFolderDndInstalled) return;
    window.__riffFolderDndInstalled = true;
    let dragCtx = null;
    let suppressNextClick = false;

    const clearHighlights = () => {
      document.querySelectorAll('.pl-folder-drop-target').forEach(n => n.classList.remove('pl-folder-drop-target'));
      document.querySelectorAll('.pl-root-drop-active').forEach(n => n.classList.remove('pl-root-drop-active'));
    };

    const cleanupGhost = (ctxRef) => {
      const target = ctxRef || dragCtx;
      if (target && target.ghost && target.ghost.parentNode) {
        target.ghost.remove();
      }
      if (target && target.sourceEl) {
        target.sourceEl.classList.remove('pl-dragging-item');
      }
      clearFolderDragIndicators();
    };

    window.addEventListener('click', (e) => {
      if (suppressNextClick) {
        e.stopImmediatePropagation();
        e.preventDefault();
        suppressNextClick = false;
      }
    }, true);

    document.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('button, input, textarea, select')) return;
      const plRow = e.target.closest('.sb-lib-row[data-playlist-id], .playlist-item[data-playlist-id]');
      if (!plRow) return;
      const container = plRow.closest('#sidebar-library-feed, #playlists-list');
      if (!container) return;
      const parentFolder = plRow.closest('.pl-folder-group[data-folder-id]');
      const titleNode = plRow.querySelector('.sb-lib-title, .playlist-item-name');
      dragCtx = {
        playlistId: String(plRow.dataset.playlistId),
        sourceFolderId: parentFolder ? String(parentFolder.dataset.folderId) : '',
        sourceEl: plRow,
        container,
        label: titleNode ? titleNode.textContent.trim() : 'Playlist',
        startX: e.clientX,
        startY: e.clientY,
        active: false,
        ghost: null,
        hoveredFolderId: '',
        dropToRoot: false
      };
    }, true);

    window.addEventListener('pointermove', (e) => {
      if (!dragCtx) return;
      if (!dragCtx.active) {
        if (Math.hypot(e.clientX - dragCtx.startX, e.clientY - dragCtx.startY) <= 7) return;
        dragCtx.active = true;
        if (dragCtx.sourceFolderId) {
          suppressNextClick = true;
          dragCtx.sourceEl.classList.add('pl-dragging-item');
          const ghost = document.createElement('div');
          ghost.className = 'pl-drag-ghost';
          ghost.textContent = dragCtx.label;
          document.body.appendChild(ghost);
          dragCtx.ghost = ghost;
        }
      }
      if (dragCtx.ghost) {
        dragCtx.ghost.style.left = `${e.clientX + 12}px`;
        dragCtx.ghost.style.top = `${e.clientY - 14}px`;
      }
      clearHighlights();
      dragCtx.hoveredFolderId = '';
      dragCtx.dropToRoot = false;
      const stack = document.elementsFromPoint(e.clientX, e.clientY);
      const folderEl = stack.find(elNode => elNode && elNode.classList && elNode.classList.contains('pl-folder-group') && elNode.dataset.folderId);
      if (folderEl) {
        const fid = String(folderEl.dataset.folderId);
        if (fid !== dragCtx.sourceFolderId) {
          dragCtx.hoveredFolderId = fid;
          folderEl.classList.add('pl-folder-drop-target');
        }
        return;
      }
      if (dragCtx.sourceFolderId) {
        const overRoot = stack.find(elNode => elNode === dragCtx.container || (elNode && elNode.id && (elNode.id === 'sidebar-library-feed' || elNode.id === 'playlists-list')));
        if (overRoot) {
          dragCtx.dropToRoot = true;
          overRoot.classList.add('pl-root-drop-active');
        }
      }
    }, true);

    const endDrag = () => {
      if (!dragCtx) {
        clearFolderDragIndicators();
        return;
      }
      const ctx = dragCtx;
      dragCtx = null;
      clearHighlights();
      cleanupGhost(ctx);
      if (!ctx.active) return;
      if (ctx.hoveredFolderId && ctx.hoveredFolderId !== ctx.sourceFolderId) {
        window.__riffFolderDropHandledAt = Date.now();
        suppressNextClick = true;
        movePlaylistToFolder(ctx.playlistId, ctx.hoveredFolderId);
        setTimeout(() => {
          lastPlaylistsSig = '';
          const feed = document.getElementById('sidebar-library-feed');
          if (feed) feed._lastSig = '';
          renderPlaylistsList();
          suppressNextClick = false;
        }, 190);
      } else if (ctx.sourceFolderId && ctx.dropToRoot) {
        window.__riffFolderDropHandledAt = Date.now();
        suppressNextClick = true;
        movePlaylistToFolder(ctx.playlistId, null);
        setTimeout(() => { suppressNextClick = false; }, 100);
      } else {
        clearFolderDragIndicators();
        setTimeout(() => { suppressNextClick = false; }, 60);
      }
    };

    window.addEventListener('pointerup', endDrag, true);
    window.addEventListener('pointercancel', endDrag, true);
    window.addEventListener('blur', endDrag, true);
    window.addEventListener('dragend', () => clearFolderDragIndicators(), true);
  })();

  installPlaylistFolderContextMenuHook();
  document.addEventListener('DOMContentLoaded', () => {
    installPlaylistFolderContextMenuHook();
    ensureNewFolderButtons();
  });
  window.addEventListener('load', () => {
    installPlaylistFolderContextMenuHook();
    ensureNewFolderButtons();
  });

  var lastPlaylistsSig = '';
  function renderPlaylistsList() {
    installPlaylistFolderContextMenuHook();
    ensureNewFolderButtons();
    if (typeof updateRpSaveButton === 'function') updateRpSaveButton();
    if (typeof renderSidebarLibraryFeed === 'function') renderSidebarLibraryFeed();
    if (state.currentView === 'library' && typeof renderUnifiedLibraryView === 'function') {
      renderUnifiedLibraryView();
    }
    if (!el.playlistsList) return;
    const folders = getPlaylistFolders();
    const structureSig = [
      getFoldersStructureSig(folders),
      (state.playlists || []).map(p => `${p.id}:${p.name}:${p.cover || ''}:${isPlaylistPinned(p.id)}:${p.tracks && p.tracks.length > 0 ? (p.tracks[0]?.id || '1') : '0'}`).join('|')
    ].join('##');
    if (structureSig === lastPlaylistsSig && el.playlistsList.children.length > 0) {
      const pinSvg = '<svg class="sb-lib-pin-icon" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M19.1835 7.80516L16.2188 4.83755C14.1921 2.8089 13.1788 1.79457 12.0904 2.03468C11.0021 2.2748 10.5086 3.62155 9.5217 6.31506L8.85373 8.1381C8.59063 8.85617 8.45908 9.2152 8.22239 9.49292C8.11619 9.61754 7.99536 9.72887 7.86251 9.82451C7.56644 10.0377 7.19811 10.1392 6.46145 10.3423C4.80107 10.8 3.97088 11.0289 3.65804 11.5721C3.5228 11.8069 3.45242 12.0735 3.45413 12.3446C3.45809 12.9715 4.06698 13.581 5.28476 14.8L6.69935 16.2163L2.22345 20.6964C1.92552 20.9946 1.92552 21.4782 2.22345 21.7764C2.52138 22.0746 3.00443 22.0746 3.30236 21.7764L7.77841 17.2961L9.24441 18.7635C10.4699 19.9902 11.0827 20.6036 11.7134 20.6045C11.9792 20.6049 12.2404 20.5358 12.4713 20.4041C13.0192 20.0914 13.2493 19.2551 13.7095 17.5825C13.9119 16.8472 14.013 16.4795 14.2254 16.1835C14.3184 16.054 14.4262 15.9358 14.5468 15.8314C14.8221 15.593 15.1788 15.459 15.8922 15.191L17.7362 14.4981C20.4 13.4973 21.7319 12.9969 21.9667 11.9115C22.2014 10.826 21.1954 9.81905 19.1835 7.80516Z"/></svg>';
      el.playlistsList.querySelectorAll('.playlist-item').forEach(item => {
        const isCur = state.currentView === 'playlist-detail' && item.dataset.playlistId === state.currentPlaylistId;
        item.classList.toggle('active', isCur);
        const pl = (state.playlists || []).find(p => p.id === item.dataset.playlistId);
        if (pl) {
          const countEl = item.querySelector('.playlist-item-count');
          if (countEl) {
            const trackCount = (pl.tracks || []).length;
            const isPinned = isPlaylistPinned(pl.id);
            countEl.innerHTML = `${isPinned ? pinSvg : ''}${trackCount} track${trackCount === 1 ? '' : 's'}`;
          }
        }
      });
      return;
    }
    lastPlaylistsSig = structureSig;
    const prevListScrollTop = el.playlistsList.scrollTop;
    el.playlistsList.innerHTML = '';
    if ((!state.playlists || state.playlists.length === 0) && folders.length === 0) {
      const emptyMsg = document.createElement('div');
      emptyMsg.className = 'playlists-empty-note';
      emptyMsg.style.cssText = 'padding: 24px 12px; text-align: center; color: var(--md-sys-color-on-surface-variant); font-size: calc(13px * var(--font-scale, 1));';
      emptyMsg.textContent = 'No playlists yet';
      el.playlistsList.appendChild(emptyMsg);
      return;
    }
    const pinSvg = '<svg class="sb-lib-pin-icon" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M19.1835 7.80516L16.2188 4.83755C14.1921 2.8089 13.1788 1.79457 12.0904 2.03468C11.0021 2.2748 10.5086 3.62155 9.5217 6.31506L8.85373 8.1381C8.59063 8.85617 8.45908 9.2152 8.22239 9.49292C8.11619 9.61754 7.99536 9.72887 7.86251 9.82451C7.56644 10.0377 7.19811 10.1392 6.46145 10.3423C4.80107 10.8 3.97088 11.0289 3.65804 11.5721C3.5228 11.8069 3.45242 12.0735 3.45413 12.3446C3.45809 12.9715 4.06698 13.581 5.28476 14.8L6.69935 16.2163L2.22345 20.6964C1.92552 20.9946 1.92552 21.4782 2.22345 21.7764C2.52138 22.0746 3.00443 22.0746 3.30236 21.7764L7.77841 17.2961L9.24441 18.7635C10.4699 19.9902 11.0827 20.6036 11.7134 20.6045C11.9792 20.6049 12.2404 20.5358 12.4713 20.4041C13.0192 20.0914 13.2493 19.2551 13.7095 17.5825C13.9119 16.8472 14.013 16.4795 14.2254 16.1835C14.3184 16.054 14.4262 15.9358 14.5468 15.8314C14.8221 15.593 15.1788 15.459 15.8922 15.191L17.7362 14.4981C20.4 13.4973 21.7319 12.9969 21.9667 11.9115C22.2014 10.826 21.1954 9.81905 19.1835 7.80516Z"/></svg>';
    const makeDrawerPlaylistEl = (pl, folderId = '') => {
      const item = document.createElement('div');
      item.className = 'playlist-item';
      item.dataset.playlistId = pl.id;
      if (folderId) item.dataset.folderId = folderId;
      if (state.currentView === 'playlist-detail' && state.currentPlaylistId === pl.id) {
        item.classList.add('active');
      }

      const thumbEl = document.createElement('div');
      thumbEl.className = 'playlist-item-thumb';
      renderPlaylistCover(thumbEl, pl, 44);

      const infoEl = document.createElement('div');
      infoEl.className = 'playlist-item-info';
      const trackCount = (pl.tracks || []).length;
      const isPinned = isPlaylistPinned(pl.id);
      infoEl.innerHTML = `
        <span class="playlist-item-name">${escapeHtml(pl.name || 'untitled')}</span>
        <span class="playlist-item-count" style="display:inline-flex;align-items:center;gap:4px;">${isPinned ? pinSvg : ''}${trackCount} track${trackCount === 1 ? '' : 's'}</span>
      `;

      item.appendChild(thumbEl);
      item.appendChild(infoEl);

      item.addEventListener('click', () => {
        openPlaylistDetail(pl.id);
      });
      item.addEventListener('contextmenu', (e) => {
        installPlaylistFolderContextMenuHook();
        openPlaylistInAppMenu(e, pl.id);
      });
      return item;
    };

    const byId = new Map((state.playlists || []).map(p => [String(p.id), p]));
    const folderedIds = new Set();

    const listFrag = document.createDocumentFragment();
    folders.forEach(folder => {
      const folderPlaylists = folder.playlistIds.map(id => byId.get(id)).filter(Boolean);
      folderPlaylists.forEach(pl => folderedIds.add(String(pl.id)));

      const group = document.createElement('div');
      group.className = 'pl-folder-group pl-folder-drawer' + (folder.collapsed ? ' is-collapsed' : '');
      group.dataset.folderId = folder.id;

      const header = document.createElement('div');
      header.className = 'pl-folder-header';
      header.innerHTML = `
        <div class="playlist-item-thumb pl-folder-icon-box${folder.cover ? ' has-cover' : ''}">${renderFolderThumbHtml(folder)}</div>
        <div class="playlist-item-info">
          <span class="playlist-item-name pl-folder-name">${escapeHtml(folder.name || 'New Folder')}</span>
          <span class="playlist-item-count">${folderPlaylists.length} playlist${folderPlaylists.length === 1 ? '' : 's'}</span>
        </div>
        <span class="pl-folder-chevron">${SOLAR_CHEVRON_SVG}</span>
      `;
      header.addEventListener('click', () => togglePlaylistFolderCollapsed(folder.id));
      header.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        openEditFolderModal(folder.id);
      });
      header.addEventListener('contextmenu', (e) => openFolderInAppMenu(e, folder.id, header));

      const collapseWrap = document.createElement('div');
      collapseWrap.className = 'pl-folder-collapse-wrap';
      const children = document.createElement('div');
      children.className = 'pl-folder-children';
      if (folderPlaylists.length === 0) {
        const emptyHint = document.createElement('div');
        emptyHint.className = 'pl-folder-empty';
        emptyHint.textContent = typeof t === 'function' ? t('Drop playlists here') : 'Drop playlists here';
        children.appendChild(emptyHint);
      } else {
        const childrenFrag = document.createDocumentFragment();
        folderPlaylists.forEach(pl => childrenFrag.appendChild(makeDrawerPlaylistEl(pl, folder.id)));
        children.appendChild(childrenFrag);
      }
      collapseWrap.appendChild(children);
      group.append(header, collapseWrap);
      bindFolderHtml5Drop(group, folder.id);
      listFrag.appendChild(group);
    });

    const sortedPlaylists = [...(state.playlists || [])]
      .filter(pl => !folderedIds.has(String(pl.id)))
      .sort((a, b) => {
        const aPinned = isPlaylistPinned(a.id) ? 1 : 0;
        const bPinned = isPlaylistPinned(b.id) ? 1 : 0;
        return bPinned - aPinned;
      });
    sortedPlaylists.forEach(pl => {
      listFrag.appendChild(makeDrawerPlaylistEl(pl));
    });
    el.playlistsList.appendChild(listFrag);
    if (prevListScrollTop > 0) el.playlistsList.scrollTop = prevListScrollTop;
    if (typeof window.refreshOverflowFades === 'function') window.refreshOverflowFades(el.playlistsList);
    if (pendingRenameFolderId) {
      const targetId = pendingRenameFolderId;
      requestAnimationFrame(() => startFolderInlineRename(targetId));
    }
  }

  function getPlaylistCurrentSort(plId) {
    if (typeof getTrackSortMode === 'function') {
      return getTrackSortMode('playlist', plId) || (el.playlistSort ? el.playlistSort.value : 'manual');
    }
    return (el.playlistSort && el.playlistSort.value) || 'manual';
  }

  function triggerPlaylistMenuAction(act, plId) {
    if (!act) return;
    if (plId && state.currentPlaylistId !== plId) {
      state.currentPlaylistId = plId;
    }
    if (act.startsWith('sort-')) {
      const sortVal = act.replace('sort-', '');
      if (el.playlistSort) {
        el.playlistSort.value = sortVal;
        el.playlistSort.dispatchEvent(new Event('change', { bubbles: true }));
      }
    } else if (act === 'download') {
      const btn = document.getElementById('btn-download-playlist');
      if (btn) btn.click();
    } else if (act === 'export') {
      const btn = document.getElementById('btn-export-playlist');
      if (btn) btn.click();
    } else if (act === 'delete') {
      const btn = document.getElementById('btn-delete-playlist');
      if (btn) btn.click();
    }
  }

  function initListReordering({ container, itemSelector, setOrder, canDragItem, isFilterActive }) {
    if (!container) return;

    let draggedItem = null;
    let startX = 0;
    let startY = 0;
    let activePointerId = null;
    let isDragging = false;
    let rafId = 0;
    let suppressClick = false;
    let startIndex = -1;
    let currentIndex = -1;
    let items = [];
    let originalOrder = [];
    let lastClientY = 0;

    const scrollParent = container.closest('.main-content, .rail-drawer, .sidebar-scroll, .sidebar-library-scroll') || container;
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
      container.querySelectorAll('.track-row').forEach((r, i) => {
        r.dataset.trackIndex = String(i);
        const num = r.querySelector('.track-num-text') || r.querySelector('.track-row-index');
        if (num) num.textContent = String(i + 1);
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

    const swapInPlace = () => {
      if (!draggedItem || items.length <= 1) return;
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

      if (curIdx !== currentIndex) {
        currentIndex = curIdx;
      }
    };

    const autoScrollLoop = () => {
      if (!isDragging || !scrollParent || scrollParent === container) {
        rafId = 0;
        return;
      }
      const scRect = scrollParent.getBoundingClientRect();
      const edge = 48;
      let speed = 0;
      if (lastClientY < scRect.top + edge) {
        const factor = Math.max(0, Math.min(1, (scRect.top + edge - lastClientY) / edge));
        speed = -Math.round(3 + factor * 11);
      } else if (lastClientY > scRect.bottom - edge) {
        const factor = Math.max(0, Math.min(1, (lastClientY - (scRect.bottom - edge)) / edge));
        speed = Math.round(3 + factor * 11);
      }
      if (speed !== 0) {
        const prev = scrollParent.scrollTop;
        scrollParent.scrollTop += speed;
        if (scrollParent.scrollTop !== prev) {
          swapInPlace();
        }
      }
      rafId = requestAnimationFrame(autoScrollLoop);
    };

    const restoreOriginalOrder = () => {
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
    };

    const finishDrag = (cancelled) => {
      stopAutoScroll();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('keydown', onKeyDown, true);

      if (!draggedItem) return;

      const item = draggedItem;
      const currentActiveId = activePointerId;
      const wasDragging = isDragging;
      const from = startIndex;
      const to = currentIndex;
      draggedItem = null;
      activePointerId = null;
      isDragging = false;

      try {
        if (currentActiveId !== null && item.hasPointerCapture && item.hasPointerCapture(currentActiveId)) {
          item.releasePointerCapture(currentActiveId);
        }
      } catch (e) {}

      if (wasDragging) {
        if (cancelled || Date.now() - (window.__riffFolderDropHandledAt || 0) < 250) {
          if (cancelled) restoreOriginalOrder();
        } else {
          container.classList.add('no-enter-anim');
          refreshTrackNumbers();
          if (from !== -1 && to !== -1 && from !== to) {
            setOrder(from, to);
          }
        }
        items.forEach(clearRowFlip);
        container.style.userSelect = '';
        container.style.cursor = '';
        container._isDraggingReorder = false;
        setTimeout(() => { suppressClick = false; }, 100);
      } else {
        suppressClick = false;
      }

      items = [];
      originalOrder = [];
      startIndex = -1;
      currentIndex = -1;
    };

    const onPointerUp = () => finishDrag(false);
    const onPointerCancel = () => finishDrag(true);
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && isDragging) {
        e.preventDefault();
        finishDrag(true);
      }
    };

    const startDrag = () => {
      if (!draggedItem || isDragging) return;
      isDragging = true;
      suppressClick = true;
      container._isDraggingReorder = true;
      try {
        if (activePointerId !== null && draggedItem.setPointerCapture) {
          draggedItem.setPointerCapture(activePointerId);
        }
      } catch (e) {}

      container.classList.add('cascade-done', 'no-enter-anim');
      container.style.userSelect = 'none';
      container.style.cursor = 'grabbing';
      items = Array.from(container.querySelectorAll(itemSelector)).filter(el => el.parentElement === container && (!canDragItem || canDragItem(el)));
      originalOrder = Array.from(container.children);
      startIndex = items.indexOf(draggedItem);
      currentIndex = startIndex;
      if (scrollParent && scrollParent !== container) {
        rafId = requestAnimationFrame(autoScrollLoop);
      }
    };

    const onPointerDown = (e) => {
      if (e.button !== 0) return;
      if (isFilterActive && isFilterActive()) return;

      const item = e.target.closest(itemSelector);
      if (!item || item.parentElement !== container) return;
      if (canDragItem && !canDragItem(item)) return;

      if (e.target.closest('button, input, select, textarea, a, .btn-icon-pill, .track-fav, .track-download-btn, .btn-rename-p, .btn-delete-p, .row-menu-btn, .track-menu-btn, .track-row-menu-btn, .track-more-btn')) return;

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
    };

    const onPointerMove = (e) => {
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
    };

    container.addEventListener('pointerdown', onPointerDown);
  }

  initListReordering({
    container: el.playlistsList,
    itemSelector: '.playlist-item',
    setOrder: () => {
      const orderedRootIds = Array.from(el.playlistsList.querySelectorAll(':scope > .playlist-item'))
        .map(n => n.dataset.playlistId)
        .filter(Boolean);
      if (orderedRootIds.length > 0) {
        const rootSet = new Set(orderedRootIds.map(String));
        const byId = new Map(state.playlists.map(p => [String(p.id), p]));
        const reorderedRoots = orderedRootIds.map(id => byId.get(String(id))).filter(Boolean);
        const others = state.playlists.filter(p => !rootSet.has(String(p.id)));
        state.playlists = [...reorderedRoots, ...others];
        localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists));
        lastPlaylistsSig = '';
      }
    }
  });

  initListReordering({
    container: el.presetsContainer,
    itemSelector: '.preset-chip',
    canDragItem: (chip) => chip.dataset.isCustom === 'true',
    setOrder: (fromIdx, toIdx) => {
      const [moved] = state.customPresets.splice(fromIdx, 1);
      state.customPresets.splice(toIdx, 0, moved);
      localStorage.setItem('devsize_custom_presets', JSON.stringify(state.customPresets));
    }
  });

  enableTrackSort({
    container: el.favoritesTracksList,
    isFilterActive: () => Boolean(el.favoritesSearchInput && el.favoritesSearchInput.value.trim()),
    onReorder: (fromIdx, toIdx) => {
      if (el.favoritesSort && el.favoritesSort.value !== 'manual') {
        el.favoritesSort.value = 'manual';
        setTrackSortMode('favorites', 'manual');
        const favLabel = document.getElementById('favorites-sort-label');
        if (favLabel) favLabel.textContent = 'Custom order';
        const favMenu = document.getElementById('favorites-sort-menu');
        if (favMenu) {
          favMenu.querySelectorAll('.m3-dropdown-option').forEach(opt => {
            opt.classList.toggle('selected', opt.dataset.value === 'manual');
          });
        }
        if (typeof syncTableSortHeaders === 'function') syncTableSortHeaders('favorites', 'manual');
      }
      const savedScroll = el.mainContent ? el.mainContent.scrollTop : 0;
      const displayed = Array.isArray(el.favoritesTracksList._virtualTracks) ? el.favoritesTracksList._virtualTracks : state.favorites;
      const [moved] = displayed.splice(fromIdx, 1);
      displayed.splice(toIdx, 0, moved);
      state.favorites = displayed.slice();
      invalidateFavoritesIndex();
      localStorage.setItem('devsize_favorites', JSON.stringify(state.favorites));
      el.favoritesTracksList._lastStartIndex = -1;
      el.favoritesTracksList._lastEndIndex = -1;
      if (el.favoritesSubtitle) {
        const totalSec = (state.favorites || []).reduce((acc, t) => acc + (Number(t && t.duration) || 0), 0);
        const totalMin = Math.round(totalSec / 60);
        const hrs = Math.floor(totalSec / 3600);
        const mins = Math.floor((totalSec % 3600) / 60);
        const totalDurStr = totalSec > 0 ? (hrs > 0 ? `, ${hrs} hr ${mins} min` : `, ${totalMin || 1} min`) : '';
        const userNick = localStorage.getItem('riff_user_nickname') || 'User';
        el.favoritesSubtitle.textContent = `${userNick} • ${state.favorites.length} songs${totalDurStr}`;
      }
      if (el.mainContent) el.mainContent.scrollTop = savedScroll;
    }
  });

  function ensurePlaylistManualSortMode() {
    if (el.playlistSort && el.playlistSort.value !== 'manual') {
      el.playlistSort.value = 'manual';
      setTrackSortMode('playlist', 'manual');
      const plLabel = document.getElementById('playlist-sort-label');
      if (plLabel) plLabel.textContent = 'Custom order';
      const plMenu = document.getElementById('playlist-sort-menu');
      if (plMenu) {
        plMenu.querySelectorAll('.m3-dropdown-option').forEach(opt => {
          opt.classList.toggle('selected', opt.dataset.value === 'manual');
        });
      }
      if (typeof syncTableSortHeaders === 'function') syncTableSortHeaders('playlist', 'manual');
    }
  }

  function getSelectedPlaylistTrackIndices(pl) {
    if (!pl || !Array.isArray(pl.tracks) || !state.selectedTracks || state.selectedTracks.size === 0) return [];
    const prefix = `pl_idx::${pl.id}::`;
    const result = new Set();
    const fallbackEntries = [];
    state.selectedTracks.forEach((trackObj, key) => {
      if (typeof key === 'string' && key.startsWith(prefix)) {
        const idx = parseInt(key.slice(prefix.length), 10);
        if (Number.isFinite(idx) && idx >= 0 && idx < pl.tracks.length) {
          result.add(idx);
        }
      } else {
        fallbackEntries.push({ key, trackObj });
      }
    });
    if (fallbackEntries.length > 0) {
      fallbackEntries.forEach(({ key, trackObj }) => {
        let found = -1;
        if (trackObj) {
          for (let i = 0; i < pl.tracks.length; i++) {
            if (!result.has(i) && pl.tracks[i] === trackObj) {
              found = i;
              break;
            }
          }
        }
        if (found === -1 && typeof getTrackSelectionKey === 'function') {
          for (let i = 0; i < pl.tracks.length; i++) {
            if (!result.has(i) && pl.tracks[i] && getTrackSelectionKey(pl.tracks[i]) === key) {
              found = i;
              break;
            }
          }
        }
        if (found !== -1) result.add(found);
      });
    }
    return Array.from(result).sort((a, b) => a - b);
  }

  function getSelectedPlaylistDisplayIndices() {
    const pl = state.currentPlaylist || (state.playlists || []).find(p => p.id === state.currentPlaylistId);
    if (!pl || pl.isCommunityPreview || !Array.isArray(pl.tracks)) return [];
    const selectedPlIndices = getSelectedPlaylistTrackIndices(pl);
    if (selectedPlIndices.length === 0) return [];
    const selectedPlSet = new Set(selectedPlIndices);
    const displayed = Array.isArray(el.playlistTracksList && el.playlistTracksList._virtualTracks)
      ? el.playlistTracksList._virtualTracks
      : pl.tracks;
    const resolveIdx = typeof window.resolvePlaylistTrackIndex === 'function' ? window.resolvePlaylistTrackIndex : null;
    const displayIndices = [];
    for (let i = 0; i < displayed.length; i++) {
      const pIdx = resolveIdx ? resolveIdx(pl.tracks, displayed, i) : i;
      if (pIdx >= 0 && selectedPlSet.has(pIdx)) {
        displayIndices.push(i);
      }
    }
    return displayIndices;
  }

  function moveSelectedPlaylistTracksToTop() {
    if (state.currentView !== 'playlist-detail') return;
    const pl = state.currentPlaylist || (state.playlists || []).find(p => p.id === state.currentPlaylistId);
    if (!pl || pl.isCommunityPreview || !Array.isArray(pl.tracks) || pl.tracks.length === 0) return;
    const selectedPlIndices = getSelectedPlaylistTrackIndices(pl);
    if (selectedPlIndices.length === 0) return;

    const savedScroll = el.mainContent ? el.mainContent.scrollTop : 0;
    const query = el.playlistSearchInput ? el.playlistSearchInput.value.trim() : '';
    const displayed = Array.isArray(el.playlistTracksList && el.playlistTracksList._virtualTracks)
      ? el.playlistTracksList._virtualTracks
      : pl.tracks;
    const resolveIdx = typeof window.resolvePlaylistTrackIndex === 'function' ? window.resolvePlaylistTrackIndex : null;
    const selectedPlSet = new Set(selectedPlIndices);

    let nextTracks = null;
    let movedCount = 0;

    if (!query && displayed.length === pl.tracks.length && resolveIdx) {
      const moved = [];
      const rest = [];
      const claimed = new Set();
      for (let i = 0; i < displayed.length; i++) {
        const pIdx = resolveIdx(pl.tracks, displayed, i);
        if (pIdx >= 0 && !claimed.has(pIdx)) {
          claimed.add(pIdx);
          if (selectedPlSet.has(pIdx)) moved.push(pl.tracks[pIdx]);
          else rest.push(pl.tracks[pIdx]);
        } else {
          rest.push(displayed[i]);
        }
      }
      movedCount = moved.length;
      nextTracks = moved.concat(rest);
    } else {
      const movedOrderIndices = [];
      const addedSet = new Set();
      if (resolveIdx && Array.isArray(displayed)) {
        for (let i = 0; i < displayed.length; i++) {
          const pIdx = resolveIdx(pl.tracks, displayed, i);
          if (pIdx >= 0 && selectedPlSet.has(pIdx) && !addedSet.has(pIdx)) {
            addedSet.add(pIdx);
            movedOrderIndices.push(pIdx);
          }
        }
      }
      selectedPlIndices.forEach(pIdx => {
        if (!addedSet.has(pIdx)) {
          addedSet.add(pIdx);
          movedOrderIndices.push(pIdx);
        }
      });
      const moved = movedOrderIndices.map(i => pl.tracks[i]);
      const rest = pl.tracks.filter((_, i) => !addedSet.has(i));
      movedCount = moved.length;
      nextTracks = moved.concat(rest);
    }

    if (!nextTracks || movedCount === 0) return;
    ensurePlaylistManualSortMode();
    pl.tracks = nextTracks;
    localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists));
    if (el.playlistTracksList) {
      el.playlistTracksList._lastStartIndex = -1;
      el.playlistTracksList._lastEndIndex = -1;
      el.playlistTracksList.classList.add('no-enter-anim');
    }
    if (typeof clearTrackSelection === 'function') clearTrackSelection();
    updatePlaylistTracksUpper(pl);
    if (el.mainContent) el.mainContent.scrollTop = savedScroll;
  }
  window.moveSelectedPlaylistTracksToTop = moveSelectedPlaylistTracksToTop;

  enableTrackSort({
    container: el.playlistTracksList,
    isFilterActive: () => Boolean((el.playlistSearchInput && el.playlistSearchInput.value.trim()) || (state.currentPlaylist && state.currentPlaylist.isCommunityPreview)),
    getSelectedIndices: getSelectedPlaylistDisplayIndices,
    onBulkReorder: (selectedDisplayIndices, toDisplayIdx, fromDisplayIdx) => {
      const pl = state.currentPlaylist || (state.playlists || []).find(p => p.id === state.currentPlaylistId);
      if (!pl || pl.isCommunityPreview || !Array.isArray(pl.tracks)) return;
      ensurePlaylistManualSortMode();
      const savedScroll = el.mainContent ? el.mainContent.scrollTop : 0;
      const displayed = Array.isArray(el.playlistTracksList._virtualTracks) ? el.playlistTracksList._virtualTracks : pl.tracks;
      const selDisplaySet = new Set(selectedDisplayIndices.filter(i => i >= 0 && i < displayed.length));
      if (selDisplaySet.size === 0) return;
      let insertPos = 0;
      if (toDisplayIdx > fromDisplayIdx) {
        for (let i = 0; i <= toDisplayIdx && i < displayed.length; i++) {
          if (!selDisplaySet.has(i)) insertPos++;
        }
      } else {
        for (let i = 0; i < toDisplayIdx && i < displayed.length; i++) {
          if (!selDisplaySet.has(i)) insertPos++;
        }
      }
      const moved = [];
      const rest = [];
      for (let i = 0; i < displayed.length; i++) {
        if (selDisplaySet.has(i)) moved.push(displayed[i]);
        else rest.push(displayed[i]);
      }
      const reordered = rest.slice(0, insertPos).concat(moved, rest.slice(insertPos));
      pl.tracks = reordered.slice();
      localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists));
      if (state.selectedTracks) {
        state.selectedTracks.clear();
        for (let k = 0; k < moved.length; k++) {
          state.selectedTracks.set(`pl_idx::${pl.id}::${insertPos + k}`, moved[k]);
        }
      }
      el.playlistTracksList._lastStartIndex = -1;
      el.playlistTracksList._lastEndIndex = -1;
      el.playlistTracksList.classList.add('no-enter-anim');
      renderTracks(el.playlistTracksList, pl.tracks, 'playlist');
      if (typeof updateBulkSelectBar === 'function') updateBulkSelectBar();
      if (el.mainContent) el.mainContent.scrollTop = savedScroll;
    },
    onReorder: (fromIdx, toIdx) => {
      const pl = state.currentPlaylist || (state.playlists || []).find(p => p.id === state.currentPlaylistId);
      if (!pl || pl.isCommunityPreview || !Array.isArray(pl.tracks)) return;
      const displayed = Array.isArray(el.playlistTracksList._virtualTracks) ? el.playlistTracksList._virtualTracks : pl.tracks;
      if (
        typeof fromIdx !== 'number' || typeof toIdx !== 'number' ||
        fromIdx < 0 || toIdx < 0 ||
        fromIdx >= displayed.length || toIdx >= displayed.length ||
        fromIdx === toIdx
      ) return;
      ensurePlaylistManualSortMode();
      const savedScroll = el.mainContent ? el.mainContent.scrollTop : 0;
      const [moved] = displayed.splice(fromIdx, 1);
      if (!moved) return;
      displayed.splice(toIdx, 0, moved);
      pl.tracks = displayed.slice();
      localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists));
      el.playlistTracksList._lastStartIndex = -1;
      el.playlistTracksList._lastEndIndex = -1;
      if (state.selectedTracks && state.selectedTracks.size > 0 && typeof clearTrackSelection === 'function') {
        clearTrackSelection();
      }
      if (el.mainContent) el.mainContent.scrollTop = savedScroll;
    }
  });

  function createPlaylist(name, initialTracks = [], cover = '', extra = {}) {
    if (!name || !name.trim()) return;
    const newPl = {
      id: 'pl_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      name: name.trim(),
      tracks: Array.isArray(initialTracks)
        ? initialTracks.map(t => (t && typeof t.addedAt === 'number') ? t : stampAddedAt(t))
        : [],
      ...(extra && typeof extra === 'object' ? extra : {})
    };
    if (cover && typeof cover === 'string' && cover.trim()) {
      newPl.cover = cover.trim();
    }
    if ((newPl.importedPlatform || newPl.syncPlatform) && !newPl.importedAt) {
      newPl.importedAt = Date.now();
    }
    state.playlists.push(newPl);
    localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists));
    renderPlaylistsList();
    if (!extra || !extra.skipOpen) {
      openPlaylistDetail(newPl.id);
    }
    if (typeof hydrateMissingPlaylistCovers === 'function') {
      hydrateMissingPlaylistCovers(newPl);
    }
    return newPl;
  }

  function formatRelativeTime(ts) {
    const lang = (localStorage.getItem('riff_ui_lang') || localStorage.getItem('riff_lang') || 'en').toLowerCase();
    if (!ts || typeof ts !== 'number' || isNaN(ts)) {
      if (lang === 'ru') return 'только что';
      if (lang === 'uk') return 'щойно';
      return 'just now';
    }
    const diffSec = Math.floor((Date.now() - ts) / 1000);
    if (diffSec < 60) {
      if (lang === 'ru') return 'только что';
      if (lang === 'uk') return 'щойно';
      return 'just now';
    }
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) {
      if (lang === 'ru') return `${diffMin} мин. назад`;
      if (lang === 'uk') return `${diffMin} хв. тому`;
      return `${diffMin} min ago`;
    }
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) {
      if (lang === 'ru') return `${diffHr} ч. назад`;
      if (lang === 'uk') return `${diffHr} год. тому`;
      return `${diffHr} h ago`;
    }
    const diffDays = Math.floor(diffHr / 24);
    if (diffDays < 30) {
      if (lang === 'ru') return `${diffDays} дн. назад`;
      if (lang === 'uk') return `${diffDays} дн. тому`;
      return `${diffDays} d ago`;
    }
    const diffMonths = Math.floor(diffDays / 30);
    if (diffMonths < 12) {
      if (lang === 'ru') return `${diffMonths} мес. назад`;
      if (lang === 'uk') return `${diffMonths} міс. тому`;
      return `${diffMonths} mo ago`;
    }
    const diffYears = Math.floor(diffMonths / 12);
    if (lang === 'ru') return `${diffYears} г. назад`;
    if (lang === 'uk') return `${diffYears} р. тому`;
    return `${diffYears} y ago`;
  }

  function getPlaylistImportInfo(pl) {
    if (!pl || typeof pl !== 'object') return null;

    let platform = pl.importedPlatform || pl.importPlatform;
    const syncPlatform = pl.syncPlatform ? String(pl.syncPlatform).toLowerCase() : '';
    const syncUrl = String(pl.syncUrl || pl.sourceUrl || '').toLowerCase();

    if (!platform && syncPlatform) {
      platform = syncPlatform;
    }

    if (!platform && syncUrl) {
      if (syncUrl.includes('spotify.com')) platform = 'spotify';
      else if (syncUrl.includes('apple.com') || syncUrl.includes('itunes.apple.com')) platform = 'apple';
      else if (syncUrl.includes('music.yandex') || syncUrl.includes('yandex.')) platform = 'yandex';
      else if (syncUrl.includes('vk.com')) platform = 'vk';
      else if (syncUrl.includes('soundcloud.com')) platform = 'soundcloud';
      else if (syncUrl.includes('music.youtube.com')) platform = 'ytmusic';
      else if (syncUrl.includes('youtube.com') || syncUrl.includes('youtu.be')) platform = 'youtube';
      else if (syncUrl.includes('tiktok.com')) platform = 'tiktok';
      else if (syncUrl.includes('deezer.com')) platform = 'deezer';
    }

    if (!platform && pl.importedFrom) {
      platform = pl.importedFrom;
    }

    if (!platform && typeof pl.name === 'string') {
      const lowerName = pl.name.toLowerCase().trim();
      if (lowerName === 'spotify playlist' || lowerName.includes('spotify import')) platform = 'spotify';
      else if (lowerName === 'apple music playlist' || lowerName.includes('apple music')) platform = 'apple';
      else if (lowerName === 'yandex music playlist' || lowerName.includes('yandex music')) platform = 'yandex';
      else if (lowerName === 'vk music' || lowerName.includes('vk import')) platform = 'vk';
      else if (lowerName === 'tiktok track') platform = 'tiktok';
      else if (lowerName === 'imported playlist') platform = 'file';
    }

    if (!platform && pl.isImported) {
      platform = 'file';
    }

    if (!platform) return null;

    platform = String(platform).toLowerCase().trim();
    if (platform === 'applemusic') platform = 'apple';
    if (platform === 'yandexmusic') platform = 'yandex';
    if (platform === 'vkmusic') platform = 'vk';

    let rawTs = pl.importedAt ?? pl.lastSyncedAt ?? pl.createdAt;
    if (!rawTs && Array.isArray(pl.tracks) && pl.tracks[0] && typeof pl.tracks[0].addedAt === 'number') {
      rawTs = pl.tracks[0].addedAt;
    }
    let importedAt = Date.now();
    if (typeof rawTs === 'number' && !isNaN(rawTs) && rawTs > 0) {
      importedAt = rawTs;
    } else if (typeof rawTs === 'string' && rawTs.trim()) {
      const parsed = new Date(rawTs).getTime();
      if (!isNaN(parsed) && parsed > 0) importedAt = parsed;
    }

    return {
      platform,
      importedAt
    };
  }

  function getPlatformIconSvg(platform) {
    const p = String(platform || '').toLowerCase();
    if (p === 'spotify') {
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="#1ED760"><path d="M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2zm4.586 14.424c-.18.295-.563.387-.857.207-2.35-1.434-5.308-1.758-8.793-.963-.335.077-.67-.133-.746-.469-.077-.334.132-.67.467-.747 3.812-.871 7.085-.506 9.721 1.107.294.18.387.564.208.865zm1.224-2.72c-.226.367-.706.482-1.072.257-2.687-1.652-6.785-2.131-9.965-1.166-.413.127-.848-.106-.973-.517-.125-.413.108-.848.52-.973 3.632-1.102 8.147-.568 11.233 1.328.366.226.481.707.257 1.071zm.105-2.835C14.692 8.95 8.085 8.731 4.708 9.756c-.494.15-1.018-.129-1.168-.623-.15-.495.13-1.018.624-1.168 3.943-1.197 11.23-.944 15.045 1.32.444.264.59.84.327 1.284-.264.444-.84.59-1.284.327z"/></svg>';
    }
    if (p === 'apple') {
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="#FA243C"><path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.37c.58-.71.97-1.7 1.01-2.69-.85.04-1.88.58-2.49 1.29-.54.63-.98 1.64-.86 2.62.95.07 1.76-.51 2.34-1.22z"/></svg>';
    }
    if (p === 'vk') {
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="#0077FF"><path d="M15.684 0H8.316C1.592 0 0 1.592 0 8.316v7.368C0 22.408 1.592 24 8.316 24h7.368C22.408 24 24 22.408 24 15.684V8.316C24 1.592 22.408 0 15.684 0zm3.692 16.945h-1.668c-.63 0-.824-.5-1.957-1.636-1-.986-1.443-1.113-1.689-1.113-.346 0-.444.1-.444.577v1.547c0 .414-.133.625-1.23.625-1.815 0-3.83-1.101-5.253-3.155-2.14-3.033-2.73-5.319-2.73-5.787 0-.256.1-.495.59-.495h1.668c.444 0 .61.205.78.69.854 2.476 2.28 4.646 2.872 4.646.222 0 .324-.102.324-.662V9.827c-.07-.946-.554-1.026-.554-1.365 0-.166.138-.33.364-.33h2.3c.312 0 .424.164.424.536v3.29c0 .354.156.495.259.495.223 0 .408-.141.818-.55 1.254-1.405 2.148-3.565 2.148-3.565.118-.256.326-.406.77-.406h1.668c.501 0 .607.256.499.614-.205.952-2.186 3.73-2.287 3.883-.242.36-.337.52 0 .967.238.32 1.026.997 1.554 1.611.968 1.121 1.705 2.062 1.902 2.712.197.64-.108.971-.74.971z"/></svg>';
    }
    if (p === 'yandex') {
      return '<svg width="20" height="20" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="#FC3F1D"/><path fill="#fff" d="M13.5 17.5h-2.1l-3.2-6.5v6.5H6.2V6.5h2.2l3.2 6.4V6.5h1.9v11z"/></svg>';
    }
    if (p === 'youtube' || p === 'ytmusic') {
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="#FF0000"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>';
    }
    if (p === 'soundcloud') {
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="#FF5500"><path d="M11.56 8.87V17h8.77c1.47 0 2.67-1.19 2.67-2.66s-1.2-2.67-2.67-2.67c-.24 0-.46.03-.68.1-.38-1.74-1.92-3.03-3.76-3.03-.89 0-1.72.3-2.39.81-.35-.4-.83-.68-1.94-.68zm-1.5 1.48v6.65h.75V9.75c-.28.16-.54.36-.75.6zm-1.5.73v5.92h.75v-6.3c-.28.11-.53.24-.75.38zm-1.5.38v5.54h.75v-5.74c-.27.05-.52.12-.75.2zm-1.5.21v5.33h.75v-5.42c-.27.01-.52.05-.75.09zm-1.5.17v5.16h.75v-5.2c-.26 0-.51.01-.75.04zm-1.5.34v4.82h.75v-4.88c-.26.01-.51.03-.75.06zm-1.5.4v4.42h.75v-4.47c-.26.01-.5.03-.75.05zm-1.06.65v3.77h.75v-3.8c-.26.01-.5.02-.75.03z"/></svg>';
    }
    if (p === 'tiktok') {
      return '<svg width="20" height="20" viewBox="0 0 24 24"><path fill="#25F4EE" d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.24 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z" transform="translate(1, 1)"/><path fill="#FE2C55" d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.24 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z" transform="translate(-1, -1)"/><path fill="#FFFFFF" d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.24 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"/></svg>';
    }
    if (p === 'deezer') {
      return '<svg width="20" height="20" viewBox="0 0 24 24" fill="#A238FF"><path d="M18.8 6.7h4.8v2.7h-4.8zm0 3.7h4.8v2.7h-4.8zm0 3.7h4.8v2.7h-4.8zm0 3.7h4.8v2.7h-4.8zM12.6 10.4h4.8v2.7h-4.8zm0 3.7h4.8v2.7h-4.8zm0 3.7h4.8v2.7h-4.8zM6.3 14.1h4.8v2.7H6.3zm0 3.7h4.8v2.7H6.3zM0 17.8h4.8v2.7H0z"/></svg>';
    }
    return '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M12 1.25C11.5858 1.25 11.25 1.58579 11.25 2V12.9726L9.56944 11.0119C9.29988 10.6974 8.8264 10.661 8.51191 10.9306C8.19741 11.2001 8.16099 11.6736 8.43056 11.9881L11.4306 15.4881C11.573 15.6543 11.7811 15.75 12 15.75C12.2189 15.75 12.427 15.6543 12.5694 15.4881L15.5694 11.9881C15.839 11.6736 15.8026 11.2001 15.4881 10.9306C15.1736 10.661 14.7001 10.6974 14.4306 11.0119L12.75 12.9726L12.75 2C12.75 1.58579 12.4142 1.25 12 1.25Z" clip-rule="evenodd"/><path fill="currentColor" d="M14.25 9V9.37828C14.9836 9.11973 15.8312 9.2491 16.4642 9.79167C17.4077 10.6004 17.517 12.0208 16.7083 12.9643L13.7083 16.4643C13.2808 16.963 12.6568 17.25 12 17.25C11.3431 17.25 10.7191 16.963 10.2916 16.4643L7.29163 12.9643C6.48293 12.0208 6.5922 10.6004 7.53568 9.79167C8.16868 9.2491 9.01637 9.11973 9.74996 9.37828V9H8C5.17157 9 3.75736 9 2.87868 9.87868C2 10.7574 2 12.1716 2 15V16C2 18.8284 2 20.2426 2.87868 21.1213C3.75736 22 5.17157 22 7.99999 22H16C18.8284 22 20.2426 22 21.1213 21.1213C22 20.2426 22 18.8284 22 16V15C22 12.1716 22 10.7574 21.1213 9.87868C20.2426 9 18.8284 9 16 9H14.25Z"/></svg>';
  }

  async function syncPlaylistTracks(pl) {
    if (!pl || !pl.syncUrl) return;
    try {
      let rawTracks = [];
      let remoteName = '';
      let remoteCover = '';

      const isSpotify = (pl.syncPlatform === 'spotify') || (typeof pl.syncUrl === 'string' && pl.syncUrl.includes('spotify.com'));
      if (isSpotify) {
        const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/spotify-import?url=${encodeURIComponent(pl.syncUrl)}`, { headers: typeof spotifyHeaders !== 'undefined' ? spotifyHeaders : {} });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success || !Array.isArray(data.tracks)) {
          return;
        }
        rawTracks = data.tracks;
        remoteName = data.name || '';
        remoteCover = data.cover || '';
      } else {
        const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/playlist-import?url=${encodeURIComponent(pl.syncUrl)}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data || !data.success || !Array.isArray(data.tracks)) {
          return;
        }
        rawTracks = data.tracks;
        remoteName = data.name || '';
        remoteCover = data.cover || '';
      }

      const cleanedRawTracks = (Array.isArray(rawTracks) ? rawTracks : []).filter(tr => {
        if (!tr || typeof tr !== 'object') return false;
        const t = String(tr.title || '').trim();
        const a = String(tr.artist || '').trim();
        if (!t || /^(?:\[?\s*(?:deleted|private|unavailable)\s+video\s*\]?|удаленное\s+видео|личное\s+видео|видео\s+недоступно)$/i.test(t)) return false;
        if (/^untitled$/i.test(t) && (!a || /^unknown\s+artist$/i.test(a))) return false;
        return true;
      });
      const foundTracks = await matchSpotifyTracks(cleanedRawTracks, remoteName || pl.name, null, { playlistCover: remoteCover || pl.cover || '', silent: true });
      if (!Array.isArray(foundTracks)) return;

      const validFoundTracks = foundTracks.filter(tr => {
        if (!tr || !tr.title) return false;
        const t = String(tr.title || '').trim();
        const a = String(tr.artist || '').trim();
        if (/^untitled$/i.test(t) && (!a || /^unknown\s+artist$/i.test(a))) return false;
        const explicitLong = /\b(?:hour|hours|mix|set|live\s+set|full\s+album)\b/i.test(t);
        if (!explicitLong && Number(tr.duration) > 900) return false;
        return true;
      });

      const normalizeSyncText = (val) => String(val || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      const normalizeSyncUrl = (val) => String(val || '').trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
      const getTrackDedupKeys = (tr) => {
        const keys = [];
        if (!tr || typeof tr !== 'object') return keys;
        const cid = typeof getTrackCanonicalId === 'function' ? String(getTrackCanonicalId(tr) || '').trim().toLowerCase() : '';
        if (cid) keys.push('cid:' + cid);
        if (tr.id !== undefined && tr.id !== null && String(tr.id).trim()) {
          keys.push('id:' + String(tr.id).trim().toLowerCase());
        }
        const normUrl = normalizeSyncUrl(tr.originalUrl || tr.webpage_url || tr.sourceUrl || tr.url || '');
        if (normUrl) keys.push('url:' + normUrl);
        const normTitle = normalizeSyncText(tr.title);
        const normArtist = normalizeSyncText(tr.artist);
        if (normTitle) {
          keys.push('ta:' + normArtist + '::' + normTitle);
        }
        return keys;
      };

      const existingTracks = Array.isArray(pl.tracks) ? pl.tracks.filter(t => t && typeof t === 'object') : [];
      const seenKeys = new Set();
      for (const tr of existingTracks) {
        for (const k of getTrackDedupKeys(tr)) {
          seenKeys.add(k);
        }
      }

      const addedTracks = [];
      for (const tr of validFoundTracks) {
        const keys = getTrackDedupKeys(tr);
        if (keys.length === 0) continue;
        if (keys.some(k => seenKeys.has(k))) continue;
        for (const k of keys) seenKeys.add(k);
        addedTracks.push(stampAddedAt(tr));
      }

      pl.tracks = existingTracks.concat(addedTracks);
      pl.lastSyncedAt = Date.now();
      pl.updatedAt = Date.now();
      if (remoteCover && (!pl.cover || /i\.ytimg\.com\/vi\//i.test(pl.cover))) pl.cover = remoteCover;

      localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists));
      renderPlaylistsList();
      if (state.currentView === 'playlist-detail' && state.currentPlaylistId === pl.id) {
        openPlaylistDetail(pl.id);
      }
      if (typeof hydrateMissingPlaylistCovers === 'function') {
        hydrateMissingPlaylistCovers(pl);
      }
    } catch (err) {
      console.warn('[SyncPlaylist] error:', err);
    }
  }

  
  setInterval(async () => {
    try {
      const playlistsToSync = (state.playlists || []).filter(p => p && p.syncEnabled && p.syncUrl);
      for (const pl of playlistsToSync) {
        if (!pl.lastSyncedAt || (Date.now() - pl.lastSyncedAt > 15 * 60 * 1000)) {
          await syncPlaylistTracks(pl, false);
        }
      }
    } catch (_) {}
  }, 5 * 60 * 1000);

  var playlistRecsCache = playlistRecsCache || new Map();
  if (!playlistRecsCache._bounded) {
    playlistRecsCache._bounded = true;
    const origPlRecSet = playlistRecsCache.set.bind(playlistRecsCache);
    playlistRecsCache.set = (k, v) => {
      const res = origPlRecSet(k, v);
      if (playlistRecsCache.size > 25) {
        if (typeof boundMap === 'function') boundMap(playlistRecsCache, 25);
        else {
          const oldest = playlistRecsCache.keys().next().value;
          if (oldest !== undefined) playlistRecsCache.delete(oldest);
        }
      }
      return res;
    };
  }

  function updatePlaylistTracksUpper(pl) {
    if (!pl) return;
    const validTracks = Array.isArray(pl.tracks) ? pl.tracks.filter(t => t && typeof t === 'object') : [];
    const query = el.playlistSearchInput ? el.playlistSearchInput.value.trim().toLowerCase() : '';
    let filtered = validTracks;
    if (query) {
      filtered = validTracks.filter(t =>
        (t.title && t.title.toLowerCase().includes(query)) ||
        (t.artist && t.artist.toLowerCase().includes(query))
      );
    }
    filtered = sortTracksFor('playlist', filtered, pl.id);
    const totalSec = validTracks.reduce((acc, t) => acc + (Number(t && t.duration) || 0), 0);
    const durStr = totalSec > 0 ? ` • ${formatPlaylistDuration(totalSec)}` : '';
    if (el.playlistDetailCount) {
      el.playlistDetailCount.textContent = (query ? `${filtered.length} of ${validTracks.length} tracks` : `${validTracks.length} tracks`) + durStr;
    }
    if (el.playlistTracksList) renderTracks(el.playlistTracksList, filtered, 'playlist');
    renderPlaylistsList();
  }

  function renderPlaylistRecsRows(recs, pl, listEl, sec) {
    if (!listEl) return;
    if (listEl._renderedRecs === recs && listEl.children.length > 0) return;
    listEl._renderedRecs = recs;
    listEl.innerHTML = '';
    listEl.style.removeProperty('padding-top');
    listEl.style.removeProperty('padding-bottom');
    if (!Array.isArray(recs) || recs.length === 0) {
      if (sec) sec.classList.add('hidden');
      return;
    }
    if (sec) sec.classList.remove('hidden');

    const currentCanonicalId = state.currentTrack ? getTrackCanonicalId(state.currentTrack) : '';
    const frag = document.createDocumentFragment();
    recs.forEach((track, idx) => {
      const row = createTrackRow(track, idx, currentCanonicalId, 'playlist-rec', recs, listEl);
      row._recAddLabel = typeof t === 'function' ? t('Add to playlist') : 'Add to playlist';
      row._recAddHandler = async () => {
        const added = await addTracksToPlaylistWithDuplicateCheck(pl, [track]);
        if (!added) return;
        const cached = playlistRecsCache.get(pl.id);
        if (Array.isArray(cached)) {
          const cIdx = cached.findIndex(t => (t.id && t.id === track.id) || (typeof isSameTrack === 'function' && isSameTrack(t, track)));
          if (cIdx !== -1) cached.splice(cIdx, 1);
        }
        row.remove();
        if (listEl.querySelectorAll('.track-row').length === 0 && sec) {
          sec.classList.add('hidden');
        }
      };
      frag.appendChild(row);
    });
    listEl.appendChild(frag);
  }

  async function loadPlaylistRecommendations(pl, forceRefresh = false) {
    const sec = document.getElementById('playlist-recs-section');
    const listEl = document.getElementById('playlist-recs-list');
    if (!sec || !listEl) return;

    if (localStorage.getItem('riff_show_playlist_recs') === '0') {
      sec.classList.add('hidden');
      return;
    }

    if (!pl || !Array.isArray(pl.tracks) || pl.tracks.length === 0) {
      sec.classList.add('hidden');
      return;
    }

    sec.classList.remove('hidden');
    if (!forceRefresh && playlistRecsCache.has(pl.id)) {
      renderPlaylistRecsRows(playlistRecsCache.get(pl.id) || [], pl, listEl, sec);
      return;
    }

    const rawSeeds = [...pl.tracks.slice(0, 3), ...pl.tracks.slice(-3)];
    const seedMap = new Map();
    for (const t of rawSeeds) {
      if (!t) continue;
      const cid = (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(t) : '') || t.id || `${t.artist}-${t.title}`;
      if (!seedMap.has(cid)) {
        seedMap.set(cid, {
          artist: t.artist || '',
          title: t.title || '',
          id: t.id || cid,
          weight: 3
        });
      }
    }
    const seeds = Array.from(seedMap.values());

    const avoid = {
      ids: pl.tracks.map(t => t && t.id).filter(Boolean),
      keys: pl.tracks.map(t => t && (typeof getTrackNormalizedKey === 'function' ? getTrackNormalizedKey(t.artist, t.title) : `${t.artist} - ${t.title}`)).filter(Boolean)
    };

    const refreshBtn = document.getElementById('btn-refresh-playlist-recs');
    if (refreshBtn && forceRefresh) refreshBtn.classList.add('is-refreshing');
    let recs = [];
    try {
      const port = state.serverPort || 38472;
      const res = await fetch(`http://127.0.0.1:${port}/api/vibe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seeds, avoid, limit: 10, refresh: forceRefresh })
      });
      const data = await res.json();
      if (data && data.success && Array.isArray(data.tracks)) {
        const existingIds = new Set(pl.tracks.map(t => t && t.id).filter(Boolean));
        const existingCanon = new Set(pl.tracks.map(t => t && (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(t) : t.id)).filter(Boolean));
        const existingKeys = new Set(pl.tracks.map(t => t && (typeof getTrackNormalizedKey === 'function' ? getTrackNormalizedKey(t.artist, t.title) : '')).filter(Boolean));

        recs = data.tracks.filter(t => {
          if (!t) return false;
          const cid = typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(t) : t.id;
          const k = typeof getTrackNormalizedKey === 'function' ? getTrackNormalizedKey(t.artist, t.title) : '';
          if (t.id && existingIds.has(t.id)) return false;
          if (cid && existingCanon.has(cid)) return false;
          if (k && existingKeys.has(k)) return false;
          return true;
        }).slice(0, 10);
      }
    } catch (err) {
      console.error('Failed to fetch playlist recommendations', err);
    } finally {
      if (refreshBtn && forceRefresh) refreshBtn.classList.remove('is-refreshing');
    }

    playlistRecsCache.set(pl.id, recs);
    if (state.currentPlaylistId === pl.id) {
      renderPlaylistRecsRows(recs, pl, listEl, sec);
    }
  }

  function updatePlaylistTitleFit() {
    const titleEl = el.playlistDetailTitle || document.getElementById('playlist-detail-title');
    if (!titleEl) return;
    const text = (titleEl.textContent || '').trim();
    const len = text.length;
    titleEl.classList.remove('title-size-md', 'title-size-lg', 'title-overflow-mask');

    if (len > 32) {
      titleEl.classList.add('title-size-lg');
    } else if (len > 15) {
      titleEl.classList.add('title-size-md');
    }

    requestAnimationFrame(() => {
      if (titleEl.scrollWidth > titleEl.clientWidth + 2) {
        if (!titleEl.classList.contains('title-size-lg')) {
          if (titleEl.classList.contains('title-size-md')) {
            titleEl.classList.remove('title-size-md');
            titleEl.classList.add('title-size-lg');
          } else {
            titleEl.classList.add('title-size-md');
          }
        }
        if (titleEl.scrollWidth > titleEl.clientWidth + 2) {
          titleEl.classList.add('title-overflow-mask');
        }
      }
    });
  }
  window.addEventListener('resize', () => {
    if (state.currentView === 'playlist-detail') {
      updatePlaylistTitleFit();
    }
  });

  function getPlaylistById(playlistId) {
    if (!playlistId) return null;
    const saved = (state.playlists || []).find(p => p.id === playlistId);
    if (saved) return saved;
    if (state.previewPlaylists && state.previewPlaylists[playlistId]) {
      return state.previewPlaylists[playlistId];
    }
    if (state.currentPlaylist && state.currentPlaylist.id === playlistId) {
      return state.currentPlaylist;
    }
    return null;
  }
  window.getPlaylistById = getPlaylistById;

  const _commPlaylistInFlight = new Map();
  const _commPlaylistMetaCache = new Map();
  const COMM_PL_CACHE_TTL_MS = 18 * 3600 * 1000;

  function resolveCommunityPlaylistIds(item) {
    if (!item || (!item.browseId && !item.playlistId)) return null;
    const rawBrowse = String(item.browseId || '').trim();
    const rawPlId = String(item.playlistId || '').trim();
    const playlistId = rawPlId || (rawBrowse.startsWith('VL') ? rawBrowse.slice(2) : rawBrowse);
    if (!playlistId) return null;
    const browseId = rawBrowse.startsWith('VL') ? rawBrowse : ('VL' + playlistId);
    return { playlistId, browseId, cacheKey: 'comm_pl_tracks_v1_' + playlistId };
  }

  function prefetchCommunityPlaylistTracks(item) {
    const ids = resolveCommunityPlaylistIds(item);
    if (!ids) return Promise.resolve(null);
    const cachedTracks = window.HomeCache && window.HomeCache.get(ids.cacheKey, COMM_PL_CACHE_TTL_MS);
    if (Array.isArray(cachedTracks) && cachedTracks.length > 0) {
      const meta = _commPlaylistMetaCache.get(ids.playlistId) || {};
      return Promise.resolve({
        tracks: cachedTracks,
        cover: meta.cover || '',
        name: meta.name || '',
        author: meta.author || ''
      });
    }
    const existing = _commPlaylistInFlight.get(ids.playlistId);
    if (existing) return existing;
    const port = state.serverPort || 38472;
    const p = fetch(`http://127.0.0.1:${port}/api/community-playlist-tracks?id=${encodeURIComponent(ids.browseId)}`)
      .then(r => r.json())
      .then(data => {
        if (data && data.success && Array.isArray(data.tracks) && data.tracks.length > 0) {
          if (window.HomeCache) window.HomeCache.set(ids.cacheKey, data.tracks);
          _commPlaylistMetaCache.set(ids.playlistId, {
            cover: data.cover || '',
            name: data.name || '',
            author: data.author || ''
          });
          if (_commPlaylistMetaCache.size > 80) {
            const firstKey = _commPlaylistMetaCache.keys().next().value;
            if (firstKey !== undefined) _commPlaylistMetaCache.delete(firstKey);
          }
          return {
            tracks: data.tracks,
            cover: data.cover || '',
            name: data.name || '',
            author: data.author || ''
          };
        }
        return null;
      })
      .catch(() => null)
      .finally(() => {
        _commPlaylistInFlight.delete(ids.playlistId);
      });
    _commPlaylistInFlight.set(ids.playlistId, p);
    return p;
  }
  window.prefetchCommunityPlaylistTracks = prefetchCommunityPlaylistTracks;

  async function openCommunityPlaylist(item) {
    const ids = resolveCommunityPlaylistIds(item);
    if (!ids) return;
    const { playlistId, browseId, cacheKey } = ids;
    const syncUrl = 'https://music.youtube.com/playlist?list=' + encodeURIComponent(playlistId);

    const existingSaved = (state.playlists || []).find(p =>
      (p.communityBrowseId && p.communityBrowseId === browseId) ||
      (p.communityPlaylistId && p.communityPlaylistId === playlistId) ||
      (p.syncUrl && p.syncUrl.includes(playlistId))
    );
    const rawCover = item.thumbnail || (Array.isArray(item.thumbnails) && item.thumbnails[0]) || '';
    const htUrls = Array.isArray(item.halftoneUrls) && item.halftoneUrls.length > 0
      ? item.halftoneUrls.slice(0, 4)
      : (Array.isArray(item.trackThumbnails) && item.trackThumbnails.length >= 4
        ? item.trackThumbnails.slice(0, 4)
        : (rawCover ? [rawCover] : []));
    const htSingle = typeof item.halftoneSingle === 'boolean'
      ? item.halftoneSingle
      : !(Array.isArray(item.trackThumbnails) && item.trackThumbnails.length >= 4 && !rawCover);

    if (existingSaved && Array.isArray(existingSaved.tracks) && existingSaved.tracks.length > 0) {
      if (!existingSaved.isCommunityHalftone) {
        existingSaved.isCommunityHalftone = true;
        existingSaved.halftoneUrls = htUrls;
        existingSaved.halftoneSingle = htSingle;
      }
      openPlaylistDetail(existingSaved.id);
      return;
    }

    if (!state.previewPlaylists) state.previewPlaylists = {};
    const previewId = 'comm_' + playlistId;
    const cachedTracks = window.HomeCache && window.HomeCache.get(cacheKey, COMM_PL_CACHE_TTL_MS);
    const hasCached = Array.isArray(cachedTracks) && cachedTracks.length > 0;

    state.previewPlaylists[previewId] = {
      id: previewId,
      isCommunityPreview: true,
      isCommunityHalftone: true,
      halftoneUrls: htUrls,
      halftoneSingle: htSingle,
      trackThumbnails: Array.isArray(item.trackThumbnails) ? item.trackThumbnails.slice(0, 4) : [],
      communityBrowseId: browseId,
      communityPlaylistId: playlistId,
      name: item.title || 'Community Playlist',
      author: item.author || '',
      views: item.views || '',
      cover: rawCover,
      syncUrl,
      importedPlatform: 'ytmusic',
      tracks: hasCached ? cachedTracks : [],
      _loadingTracks: !hasCached
    };

    openPlaylistDetail(previewId);
    if (hasCached) return;

    const data = await prefetchCommunityPlaylistTracks(item);
    const target = state.previewPlaylists && state.previewPlaylists[previewId];
    if (!target) return;
    target._loadingTracks = false;
    if (data && Array.isArray(data.tracks) && data.tracks.length > 0) {
      target.tracks = data.tracks;
      if (!target.cover && data.cover) target.cover = data.cover;
      if ((!target.name || target.name === 'Community Playlist') && data.name) target.name = data.name;
      if (!target.author && data.author) target.author = data.author;
    } else {
      showToast(typeof t === 'function' ? t('No tracks found') : 'No tracks found', 'error');
    }
    if (state.currentView === 'playlist-detail' && state.currentPlaylistId === previewId) {
      openPlaylistDetail(previewId);
    }
  }
  window.openCommunityPlaylist = openCommunityPlaylist;

  function openPlaylistDetail(playlistId) {
    const pl = getPlaylistById(playlistId);
    if (!pl) return;
    const isPreview = Boolean(pl.isCommunityPreview);
    const isSwitchingPlaylist = state.currentView !== 'playlist-detail' || state.currentPlaylistId !== playlistId;
    state.currentPlaylistId = playlistId;
    state.currentPlaylist = pl;
    if (isSwitchingPlaylist) {
      if (typeof clearTrackSelection === 'function') clearTrackSelection();
      const plMainScrollEl = el.mainContent || document.getElementById('main-content') || document.querySelector('.main-content');
      if (plMainScrollEl) plMainScrollEl.scrollTop = 0;
      const plViewScrollEl = el.viewPlaylistDetail || document.getElementById('view-playlist-detail');
      if (plViewScrollEl) plViewScrollEl.scrollTop = 0;
    }
    pl.lastOpenedAt = Date.now();
    if (!Array.isArray(pl.tracks)) {
      pl.tracks = [];
    } else if (pl.tracks.some(t => !t || typeof t !== 'object')) {
      pl.tracks = pl.tracks.filter(t => t && typeof t === 'object');
      if (!isPreview) {
        try { localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists)); } catch (_) {}
      }
    }
    pl.tracks.forEach(t => { if (t && t._unavailNotice && !t.isUnavailable) delete t._unavailNotice; });
    const detailRoot = el.viewPlaylistDetail || document.getElementById('view-playlist-detail');
    const detailActionsBar = detailRoot ? detailRoot.querySelector('.action-bar.playlist-actions') : null;
    document.querySelectorAll('#view-favorites #btn-save-community-playlist, #view-favorites .comm-save-lib-btn').forEach(node => node.remove());
    const btnAddLocalPl = document.getElementById('btn-playlist-add-local');
    if (btnAddLocalPl) btnAddLocalPl.style.display = isPreview ? 'none' : '';
    const btnMorePl = document.getElementById('btn-playlist-more');
    if (btnMorePl) btnMorePl.style.display = isPreview ? 'none' : '';
    const existingSaveCommBtn = detailRoot ? detailRoot.querySelector('#btn-save-community-playlist') : null;
    if (isPreview) {
      const shuffleBtn = detailRoot ? detailRoot.querySelector('#btn-play-playlist-shuffle') : null;
      let saveBtn = existingSaveCommBtn;
      if (saveBtn && detailActionsBar && saveBtn.parentNode !== detailActionsBar) {
        saveBtn.remove();
        saveBtn = null;
      }
      if (!saveBtn && detailActionsBar) {
        saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.id = 'btn-save-community-playlist';
        saveBtn.className = 'comm-save-lib-btn';
        if (shuffleBtn && shuffleBtn.parentNode === detailActionsBar) {
          detailActionsBar.insertBefore(saveBtn, shuffleBtn.nextSibling);
        } else {
          detailActionsBar.appendChild(saveBtn);
        }
      }
      if (saveBtn) {
        const isAlreadySaved = Boolean((state.playlists || []).some(p =>
          (pl.communityBrowseId && p.communityBrowseId === pl.communityBrowseId) ||
          (pl.communityPlaylistId && p.communityPlaylistId === pl.communityPlaylistId) ||
          (pl.syncUrl && p.syncUrl === pl.syncUrl)
        ));
        saveBtn.classList.toggle('is-saved', isAlreadySaved);
        saveBtn.disabled = isAlreadySaved;
        const lbl = typeof t === 'function'
          ? t(isAlreadySaved ? 'Added to library' : 'Add to library')
          : (isAlreadySaved ? 'Added to library' : 'Add to library');
        saveBtn.innerHTML = isAlreadySaved
          ? `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg><span>${escapeHtml(lbl)}</span>`
          : `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg><span>${escapeHtml(lbl)}</span>`;
        saveBtn.onclick = (e) => {
          e.stopPropagation();
          if (isAlreadySaved) return;
          if (pl._loadingTracks || !Array.isArray(pl.tracks) || pl.tracks.length === 0) {
            return;
          }
          const savedPl = createPlaylist(pl.name || 'Community Playlist', pl.tracks, pl.cover || '', {
            importedPlatform: 'ytmusic',
            importedAt: Date.now(),
            syncUrl: pl.syncUrl || '',
            communityBrowseId: pl.communityBrowseId || '',
            communityPlaylistId: pl.communityPlaylistId || '',
            isCommunityHalftone: true,
            halftoneUrls: Array.isArray(pl.halftoneUrls) ? pl.halftoneUrls.slice(0, 4) : [],
            halftoneSingle: Boolean(pl.halftoneSingle),
            skipOpen: true
          });
          if (savedPl) {
            if (state.previewPlaylists) delete state.previewPlaylists[pl.id];
            openPlaylistDetail(savedPl.id);
          }
        };
      }
    } else {
      document.querySelectorAll('#btn-save-community-playlist, .comm-save-lib-btn').forEach(node => node.remove());
    }
    if (el.playlistDetailTitle) {
      el.playlistDetailTitle.textContent = pl.name || 'Untitled';
      el.playlistDetailTitle.contentEditable = 'false';
      el.playlistDetailTitle.classList.remove('playlist-inline-editable', 'is-editing');
      updatePlaylistTitleFit();
      const editBtn = el.btnEditPlaylistTitle || document.getElementById('btn-edit-playlist-title');
      if (editBtn) {
        editBtn.style.display = isPreview ? 'none' : '';
        editBtn.onclick = isPreview ? null : (e) => {
          e.stopPropagation();
          el.playlistDetailTitle.contentEditable = 'plaintext-only';
          el.playlistDetailTitle.classList.add('playlist-inline-editable', 'is-editing');
          el.playlistDetailTitle.focus();
          try {
            const range = document.createRange();
            range.selectNodeContents(el.playlistDetailTitle);
            const sel = window.getSelection();
            if (sel) {
              sel.removeAllRanges();
              sel.addRange(range);
            }
          } catch (_) {}
        };
      }
      el.playlistDetailTitle.onkeydown = isPreview ? null : (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          el.playlistDetailTitle.blur();
        }
      };
      el.playlistDetailTitle.onblur = isPreview ? null : () => {
        const newName = el.playlistDetailTitle.textContent.trim() || pl.name || 'Untitled';
        if (pl.name !== newName) {
          pl.name = newName;
          localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists));
          renderPlaylistsList();
        }
        el.playlistDetailTitle.textContent = pl.name;
        el.playlistDetailTitle.contentEditable = 'false';
        el.playlistDetailTitle.classList.remove('playlist-inline-editable', 'is-editing');
        updatePlaylistTitleFit();
      };
    }

    if (el.playlistDetailTitle) {
      const oldBadge = document.getElementById('playlist-sync-badge');
      if (oldBadge) oldBadge.remove();

      let syncWrap = document.getElementById('playlist-sync-wrap');
      if (pl.syncEnabled === true && pl.syncUrl) {
        if (!syncWrap) {
          syncWrap = document.createElement('span');
          syncWrap.id = 'playlist-sync-wrap';
          syncWrap.className = 'playlist-sync-wrap';
          syncWrap.innerHTML = `
            <button type="button" class="playlist-sync-btn" id="btn-playlist-sync" aria-label="Synchronize playlist" style="background:transparent!important;border:none!important;box-shadow:none!important;outline:none!important;padding:0!important;width:24px!important;height:24px!important;">
              <svg class="sync-check-icon" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M18.4697 6.46967C18.7626 6.17678 19.2373 6.17678 19.5302 6.46967C19.8231 6.76256 19.8231 7.23732 19.5302 7.53022L9.53022 17.5302C9.23732 17.8231 8.76256 17.8231 8.46967 17.5302L4.46967 13.5302C4.17678 13.2373 4.17678 12.7626 4.46967 12.4697C4.76256 12.1768 5.23732 12.1768 5.53022 12.4697L8.99994 15.9394L18.4697 6.46967Z"/></svg>
              <svg class="sync-spin-icon" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M18.2577 3.50828C18.538 3.62437 18.7207 3.89785 18.7207 4.20119V8.44383C18.7207 8.85805 18.3849 9.19383 17.9707 9.19383H13.728C13.4247 9.19383 13.1512 9.0111 13.0351 8.73085C12.9191 8.45059 12.9832 8.128 13.1977 7.9135L14.8007 6.3105C12.1674 5.20912 9.01606 5.7309 6.87348 7.87348C4.04217 10.7048 4.04217 15.2952 6.87348 18.1265C9.70478 20.9578 14.2952 20.9578 17.1265 18.1265C18.7727 16.4803 19.4622 14.2401 19.1935 12.0937C19.142 11.6827 19.4335 11.3078 19.8445 11.2563C20.2555 11.2049 20.6304 11.4963 20.6819 11.9073C21.0057 14.4934 20.1746 17.1997 18.1872 19.1872C14.7701 22.6043 9.2299 22.6043 5.81282 19.1872C2.39573 15.7701 2.39573 10.2299 5.81282 6.81282C8.55119 4.07444 12.6515 3.5312 15.9309 5.18028L17.4404 3.67086C17.6549 3.45637 17.9774 3.3922 18.2577 3.50828Z"/></svg>
            </button>
            <span class="playlist-sync-tip" id="playlist-sync-tip">
              <span class="sync-tip-head">${typeof t === 'function' ? escapeHtml(t('Playlist synchronization')) : 'Playlist synchronization'}</span>
              <span class="sync-tip-body" id="sync-tip-time"></span>
              <span class="sync-tip-cta">${typeof t === 'function' ? escapeHtml(t('Click to sync now')) : 'Click to sync now'}</span>
            </span>
          `;
          el.playlistDetailTitle.parentNode.insertBefore(syncWrap, el.playlistDetailTitle.nextSibling);
        }
        const timeAgoStr = typeof formatRelativeTime === 'function' ? formatRelativeTime(pl.lastSyncedAt || Date.now()) : 'just now';
        const syncTipTime = syncWrap.querySelector('#sync-tip-time');
        const lastSyncLabel = typeof t === 'function' ? t('Last synchronization') : 'Last synchronization';
        if (syncTipTime) {
          syncTipTime.textContent = `${lastSyncLabel}: ${timeAgoStr}`;
        }
        syncWrap.classList.remove('hidden');
        syncWrap.style.display = 'inline-flex';
        syncWrap.onmouseenter = () => {
          const tip = syncWrap.querySelector('#playlist-sync-tip');
          if (!tip) return;
          tip.style.marginLeft = '0px';
          requestAnimationFrame(() => {
            const rect = tip.getBoundingClientRect();
            const pad = 12;
            if (rect.right > window.innerWidth - pad) {
              tip.style.marginLeft = `${Math.round(window.innerWidth - pad - rect.right)}px`;
            } else if (rect.left < pad) {
              tip.style.marginLeft = `${Math.round(pad - rect.left)}px`;
            }
          });
        };
        const syncBtn = syncWrap.querySelector('.playlist-sync-btn');
        if (syncBtn) {
          syncBtn.onclick = async (e) => {
            e.stopPropagation();
            if (syncBtn.classList.contains('syncing')) return;
            syncBtn.classList.add('syncing');
            try {
              await Promise.all([
                syncPlaylistTracks(pl),
                new Promise(r => setTimeout(r, 450))
              ]);
            } finally {
              syncBtn.classList.remove('syncing');
              const updatedTimeStr = typeof formatRelativeTime === 'function' ? formatRelativeTime(pl.lastSyncedAt || Date.now()) : 'just now';
              const tipTimeNode = syncWrap.querySelector('#sync-tip-time');
              if (tipTimeNode) tipTimeNode.textContent = `${lastSyncLabel}: ${updatedTimeStr}`;
            }
          };
        }
      } else if (syncWrap) {
        syncWrap.remove();
      }
    }

    const importInfo = typeof getPlaylistImportInfo === 'function' ? getPlaylistImportInfo(pl) : null;
    let importBadge = document.getElementById('playlist-import-badge-wrap');
    if (importInfo && importInfo.platform) {
      if (!pl.importedPlatform) pl.importedPlatform = importInfo.platform;
      if (!pl.importedAt) pl.importedAt = importInfo.importedAt;
      if (!importBadge) {
        importBadge = document.createElement('div');
        importBadge.id = 'playlist-import-badge-wrap';
        importBadge.className = 'playlist-import-badge-wrap';
      }
      const timeAgoStr = typeof formatRelativeTime === 'function' ? formatRelativeTime(importInfo.importedAt) : 'just now';
      importBadge.setAttribute('data-tooltip', timeAgoStr);
      importBadge.innerHTML = `
        <span class="playlist-import-source-icon" aria-label="${escapeHtml(importInfo.platform)}">
          ${getPlatformIconSvg(importInfo.platform)}
        </span>
        <div class="playlist-import-tooltip" role="tooltip">${escapeHtml(timeAgoStr)}</div>
      `;
      importBadge.onmouseenter = () => {
        const refreshed = (importInfo && importInfo.importedAt && typeof formatRelativeTime === 'function')
          ? formatRelativeTime(importInfo.importedAt)
          : timeAgoStr;
        importBadge.setAttribute('data-tooltip', refreshed);
        const tip = importBadge.querySelector('.playlist-import-tooltip');
        if (tip) tip.textContent = refreshed;
      };
      importBadge.classList.remove('hidden');
      importBadge.style.display = 'inline-flex';

      const shuffleBtn = detailRoot ? detailRoot.querySelector('#btn-play-playlist-shuffle') : document.getElementById('btn-play-playlist-shuffle');
      const moreBtn = detailRoot ? detailRoot.querySelector('#btn-playlist-more') : document.getElementById('btn-playlist-more');
      const actionsContainer = detailActionsBar;
      if (shuffleBtn && shuffleBtn.parentNode) {
        if (importBadge.previousElementSibling !== shuffleBtn) {
          shuffleBtn.parentNode.insertBefore(importBadge, shuffleBtn.nextSibling);
        }
      } else if (moreBtn && moreBtn.parentNode) {
        if (importBadge.nextElementSibling !== moreBtn) {
          moreBtn.parentNode.insertBefore(importBadge, moreBtn);
        }
      } else if (actionsContainer && importBadge.parentNode !== actionsContainer) {
        actionsContainer.appendChild(importBadge);
      }
    } else if (importBadge) {
      importBadge.remove();
    }

    const descEl = document.getElementById('playlist-detail-desc');
    if (descEl) {
      descEl.textContent = pl.description || '';
      if (isPreview) {
        descEl.contentEditable = 'false';
        descEl.classList.remove('playlist-inline-editable');
        descEl.onkeydown = null;
        descEl.onblur = null;
      } else {
        descEl.contentEditable = 'plaintext-only';
        descEl.classList.add('playlist-inline-editable');
        descEl.onkeydown = (e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            descEl.blur();
          }
        };
        descEl.onblur = () => {
          const newDesc = descEl.textContent.trim();
          if ((pl.description || '') !== newDesc) {
            pl.description = newDesc;
            localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists));
          }
          descEl.textContent = pl.description || '';
        };
      }
    }
    const query = el.playlistSearchInput ? el.playlistSearchInput.value.trim().toLowerCase() : '';
    const safeTracks = (pl.tracks || []).filter(t => t && typeof t === 'object');
    let filtered = safeTracks;
    if (query) {
      filtered = filtered.filter(t =>
      (t.title && t.title.toLowerCase().includes(query)) ||
      (t.artist && t.artist.toLowerCase().includes(query))
      );
    }
    filtered = sortTracksFor('playlist', filtered, pl.id);
    const plSortMode = getTrackSortMode('playlist');
    if (el.playlistSort) {
      el.playlistSort.value = plSortMode;
      const plLabel = document.getElementById('playlist-sort-label');
      const plMenu = document.getElementById('playlist-sort-menu');
      if (plMenu) {
        plMenu.querySelectorAll('.m3-dropdown-option').forEach(opt => {
          const isSel = opt.dataset.value === plSortMode;
          opt.classList.toggle('selected', isSel);
          if (isSel && plLabel) plLabel.textContent = opt.textContent;
        });
      }
    }
    if (typeof syncTableSortHeaders === 'function') syncTableSortHeaders('playlist', plSortMode);
    const totalSec = safeTracks.reduce((acc, t) => acc + (Number(t && t.duration) || 0), 0);
    const durStr = totalSec > 0 ? ` • ${formatPlaylistDuration(totalSec)}` : '';
    const authorPrefix = (isPreview && pl.author) ? `${pl.author} • ` : '';
    if (el.playlistDetailCount) {
      if (isPreview && pl._loadingTracks) {
        el.playlistDetailCount.textContent = [pl.author, pl.views].filter(Boolean).join(' • ') || (typeof t === 'function' ? t('Loading...') : 'Loading...');
      } else {
        el.playlistDetailCount.textContent = authorPrefix + (query ? `${filtered.length} of ${(pl.tracks || []).length} tracks` : `${(pl.tracks || []).length} tracks`) + durStr;
      }
    }
    const detailCover = document.getElementById('playlist-detail-cover');
    if (detailCover) {
      const useCommHalftone = Boolean(pl.isCommunityPreview || pl.isCommunityHalftone || pl.communityBrowseId || pl.communityPlaylistId);
      detailCover.classList.remove('dm-cover-wrap', 'comm-halftone-wrap', 'mix-halftone-ready', 'mix-halftone-fallback');
      delete detailCover.dataset.halftoneToken;
      renderPlaylistCover(detailCover, pl, 204);
      if (useCommHalftone && typeof window.applyMixHalftone === 'function') {
        const storedUrls = Array.isArray(pl.halftoneUrls) ? pl.halftoneUrls.filter(Boolean) : [];
        const thumb4 = Array.isArray(pl.trackThumbnails) ? pl.trackThumbnails.filter(Boolean).slice(0, 4) : [];
        const baseCover = pl.cover && typeof pl.cover === 'string' && pl.cover.trim() ? pl.cover.trim() : '';
        const firstTrackCover = (!baseCover && Array.isArray(pl.tracks) && pl.tracks[0]) ? getTrackThumbUrl(pl.tracks[0]) : '';
        const htUrls = storedUrls.length > 0 ? storedUrls : (thumb4.length >= 4 ? thumb4 : (baseCover ? [baseCover] : (firstTrackCover ? [firstTrackCover] : [])));
        const isSingleHt = typeof pl.halftoneSingle === 'boolean'
          ? pl.halftoneSingle
          : (htUrls.length === 1 || (Boolean(baseCover) && thumb4.length < 4));
        if (htUrls.length > 0) {
          detailCover.classList.add('dm-cover-wrap', 'comm-halftone-wrap');
          const htImg = document.createElement('img');
          htImg.className = 'mix-halftone-img';
          htImg.alt = '';
          htImg.decoding = 'async';
          htImg.setAttribute('aria-hidden', 'true');
          detailCover.appendChild(htImg);
          window.applyMixHalftone(detailCover, htUrls, { single: isSingleHt });
        }
      }
      if (isPreview) {
        detailCover.style.cursor = 'default';
        detailCover.onclick = null;
      } else {
        detailCover.style.cursor = 'pointer';
        detailCover.onclick = async () => {
          if (detailCover._zoomedFlag) return;
          if (window.electronAPI && window.electronAPI.pickMedia) {
            const url = await window.electronAPI.pickMedia();
            if (url) {
              pl.cover = url;
              localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists));
              openPlaylistDetail(playlistId);
            }
          }
        };
      }
      if (typeof bindCoverHoldZoom === 'function') bindCoverHoldZoom(detailCover);
    }
    const coverSrc = (pl && pl.cover) ? proxiedThumb(pl.cover) : ((pl.tracks && pl.tracks[0]) ? getTrackThumbUrl(pl.tracks[0]) : '');
    const headerEl = el.viewPlaylistDetail ? el.viewPlaylistDetail.querySelector('.playlist-detail-header') : document.querySelector('.playlist-detail-header');
    const plHeroFx = document.getElementById('playlist-hero-fx');
    if (plHeroFx && headerEl) {
      if (plHeroFx.parentElement !== headerEl) {
        headerEl.prepend(plHeroFx);
      }
    }
    if (coverSrc) {
      getCoverDominantColors(coverSrc).then(([domColor]) => {
        if (state.currentPlaylistId === playlistId) {
          if (el.viewPlaylistDetail) el.viewPlaylistDetail.style.setProperty('--playlist-accent-color', domColor);
          if (plHeroFx) plHeroFx.style.setProperty('--playlist-accent-color', domColor);
          if (headerEl) headerEl.style.setProperty('--playlist-accent-color', domColor);
          document.documentElement.style.setProperty('--playlist-accent-color', domColor);
        }
      });
    } else {
      if (el.viewPlaylistDetail) el.viewPlaylistDetail.style.removeProperty('--playlist-accent-color');
      if (plHeroFx) plHeroFx.style.removeProperty('--playlist-accent-color');
      if (headerEl) headerEl.style.setProperty('--playlist-accent-color', 'var(--md-sys-color-primary)');
      document.documentElement.style.removeProperty('--playlist-accent-color');
    }
    if (el.playlistTracksList) {
      if (isPreview && pl._loadingTracks) {
        el.playlistTracksList._virtualTracks = null;
        el.playlistTracksList._lastStartIndex = -1;
        el.playlistTracksList._lastEndIndex = -1;
        el.playlistTracksList.style.removeProperty('padding-top');
        el.playlistTracksList.style.removeProperty('padding-bottom');
        el.playlistTracksList.setAttribute('aria-busy', 'true');
        el.playlistTracksList.innerHTML = typeof window.buildTrackListSkeletonHtml === 'function'
          ? window.buildTrackListSkeletonHtml(10)
          : '';
      } else {
        el.playlistTracksList.removeAttribute('aria-busy');
        renderTracks(el.playlistTracksList, filtered, 'playlist');
      }
    }
    switchView('playlist-detail');
    renderPlaylistsList();
    if (!isPreview) {
      loadPlaylistRecommendations(pl, false);
    } else {
      const recsSec = document.getElementById('playlist-recs-section');
      if (recsSec) recsSec.classList.add('hidden');
    }
    if (typeof window.refreshOverflowFades === 'function') window.refreshOverflowFades();
  }

  var btnRefreshPlaylistRecs = document.getElementById('btn-refresh-playlist-recs');
  if (btnRefreshPlaylistRecs) {
    btnRefreshPlaylistRecs.addEventListener('click', () => {
      loadPlaylistRecommendations(state.currentPlaylist, true);
    });
  }

  if (el.playlistSort) {
    el.playlistSort.addEventListener('change', () => {
      setTrackSortMode('playlist', el.playlistSort.value);
      if (state.currentPlaylistId) openPlaylistDetail(state.currentPlaylistId);
    });
    setupSortDropdown('playlist-sort-dropdown', 'playlist-sort-trigger', 'playlist-sort-menu', 'playlist-sort-label', el.playlistSort);
  }

  var plHeader = document.querySelector('.playlist-detail-header') || document.querySelector('.playlist-header') || document.querySelector('.playlist-actions');
  if (plHeader) {
    plHeader.addEventListener('contextmenu', (e) => {
      const plId = state.currentPlaylistId;
      if (!plId) return;
      openPlaylistInAppMenu(e, plId);
    });
  }

  function animateRemovePlaylistTrackRow(trackId, pl, sourceRow = null, removedTrack = null) {
    if (!el.playlistTracksList) return;
    if (Array.isArray(el.playlistTracksList._virtualTracks) && el.playlistTracksList._virtualTracks.length > 60) {
      const mainEl = el.mainContent || document.getElementById('main-content') || document.querySelector('.main-content');
      const savedTop = mainEl ? mainEl.scrollTop : 0;
      if (state.currentPlaylistId) openPlaylistDetail(state.currentPlaylistId);
      if (mainEl) mainEl.scrollTop = savedTop;
      return;
    }
    let targetRow = (sourceRow && sourceRow.isConnected && sourceRow.classList && sourceRow.classList.contains('track-row') && el.playlistTracksList.contains(sourceRow)) ? sourceRow : null;
    if (!targetRow || !targetRow.isConnected) {
      const rows = el.playlistTracksList.querySelectorAll('.track-row:not(.track-row-removing)');
      if (removedTrack) {
        rows.forEach(r => {
          if (!targetRow && r._trackData === removedTrack) targetRow = r;
        });
        if (!targetRow && typeof isSameTrack === 'function') {
          rows.forEach(r => {
            if (!targetRow && r._trackData && isSameTrack(r._trackData, removedTrack)) targetRow = r;
          });
        }
      }
      if (!targetRow && trackId) {
        rows.forEach(r => {
          if (!targetRow && ((r._trackData && (r._trackData.id === trackId || (typeof getTrackCanonicalId === 'function' && getTrackCanonicalId(r._trackData) === trackId))) || (r.dataset && (r.dataset.trackId === trackId || r.dataset.canonicalId === trackId)))) {
            targetRow = r;
          }
        });
      }
    }

    if (Array.isArray(el.playlistTracksList._virtualTracks)) {
      const vt = el.playlistTracksList._virtualTracks;
      let vIdx = -1;
      if (removedTrack) vIdx = vt.indexOf(removedTrack);
      if (vIdx === -1 && targetRow && targetRow._trackData) vIdx = vt.indexOf(targetRow._trackData);
      if (vIdx === -1 && removedTrack && typeof isSameTrack === 'function') {
        vIdx = vt.findIndex(t => t && isSameTrack(t, removedTrack));
      }
      if (vIdx === -1 && trackId) {
        vIdx = vt.findIndex(t => t && (t.id === trackId || (typeof getTrackCanonicalId === 'function' && getTrackCanonicalId(t) === trackId)));
      }
      if (vIdx !== -1) vt.splice(vIdx, 1);
    }

    const safeTracks = (pl.tracks || []).filter(t => t && typeof t === 'object');
    const query = el.playlistSearchInput ? el.playlistSearchInput.value.trim().toLowerCase() : '';
    let filteredCount = safeTracks.length;
    if (query) {
      filteredCount = safeTracks.filter(t =>
        (t.title && t.title.toLowerCase().includes(query)) ||
        (t.artist && t.artist.toLowerCase().includes(query))
      ).length;
    }
    const totalSec = safeTracks.reduce((acc, t) => acc + (Number(t && t.duration) || 0), 0);
    const durStr = totalSec > 0 ? ` • ${formatPlaylistDuration(totalSec)}` : '';
    if (el.playlistDetailCount) {
      el.playlistDetailCount.textContent = (query ? `${filteredCount} of ${safeTracks.length} tracks` : `${safeTracks.length} tracks`) + durStr;
    }

    const detailCover = document.getElementById('playlist-detail-cover');
    if (detailCover && !pl.cover) {
      renderPlaylistCover(detailCover, pl, 204);
    }

    if (targetRow) {
      targetRow.classList.add('track-row-removing');
      let immediateIdx = 0;
      el.playlistTracksList.querySelectorAll('.track-row:not(.track-row-removing)').forEach(r => {
        r.dataset.trackIndex = String(immediateIdx++);
      });
      setTimeout(() => {
        if (targetRow.parentNode) targetRow.remove();
        let idx = 0;
        el.playlistTracksList.querySelectorAll('.track-row:not(.track-row-removing)').forEach(r => {
          r.dataset.trackIndex = String(idx);
          const numEl = r.querySelector('.track-row-num');
          if (numEl) {
            const numSpan = numEl.querySelector('.track-num-text');
            if (numSpan) numSpan.textContent = String(idx + 1);
            else numEl.textContent = String(idx + 1);
          }
          idx++;
        });
        if (pl.tracks.length === 0) {
          el.playlistTracksList.innerHTML = '<div class="empty-hint">This playlist is empty</div>';
        }
      }, 260);
    } else if (pl.tracks.length === 0) {
      el.playlistTracksList.innerHTML = '<div class="empty-hint">This playlist is empty</div>';
    } else if (state.currentPlaylistId) {
      const mainEl = el.mainContent || document.getElementById('main-content') || document.querySelector('.main-content');
      const savedTop = mainEl ? mainEl.scrollTop : 0;
      openPlaylistDetail(state.currentPlaylistId);
      if (mainEl) mainEl.scrollTop = savedTop;
    }
  }

  function animateAddPlaylistTrackRows(tracks, pl) {
    if (!el.playlistTracksList || !pl) return;
    const trackList = Array.isArray(tracks) ? tracks : [tracks];
    if (trackList.length === 0) return;

    const emptyHint = el.playlistTracksList.querySelector('.empty-hint');
    if (emptyHint) emptyHint.remove();

    const safeTracks = (pl.tracks || []).filter(t => t && typeof t === 'object');
    const query = el.playlistSearchInput ? el.playlistSearchInput.value.trim().toLowerCase() : '';
    let filteredCount = safeTracks.length;
    if (query) {
      filteredCount = safeTracks.filter(t =>
        (t.title && t.title.toLowerCase().includes(query)) ||
        (t.artist && t.artist.toLowerCase().includes(query))
      ).length;
    }
    const totalSec = safeTracks.reduce((acc, t) => acc + (Number(t && t.duration) || 0), 0);
    const durStr = totalSec > 0 ? ` • ${formatPlaylistDuration(totalSec)}` : '';
    if (el.playlistDetailCount) {
      el.playlistDetailCount.textContent = (query ? `${filteredCount} of ${safeTracks.length} tracks` : `${safeTracks.length} tracks`) + durStr;
    }

    const detailCover = document.getElementById('playlist-detail-cover');
    if (detailCover && !pl.cover) {
      renderPlaylistCover(detailCover, pl, 204);
    }

    const currentCanonicalId = state.currentTrack ? getTrackCanonicalId(state.currentTrack) : '';
    const frag = document.createDocumentFragment();
    const newRows = [];

    const existingCount = el.playlistTracksList.querySelectorAll('.track-row:not(.track-row-removing)').length;
    trackList.forEach((t, i) => {
      const rowIdx = existingCount + i;
      const row = createTrackRow(t, rowIdx, currentCanonicalId, 'playlist', pl.tracks, el.playlistTracksList);
      row.classList.add('track-row-adding');
      frag.appendChild(row);
      newRows.push(row);
    });

    el.playlistTracksList.appendChild(frag);

    setTimeout(() => {
      newRows.forEach(r => r.classList.remove('track-row-adding'));
    }, 280);
  }

  function removeTrackFromCurrentPlaylist(trackOrId, sourceRow = null, targetIndex = -1, targetTrackObj = null) {
    const pl = state.playlists.find(p => p.id === state.currentPlaylistId);
    if (!pl || !Array.isArray(pl.tracks)) return;
    const trackObj = targetTrackObj || (trackOrId && typeof trackOrId === 'object' ? trackOrId : (sourceRow && sourceRow._trackData ? sourceRow._trackData : null));
    const trackId = (typeof trackOrId === 'string' || typeof trackOrId === 'number')
      ? String(trackOrId)
      : (trackObj ? String(trackObj.id || trackObj._id || (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(trackObj) : '') || '') : '');
    const targetSelKey = (trackObj && typeof getTrackSelectionKey === 'function') ? getTrackSelectionKey(trackObj) : '';
    const targetCanId = (trackObj && typeof getTrackCanonicalId === 'function') ? getTrackCanonicalId(trackObj) : '';
    const matchesTarget = (cand) => {
      if (!cand) return false;
      if (trackObj && cand === trackObj) return true;
      if (trackObj && typeof isSameTrack === 'function' && isSameTrack(cand, trackObj)) return true;
      if (targetSelKey && typeof getTrackSelectionKey === 'function' && getTrackSelectionKey(cand) === targetSelKey) return true;
      if (targetCanId && typeof getTrackCanonicalId === 'function' && getTrackCanonicalId(cand) === targetCanId) return true;
      if (trackId && (String(cand.id || '') === trackId || String(cand._id || '') === trackId || (typeof getTrackCanonicalId === 'function' && getTrackCanonicalId(cand) === trackId))) return true;
      return false;
    };

    let removeIdx = -1;
    if (typeof targetIndex === 'number' && targetIndex >= 0) {
      const displayed = (el.playlistTracksList && Array.isArray(el.playlistTracksList._virtualTracks)) ? el.playlistTracksList._virtualTracks : null;
      if (displayed && targetIndex < displayed.length && matchesTarget(displayed[targetIndex])) {
        if (typeof resolvePlaylistTrackIndex === 'function') {
          const resolved = resolvePlaylistTrackIndex(pl.tracks, displayed, targetIndex);
          if (resolved >= 0 && resolved < pl.tracks.length && matchesTarget(pl.tracks[resolved])) {
            removeIdx = resolved;
          }
        }
        if (removeIdx === -1) {
          const byRef = pl.tracks.indexOf(displayed[targetIndex]);
          if (byRef !== -1) removeIdx = byRef;
        }
      }
      if (removeIdx === -1 && targetIndex < pl.tracks.length && matchesTarget(pl.tracks[targetIndex])) {
        removeIdx = targetIndex;
      }
    }
    if (removeIdx === -1 && trackObj) {
      removeIdx = pl.tracks.indexOf(trackObj);
    }
    if (removeIdx === -1 && targetSelKey && typeof getTrackSelectionKey === 'function') {
      removeIdx = pl.tracks.findIndex(t => t && getTrackSelectionKey(t) === targetSelKey);
    }
    if (removeIdx === -1 && trackObj && typeof isSameTrack === 'function') {
      removeIdx = pl.tracks.findIndex(t => t && isSameTrack(t, trackObj));
    }
    if (removeIdx === -1 && (trackId || targetCanId)) {
      removeIdx = pl.tracks.findIndex(t => matchesTarget(t));
    }
    if (removeIdx === -1) return;

    const [removedTrack] = pl.tracks.splice(removeIdx, 1);
    const isRemovingCurrent = Boolean(
      state.currentTrack && (
        (removedTrack && isSameTrack(state.currentTrack, removedTrack)) ||
        (trackId && (
          state.currentTrack.id === trackId ||
          (typeof getTrackCanonicalId === 'function' && getTrackCanonicalId(state.currentTrack) === trackId)
        ))
      )
    );
    localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists));
    if (isRemovingCurrent && typeof window.stopAndResetPlayback === 'function') {
      window.stopAndResetPlayback();
    }
    if (typeof updateRpSaveButton === 'function') updateRpSaveButton();
    renderPlaylistsList();
    animateRemovePlaylistTrackRow(trackId || (removedTrack && removedTrack.id) || '', pl, sourceRow, removedTrack);
  }

  function deleteCurrentPlaylist() {
    if (!state.currentPlaylistId) return;
    const deletedId = String(state.currentPlaylistId);
    state.playlists = state.playlists.filter(p => p.id !== state.currentPlaylistId);
    localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists));
    removePlaylistFromAllFoldersSilent(deletedId);
    state.currentPlaylistId = null;
    renderPlaylistsList();
    switchView('discover');
  }

  function isTrackInPlaylist(pl, t) {
    if (!pl || !Array.isArray(pl.tracks) || !t) return false;
    const tKey = (t.artist && t.title && typeof getTrackNormalizedKey === 'function')
      ? getTrackNormalizedKey(t.artist, t.title)
      : '';
    return pl.tracks.some(existing => {
      if (!existing) return false;
      if (typeof isSameTrack === 'function' && isSameTrack(existing, t)) return true;
      if (t.id && existing.id && String(t.id) === String(existing.id)) return true;
      if (tKey && existing.artist && existing.title && typeof getTrackNormalizedKey === 'function') {
        if (getTrackNormalizedKey(existing.artist, existing.title) === tKey) return true;
      }
      return false;
    });
  }
  window.isTrackInPlaylist = isTrackInPlaylist;

  function askDuplicateTrackModal(plName, duplicateTracks) {
    return new Promise((resolve) => {
      const modal = document.getElementById('duplicate-track-modal');
      const titleEl = document.getElementById('duplicate-track-modal-title');
      const msgEl = document.getElementById('duplicate-track-modal-msg');
      const btnDoNotAdd = document.getElementById('btn-dup-do-not-add');
      const btnStillAdd = document.getElementById('btn-dup-still-add');
      if (!modal || !btnDoNotAdd || !btnStillAdd) {
        resolve(false);
        return;
      }
      const count = Array.isArray(duplicateTracks) ? duplicateTracks.length : 1;
      const firstTitle = (Array.isArray(duplicateTracks) ? duplicateTracks[0]?.title : duplicateTracks?.title) || 'Track';
      if (titleEl) titleEl.textContent = t('Already in playlist');
      if (msgEl) {
        msgEl.textContent = count > 1
          ? `${count} selected tracks are already in "${plName || 'playlist'}".`
          : `"${firstTitle}" is already in "${plName || 'playlist'}".`;
      }
      const cleanup = (stillAdd) => {
        btnDoNotAdd.onclick = null;
        btnStillAdd.onclick = null;
        modal.onclick = null;
        closeModal(modal);
        resolve(stillAdd);
      };
      btnDoNotAdd.onclick = (e) => { e.stopPropagation(); cleanup(false); };
      btnStillAdd.onclick = (e) => { e.stopPropagation(); cleanup(true); };
      modal.onclick = (e) => { if (e.target === modal) cleanup(false); };
      openModal(modal);
    });
  }
  window.askDuplicateTrackModal = askDuplicateTrackModal;

  async function addTracksToPlaylistWithDuplicateCheck(pl, inputTracks) {
    if (!pl) return false;
    if (!Array.isArray(pl.tracks)) pl.tracks = [];
    const list = (Array.isArray(inputTracks) ? inputTracks : [inputTracks]).filter(Boolean);
    if (list.length === 0) return false;

    const duplicates = list.filter(t => isTrackInPlaylist(pl, t));
    let tracksToInsert = list;

    if (duplicates.length > 0) {
      const stillAdd = await askDuplicateTrackModal(pl.name, duplicates);
      if (!stillAdd) {
        tracksToInsert = list.filter(t => !isTrackInPlaylist(pl, t));
        if (tracksToInsert.length === 0) return false;
      }
    }

    const stampedList = tracksToInsert.map(t => stampAddedAt(t));
    pl.tracks.push(...stampedList);
    localStorage.setItem('devsize_playlists', JSON.stringify(state.playlists));
    renderPlaylistsList();
    if (typeof updateRpSaveButton === 'function') updateRpSaveButton();

    if (state.currentView === 'playlist-detail' && state.currentPlaylistId === pl.id) {
      if (pl.tracks.length > 60 || stampedList.length > 30) {
        updatePlaylistTracksUpper(pl);
      } else {
        animateAddPlaylistTrackRows(stampedList, pl);
      }
    }

    return true;
  }
  window.addTracksToPlaylistWithDuplicateCheck = addTracksToPlaylistWithDuplicateCheck;

  async function addLocalFilesToPlaylist(targetPlaylistId) {
    const plId = targetPlaylistId || state.currentPlaylistId;
    const pl = (state.playlists || []).find(p => p.id === plId);
    if (!pl) return;
    if (!window.electronAPI || typeof window.electronAPI.pickLocalFiles !== 'function') return;
    try {
      const tracks = await window.electronAPI.pickLocalFiles();
      if (!tracks || tracks.length === 0) return;
      if (typeof mergeLocalFiles === 'function') {
        mergeLocalFiles(tracks);
      }
      await addTracksToPlaylistWithDuplicateCheck(pl, tracks);
    } catch (err) {
      console.warn('Add local files to playlist error:', err);
    }
  }
  window.addLocalFilesToPlaylist = addLocalFilesToPlaylist;

  var btnPlaylistAddLocal = document.getElementById('btn-playlist-add-local');
  if (btnPlaylistAddLocal) {
    btnPlaylistAddLocal.addEventListener('click', (e) => {
      e.stopPropagation();
      addLocalFilesToPlaylist(state.currentPlaylistId);
    });
  }

  var trackToAddToPlaylist = null;
  function openAddToPlaylistModal(track) {
    trackToAddToPlaylist = track;
    if (!el.playlistPickList) return;

    const trackPreviewEl = document.getElementById('add-playlist-track-preview');
    if (trackPreviewEl) {
      if (Array.isArray(track)) {
        trackPreviewEl.innerHTML = `
          <div class="add-playlist-track-preview-thumb" style="width: 40px; height: 40px; flex: 0 0 40px; display: flex; align-items: center; justify-content: center; background: var(--md-sys-color-surface-container-high); border-radius: 8px;">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M10.0909 11.9629L19.3636 8.63087V14.1707C18.8126 13.8538 18.1574 13.67 17.4545 13.67C15.4964 13.67 13.9091 15.096 13.9091 16.855C13.9091 18.614 15.4964 20.04 17.4545 20.04C19.4126 20.04 21 18.614 21 16.855C21 16.855 21 16.8551 21 16.855L21 7.49236C21 6.37238 21 5.4331 20.9123 4.68472C20.8999 4.57895 20.8852 4.4738 20.869 4.37569C20.7845 3.86441 20.6352 3.38745 20.347 2.98917C20.2028 2.79002 20.024 2.61055 19.8012 2.45628C19.7594 2.42736 19.716 2.39932 19.6711 2.3722L19.6621 2.36679C18.8906 1.90553 18.0233 1.93852 17.1298 2.14305C16.2657 2.34086 15.1944 2.74368 13.8808 3.23763L11.5963 4.09656C10.9806 4.32806 10.4589 4.52419 10.0494 4.72734C9.61376 4.94348 9.23849 5.1984 8.95707 5.57828C8.67564 5.95817 8.55876 6.36756 8.50501 6.81203C8.4545 7.22978 8.45452 7.7378 8.45455 8.33743V16.1307C7.90347 15.8138 7.24835 15.63 6.54545 15.63C4.58735 15.63 3 17.056 3 18.815C3 20.574 4.58735 22 6.54545 22C8.50355 22 10.0909 20.574 10.0909 18.815C10.0909 18.815 10.0909 18.8151 10.0909 18.815L10.0909 11.9629Z"/></svg>
          </div>
          <div class="add-playlist-track-preview-info">
            <span class="add-playlist-track-preview-title">${track.length} tracks selected</span>
            <span class="add-playlist-track-preview-artist">Bulk add to playlist</span>
          </div>
        `;
        trackPreviewEl.style.display = 'flex';
      } else if (track) {
        const thumb = getTrackThumbUrl(track) || '';
        trackPreviewEl.innerHTML = '';
        if (thumb) {
          const previewImg = document.createElement('img');
          previewImg.className = 'add-playlist-track-preview-thumb';
          previewImg.src = thumb;
          previewImg.alt = '';
          previewImg.style.width = '40px';
          previewImg.style.height = '40px';
          previewImg.style.flex = '0 0 40px';
          previewImg.onerror = () => { previewImg.style.visibility = 'hidden'; };
          trackPreviewEl.appendChild(previewImg);
        } else {
          const previewPlaceholder = document.createElement('div');
          previewPlaceholder.className = 'add-playlist-track-preview-thumb';
          previewPlaceholder.style.width = '40px';
          previewPlaceholder.style.height = '40px';
          previewPlaceholder.style.flex = '0 0 40px';
          previewPlaceholder.style.display = 'flex';
          previewPlaceholder.style.alignItems = 'center';
          previewPlaceholder.style.justifyContent = 'center';
          previewPlaceholder.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M13.75 2C13.75 1.58579 13.4142 1.25 13 1.25C12.5858 1.25 12.25 1.58579 12.25 2V14.5359C11.4003 13.7384 10.2572 13.25 9 13.25C6.37665 13.25 4.25 15.3766 4.25 18C4.25 20.6234 6.37665 22.75 9 22.75C11.6234 22.75 13.75 20.6234 13.75 18V6.243C14.9875 7.77225 16.8795 8.75 19 8.75C19.4142 8.75 19.75 8.41421 19.75 8C19.75 7.58579 19.4142 7.25 19 7.25C16.1005 7.25 13.75 4.8995 13.75 2Z"/></svg>';
          trackPreviewEl.appendChild(previewPlaceholder);
        }

        const previewInfo = document.createElement('div');
        previewInfo.className = 'add-playlist-track-preview-info';

        const previewTitle = document.createElement('span');
        previewTitle.className = 'add-playlist-track-preview-title';
        previewTitle.textContent = track.title || 'untitled';

        const previewArtist = document.createElement('span');
        previewArtist.className = 'add-playlist-track-preview-artist';
        previewArtist.textContent = track.artist || 'unknown artist';

        previewInfo.appendChild(previewTitle);
        previewInfo.appendChild(previewArtist);
        trackPreviewEl.appendChild(previewInfo);
        trackPreviewEl.style.display = 'flex';
      } else {
        trackPreviewEl.style.display = 'none';
        trackPreviewEl.innerHTML = '';
      }
    }

    el.playlistPickList.innerHTML = '';
    if (state.playlists.length === 0) {
      el.playlistPickList.innerHTML = '<div class="empty-hint" style="padding: 24px 0; text-align: center; color: var(--md-sys-color-outline);">No playlists yet. Create one first.</div>';
    } else {
      const pickFrag = document.createDocumentFragment();
      state.playlists.forEach((pl, idx) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'playlist-pick-item';
        item.style.animationDelay = `${idx * 25}ms`;

        const isAlreadyAdded = !Array.isArray(track) && track ? isTrackInPlaylist(pl, track) : false;
        if (isAlreadyAdded) item.classList.add('already-added');

        const thumbEl = document.createElement('div');
        thumbEl.className = 'playlist-pick-thumb';
        thumbEl.style.width = '44px';
        thumbEl.style.height = '44px';
        thumbEl.style.flex = '0 0 44px';
        renderPlaylistCover(thumbEl, pl, 44);
        const coverImg = thumbEl.querySelector('img');
        if (coverImg) {
          coverImg.style.width = '44px';
          coverImg.style.height = '44px';
          coverImg.style.objectFit = 'cover';
        }

        const infoEl = document.createElement('div');
        infoEl.className = 'playlist-pick-info';
        const trackCount = (pl.tracks || []).length;

        const nameEl = document.createElement('span');
        nameEl.className = 'playlist-pick-name';
        nameEl.textContent = pl.name || 'untitled';

        const countEl = document.createElement('span');
        countEl.className = 'playlist-pick-count';
        countEl.textContent = `${trackCount} track${trackCount === 1 ? '' : 's'}`;

        infoEl.appendChild(nameEl);
        infoEl.appendChild(countEl);

        const actionEl = document.createElement('div');
        if (isAlreadyAdded) {
          actionEl.className = 'playlist-pick-badge in-playlist';
          actionEl.innerHTML = `
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M18.4697 6.46967C18.7626 6.17678 19.2373 6.17678 19.5302 6.46967C19.8231 6.76256 19.8231 7.23732 19.5302 7.53022L9.53022 17.5302C9.23732 17.8231 8.76256 17.8231 8.46967 17.5302L4.46967 13.5302C4.17678 13.2373 4.17678 12.7626 4.46967 12.4697C4.76256 12.1768 5.23732 12.1768 5.53022 12.4697L8.99994 15.9394L18.4697 6.46967Z"/></svg>
            Added
          `;
        } else {
          actionEl.className = 'playlist-pick-action-btn';
          actionEl.innerHTML = `
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M12.0205 3.25C12.4347 3.25005 12.7705 3.58582 12.7705 4V11.25H20C20.4142 11.25 20.75 11.5858 20.75 12C20.75 12.4142 20.4142 12.75 20 12.75H12.7705V20C12.7705 20.4142 12.4347 20.75 12.0205 20.75C11.6063 20.75 11.2705 20.4142 11.2705 20V12.75H4C3.58579 12.75 3.25 12.4142 3.25 12C3.25 11.5858 3.58579 11.25 4 11.25H11.2705V4C11.2705 3.58579 11.6063 3.25 12.0205 3.25Z"/></svg>
          `;
        }

        item.appendChild(thumbEl);
        item.appendChild(infoEl);
        item.appendChild(actionEl);

        item.addEventListener('click', async () => {
          if (el.addToPlaylistModal) closeModal(el.addToPlaylistModal);
          if (Array.isArray(track)) {
            await addTracksToPlaylistWithDuplicateCheck(pl, track);
            clearTrackSelection();
          } else if (track) {
            await addTracksToPlaylistWithDuplicateCheck(pl, [track]);
          }
        });

        pickFrag.appendChild(item);
      });
      el.playlistPickList.appendChild(pickFrag);
    }
    if (el.addToPlaylistModal) openModal(el.addToPlaylistModal);
  }


  function updateAccountHeroColors(imgSrc) {
    const hero = document.getElementById('tg-account-hero');
    if (!hero || !imgSrc) return;
    const img = new Image();
    img.crossOrigin = 'Anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 16;
        c.height = 16;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, 16, 16);
        const data = ctx.getImageData(0, 0, 16, 16).data;
        let rS = 0, gS = 0, bS = 0, cnt = 0;
        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          const r = data[i], g = data[i + 1], b = data[i + 2];
          if (a > 70 && (r + g + b) > 40 && (r + g + b) < 700) {
            rS += r; gS += g; bS += b; cnt++;
          }
        }
        const avgR = cnt > 0 ? Math.round(rS / cnt) : 120;
        const avgG = cnt > 0 ? Math.round(gS / cnt) : 60;
        const avgB = cnt > 0 ? Math.round(bS / cnt) : 90;
        const hsl = rgbToHsl(avgR, avgG, avgB);
        const h = hsl.h;
        const s = Math.max(24, Math.min(54, hsl.s || 40));
        hero.style.setProperty('--acc-c1', hslToHex(h, s, 38));
        hero.style.setProperty('--acc-c2', hslToHex((h + 8) % 360, Math.max(18, s - 8), 18));
      } catch (_) {}
    };
    img.src = imgSrc;
  }

  var devsizeMemes = [];
  var lastMemeUrl = '';
  async function loadEasterMemes() {
    const memeEl = document.getElementById('tg-easter-meme');
    if (!memeEl) return;
    if (devsizeMemes.length === 0) {
      try {
        const port = state.serverPort || 38472;
        const res = await fetch(`http://127.0.0.1:${port}/api/devsize-memes`);
        const data = await res.json();
        if (data && data.success && Array.isArray(data.files) && data.files.length > 0) {
          devsizeMemes = data.files;
          const initial = devsizeMemes[Math.floor(Math.random() * devsizeMemes.length)];
          lastMemeUrl = initial;
          memeEl.src = initial;
        }
      } catch (_) {}
    } else if (!memeEl.src || memeEl.src.endsWith('/')) {
      const initial = devsizeMemes[Math.floor(Math.random() * devsizeMemes.length)];
      lastMemeUrl = initial;
      memeEl.src = initial;
    }
  }

  var memeEl = document.getElementById('tg-easter-meme');
  if (memeEl) {
    let memeBusy = false;
    memeEl.onclick = (e) => {
      e.stopPropagation();
      if (memeBusy || !devsizeMemes || !devsizeMemes.length) return;
      memeBusy = true;
      let pool = devsizeMemes.filter(u => u !== lastMemeUrl);
      if (!pool.length) pool = devsizeMemes;
      const nextUrl = pool[Math.floor(Math.random() * pool.length)];
      lastMemeUrl = nextUrl;
      memeEl.classList.add('switching');
      setTimeout(() => {
        memeEl.src = nextUrl;
        memeEl.onload = () => {
          memeEl.classList.remove('switching');
          memeBusy = false;
        };
        setTimeout(() => {
          memeEl.classList.remove('switching');
          memeBusy = false;
        }, 150);
      }, 120);
    };
  }

  var DEFAULT_USER_AVATAR = "data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='32' fill='%232b2d31'/%3E%3Ccircle cx='32' cy='24' r='11' fill='%23949ba4'/%3E%3Cpath d='M12 56c0-11 9-18 20-18s20 7 20 18' fill='%23949ba4'/%3E%3C/svg%3E";

  function renderAccountBadgesUI() {
    const badges = typeof getAccountBadges === 'function' ? getAccountBadges() : { isOwner: false, isDonator: false };
    let html = '';
    if (badges.isOwner) {
      html += `<span class="account-badge-pill" data-badge="owner" data-tooltip="Riff Owner" aria-label="Riff Owner"><img class="account-badge-img" src="../../assets/ownerbadge.png" alt="Riff Owner" draggable="false" onerror="if(!this.dataset.fb){this.dataset.fb='1';this.src='/assets/ownerbadge.png';}else{this.parentElement.style.display='none';}" /></span>`;
    }
    if (badges.isDonator) {
      html += `<span class="account-badge-pill" data-badge="donator" data-tooltip="Riff Supporter" aria-label="Riff Supporter"><img class="account-badge-img" src="../../assets/donatorbadge.png" alt="Riff Supporter" draggable="false" onerror="if(!this.dataset.fb){this.dataset.fb='1';this.src='/assets/donatorbadge.png';}else{this.parentElement.style.display='none';}" /></span>`;
    }
    const heroBadges = document.getElementById('account-hero-badges');
    const navBadges = document.getElementById('settings-nav-account-badges');
    if (heroBadges) heroBadges.innerHTML = html;
    if (navBadges) navBadges.innerHTML = html;
  }
  window.renderAccountBadgesUI = renderAccountBadgesUI;

  function syncLocalAccountUI() {
    const nick = (localStorage.getItem('riff_user_nickname') || '').trim() || 'User';
    const avatar = (localStorage.getItem('riff_user_avatar') || '').trim() || DEFAULT_USER_AVATAR;
    const navName = document.getElementById('settings-nav-account-name');
    const nickInput = document.getElementById('account-nickname-input');
    const navAvatar = document.getElementById('settings-nav-avatar');
    const profAvatar = document.getElementById('account-profile-avatar');
    const topAvatar = document.getElementById('top-nav-avatar');

    if (navName) navName.textContent = nick;
    if (nickInput && document.activeElement !== nickInput) nickInput.value = nick;
    [navAvatar, profAvatar, topAvatar].forEach(img => {
      if (img) {
        img.onerror = () => { img.src = DEFAULT_USER_AVATAR; };
        img.src = avatar;
      }
    });

    renderAccountBadgesUI();

    if (!avatar.startsWith('data:image/svg+xml')) {
      updateAccountHeroColors(avatar);
    }
    loadEasterMemes();
  }
  window.syncLocalAccountUI = syncLocalAccountUI;

  var accountPromocodeInput = document.getElementById('account-promocode-input');
  if (accountPromocodeInput) {
    const tryRedeemPromo = (showInvalidToast = false) => {
      const val = accountPromocodeInput.value.trim();
      if (!val) return;
      if (typeof verifyAndApplyPromocode === 'function') {
        const matched = verifyAndApplyPromocode(val);
        if (matched) {
          accountPromocodeInput.value = '';
          renderAccountBadgesUI();
          showToast(matched === 'owner' ? 'Owner badge unlocked!' : 'Donator badge unlocked!', 'success');
        } else if (showInvalidToast) {
          showToast('Invalid promocode', 'error');
        }
      }
    };
    accountPromocodeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        tryRedeemPromo(true);
      }
    });
    accountPromocodeInput.addEventListener('input', () => {
      if (accountPromocodeInput.value.trim().length === 16) {
        tryRedeemPromo(false);
      }
    });
  }

  var accountNicknameInput = document.getElementById('account-nickname-input');
  if (accountNicknameInput) {
    accountNicknameInput.addEventListener('input', (e) => {
      const val = e.target.value;
      localStorage.setItem('riff_user_nickname', val);
      const navName = document.getElementById('settings-nav-account-name');
      if (navName) navName.textContent = val.trim() || 'User';
    });
    accountNicknameInput.addEventListener('blur', () => {
      if (!accountNicknameInput.value.trim()) {
        accountNicknameInput.value = 'User';
        localStorage.setItem('riff_user_nickname', 'User');
        syncLocalAccountUI();
      }
    });
  }

  var btnEditAccountName = document.getElementById('btn-edit-account-name');
  if (btnEditAccountName && accountNicknameInput) {
    btnEditAccountName.addEventListener('click', () => {
      accountNicknameInput.focus();
      accountNicknameInput.select();
    });
  }

  var btnPickAccountAvatar = document.getElementById('btn-pick-account-avatar');
  if (btnPickAccountAvatar) {
    btnPickAccountAvatar.addEventListener('click', async () => {
      if (window.electronAPI && window.electronAPI.pickMedia) {
        const url = await window.electronAPI.pickMedia();
        if (url) {
          localStorage.setItem('riff_user_avatar', url);
          syncLocalAccountUI();
        }
      }
    });
  }

  var btnResetAccountAvatar = document.getElementById('btn-reset-account-avatar');
  if (btnResetAccountAvatar) {
    btnResetAccountAvatar.addEventListener('click', () => {
      localStorage.removeItem('riff_user_avatar');
      syncLocalAccountUI();
    });
  }

  var btnAccExportRfacc = document.getElementById('btn-acc-export-rfacc');
  if (btnAccExportRfacc) {
    btnAccExportRfacc.addEventListener('click', () => {
      if (btnExportAccount) {
        btnExportAccount.click();
      }
    });
  }

  var btnAccImportRfacc = document.getElementById('btn-acc-import-rfacc');
  if (btnAccImportRfacc) {
    btnAccImportRfacc.addEventListener('click', () => {
      if (btnImportAccount) {
        btnImportAccount.click();
      }
    });
  }

  var btnAccOpenIntegrations = document.getElementById('btn-acc-open-integrations');
  if (btnAccOpenIntegrations) {
    btnAccOpenIntegrations.addEventListener('click', () => {
      showSettingsCategory('integrations');
    });
  }

  document.querySelectorAll('#acc-orbital-widget .acc-satellite-btn').forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const plat = btn.dataset.platform;
      if (plat === 'spotify') openSpotifyImportModal();
      else if (plat === 'youtube' || plat === 'ytmusic' || plat === 'soundcloud') openLinkImportModal(plat);
      else if (plat === 'lastfm') {
        const b = document.getElementById('btn-lastfm-open-modal');
        if (b) b.click();
        else showSettingsCategory('integrations');
      } else if (plat === 'discord') {
        showSettingsCategory('integrations');
      } else if (plat === 'wave') {
        playMyWave();
      } else {
        showSettingsCategory('integrations');
      }
    };
  });

  var btnAccLogout = document.getElementById('btn-acc-logout');
  if (btnAccLogout) {
    btnAccLogout.addEventListener('click', async () => {
      const confirmed = await confirmChain({
        title: 'Log out of account?',
        message: 'This will sign you out and clear your local account data (playlists, favorites, history, and settings). Make sure you exported your .rfacc backup first!',
        confirmLabel: 'Log out',
        seconds: 3
      });
      if (!confirmed) return;

      try { await window.electronAPI?.googleLogout?.(); } catch (_) {}
      try { localStorage.clear(); } catch (_) {}
      if (typeof window.__riffFlushIdbStorage === 'function') {
        try { await window.__riffFlushIdbStorage(); } catch (_) {}
      } else if (window.electronAPI?.storageSaveSync) {
        try { window.electronAPI.storageSaveSync({}); } catch (_) {}
      }
      showToast('Logged out! Restarting...', 'info');
      setTimeout(() => {
        if (window.electronAPI && window.electronAPI.restartApp) {
          window.electronAPI.restartApp();
        } else {
          window.location.reload();
        }
      }, 350);
    });
  }

  syncLocalAccountUI();

  var btnTopProfileAvatar = document.getElementById('btn-top-profile-avatar');
  if (btnTopProfileAvatar) {
    btnTopProfileAvatar.addEventListener('click', (e) => {
      e.stopPropagation();
      openSettingsModal('account');
    });
  }

  function updateDownloadBtnLabel() {
    const label = downloadBatch
      ? `Download ${downloadBatch.tracks.length} track${downloadBatch.tracks.length === 1 ? '' : 's'}`
      : `Download ${selectedFormat.toUpperCase()}`;
    if (el.downloadBtnText) {
      el.downloadBtnText.textContent = label;
    }
    if (el.btnConfirmDownload) {
      el.btnConfirmDownload.setAttribute('data-tooltip', label);
      el.btnConfirmDownload.setAttribute('aria-label', label);
    }
  }

  function updateLosslessQualityState() {
    const isLossless = selectedFormat === 'flac' || selectedFormat === 'wav';
    const qualityGrid = document.getElementById('quality-chips-grid');
    if (qualityGrid) {
      qualityGrid.classList.toggle('disabled', isLossless);
    }
  }

  async function updateDownloadCaptionPath() {
    const elPath = document.getElementById('download-caption-path');
    if (!elPath) return;
    try {
      if (window.electronAPI && window.electronAPI.getDownloadDir) {
        const info = await window.electronAPI.getDownloadDir();
        if (info && info.dir) {
          elPath.textContent = info.dir;
          return;
        }
      }
    } catch (e) {
      console.warn('getDownloadDir failed', e);
    }
    elPath.textContent = '~/Downloads';
  }

  var trimDraft = { start: 0, end: 180, dur: 180 };
  var waveformPeakCache = new Map();

  function formatPreciseTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) sec = 0;
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    const d = Math.floor((sec * 10) % 10);
    return `${m}:${s < 10 ? '0' : ''}${s}.${d}`;
  }

  function computeFastWaveformPeaks(track, barCount = 84) {
    if (!track) return new Float32Array(barCount).fill(0.3);
    const cid = getTrackCanonicalId(track);
    if (cid && waveformPeakCache.has(cid)) {
      return waveformPeakCache.get(cid);
    }
    let seed = 0;
    for (let i = 0; i < cid.length; i++) {
      seed = ((seed << 5) - seed + cid.charCodeAt(i)) | 0;
    }
    function pseudoRandom() {
      seed = (seed * 9301 + 49297) % 233280;
      return seed / 233280;
    }
    const peaks = new Float32Array(barCount);
    for (let i = 0; i < barCount; i++) {
      const t = i / barCount;
      const env = Math.sin(t * Math.PI) * 0.45 + 0.35 +
                  0.15 * Math.sin(t * Math.PI * 4.2) +
                  0.1 * Math.sin(t * Math.PI * 7.8);
      const noise = pseudoRandom() * 0.45 + 0.15;
      const val = Math.max(0.12, Math.min(0.96, env * noise * 1.25));
      peaks[i] = Math.round(val * 100) / 100;
    }
    if (cid) {
      waveformPeakCache.set(cid, peaks);
      boundMap(waveformPeakCache, 20);
    }

    
    (async () => {
      try {
        let targetUrl = '';
        if (track.url && String(track.url).startsWith('file:')) {
          targetUrl = track.url;
        } else if (track.path || track.filePath) {
          const p = track.path || track.filePath;
          const norm = String(p).replace(/\\/g, '/');
          targetUrl = norm.startsWith('file:') ? norm : ('file://' + (norm.startsWith('/') ? '' : '/') + encodeURI(norm));
        } else if (track.platform === 'local' && track.path) {
          targetUrl = `file://${encodeURI(track.path)}`;
        } else if (track.id && state.serverPort) {
          const checkRes = await fetch(`http://127.0.0.1:${state.serverPort}/api/check-cache?id=${encodeURIComponent(track.id)}`).catch(() => null);
          if (checkRes && checkRes.ok) {
            const checkData = await checkRes.json();
            if (checkData && checkData.cached) {
              targetUrl = `http://127.0.0.1:${state.serverPort}/api/local-track?id=${encodeURIComponent(track.id)}`;
            }
          }
        }
        if (!targetUrl) return;

        let ab = null;
        if (targetUrl.startsWith('file:')) {
          const resp = await fetch(targetUrl).catch(() => null);
          if (resp && (resp.ok || resp.status === 200 || resp.status === 0)) {
            ab = await resp.arrayBuffer().catch(() => null);
          }
        } else {
          const resp = await fetch(targetUrl, { headers: { Range: 'bytes=0-15000000' } }).catch(() => null);
          if (resp && resp.ok) {
            ab = await resp.arrayBuffer().catch(() => null);
          }
        }
        if (!ab || ab.byteLength === 0) return;
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const audioBuffer = await ctx.decodeAudioData(ab.slice(0)).catch(() => null);
        ctx.close().catch(() => {});
        if (!audioBuffer) return;

        const channelData = audioBuffer.getChannelData(0);
        const blockSize = Math.floor(channelData.length / barCount);
        const upgraded = new Float32Array(barCount);
        let maxPeak = 0.001;
        for (let b = 0; b < barCount; b++) {
          let sum = 0;
          const startIdx = b * blockSize;
          for (let j = 0; j < blockSize; j += 4) {
            const v = Math.abs(channelData[startIdx + j]);
            if (v > sum) sum = v;
          }
          upgraded[b] = sum;
          if (sum > maxPeak) maxPeak = sum;
        }
        for (let b = 0; b < barCount; b++) {
          upgraded[b] = Math.max(0.12, Math.min(1.0, upgraded[b] / maxPeak));
        }
        if (cid) {
          waveformPeakCache.set(cid, upgraded);
          boundMap(waveformPeakCache, 20);
          if (trackToDownload && getTrackCanonicalId(trackToDownload) === cid) {
            renderTrimmerWaveform();
          }
        }
      } catch (_) {}
    })();

    return peaks;
  }

  function renderTrimmerWaveform() {
    const canvas = document.getElementById('capcut-wave-canvas');
    if (!canvas || !trackToDownload) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const barCount = 84;
    const peaks = computeFastWaveformPeaks(trackToDownload, barCount);
    const w = canvas.width || 420;
    const h = canvas.height || 88;
    ctx.clearRect(0, 0, w, h);

    const dur = Math.max(1, trimDraft.dur);
    const startRatio = trimDraft.start / dur;
    const endRatio = trimDraft.end / dur;
    const primaryColor = getComputedStyle(document.documentElement).getPropertyValue('--md-sys-color-primary').trim() || '#a8c7fa';

    const barW = (w / barCount) * 0.6;
    const step = w / barCount;
    for (let i = 0; i < barCount; i++) {
      const ratio = i / (barCount - 1);
      const inside = (ratio >= startRatio - 0.01 && ratio <= endRatio + 0.01);
      ctx.fillStyle = inside ? primaryColor : 'rgba(255, 255, 255, 0.22)';
      const barH = Math.max(6, (peaks[i] || 0.3) * (h - 16));
      const x = i * step + (step - barW) / 2;
      const y = (h - barH) / 2;
      ctx.beginPath();
      ctx.roundRect(x, y, barW, barH, 2);
      ctx.fill();
    }
  }

  function updateTrimmerUI() {
    const dur = Math.max(1, trimDraft.dur);
    const startPct = (trimDraft.start / dur) * 100;
    const endPct = (trimDraft.end / dur) * 100;
    const widthPct = Math.max(0, endPct - startPct);

    const maskLeft = document.getElementById('cc-mask-left');
    const maskRight = document.getElementById('cc-mask-right');
    const selBox = document.getElementById('cc-selection-box');
    const startVal = document.getElementById('cc-trim-start-val');
    const durVal = document.getElementById('cc-trim-dur-val');
    const endVal = document.getElementById('cc-trim-end-val');
    const floatLeft = document.getElementById('cc-float-left');
    const floatRight = document.getElementById('cc-float-right');
    const trimStartEl = document.getElementById('trim-start');
    const trimEndEl = document.getElementById('trim-end');

    if (maskLeft) maskLeft.style.width = `${startPct}%`;
    if (maskRight) maskRight.style.width = `${100 - endPct}%`;
    if (selBox) {
      selBox.style.left = `${startPct}%`;
      selBox.style.width = `${widthPct}%`;
    }

    const sStr = formatPreciseTime(trimDraft.start);
    const eStr = formatPreciseTime(trimDraft.end);
    const dStr = formatPreciseTime(Math.max(0, trimDraft.end - trimDraft.start));

    if (startVal) startVal.textContent = sStr;
    if (durVal) durVal.textContent = dStr;
    if (endVal) endVal.textContent = eStr;
    if (floatLeft) floatLeft.textContent = sStr;
    if (floatRight) floatRight.textContent = eStr;

    if (trimStartEl) trimStartEl.value = sStr;
    if (trimEndEl) trimEndEl.value = eStr;

    renderTrimmerWaveform();
  }

  function openDownloadModal(track) {
    if (!track || !el.downloadModal) return;
    trackToDownload = track;
    downloadBatch = null;
    el.downloadModal.classList.remove('batch-mode');
    const dlModeTabs = document.getElementById('dl-mode-tabs');
    if (dlModeTabs) dlModeTabs.style.display = '';

    const modalTitle = document.getElementById('download-modal-title');
    const modalTitleText = document.getElementById('download-modal-title-text');
    if (modalTitleText) modalTitleText.textContent = 'Download track';
    else if (modalTitle) modalTitle.textContent = 'Download track';
    if (el.downloadPreviewTitle) el.downloadPreviewTitle.textContent = track.title || 'untitled';
    if (el.downloadPreviewArtist) el.downloadPreviewArtist.textContent = track.artist || 'unknown artist';

    const dur = (isSameTrack(track, state.currentTrack) && el.nativeAudio && Number.isFinite(el.nativeAudio.duration) && el.nativeAudio.duration > 0)
      ? el.nativeAudio.duration
      : (track.duration && Number(track.duration) > 0 ? Number(track.duration) : 180);
    const tr = getTrackTrim(track);
    trimDraft = {
      start: tr ? Math.max(0, tr.start) : 0,
      end: tr ? Math.min(dur, tr.end) : dur,
      dur: dur
    };

    const btnCcReset = document.getElementById('btn-cc-reset');
    if (btnCcReset) {
      if (tr) btnCcReset.classList.remove('hidden');
      else btnCcReset.classList.add('hidden');
    }

    const dlTabs = document.querySelectorAll('.dl-mode-tab');
    dlTabs.forEach(t => t.classList.toggle('active', t.dataset.dlTab === 'download'));
    const dlPaneDownload = document.getElementById('dl-pane-download');
    const dlPaneTrim = document.getElementById('dl-pane-trim');
    if (dlPaneDownload) dlPaneDownload.classList.remove('hidden');
    if (dlPaneTrim) dlPaneTrim.classList.add('hidden');

    updateTrimmerUI();

    if (track.thumbnail) {
      if (el.downloadPreviewThumb) {
        el.downloadPreviewThumb.src = track.thumbnail;
        el.downloadPreviewThumb.style.display = 'block';
      }
      if (el.downloadPreviewFallback) el.downloadPreviewFallback.style.display = 'none';
    } else {
      if (el.downloadPreviewThumb) el.downloadPreviewThumb.style.display = 'none';
      if (el.downloadPreviewFallback) el.downloadPreviewFallback.style.display = 'flex';
    }

    updateDownloadBtnLabel();
    updateLosslessQualityState();
    updateDownloadCaptionPath();

    const btnDeleteOfflineTrack = document.getElementById('btn-delete-offline-track');
    if (btnDeleteOfflineTrack) {
      btnDeleteOfflineTrack.classList.add('hidden');
      if (track && track.id) {
        fetch(`http://127.0.0.1:${state.serverPort}/api/check-cache?id=${encodeURIComponent(track.id)}`)
          .then(r => r.json())
          .then(res => {
            if (res.cached) {
              btnDeleteOfflineTrack.classList.remove('hidden');
            }
          })
          .catch(() => {});
      }
    }

    openModal(el.downloadModal);
  }

  function openDownloadAllModal(playlist) {
    if (!el.downloadModal) return;
    const tracks = (playlist && Array.isArray(playlist.tracks) ? playlist.tracks : []).filter(t => t.platform !== 'local');
    if (!tracks.length) {
      showToast('No remote tracks to download in this playlist', 'info');
      return;
    }
    trackToDownload = null;
    downloadBatch = { name: playlist.name || 'Playlist', tracks };
    el.downloadModal.classList.add('batch-mode');
    const dlModeTabs = document.getElementById('dl-mode-tabs');
    if (dlModeTabs) dlModeTabs.style.display = 'none';
    const dlPaneDownload = document.getElementById('dl-pane-download');
    const dlPaneTrim = document.getElementById('dl-pane-trim');
    if (dlPaneDownload) dlPaneDownload.classList.remove('hidden');
    if (dlPaneTrim) dlPaneTrim.classList.add('hidden');
    const modalTitle = document.getElementById('download-modal-title');
    const modalTitleText = document.getElementById('download-modal-title-text');
    if (modalTitleText) modalTitleText.textContent = 'Download playlist';
    else if (modalTitle) modalTitle.textContent = 'Download playlist';
    if (el.downloadPreviewTitle) el.downloadPreviewTitle.textContent = playlist.name || 'Playlist';
    if (el.downloadPreviewArtist) el.downloadPreviewArtist.textContent = `${tracks.length} track${tracks.length === 1 ? '' : 's'}`;
    if (el.downloadPreviewThumb) el.downloadPreviewThumb.style.display = 'none';
    if (el.downloadPreviewFallback) el.downloadPreviewFallback.style.display = 'none';
    updateDownloadBtnLabel();
    updateLosslessQualityState();
    updateDownloadCaptionPath();
    openModal(el.downloadModal);
  }

  var dlTabs = document.querySelectorAll('.dl-mode-tab');
  dlTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.dlTab;
      dlTabs.forEach(t => t.classList.toggle('active', t === tab));
      const dlPaneDownload = document.getElementById('dl-pane-download');
      const dlPaneTrim = document.getElementById('dl-pane-trim');
      if (target === 'trim') {
        if (dlPaneDownload) dlPaneDownload.classList.add('hidden');
        if (dlPaneTrim) dlPaneTrim.classList.remove('hidden');
        updateTrimmerUI();
      } else {
        if (dlPaneDownload) dlPaneDownload.classList.remove('hidden');
        if (dlPaneTrim) dlPaneTrim.classList.add('hidden');
      }
    });
  });

  var ccStage = document.getElementById('capcut-wave-stage');
  var ccHandleLeft = document.getElementById('cc-handle-left');
  var ccHandleRight = document.getElementById('cc-handle-right');

  if (ccHandleLeft && ccStage) {
    let isDraggingLeft = false;
    ccHandleLeft.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      isDraggingLeft = true;
      ccHandleLeft.setPointerCapture(e.pointerId);
      ccHandleLeft.classList.add('dragging');
    });
    ccHandleLeft.addEventListener('pointermove', (e) => {
      if (!isDraggingLeft) return;
      const rect = ccStage.getBoundingClientRect();
      if (!rect.width) return;
      let ratio = (e.clientX - rect.left) / rect.width;
      const maxRatio = (trimDraft.end - 1.0) / trimDraft.dur;
      ratio = Math.max(0, Math.min(ratio, maxRatio));
      trimDraft.start = Math.round(ratio * trimDraft.dur * 10) / 10;
      updateTrimmerUI();
    });
    const stopDragLeft = (e) => {
      if (!isDraggingLeft) return;
      isDraggingLeft = false;
      try { ccHandleLeft.releasePointerCapture(e.pointerId); } catch (_) {}
      ccHandleLeft.classList.remove('dragging');
    };
    ccHandleLeft.addEventListener('pointerup', stopDragLeft);
    ccHandleLeft.addEventListener('pointercancel', stopDragLeft);
  }

  if (ccHandleRight && ccStage) {
    let isDraggingRight = false;
    ccHandleRight.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      isDraggingRight = true;
      ccHandleRight.setPointerCapture(e.pointerId);
      ccHandleRight.classList.add('dragging');
    });
    ccHandleRight.addEventListener('pointermove', (e) => {
      if (!isDraggingRight) return;
      const rect = ccStage.getBoundingClientRect();
      if (!rect.width) return;
      let ratio = (e.clientX - rect.left) / rect.width;
      const minRatio = (trimDraft.start + 1.0) / trimDraft.dur;
      ratio = Math.min(1.0, Math.max(ratio, minRatio));
      trimDraft.end = Math.round(ratio * trimDraft.dur * 10) / 10;
      updateTrimmerUI();
    });
    const stopDragRight = (e) => {
      if (!isDraggingRight) return;
      isDraggingRight = false;
      try { ccHandleRight.releasePointerCapture(e.pointerId); } catch (_) {}
      ccHandleRight.classList.remove('dragging');
    };
    ccHandleRight.addEventListener('pointerup', stopDragRight);
    ccHandleRight.addEventListener('pointercancel', stopDragRight);
  }

  if (ccStage) {
    ccStage.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.cc-handle')) return;
      const rect = ccStage.getBoundingClientRect();
      if (!rect.width) return;
      let ratio = (e.clientX - rect.left) / rect.width;
      ratio = Math.max(0, Math.min(1.0, ratio));
      const targetSec = ratio * trimDraft.dur;
      if (isSameTrack(state.currentTrack, trackToDownload)) {
        if (el.nativeAudio) {
          el.nativeAudio.currentTime = targetSec;
          playSmooth();
        }
      } else if (trackToDownload) {
        playTrack(trackToDownload).then(() => {
          if (el.nativeAudio) {
            el.nativeAudio.currentTime = targetSec;
            playSmooth();
          }
        });
      }
    });
  }

  var btnCcPreview = document.getElementById('btn-cc-preview');
  if (btnCcPreview) {
    btnCcPreview.addEventListener('click', async () => {
      if (!trackToDownload) return;
      if (!isSameTrack(state.currentTrack, trackToDownload)) {
        await playTrack(trackToDownload);
      }
      if (el.nativeAudio) {
        el.nativeAudio.currentTime = trimDraft.start;
        playSmooth();
      }
    });
  }

  var btnCcSave = document.getElementById('btn-cc-save');
  if (btnCcSave) {
    btnCcSave.addEventListener('click', () => {
      if (!trackToDownload) return;
      saveTrackTrim(trackToDownload, trimDraft.start, trimDraft.end, trimDraft.dur);
      const btnCcReset = document.getElementById('btn-cc-reset');
      if (btnCcReset) btnCcReset.classList.remove('hidden');
      if (isSameTrack(state.currentTrack, trackToDownload) && el.nativeAudio) {
        if (el.nativeAudio.currentTime < trimDraft.start || el.nativeAudio.currentTime > trimDraft.end) {
          el.nativeAudio.currentTime = trimDraft.start;
        }
      }
    });
  }

  var btnCcReset = document.getElementById('btn-cc-reset');
  if (btnCcReset) {
    btnCcReset.addEventListener('click', () => {
      if (!trackToDownload) return;
      const cid = getTrackCanonicalId(trackToDownload);
      if (cid) {
        const all = getTrackTrims();
        delete all[cid];
        try { localStorage.setItem('riff_track_trims', JSON.stringify(all)); } catch (_) {}
      }
      trimDraft.start = 0;
      trimDraft.end = trimDraft.dur;
      updateTrimmerUI();
      btnCcReset.classList.add('hidden');
    });
  }

  function setDownloadFormat(fmt) {
    selectedFormat = fmt || 'mp3';
    localStorage.setItem('riff_download_format', selectedFormat);
    document.querySelectorAll('.format-chip').forEach(c => {
      c.classList.toggle('active', c.dataset.format === selectedFormat);
    });
    updateDownloadBtnLabel();
    updateLosslessQualityState();
  }

  var losslessWarnTimeout = null;
  function showLosslessWarnBadge(fmt = 'flac') {
    let badge = document.getElementById('lossless-warn-badge');
    if (!badge) {
      badge = document.createElement('div');
      badge.id = 'lossless-warn-badge';
      badge.className = 'lossless-warn-badge hidden';
      document.body.appendChild(badge);
    }
    const isRu = (localStorage.getItem('riff_ui_lang') || localStorage.getItem('riff_lang') || 'en').startsWith('ru');
    const fmtName = (fmt || 'flac').toUpperCase();
    badge.textContent = isRu
      ? `${fmtName} — не магия: стриминговый звук не станет студийным lossless`
      : `${fmtName} is not magic: streaming audio won't become studio lossless`;

    if (losslessWarnTimeout) {
      clearTimeout(losslessWarnTimeout);
      losslessWarnTimeout = null;
    }
    badge.classList.remove('hidden', 'warn-animate');
    void badge.offsetWidth;
    badge.classList.add('warn-animate');

    losslessWarnTimeout = setTimeout(() => {
      badge.classList.add('hidden');
      badge.classList.remove('warn-animate');
    }, 5000);
  }

  document.querySelectorAll('.format-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      const fmt = chip.dataset.format;
      setDownloadFormat(fmt);
      if (fmt === 'flac' || fmt === 'wav') {
        showLosslessWarnBadge(fmt);
      }
    });
  });

  setDownloadFormat(selectedFormat);

  document.querySelectorAll('.quality-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.quality-chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      selectedQuality = chip.dataset.quality;
    });
  });

  var downloadAbort = null;

  function cancelCurrentDownload() {
    if (downloadAbort) {
      try { downloadAbort.abort(); } catch (_) {}
      downloadAbort = null;
      const curSpinner = el.downloadSpinner || document.getElementById('download-spinner');
      if (curSpinner) curSpinner.innerHTML = '';
      if (el.btnConfirmDownload) {
        el.btnConfirmDownload.style.display = '';
        el.btnConfirmDownload.disabled = false;
      }
      updateDownloadBtnLabel();
      showToast('Download cancelled', 'info');
      if (el.downloadModal) closeModal(el.downloadModal);
      return true;
    }
    return false;
  }

  if (el.btnCloseDownloadModal) {
    el.btnCloseDownloadModal.addEventListener('click', () => {
      if (!cancelCurrentDownload()) {
        if (el.downloadModal) closeModal(el.downloadModal);
      }
    });
  }

  if (el.btnCancelDownload) {
    el.btnCancelDownload.addEventListener('click', () => {
      if (!cancelCurrentDownload()) {
        if (el.downloadModal) closeModal(el.downloadModal);
      }
    });
  }

  if (el.btnPlaybarMore) {
    el.btnPlaybarMore.addEventListener('click', (e) => {
      e.stopPropagation();
      if (state.currentTrack) {
        openTrackContextMenu(e, state.currentTrack, { row: null, index: state.queueIndex });
      } else {
        showToast('No track currently playing', 'info');
      }
    });
  }

  var btnPlaybarShare = document.getElementById('btn-playbar-share');
  if (btnPlaybarShare) {
    btnPlaybarShare.addEventListener('click', () => {
      if (state.currentTrack) {
        executeCopyShareLink(state.currentTrack);
      } else {
        showToast('No track currently playing', 'info');
      }
    });
  }

  function parseTimeInputToSeconds(str) {
    if (!str || typeof str !== 'string') return null;
    const s = str.trim();
    if (!s) return null;
    if (/^\d+(\.\d+)?$/.test(s)) {
      const val = parseFloat(s);
      return isNaN(val) ? null : Math.max(0, val);
    }
    const parts = s.split(':').map(p => p.trim());
    if (parts.length === 2) {
      const m = parseInt(parts[0], 10);
      const sec = parseFloat(parts[1]);
      if (!isNaN(m) && !isNaN(sec) && m >= 0 && sec >= 0) {
        return m * 60 + sec;
      }
    } else if (parts.length === 3) {
      const h = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10);
      const sec = parseFloat(parts[2]);
      if (!isNaN(h) && !isNaN(m) && !isNaN(sec) && h >= 0 && m >= 0 && sec >= 0) {
        return h * 3600 + m * 60 + sec;
      }
    }
    return null;
  }

  function trimAudioBuffer(ctx, buffer, startSec, endSec) {
    const sampleRate = buffer.sampleRate;
    const numChannels = buffer.numberOfChannels;
    const totalDuration = buffer.duration;
    const start = Math.max(0, Math.min(startSec || 0, totalDuration));
    const end = (endSec !== null && endSec !== undefined && endSec > start)
      ? Math.min(endSec, totalDuration)
      : totalDuration;

    if (start <= 0 && end >= totalDuration) {
      return buffer;
    }

    const startSample = Math.floor(start * sampleRate);
    const endSample = Math.floor(end * sampleRate);
    const length = Math.max(1, endSample - startSample);

    const trimmed = ctx.createBuffer(numChannels, length, sampleRate);
    for (let ch = 0; ch < numChannels; ch++) {
      const srcData = buffer.getChannelData(ch);
      const dstData = trimmed.getChannelData(ch);
      dstData.set(srcData.subarray(startSample, startSample + length));
    }
    return trimmed;
  }

  function audioBufferToWav(buffer) {
    const numChannels = buffer.numberOfChannels;
    const sampleRate = buffer.sampleRate;
    const bitDepth = 16;
    const bytesPerSample = bitDepth / 8;
    const blockAlign = numChannels * bytesPerSample;
    const length = buffer.length;
    const dataSize = length * blockAlign;
    const arrayBuffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(arrayBuffer);

    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitDepth, true);
    writeStr(36, 'data');
    view.setUint32(40, dataSize, true);

    let offset = 44;
    for (let i = 0; i < length; i++) {
      for (let ch = 0; ch < numChannels; ch++) {
        const sample = Math.max(-1, Math.min(1, buffer.getChannelData(ch)[i]));
        view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7FFF, true);
        offset += 2;
      }
    }
    return new Blob([arrayBuffer], { type: 'audio/wav' });
  }

  if (el.btnConfirmDownload) {
    el.btnConfirmDownload.addEventListener('click', async () => {
      if (downloadBatch) {
        const tracks = downloadBatch.tracks;
        const playlistSubfolder = String(downloadBatch.name || 'Playlist').trim() || 'Playlist';
        el.btnConfirmDownload.disabled = true;
        let done = 0;
        let failed = 0;
        let lastDir = null;
        for (let i = 0; i < tracks.length; i++) {
          const t = tracks[i];
          if (el.downloadBtnText) el.downloadBtnText.textContent = `Downloading ${i + 1}/${tracks.length}`;
          if (el.btnConfirmDownload) el.btnConfirmDownload.setAttribute('data-tooltip', `Downloading ${i + 1}/${tracks.length}`);
          try {
            const customDir = state.downloadDir || localStorage.getItem('riff_download_dir') || '';
            const thumbUrl = getTrackThumbUrl(t) || t.thumbnail || t.cover || '';
            const downloadUrl = `http://127.0.0.1:${state.serverPort}/api/download?url=${encodeURIComponent(t.url || '')}&id=${encodeURIComponent(t.id || '')}&title=${encodeURIComponent(t.title || '')}&artist=${encodeURIComponent(t.artist || '')}&format=${selectedFormat}&quality=${selectedQuality}&thumbnail=${encodeURIComponent(thumbUrl)}&customDir=${encodeURIComponent(customDir)}&subfolder=${encodeURIComponent(playlistSubfolder)}`;
            const res = await fetch(downloadUrl);
            const text = await res.text();
            let data;
            try {
              data = JSON.parse(text);
            } catch (e) {
              throw new Error(text || 'server error');
            }
            if (!data.success) throw new Error(data.error || 'Failed to download');
            done++;
            if (data.directory) lastDir = data.directory;
          } catch (err) {
            failed++;
            console.error('Download failed:', t.title || t.url || '', err.message);
          }
        }
        el.btnConfirmDownload.disabled = false;
        downloadBatch = null;
        if (el.downloadModal) closeModal(el.downloadModal);
        showToast(failed > 0 ? `Downloaded ${done}/${tracks.length} (${failed} failed)` : `Downloaded ${tracks.length} tracks${lastDir ? ' to ' + lastDir : ''}`, failed > 0 ? 'error' : 'success');
        return;
      }
      if (!trackToDownload) return;
      const t = trackToDownload;

      const trimStartEl = document.getElementById('trim-start');
      const trimEndEl = document.getElementById('trim-end');
      const rawStart = trimStartEl ? trimStartEl.value.trim() : '';
      const rawEnd = trimEndEl ? trimEndEl.value.trim() : '';

      const parsedStart = parseTimeInputToSeconds(rawStart);
      const startSec = (parsedStart !== null && parsedStart >= 0) ? parsedStart : 0;
      const endSec = rawEnd ? parseTimeInputToSeconds(rawEnd) : null;

      if (endSec !== null && endSec <= startSec) {
        showToast('Trim end must be after start', 'error');
        return;
      }

      if (el.btnConfirmDownload) {
        el.btnConfirmDownload.disabled = true;
        el.btnConfirmDownload.style.display = 'none';
      }
      const spinnerEl = el.downloadSpinner || document.getElementById('download-spinner');
      if (spinnerEl) {
        spinnerEl.innerHTML = `<svg class="riff-g-spinner sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" pathLength="100" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>`;
      }

      showToast(`Downloading: ${t.title || 'Track'} (.${selectedFormat})`, 'info');
      downloadAbort = new AbortController();

      try {
        let audioSourceUrl = null;
        const isLocal = Boolean(
          t.platform === 'local' ||
          t.source === 'local' ||
          (typeof t.id === 'string' && t.id.startsWith('local_')) ||
          (typeof t.url === 'string' && t.url.startsWith('file:')) ||
          Boolean(t.path) ||
          Boolean(t.filePath)
        );

        const isCurrent = isSameTrack(t, state.currentTrack);
        if (isCurrent && el.nativeAudio && el.nativeAudio.src && !el.nativeAudio.src.startsWith('blob:')) {
          audioSourceUrl = el.nativeAudio.src;
        }

        if (isLocal) {
          if (!audioSourceUrl) {
            const localMatch = (state.localFiles || []).concat(state.localTracks || []).find(item => item && (
              (t.id && item.id === t.id) ||
              (t.path && (item.path === t.path || item.filePath === t.path)) ||
              (t.url && item.url === t.url)
            ));
            const p = t.path || t.filePath || localMatch?.path || localMatch?.filePath;
            const u = t.url || localMatch?.url;
            if (u && String(u).startsWith('file:')) {
              audioSourceUrl = u;
            } else if (p) {
              const norm = String(p).replace(/\\/g, '/');
              audioSourceUrl = norm.startsWith('file:') ? norm : ('file://' + (norm.startsWith('/') ? '' : '/') + encodeURI(norm));
            } else if (u) {
              audioSourceUrl = u;
            }
          }

          if (!audioSourceUrl && t.id) {
            try {
              const libUrl = `http://127.0.0.1:${state.serverPort}/api/library-file?id=${encodeURIComponent(t.id)}`;
              const checkLib = await fetch(libUrl, { method: 'HEAD', signal: downloadAbort.signal }).catch(() => null);
              if (checkLib && checkLib.ok) {
                audioSourceUrl = libUrl;
              }
            } catch (_) {}
          }

          if (!audioSourceUrl && t.id) {
            try {
              const checkRes = await fetch(`http://127.0.0.1:${state.serverPort}/api/check-cache?id=${encodeURIComponent(t.id)}`, { signal: downloadAbort.signal });
              const checkData = await checkRes.json();
              if (checkData && checkData.cached) {
                audioSourceUrl = `http://127.0.0.1:${state.serverPort}/api/local-track?id=${encodeURIComponent(t.id)}`;
              }
            } catch (_) {}
          }

          if (!audioSourceUrl) {
            throw new Error('Local file not found on disk');
          }
        } else {
          if (!audioSourceUrl && t.id) {
            try {
              const checkRes = await fetch(`http://127.0.0.1:${state.serverPort}/api/check-cache?id=${encodeURIComponent(t.id)}`, { signal: downloadAbort.signal });
              const checkData = await checkRes.json();
              if (checkData && checkData.cached) {
                audioSourceUrl = `http://127.0.0.1:${state.serverPort}/api/local-track?id=${encodeURIComponent(t.id)}`;
              }
            } catch (_) {}
          }

          if (!audioSourceUrl) {
            const streamInfoUrl = `http://127.0.0.1:${state.serverPort}/api/stream-info?url=${encodeURIComponent(t.url || '')}&id=${encodeURIComponent(t.id || '')}&platform=${t.platform || 'ytmusic'}&title=${encodeURIComponent(t.title || '')}&artist=${encodeURIComponent(t.artist || '')}&duration=${encodeURIComponent(t.duration || 0)}`;
            const streamRes = await fetch(streamInfoUrl, { signal: downloadAbort.signal });
            const streamData = await streamRes.json();
            if (!streamData || !streamData.success || (!streamData.streamUrl && !streamData.proxyUrl)) {
              throw new Error((streamData && streamData.error) || 'Failed to locate track audio stream');
            }
            audioSourceUrl = streamData.isLocal ? streamData.streamUrl : (streamData.proxyUrl || streamData.streamUrl);
          }
        }

        let fetchUrl = audioSourceUrl;
        const isFile = fetchUrl.startsWith('file:');
        const isLoopback = isFile || fetchUrl.startsWith('http://127.0.0.1') || fetchUrl.startsWith('http://localhost');
        if (!isLoopback) {
          fetchUrl = `http://127.0.0.1:${state.serverPort}/api/audio-proxy?url=${encodeURIComponent(audioSourceUrl)}`;
        }

        let arrayBuffer = null;
        if (isFile) {
          try {
            const resFile = await fetch(fetchUrl, { signal: downloadAbort.signal });
            if (resFile.ok || resFile.status === 200 || resFile.status === 0) {
              const ab = await resFile.arrayBuffer();
              if (ab && ab.byteLength > 0) arrayBuffer = ab;
            }
          } catch (fe) {
            console.warn('Fetch local file warning, will try XHR fallback:', fe);
          }
          if (!arrayBuffer) {
            arrayBuffer = await new Promise((resolve, reject) => {
              const xhr = new XMLHttpRequest();
              xhr.open('GET', fetchUrl, true);
              xhr.responseType = 'arraybuffer';
              xhr.onload = () => {
                if ((xhr.status === 200 || xhr.status === 0) && xhr.response && xhr.response.byteLength > 0) {
                  resolve(xhr.response);
                } else {
                  reject(new Error(`Failed to load audio (${xhr.status || 'empty'})`));
                }
              };
              xhr.onerror = () => reject(new Error('Failed to load local audio file'));
              if (downloadAbort?.signal) {
                downloadAbort.signal.addEventListener('abort', () => {
                  try { xhr.abort(); } catch (_) {}
                  reject(new DOMException('Aborted', 'AbortError'));
                });
              }
              xhr.send();
            });
          }
        } else {
          const resFile = await fetch(fetchUrl, { signal: downloadAbort.signal });
          if (!resFile.ok) throw new Error(`Failed to load audio (${resFile.status})`);
          arrayBuffer = await resFile.arrayBuffer();
        }

        if (downloadAbort?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');

        const decodeCtx = audioEngine.ctx || new (window.AudioContext || window.webkitAudioContext)();
        const decodedBuffer = await new Promise((resolve, reject) => {
          decodeCtx.decodeAudioData(arrayBuffer.slice(0), resolve, reject);
        });

        if (downloadAbort?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');

        let bufferToProcess = decodedBuffer;
        if (startSec > 0 || (endSec !== null && endSec < decodedBuffer.duration)) {
          bufferToProcess = trimAudioBuffer(decodeCtx, decodedBuffer, startSec, endSec);
        }

        const applyEffects = Boolean(document.getElementById('download-apply-effects')?.checked);
        let finalBuffer = bufferToProcess;
        if (applyEffects) {
          const currentSettings = {
            ...state.audioSettings,
            volume: 1.0,
            eq: { ...(state.audioSettings.eq || {}) },
            eqBands: Array.isArray(state.audioSettings.eqBands) ? [...state.audioSettings.eqBands] : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
          };
          finalBuffer = await audioEngine.renderOffline(bufferToProcess, currentSettings);
        }

        if (downloadAbort?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');

        const wavBlob = audioBufferToWav(finalBuffer);

        if (downloadAbort?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');

        let thumbUrl = getTrackThumbUrl(t) || t.thumbnail || t.cover || '';
        if (thumbUrl && String(thumbUrl).startsWith('file://')) {
          try {
            thumbUrl = decodeURIComponent(new URL(thumbUrl).pathname);
          } catch (_) {
            thumbUrl = decodeURIComponent(String(thumbUrl).replace(/^file:\/\//, ''));
          }
        }
        const customDir = state.downloadDir || localStorage.getItem('riff_download_dir') || '';
        const encodeUrl = `http://127.0.0.1:${state.serverPort}/api/encode?title=${encodeURIComponent(t.title || 'untitled')}&artist=${encodeURIComponent(t.artist || 'unknown artist')}&format=${selectedFormat}&quality=${selectedQuality}&thumbnail=${encodeURIComponent(thumbUrl)}&customDir=${encodeURIComponent(customDir)}`;
        const resEncode = await fetch(encodeUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'audio/wav' },
          body: wavBlob,
          signal: downloadAbort.signal
        });
        const textEncode = await resEncode.text();
        let dataEncode;
        try {
          dataEncode = JSON.parse(textEncode);
        } catch (e) {
          throw new Error(textEncode || 'Server error');
        }
        if (!dataEncode.success) throw new Error(dataEncode.error || 'Failed to encode');

        showToast(`Download complete: saved to ${dataEncode.directory ? dataEncode.directory + '/' : ''}${dataEncode.filename}`, 'info');
        if (el.downloadModal) closeModal(el.downloadModal);
      } catch (err) {
        if (err.name === 'AbortError') return;
        console.error('Download error:', err);
        showToast(`Download failed: ${err.message}`, 'error');
      } finally {
        downloadAbort = null;
        const curSpinner = el.downloadSpinner || document.getElementById('download-spinner');
        if (curSpinner) curSpinner.innerHTML = '';
        if (el.btnConfirmDownload) {
          el.btnConfirmDownload.style.display = '';
          el.btnConfirmDownload.disabled = false;
        }
        updateDownloadBtnLabel();
      }
    });
  }

  var btnDownloadPlaylist = document.getElementById('btn-download-playlist');
  if (btnDownloadPlaylist) {
    btnDownloadPlaylist.addEventListener('click', () => {
      const pl = getPlaylistById(state.currentPlaylistId);
      openDownloadAllModal(pl);
    });
  }

  var btnPlayPlaylistShuffle = document.getElementById('btn-play-playlist-shuffle');
  if (btnPlayPlaylistShuffle) {
    btnPlayPlaylistShuffle.addEventListener('click', () => {
      const pl = getPlaylistById(state.currentPlaylistId);
      if (!pl || !pl.tracks || pl.tracks.length === 0) return;
      const list = sortTracksFor('playlist', pl.tracks, pl.id);
      const shuffled = typeof window.smartShuffleList === 'function' ? window.smartShuffleList(list) : [...list];
      state.isRadioQueue = false;
      state.queueHistory = [];
      if (!state.isShuffle) {
        state.isShuffle = true;
        localStorage.setItem('riff_shuffle', '1');
        if (el.btnShuffle) el.btnShuffle.classList.add('active');
        const btnTvkShuffle = document.getElementById('btn-tvk-shuffle');
        if (btnTvkShuffle) btnTvkShuffle.classList.add('active');
      }
      playTrack(shuffled[0], shuffled, 0, 'playlist');
    });
  }

  var btnPlayPlaylist = el.btnPlayPlaylist || document.getElementById('btn-play-playlist');
  if (btnPlayPlaylist) {
    btnPlayPlaylist.addEventListener('click', () => {
      const pl = getPlaylistById(state.currentPlaylistId);
      if (!pl || !pl.tracks?.length) return;
      const list = sortTracksFor('playlist', pl.tracks, pl.id);
      state.isRadioQueue = false;
      state.queueHistory = [];
      if (state.isShuffle) {
        state.isShuffle = false;
        localStorage.setItem('riff_shuffle', '0');
        if (el.btnShuffle) el.btnShuffle.classList.remove('active');
        const btnTvkShuffle = document.getElementById('btn-tvk-shuffle');
        if (btnTvkShuffle) btnTvkShuffle.classList.remove('active');
      }
      playTrack(list[0], list, 0, 'playlist');
    });
  }

  var btnPlaylistMore = document.getElementById('btn-playlist-more');
  if (btnPlaylistMore) {
    btnPlaylistMore.addEventListener('click', (e) => {
      openPlaylistInAppMenu(e, state.currentPlaylistId);
    });
  }

  refreshNavBadges();
  renderPlaylistsList();
  renderPresets();
  syncSettingsSlidersToState();
  applyVisualEffects();

  var analysisCache = new Map();
  {
    const origAnalysisSet = analysisCache.set.bind(analysisCache);
    analysisCache.set = (k, v) => {
      const res = origAnalysisSet(k, v);
      if (analysisCache.size > 40) {
        if (typeof boundMap === 'function') boundMap(analysisCache, 40);
        else {
          const oldest = analysisCache.keys().next().value;
          if (oldest !== undefined) analysisCache.delete(oldest);
        }
      }
      return res;
    };
  }
  myWaveCurrentTracks = (Array.isArray(myWaveCurrentTracks) && myWaveCurrentTracks.length > 0) ? myWaveCurrentTracks : [];
  var jumpBackCurrentTracks = [];
  var homeMode = localStorage.getItem('riff_home_pane') === 'recent' ? 'recent' : 'wave';
  var isExtendingMyWave = false;


  function getCachedTrackAnalysis(trackId) {
    if (!trackId) return null;
    const cleanId = String(trackId).replace(/[^a-zA-Z0-9_-]/g, '_');
    if (analysisCache.has(cleanId)) return analysisCache.get(cleanId);
    try {
      const stored = localStorage.getItem(`riff_audio_analysis_${cleanId}`);
      if (stored) {
        const parsed = JSON.parse(stored);
        analysisCache.set(cleanId, parsed);
        return parsed;
      }
    } catch (e) {}
    return null;
  }

  function setCachedTrackAnalysis(trackId, analysis) {
    if (!trackId || !analysis) return;
    const cleanId = String(trackId).replace(/[^a-zA-Z0-9_-]/g, '_');
    analysisCache.set(cleanId, analysis);
    try {
      localStorage.setItem(`riff_audio_analysis_${cleanId}`, JSON.stringify(analysis));
      fetch(`http://127.0.0.1:${state.serverPort}/api/track-analysis`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: cleanId, analysis })
      }).catch(() => {});
    } catch (e) {}
  }

  function getTitleOnlyKey(title) {
    let t = String(title || '').toLowerCase();
    t = t.replace(/\s*\([^)]*official[^)]*\)/gi, '')
         .replace(/\s*\[[^\]]*\]/gi, '')
         .replace(/\s*\([^)]*(video|audio|remaster(ed)?|lyrics?|visualizer)[^)]*\)/gi, '');
    t = t.replace(/\s*(feat\.?|ft\.?)\s+[^(\[-]+/gi, '')
         .replace(/\s*\((feat\.?|ft\.?)[^)]*\)/gi, '');
    t = t.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
    return t;
  }

  function getTrackNormalizedKey(artist, title) {
    let a = String(artist || '').toLowerCase().replace(/ё/g, 'е');
    a = a.replace(/\s*-\s*topic|vevo|records|official/gi, '');
    const parts = a.split(/[,;&\/]|\s+(?:feat\.?|ft\.?|with|x|×)\s+/i);
    a = parts[0] || '';
    a = a.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
    const cleanTitle = String(title || '').replace(/ё/gi, 'е');
    const t = getTitleOnlyKey(cleanTitle).replace(/ё/g, 'е');
    return `${a}::${t}`;
  }

  function getCoreTitleRoot(title) {
    let t = String(title || '').toLowerCase().replace(/ё/gi, 'е');
    t = t.replace(/\s*(feat\.?|ft\.?)\s+[^(\[-]+/gi, ' ');
    t = t.replace(/\([^)]*\)/g, ' ').replace(/\[[^\]]*\]/g, ' ');
    t = t.replace(/\b(slowed|reverb|sped\s+up|speed\s+up|nightcore|remix|edit|version|prod|feat|ft|official|audio|video|lyrics)\b/gi, ' ');
    t = t.replace(/[^\p{L}\p{N}\s]/gu, ' ');
    return t.replace(/\s+/g, ' ').trim();
  }

  function getNormalizedPrimaryArtist(artist) {
    let a = String(artist || '').toLowerCase().replace(/ё/gi, 'е');
    a = a.replace(/-\s*topic\b/gi, '')
         .replace(/\b(vevo|official|records|topic)\b/gi, '');
    const parts = a.split(/[,;&\/]|\s+(?:feat\.?|ft\.?|with|x|×)\s+/i);
    a = (parts.find(p => p.trim().length > 0) || '').trim();
    return a.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  }

  function isDuplicateOrVariantTrack(a, b) {
    if (!a || !b) return false;
    const artA = getNormalizedPrimaryArtist(a.artist);
    const artB = getNormalizedPrimaryArtist(b.artist);
    if (!artA || !artB || artA !== artB) return false;

    const rA = getCoreTitleRoot(a.title);
    const rB = getCoreTitleRoot(b.title);
    if (!rA || !rB) return false;
    if (rA === rB) return true;

    const minLen = Math.min(rA.length, rB.length);
    if (minLen >= 6 && (rA.includes(rB) || rB.includes(rA))) return true;

    const tokensA = rA.split(' ').filter(Boolean);
    const tokensB = rB.split(' ').filter(Boolean);
    if (!tokensA.length || !tokensB.length) return false;

    const setA = new Set(tokensA);
    const setB = new Set(tokensB);
    let common = 0;
    for (const tok of setA) {
      if (setB.has(tok)) common++;
    }
    const maxTokens = Math.max(setA.size, setB.size);
    if (maxTokens > 0 && (common / maxTokens) >= 0.65) return true;
    const dice = (2 * common) / (setA.size + setB.size);
    if (dice >= 0.65) return true;

    return false;
  }

  var WAVE_SKIPS_KEY = 'riff_wave_skips';
  var FAILED_TRACKS_KEY = 'riff_failed_tracks';


  function normalizeArtistName(name) {
    return String(name || '')
      .replace(/\b(official|vevo|records|topic)\b/gi, '')
      .replace(/[^\w\s&-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function getWaveSkips() {
    try {
      const targetKey = (typeof WAVE_SKIPS_KEY === 'string' && WAVE_SKIPS_KEY) ? WAVE_SKIPS_KEY : 'riff_wave_skips';
      let raw = localStorage.getItem(targetKey);
      if (!raw) {
        raw = localStorage.getItem('riff_wave_skips') || localStorage.getItem('undefined');
      }
      return Array.isArray(JSON.parse(raw)) ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  }

  function recordWaveSkip(track) {
    if (!track) return;
    const key = (typeof getTrackNormalizedKey === 'function') ? getTrackNormalizedKey(track.artist, track.title) : '';
    const artist = (track.artist || '').trim();
    if (!key && !artist) return;
    const skips = getWaveSkips();
    skips.push({ key, artist, t: Date.now() });
    if (skips.length > 200) {
      skips.splice(0, skips.length - 200);
    }
    try {
      const targetKey = (typeof WAVE_SKIPS_KEY === 'string' && WAVE_SKIPS_KEY) ? WAVE_SKIPS_KEY : 'riff_wave_skips';
      localStorage.setItem(targetKey, JSON.stringify(skips));
      if (localStorage.getItem('undefined')) {
        localStorage.removeItem('undefined');
      }
    } catch (e) {}
  }

  window.getWaveSkips = getWaveSkips;
  window.recordWaveSkip = recordWaveSkip;

  function getBlockedArtists() {
    try {
      const raw = localStorage.getItem('riff_blocked_artists');
      return Array.isArray(JSON.parse(raw)) ? JSON.parse(raw) : [];
    } catch (_) {
      return [];
    }
  }

  function getBlockedTracks() {
    try {
      const raw = localStorage.getItem('riff_blocked_tracks');
      return Array.isArray(JSON.parse(raw)) ? JSON.parse(raw) : [];
    } catch (_) {
      return [];
    }
  }

  function isArtistBlocked(name) {
    if (!name || typeof name !== 'string') return false;
    const clean = name.trim();
    if (!clean) return false;
    const target = typeof normalizeArtistName === 'function' ? normalizeArtistName(clean) : clean.toLowerCase();
    const list = getBlockedArtists();
    return list.some(a => {
      const na = typeof normalizeArtistName === 'function' ? normalizeArtistName(a) : (a || '').trim().toLowerCase();
      return na === target;
    });
  }

  function isTrackBlocked(track) {
    if (!track) return false;
    const list = getBlockedTracks();
    if (!list.length) return false;
    const trackId = track.id || '';
    const trackKey = track.key || (typeof getTrackNormalizedKey === 'function' && track.artist && track.title ? getTrackNormalizedKey(track.artist, track.title) : `${track.artist}-${track.title}`);
    const normTitle = (track.title || '').trim().toLowerCase();
    const normArtist = typeof normalizeArtistName === 'function' ? normalizeArtistName(track.artist || '') : (track.artist || '').trim().toLowerCase();

    return list.some(bt => {
      if (trackId && bt.id && trackId === bt.id) return true;
      if (trackKey && bt.key && trackKey === bt.key) return true;
      if (normTitle && bt.title && bt.title.trim().toLowerCase() === normTitle) {
        const btArtist = typeof normalizeArtistName === 'function' ? normalizeArtistName(bt.artist || '') : (bt.artist || '').trim().toLowerCase();
        if (!normArtist || !btArtist || normArtist === btArtist) return true;
      }
      return false;
    });
  }

  function toggleBlockArtist(name) {
    if (!name) return false;
    const clean = name.trim();
    const list = getBlockedArtists();
    const target = typeof normalizeArtistName === 'function' ? normalizeArtistName(clean) : clean.toLowerCase();
    const idx = list.findIndex(a => {
      const na = typeof normalizeArtistName === 'function' ? normalizeArtistName(a) : (a || '').trim().toLowerCase();
      return na === target;
    });

    let blocked = false;
    if (idx >= 0) {
      list.splice(idx, 1);
      blocked = false;
    } else {
      list.push(clean);
      blocked = true;
    }
    localStorage.setItem('riff_blocked_artists', JSON.stringify(list));
    showToast(blocked ? `Blocked artist "${clean}"` : `Unblocked artist "${clean}"`, 'info');
    renderBlockedItemsSettings();
    syncArtistBlockButtonUI();
    return blocked;
  }

  function toggleBlockTrack(track) {
    if (!track) return false;
    const list = getBlockedTracks();
    const trackId = track.id || '';
    const title = track.title || '';
    const artist = track.artist || '';
    const trackKey = track.key || (typeof getTrackNormalizedKey === 'function' && artist && title ? getTrackNormalizedKey(artist, title) : `${artist}-${title}`);
    const normTitle = title.trim().toLowerCase();
    const normArtist = typeof normalizeArtistName === 'function' ? normalizeArtistName(artist) : artist.trim().toLowerCase();

    const idx = list.findIndex(bt => {
      if (trackId && bt.id && trackId === bt.id) return true;
      if (trackKey && bt.key && trackKey === bt.key) return true;
      if (normTitle && bt.title && bt.title.trim().toLowerCase() === normTitle) {
        const btArtist = typeof normalizeArtistName === 'function' ? normalizeArtistName(bt.artist || '') : (bt.artist || '').trim().toLowerCase();
        if (!normArtist || !btArtist || normArtist === btArtist) return true;
      }
      return false;
    });

    let blocked = false;
    if (idx >= 0) {
      list.splice(idx, 1);
      blocked = false;
    } else {
      list.push({ key: trackKey, id: trackId, title, artist });
      blocked = true;
    }
    localStorage.setItem('riff_blocked_tracks', JSON.stringify(list));
    showToast(blocked ? `Blocked track "${title || 'Track'}"` : `Unblocked track "${title || 'Track'}"`, 'info');
    renderBlockedItemsSettings();
    return blocked;
  }

  function syncArtistBlockButtonUI() {
    const btnBlock = document.getElementById('btn-artist-block');
    const profName = document.getElementById('artist-profile-name');
    if (btnBlock && profName && profName.textContent) {
      const isBlocked = isArtistBlocked(profName.textContent.trim());
      btnBlock.classList.toggle('active', isBlocked);
      btnBlock.classList.toggle('blocked', isBlocked);
      btnBlock.setAttribute('data-tooltip', isBlocked ? 'Blocked' : 'Block artist');
      btnBlock.setAttribute('aria-label', isBlocked ? 'Blocked' : 'Block artist');
    }
  }

  function renderBlockedItemsSettings() {
    const artists = getBlockedArtists();
    const tracks = getBlockedTracks();
    const total = artists.length + tracks.length;
    const countSub = document.getElementById('blocked-items-summary');
    if (countSub) {
      countSub.textContent = total === 0
        ? 'Blocked items are hidden from recommendations and auto-skipped'
        : `${total} blocked (${artists.length} artist${artists.length === 1 ? '' : 's'}, ${tracks.length} track${tracks.length === 1 ? '' : 's'})`;
    }
    const container = document.getElementById('blocked-manager-list') || document.getElementById('blocked-items-list');
    if (!container) return;
    if (total === 0) {
      container.innerHTML = '<div class="blocked-empty-state">No blocked artists or tracks</div>';
      return;
    }
    container.innerHTML = '';
    artists.forEach(a => {
      const row = document.createElement('div');
      row.className = 'blocked-manager-row';
      const meta = document.createElement('div');
      meta.className = 'blocked-manager-meta';
      const nameEl = document.createElement('span');
      nameEl.className = 'blocked-manager-title';
      nameEl.textContent = a;
      const typeEl = document.createElement('span');
      typeEl.className = 'blocked-manager-type';
      typeEl.textContent = 'Artist';
      meta.appendChild(nameEl);
      meta.appendChild(typeEl);
      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'blocked-manager-remove';
      rmBtn.setAttribute('data-tooltip', `Unblock ${a}`);
      rmBtn.setAttribute('aria-label', `Unblock ${a}`);
      rmBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
      rmBtn.addEventListener('click', () => {
        toggleBlockArtist(a);
      });
      row.appendChild(meta);
      row.appendChild(rmBtn);
      container.appendChild(row);
    });
    tracks.forEach(t => {
      const row = document.createElement('div');
      row.className = 'blocked-manager-row';
      const meta = document.createElement('div');
      meta.className = 'blocked-manager-meta';
      const nameEl = document.createElement('span');
      nameEl.className = 'blocked-manager-title';
      nameEl.textContent = t.title ? `${t.title}${t.artist ? ' · ' + t.artist : ''}` : (t.key || 'Track');
      const typeEl = document.createElement('span');
      typeEl.className = 'blocked-manager-type';
      typeEl.textContent = 'Track';
      meta.appendChild(nameEl);
      meta.appendChild(typeEl);
      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'blocked-manager-remove';
      rmBtn.setAttribute('data-tooltip', `Unblock ${t.title || 'track'}`);
      rmBtn.setAttribute('aria-label', `Unblock ${t.title || 'track'}`);
      rmBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
      rmBtn.addEventListener('click', () => {
        toggleBlockTrack(t);
      });
      row.appendChild(meta);
      row.appendChild(rmBtn);
      container.appendChild(row);
    });
  }
  window.renderBlockedItemsSettings = renderBlockedItemsSettings;

  function getWaveAvoid() {
    const skips = getWaveSkips();
    const ids = [];
    const keys = [];
    const artistCounts = {};
    const artistDisplay = {};

    for (const s of skips) {
      if (s && s.key) {
        keys.push(s.key);
      }
      if (s && s.artist) {
        const a = s.artist.trim();
        const normA = normalizeArtistName(a);
        if (normA) {
          artistCounts[normA] = (artistCounts[normA] || 0) + 1;
          if (!artistDisplay[normA]) {
            artistDisplay[normA] = a;
          }
        }
      }
    }

    const artists = Object.entries(artistCounts)
      .filter(([_, count]) => count >= 3)
      .map(([normA]) => artistDisplay[normA]);

    const feedback = typeof getMixFeedback === 'function' ? getMixFeedback() : null;
    if (feedback) {
      if (Array.isArray(feedback.dislikedTracks)) {
        feedback.dislikedTracks.forEach(t => {
          if (!t) return;
          if (typeof t === 'string') {
            keys.push(t);
          } else {
            if (t.id) ids.push(t.id);
            if (t.key) keys.push(t.key);
            if (t.artist && t.title && typeof getTrackNormalizedKey === 'function') {
              keys.push(getTrackNormalizedKey(t.artist, t.title));
            }
          }
        });
      }
      if (Array.isArray(feedback.dislikedArtists)) {
        feedback.dislikedArtists.forEach(a => {
          if (a && typeof a === 'string') {
            const tr = a.trim();
            if (tr && !artists.includes(tr)) artists.push(tr);
          }
        });
      }
    }

    const bArtists = typeof getBlockedArtists === 'function' ? getBlockedArtists() : [];
    bArtists.forEach(a => {
      if (a && typeof a === 'string') {
        const tr = a.trim();
        if (tr && !artists.includes(tr)) artists.push(tr);
      }
    });

    const bTracks = typeof getBlockedTracks === 'function' ? getBlockedTracks() : [];
    bTracks.forEach(bt => {
      if (!bt) return;
      if (bt.id) ids.push(bt.id);
      if (bt.key) keys.push(bt.key);
      if (bt.artist && bt.title && typeof getTrackNormalizedKey === 'function') {
        keys.push(getTrackNormalizedKey(bt.artist, bt.title));
      }
    });

    const failed = typeof getFailedTracks === 'function' ? getFailedTracks() : { ids: [], keys: [] };
    if (Array.isArray(failed?.ids)) {
      ids.push(...failed.ids);
    }
    if (Array.isArray(failed?.keys)) {
      keys.push(...failed.keys);
    }

    return {
      ids: Array.from(new Set(ids)).filter(Boolean),
      keys: Array.from(new Set(keys)).filter(Boolean),
      artists
    };
  }


  async function computeTasteProfile(maxSeeds = 8) {
    const avoid = typeof getWaveAvoid === 'function' ? getWaveAvoid() : { keys: [], artists: [] };
    const feedback = typeof getMixFeedback === 'function' ? getMixFeedback() : null;

    const dislikedArtistSet = new Set();
    if (avoid && Array.isArray(avoid.artists)) {
      avoid.artists.forEach(a => {
        if (a) dislikedArtistSet.add(normalizeArtistName(a));
      });
    }
    if (feedback && Array.isArray(feedback.dislikedArtists)) {
      feedback.dislikedArtists.forEach(a => {
        if (a) dislikedArtistSet.add(normalizeArtistName(a));
      });
    }

    const dislikedTrackKeySet = new Set();
    if (avoid && Array.isArray(avoid.keys)) {
      avoid.keys.forEach(k => {
        if (k) dislikedTrackKeySet.add(String(k).trim().toLowerCase());
      });
    }
    if (feedback && Array.isArray(feedback.dislikedTracks)) {
      feedback.dislikedTracks.forEach(t => {
        if (!t) return;
        if (typeof t === 'string') {
          dislikedTrackKeySet.add(t.trim().toLowerCase());
        } else {
          if (t.key) dislikedTrackKeySet.add(String(t.key).trim().toLowerCase());
          if (t.id) dislikedTrackKeySet.add(String(t.id).trim().toLowerCase());
          if (t.artist && t.title && typeof getTrackNormalizedKey === 'function') {
            dislikedTrackKeySet.add(getTrackNormalizedKey(t.artist, t.title).toLowerCase());
          }
        }
      });
    }

    const favs = Array.isArray(state.favorites) ? state.favorites : [];
    const hist = Array.isArray(state.history) ? state.history : [];

    let cyrillicCount = 0;
    const durations = [];
    const allTracks = [...favs, ...hist];

    allTracks.forEach(track => {
      if (!track) return;
      if (track.title && /[\u0400-\u04FF]/.test(track.title)) {
        cyrillicCount++;
      }
      if (track.duration > 0) {
        durations.push(track.duration);
      }
    });

    const seenHistCanIds = new Set();
    const canIdRepeatBonus = new Map();
    const canIdRecency = new Map();

    hist.forEach((track, index) => {
      if (!track) return;
      const rawCanId = String(track.id || track.url || track.key || (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(track) : '') || '').trim();
      const normKey = (track.artist && track.title && typeof getTrackNormalizedKey === 'function') ? getTrackNormalizedKey(track.artist, track.title) : '';
      const effectiveCanId = rawCanId || normKey;
      if (!effectiveCanId) return;

      if (!seenHistCanIds.has(effectiveCanId)) {
        seenHistCanIds.add(effectiveCanId);
        let recency;
        const ts = Number(track.playedAt || track.timestamp || track.date || track.time);
        if (ts && !isNaN(ts) && ts > 0) {
          const ageDays = Math.max(0, (Date.now() - ts) / (1000 * 60 * 60 * 24));
          recency = Math.pow(0.5, ageDays / 10);
        } else {
          recency = Math.pow(0.94, index);
        }
        canIdRecency.set(effectiveCanId, recency);
      } else {
        const curBonus = canIdRepeatBonus.get(effectiveCanId) || 0;
        if (curBonus < 2.0) {
          canIdRepeatBonus.set(effectiveCanId, Math.min(2.0, curBonus + 0.5));
        }
      }
    });

    const mergedMap = new Map();

    function getOrCreateEntry(track) {
      if (!track || !track.artist || !track.title) return null;
      const artist = String(track.artist).trim();
      const title = String(track.title).trim();
      if (!artist || !title) return null;
      if (dislikedArtistSet.has(normalizeArtistName(artist))) return null;
      const normKey = (typeof getTrackNormalizedKey === 'function') ? getTrackNormalizedKey(artist, title) : '';
      if (!normKey || normKey === '::') return null;
      if (dislikedTrackKeySet.has(normKey.toLowerCase()) || (track.id && dislikedTrackKeySet.has(String(track.id).trim().toLowerCase()))) return null;

      if (!mergedMap.has(normKey)) {
        mergedMap.set(normKey, {
          artist,
          title,
          id: track.id || '',
          platform: track.platform || state.platform || 'youtube',
          weight: 0,
          seenHistCanIds: new Set(),
          favAdded: false
        });
      }
      const entry = mergedMap.get(normKey);
      if (!entry.id && track.id) {
        entry.id = track.id;
        entry.platform = track.platform || state.platform || 'youtube';
      }
      return { entry, normKey };
    }

    favs.forEach((track, favIdx) => {
      const res = getOrCreateEntry(track);
      if (!res) return;
      const { entry } = res;
      if (!entry.favAdded) {
        const favRecency = track.addedAt ? Math.pow(0.5, Math.max(0, (Date.now() - track.addedAt) / (1000 * 60 * 60 * 24 * 21))) : Math.pow(0.95, favIdx);
        entry.weight += 3.0 + 2.5 * favRecency;
        entry.favAdded = true;
      }
    });

    hist.forEach(track => {
      const res = getOrCreateEntry(track);
      if (!res) return;
      const { entry, normKey } = res;
      const rawCanId = String(track.id || track.url || track.key || (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(track) : '') || '').trim();
      const effectiveCanId = rawCanId || normKey;

      if (!entry.seenHistCanIds.has(effectiveCanId)) {
        entry.seenHistCanIds.add(effectiveCanId);
        const recency = canIdRecency.get(effectiveCanId) || 0;
        const repeatBonus = canIdRepeatBonus.get(effectiveCanId) || 0;
        entry.weight += (recency + repeatBonus);
      }
    });

    if (Array.isArray(state.playlists)) {
      state.playlists.forEach(pl => {
        if (!pl || !Array.isArray(pl.tracks)) return;
        pl.tracks.slice(0, 60).forEach(track => {
          const res = getOrCreateEntry(track);
          if (!res) return;
          const { entry } = res;
          if (!entry.plAdded) {
            entry.weight += 1.5;
            entry.plAdded = true;
          }
        });
      });
    }

    if (feedback && Array.isArray(feedback.likedTracks)) {
      feedback.likedTracks.forEach(track => {
        const res = getOrCreateEntry(track);
        if (!res) return;
        const { entry } = res;
        entry.weight += 3;
      });
    }

    const skips = typeof getWaveSkips === 'function' ? getWaveSkips() : [];
    const skipCounts = {};
    for (const s of skips) {
      if (!s) continue;
      const rawArtist = s.artist || (s.key && s.key.includes('::') ? s.key.split('::')[0] : '');
      const normA = normalizeArtistName(rawArtist);
      if (normA) {
        skipCounts[normA] = (skipCounts[normA] || 0) + 1;
      }
    }

    mergedMap.forEach(entry => {
      const normArtist = normalizeArtistName(entry.artist);
      const skipCount = skipCounts[normArtist] || 0;
      if (skipCount > 0) {
        entry.weight *= Math.pow(0.6, skipCount);
      }
    });

    const artistWeights = {};
    const artistDisplayNames = {};
    mergedMap.forEach(item => {
      if (item.artist) {
        const a = item.artist.trim();
        const normArtist = normalizeArtistName(a);
        if (normArtist) {
          artistWeights[normArtist] = (artistWeights[normArtist] || 0) + item.weight;
          if (!artistDisplayNames[normArtist]) {
            artistDisplayNames[normArtist] = a;
          }
        }
      }
    });

    if (feedback && Array.isArray(feedback.likedArtists)) {
      feedback.likedArtists.forEach(a => {
        if (!a || typeof a !== 'string') return;
        const tr = a.trim();
        const normA = normalizeArtistName(tr);
        if (normA) {
          artistWeights[normA] = (artistWeights[normA] || 0) + 4;
          if (!artistDisplayNames[normA]) {
            artistDisplayNames[normA] = tr;
          }
        }
      });
    }

    Object.keys(artistWeights).forEach(normArtist => {
      const skipCount = skipCounts[normArtist] || 0;
      if (skipCount > 0) {
        artistWeights[normArtist] *= Math.pow(0.6, skipCount);
      }
    });

    const sortedArtists = Object.entries(artistWeights)
      .sort((a, b) => b[1] - a[1])
      .map(([normArtist]) => artistDisplayNames[normArtist]);

    const seeds = Array.from(mergedMap.values())
      .filter(s => s.artist && s.title && s.artist.trim() && s.title.trim())
      .sort((a, b) => b.weight - a.weight)
      .slice(0, maxSeeds)
      .map(s => ({
        artist: s.artist,
        title: s.title,
        id: s.id,
        platform: s.platform || 'youtube',
        weight: Math.round(s.weight * 1000) / 1000
      }));

    const dominantScript = cyrillicCount > (allTracks.length ? allTracks.length * 0.35 : 0) ? 'Cyrillic' : 'Latin';
    const avgDuration = durations.length > 0 ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null;

    return {
      trackCount: Math.max(mergedMap.size, favs.length),
      topArtists: sortedArtists.slice(0, 5),
      dominantScript,
      avgDuration,
      bpmLabel: null,
      energyLabel: null,
      seeds
    };
  }


  function getLocalDateString() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  async function planMixes() {
    const profile = await computeTasteProfile(40);
    const seeds = (profile && Array.isArray(profile.seeds)) ? profile.seeds : [];
    if (seeds.length === 0) return [];

    const artistMap = new Map();
    for (const s of seeds) {
      if (!s || !s.artist) continue;
      const norm = normalizeArtistName(s.artist);
      if (!norm) continue;
      if (!artistMap.has(norm)) {
        artistMap.set(norm, { name: s.artist, tracks: [] });
      }
      artistMap.get(norm).tracks.push(s);
    }

    const artists = [];
    for (const [norm, entry] of artistMap.entries()) {
      entry.tracks.sort(() => Math.random() - 0.5);
      const topTracks = entry.tracks.slice(0, 2);
      const summedWeight = topTracks.reduce((sum, t) => sum + (t.weight || 0), 0);
      artists.push({
        norm,
        name: entry.name,
        tracks: topTracks,
        weight: summedWeight
      });
    }

    artists.sort((a, b) => b.weight - a.weight);
    const topArtists = artists.slice(0, 28);
    topArtists.sort((a, b) => (b.weight * (0.65 + Math.random() * 0.7)) - (a.weight * (0.65 + Math.random() * 0.7)));
    if (topArtists.length < 1) return [];

    const bucketCount = Math.min(5, topArtists.length);
    const buckets = [];
    for (let i = 0; i < bucketCount; i++) {
      buckets.push({
        title: `Daily Mix ${i + 1}`,
        artists: [],
        seeds: []
      });
    }

    topArtists.forEach((art, rank) => {
      const b = buckets[rank % bucketCount];
      b.artists.push(art.name);
      b.seeds.push(...art.tracks);
    });

    buckets.forEach(b => {
      if (b.seeds.length > 6) b.seeds = b.seeds.slice(0, 6);
    });

    let validBuckets = buckets.filter(b => b.artists.length >= 1);
    if (validBuckets.length === 0 && buckets.length > 0) {
      validBuckets = [buckets[0]];
    }

    validBuckets.forEach((b, i) => {
      b.id = `daily-mix-${i + 1}`;
      b.title = `Daily Mix ${i + 1}`;
    });

    return validBuckets;
  }

  if (typeof window !== 'undefined') {
    if (!window.crypto) {
      try { window.crypto = {}; } catch (_) {}
    }
    if (window.crypto && typeof window.crypto.createHash !== 'function') {
      try {
        let nodeCrypto = null;
        if (typeof require === 'function') {
          try { nodeCrypto = require('crypto'); } catch (_) {}
        }
        if (nodeCrypto && typeof nodeCrypto.createHash === 'function') {
          window.crypto.createHash = nodeCrypto.createHash.bind(nodeCrypto);
        } else {
          window.crypto.createHash = function() {
            let str = '';
            return {
              update(data) { str += String(data || ''); return this; },
              digest() {
                let h = 0x811c9dc5;
                for (let i = 0; i < str.length; i++) {
                  h ^= str.charCodeAt(i);
                  h = Math.imul(h, 0x01000193);
                }
                return (h >>> 0).toString(16).padStart(8, '0');
              }
            };
          };
        }
      } catch (_) {}
    }
  }

  function getForYouUserTrackCount() {
    const seen = new Set();
    const add = (t) => {
      if (!t || (!t.title && !t.id)) return;
      const key = (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(t) : '') || t.id || `${t.artist || ''}::${t.title || ''}`;
      if (key) seen.add(key);
    };
    if (Array.isArray(state.favorites)) state.favorites.forEach(add);
    if (Array.isArray(state.history)) state.history.forEach(add);
    if (Array.isArray(state.playlists)) {
      state.playlists.forEach(pl => {
        if (pl && Array.isArray(pl.tracks)) pl.tracks.forEach(add);
      });
    }
    return seen.size;
  }

  function hasEnoughForYouData() {
    return getForYouUserTrackCount() >= 5;
  }

  function hashMixSeed(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  }

  function readTodayCachedMixes(today) {
    const sanitize = (payload) => {
      if (!payload || payload.day !== today || !Array.isArray(payload.mixes)) return null;
      const valid = payload.mixes.filter(m => m && Array.isArray(m.tracks) && m.tracks.length > 0);
      if (valid.length === 0) return null;
      return { ...payload, mixes: valid };
    };
    const hc = sanitize(window.HomeCache && window.HomeCache.get('daily_mixes', 24 * 3600 * 1000));
    if (hc) return hc;
    const ls = sanitize(safeJson(MIX_KEY, null));
    if (ls) return ls;
    return null;
  }

  function buildDailyMixFallbackPool() {
    const pool = [];
    const seenIds = new Set();
    const seenKeys = new Set();
    const pushTrack = (tr) => {
      if (!tr || typeof tr !== 'object') return;
      if (isTrackBlocked(tr) || isArtistBlocked(tr.artist) || isTrackFailedOrUnavailable(tr)) return;
      if (typeof getTrackThumbUrl === 'function' && !getTrackThumbUrl(tr)) return;
      const cid = (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(tr) : '') || (tr.id ? String(tr.id).trim() : '');
      const k = (tr.artist && tr.title && typeof getTrackNormalizedKey === 'function')
        ? getTrackNormalizedKey(tr.artist, tr.title)
        : '';
      if (!cid && !k) return;
      if ((cid && seenIds.has(cid)) || (k && seenKeys.has(k))) return;
      if (cid) seenIds.add(cid);
      if (k) seenKeys.add(k);
      pool.push(tr);
    };
    if (Array.isArray(state.favorites)) state.favorites.forEach(pushTrack);
    if (Array.isArray(state.history)) state.history.forEach(pushTrack);
    if (Array.isArray(state.playlists)) {
      state.playlists.forEach(pl => {
        if (pl && Array.isArray(pl.tracks)) pl.tracks.slice(0, 80).forEach(pushTrack);
      });
    }
    if (Array.isArray(myWaveCurrentTracks)) myWaveCurrentTracks.forEach(pushTrack);
    return pool;
  }

  function buildFallbackMixBuckets(fallbackPool) {
    const byArtist = new Map();
    fallbackPool.forEach(tr => {
      const rawArtist = String(tr.artist || '').trim();
      const norm = rawArtist ? normalizeArtistName(rawArtist) : '';
      if (!norm) return;
      if (!byArtist.has(norm)) byArtist.set(norm, { name: rawArtist, tracks: [] });
      byArtist.get(norm).tracks.push(tr);
    });
    const list = Array.from(byArtist.values()).sort((a, b) => b.tracks.length - a.tracks.length);
    const count = Math.min(5, Math.max(1, list.length || 1));
    const out = [];
    for (let i = 0; i < count; i++) {
      out.push({ id: `daily-mix-${i + 1}`, title: `Daily Mix ${i + 1}`, artists: [], seeds: [] });
    }
    list.slice(0, 20).forEach((entry, idx) => {
      const b = out[idx % count];
      b.artists.push(entry.name);
      b.seeds.push(...entry.tracks.slice(0, 2));
    });
    return out.filter(b => b.seeds.length > 0 || fallbackPool.length > 0);
  }

  function persistDailyMixes(today, mixes) {
    const valid = Array.isArray(mixes)
      ? mixes.filter(m => m && Array.isArray(m.tracks) && m.tracks.length > 0)
      : [];
    if (valid.length === 0) return false;
    const payload = { day: today, mixes: valid };
    try {
      localStorage.setItem(MIX_KEY, JSON.stringify(payload));
    } catch (_) {}
    if (window.HomeCache) {
      window.HomeCache.set('daily_mixes', payload);
    }
    return true;
  }

  async function generateDailyMixes(force = false) {
    if (!getAdv('my_wave', true)) return null;
    const sp = (localStorage.getItem('riff_home_layout') || 'spotify') === 'spotify';
    if (!sp) return null;
    if (!hasEnoughForYouData()) return null;

    const today = getLocalDateString();
    let cached = readTodayCachedMixes(today);

    if (!force && cached && cached.day === today && Array.isArray(cached.mixes) && cached.mixes.length > 0) {
      const seenDayKeys = new Set();
      const seenDayIds = new Set();
      if (Array.isArray(myWaveCurrentTracks)) {
        myWaveCurrentTracks.forEach(t => {
          if (!t) return;
          const k = (t.artist && t.title && typeof getTrackNormalizedKey === 'function')
            ? getTrackNormalizedKey(t.artist, t.title)
            : '';
          if (k) seenDayKeys.add(k);
          const cid = (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(t) : '') || (t.id ? String(t.id).trim() : '');
          if (cid) seenDayIds.add(cid);
        });
      }
      cached.mixes.forEach(m => {
        if (Array.isArray(m.tracks)) {
          const seenInMix = [];
          m.tracks = m.tracks.filter(tr => {
            if (isTrackBlocked(tr) || isArtistBlocked(tr.artist) || isTrackFailedOrUnavailable(tr) || !getTrackThumbUrl(tr)) return false;
            const k = (tr && tr.artist && tr.title && typeof getTrackNormalizedKey === 'function')
              ? getTrackNormalizedKey(tr.artist, tr.title)
              : '';
            const cid = (tr && typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(tr) : '') || (tr && tr.id ? String(tr.id).trim() : '');
            if (cid && seenDayIds.has(cid)) return false;
            if (k && seenDayKeys.has(k)) return false;
            if (seenInMix.some(existing => isDuplicateOrVariantTrack(tr, existing))) return false;
            if (cid) seenDayIds.add(cid);
            if (k) seenDayKeys.add(k);
            seenInMix.push(tr);
            return true;
          });
        }
      });
      cached.mixes = cached.mixes.filter(m => m && Array.isArray(m.tracks) && m.tracks.length >= 4);
      if (cached.mixes.length > 0) {
        if (typeof renderMadeForYou === 'function') renderMadeForYou();
        return cached;
      }
    }

    if (state.mixesBusy) return cached;
    state.mixesBusy = true;
    if (typeof beginBusy === 'function') beginBusy('vibe');

    const fallbackPool = buildDailyMixFallbackPool();
    let buckets = [];
    try {
      buckets = await planMixes();
    } catch (err) {
      buckets = [];
    }
    if (!Array.isArray(buckets) || buckets.length === 0) {
      buckets = buildFallbackMixBuckets(fallbackPool);
    }

    state._plannedMixCount = buckets.length;
    if (typeof renderMadeForYou === 'function') renderMadeForYou();

    const generatedMixes = [];
    const usedDayTrackKeys = new Set();
    const usedDayTrackIds = new Set();

    if (Array.isArray(myWaveCurrentTracks)) {
      myWaveCurrentTracks.forEach(t => {
        if (!t) return;
        const k = (t.artist && t.title && typeof getTrackNormalizedKey === 'function')
          ? getTrackNormalizedKey(t.artist, t.title)
          : '';
        if (k) usedDayTrackKeys.add(k);
        const cid = (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(t) : '') || (t.id ? String(t.id).trim() : '');
        if (cid) usedDayTrackIds.add(cid);
      });
    }

    const getTrackIdentity = (tr) => ({
      cid: (tr && typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(tr) : '') || (tr && tr.id ? String(tr.id).trim() : ''),
      k: (tr && tr.artist && tr.title && typeof getTrackNormalizedKey === 'function') ? getTrackNormalizedKey(tr.artist, tr.title) : ''
    });

    const appendUniqueTrack = (target, tr, respectGlobal) => {
      if (!tr || isTrackBlocked(tr) || isArtistBlocked(tr.artist) || isTrackFailedOrUnavailable(tr) || !getTrackThumbUrl(tr)) return false;
      const { cid, k } = getTrackIdentity(tr);
      if (respectGlobal) {
        if (cid && usedDayTrackIds.has(cid)) return false;
        if (k && usedDayTrackKeys.has(k)) return false;
      }
      if (target.some(existing => isDuplicateOrVariantTrack(tr, existing))) return false;
      if (cid) usedDayTrackIds.add(cid);
      if (k) usedDayTrackKeys.add(k);
      target.push(tr);
      return true;
    };

    try {
      const profile = await computeTasteProfile();
      const serverPort = state.serverPort || 38472;
      const targetMinTracks = 4;
      const targetMaxTracks = 16;

      for (let i = 0; i < buckets.length; i++) {
        const bucket = buckets[i];
        const bucketArtistNorms = new Set((bucket.artists || []).map(a => normalizeArtistName(a)).filter(Boolean));
        const baseAvoid = typeof getWaveAvoid === 'function' ? getWaveAvoid() : { keys: [], artists: [], ids: [] };
        const avoidKeys = Array.from(new Set([
          ...(Array.isArray(baseAvoid?.keys) ? baseAvoid.keys : []),
          ...usedDayTrackKeys
        ]));
        const avoidIds = Array.from(new Set([
          ...(Array.isArray(baseAvoid?.ids) ? baseAvoid.ids : []),
          ...usedDayTrackIds
        ]));
        const payload = {
          history: (state.history || []).slice(0, 30),
          favorites: (state.favorites || []).slice(0, 25),
          platform: 'youtube',
          limit: 20,
          clientProfile: profile,
          seeds: bucket.seeds,
          avoid: {
            keys: avoidKeys,
            artists: Array.isArray(baseAvoid?.artists) ? baseAvoid.artists : [],
            ids: avoidIds
          }
        };

        const uniqueMixTracks = [];
        try {
          const fetchOpts = {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          };
          if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
            fetchOpts.signal = AbortSignal.timeout(15000);
          }
          const res = await fetch(`http://127.0.0.1:${serverPort}/api/vibe`, fetchOpts);
          const data = await res.json();
          if (data && data.success && Array.isArray(data.tracks)) {
            for (const tr of data.tracks) {
              if (uniqueMixTracks.length >= targetMaxTracks) break;
              appendUniqueTrack(uniqueMixTracks, tr, true);
            }
          }
        } catch (_) {}

        if (uniqueMixTracks.length < targetMinTracks && fallbackPool.length > 0) {
          for (const tr of fallbackPool) {
            if (uniqueMixTracks.length >= Math.min(10, targetMaxTracks)) break;
            if (bucketArtistNorms.size > 0 && bucketArtistNorms.has(normalizeArtistName(tr.artist || ''))) {
              appendUniqueTrack(uniqueMixTracks, tr, true);
            }
          }
          for (const tr of fallbackPool) {
            if (uniqueMixTracks.length >= Math.min(8, targetMaxTracks)) break;
            appendUniqueTrack(uniqueMixTracks, tr, true);
          }
          if (uniqueMixTracks.length < targetMinTracks) {
            const rotated = fallbackPool.slice((i * 3) % fallbackPool.length).concat(fallbackPool.slice(0, (i * 3) % fallbackPool.length));
            for (const tr of rotated) {
              if (uniqueMixTracks.length >= Math.min(8, targetMaxTracks)) break;
              if (bucketArtistNorms.size > 0 && bucketArtistNorms.has(normalizeArtistName(tr.artist || ''))) {
                appendUniqueTrack(uniqueMixTracks, tr, false);
              }
            }
          }
          if (uniqueMixTracks.length < targetMinTracks) {
            const rotated = fallbackPool.slice((i * 3) % fallbackPool.length).concat(fallbackPool.slice(0, (i * 3) % fallbackPool.length));
            for (const tr of rotated) {
              if (uniqueMixTracks.length >= targetMinTracks) break;
              appendUniqueTrack(uniqueMixTracks, tr, false);
            }
          }
        }

        if (uniqueMixTracks.length >= targetMinTracks) {
          const derivedArtists = [];
          const seenArt = new Set();
          (bucket.artists || []).forEach(a => {
            const clean = String(a || '').trim();
            const norm = normalizeArtistName(clean);
            if (norm && !seenArt.has(norm)) {
              seenArt.add(norm);
              derivedArtists.push(clean);
            }
          });
          if (derivedArtists.length === 0) {
            uniqueMixTracks.forEach(tr => {
              const clean = String(tr.artist || '').trim();
              const norm = normalizeArtistName(clean);
              if (norm && !seenArt.has(norm)) {
                seenArt.add(norm);
                derivedArtists.push(clean);
              }
            });
          }
          const mixSeed = (uniqueMixTracks[0]?.id || '') + (uniqueMixTracks[1]?.id || '') + Date.now().toString(36) + '_' + i;
          const mixId = 'dm_' + today + '_' + (i + 1) + '_' + hashMixSeed(mixSeed);
          generatedMixes.push({
            id: mixId,
            title: 'Daily Mix ' + (i + 1),
            type: 'Daily Mix',
            isDailyMix: true,
            artists: derivedArtists,
            tracks: uniqueMixTracks
          });
          persistDailyMixes(today, generatedMixes);
          if (typeof renderMadeForYou === 'function') renderMadeForYou();
        }
      }
    } catch (_) {
    } finally {
      state.mixesBusy = false;
      delete state._plannedMixCount;
      if (typeof endBusy === 'function') endBusy('vibe');
      if (generatedMixes.length > 0) {
        state._mixesLastFailedAt = 0;
        persistDailyMixes(today, generatedMixes);
      } else {
        state._mixesLastFailedAt = Date.now();
      }
      const spMadeRow = document.getElementById('sp-made');
      if (spMadeRow) spMadeRow._lastHomeSig = '';
      if (typeof renderMadeForYou === 'function') renderMadeForYou();
    }
    return generatedMixes.length > 0 ? { day: today, mixes: generatedMixes } : null;
  }

  function renderMadeForYou() {
    const sec = document.getElementById('sp-made-sec');
    const row = document.getElementById('sp-made');
    if (!sec || !row) return;

    if (!getAdv('my_wave', true) || !hasEnoughForYouData()) {
      sec.hidden = true;
      row._lastHomeSig = '';
      row.innerHTML = '';
      return;
    }

    const today = getLocalDateString();
    const cached = readTodayCachedMixes(today);
    const mixes = (cached && cached.day === today && Array.isArray(cached.mixes))
      ? cached.mixes.filter(m => m && Array.isArray(m.tracks) && m.tracks.length > 0)
      : [];
    const hasWave = Array.isArray(myWaveCurrentTracks) && myWaveCurrentTracks.length > 0;
    const needsDailyMixes = mixes.length === 0;

    if (needsDailyMixes && !state.mixesBusy && !state._mixesScheduled) {
      const lastFail = state._mixesLastFailedAt || 0;
      if (Date.now() - lastFail > 45000) {
        state._mixesScheduled = true;
        setTimeout(() => {
          state._mixesScheduled = false;
          if (!state.mixesBusy && hasEnoughForYouData()) generateDailyMixes(false);
        }, 1200);
      }
    }

    const hasPlaceholders = Boolean(state.mixesBusy && (state._plannedMixCount || 0) > 0);
    if (!hasWave && mixes.length === 0 && !hasPlaceholders) {
      sec.hidden = true;
      row._lastHomeSig = '';
      row.innerHTML = '';
      return;
    }

    const decorateSupermixCard = (card, tracks) => {
      if (!card) return;
      const coverEl = card.querySelector('.sp-card-cover');
      if (!coverEl) return;
      const uniqueCovers = [];
      const seenCovers = new Set();
      (Array.isArray(tracks) ? tracks : []).forEach((tr) => {
        if (!tr || uniqueCovers.length >= 4) return;
        const raw = typeof getTrackThumbUrl === 'function'
          ? getTrackThumbUrl(tr)
          : (tr.cover || tr.thumbnail || tr.image || tr.artworkUrl || '');
        const clean = typeof raw === 'string' ? raw.trim() : '';
        if (clean && !seenCovers.has(clean)) {
          seenCovers.add(clean);
          uniqueCovers.push(clean);
        }
      });
      const fourUrls = [];
      for (let i = 0; i < 4; i++) {
        fourUrls.push(uniqueCovers.length > 0 ? uniqueCovers[i % uniqueCovers.length] : '');
      }
      card.classList.add('supermix-card');
      coverEl.classList.add('supermix-cover', 'supermix-on-dark');
      coverEl.classList.remove('sp-card-cover-empty', 'supermix-on-light', 'mix-halftone-ready', 'mix-halftone-fallback');
      coverEl.innerHTML = `
        <div class="supermix-grid">
          ${fourUrls.map((u) => `<div class="supermix-grid-cell">${u ? `<img src="${escapeHtml(u)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ''}</div>`).join('')}
        </div>
        <img class="mix-halftone-img" alt="" decoding="async" aria-hidden="true">
        <div class="supermix-scrim" aria-hidden="true"></div>
        <div class="supermix-logo" aria-hidden="true"></div>
        <div class="supermix-title-stack" aria-hidden="true">
          <span class="supermix-title-line">SUPER</span>
          <span class="supermix-title-line">MIX</span>
        </div>
      `;
      if (uniqueCovers.length > 0 && typeof window.applyMixHalftone === 'function') {
        window.applyMixHalftone(coverEl, fourUrls);
      }
    };

    sec.hidden = false;
    const waveSig = hasWave ? myWaveCurrentTracks.slice(0, 4).map(t => t?.id || '').join(',') : '';
    const sig = hasWave + '|' + waveSig + '|' + mixes.map(m => m.id + ':' + m.tracks.length).join(',') + '|' + Boolean(state.mixesBusy) + '|' + (state._plannedMixCount || 0);
    if (row._lastHomeSig === sig && row.children.length > 0) return;
    row._lastHomeSig = sig;
    row.innerHTML = '';
    const rowFrag = document.createDocumentFragment();

    if (hasWave) {
      const myWaveCard = spCard({
        cover: coverCandidatesFromTracks(myWaveCurrentTracks),
        title: 'Supermix',
        sub: 'Based on your taste',
        onClick: playMyWave
      });
      decorateSupermixCard(myWaveCard, myWaveCurrentTracks);
      rowFrag.appendChild(myWaveCard);
    }

    mixes.forEach((mix, i) => {
      const fourCovers = getMix4Covers(mix);
      const cover = coverCandidatesFromTracks(mix.tracks);

      let sub = '';
      if (mix && Array.isArray(mix.tracks) && mix.tracks.length > 0) {
        const counts = new Map();
        const order = [];
        for (const t of mix.tracks) {
          const raw = t.artist || t.uploader;
          if (!raw || typeof raw !== 'string') continue;
          const names = raw.split(/[,/&;•|]|\s+(?:feat|ft|featuring)\.?\s+/i)
            .map(s => s.trim().replace(/^\.+\s*/, '').replace(/^[-–—]\s*/, ''))
            .filter(Boolean);
          for (const name of names) {
            const clean = typeof stripYoutubeTopic === 'function' ? stripYoutubeTopic(name).trim() : name.trim();
            if (!clean || clean.toLowerCase() === 'various artists' || clean.toLowerCase() === 'unknown artist') continue;
            if (!counts.has(clean)) {
              counts.set(clean, 1);
              order.push(clean);
            } else {
              counts.set(clean, counts.get(clean) + 1);
            }
          }
        }
        order.sort((a, b) => (counts.get(b) || 0) - (counts.get(a) || 0));
        if (order.length === 0 && Array.isArray(mix.artists) && mix.artists.length > 0) {
          mix.artists.forEach(a => {
            const clean = typeof stripYoutubeTopic === 'function' ? stripYoutubeTopic(a).trim() : String(a).trim();
            if (clean && !order.includes(clean)) order.push(clean);
          });
        }
        sub = order.join(', ');
      } else if (Array.isArray(mix.artists) && mix.artists.length > 0) {
        const cleanList = mix.artists.map(a => typeof stripYoutubeTopic === 'function' ? stripYoutubeTopic(a).trim() : String(a).trim()).filter(Boolean);
        sub = cleanList.join(', ');
      }

      const card = spCard({
        cover,
        gridCovers: fourCovers.length >= 4 ? fourCovers : null,
        title: mix.title || `Daily Mix ${i + 1}`,
        sub,
        mixIndex: i + 1,
        onClick: () => {
          if (mix.tracks && mix.tracks.length > 0) {
            openAlbum({
              id: mix.id || `daily-mix-${i + 1}`,
              title: mix.title || `Daily Mix ${i + 1}`,
              type: 'Daily Mix',
              isDailyMix: true,
              artist: (mix.artists && mix.artists.length > 0) ? mix.artists.join(', ') : 'Daily Mix',
              trackCount: mix.tracks.length,
              tracks: [...mix.tracks],
              gridCovers: fourCovers.length >= 4 ? fourCovers : null,
              cover: Array.isArray(cover) ? (cover[0] || '') : (cover || '')
            });
          }
        }
      });
      const subEl = card.querySelector('.sp-card-sub');
      if (subEl && typeof window.attachCardTextHoverScroll === 'function') {
        window.attachCardTextHoverScroll(card, [subEl]);
      }
      rowFrag.appendChild(card);
    });

    if (state.mixesBusy) {
      const totalToRender = Math.max(mixes.length, state._plannedMixCount || 5);
      for (let n = mixes.length + 1; n <= totalToRender; n++) {
        const phCard = document.createElement('div');
        phCard.className = 'sp-card';
        const coverWrap = document.createElement('div');
        coverWrap.className = 'sp-card-cover';
        coverWrap.innerHTML = '<div class="riff-skel riff-skel-fill" aria-hidden="true"></div>';
        const titleEl = document.createElement('div');
        titleEl.className = 'sp-card-title sp-fade';
        titleEl.textContent = `Daily Mix ${n}`;
        phCard.appendChild(coverWrap);
        phCard.appendChild(titleEl);
        rowFrag.appendChild(phCard);
      }
    }
    row.appendChild(rowFrag);

    bindHorizontalWheel(row);
    requestAnimationFrame(() => updateRowFade(row));
    if (typeof updateSidebarSplitCovers === 'function') updateSidebarSplitCovers();
    if (typeof window.refreshOverflowFades === 'function') window.refreshOverflowFades(row);
  }

  var btnRegenMixes = document.getElementById('btn-regen-mixes');
  if (btnRegenMixes) {
    btnRegenMixes.addEventListener('click', (e) => {
      e.stopPropagation();
      const spMade = document.getElementById('sp-made');
      if (spMade) spMade._lastHomeSig = '';
      state._mixesLastFailedAt = 0;
      fetchPersonalVibe(true).catch(() => {});
      if (state.mixesBusy) return;
      localStorage.removeItem(MIX_KEY);
      if (window.HomeCache && window.HomeCache.store) delete window.HomeCache.store['daily_mixes'];
      generateDailyMixes(true);
    });
  }

  var btnResetRecommendations = document.getElementById('btn-reset-recommendations');
  if (btnResetRecommendations) {
    btnResetRecommendations.addEventListener('click', async (e) => {
      e.stopPropagation();
      const spMade = document.getElementById('sp-made');
      if (spMade) spMade._lastHomeSig = '';
      if (btnResetRecommendations.disabled) return;
      btnResetRecommendations.disabled = true;
      try {
        const recKeys = [
          'riff_daily_mixes',
          'riff_my_wave_cache',
          'riff_wave_skips',
          'riff_failed_tracks',
          'riff_mix_feedback'
        ];
        recKeys.forEach(k => {
          try { localStorage.removeItem(k); } catch (_) {}
        });

        if (typeof HomeCache !== 'undefined' && HomeCache.store) {
          delete HomeCache.store['daily_mixes'];
          delete HomeCache.store['home_vibe'];
          try {
            window.electronAPI?.writeCacheFile?.(HomeCache.store);
          } catch (_) {}
        }

        state.vibeTracks = [];
        myWaveCurrentTracks = [];
        if (state.isRadioQueue || state.myWaveActive) {
          state.queue = state.currentTrack ? [state.currentTrack] : [];
          state.queueIndex = state.currentTrack ? 0 : -1;
          state.isRadioQueue = false;
          state.myWaveActive = false;
          updateQueueBadge();
        }

        state._mixesLastFailedAt = 0;
        await fetchPersonalVibe(true).catch(() => {});
        await generateDailyMixes(true);
        btnResetRecommendations.disabled = false;
      } catch (err) {
        console.error('Failed to reset recommendations:', err);
      } finally {
        btnResetRecommendations.disabled = false;
      }
    });
  }

  var favArtistsFetchGen = 0;

  function renderFavArtistsHome() {
    const sec = document.getElementById('sp-artists-sec');
    const container = document.getElementById('sp-artists');
    if (!sec || !container) return;
    if (!getAdv('fav_artists', true)) {
      sec.style.display = 'none';
      return;
    }
    const artists = getFavoriteArtistsList();
    if (!artists || artists.length === 0) {
      sec.style.display = 'none';
      return;
    }
    sec.style.display = '';
    const sig = artists.map(a => a.name + ':' + a.avatar).join(',');
    if (container._lastHomeSig === sig && container.children.length > 0) return;
    container._lastHomeSig = sig;
    container.innerHTML = '';
    const frag = document.createDocumentFragment();
    const toFetch = [];
    artists.forEach(a => {
      const card = buildFavArtistCircleCard(a, false, 0, false);
      frag.appendChild(card);
      if (!a.avatar || !a.fans) {
        toFetch.push({ artist: a, card });
      }
    });
    container.appendChild(frag);
    if (typeof bindHorizontalWheel === 'function') bindHorizontalWheel(container);

    if (toFetch.length > 0) {
      const gen = ++favArtistsFetchGen;
      const concurrency = Math.min(4, toFetch.length);
      let queueIdx = 0;
      const runWorker = async (initialDelay) => {
        if (initialDelay) await new Promise(r => setTimeout(r, initialDelay));
        while (queueIdx < toFetch.length) {
          if (gen !== favArtistsFetchGen) return;
          const item = toFetch[queueIdx++];
          if (!item) break;
          await fetchFavArtistMeta(item.artist, item.card);
          if (queueIdx < toFetch.length) {
            await new Promise(r => setTimeout(r, 200));
          }
        }
      };
      for (let i = 0; i < concurrency; i++) {
        runWorker(i * 200);
      }
    }
    if (typeof window.refreshOverflowFades === 'function') window.refreshOverflowFades(container);
  }

  function renderSpotifyHome() {
    renderQuickAccess();
    renderTrending();
    renderMadeForYou();
    renderFavArtistsHome();
    if (typeof window.refreshOverflowFades === 'function') window.refreshOverflowFades();
  }


  function formatBytes(bytes) {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  }

  function animateValue(obj, start, end, duration) {
    let startTimestamp = null;
    const step = (timestamp) => {
      if (!startTimestamp) startTimestamp = timestamp;
      const progress = Math.min((timestamp - startTimestamp) / duration, 1);
      obj.textContent = formatBytes(Math.floor(progress * (end - start) + start));
      if (progress < 1) {
        window.requestAnimationFrame(step);
      }
    };
    window.requestAnimationFrame(step);
  }

  var cacheWait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function readCacheColors() {
    const rootStyle = getComputedStyle(document.documentElement);
    return {
      primary: rootStyle.getPropertyValue('--md-sys-color-primary').trim() || '#6750A4',
      dim: rootStyle.getPropertyValue('--md-sys-color-surface-container-highest-solid').trim() || '#E6E0E9',
      warn: '#F9A825',
      error: rootStyle.getPropertyValue('--md-sys-color-error').trim() || '#B3261E'
    };
  }

  function setCacheBarTarget(bar, bytes, duration) {
    bar.from = bar.current;
    bar.to = bytes;
    bar.t0 = performance.now();
    bar.dur = duration;
  }

  function drawCacheBar(canvas, bytes, phase) {
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const lineW = 6;
    const pad = lineW / 2;
    const centerY = h / 2;
    const usable = Math.max(1, w - lineW);

    ctx.lineWidth = lineW;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.beginPath();
    ctx.moveTo(pad, centerY);
    ctx.lineTo(w - pad, centerY);
    ctx.strokeStyle = cacheColors.dim;
    ctx.stroke();

    if (bytes <= 0) return;
    const frac = Math.min(1, Math.max(0, bytes / CACHE_BAR_MAX_BYTES));
    const fillW = Math.max(frac * usable, CACHE_BAR_MIN_VISIBLE_PX);
    const endX = pad + fillW;

    const grad = ctx.createLinearGradient(pad, 0, w - pad, 0);
    grad.addColorStop(0, cacheColors.primary);
    grad.addColorStop(CACHE_BAR_SAFE_STOP, cacheColors.primary);
    grad.addColorStop((CACHE_BAR_SAFE_STOP + CACHE_BAR_DANGER_STOP) / 2, cacheColors.warn);
    grad.addColorStop(CACHE_BAR_DANGER_STOP, cacheColors.error);
    grad.addColorStop(1, cacheColors.error);

    const amplitude = 4;
    const freq = 0.12;
    ctx.beginPath();
    for (let x = pad; x <= endX; x++) {
      const distFromEnd = endX - x;
      const damping = Math.min(1, distFromEnd / 14);
      const distFromStart = x - pad;
      const startDamping = Math.min(1, distFromStart / 14);
      const snakeWave = Math.sin(x * freq - phase) + 0.4 * Math.sin(x * freq * 0.5 - phase * 1.5);
      const y = centerY + snakeWave * (amplitude * damping * startDamping);
      if (x === pad) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = grad;
    ctx.stroke();
  }

  function cacheFrame(now) {
    if (document.hidden || !state.isWindowVisible || !cacheModal || !cacheModal.classList.contains('visible')) {
      cacheRafId = 0;
      return;
    }
    cacheSpeed += (cacheTargetSpeed - cacheSpeed) * 0.08;
    cachePhase += cacheSpeed;
    Object.keys(cacheBars).forEach((key) => {
      const bar = cacheBars[key];
      if (bar.dur > 0) {
        const p = Math.min(1, (now - bar.t0) / bar.dur);
        const ease = 1 - Math.pow(1 - p, 3);
        bar.current = bar.from + (bar.to - bar.from) * ease;
        if (p >= 1) bar.dur = 0;
      }
      drawCacheBar(bar.canvas, bar.current, cachePhase);
    });
    cacheRafId = requestAnimationFrame(cacheFrame);
  }

  function closeCacheModal() {
    if (!cacheModal) return;
    cacheModal.classList.remove('visible');
    setTimeout(() => {
      if (cacheModal.classList.contains('visible')) return;
      cacheModal.classList.add('hidden');
      if (cacheRafId) {
        cancelAnimationFrame(cacheRafId);
        cacheRafId = 0;
      }
      if (cacheModalCard) cacheModalCard.classList.remove('cleaning', 'finishing', 'done');
      if (btnConfirmClearCache) btnConfirmClearCache.disabled = false;
      if (btnCancelCache) btnCancelCache.disabled = false;
    }, 200);
  }

  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('#btn-open-clear-cache');
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    if (!cacheModal || cacheBusy) return;

    cacheColors = readCacheColors();
    cacheSpeed = 0.06;
    cacheTargetSpeed = 0.06;
    Object.keys(cacheBars).forEach((key) => {
      const bar = cacheBars[key];
      bar.current = 0;
      bar.from = 0;
      bar.to = 0;
      bar.dur = 0;
    });
    if (cacheAudioSize) { cacheAudioSize.textContent = 'calculating...'; cacheAudioSize.dataset.val = '0'; }
    if (cacheWebSize) { cacheWebSize.textContent = 'calculating...'; cacheWebSize.dataset.val = '0'; }

    cacheModal.classList.remove('hidden');
    requestAnimationFrame(() => cacheModal.classList.add('visible'));
    if (!cacheRafId) cacheRafId = requestAnimationFrame(cacheFrame);

    let sizes = { audio: 0, web: 0 };
    try {
      if (window.electronAPI && window.electronAPI.getCacheSize) {
        sizes = await window.electronAPI.getCacheSize();
      }
    } catch (err) {
      console.warn('getCacheSize failed', err);
    }
    if (cacheAudioSize) { cacheAudioSize.textContent = formatBytes(sizes.audio); cacheAudioSize.dataset.val = String(sizes.audio); }
    if (cacheWebSize) { cacheWebSize.textContent = formatBytes(sizes.web); cacheWebSize.dataset.val = String(sizes.web); }
    setCacheBarTarget(cacheBars.audio, sizes.audio, 900);
    setCacheBarTarget(cacheBars.web, sizes.web, 900);
  });

  var btnCancelCache = document.getElementById('btn-cancel-cache');
  var btnConfirmClearCache = document.getElementById('btn-confirm-clear-cache');
  var cacheModalCard = document.querySelector('.cache-modal-card');
  var cacheBusy = false;

  if (btnCancelCache) {
    btnCancelCache.addEventListener('click', () => {
      if (cacheBusy) return;
      closeCacheModal();
    });
  }

  if (btnConfirmClearCache) {
    btnConfirmClearCache.addEventListener('click', async () => {
      if (cacheBusy) return;
      cacheBusy = true;
      btnConfirmClearCache.disabled = true;
      if (btnCancelCache) btnCancelCache.disabled = true;

      cacheModalCard.classList.add('cleaning');
      cacheTargetSpeed = 0.2;

      const startAudio = parseInt(cacheAudioSize.dataset.val || '0', 10);
      const startWeb = parseInt(cacheWebSize.dataset.val || '0', 10);
      animateValue(cacheAudioSize, startAudio, 0, 1500);
      animateValue(cacheWebSize, startWeb, 0, 1500);
      setCacheBarTarget(cacheBars.audio, 0, 1500);
      setCacheBarTarget(cacheBars.web, 0, 1500);

      const startedAt = Date.now();
      try {
        await window.electronAPI.clearCache();
      } catch (err) {
        console.warn('clearCache failed', err);
      }
      await cacheWait(Math.max(0, 1500 - (Date.now() - startedAt)));

      cacheModalCard.classList.add('finishing');
      cacheTargetSpeed = 0;
      await cacheWait(350);

      cacheModalCard.classList.remove('cleaning', 'finishing');
      cacheModalCard.classList.add('done');
      cacheAudioSize.dataset.val = '0';
      cacheWebSize.dataset.val = '0';
      await cacheWait(1200);

      cacheBusy = false;
      closeCacheModal();
    });
  }

  (function initCacheLimitControl() {
    const seg = document.getElementById('cache-limit-seg');
    const indicator = document.getElementById('cache-limit-indicator');
    if (!seg || !indicator) return;
    const buttons = Array.from(seg.querySelectorAll('.cache-limit-btn'));
    const validLimits = [1, 5, 10, 0];

    const normalizeLimit = (val) => {
      const n = Number(val);
      return validLimits.includes(n) ? n : 5;
    };

    const pushLimitToBackend = (limitGb) => {
      try {
        if (window.electronAPI && window.electronAPI.setCacheLimit) {
          window.electronAPI.setCacheLimit(limitGb).catch(() => {});
        }
      } catch (_) {}
      if (state && state.serverPort) {
        fetch(`http://127.0.0.1:${state.serverPort}/api/cache-limit`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ limitGb })
        })
          .then(() => updateOfflineStorageUI())
          .catch(() => {});
      }
    };

    const applySelection = (limitGb, animate) => {
      const normalized = normalizeLimit(limitGb);
      const idx = validLimits.indexOf(normalized);
      if (!animate) indicator.classList.add('no-anim');
      seg.style.setProperty('--seg-idx', String(idx >= 0 ? idx : 1));
      buttons.forEach((btn, i) => {
        const active = i === idx;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-checked', active ? 'true' : 'false');
      });
      if (!animate) {
        void indicator.offsetWidth;
        requestAnimationFrame(() => indicator.classList.remove('no-anim'));
      }
      if (typeof CACHE_BAR_MAX_BYTES !== 'undefined') {
        CACHE_BAR_MAX_BYTES = (normalized > 0 ? normalized : 4) * 1024 * 1024 * 1024;
      }
    };

    const storedRaw = localStorage.getItem('riff_cache_limit_gb');
    const initialLimit = storedRaw !== null ? normalizeLimit(storedRaw) : 5;
    applySelection(initialLimit, false);

    if (window.electronAPI && window.electronAPI.getCacheLimit) {
      window.electronAPI.getCacheLimit().then((res) => {
        if (res && typeof res.limitGb === 'number' && validLimits.includes(res.limitGb)) {
          if (storedRaw === null) {
            localStorage.setItem('riff_cache_limit_gb', String(res.limitGb));
            applySelection(res.limitGb, false);
          } else if (res.limitGb !== initialLimit) {
            pushLimitToBackend(initialLimit);
          }
        }
      }).catch(() => {});
    }

    seg.addEventListener('click', (e) => {
      const btn = e.target.closest('.cache-limit-btn');
      if (!btn) return;
      const nextLimit = normalizeLimit(btn.dataset.limitGb);
      applySelection(nextLimit, true);
      try {
        localStorage.setItem('riff_cache_limit_gb', String(nextLimit));
      } catch (_) {}
      pushLimitToBackend(nextLimit);
    });
  })();

  async function updateOfflineStorageUI() {
    const elSize = document.getElementById('offline-library-size');
    if (!elSize) return;
    try {
      const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/offline-library`);
      const data = await res.json();
      if (data && data.success) {
        elSize.textContent = `${data.count} track${data.count === 1 ? '' : 's'} (${formatBytes(data.totalBytes)})`;
        if (Array.isArray(data.tracks)) {
          for (const t of data.tracks) {
            if (t.cleanId) cachedTrackIds.add(t.cleanId);
            if (t.id) {
              const cid = typeof cleanTrackId === 'function' ? cleanTrackId(t.id) : String(t.id).replace(/[^a-zA-Z0-9_-]/g, '_');
              cachedTrackIds.add(cid);
              cachedTrackIds.add(t.id);
            }
          }
        }
      } else {
        elSize.textContent = '0 tracks (0 B)';
      }
    } catch (e) {
      elSize.textContent = 'Unavailable';
    }
  }


  function getSidebarPinnedTracks() {
    const arr = safeJson(SIDEBAR_PINNED_TRACKS_KEY, []);
    return Array.isArray(arr) ? arr : [];
  }
  function isTrackPinnedToSidebar(track) {
    if (!track) return false;
    const cid = getTrackCanonicalId(track);
    return getSidebarPinnedTracks().some(t => getTrackCanonicalId(t) === cid || isSameTrack(t, track));
  }
  function togglePinTrackToSidebar(track) {
    if (!track) return false;
    const list = getSidebarPinnedTracks();
    const cid = getTrackCanonicalId(track);
    const idx = list.findIndex(t => getTrackCanonicalId(t) === cid || isSameTrack(t, track));
    let pinned = false;
    if (idx >= 0) {
      list.splice(idx, 1);
    } else {
      list.unshift({
        id: track.id,
        title: track.title,
        artist: track.artist,
        album: track.album,
        duration: track.duration,
        thumbnail: getTrackThumbUrl(track) || track.thumbnail || track.cover || '',
        cover: track.cover || track.thumbnail || '',
        url: track.url || '',
        platform: track.platform || state.platform || 'ytmusic',
        searchQuery: track.searchQuery || ''
      });
      pinned = true;
    }
    try { localStorage.setItem(SIDEBAR_PINNED_TRACKS_KEY, JSON.stringify(list.slice(0, 50))); } catch (_) {}
    renderSidebarLibraryFeed();
    if (state.currentView === 'library' && typeof renderUnifiedLibraryView === 'function') renderUnifiedLibraryView();
    return pinned;
  }

  var SIDEBAR_LIBRARY_TRACKS_KEY = 'riff_sidebar_library_tracks';
  function getSidebarLibraryTracks() {
    const arr = safeJson(SIDEBAR_LIBRARY_TRACKS_KEY, []);
    return Array.isArray(arr) ? arr : [];
  }
  function isTrackInSidebarLibrary(track) {
    if (!track) return false;
    const cid = getTrackCanonicalId(track);
    return getSidebarLibraryTracks().some(t => (cid && getTrackCanonicalId(t) === cid) || isSameTrack(t, track));
  }
  function toggleTrackInSidebarLibrary(track) {
    if (!track) return false;
    const list = getSidebarLibraryTracks();
    const cid = getTrackCanonicalId(track);
    const idx = list.findIndex(t => (cid && getTrackCanonicalId(t) === cid) || isSameTrack(t, track));
    let added = false;
    if (idx >= 0) {
      list.splice(idx, 1);
    } else {
      list.unshift({
        id: track.id,
        title: track.title,
        artist: track.artist,
        album: track.album,
        duration: track.duration,
        thumbnail: (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(track) : '') || track.thumbnail || track.cover || '',
        cover: track.cover || track.thumbnail || '',
        url: track.url || '',
        platform: track.platform || (typeof state !== 'undefined' ? state.platform : '') || 'ytmusic',
        searchQuery: track.searchQuery || '',
        addedAt: Date.now()
      });
      added = true;
    }
    try { localStorage.setItem(SIDEBAR_LIBRARY_TRACKS_KEY, JSON.stringify(list.slice(0, 200))); } catch (_) {}
    renderSidebarLibraryFeed();
    if (state.currentView === 'library' && typeof renderUnifiedLibraryView === 'function') renderUnifiedLibraryView();
    return added;
  }

  (function initThemedCoverTinter() {
    let lastTintSig = '';
    let tintDebounce = null;
    const loadedBaseImgs = {};

    function parseCssColorRgb(raw) {
      const s = String(raw || '').trim();
      const hex = s.match(/^#([0-9a-f]{6})$/i);
      if (hex) {
        const n = parseInt(hex[1], 16);
        return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
      }
      const rgb = s.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
      if (rgb) return { r: +rgb[1], g: +rgb[2], b: +rgb[3] };
      return { r: 82, g: 71, b: 209 };
    }

    function toHsl(r, g, b) {
      r /= 255; g /= 255; b /= 255;
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      let h = 0, s = 0;
      const l = (max + min) / 2;
      if (max !== min) {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
        else if (max === g) h = ((b - r) / d + 2) / 6;
        else h = ((r - g) / d + 4) / 6;
      }
      return [h * 360, s, l];
    }

    function toRgb(h, s, l) {
      h = ((h % 360) + 360) % 360 / 360;
      if (s === 0) {
        const v = Math.round(l * 255);
        return [v, v, v];
      }
      const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
      const p = 2 * l - q;
      const hue2rgb = (t) => {
        if (t < 0) t += 1;
        if (t > 1) t -= 1;
        if (t < 1 / 6) return p + (q - p) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
        return p;
      };
      return [Math.round(hue2rgb(h + 1 / 3) * 255), Math.round(hue2rgb(h) * 255), Math.round(hue2rgb(h - 1 / 3) * 255)];
    }

    function loadBaseImage(paths) {
      const key = paths[0];
      if (loadedBaseImgs[key]) return Promise.resolve(loadedBaseImgs[key]);
      return new Promise((resolve) => {
        let idx = 0;
        const img = new Image();
        img.crossOrigin = 'anonymous';
        const tryNext = () => {
          if (idx >= paths.length) { resolve(null); return; }
          img.src = paths[idx++];
        };
        img.onload = () => { loadedBaseImgs[key] = img; resolve(img); };
        img.onerror = tryNext;
        tryNext();
      });
    }

    async function tintCover(paths, cssVarName, accentVarName, targetH, targetS, isGray) {
      const img = await loadBaseImage(paths);
      if (!img) return;
      try {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, size, size);
        const imgData = ctx.getImageData(0, 0, size, size);
        const d = imgData.data;

        let sinSum = 0, cosSum = 0, satCount = 0;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] < 40) continue;
          const [h, s, l] = toHsl(d[i], d[i + 1], d[i + 2]);
          if (s > 0.14 && l > 0.06 && l < 0.92) {
            const rad = (h * Math.PI) / 180;
            sinSum += Math.sin(rad) * s;
            cosSum += Math.cos(rad) * s;
            satCount++;
          }
        }
        const hasColor = satCount > 60;
        const srcH = hasColor ? ((Math.atan2(sinSum, cosSum) * 180 / Math.PI) + 360) % 360 : 0;
        const deltaH = targetH - srcH;

        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] < 10) continue;
          const [h, s, l] = toHsl(d[i], d[i + 1], d[i + 2]);
          if (l > 0.90 && s < 0.2) continue;
          if (l < 0.03) continue;
          let nh = h, ns = s;
          if (hasColor) {
            if (s > 0.06) {
              nh = (h + deltaH + 360) % 360;
              ns = isGray ? 0 : Math.min(1, s * (0.55 + 0.55 * targetS));
            }
          } else {
            nh = targetH;
            ns = isGray ? 0 : Math.min(0.85, targetS * 0.78);
          }
          const [nr, ng, nb] = toRgb(nh, ns, l);
          d[i] = nr;
          d[i + 1] = ng;
          d[i + 2] = nb;
        }
        ctx.putImageData(imgData, 0, 0);
        const url = canvas.toDataURL('image/png');
        document.documentElement.style.setProperty(cssVarName, `url("${url}")`);
        if (accentVarName) {
          const [ar, ag, ab] = toRgb(targetH, isGray ? 0 : Math.min(0.75, Math.max(0.35, targetS)), 0.36);
          document.documentElement.style.setProperty(accentVarName, `rgb(${ar}, ${ag}, ${ab})`);
        }
      } catch (_) {}
    }

    function syncThemedCoverAssets() {
      document.documentElement.style.setProperty('--local-cover-img', 'url("../../assets/local.png")');
      document.documentElement.style.setProperty('--local-hero-accent', '#5038a0');
    }

    window.syncThemedCoverAssets = syncThemedCoverAssets;
    syncThemedCoverAssets();
  })();
  window.getSidebarLibraryTracks = getSidebarLibraryTracks;
  window.isTrackInSidebarLibrary = isTrackInSidebarLibrary;
  window.toggleTrackInSidebarLibrary = toggleTrackInSidebarLibrary;

  var currentSidebarLibFilter = currentSidebarLibFilter || 'playlists';

  function renderSidebarLibraryFeed(forceAnim = false) {
    if (!document.body.classList.contains('sidebar-expanded')) return;
    if (typeof currentSidebarLibFilter === 'undefined' || !currentSidebarLibFilter) currentSidebarLibFilter = 'playlists';
    const feed = document.getElementById('sidebar-library-feed');
    if (!feed) return;
    feed.dataset.tab = currentSidebarLibFilter;

    installPlaylistFolderContextMenuHook();
    ensureNewFolderButtons();
    const sbFolders = getPlaylistFolders();
    const sbSortMode = localStorage.getItem('riff_sb_lib_sort') || 'Recents';
    const structureSig = [
      currentSidebarLibFilter,
      sbSortMode,
      localStorage.getItem('riff_sidebar_custom_order') || '',
      getFoldersStructureSig(sbFolders),
      getSidebarPinnedTracks().map(t => t.id || t.title).join(','),
      getSidebarLibraryTracks().map(t => t.id || t.title).join(','),
      (state.playlists || []).map(p => `${p.id}:${p.name}:${p.cover || ''}:${isPlaylistPinned(p.id)}:${p.tracks && p.tracks.length > 0 ? (p.tracks[0]?.id || '1') : '0'}`).join('|'),
      (typeof getSavedAlbums === 'function' ? getSavedAlbums() : []).map(a => a.id || a.title).join(','),
      currentSidebarLibFilter === 'queue' ? `${state.currentTrack?.id || ''}:${state.queueIndex}:${(state.queue || []).length}:${(state.history || []).length}:${(state.queue || []).map(t => (t.id || t.title || '') + (t._userQueued ? ':uq' : '') + (t._playNextPriority ? ':pnp' : '')).join(',')}:${typeof autoplayEnabled === 'function' && autoplayEnabled() ? '1' : '0'}` : ''
    ].join('::');
    if (!forceAnim && feed._lastSig === structureSig && feed.children.length > 0) {
      const curId = state.currentTrack ? getTrackCanonicalId(state.currentTrack) : '';
      const pinSvg = '<svg class="sb-lib-pin-icon" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M19.1835 7.80516L16.2188 4.83755C14.1921 2.8089 13.1788 1.79457 12.0904 2.03468C11.0021 2.2748 10.5086 3.62155 9.5217 6.31506L8.85373 8.1381C8.59063 8.85617 8.45908 9.2152 8.22239 9.49292C8.11619 9.61754 7.99536 9.72887 7.86251 9.82451C7.56644 10.0377 7.19811 10.1392 6.46145 10.3423C4.80107 10.8 3.97088 11.0289 3.65804 11.5721C3.5228 11.8069 3.45242 12.0735 3.45413 12.3446C3.45809 12.9715 4.06698 13.581 5.28476 14.8L6.69935 16.2163L2.22345 20.6964C1.92552 20.9946 1.92552 21.4782 2.22345 21.7764C2.52138 22.0746 3.00443 22.0746 3.30236 21.7764L7.77841 17.2961L9.24441 18.7635C10.4699 19.9902 11.0827 20.6036 11.7134 20.6045C11.9792 20.6049 12.2404 20.5358 12.4713 20.4041C13.0192 20.0914 13.2493 19.2551 13.7095 17.5825C13.9119 16.8472 14.013 16.4795 14.2254 16.1835C14.3184 16.054 14.4262 15.9358 14.5468 15.8314C14.8221 15.593 15.1788 15.459 15.8922 15.191L17.7362 14.4981C20.4 13.4973 21.7319 12.9969 21.9667 11.9115C22.2014 10.826 21.1954 9.81905 19.1835 7.80516Z"/></svg>';
      feed.querySelectorAll('.sb-lib-row').forEach(r => {
        if (r.dataset.viewTarget) {
          r.classList.toggle('active', state.currentView === r.dataset.viewTarget);
          if (r.dataset.viewTarget === 'favorites') {
            const favCount = (state.favorites || []).length;
            const subSpan = r.querySelector('.sb-lib-sub span');
            if (subSpan) subSpan.textContent = `${favCount} ${favCount === 1 ? 'song' : 'songs'}`;
          } else if (r.dataset.viewTarget === 'local') {
            const localCnt = (state.localTracks && state.localTracks.length) || 0;
            const sub = r.querySelector('.sb-lib-sub');
            if (sub) sub.textContent = `${localCnt} ${localCnt === 1 ? 'file' : 'files'}`;
          }
        } else if (r.dataset.playlistId) {
          r.classList.toggle('active', state.currentView === 'playlist-detail' && state.currentPlaylistId === r.dataset.playlistId);
          const pl = (state.playlists || []).find(p => p.id === r.dataset.playlistId);
          if (pl) {
            const cnt = (pl.tracks || []).length;
            r.title = `${pl.name || 'Untitled'} (${cnt})`;
            const sub = r.querySelector('.sb-lib-sub');
            if (sub) {
              const isPinned = isPlaylistPinned(pl.id);
              sub.innerHTML = `${isPinned ? pinSvg : ''}${cnt} ${cnt === 1 ? 'track' : 'tracks'}`;
            }
          }
        } else if (r.dataset.canonicalId) {
          r.classList.toggle('playing', Boolean(curId && r.dataset.canonicalId === curId));
        }
      });
      const btnSbSet = document.getElementById('btn-sb-settings');
      if (btnSbSet) btnSbSet.classList.toggle('active', state.currentView === 'settings');
      if (typeof window.applySidebarLibFilter === 'function') window.applySidebarLibFilter();
      return;
    }
    feed._lastSig = structureSig;

    const prevScrollTop = feed.scrollTop;
    const isFeedFadeTop = feed.scrollTop > 6;

    feed.innerHTML = '';
    const frag = document.createDocumentFragment();
    const pinSvg = '<svg class="sb-lib-pin-icon" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M19.1835 7.80516L16.2188 4.83755C14.1921 2.8089 13.1788 1.79457 12.0904 2.03468C11.0021 2.2748 10.5086 3.62155 9.5217 6.31506L8.85373 8.1381C8.59063 8.85617 8.45908 9.2152 8.22239 9.49292C8.11619 9.61754 7.99536 9.72887 7.86251 9.82451C7.56644 10.0377 7.19811 10.1392 6.46145 10.3423C4.80107 10.8 3.97088 11.0289 3.65804 11.5721C3.5228 11.8069 3.45242 12.0735 3.45413 12.3446C3.45809 12.9715 4.06698 13.581 5.28476 14.8L6.69935 16.2163L2.22345 20.6964C1.92552 20.9946 1.92552 21.4782 2.22345 21.7764C2.52138 22.0746 3.00443 22.0746 3.30236 21.7764L7.77841 17.2961L9.24441 18.7635C10.4699 19.9902 11.0827 20.6036 11.7134 20.6045C11.9792 20.6049 12.2404 20.5358 12.4713 20.4041C13.0192 20.0914 13.2493 19.2551 13.7095 17.5825C13.9119 16.8472 14.013 16.4795 14.2254 16.1835C14.3184 16.054 14.4262 15.9358 14.5468 15.8314C14.8221 15.593 15.1788 15.459 15.8922 15.191L17.7362 14.4981C20.4 13.4973 21.7319 12.9969 21.9667 11.9115C22.2014 10.826 21.1954 9.81905 19.1835 7.80516Z"/></svg>';

    const makeTrackCard = (tr, list, idx, opts = {}) => {
      const row = document.createElement('div');
      const isPlaying = state.currentTrack && isSameTrack(state.currentTrack, tr);
      row.className = 'sb-lib-row sb-lib-track' + (isPlaying ? ' playing' : '');
      row.title = `${tr.title || 'Untitled'} • ${tr.artist || 'Unknown artist'}`;
      row.dataset.canonicalId = getTrackCanonicalId(tr);
      if (!forceAnim) row.classList.add('no-sb-anim');
      const thumb = typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(tr) : (tr.thumbnail || tr.cover || '');
      row.innerHTML = `
        <div class="sb-lib-cover">
          ${thumb ? `<img src="${escapeHtml(thumb)}" alt="" loading="lazy" onerror="this.style.display='none'">` : '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M13.75 2C13.75 1.58579 13.4142 1.25 13 1.25C12.5858 1.25 12.25 1.58579 12.25 2V14.5359C11.4003 13.7384 10.2572 13.25 9 13.25C6.37665 13.25 4.25 15.3766 4.25 18C4.25 20.6234 6.37665 22.75 9 22.75C11.6234 22.75 13.75 20.6234 13.75 18V6.243C14.9875 7.77225 16.8795 8.75 19 8.75C19.4142 8.75 19.75 8.41421 19.75 8C19.75 7.58579 19.4142 7.25 19 7.25C16.1005 7.25 13.75 4.8995 13.75 2Z"/></svg>'}
        </div>
        <div class="sb-lib-info">
          <span class="sb-lib-title">${escapeHtml(tr.title || 'Untitled')}</span>
          <span class="sb-lib-sub">${opts.pinned ? pinSvg : ''}${escapeHtml(tr.artist || 'Unknown artist')}</span>
        </div>
        ${opts.onAction ? `<button type="button" class="sb-lib-row-action" data-tooltip="${escapeHtml(opts.actionTitle || '')}">${opts.actionIcon}</button>` : ''}
      `;
      if (opts.onAction) {
        const actBtn = row.querySelector('.sb-lib-row-action');
        if (actBtn) actBtn.addEventListener('click', (e) => { e.stopPropagation(); opts.onAction(); });
      }
      row.addEventListener('click', () => {
        const matchFn = f => isSameTrack(f, tr) || (f.title && tr.title && getTrackNormalizedKey(f.artist, f.title) === getTrackNormalizedKey(tr.artist, tr.title));
        const fullTrack = (state.favorites || []).find(matchFn) ||
                          (state.history || []).find(matchFn) || tr;
        playTrack(fullTrack, [fullTrack], 0, 'sidebar-pinned');
      });
      row.addEventListener('contextmenu', (e) => openTrackContextMenu(e, tr, { row, index: idx }));
      return row;
    };

    if (currentSidebarLibFilter === 'playlists') {
      const likedRow = document.createElement('div');
      likedRow.className = 'sb-lib-row' + (state.currentView === 'favorites' ? ' active' : '');
      likedRow.setAttribute('data-tooltip', t('Liked songs'));
      likedRow.dataset.viewTarget = 'favorites';
      if (!forceAnim) likedRow.classList.add('no-sb-anim');
      const favCount = (state.favorites || []).length;
      likedRow.innerHTML = `
        <div class="sb-lib-cover liked-grad">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M2 9.1371C2 14 6.01943 16.5914 8.96173 18.9109C10 19.7294 11 20.5 12 20.5C13 20.5 14 19.7294 15.0383 18.9109C17.9806 16.5914 22 14 22 9.1371C22 4.27416 16.4998 0.825464 12 5.50063C7.50016 0.825464 2 4.27416 2 9.1371Z"/></svg>
        </div>
        <div class="sb-lib-info">
          <span class="sb-lib-title">${escapeHtml(t('Liked songs'))}</span>
          <span class="sb-lib-sub">${pinSvg}<span>${favCount} ${favCount === 1 ? 'song' : 'songs'}</span></span>
        </div>
      `;
      likedRow.addEventListener('click', () => switchView('favorites'));
      frag.appendChild(likedRow);

      const pinnedTracks = getSidebarPinnedTracks();
      if (pinnedTracks.length > 0) {
        pinnedTracks.forEach((tr, idx) => {
          const row = makeTrackCard(tr, pinnedTracks, idx, {
            pinned: true,
            actionTitle: 'Unpin from sidebar',
            actionIcon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M18.4765 4.46967C18.7694 4.17683 19.2442 4.1768 19.5371 4.46967C19.8299 4.76255 19.8299 5.23734 19.5371 5.53022L13.0634 12.0029L19.5302 18.4697C19.823 18.7626 19.8231 19.2374 19.5302 19.5302C19.2374 19.8231 18.7626 19.823 18.4697 19.5302L12.0029 13.0634L5.53705 19.5302C5.24417 19.823 4.76938 19.823 4.47651 19.5302C4.18363 19.2373 4.18367 18.7626 4.47651 18.4697L10.9423 12.0029L4.46967 5.53022C4.17678 5.23732 4.17678 4.76256 4.46967 4.46967C4.76256 4.17678 5.23732 4.17678 5.53022 4.46967L12.0029 10.9423L18.4765 4.46967Z"/></svg>',
            onAction: () => togglePinTrackToSidebar(tr)
          });
          row.dataset.sbGroup = 'pinned-track';
          row.dataset.sbKey = getTrackCanonicalId(tr);
          frag.appendChild(row);
        });
      }

      const getPlScore = (pl) => {
        if (sbSortMode === 'Alphabetical') return 0;
        if (sbSortMode === 'Recently Added') {
          return pl.createdAt || pl.addedAt || 0;
        }
        if (pl.lastPlayedAt) return pl.lastPlayedAt;
        if (pl.lastOpenedAt) return pl.lastOpenedAt;
        if (pl.updatedAt) return pl.updatedAt;
        if (pl.createdAt) return pl.createdAt;
        const hist = (state.history || []).slice(0, 30);
        const matchIdx = hist.findIndex(h => (pl.tracks || []).some(t => isSameTrack(t, h)));
        if (matchIdx >= 0) return 1000000000000 - matchIdx * 1000;
        return 0;
      };

      let customOrderMap = null;
      try {
        const rawCustom = localStorage.getItem('riff_sidebar_custom_order');
        if (rawCustom) {
          const parsed = JSON.parse(rawCustom);
          if (Array.isArray(parsed) && parsed.length > 0) {
            customOrderMap = new Map(parsed.map((id, idx) => [String(id), idx]));
          }
        }
      } catch (_) {}

      const sortedSidebarPlaylists = [...(state.playlists || [])].sort((a, b) => {
        const aPinned = isPlaylistPinned(a.id) ? 1 : 0;
        const bPinned = isPlaylistPinned(b.id) ? 1 : 0;
        if (bPinned !== aPinned) return bPinned - aPinned;
        if (sbSortMode === 'Custom' && customOrderMap) {
          const aIdx = customOrderMap.has(String(a.id)) ? customOrderMap.get(String(a.id)) : 999999;
          const bIdx = customOrderMap.has(String(b.id)) ? customOrderMap.get(String(b.id)) : 999999;
          if (aIdx !== bIdx) return aIdx - bIdx;
        }
        if (sbSortMode === 'Alphabetical') {
          return (a.name || '').localeCompare(b.name || '');
        }
        if (sbSortMode !== 'Recently Added' && customOrderMap) {
          const aIdx = customOrderMap.has(String(a.id)) ? customOrderMap.get(String(a.id)) : 999999;
          const bIdx = customOrderMap.has(String(b.id)) ? customOrderMap.get(String(b.id)) : 999999;
          if (aIdx !== bIdx) return aIdx - bIdx;
        }
        const aScore = getPlScore(a);
        const bScore = getPlScore(b);
        if (aScore && bScore && aScore !== bScore) return bScore - aScore;
        if (aScore && !bScore) return -1;
        if (!aScore && bScore) return 1;
        return (state.playlists.indexOf(b) - state.playlists.indexOf(a));
      });
      const makeSidebarPlaylistRow = (pl, folderId = '') => {
        const row = document.createElement('div');
        row.className = 'sb-lib-row' + (state.currentView === 'playlist-detail' && state.currentPlaylistId === pl.id ? ' active' : '');
        if (!forceAnim) row.classList.add('no-sb-anim');
        row.title = `${pl.name || 'Untitled'} (${(pl.tracks || []).length})`;
        const isPinned = isPlaylistPinned(pl.id);
        row.dataset.sbGroup = folderId ? 'folder-pl' : (isPinned ? 'pinned-pl' : 'unpinned-pl');
        row.dataset.playlistId = pl.id;
        if (folderId) row.dataset.folderId = folderId;
        const coverBox = document.createElement('div');
        coverBox.className = 'sb-lib-cover';
        renderPlaylistCover(coverBox, pl, 60);
        const info = document.createElement('div');
        info.className = 'sb-lib-info';
        const cnt = (pl.tracks || []).length;
        info.innerHTML = `
          <span class="sb-lib-title">${escapeHtml(pl.name || 'Untitled')}</span>
          <span class="sb-lib-sub">${isPinned ? pinSvg : ''}${cnt} ${cnt === 1 ? 'track' : 'tracks'}</span>
        `;
        row.append(coverBox, info);
        row.addEventListener('click', () => openPlaylistDetail(pl.id));
        row.addEventListener('contextmenu', (e) => {
          installPlaylistFolderContextMenuHook();
          openPlaylistInAppMenu(e, pl.id);
        });
        return row;
      };

      const sbPlById = new Map((state.playlists || []).map(p => [String(p.id), p]));
      const sbFolderedIds = new Set();

      sbFolders.forEach(folder => {
        const folderPlaylists = folder.playlistIds.map(id => sbPlById.get(id)).filter(Boolean);
        folderPlaylists.forEach(pl => sbFolderedIds.add(String(pl.id)));

        const group = document.createElement('div');
        group.className = 'pl-folder-group' + (folder.collapsed ? ' is-collapsed' : '');
        group.dataset.folderId = folder.id;

        const header = document.createElement('div');
        header.className = 'sb-lib-row pl-folder-header' + (!forceAnim ? ' no-sb-anim' : '');
        header.setAttribute('data-tooltip', `${folder.name || 'New Folder'} (${folderPlaylists.length})`);
        header.innerHTML = `
          <div class="sb-lib-cover pl-folder-icon-box${folder.cover ? ' has-cover' : ''}">${renderFolderThumbHtml(folder)}</div>
          <div class="sb-lib-info">
            <span class="sb-lib-title pl-folder-name">${escapeHtml(folder.name || 'New Folder')}</span>
            <span class="sb-lib-sub">${folderPlaylists.length} ${folderPlaylists.length === 1 ? 'playlist' : 'playlists'}</span>
          </div>
          <span class="pl-folder-chevron">${SOLAR_CHEVRON_SVG}</span>
        `;
        header.addEventListener('click', () => togglePlaylistFolderCollapsed(folder.id));
        header.addEventListener('dblclick', (e) => {
          e.stopPropagation();
          openEditFolderModal(folder.id);
        });
        header.addEventListener('contextmenu', (e) => openFolderInAppMenu(e, folder.id, header));

        const collapseWrap = document.createElement('div');
        collapseWrap.className = 'pl-folder-collapse-wrap';
        const children = document.createElement('div');
        children.className = 'pl-folder-children';
        if (folderPlaylists.length === 0) {
          const emptyHint = document.createElement('div');
          emptyHint.className = 'pl-folder-empty';
          emptyHint.textContent = typeof t === 'function' ? t('Drop playlists here') : 'Drop playlists here';
          children.appendChild(emptyHint);
        } else {
          folderPlaylists.forEach(pl => children.appendChild(makeSidebarPlaylistRow(pl, folder.id)));
        }
        collapseWrap.appendChild(children);
        group.append(header, collapseWrap);
        bindFolderHtml5Drop(group, folder.id);
        frag.appendChild(group);
      });

      sortedSidebarPlaylists
        .filter(pl => !sbFolderedIds.has(String(pl.id)))
        .forEach(pl => {
          frag.appendChild(makeSidebarPlaylistRow(pl));
        });

      const libTracks = getSidebarLibraryTracks().filter(tr => {
        const cid = getTrackCanonicalId(tr);
        return !pinnedTracks.some(p => (cid && getTrackCanonicalId(p) === cid) || isSameTrack(p, tr));
      });
      if (sbSortMode === 'Custom') {
         
      } else if (sbSortMode === 'Alphabetical') {
        libTracks.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
      } else if (sbSortMode === 'Recently Added') {
        libTracks.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
      } else {
        libTracks.sort((a, b) => {
          const aTime = a.lastPlayedAt || a.addedAt || 0;
          const bTime = b.lastPlayedAt || b.addedAt || 0;
          return bTime - aTime;
        });
      }
      libTracks.forEach((tr, idx) => {
        const row = makeTrackCard(tr, libTracks, idx, {
          pinned: false,
          actionTitle: t('Remove from library'),
          actionIcon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M18.4765 4.46967C18.7694 4.17683 19.2442 4.1768 19.5371 4.46967C19.8299 4.76255 19.8299 5.23734 19.5371 5.53022L13.0634 12.0029L19.5302 18.4697C19.823 18.7626 19.8231 19.2374 19.5302 19.5302C19.2374 19.8231 18.7626 19.823 18.4697 19.5302L12.0029 13.0634L5.53705 19.5302C5.24417 19.823 4.76938 19.823 4.47651 19.5302C4.18363 19.2373 4.18367 18.7626 4.47651 18.4697L10.9423 12.0029L4.46967 5.53022C4.17678 5.23732 4.17678 4.76256 4.46967 4.46967C4.76256 4.17678 5.23732 4.17678 5.53022 4.46967L12.0029 10.9423L18.4765 4.46967Z"/></svg>',
          onAction: () => toggleTrackInSidebarLibrary(tr)
        });
        row.dataset.sbGroup = 'unpinned-track';
        row.dataset.sbKey = getTrackCanonicalId(tr);
        frag.appendChild(row);
      });
    } else if (currentSidebarLibFilter === 'albums') {
      if (localStorage.getItem('riff_show_local') !== 'false') {
        const localRow = document.createElement('div');
        localRow.className = 'sb-lib-row' + (state.currentView === 'local' ? ' active' : '');
        localRow.setAttribute('data-tooltip', t('My files'));
        localRow.dataset.viewTarget = 'local';
        if (!forceAnim) localRow.classList.add('no-sb-anim');
        const localCnt = (state.localTracks && state.localTracks.length) || 0;
        localRow.innerHTML = `
          <div class="sb-lib-cover local-grad"></div>
          <div class="sb-lib-info">
            <span class="sb-lib-title">${escapeHtml(t('My files'))}</span>
            <span class="sb-lib-sub">${localCnt} ${localCnt === 1 ? 'file' : 'files'}</span>
          </div>
        `;
        localRow.addEventListener('click', () => switchView('local'));
        frag.appendChild(localRow);
      }

      const albums = typeof getSavedAlbums === 'function' ? [...getSavedAlbums()] : [];
      if (sbSortMode === 'Alphabetical') {
        albums.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
      } else if (sbSortMode === 'Recently Added') {
        albums.sort((a, b) => (b.savedAt || b.addedAt || 0) - (a.savedAt || a.addedAt || 0));
      } else {
        albums.sort((a, b) => (b.lastPlayedAt || b.savedAt || b.addedAt || 0) - (a.lastPlayedAt || a.savedAt || a.addedAt || 0));
      }
      if (albums.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-hint';
        empty.style.padding = '28px 12px';
        empty.textContent = t('No saved albums yet');
        frag.appendChild(empty);
      } else {
        albums.forEach(alb => {
          const row = document.createElement('div');
          row.className = 'sb-lib-row';
          if (!forceAnim) row.classList.add('no-sb-anim');
          row.title = `${alb.title || 'Album'}${alb.artist ? ' • ' + alb.artist : ''}`;
          row.innerHTML = `
            <div class="sb-lib-cover">
              ${alb.cover ? `<img src="${escapeHtml(alb.cover)}" alt="" loading="lazy" onerror="this.style.display='none'">` : '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M4.92893 19.0711C8.83418 22.9763 15.1658 22.9763 19.0711 19.0711C22.9763 15.1658 22.9763 8.83418 19.0711 4.92893C15.1658 1.02369 8.83418 1.02369 4.92893 4.92893C1.02369 8.83418 1.02369 15.1658 4.92893 19.0711ZM17.1265 6.87348C16.8336 6.58058 16.3588 6.58058 16.0659 6.87348C15.773 7.16637 15.773 7.64124 16.0659 7.93414C18.3114 10.1797 18.3114 13.8203 16.0659 16.0659C15.773 16.3588 15.773 16.8336 16.0659 17.1265C16.3588 17.4194 16.8336 17.4194 17.1265 17.1265C19.9578 14.2952 19.9578 9.70478 17.1265 6.87348ZM9.34835 9.34835C10.8128 7.88388 13.1872 7.88388 14.6517 9.34835C16.1161 10.8128 16.1161 13.1872 14.6517 14.6517C13.1872 16.1161 10.8128 16.1161 9.34835 14.6517C7.88388 13.1872 7.88388 10.8128 9.34835 9.34835ZM10.409 10.409C11.2877 9.53033 12.7123 9.53033 13.591 10.409C14.4697 11.2877 14.4697 12.7123 13.591 13.591C12.7123 14.4697 11.2877 14.4697 10.409 13.591C9.53033 12.7123 9.53033 11.2877 10.409 10.409ZM7.93414 7.93414C8.22703 7.64124 8.22703 7.16637 7.93414 6.87348C7.64124 6.58058 7.16637 6.58058 6.87348 6.87348C4.04217 9.70478 4.04217 14.2952 6.87348 17.1265C7.16637 17.4194 7.64124 17.4194 7.93414 17.1265C8.22703 16.8336 8.22703 16.3588 7.93414 16.0659C5.68862 13.8203 5.68862 10.1797 7.93414 7.93414Z" clip-rule="evenodd"/></svg>'}
            </div>
            <div class="sb-lib-info">
              <span class="sb-lib-title">${escapeHtml(alb.title || 'Album')}</span>
              <span class="sb-lib-sub">${escapeHtml(alb.artist || '')}</span>
            </div>
          `;
          row.addEventListener('click', () => openAlbum(alb));
          frag.appendChild(row);
        });
      }
    } else if (currentSidebarLibFilter === 'queue') {
      if (typeof autoplayEnabled === 'function' && autoplayEnabled() && typeof maybePrepareAutoplay === 'function') {
        maybePrepareAutoplay();
      }
      if (state.currentTrack) {
        const lblNow = document.createElement('div');
        lblNow.className = 'sb-lib-section-label';
        lblNow.textContent = t('Now playing');
        frag.appendChild(lblNow);
        frag.appendChild(makeTrackCard(state.currentTrack, state.queue, state.queueIndex));
      }

      const autoplayBar = document.createElement('div');
      autoplayBar.className = 'sb-lib-autoplay-bar';
      autoplayBar.innerHTML = `<div class="np-queue-autoplay-text"><span>${escapeHtml(t('Autoplay'))}</span><small>${escapeHtml(t('Plays similar tracks at the end of the queue'))}</small></div><button type="button" class="effect-switch-btn ${typeof autoplayEnabled === 'function' && autoplayEnabled() ? 'active' : ''}" id="btn-sb-queue-autoplay"><span class="thumb"></span></button>`;
      const btnSbQueueAutoplay = autoplayBar.querySelector('#btn-sb-queue-autoplay');
      if (btnSbQueueAutoplay) {
        btnSbQueueAutoplay.addEventListener('click', (e) => {
          e.stopPropagation();
          const next = !autoplayEnabled();
          setAdv('autoplay', next);
          btnSbQueueAutoplay.classList.toggle('active', next);
          const rightBtn = document.getElementById('btn-queue-autoplay');
          if (rightBtn) rightBtn.classList.toggle('active', next);
          if (!next) {
            const head = (state.queue || []).slice(0, state.queueIndex + 1);
            const tail = (state.queue || []).slice(state.queueIndex + 1).filter(t => !t || t._isAutoplay !== true);
            state.queue = [...head, ...tail];
            state._autoplayPool = [];
            state._autoplayAnchorSeeds = null;
            if (typeof updateQueueBadge === 'function') updateQueueBadge();
            if (state.currentView === 'queue' && typeof renderQueueView === 'function') {
              renderQueueView();
            }
            if (typeof window.refreshQueuePanel === 'function') {
              window.refreshQueuePanel();
            }
            feed._lastSig = '';
            renderSidebarLibraryFeed(false);
          } else {
            state._autoplayPool = [];
            state._autoplayAnchorSeeds = null;
            if (typeof maybePrepareAutoplay === 'function') maybePrepareAutoplay();
            if (typeof updateQueueBadge === 'function') updateQueueBadge();
            if (state.currentView === 'queue' && typeof renderQueueView === 'function') {
              renderQueueView();
            }
            if (typeof window.refreshQueuePanel === 'function') {
              window.refreshQueuePanel();
            }
            feed._lastSig = '';
            renderSidebarLibraryFeed(false);
          }
        });
      }
      frag.appendChild(autoplayBar);

      const startIdx = Math.max(0, state.queueIndex + 1);
      const upcoming = state.isRepeat ? [] : (state.queue || []).slice(startIdx, startIdx + 40);
      if (state.isRepeat) {
        const repHost = document.createElement('div');
        repHost.innerHTML = typeof window.buildQueueRepeatStateHtml === 'function'
          ? window.buildQueueRepeatStateHtml()
          : `<div class="queue-repeat-state"><svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" viewBox="0 0 24 24" fill="currentColor" class="solar solar-repeat-bold" aria-hidden="true"><path d="M8.46967 2.46967C8.76256 2.17678 9.23744 2.17678 9.53033 2.46967L11.5303 4.46967C11.7448 4.68417 11.809 5.00676 11.6929 5.28701C11.5768 5.56727 11.3033 5.75 11 5.75H9C5.54822 5.75 2.75 8.54822 2.75 12C2.75 15.4517 5.54846 18.25 9.00028 18.25H9.5C9.91421 18.25 10.25 18.5858 10.25 19C10.25 19.4142 9.91421 19.75 9.5 19.75H9.00028C4.72011 19.75 1.25 16.2802 1.25 12C1.25 7.71979 4.71979 4.25 9 4.25H9.18934L8.46967 3.53033C8.17678 3.23744 8.17678 2.76256 8.46967 2.46967ZM13.75 5C13.75 4.58579 14.0858 4.25 14.5 4.25H15C19.2802 4.25 22.75 7.71979 22.75 12C22.75 16.2802 19.2802 19.75 15 19.75H14.8107L15.5303 20.4697C15.8232 20.7626 15.8232 21.2374 15.5303 21.5303C15.2374 21.8232 14.7626 21.8232 14.4697 21.5303L12.4697 19.5303C12.2552 19.3158 12.191 18.9932 12.3071 18.713C12.4232 18.4327 12.6967 18.25 13 18.25H15C18.4518 18.25 21.25 15.4518 21.25 12C21.25 8.54822 18.4518 5.75 15 5.75H14.5C14.0858 5.75 13.75 5.41421 13.75 5Z" fill-rule="evenodd" clip-rule="evenodd" fill="currentColor"/></svg><span>${escapeHtml(t('Repeat enabled'))}</span></div>`;
        if (repHost.firstElementChild) frag.appendChild(repHost.firstElementChild);
      } else if (upcoming.length > 0) {
        const lblNext = document.createElement('div');
        lblNext.className = 'sb-lib-section-label';
        lblNext.textContent = t('Next up');
        frag.appendChild(lblNext);
        upcoming.forEach((tr, i) => {
          const qIdx = startIdx + i;
          frag.appendChild(makeTrackCard(tr, state.queue, qIdx, {
            actionTitle: 'Remove from queue',
            actionIcon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M18.4765 4.46967C18.7694 4.17683 19.2442 4.1768 19.5371 4.46967C19.8299 4.76255 19.8299 5.23734 19.5371 5.53022L13.0634 12.0029L19.5302 18.4697C19.823 18.7626 19.8231 19.2374 19.5302 19.5302C19.2374 19.8231 18.7626 19.823 18.4697 19.5302L12.0029 13.0634L5.53705 19.5302C5.24417 19.823 4.76938 19.823 4.47651 19.5302C4.18363 19.2373 4.18367 18.7626 4.47651 18.4697L10.9423 12.0029L4.46967 5.53022C4.17678 5.23732 4.17678 4.76256 4.46967 4.46967C4.76256 4.17678 5.23732 4.17678 5.53022 4.46967L12.0029 10.9423L18.4765 4.46967Z"/></svg>',
            onAction: () => { removeTrackFromQueue(qIdx); renderSidebarLibraryFeed(); }
          }));
        });
      }
      const recent = (state.history || []).slice(0, 20);
      if (recent.length > 0) {
        const lblRec = document.createElement('div');
        lblRec.className = 'sb-lib-section-label';
        lblRec.textContent = t('Recently played');
        frag.appendChild(lblRec);
        recent.forEach((tr, idx) => {
          frag.appendChild(makeTrackCard(tr, recent, idx));
        });
      }
      if (!state.isRepeat && !state.currentTrack && upcoming.length === 0 && recent.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-hint';
        empty.style.padding = '28px 12px';
        empty.textContent = t('Queue is empty');
        frag.appendChild(empty);
      }
    }

    Array.from(frag.querySelectorAll('.sb-lib-row')).forEach((r, i) => r.style.setProperty('--i', String(i)));
    feed.appendChild(frag);
    if (prevScrollTop > 0) feed.scrollTop = prevScrollTop;
    feed.classList.toggle('fade-top', isFeedFadeTop);
    const btnSbSettings = document.getElementById('btn-sb-settings');
    if (btnSbSettings) btnSbSettings.classList.toggle('active', state.currentView === 'settings');
    if (typeof window.applySidebarLibFilter === 'function') {
      window.applySidebarLibFilter();
    } else {
      feed.classList.toggle('sb-feed-sparse', feed.querySelectorAll('.sb-lib-row').length <= 4);
    }
  }
  function renderUnifiedLibraryView() {
    const grid = document.getElementById('unified-library-grid');
    if (!grid) return;

    const btnCreate = document.getElementById('btn-unified-lib-create');
    if (btnCreate && !btnCreate._bound) {
      btnCreate._bound = true;
      btnCreate.addEventListener('click', () => {
        if (typeof setCpmTab === 'function') setCpmTab('new', false);
        if (el.newPlaylistInput) el.newPlaylistInput.value = '';
        if (el.createPlaylistModal && typeof openModal === 'function') {
          openModal(el.createPlaylistModal);
        } else if (el.createPlaylistModal) {
          el.createPlaylistModal.classList.remove('hidden');
        }
        if (el.newPlaylistInput) el.newPlaylistInput.focus();
      });
    }

    grid.innerHTML = '';
    const frag = document.createDocumentFragment();
    const pinBadgeSvg = '<svg class="sp-card-pin-icon" viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><path fill="currentColor" d="M19.1835 7.80516L16.2188 4.83755C14.1921 2.8089 13.1788 1.79457 12.0904 2.03468C11.0021 2.2748 10.5086 3.62155 9.5217 6.31506L8.85373 8.1381C8.59063 8.85617 8.45908 9.2152 8.22239 9.49292C8.11619 9.61754 7.99536 9.72887 7.86251 9.82451C7.56644 10.0377 7.19811 10.1392 6.46145 10.3423C4.80107 10.8 3.97088 11.0289 3.65804 11.5721C3.5228 11.8069 3.45242 12.0735 3.45413 12.3446C3.45809 12.9715 4.06698 13.581 5.28476 14.8L6.69935 16.2163L2.22345 20.6964C1.92552 20.9946 1.92552 21.4782 2.22345 21.7764C2.52138 22.0746 3.00443 22.0746 3.30236 21.7764L7.77841 17.2961L9.24441 18.7635C10.4699 19.9902 11.0827 20.6036 11.7134 20.6045C11.9792 20.6049 12.2404 20.5358 12.4713 20.4041C13.0192 20.0914 13.2493 19.2551 13.7095 17.5825C13.9119 16.8472 14.013 16.4795 14.2254 16.1835C14.3184 16.054 14.4262 15.9358 14.5468 15.8314C14.8221 15.593 15.1788 15.459 15.8922 15.191L17.7362 14.4981C20.4 13.4973 21.7319 12.9969 21.9667 11.9115C22.2014 10.826 21.1954 9.81905 19.1835 7.80516Z"/></svg>';

    
    const favCount = (state.favorites || []).length;
    const likedCard = document.createElement('div');
    likedCard.className = 'sp-card sp-card-liked';
    likedCard.role = 'button';
    likedCard.tabIndex = 0;
    likedCard.setAttribute('data-tooltip', t('Liked songs'));
    likedCard.innerHTML = `
      <div class="sp-card-cover favorites-heart-cover"></div>
      <div class="sp-card-title sp-fade">${escapeHtml(t('Liked songs'))}</div>
      <div class="sp-card-sub sp-fade">${pinBadgeSvg}${favCount} ${favCount === 1 ? 'song' : 'songs'}</div>
    `;
    likedCard.addEventListener('click', () => switchView('favorites'));
    frag.appendChild(likedCard);

    
    if (localStorage.getItem('riff_show_local') !== 'false') {
      const localCount = (state.localTracks && state.localTracks.length) || 0;
      const localCard = document.createElement('div');
      localCard.className = 'sp-card sp-card-local';
      localCard.role = 'button';
      localCard.tabIndex = 0;
      localCard.setAttribute('data-tooltip', t('My files'));
      localCard.innerHTML = `
        <div class="sp-card-cover local-cloud-cover"></div>
        <div class="sp-card-title sp-fade">${escapeHtml(t('My files'))}</div>
        <div class="sp-card-sub sp-fade">${localCount} ${localCount === 1 ? 'file' : 'files'}</div>
      `;
      localCard.addEventListener('click', () => switchView('local'));
      frag.appendChild(localCard);
    }

    
    const sortedPlaylists = [...(state.playlists || [])].sort((a, b) => {
      const aPinned = isPlaylistPinned(a.id) ? 1 : 0;
      const bPinned = isPlaylistPinned(b.id) ? 1 : 0;
      if (bPinned !== aPinned) return bPinned - aPinned;
      return (a.name || '').localeCompare(b.name || '');
    });
    const emptyPlNoteSvg = '<div class="sp-card-cover-empty"><svg viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M13.75 2C13.75 1.58579 13.4142 1.25 13 1.25C12.5858 1.25 12.25 1.58579 12.25 2V14.5359C11.4003 13.7384 10.2572 13.25 9 13.25C6.37665 13.25 4.25 15.3766 4.25 18C4.25 20.6234 6.37665 22.75 9 22.75C11.6234 22.75 13.75 20.6234 13.75 18V6.243C14.9875 7.77225 16.8795 8.75 19 8.75C19.4142 8.75 19.75 8.41421 19.75 8C19.75 7.58579 19.4142 7.25 19 7.25C16.1005 7.25 13.75 4.8995 13.75 2Z"/></svg></div>';
    sortedPlaylists.forEach(pl => {
      const plCard = document.createElement('div');
      plCard.className = 'sp-card sp-card-playlist';
      plCard.role = 'button';
      plCard.tabIndex = 0;
      const isPinned = isPlaylistPinned(pl.id);
      const cnt = (pl.tracks || []).length;
      plCard.setAttribute('data-tooltip', `${pl.name || 'Untitled'} (${cnt})`);
      plCard.dataset.playlistId = pl.id;

      let trackCover = '';
      if (pl && Array.isArray(pl.tracks)) {
        for (const tr of pl.tracks) {
          const src = getTrackThumbUrl(tr);
          if (src) {
            trackCover = src;
            break;
          }
        }
      }
      const plCover = (pl && typeof pl.cover === 'string' && pl.cover.trim()) ? pl.cover.trim() : trackCover;

      const coverDiv = document.createElement('div');
      coverDiv.className = 'sp-card-cover';
      if (plCover) {
        const img = document.createElement('img');
        img.src = plCover;
        img.alt = pl.name || '';
        img.loading = 'lazy';
        img.decoding = 'async';
        img.onerror = () => {
          if (trackCover && img.src !== trackCover && !img.dataset.triedTrack) {
            img.dataset.triedTrack = '1';
            img.src = trackCover;
          } else {
            coverDiv.innerHTML = emptyPlNoteSvg;
          }
        };
        coverDiv.appendChild(img);
      } else {
        coverDiv.innerHTML = emptyPlNoteSvg;
      }

      const titleDiv = document.createElement('div');
      titleDiv.className = 'sp-card-title sp-fade';
      titleDiv.textContent = pl.name || 'Untitled';

      const subDiv = document.createElement('div');
      subDiv.className = 'sp-card-sub sp-fade';
      subDiv.innerHTML = `${isPinned ? pinBadgeSvg : ''}${cnt} ${cnt === 1 ? 'track' : 'tracks'}`;

      plCard.append(coverDiv, titleDiv, subDiv);
      plCard.addEventListener('click', () => openPlaylistDetail(pl.id));
      plCard.addEventListener('contextmenu', (e) => openPlaylistInAppMenu(e, pl.id));
      frag.appendChild(plCard);
    });

    
    const pinnedTracks = typeof getSidebarPinnedTracks === 'function' ? getSidebarPinnedTracks() : [];
    const savedLibTracks = typeof getSidebarLibraryTracks === 'function'
      ? getSidebarLibraryTracks().filter(tr => {
          const cid = getTrackCanonicalId(tr);
          return !pinnedTracks.some(p => (cid && getTrackCanonicalId(p) === cid) || isSameTrack(p, tr));
        })
      : [];
    const appendLibraryTrackCard = (tr, idx, isPinnedTrack) => {
      const trCard = document.createElement('div');
      trCard.className = 'sp-card sp-card-track';
      trCard.role = 'button';
      trCard.tabIndex = 0;
      trCard.setAttribute('data-tooltip', `${tr.title || 'Untitled'} • ${tr.artist || 'Unknown artist'}`);
      const thumb = typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(tr) : (tr.thumbnail || tr.cover || '');
      trCard.innerHTML = `
        <div class="sp-card-cover">
          ${thumb ? `<img src="${escapeHtml(thumb)}" alt="" loading="lazy" onerror="this.style.display='none'">` : '<div class="sp-card-cover-empty"><svg viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M13.75 2C13.75 1.58579 13.4142 1.25 13 1.25C12.5858 1.25 12.25 1.58579 12.25 2V14.5359C11.4003 13.7384 10.2572 13.25 9 13.25C6.37665 13.25 4.25 15.3766 4.25 18C4.25 20.6234 6.37665 22.75 9 22.75C11.6234 22.75 13.75 20.6234 13.75 18V6.243C14.9875 7.77225 16.8795 8.75 19 8.75C19.4142 8.75 19.75 8.41421 19.75 8C19.75 7.58579 19.4142 7.25 19 7.25C16.1005 7.25 13.75 4.8995 13.75 2Z"/></svg></div>'}
        </div>
        <div class="sp-card-title sp-fade">${escapeHtml(tr.title || 'Untitled')}</div>
        <div class="sp-card-sub sp-fade">${isPinnedTrack ? pinBadgeSvg : ''}${escapeHtml(tr.artist || 'Unknown artist')}</div>
      `;
      trCard.addEventListener('click', () => {
        const matchFn = f => isSameTrack(f, tr) || (f.title && tr.title && getTrackNormalizedKey(f.artist, f.title) === getTrackNormalizedKey(tr.artist, tr.title));
        const fullTrack = (state.favorites || []).find(matchFn) || (state.history || []).find(matchFn) || tr;
        playTrack(fullTrack, [fullTrack], 0, 'library');
      });
      trCard.addEventListener('contextmenu', (e) => {
        if (typeof openTrackContextMenu === 'function') openTrackContextMenu(e, tr, { row: trCard, index: idx });
      });
      frag.appendChild(trCard);
    };
    pinnedTracks.forEach((tr, idx) => appendLibraryTrackCard(tr, idx, true));
    savedLibTracks.forEach((tr, idx) => appendLibraryTrackCard(tr, pinnedTracks.length + idx, false));

    const albums = typeof getSavedAlbums === 'function' ? [...getSavedAlbums()] : [];
    albums.forEach(alb => {
      const albCard = document.createElement('div');
      albCard.className = 'sp-card sp-card-album';
      albCard.role = 'button';
      albCard.tabIndex = 0;
      const sub = [alb.type || 'Album', alb.artist || ''].filter(Boolean).join(' · ');
      albCard.setAttribute('data-tooltip', `${alb.title || 'Album'}${alb.artist ? ' • ' + alb.artist : ''}`);
      albCard.innerHTML = `
        <div class="sp-card-cover">
          ${alb.cover ? `<img src="${escapeHtml(alb.cover)}" alt="${escapeHtml(alb.title || '')}" loading="lazy" onerror="this.style.display='none'">` : '<div class="sp-card-cover-empty"><svg viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M4.92893 19.0711C8.83418 22.9763 15.1658 22.9763 19.0711 19.0711C22.9763 15.1658 22.9763 8.83418 19.0711 4.92893C15.1658 1.02369 8.83418 1.02369 4.92893 4.92893C1.02369 8.83418 1.02369 15.1658 4.92893 19.0711ZM17.1265 6.87348C16.8336 6.58058 16.3588 6.58058 16.0659 6.87348C15.773 7.16637 15.773 7.64124 16.0659 7.93414C18.3114 10.1797 18.3114 13.8203 16.0659 16.0659C15.773 16.3588 15.773 16.8336 16.0659 17.1265C16.3588 17.4194 16.8336 17.4194 17.1265 17.1265C19.9578 14.2952 19.9578 9.70478 17.1265 6.87348ZM9.34835 9.34835C10.8128 7.88388 13.1872 7.88388 14.6517 9.34835C16.1161 10.8128 16.1161 13.1872 14.6517 14.6517C13.1872 16.1161 10.8128 16.1161 9.34835 14.6517C7.88388 13.1872 7.88388 10.8128 9.34835 9.34835ZM10.409 10.409C11.2877 9.53033 12.7123 9.53033 13.591 10.409C14.4697 11.2877 14.4697 12.7123 13.591 13.591C12.7123 14.4697 11.2877 14.4697 10.409 13.591C9.53033 12.7123 9.53033 11.2877 10.409 10.409ZM7.93414 7.93414C8.22703 7.64124 8.22703 7.16637 7.93414 6.87348C7.64124 6.58058 7.16637 6.58058 6.87348 6.87348C4.04217 9.70478 4.04217 14.2952 6.87348 17.1265C7.16637 17.4194 7.64124 17.4194 7.93414 17.1265C8.22703 16.8336 8.22703 16.3588 7.93414 16.0659C5.68862 13.8203 5.68862 10.1797 7.93414 7.93414Z" clip-rule="evenodd"/></svg></div>'}
        </div>
        <div class="sp-card-title sp-fade">${escapeHtml(alb.title || 'Album')}</div>
        <div class="sp-card-sub sp-fade">${escapeHtml(sub)}</div>
      `;
      albCard.addEventListener('click', () => {
        if (typeof openAlbum === 'function') openAlbum(alb);
      });
      frag.appendChild(albCard);
    });

    grid.appendChild(frag);
  }
  window.renderUnifiedLibraryView = renderUnifiedLibraryView;

  window.renderSidebarLibraryFeed = renderSidebarLibraryFeed;



window.HomeCache = HomeCache;
window.getNormalizedFavTrackKey = getNormalizedFavTrackKey;
window.isSameFavoriteTrack = isSameFavoriteTrack;
window.isTrackFavorited = isTrackFavorited;
window.toggleFavorite = toggleFavorite;
window.renderFavoritesView = renderFavoritesView;
window.renderHistoryView = renderHistoryView;
window.renderLocalFiles = renderLocalFiles;
window.createPlaylist = createPlaylist;
window.openPlaylistDetail = openPlaylistDetail;
window.pushPlayHistory = pushPlayHistory;
window.refreshCachedTrackIds = refreshCachedTrackIds;
window.isTrackLocallyCached = isTrackLocallyCached;
window.openDownloadModal = openDownloadModal;
window.applyTrackRenames = applyTrackRenames;
window.getTrackRenames = getTrackRenames;
window.getTrackCanonicalId = getTrackCanonicalId;
window.getPlaylistFolders = getPlaylistFolders;
window.createPlaylistFolder = createPlaylistFolder;
window.renamePlaylistFolder = renamePlaylistFolder;
window.updatePlaylistFolder = updatePlaylistFolder;
window.openEditFolderModal = openEditFolderModal;
window.deletePlaylistFolder = deletePlaylistFolder;
window.movePlaylistToFolder = movePlaylistToFolder;
window.togglePlaylistFolderCollapsed = togglePlaylistFolderCollapsed;

