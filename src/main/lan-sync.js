'use strict';

const http = require('http');
const dgram = require('dgram');
const os = require('os');
const crypto = require('crypto');
const fs = require('fs');
const { app, ipcMain } = require('electron');

const HTTP_PORT = Number(process.env.RIFF_LAN_SYNC_PORT) || 48321;
const UDP_PORT = 48322;
const MAX_BODY_BYTES = 20 * 1024 * 1024;
const DEVICE_TTL_MS = 90000;
const DEVICE_ID = crypto.createHash('sha1').update(`${os.hostname()}-${process.platform}-${process.arch}`).digest('hex').slice(0, 12);

let httpServer = null;
let udpSocket = null;
let getMainWindow = () => null;
let registered = false;

const discoveredDevices = new Map();
const pendingStateRequests = new Map();
const pendingMergeRequests = new Map();

let latestPlaybackState = {
  track: null,
  currentTime: 0,
  isPlaying: false,
  queue: [],
  queueIndex: -1,
  updatedAt: 0
};

function isVirtualInterfaceName(name) {
  const lower = String(name || '').toLowerCase().trim();
  if (!lower) return false;
  if (/^(lo\d*$|docker|br-|veth|virbr|vmnet|vbox|wsl|tun|tap|utun|wg|tailscale|zerotier|zt|cni|flannel|podman|lxc|lxd|awg|amnezia|ppp|nordlynx|proton|mullvad|ipsec|gpd|cscotun)/.test(lower)) {
    return true;
  }
  return /(docker|veth|virbr|vmnet|vbox|virtualbox|vmware|wsl|hyper-v|vethernet|tailscale|zerotier|wireguard|openvpn|tap-windows|wintun|hamachi|radmin|loopback|bridge|br-\w+|cloudflare|warp|vpn|anyconnect|fortinet|outline)/.test(lower);
}

function classifyInterface(name) {
  const n = String(name || '').toLowerCase().trim();
  if (isVirtualInterfaceName(n)) return 'virtual';
  if (/^(ap\d|uap\d|swlan|softap|wlan\d+ap)/.test(n) || /hotspot|\*\s*\d+$/.test(n)) return 'hotspot';
  if (/^(eth|enp|eno|ens|enx|em\d|ethernet)/.test(n) || n.includes('ethernet') || n.includes('локальной сети')) return 'ethernet';
  if (/^(wi-fi|wifi|wlan|wlp|wlx|wl\d|ath\d|ra\d)/.test(n) || n.includes('wi-fi') || n.includes('wireless') || n.includes('беспроводн')) return 'wifi';
  if (/^en\d+$/.test(n)) return 'ethernet';
  return 'other';
}

function readDefaultRouteInterfaces() {
  const out = new Set();
  if (process.platform !== 'linux') return out;
  try {
    const lines = fs.readFileSync('/proc/net/route', 'utf8').split('\n').slice(1);
    for (const line of lines) {
      const cols = line.trim().split(/\s+/);
      if (cols.length > 2 && cols[1] === '00000000') out.add(cols[0]);
    }
  } catch (_) {}
  return out;
}

function ipv4ToInt(ip) {
  const p = String(ip || '').split('.').map(Number);
  if (p.length !== 4 || p.some((x) => !Number.isInteger(x) || x < 0 || x > 255)) return null;
  return ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0;
}

function isRfc1918(ip) {
  return ip.startsWith('192.168.') || ip.startsWith('10.') || /^172\.(1[6-9]|2\d|3[0-1])\./.test(ip);
}

function rankNetworkEntries(ifaces, defaultIfaces) {
  const defaults = defaultIfaces instanceof Set ? defaultIfaces : new Set(defaultIfaces || []);
  const entries = [];
  const seen = new Set();
  for (const name of Object.keys(ifaces || {})) {
    const kind = classifyInterface(name);
    for (const info of ifaces[name] || []) {
      if (!info || info.internal) continue;
      if (info.family !== 'IPv4' && info.family !== 4) continue;
      const addr = String(info.address || '').trim();
      if (!addr || addr.startsWith('127.') || addr.startsWith('169.254.') || addr === '0.0.0.0') continue;
      const netmask = info.netmask || '255.255.255.0';
      if (netmask === '255.255.255.255') continue;
      if (seen.has(addr)) continue;
      seen.add(addr);
      entries.push({ name, address: addr, netmask, kind, isDefault: defaults.has(name) });
    }
  }
  const tier = (e) => {
    if (e.kind === 'virtual') return 5;
    if (e.kind === 'hotspot') return 4;
    if (e.isDefault) return 0;
    if (e.kind === 'ethernet') return 1;
    if (e.kind === 'wifi') return 2;
    return 3;
  };
  const ipScore = (ip) => {
    if (ip.startsWith('192.168.')) return 0;
    if (ip.startsWith('10.')) return 1;
    if (isRfc1918(ip)) return 2;
    return 3;
  };
  entries.sort((a, b) => {
    const t = tier(a) - tier(b);
    if (t !== 0) return t;
    const ip = ipScore(a.address) - ipScore(b.address);
    if (ip !== 0) return ip;
    const ga = a.address.endsWith('.1') ? 1 : 0;
    const gb = b.address.endsWith('.1') ? 1 : 0;
    if (ga !== gb) return ga - gb;
    return a.name.localeCompare(b.name);
  });
  const physical = entries.filter((e) => e.kind !== 'virtual');
  return physical.length > 0 ? physical : entries;
}

function getLocalNetworkEntries() {
  return rankNetworkEntries(os.networkInterfaces(), readDefaultRouteInterfaces());
}

function getLocalIPv4s() {
  return getLocalNetworkEntries().map((e) => e.address);
}

function getPrimaryIp() {
  const ips = getLocalIPv4s();
  return ips[0] || '127.0.0.1';
}

function normalizeIp(raw) {
  return String(raw || '').replace(/^::ffff:/, '').trim();
}

function localIpFor(remoteIp, entries) {
  const list = entries || getLocalNetworkEntries();
  const r = ipv4ToInt(normalizeIp(remoteIp));
  if (r !== null) {
    for (const e of list) {
      const a = ipv4ToInt(e.address);
      const m = ipv4ToInt(e.netmask);
      if (a !== null && m !== null && ((a & m) >>> 0) === ((r & m) >>> 0)) return e.address;
    }
  }
  return list.length > 0 ? list[0].address : '127.0.0.1';
}

function orderedIpsFor(localIp) {
  const ips = getLocalIPv4s();
  const own = normalizeIp(localIp);
  if (!own || own.startsWith('127.') || own === '0.0.0.0' || !ips.includes(own)) return ips;
  return [own, ...ips.filter((x) => x !== own)];
}

function appVersion() {
  try { return app.getVersion(); } catch (_) { return ''; }
}

function computeBroadcastAddress(ip, mask) {
  const ipParts = String(ip).split('.').map(Number);
  const maskParts = String(mask).split('.').map(Number);
  if (ipParts.length !== 4 || maskParts.length !== 4) return '';
  const bcast = [];
  for (let i = 0; i < 4; i++) {
    bcast.push((ipParts[i] | (~maskParts[i] & 255)) & 255);
  }
  return bcast.join('.');
}

function getBroadcastTargets(entries) {
  const out = [];
  for (const entry of entries || getLocalNetworkEntries()) {
    if (entry.kind === 'virtual') continue;
    const b = computeBroadcastAddress(entry.address, entry.netmask);
    if (b && b !== entry.address) out.push({ entry, broadcast: b });
  }
  return out;
}

function getEstimatedCurrentTime() {
  const base = Number(latestPlaybackState.currentTime) || 0;
  if (!latestPlaybackState.isPlaying || !latestPlaybackState.updatedAt) return base;
  const elapsed = Math.max(0, (Date.now() - latestPlaybackState.updatedAt) / 1000);
  const dur = Number(latestPlaybackState.track && latestPlaybackState.track.duration) || 0;
  const next = base + elapsed;
  return dur > 0 ? Math.min(dur, next) : next;
}

function parseHostPort(raw) {
  let clean = String(raw || '').trim();
  clean = clean.replace(/^https?:\/\//i, '');
  clean = clean.split('/')[0].trim();
  if (!clean) return null;
  let host = clean;
  let port = HTTP_PORT;
  const lastColon = clean.lastIndexOf(':');
  if (lastColon > 0) {
    const p = parseInt(clean.slice(lastColon + 1), 10);
    if (p > 0 && p <= 65535) {
      host = clean.slice(0, lastColon);
      port = p;
    }
  }
  if (!host || !/^[a-zA-Z0-9._-]+$/.test(host)) return null;
  return { ip: host, port };
}

function upsertDevice(info) {
  if (!info || !info.ip) return null;
  const ownIps = new Set(getLocalIPv4s());
  ownIps.add('127.0.0.1');
  if (info.id && info.id === DEVICE_ID) return null;
  const port = Number(info.port) || HTTP_PORT;
  if (ownIps.has(info.ip) && port === HTTP_PORT) return null;
  const key = `${info.ip}:${port}`;
  const prev = discoveredDevices.get(key) || {};
  const device = {
    id: info.id || prev.id || key,
    name: info.name || info.deviceName || prev.name || info.ip,
    ip: info.ip,
    port,
    platform: info.platform || prev.platform || 'mobile',
    version: info.version || prev.version || '',
    status: info.status || 'online',
    nowPlaying: info.nowPlaying !== undefined ? info.nowPlaying : (prev.nowPlaying || null),
    manual: Boolean(info.manual || prev.manual),
    lastSeen: Date.now()
  };
  discoveredDevices.set(key, device);
  return device;
}

function getDeviceList() {
  const now = Date.now();
  const out = [];
  for (const [key, dev] of discoveredDevices.entries()) {
    if (!dev.manual && now - (dev.lastSeen || 0) > DEVICE_TTL_MS) {
      discoveredDevices.delete(key);
      continue;
    }
    out.push({
      id: dev.id,
      name: dev.name,
      ip: dev.ip,
      port: dev.port,
      platform: dev.platform,
      version: dev.version || '',
      status: dev.status || 'online',
      nowPlaying: dev.nowPlaying || null,
      lastSeen: dev.lastSeen || now
    });
  }
  out.sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
  return out;
}

function httpJsonRequest(ip, port, reqPath, method = 'GET', bodyObj = null, timeoutMs = 4500) {
  return new Promise((resolve, reject) => {
    const bodyStr = bodyObj !== null ? JSON.stringify(bodyObj) : '';
    const headers = { Accept: 'application/json' };
    if (bodyObj !== null) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(bodyStr, 'utf8');
    }
    const req = http.request({
      hostname: ip,
      port: Number(port) || HTTP_PORT,
      path: reqPath,
      method,
      headers,
      timeout: timeoutMs
    }, (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        raw += chunk;
        if (raw.length > MAX_BODY_BYTES) {
          req.destroy(new Error('Response too large'));
        }
      });
      res.on('end', () => {
        let parsed = null;
        try { parsed = raw ? JSON.parse(raw) : {}; } catch (_) { parsed = null; }
        if (res.statusCode >= 200 && res.statusCode < 300 && parsed !== null) {
          resolve(parsed);
        } else {
          reject(new Error((parsed && parsed.error) || `HTTP ${res.statusCode || 0}`));
        }
      });
    });
    req.on('timeout', () => {
      req.destroy(new Error('Connection timed out'));
    });
    req.on('error', (err) => reject(err));
    if (bodyObj !== null) req.write(bodyStr);
    req.end();
  });
}

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  res.setHeader('Cache-Control', 'no-store');
}

function sendJson(res, statusCode, data) {
  setCorsHeaders(res);
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch (_) {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function requestLivePlaybackState() {
  const fallback = {
    track: latestPlaybackState.track || null,
    currentTime: getEstimatedCurrentTime(),
    isPlaying: Boolean(latestPlaybackState.isPlaying),
    queue: Array.isArray(latestPlaybackState.queue) ? latestPlaybackState.queue : [],
    queueIndex: typeof latestPlaybackState.queueIndex === 'number' ? latestPlaybackState.queueIndex : -1,
    updatedAt: latestPlaybackState.updatedAt || Date.now()
  };
  const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
  if (!win || win.isDestroyed()) return Promise.resolve(fallback);
  const requestId = `st_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingStateRequests.delete(requestId);
      resolve(fallback);
    }, 450);
    pendingStateRequests.set(requestId, (stateData) => {
      clearTimeout(timer);
      pendingStateRequests.delete(requestId);
      if (stateData && typeof stateData === 'object') {
        latestPlaybackState = {
          track: stateData.track || null,
          currentTime: Number(stateData.currentTime) || 0,
          isPlaying: Boolean(stateData.isPlaying),
          queue: Array.isArray(stateData.queue) ? stateData.queue : [],
          queueIndex: typeof stateData.queueIndex === 'number' ? stateData.queueIndex : -1,
          updatedAt: Number(stateData.updatedAt) || Date.now()
        };
        resolve(latestPlaybackState);
      } else {
        resolve(fallback);
      }
    });
    try {
      win.webContents.send('lanSync:stateRequest', { requestId });
    } catch (_) {
      clearTimeout(timer);
      pendingStateRequests.delete(requestId);
      resolve(fallback);
    }
  });
}

function requestRendererMerge(payload) {
  const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
  if (!win || win.isDestroyed()) {
    return Promise.reject(new Error('Desktop window unavailable'));
  }
  const requestId = `mg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingMergeRequests.delete(requestId);
      reject(new Error('Merge request timed out'));
    }, 12000);
    pendingMergeRequests.set(requestId, (result) => {
      clearTimeout(timer);
      pendingMergeRequests.delete(requestId);
      if (result && typeof result === 'object') resolve(result);
      else reject(new Error('Invalid merge response'));
    });
    try {
      win.webContents.send('lanSync:mergeRequest', {
        requestId,
        favorites: Array.isArray(payload.favorites) ? payload.favorites : [],
        playlists: Array.isArray(payload.playlists) ? payload.playlists : [],
        sourceDevice: {
          id: payload.id || '',
          name: payload.deviceName || payload.name || '',
          ip: payload.ip || '',
          port: Number(payload.port) || HTTP_PORT,
          platform: payload.platform || 'mobile'
        }
      });
    } catch (err) {
      clearTimeout(timer);
      pendingMergeRequests.delete(requestId);
      reject(err);
    }
  });
}

function extractClientIp(req, bodyIp) {
  const sock = normalizeIp(req.socket && req.socket.remoteAddress);
  if (sock && !sock.startsWith('127.') && sock !== '::1') return sock;
  if (bodyIp && typeof bodyIp === 'string') return bodyIp.trim();
  return sock;
}

async function handleHttpRequest(req, res) {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  let pathname = '/';
  try {
    pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname;
  } catch (_) {}

  if (req.method === 'GET' && pathname === '/riff-sync/ping') {
    const curTrack = latestPlaybackState.track;
    const ips = orderedIpsFor(req.socket && req.socket.localAddress);
    sendJson(res, 200, {
      app: 'riff',
      id: DEVICE_ID,
      deviceName: os.hostname(),
      platform: 'desktop',
      version: appVersion(),
      ip: ips[0] || getPrimaryIp(),
      ips,
      port: HTTP_PORT,
      nowPlaying: curTrack ? {
        id: curTrack.id || '',
        title: curTrack.title || '',
        artist: curTrack.artist || '',
        thumbnail: curTrack.thumbnail || curTrack.cover || '',
        isPlaying: Boolean(latestPlaybackState.isPlaying),
        currentTime: getEstimatedCurrentTime()
      } : null
    });
    return;
  }

  if (req.method === 'GET' && pathname === '/riff-sync/state') {
    const stateData = await requestLivePlaybackState();
    sendJson(res, 200, {
      app: 'riff',
      id: DEVICE_ID,
      deviceName: os.hostname(),
      platform: 'desktop',
      track: stateData.track || null,
      currentTime: Number(stateData.currentTime) || 0,
      isPlaying: Boolean(stateData.isPlaying),
      queue: Array.isArray(stateData.queue) ? stateData.queue : [],
      queueIndex: typeof stateData.queueIndex === 'number' ? stateData.queueIndex : -1,
      updatedAt: Number(stateData.updatedAt) || Date.now()
    });
    return;
  }

  if (req.method === 'POST' && pathname === '/riff-sync/handoff') {
    try {
      const body = await readJsonBody(req);
      const clientIp = extractClientIp(req, body.ip);
      if (clientIp) {
        upsertDevice({
          id: body.id || clientIp,
          name: body.deviceName || body.name || clientIp,
          ip: clientIp,
          port: Number(body.port) || HTTP_PORT,
          platform: body.platform || 'mobile',
          status: 'online'
        });
      }
      if (body && body.track) {
        latestPlaybackState = {
          track: body.track,
          currentTime: Number(body.currentTime) || 0,
          isPlaying: body.isPlaying !== false,
          queue: Array.isArray(body.queue) ? body.queue : [body.track],
          queueIndex: typeof body.queueIndex === 'number' ? body.queueIndex : 0,
          updatedAt: Date.now()
        };
      }
      const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
      if (win && !win.isDestroyed()) {
        win.webContents.send('lanSync:remoteHandoff', {
          ...body,
          ip: clientIp || body.ip || '',
          port: Number(body.port) || HTTP_PORT
        });
      }
      sendJson(res, 200, {
        ok: true,
        id: DEVICE_ID,
        deviceName: os.hostname(),
        platform: 'desktop'
      });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err && err.message ? err.message : 'Bad request' });
    }
    return;
  }

  if (req.method === 'POST' && pathname === '/riff-sync/merge-account') {
    try {
      const body = await readJsonBody(req);
      const clientIp = extractClientIp(req, body.ip);
      if (clientIp) {
        upsertDevice({
          id: body.id || clientIp,
          name: body.deviceName || body.name || clientIp,
          ip: clientIp,
          port: Number(body.port) || HTTP_PORT,
          platform: body.platform || 'mobile',
          status: 'online'
        });
      }
      const merged = await requestRendererMerge({ ...body, ip: clientIp || body.ip || '' });
      sendJson(res, 200, {
        ok: true,
        favorites: Array.isArray(merged.favorites) ? merged.favorites : [],
        playlists: Array.isArray(merged.playlists) ? merged.playlists : [],
        addedTracks: Number(merged.addedTracks) || 0,
        addedPlaylists: Number(merged.addedPlaylists) || 0
      });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err && err.message ? err.message : 'Account merge failed' });
    }
    return;
  }

  sendJson(res, 404, { ok: false, error: 'Not found' });
}

function sendUdpMessage(payload, address, port, sock) {
  const s = sock || udpSocket;
  if (!s) return;
  try {
    const buf = Buffer.from(JSON.stringify(payload), 'utf8');
    s.send(buf, 0, buf.length, port, address, () => {});
  } catch (_) {}
}

function discoverPayload(ip) {
  return {
    type: 'RIFF_SYNC_DISCOVER',
    app: 'riff',
    id: DEVICE_ID,
    name: os.hostname(),
    deviceName: os.hostname(),
    platform: 'desktop',
    version: appVersion(),
    ip,
    port: HTTP_PORT
  };
}

function broadcastDiscover() {
  for (const { entry, broadcast } of getBroadcastTargets()) {
    sendUdpMessage(discoverPayload(entry.address), broadcast, UDP_PORT);
    let sock = null;
    try {
      sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      const s = sock;
      s.on('error', () => { try { s.close(); } catch (_) {} });
      s.on('message', handleUdpMessage);
      s.bind(0, entry.address, () => {
        try {
          s.setBroadcast(true);
          const payload = discoverPayload(entry.address);
          sendUdpMessage(payload, broadcast, UDP_PORT, s);
          sendUdpMessage(payload, '255.255.255.255', UDP_PORT, s);
        } catch (_) {}
        setTimeout(() => { try { s.close(); } catch (_) {} }, 2500);
      });
    } catch (_) {
      if (sock) try { sock.close(); } catch (_) {}
    }
  }
}

function handleUdpMessage(msgBuf, rinfo) {
  const raw = msgBuf.toString('utf8').trim();
  if (!raw) return;
  let msg = null;
  if (raw === 'RIFF_SYNC_DISCOVER' || raw === 'RIFF_SYNC_HELLO') {
    msg = { type: raw, app: 'riff', port: HTTP_PORT };
  } else {
    try { msg = JSON.parse(raw); } catch (_) { return; }
  }
  if (!msg || (msg.app && msg.app !== 'riff')) return;
  if (msg.id && msg.id === DEVICE_ID) return;
  const ownIps = new Set(getLocalIPv4s());
  if (ownIps.has(rinfo.address) && (Number(msg.port) || HTTP_PORT) === HTTP_PORT) return;
  const msgType = String(msg.type || '');
  if (msgType !== 'RIFF_SYNC_DISCOVER' && msgType !== 'RIFF_SYNC_HELLO') return;
  upsertDevice({
    id: msg.id || rinfo.address,
    name: msg.name || msg.deviceName || rinfo.address,
    ip: rinfo.address,
    port: Number(msg.port) || HTTP_PORT,
    platform: msg.platform || 'mobile',
    version: msg.version || '',
    status: 'online'
  });
  if (msgType === 'RIFF_SYNC_DISCOVER') {
    sendUdpMessage({
      type: 'RIFF_SYNC_HELLO',
      app: 'riff',
      id: DEVICE_ID,
      name: os.hostname(),
      deviceName: os.hostname(),
      platform: 'desktop',
      version: appVersion(),
      ip: localIpFor(rinfo.address),
      port: HTTP_PORT
    }, rinfo.address, rinfo.port || UDP_PORT);
  }
}

function startHttpServer() {
  if (httpServer) return;
  httpServer = http.createServer((req, res) => {
    handleHttpRequest(req, res).catch(() => {
      try { sendJson(res, 500, { ok: false, error: 'Internal error' }); } catch (_) {}
    });
  });
  const srv = httpServer;
  srv.on('error', () => {
    if (httpServer === srv) httpServer = null;
  });
  try {
    srv.listen(HTTP_PORT, '0.0.0.0');
  } catch (_) {}
}

function startUdpDiscovery() {
  if (udpSocket) return;
  try {
    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    sock.on('error', () => {
      try { sock.close(); } catch (_) {}
      if (udpSocket === sock) udpSocket = null;
    });
    sock.on('message', handleUdpMessage);
    sock.bind(UDP_PORT, '0.0.0.0', () => {
      try { sock.setBroadcast(true); } catch (_) {}
      udpSocket = sock;
      broadcastDiscover();
    });
  } catch (_) {}
}

async function pingDevice(ip, port, markManual = false) {
  const data = await httpJsonRequest(ip, port, '/riff-sync/ping', 'GET', null, 3000);
  if (!data || data.app !== 'riff') {
    throw new Error('Not a Riff device');
  }
  const dev = upsertDevice({
    id: data.id || `${ip}:${port}`,
    name: data.deviceName || data.name || ip,
    ip,
    port: Number(data.port) || Number(port) || HTTP_PORT,
    platform: data.platform || 'mobile',
    version: data.version || '',
    status: 'online',
    nowPlaying: data.nowPlaying || null,
    manual: markManual
  });
  return dev;
}

function register(windowGetter) {
  getMainWindow = typeof windowGetter === 'function' ? windowGetter : () => null;
  startHttpServer();
  startUdpDiscovery();
  if (registered) return;
  registered = true;

  ipcMain.handle('lanSync:getInfo', () => ({
    id: DEVICE_ID,
    name: os.hostname(),
    ip: getPrimaryIp(),
    ips: getLocalIPv4s(),
    port: HTTP_PORT,
    udpPort: UDP_PORT,
    running: Boolean(httpServer && httpServer.listening),
    devices: getDeviceList()
  }));

  ipcMain.handle('lanSync:scanDevices', async () => {
    if (!udpSocket) startUdpDiscovery();
    broadcastDiscover();
    const secondPulse = setTimeout(() => broadcastDiscover(), 420);
    const known = Array.from(discoveredDevices.values());
    const pingJobs = known.map((d) =>
      pingDevice(d.ip, d.port, d.manual).catch(() => {
        const key = `${d.ip}:${d.port}`;
        const cur = discoveredDevices.get(key);
        if (cur && cur.manual) cur.status = 'offline';
        else discoveredDevices.delete(key);
      })
    );
    await Promise.all([
      Promise.allSettled(pingJobs),
      new Promise((resolve) => setTimeout(resolve, 1100))
    ]);
    clearTimeout(secondPulse);
    const freshAfterUdp = Array.from(discoveredDevices.values()).filter((d) => !d.nowPlaying && d.status === 'online');
    if (freshAfterUdp.length > 0) {
      await Promise.allSettled(freshAfterUdp.map((d) => pingDevice(d.ip, d.port, d.manual).catch(() => null)));
    }
    return {
      ok: true,
      localIp: getPrimaryIp(),
      localIps: getLocalIPv4s(),
      port: HTTP_PORT,
      devices: getDeviceList()
    };
  });

  ipcMain.handle('lanSync:connectIp', async (_event, rawTarget) => {
    const parsed = parseHostPort(rawTarget);
    if (!parsed) return { ok: false, error: 'Invalid IP address' };
    try {
      const device = await pingDevice(parsed.ip, parsed.port, true);
      if (!device) return { ok: false, error: 'Cannot connect to this device' };
      return { ok: true, device, devices: getDeviceList() };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : 'Device unreachable' };
    }
  });

  ipcMain.handle('lanSync:handoffToDevice', async (_event, payload) => {
    const p = payload || {};
    const target = parseHostPort(p.port ? `${p.ip}:${p.port}` : p.ip);
    if (!target) return { ok: false, error: 'Invalid target device' };
    try {
      const data = await httpJsonRequest(target.ip, target.port, '/riff-sync/handoff', 'POST', {
        id: DEVICE_ID,
        deviceName: os.hostname(),
        platform: 'desktop',
        ip: localIpFor(target.ip),
        port: HTTP_PORT,
        track: p.track || null,
        currentTime: Number(p.currentTime) || 0,
        isPlaying: p.isPlaying !== false,
        queue: Array.isArray(p.queue) ? p.queue : [],
        queueIndex: typeof p.queueIndex === 'number' ? p.queueIndex : 0,
        action: p.action || 'handoff',
        updatedAt: Date.now()
      }, 6000);
      return { ok: true, data };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : 'Transfer failed' };
    }
  });

  ipcMain.handle('lanSync:pullFromDevice', async (_event, payload) => {
    const p = payload || {};
    const target = parseHostPort(p.port ? `${p.ip}:${p.port}` : p.ip);
    if (!target) return { ok: false, error: 'Invalid target device' };
    try {
      const stateData = await httpJsonRequest(target.ip, target.port, '/riff-sync/state', 'GET', null, 5000);
      return { ok: true, state: stateData };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : 'Could not fetch playback state' };
    }
  });

  ipcMain.handle('lanSync:mergeWithDevice', async (_event, payload) => {
    const p = payload || {};
    const target = parseHostPort(p.port ? `${p.ip}:${p.port}` : p.ip);
    if (!target) return { ok: false, error: 'Invalid target device' };
    try {
      const res = await httpJsonRequest(target.ip, target.port, '/riff-sync/merge-account', 'POST', {
        id: DEVICE_ID,
        deviceName: os.hostname(),
        platform: 'desktop',
        ip: localIpFor(target.ip),
        port: HTTP_PORT,
        favorites: Array.isArray(p.favorites) ? p.favorites : [],
        playlists: Array.isArray(p.playlists) ? p.playlists : []
      }, 15000);
      return {
        ok: true,
        favorites: Array.isArray(res.favorites) ? res.favorites : [],
        playlists: Array.isArray(res.playlists) ? res.playlists : [],
        addedTracks: Number(res.addedTracks) || 0,
        addedPlaylists: Number(res.addedPlaylists) || 0
      };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : 'Account merge failed' };
    }
  });

  ipcMain.on('lanSync:updatePlaybackState', (_event, stateData) => {
    if (!stateData || typeof stateData !== 'object') return;
    latestPlaybackState = {
      track: stateData.track || null,
      currentTime: Number(stateData.currentTime) || 0,
      isPlaying: Boolean(stateData.isPlaying),
      queue: Array.isArray(stateData.queue) ? stateData.queue : [],
      queueIndex: typeof stateData.queueIndex === 'number' ? stateData.queueIndex : -1,
      updatedAt: Number(stateData.updatedAt) || Date.now()
    };
  });

  ipcMain.on('lanSync:stateReply', (_event, payload) => {
    if (!payload || !payload.requestId) return;
    const cb = pendingStateRequests.get(payload.requestId);
    if (cb) cb(payload.state);
  });

  ipcMain.on('lanSync:mergeReply', (_event, payload) => {
    if (!payload || !payload.requestId) return;
    const cb = pendingMergeRequests.get(payload.requestId);
    if (cb) cb(payload.result);
  });
}

function stop() {
  if (httpServer) {
    try { httpServer.close(); } catch (_) {}
    httpServer = null;
  }
  if (udpSocket) {
    try { udpSocket.close(); } catch (_) {}
    udpSocket = null;
  }
}

module.exports = {
  register,
  stop,
  startHttpServer,
  rankNetworkEntries,
  classifyInterface,
  localIpFor,
  getBroadcastTargets,
  computeBroadcastAddress,
  HTTP_PORT,
  getHttpServer: () => httpServer
};
