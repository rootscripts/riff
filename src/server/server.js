const http = require('http');
const https = require('https');
const keepAliveHttpAgent = new http.Agent({
  keepAlive: true,
  keepAliveMsecs: 15000,
  maxSockets: 24,
  maxFreeSockets: 6,
  timeout: 25000
});
const keepAliveHttpsAgent = new https.Agent({
  keepAlive: true,
  keepAliveMsecs: 15000,
  maxSockets: 24,
  maxFreeSockets: 8,
  timeout: 25000,
  autoSelectFamily: true,
  autoSelectFamilyAttemptTimeout: 250
});
const keepAliveHttpsAgentV4 = new https.Agent({
  keepAlive: true,
  keepAliveMsecs: 15000,
  maxSockets: 24,
  maxFreeSockets: 8,
  timeout: 25000,
  family: 4
});
const keepAliveHttpsAgentV6 = new https.Agent({
  keepAlive: true,
  keepAliveMsecs: 15000,
  maxSockets: 24,
  maxFreeSockets: 6,
  timeout: 25000,
  family: 6
});
const activeChildProcesses = new Set();
function trackChildProcess(proc) {
  if (!proc) return proc;
  activeChildProcesses.add(proc);
  const cleanup = () => { activeChildProcesses.delete(proc); };
  proc.once('close', cleanup);
  proc.once('error', cleanup);
  return proc;
}
function killAllChildProcesses() {
  for (const proc of activeChildProcesses) {
    try { proc.kill('SIGKILL'); } catch (_) {}
  }
  activeChildProcesses.clear();
}
process.once('exit', killAllChildProcesses);
const url = require('url');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require("child_process");
const { StringDecoder } = require("string_decoder");
const dns = require('dns');
const net = require('net');

const os = require('os');
const PORT = 38472;
let ACTIVE_PORT = PORT;
const { DATA_DIR, CACHE_DIR, CUSTOM_LYRICS_DIR, LYRICS_DIR, THUMBNAILS_DIR, METADATA_PATH, LIBRARY_DIR, LIBRARY_PATH, ytDlpCommand, resolveDownloadDir, defaultDownloadDir, resolveBinary, clearBinaryCache, cookieJarHasYtLogin } = require('../shared/platform');

const YTDLP_AUTO_UPDATE_STAMP = path.join(DATA_DIR, '.ytdlp-auto-update-stamp');
const YTDLP_AUTO_UPDATE_INTERVAL_MS = 12 * 60 * 60 * 1000;
let _ytDlpAutoUpdateScheduled = false;

function resolveYtDlpBinary() {
  const isWin = process.platform === 'win32';
  const exe = isWin ? 'yt-dlp.exe' : 'yt-dlp';
  const home = os.homedir();
  const appDir = process.execPath ? path.dirname(process.execPath) : '';
  const rootDir = path.resolve(__dirname, '../..');
  let userDataDir = '';
  if (process.versions && process.versions.electron) {
    try {
      const { app } = require('electron');
      if (app && typeof app.getPath === 'function') userDataDir = app.getPath('userData');
    } catch (_) {}
  }
  const candidates = [
    process.env.RIFF_YTDLP,
    path.join(DATA_DIR, 'bin', exe),
    path.join(DATA_DIR, exe),
    userDataDir ? path.join(userDataDir, 'bin', exe) : '',
    userDataDir ? path.join(userDataDir, exe) : '',
    path.join(home, '.riff', 'bin', exe),
    path.join(home, '.riff', exe),
    isWin ? path.join('C:\\Riff', 'bin', exe) : '',
    isWin ? path.join('C:\\Riff', exe) : '',
    process.resourcesPath ? path.join(process.resourcesPath, 'bin', exe) : '',
    process.resourcesPath ? path.join(process.resourcesPath, exe) : '',
    process.resourcesPath ? path.join(process.resourcesPath, 'app.asar.unpacked', 'bin', exe) : '',
    appDir ? path.join(appDir, 'bin', exe) : '',
    appDir ? path.join(appDir, exe) : '',
    appDir ? path.join(appDir, 'resources', 'bin', exe) : '',
    path.join(rootDir, 'bin', exe),
    path.join(rootDir, exe),
    path.join(__dirname, 'bin', exe),
    path.join(__dirname, exe)
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch (_) {}
  }

  const resolved = resolveBinary('yt-dlp');
  if (resolved) return resolved;

  const pathDirs = (process.env.PATH || process.env.Path || '').split(path.delimiter).filter(Boolean);
  for (const dir of pathDirs) {
    const p = path.join(dir, exe);
    try {
      if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
    } catch (_) {}
  }
  return null;
}

function scheduleSilentYtDlpUpdate(delayMs = 4000) {
  if (_ytDlpAutoUpdateScheduled) return;
  _ytDlpAutoUpdateScheduled = true;
  const timer = setTimeout(() => {
    try {
      let lastStamp = 0;
      if (fs.existsSync(YTDLP_AUTO_UPDATE_STAMP)) {
        lastStamp = Number(fs.readFileSync(YTDLP_AUTO_UPDATE_STAMP, 'utf8').trim()) || 0;
      }
      if (Date.now() - lastStamp < YTDLP_AUTO_UPDATE_INTERVAL_MS) return;
      const ytDlpPath = resolveYtDlpBinary();
      if (!ytDlpPath) return;
      try {
        fs.mkdirSync(path.dirname(YTDLP_AUTO_UPDATE_STAMP), { recursive: true });
        fs.writeFileSync(YTDLP_AUTO_UPDATE_STAMP, String(Date.now()), 'utf8');
      } catch (_) {}
      const child = execFile(ytDlpPath, ['-U'], { windowsHide: true, timeout: 60000 }, () => {
        try { clearBinaryCache(); } catch (_) {}
      });
      if (child && typeof child.unref === 'function') child.unref();
    } catch (_) {}
  }, delayMs);
  if (timer && typeof timer.unref === 'function') timer.unref();
}
const { normalizeSearch, tokenizeSearch } = require('../../search-text');
const YT_COOKIES_FILE = path.join(DATA_DIR, 'yt-cookies.txt');
const DEFAULTS_FILE = path.join(__dirname, '../renderer/defaults.json');

const FIREFOX_AUTH_UA = process.platform === 'darwin'
  ? 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.7; rv:136.0) Gecko/20100101 Firefox/136.0'
  : (process.platform === 'linux'
      ? 'Mozilla/5.0 (X11; Linux x86_64; rv:136.0) Gecko/20100101 Firefox/136.0'
      : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:136.0) Gecko/20100101 Firefox/136.0');

const GOOGLE_AUTH_STEALTH_SCRIPT = `
(() => {
  const host = (window.location && window.location.hostname) || '';
  if (!/google\\.|youtube\\.|gstatic\\.|accounts\\./i.test(host) && host !== '') return;
  try {
    const rejectWebAuthn = () => Promise.reject(new DOMException('The operation either timed out or was not allowed.', 'NotSupportedError'));
    try { delete window.PublicKeyCredential; } catch (_) {}
    try {
      Object.defineProperty(window, 'PublicKeyCredential', {
        get: () => undefined,
        set: () => {},
        configurable: true
      });
    } catch (_) {}
    if (navigator.credentials) {
      try {
        Object.defineProperty(navigator, 'credentials', {
          value: {
            get: rejectWebAuthn,
            create: rejectWebAuthn,
            store: rejectWebAuthn,
            preventSilentAccess: () => Promise.resolve()
          },
          configurable: true
        });
      } catch (_) {
        try {
          navigator.credentials.get = rejectWebAuthn;
          navigator.credentials.create = rejectWebAuthn;
        } catch (__) {}
      }
    }
    try { Object.defineProperty(navigator, 'webdriver', { get: () => false, configurable: true }); } catch (_) {}
    try { Object.defineProperty(navigator, 'vendor', { get: () => '', configurable: true }); } catch (_) {}
    try { delete window.chrome; } catch (_) { try { window.chrome = undefined; } catch (__) {} }
  } catch (_) {}
})();
`;

const patchedAuthSessions = new WeakSet();
function patchSessionForGoogleAuth(ses) {
  if (!ses || patchedAuthSessions.has(ses)) return;
  patchedAuthSessions.add(ses);
  try {
    if (ses.webRequest && typeof ses.webRequest.onBeforeSendHeaders === 'function') {
      ses.webRequest.onBeforeSendHeaders(
        { urls: ['*://*.google.com/*', '*://*.youtube.com/*', '*://*.googleapis.com/*', '*://*.gstatic.com/*'] },
        (details, callback) => {
          const reqHeaders = Object.assign({}, details.requestHeaders || {});
          for (const k of Object.keys(reqHeaders)) {
            const lower = k.toLowerCase();
            if (lower.startsWith('sec-ch-ua') || lower === 'x-requested-with' || lower === 'x-browser-channel' || lower === 'x-browser-year' || lower === 'x-browser-validation' || lower === 'x-client-data') {
              delete reqHeaders[k];
            }
          }
          if (details.url && /accounts\.google\.com|youtube\.com\/signin/i.test(details.url)) {
            reqHeaders['User-Agent'] = FIREFOX_AUTH_UA;
          }
          callback({ requestHeaders: reqHeaders });
        }
      );
    }
  } catch (_) {}
}

async function exportSessionCookiesToYtFile(ses) {
  if (!ses || !ses.cookies) return false;
  try {
    const allCookies = await ses.cookies.get({});
    const ytGoogleCookies = (allCookies || []).filter(c => c && c.domain && (c.domain.includes('youtube.com') || c.domain.includes('google.com')));
    const hasAuth = ytGoogleCookies.some(c => c.name === 'SAPISID' || c.name === '__Secure-3PAPISID' || c.name === 'SID' || c.name === '__Secure-1PSID' || c.name === 'LOGIN_INFO');
    if (!hasAuth) return false;

    const lines = ['# Netscape HTTP Cookie File'];
    for (const c of ytGoogleCookies) {
      const dom = c.domain.startsWith('.') ? c.domain : '.' + c.domain;
      const includeSub = dom.startsWith('.') ? 'TRUE' : 'FALSE';
      const cPath = c.path || '/';
      const secure = c.secure ? 'TRUE' : 'FALSE';
      const exp = c.expirationDate ? Math.floor(c.expirationDate) : (Math.floor(Date.now() / 1000) + 31536000);
      lines.push(`${dom}\t${includeSub}\t${cPath}\t${secure}\t${exp}\t${c.name}\t${c.value}`);
      if (dom.includes('google.com') && ['SID', 'HSID', 'SSID', 'APISID', 'SAPISID', '__Secure-1PSID', '__Secure-3PSID', '__Secure-1PAPISID', '__Secure-3PAPISID'].includes(c.name)) {
        lines.push(`.youtube.com\tTRUE\t/\t${secure}\t${exp}\t${c.name}\t${c.value}`);
      }
    }
    const content = lines.join('\n') + '\n';
    if (cookieJarHasYtLogin(content)) {
      fs.writeFileSync(YT_COOKIES_FILE, content, 'utf8');
      ytCookieCache = { mtime: -1, valid: false };
      return true;
    }
  } catch (_) {}
  return false;
}

function attachGoogleAuthStealthToWindow(win) {
  if (!win || win.isDestroyed() || !win.webContents) return;
  const wc = win.webContents;
  if (wc._riffGoogleAuthPatched) return;
  wc._riffGoogleAuthPatched = true;

  try {
    patchSessionForGoogleAuth(wc.session);
  } catch (_) {}

  const applyCdpStealth = async () => {
    if (win.isDestroyed() || wc.isDestroyed()) return;
    try {
      if (!wc.debugger.isAttached()) {
        wc.debugger.attach('1.3');
      }
      await wc.debugger.sendCommand('Page.enable').catch(() => {});
      await wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
        source: GOOGLE_AUTH_STEALTH_SCRIPT
      }).catch(() => {});
      try {
        await wc.debugger.sendCommand('WebAuthn.enable', { enableUI: false });
        await wc.debugger.sendCommand('WebAuthn.addVirtualAuthenticator', {
          options: {
            protocol: 'ctap2',
            transport: 'internal',
            hasResidentKey: false,
            hasUserVerification: false,
            isUserVerified: false,
            automaticPresenceSimulation: false
          }
        });
      } catch (_) {}
    } catch (_) {}
  };

  wc.on('did-start-navigation', (event, navUrl, isInPlace, isMainFrame) => {
    if (!navUrl) return;
    if (/accounts\.google\.com|youtube\.com\/signin|accounts\.youtube\.com/i.test(navUrl)) {
      applyCdpStealth();
      try {
        if (wc.debugger.isAttached()) {
          wc.debugger.sendCommand('Network.enable').catch(() => {});
          wc.debugger.sendCommand('Network.setUserAgentOverride', {
            userAgent: FIREFOX_AUTH_UA,
            acceptLanguage: 'en-US,en;q=0.9,ru;q=0.8',
            platform: process.platform === 'darwin' ? 'MacIntel' : (process.platform === 'linux' ? 'Linux x86_64' : 'Win32')
          }).catch(() => {});
        }
      } catch (_) {}
      try { wc.executeJavaScript(GOOGLE_AUTH_STEALTH_SCRIPT, true).catch(() => {}); } catch (_) {}
    }
  });

  wc.on('dom-ready', () => {
    if (win.isDestroyed() || wc.isDestroyed()) return;
    const curUrl = wc.getURL() || '';
    if (/google\.com|youtube\.com/i.test(curUrl)) {
      try { wc.executeJavaScript(GOOGLE_AUTH_STEALTH_SCRIPT, true).catch(() => {}); } catch (_) {}
      exportSessionCookiesToYtFile(wc.session).catch(() => {});
    }
  });

  wc.on('did-navigate', () => {
    if (win.isDestroyed() || wc.isDestroyed()) return;
    const curUrl = wc.getURL() || '';
    if (/google\.com|youtube\.com/i.test(curUrl)) {
      exportSessionCookiesToYtFile(wc.session).catch(() => {});
    }
  });
}

if (process.versions && process.versions.electron) {
  try {
    const { app, session } = require('electron');
    if (app && app.commandLine) {
      app.commandLine.appendSwitch('disable-blink-features', 'AutomationControlled');
      app.commandLine.appendSwitch('disable-features', 'WebAuthentication,WebAuthn,WebAuthenticationConditionalUI');
    }
    if (app) {
      app.on('browser-window-created', (_, win) => {
        attachGoogleAuthStealthToWindow(win);
      });
      app.whenReady().then(() => {
        if (session && session.defaultSession) {
          patchSessionForGoogleAuth(session.defaultSession);
        }
      }).catch(() => {});
    }
  } catch (_) {}
}

let ytCookieCache = { mtime: -1, valid: false };
function hasYtLoginCookies() {
  try {
    if (!fs.existsSync(YT_COOKIES_FILE)) {
      ytCookieCache = { mtime: -1, valid: false };
      return false;
    }
    const stat = fs.statSync(YT_COOKIES_FILE);
    if (stat.mtimeMs === ytCookieCache.mtime) return ytCookieCache.valid;
    const txt = fs.readFileSync(YT_COOKIES_FILE, 'utf8');
    const valid = cookieJarHasYtLogin(txt);
    ytCookieCache = { mtime: stat.mtimeMs, valid };
    return valid;
  } catch (_) {
    return false;
  }
}

function getYtAuthHeaders(origin = 'https://www.youtube.com') {
  try {
    if (!fs.existsSync(YT_COOKIES_FILE)) return null;
    const raw = fs.readFileSync(YT_COOKIES_FILE, 'utf8');
    const cookiePairs = [];
    let sapisid = '';
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const parts = trimmed.split('\t');
      if (parts.length >= 7) {
        const domain = parts[0];
        const name = parts[5];
        const val = parts[6];
        if (domain.includes('youtube.com')) {
          cookiePairs.push(`${name}=${val}`);
          if (name === 'SAPISID' || (!sapisid && name === '__Secure-3PAPISID')) {
            sapisid = val;
          }
        }
      }
    }
    if (!sapisid || !cookiePairs.length) return null;
    const ts = Math.floor(Date.now() / 1000);
    const hash = crypto.createHash('sha1').update(`${ts} ${sapisid} ${origin}`).digest('hex');
    return {
      'Cookie': cookiePairs.join('; '),
      'Authorization': `SAPISIDHASH ${ts}_${hash}`,
      'Origin': origin,
      'X-Origin': origin,
      'X-Goog-AuthUser': '0'
    };
  } catch (_) {
    return null;
  }
}

const I18N_DIR = path.join(DATA_DIR, 'i18n');
try { fs.mkdirSync(I18N_DIR, { recursive: true }); } catch (_) {}
try {
  const files = fs.readdirSync(I18N_DIR);
  for (const f of files) {
    const p = path.join(I18N_DIR, f);
    const content = fs.readFileSync(p, 'utf8');
    if (content.includes('linux.do')) fs.unlinkSync(p);
  }
} catch (_) {}

const I18N_FIX = {
  ru: {
    'About': 'О приложении',
    'About the artist': 'Об исполнителе',
    'Follow': 'Подписаться',
    'Following': 'Вы подписаны',
    'Word': 'Слово',
    'Line': 'Строка',
    'Default output': 'Устройство по умолчанию',
    'No local tracks in library yet.': 'В библиотеке пока нет локальных треков.',
    'Add files': 'Добавить файлы',
    'Volume': 'Громкость'
  }
};

function i18nValueBroken(key, value) {
  if (typeof value !== 'string') return true;
  const v = value.trim();
  if (!v) return true;
  if (v.indexOf(String.fromCharCode(0xFFFD)) !== -1) return true;
  if (/https?:\/\/|linux\.do/i.test(v)) return true;
  return false;
}
const logger = require('../shared/logger');
const { getSystemAudioOutputInfo } = require('../shared/audio-output');

let serverActiveProxy = '';

function checkProxyAlive(proxyUrl, timeoutMs = 1200) {
  return new Promise((resolve) => {
    if (!proxyUrl) return resolve(false);
    try {
      const u = new URL(proxyUrl.includes('://') ? proxyUrl : ('socks5://' + proxyUrl));
      const port = parseInt(u.port, 10);
      const host = u.hostname || '127.0.0.1';
      if (!port) return resolve(false);
      const sock = net.connect({ host, port, timeout: timeoutMs });
      let done = false;
      const finish = (ok) => { if (done) return; done = true; try { sock.destroy(); } catch (_) {} resolve(ok); };
      sock.on('connect', () => finish(true));
      sock.on('timeout', () => finish(false));
      sock.on('error', () => finish(false));
    } catch (_) {
      resolve(false);
    }
  });
}

const _nativeFetch = typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null;
function riffFetch(...args) {
  if (serverActiveProxy && typeof global.riffSessionFetch === 'function') {
    return global.riffSessionFetch(...args);
  }
  return _nativeFetch ? _nativeFetch(...args) : Promise.reject(new Error('fetch not available'));
}
globalThis.fetch = riffFetch;
const fetch = riffFetch;

function stripYoutubeTopic(artist) {
  if (!artist || typeof artist !== 'string') return artist || '';
  return artist.endsWith(' - Topic') ? artist.slice(0, -8).trim() : artist;
}

function boundMap(map, maxSize = 35) {
  if (!map) return;
  if (map instanceof Map) {
    while (map.size > maxSize) {
      const firstKey = map.keys().next().value;
      map.delete(firstKey);
    }
  } else if (typeof map === 'object') {
    const keys = Object.keys(map);
    if (keys.length > maxSize) {
      for (let i = 0; i < keys.length - maxSize; i++) {
        delete map[keys[i]];
      }
    }
  }
}

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const SAFE_MEDIA_URL = /^https?:\/\//i;

function isSafeMediaUrl(value) {
  return typeof value === 'string' && SAFE_MEDIA_URL.test(value);
}

function ipv4IsPrivate(a, b) {
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function isPrivateIp(address) {
  const kind = net.isIP(address);
  if (kind === 4) {
    const p = address.split('.').map(Number);
    return ipv4IsPrivate(p[0], p[1]);
  }
  if (kind === 6) {
    const h = address.toLowerCase();
    if (h === '::' || h === '::1') return true;
    if (h.startsWith('fe8') || h.startsWith('fe9') || h.startsWith('fea') || h.startsWith('feb')) return true;
    if (h.startsWith('fc') || h.startsWith('fd')) return true;
    const mapped = h.match(/^::ffff:(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (mapped) return ipv4IsPrivate(Number(mapped[1]), Number(mapped[2]));
    return false;
  }
  return true;
}

function normalizeNumericHost(h) {
  if (/^\d+$/.test(h) && h.length < 11) {
    const n = Number(h);
    if (n >= 0 && n <= 0xffffffff) {
      return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
    }
  }
  const hex = h.match(/^0x([0-9a-f]+)$/);
  if (hex) {
    const n = parseInt(hex[1], 16);
    if (n >= 0 && n <= 0xffffffff) {
      return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
    }
  }
  return null;
}

async function isPrivateHost(hostname) {
  let host = (hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true;
  const numeric = normalizeNumericHost(host);
  if (numeric) host = numeric;
  if (net.isIP(host)) return isPrivateIp(host);
  try {
    const addrs = await dns.promises.lookup(host, { all: true });
    if (!addrs.length) return true;
    return addrs.some((a) => isPrivateIp(a.address));
  } catch (e) {
    return true;
  }
}

function streamFileToResponse(stream, res) {
  stream.on('error', () => {
    if (!res.headersSent) {
      try { res.writeHead(500); } catch (e) {}
    }
    try { res.end('Error reading file'); } catch (e) {}
    try { stream.destroy(); } catch (e) {}
  });
  res.on('close', () => { try { stream.destroy(); } catch (e) {} });
  stream.pipe(res);
}

const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;

function parseByteRange(rangeHeader, fileSize) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader).trim());
  if (!match) return null;
  const startRaw = match[1];
  const endRaw = match[2];
  if (startRaw === '' && endRaw === '') return null;
  let start;
  let end;
  if (startRaw === '') {
    const suffix = parseInt(endRaw, 10);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    start = Math.max(0, fileSize - suffix);
    end = fileSize - 1;
  } else {
    start = parseInt(startRaw, 10);
    end = endRaw === '' ? fileSize - 1 : parseInt(endRaw, 10);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= fileSize) return null;
  if (end >= fileSize) end = fileSize - 1;
  return { start, end };
}

if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true });
if (!fs.existsSync(CUSTOM_LYRICS_DIR)) fs.mkdirSync(CUSTOM_LYRICS_DIR, { recursive: true });
if (!fs.existsSync(LYRICS_DIR)) fs.mkdirSync(LYRICS_DIR, { recursive: true });
if (!fs.existsSync(THUMBNAILS_DIR)) fs.mkdirSync(THUMBNAILS_DIR, { recursive: true });
if (!fs.existsSync(LIBRARY_DIR)) fs.mkdirSync(LIBRARY_DIR, { recursive: true });

let trackMetadataIndex = {};
try {
  if (fs.existsSync(METADATA_PATH)) {
    trackMetadataIndex = JSON.parse(fs.readFileSync(METADATA_PATH, 'utf-8'));
  }
} catch (e) {
  trackMetadataIndex = {};
}

function metaKey(artist, title) {
  const a = typeof artist === 'string' ? artist.trim() : '';
  const t = typeof title === 'string' ? title.trim() : '';
  if (!a || !t) return '';
  return a + '\u0000' + t;
}

function matchMeta(a1, t1, a2, t2) {
  const k = metaKey(a1, t1);
  return Boolean(k && k === metaKey(a2, t2));
}

function getMetaCacheId(artist, title) {
  const key = metaKey(artist, title);
  if (!key) return '';
  return 'trk_' + crypto.createHash('sha1').update(key, 'utf8').digest('hex').slice(0, 12);
}

function saveTrackSource(artist, title, sourceData) {
  const key = metaKey(artist, title);
  if (!key || !sourceData) return;
  if (!trackMetadataIndex.__sources || typeof trackMetadataIndex.__sources !== 'object') {
    trackMetadataIndex.__sources = {};
  }
  trackMetadataIndex.__sources[key] = {
    ...(trackMetadataIndex.__sources[key] || {}),
    ...sourceData,
    artist: artist.trim(),
    title: title.trim(),
    updatedAt: Date.now()
  };
  try {
    fs.writeFileSync(METADATA_PATH, JSON.stringify(trackMetadataIndex, null, 2), 'utf-8');
  } catch (_) {}
}

function getSavedTrackSource(artist, title) {
  const key = metaKey(artist, title);
  if (!key) return null;
  if (!trackMetadataIndex.__sources || typeof trackMetadataIndex.__sources !== 'object') return null;
  const direct = trackMetadataIndex.__sources[key];
  if (direct && matchMeta(direct.artist, direct.title, artist, title)) return direct;
  for (const val of Object.values(trackMetadataIndex.__sources)) {
    if (val && matchMeta(val.artist, val.title, artist, title)) return val;
  }
  return null;
}

function deleteSavedTrackSource(artist, title) {
  const key = metaKey(artist, title);
  if (!key || !trackMetadataIndex.__sources) return;
  let changed = false;
  if (trackMetadataIndex.__sources[key]) {
    delete trackMetadataIndex.__sources[key];
    changed = true;
  }
  for (const [k, val] of Object.entries(trackMetadataIndex.__sources)) {
    if (val && matchMeta(val.artist, val.title, artist, title)) {
      delete trackMetadataIndex.__sources[k];
      changed = true;
    }
  }
  if (changed) {
    try {
      fs.writeFileSync(METADATA_PATH, JSON.stringify(trackMetadataIndex, null, 2), 'utf-8');
    } catch (_) {}
  }
}

const AUTO_CACHE_MAX_BYTES = 400 * 1024 * 1024;
const AUTO_CACHE_TARGET_BYTES = 360 * 1024 * 1024;
const ONLINE_LYRICS_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const ONLINE_LYRICS_MAX_FILES = 300;
let _audioLruRunning = false;
let _storageMaintenanceScheduled = false;

function saveTrackMetadata(cleanId, meta) {
  if (!cleanId) return;
  trackMetadataIndex[cleanId] = {
    ...(trackMetadataIndex[cleanId] || {}),
    ...meta,
    lastPlayed: Date.now()
  };
  try {
    const tmpPath = METADATA_PATH + '.tmp';
    fs.writeFileSync(tmpPath, JSON.stringify(trackMetadataIndex, null, 2), 'utf-8');
    fs.renameSync(tmpPath, METADATA_PATH);
  } catch (e) {
    try { fs.writeFileSync(METADATA_PATH, JSON.stringify(trackMetadataIndex, null, 2), 'utf-8'); } catch (_) {}
  }
}

function touchOnlineLyricsAccess(title, artist) {
  if (!title) return;
  try {
    const k = lyricsKey(title, artist || '');
    if (!k) return;
    if (!trackMetadataIndex.__lyricsAccess || typeof trackMetadataIndex.__lyricsAccess !== 'object') {
      trackMetadataIndex.__lyricsAccess = {};
    }
    trackMetadataIndex.__lyricsAccess[k] = Date.now();
    const keys = Object.keys(trackMetadataIndex.__lyricsAccess);
    if (keys.length > 1000) {
      keys.sort((a, b) => (trackMetadataIndex.__lyricsAccess[a] || 0) - (trackMetadataIndex.__lyricsAccess[b] || 0));
      for (let i = 0; i < keys.length - 800; i++) {
        delete trackMetadataIndex.__lyricsAccess[keys[i]];
      }
    }
  } catch (_) {}
}

function touchCachedTrackLastPlayed(trackId, title = '', artist = '') {
  try {
    const cid = cleanTrackId(trackId);
    const mid = getMetaCacheId(artist, title);
    const now = Date.now();
    let changed = false;
    if (cid && trackMetadataIndex[cid] && typeof trackMetadataIndex[cid] === 'object') {
      trackMetadataIndex[cid].lastPlayed = now;
      changed = true;
    }
    if (mid && mid !== cid && trackMetadataIndex[mid] && typeof trackMetadataIndex[mid] === 'object') {
      trackMetadataIndex[mid].lastPlayed = now;
      changed = true;
    }
    if (title) touchOnlineLyricsAccess(title, artist);
    if (changed) {
      try { fs.writeFileSync(METADATA_PATH, JSON.stringify(trackMetadataIndex, null, 2), 'utf-8'); } catch (_) {}
    }
  } catch (_) {}
}

const CACHE_LIMIT_FILE = path.join(DATA_DIR, 'cache-limit.json');
const CACHE_LIMIT_ALLOWED_GB = [0, 1, 5, 10];
let configuredCacheLimitGb = 5;

function readConfiguredCacheLimitGb() {
  try {
    if (fs.existsSync(CACHE_LIMIT_FILE)) {
      const raw = JSON.parse(fs.readFileSync(CACHE_LIMIT_FILE, 'utf-8'));
      const v = Number(raw && raw.limitGb);
      if (CACHE_LIMIT_ALLOWED_GB.includes(v)) {
        configuredCacheLimitGb = v;
      }
    }
  } catch (_) {}
  return configuredCacheLimitGb;
}

function writeConfiguredCacheLimitGb(rawLimitGb) {
  const v = Number(rawLimitGb);
  configuredCacheLimitGb = CACHE_LIMIT_ALLOWED_GB.includes(v) ? v : 5;
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(CACHE_LIMIT_FILE, JSON.stringify({ limitGb: configuredCacheLimitGb }), 'utf-8');
  } catch (_) {}
  return configuredCacheLimitGb;
}

readConfiguredCacheLimitGb();

async function enforceAudioCacheLruCap() {
  if (_audioLruRunning) return;
  _audioLruRunning = true;
  try {
    if (!CACHE_DIR || !fs.existsSync(CACHE_DIR)) return;
    const files = await fs.promises.readdir(CACHE_DIR);
    const audioExtRegex = /\.(opus|webm|m4a|mp3)$/i;
    const now = Date.now();
    const entries = [];
    let totalBytes = 0;
    const keptIds = new Set();

    for (const file of files) {
      const fullPath = path.join(CACHE_DIR, file);
      let stat;
      try { stat = await fs.promises.stat(fullPath); } catch (_) { continue; }
      if (!stat || !stat.isFile()) continue;
      if (file.includes('.temp.')) {
        if (now - stat.mtimeMs > 10 * 60 * 1000) {
          try { await fs.promises.unlink(fullPath); } catch (_) {}
        }
        continue;
      }
      if (!audioExtRegex.test(file)) continue;
      const cleanId = file.replace(audioExtRegex, '');
      const meta = (trackMetadataIndex[cleanId] && typeof trackMetadataIndex[cleanId] === 'object') ? trackMetadataIndex[cleanId] : {};
      const isProtected = cleanId.startsWith('tt_') || meta.platform === 'tiktok' || meta.isOffline === true || meta.pinned === true || meta.isFavorite === true;
      if (isProtected) {
        keptIds.add(cleanId);
        continue;
      }
      const lastUsed = Math.max(Number(meta.lastPlayed) || 0, Number(stat.mtimeMs) || 0);
      totalBytes += stat.size;
      entries.push({ file, fullPath, cleanId, size: stat.size, lastUsed });
      keptIds.add(cleanId);
    }

    let metaDirty = false;
    const limitGb = readConfiguredCacheLimitGb();
    const effectiveMaxBytes = limitGb === 0 ? Infinity : limitGb * 1024 * 1024 * 1024;
    const effectiveTargetBytes = limitGb === 0 ? Infinity : Math.floor(effectiveMaxBytes * 0.9);
    if (Number.isFinite(effectiveMaxBytes) && totalBytes > effectiveMaxBytes) {
      entries.sort((a, b) => a.lastUsed - b.lastUsed);
      for (const item of entries) {
        if (totalBytes <= effectiveTargetBytes) break;
        try {
          await fs.promises.unlink(item.fullPath);
          totalBytes -= item.size;
          keptIds.delete(item.cleanId);
          if (trackMetadataIndex[item.cleanId]) {
            delete trackMetadataIndex[item.cleanId];
            metaDirty = true;
          }
          const thumbPath = path.join(THUMBNAILS_DIR, `${item.cleanId}.jpg`);
          if (fs.existsSync(thumbPath)) {
            try { await fs.promises.unlink(thumbPath); } catch (_) {}
          }
        } catch (_) {}
      }
    }

    try {
      if (THUMBNAILS_DIR && fs.existsSync(THUMBNAILS_DIR)) {
        const thumbFiles = await fs.promises.readdir(THUMBNAILS_DIR);
        if (thumbFiles.length > 250) {
          for (const tf of thumbFiles) {
            if (!tf.endsWith('.jpg')) continue;
            const tid = tf.slice(0, -4);
            if (!keptIds.has(tid)) {
              try { await fs.promises.unlink(path.join(THUMBNAILS_DIR, tf)); } catch (_) {}
            }
          }
        }
      }
    } catch (_) {}

    if (metaDirty) {
      try { fs.writeFileSync(METADATA_PATH, JSON.stringify(trackMetadataIndex, null, 2), 'utf-8'); } catch (_) {}
    }
  } catch (_) {
  } finally {
    _audioLruRunning = false;
  }
}

async function pruneStaleOnlineLyrics() {
  try {
    if (!LYRICS_DIR || !fs.existsSync(LYRICS_DIR)) return;
    if (CUSTOM_LYRICS_DIR && path.resolve(LYRICS_DIR) === path.resolve(CUSTOM_LYRICS_DIR)) return;
    const files = await fs.promises.readdir(LYRICS_DIR);
    if (!files || !files.length) return;
    const now = Date.now();
    const accessMap = (trackMetadataIndex.__lyricsAccess && typeof trackMetadataIndex.__lyricsAccess === 'object')
      ? trackMetadataIndex.__lyricsAccess
      : {};
    const lastPlayedByHash = new Map();
    for (const [k, meta] of Object.entries(trackMetadataIndex)) {
      if (k === '__sources' || k === '__lyricsAccess' || !meta || typeof meta !== 'object') continue;
      if (meta.title && Number(meta.lastPlayed) > 0) {
        const h = lyricsKey(meta.title, meta.artist || '');
        const prev = lastPlayedByHash.get(h) || 0;
        if (Number(meta.lastPlayed) > prev) lastPlayedByHash.set(h, Number(meta.lastPlayed));
      }
    }
    const resolvedLyricsDir = path.resolve(LYRICS_DIR);
    const entries = [];
    let metaDirty = false;
    for (const file of files) {
      if (!file.endsWith('.lrc')) continue;
      if (!/_strict_v2_(?:lrc|genius)\.lrc$/i.test(file)) continue;
      const fullPath = path.resolve(LYRICS_DIR, file);
      if (path.dirname(fullPath) !== resolvedLyricsDir) continue;
      let stat;
      try { stat = await fs.promises.stat(fullPath); } catch (_) { continue; }
      if (!stat || !stat.isFile()) continue;
      const hash = file.slice(0, 16);
      const lastUsed = Math.max(
        Number(accessMap[hash]) || 0,
        lastPlayedByHash.get(hash) || 0,
        Number(stat.mtimeMs) || 0
      );
      if (now - lastUsed > ONLINE_LYRICS_MAX_AGE_MS) {
        try { await fs.promises.unlink(fullPath); } catch (_) {}
        if (accessMap[hash]) {
          delete accessMap[hash];
          metaDirty = true;
        }
      } else {
        entries.push({ file, fullPath, hash, lastUsed });
      }
    }
    if (entries.length > ONLINE_LYRICS_MAX_FILES) {
      entries.sort((a, b) => a.lastUsed - b.lastUsed);
      const excess = entries.length - ONLINE_LYRICS_MAX_FILES;
      for (let i = 0; i < excess; i++) {
        try { await fs.promises.unlink(entries[i].fullPath); } catch (_) {}
        if (accessMap[entries[i].hash]) {
          delete accessMap[entries[i].hash];
          metaDirty = true;
        }
      }
    }
    if (metaDirty) {
      try { fs.writeFileSync(METADATA_PATH, JSON.stringify(trackMetadataIndex, null, 2), 'utf-8'); } catch (_) {}
    }
  } catch (_) {}
}

let libraryIndex = {};
try {
  if (fs.existsSync(LIBRARY_PATH)) {
    libraryIndex = JSON.parse(fs.readFileSync(LIBRARY_PATH, 'utf-8'));
  }
} catch (e) {
  libraryIndex = {};
}

function saveLibraryIndex() {
  try {
    fs.writeFileSync(LIBRARY_PATH, JSON.stringify(libraryIndex, null, 2), 'utf-8');
  } catch (e) {}
}

const searchCache = new Map();
const streamUrlCache = new Map();
const streamCache = streamUrlCache;
const urlCache = streamUrlCache;
const streamInfoInflight = new Map();
const lyricsCache = new Map();
const artistCache = new Map();
const vibeCache = new Map();
const ytArtistCache = new Map();
const scClientCache = new Map();
const downloadingSet = new Set();
const prefetchingSet = new Set();
const downloadInFlight = new Map();

[lyricsCache, searchCache, streamUrlCache, artistCache, scClientCache].forEach(m => {
  const origSet = m.set.bind(m);
  m.set = function(k, v) {
    const res = origSet(k, v);
    boundMap(m, m === streamUrlCache ? 150 : 35);
    return res;
  };
});

[
  [vibeCache, 20],
  [ytArtistCache, 100]
].forEach(([m, limit]) => {
  const origSet = m.set.bind(m);
  m.set = function(k, v) {
    const res = origSet(k, v);
    boundMap(m, limit);
    return res;
  };
});

const cacheMaintenanceTimer = setInterval(() => {
  boundMap(searchCache, 20);
  boundMap(lyricsCache, 30);
  boundMap(vibeCache, 20);
  boundMap(ytArtistCache, 100);
  boundMap(thumbHostFails, 100);
  if (global.gc) { try { global.gc(); } catch (_) {} }
}, 300000);
cacheMaintenanceTimer.unref();

const MAX_CACHE_ENTRIES = 500;
function cacheSet(map, key, value, max = MAX_CACHE_ENTRIES) {
  if (!map.has(key) && map.size >= max) {
    map.delete(map.keys().next().value);
  }
  map.set(key, value);
  boundMap(map, 35);
}

let currentAppState = {};
const sseClients = new Set();
const YT_DLP_CLIENTS = ['visionos,tv_embedded', 'default,android'];
const YT_PLAYER_CLIENTS = ['visionos', 'tv_embedded', 'default', 'android_vr', 'android'];
const YT_EXTRACTOR_ARGS = 'youtube:player_client=' + YT_PLAYER_CLIENTS.join(',');
const ytContentLengthByUrl = new Map();
function rememberYtContentLength(u, len) {
  const n = parseInt(len, 10);
  if (!u || !n) return;
  ytContentLengthByUrl.set(u, n);
  if (ytContentLengthByUrl.size > 300) ytContentLengthByUrl.delete(ytContentLengthByUrl.keys().next().value);
}
let lastGoodYtClient = null;

let _bgYtDlpActive = 0;
const _bgYtDlpQueue = [];
function bgYtDlp(fn) {
  return new Promise((resolve, reject) => {
    const run = () => {
      _bgYtDlpActive++;
      Promise.resolve().then(fn).then(resolve, reject).finally(() => {
        _bgYtDlpActive--;
        if (_bgYtDlpQueue.length > 0) _bgYtDlpQueue.shift()();
      });
    };
    if (_bgYtDlpActive < 1) { run(); } else { _bgYtDlpQueue.push(run); }
  });
}

function broadcastSSE(data) {
  const msg = `data: ${JSON.stringify(data)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(msg);
    } catch (e) {
      sseClients.delete(client);
    }
  }
}

function cleanTrackId(id) {
  return (id || '').replace(/[^a-zA-Z0-9_-]/g, '_');
}

async function findCachedFile(trackId) {
  const cleanId = cleanTrackId(trackId);
  if (!cleanId) return null;
  const extensions = ['.opus', '.webm', '.m4a', '.mp3'];
  for (const ext of extensions) {
    const filePath = path.join(CACHE_DIR, `${cleanId}${ext}`);
    try {
      const stat = await fs.promises.stat(filePath);
      if (stat.size > 16000 || (cleanId.startsWith('tt_') && stat.size > 1000)) {
        const now = new Date();
        try {
          await fs.promises.utimes(filePath, now, now);
        } catch (e) {}
        return filePath;
      }
    } catch (e) {}
  }
  for (const ext of extensions) {
    const filePath = path.join(LIBRARY_DIR, `${cleanId}${ext}`);
    try {
      const stat = await fs.promises.stat(filePath);
      if (stat.size > 1000) {
        return filePath;
      }
    } catch (e) {}
  }
  return null;
}

function findCachedFileByMeta(title, artist) {
  if (!fs.existsSync(METADATA_PATH)) {
    trackMetadataIndex = {};
  }
  if (!metaKey(artist, title)) return null;
  const extensions = ['.opus', '.webm', '.m4a', '.mp3'];
  const metaCacheId = getMetaCacheId(artist, title);
  if (metaCacheId) {
    for (const ext of extensions) {
      const fp = path.join(CACHE_DIR, `${metaCacheId}${ext}`);
      try {
        if (fs.existsSync(fp) && fs.statSync(fp).size > 16000) return fp;
      } catch (_) {}
    }
  }
  const savedSrc = getSavedTrackSource(artist, title);
  if (savedSrc && savedSrc.resolvedId) {
    const cleanSaved = cleanTrackId(savedSrc.resolvedId);
    for (const ext of extensions) {
      const fp = path.join(CACHE_DIR, `${cleanSaved}${ext}`);
      try {
        if (fs.existsSync(fp) && fs.statSync(fp).size > 16000) return fp;
      } catch (_) {}
    }
  }
  for (const [cid, meta] of Object.entries(trackMetadataIndex)) {
    if (cid === '__sources' || !meta) continue;
    if (matchMeta(meta.artist, meta.title, artist, title)) {
      for (const ext of extensions) {
        const fp = path.join(CACHE_DIR, `${cid}${ext}`);
        try {
          if (fs.existsSync(fp) && fs.statSync(fp).size > 16000) return fp;
        } catch (_) {}
      }
    }
  }
  return null;
}

async function pruneDiskCache() {
  try {
    const files = await fs.promises.readdir(CACHE_DIR);
    const now = Date.now();
    for (const file of files) {
      const fullPath = path.join(CACHE_DIR, file);
      try {
        const stat = await fs.promises.stat(fullPath);
        if (file.includes('.temp.')) {
          if (now - stat.mtimeMs > 10 * 60 * 1000) {
            await fs.promises.unlink(fullPath);
          }
          continue;
        }
        if (stat.size < 1000) {
          await fs.promises.unlink(fullPath);
          continue;
        }
      } catch (e) {}
    }
  } catch (e) {
    console.warn('Prune cache error:', e);
  }
}

pruneDiskCache();

function parseDurationSeconds(str) {
  if (!str) return 0;
  const parts = str.split(':').map(Number);
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function isSpamOrUnofficial(title, duration, channelName = '') {
  if (duration && (duration < 90 || duration > 420)) return true;

  const t = (title || '').toLowerCase();
  const c = (channelName || '').toLowerCase();
  const combined = `${t} ${c}`;

  const nonMusicWordPatterns = [
    /\blecture\b/i,
    /\btalk\b/i,
    /\bconversation\b/i,
    /\bin conversation\b/i,
    /\bacademy\b/i,
    /\bmasterclass\b/i,
    /\bdocumentary\b/i,
    /\bbehind the scenes\b/i,
    /\bmaking of\b/i,
    /\bexplained\b/i,
    /\bhistory of\b/i,
    /\bhow to\b/i,
    /\bnews\b/i,
    /\blive stream\b/i,
    /\blivestream\b/i,
    /\bfull concert\b/i,
    /\bfull set\b/i,
    /\blive at\b/i,
    /\bofficial video essay\b/i
  ];
  if (nonMusicWordPatterns.some(pat => pat.test(combined))) return true;

  const nonMusicPatterns = [
    /\bepisode\s*\d+/i,
    /\bseason\s*\d+/i,
    /\bs\d+e\d+\b/i,
    /\bep\s*\.?\s*\d+\b/i,
    /\bseries\b/i,
    /\btrailer\b/i,
    /\bteaser\b/i,
    /\bfull movie\b/i,
    /\bshort film\b/i,
    /\bpodcast\b/i,
    /\bgameplay\b/i,
    /\bwalkthrough\b/i,
    /\bplaythrough\b/i,
    /\breview\b/i,
    /\breaction\b/i,
    /\binterview\b/i,
    /\baudiobook\b/i,
    /\bvlog\b/i,
    /\bunboxing\b/i,
    /\btutorial\b/i,
    /\bparody\b/i
  ];
  if (nonMusicPatterns.some(pat => pat.test(combined))) return true;

  const badKeywords = [
    '1 hour', '2 hours', '10 hours', 'hour loop', 'hours loop',
    'full album', 'discography', 'ost compilation', 'soundtrack compilation',
    'playlist mix', 'dj set', 'type beat', 'slowed + reverb', 'slowed down',
    'sped up', 'bass boosted', 'nightcore', 'reaction to', 'reacting to'
  ];
  if (badKeywords.some(bad => combined.includes(bad))) return true;

  return false;
}

function safeJsonParse(value, fallback) {
  try {
    const parsed = JSON.parse(value);
    return parsed ?? fallback;
  } catch (error) {
    return fallback;
  }
}

function getTitleOnlyKey(title) {
  return tokenizeSearch(String(title || '')).join(' ');
}

function getTrackNormalizedKey(artist, title) {
  let a = String(artist || '').replace(/ё/gi, 'е');
  a = a.replace(/-\s*topic\b/gi, '')
       .replace(/\b(vevo|official|records|topic)\b/gi, '');
  const parts = a.split(/[,;&\/]|\s+(?:feat\.?|ft\.?|with|x|×)\s+/i);
  a = (parts.find(p => p.trim().length > 0) || '').trim().toLowerCase();
  a = a.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  const t = getTitleOnlyKey(String(title || '').replace(/ё/gi, 'е'));
  return `${a}::${t}`;
}

const YTM_CLIENT_VERSION = '1.20250101.01.00';

function getCoreTitleRoot(title) {
  let t = String(title || '').toLowerCase().replace(/ё/gi, 'е');
  t = t.replace(/\s*(feat\.?|ft\.?)\s+[^(\[-]+/gi, ' ');
  t = t.replace(/\([^)]*\)/g, ' ').replace(/\[[^\]]*\]/g, ' ');
  t = t.replace(/\b(slowed|reverb|sped\s+up|speed\s+up|nightcore|remix|edit|version|prod|feat|ft|official|audio|video|lyrics)\b/gi, ' ');
  t = t.replace(/[^\p{L}\p{N}\s]/gu, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

function getNormalizedPrimaryArtist(artist) {
  let a = String(artist || '').replace(/ё/gi, 'е');
  a = a.replace(/-\s*topic\b/gi, '')
       .replace(/\b(vevo|official|records|topic)\b/gi, '');
  const parts = a.split(/[,;&\/]|\s+(?:feat\.?|ft\.?|with|x|×)\s+/i);
  a = (parts.find(p => p.trim().length > 0) || '').trim().toLowerCase();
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

function normalizeTrack(track) {
  if (!track || typeof track !== 'object') return null;
  const title = String(track.title || '').trim();
  const artist = String(track.artist || '').trim();
  const id = String(track.id || track.url || `${artist.toLowerCase()}:${title.toLowerCase()}`).trim();
  if (!id && !title) return null;
  return {
    id,
    title: title || 'untitled',
    artist: artist || 'unknown artist',
    duration: Number(track.duration) || 0,
    thumbnail: track.thumbnail || '',
    url: track.url || '',
    platform: track.platform || 'soundcloud',
    searchQuery: track.searchQuery || ''
  };
}

function normalizeArtistName(name) {
  return String(name || '')
    .replace(/\b(official|vevo|records|topic)\b/gi, '')
    .replace(/[^\p{L}\p{N}\s&-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function trackFingerprint(track) {
  const clean = normalizeTrack(track);
  if (!clean) return '';
  return getTrackNormalizedKey(clean.artist, clean.title);
}

function cleanSearchResults(tracks, query) {
  const seenIds = new Set();
  const seenTracks = new Set();
  const qTokens = tokenizeSearch(String(query || ''));
  const qFoldTokens = foldText(String(query || '')).split(/\s+/).filter(Boolean);
  const scored = [];

  for (let idx = 0; idx < (Array.isArray(tracks) ? tracks.length : 0); idx++) {
    const track = tracks[idx];
    const clean = normalizeTrack(track);
    if (!clean) continue;
    if (
      /\b\d+\s*(?:hours?|hrs?)\b/i.test(clean.title) ||
      /\b(?:playlist|compilation)\s+of\b/i.test(clean.title) ||
      /\btiktok\s+audios?\b/i.test(clean.title) ||
      /\baudios?\b.*\bpart\s+\d+\b/i.test(clean.title) ||
      /\bfull\s+album\s+(?:mix|compilation)\b/i.test(clean.title) ||
      /\b(?:top|best)\s+\d+\s+songs?\b/i.test(clean.title)
    ) {
      continue;
    }

    const idKey = clean.id ? `${clean.platform}:${clean.id}` : '';
    const coreTitle = getCoreTitleRoot(clean.title) || getTitleOnlyKey(clean.title);
    const coreArtist = getNormalizedPrimaryArtist(clean.artist);
    const dedupKey = (coreArtist || coreTitle) ? `${coreArtist}::${coreTitle}` : trackFingerprint(track);

    if (idKey && seenIds.has(idKey)) continue;
    if (dedupKey && seenTracks.has(dedupKey)) continue;

    let relevance = 0;
    if (qTokens.length > 0) {
      const titleToks = new Set(tokenizeSearch(clean.title));
      const artistToks = new Set(tokenizeSearch(clean.artist));
      const allToks = new Set([...titleToks, ...artistToks]);
      const titleFoldToks = new Set(foldText(clean.title).split(/\s+/).filter(Boolean));
      const artistFoldToks = new Set(foldText(clean.artist).split(/\s+/).filter(Boolean));
      const foldAllToks = new Set([...titleFoldToks, ...artistFoldToks]);

      let matchedCount = 0;
      let titleMatchCount = 0;
      let artistMatchCount = 0;
      for (let i = 0; i < qTokens.length; i++) {
        const qt = qTokens[i];
        const ft = qFoldTokens[i] || foldText(qt);
        const inTitle = titleToks.has(qt) || (ft && titleFoldToks.has(ft));
        const inArtist = artistToks.has(qt) || (ft && artistFoldToks.has(ft));
        let prefixMatch = false;
        if (!inTitle && !inArtist && qt.length >= 3) {
          for (const candTok of allToks) {
            if (candTok.startsWith(qt) || (candTok.length >= 3 && qt.startsWith(candTok))) {
              prefixMatch = true;
              break;
            }
          }
        }
        if (inTitle) titleMatchCount++;
        if (inArtist) artistMatchCount++;
        if (inTitle || inArtist || prefixMatch || (ft && foldAllToks.has(ft))) matchedCount++;
      }

      const minRequired = qTokens.length === 1 ? 1 : Math.max(2, Math.ceil(qTokens.length * 0.5));
      if (matchedCount === 0) continue;
      if (qTokens.length >= 2 && matchedCount < minRequired) continue;
      if (qTokens.length >= 2 && artistMatchCount === 0 && matchedCount < qTokens.length && titleMatchCount < qTokens.length) continue;

      relevance = matchedCount * 100 +
        (matchedCount === qTokens.length ? 200 : 0) +
        (artistMatchCount > 0 && titleMatchCount > 0 ? 50 : 0);
    }

    if (idKey) seenIds.add(idKey);
    if (dedupKey) seenTracks.add(dedupKey);
    scored.push({ track, relevance, idx });
  }

  if (qTokens.length > 0) {
    scored.sort((a, b) => (b.relevance - a.relevance) || (a.idx - b.idx));
  }
  return scored.map((x) => x.track);
}

const recentlyRecommendedTrackIds = new Set();
const recentlyRecommendedKeys = new Set();

function normalizeSoundCloudUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return rawUrl;
  try {
    const dec = decodeURIComponent(rawUrl);
    const m = dec.match(/soundcloud:tracks:(\d+)/i);
    if (m && m[1]) return 'https://api.soundcloud.com/tracks/' + m[1];
  } catch (_) {}
  return rawUrl;
}

const GV_UA = {
  VISIONOS: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
  ANDROID_VR: 'com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
  ANDROID_MUSIC: 'com.google.android.apps.youtube.music/7.27.52 (Linux; U; Android 14; en_US; sdk_gphone64_x86_64 Build/UE1A.230829.036) gzip',
  ANDROID_KIDS: 'com.google.android.apps.youtube.kids/9.40.2 (Linux; U; Android 14; en_US; sdk_gphone64_x86_64 Build/UE1A.230829.036) gzip',
  TV: 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.5) AppleWebKit/537.36 (KHTML, like Gecko) 85.0.4183.93/6.5 TV Safari/537.36',
  ANDROID: 'com.google.android.youtube/19.44.38 (Linux; U; Android 14; en_US; sdk_gphone64_x86_64 Build/UE1A.230829.036) gzip',
  ANDROID_TESTSUITE: 'com.google.android.youtube/1.9 (Linux; U; Android 11; en_US) gzip',
  WEB: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  IOS: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
  IOS_PRODUCER: 'com.google.ios.youtubeproducer/0.10 (iPhone16,2; U; CPU iOS 18_6_2 like Mac OS X)'
};

function getUa(parsed) {
  const c = (parsed && parsed.searchParams ? parsed.searchParams.get('c') || '' : '').toUpperCase();
  if (c === 'VISIONOS') return GV_UA.VISIONOS;
  if (c === 'ANDROID_VR') return GV_UA.ANDROID_VR;
  if (c === 'ANDROID_MUSIC') return GV_UA.ANDROID_MUSIC;
  if (c === 'ANDROID_KIDS') return GV_UA.ANDROID_KIDS;
  if (c.startsWith('TVHTML5')) return GV_UA.TV;
  if (c === 'ANDROID_TESTSUITE') return GV_UA.ANDROID_TESTSUITE;
  if (c.startsWith('ANDROID')) return GV_UA.ANDROID;
  if (c === 'IOS_PRODUCER') return GV_UA.IOS_PRODUCER;
  if (c === 'IOS') return GV_UA.IOS;
  if (c === 'WEB' || c === 'WEB_REMIX' || c === 'MWEB') return GV_UA.WEB;
  return GV_UA.VISIONOS;
}
const googleVideoUserAgent = getUa;

const STREAM_COOLDOWN_MS = 3 * 60 * 1000;
const SESSION_REFRESH_COOLDOWN_MS = 30 * 1000;
let ytBotCooldownUntil = 0;
let opusBlockedUntil = 0;
let lastVisitorForceRefreshTs = 0;

function resetStreamCooldowns() {
  ytBotCooldownUntil = 0;
  opusBlockedUntil = 0;
}

function isOpusStreamUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  return /(?:[?&]|%3F|%26)(?:itag(?:=|%3D)(?:249|250|251)|mime(?:=|%3D)audio(?:%2F|\/)webm)/i.test(rawUrl);
}

function linkAbortSignal(parentSignal, timeoutMs) {
  const ctrl = new AbortController();
  let timer = null;
  const onParentAbort = () => ctrl.abort(parentSignal && parentSignal.reason);
  if (parentSignal) {
    if (parentSignal.aborted) {
      ctrl.abort(parentSignal.reason);
    } else {
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
  }
  if (timeoutMs > 0) {
    timer = setTimeout(() => ctrl.abort(new Error('timeout')), timeoutMs);
    if (timer && typeof timer.unref === 'function') timer.unref();
  }
  return {
    signal: ctrl.signal,
    cleanup: () => {
      if (timer) { clearTimeout(timer); timer = null; }
      if (parentSignal) parentSignal.removeEventListener('abort', onParentAbort);
    }
  };
}

function isStrictYtVideoId(id) {
  const s = String(id || '').trim();
  if (!/^[a-zA-Z0-9_-]{11}$/.test(s)) return false;
  if (/^\d{11}$/.test(s)) return false;
  if (/^(cand_|dz_|it_|sp_|ym_|alb_|local_|track_|dz-|it-|gn_|lfm_|mb_|ia_|tt_|vk_|trk_)/i.test(s)) return false;
  return true;
}

function extractYtIdFromAny(urlOrId) {
  const s = String(urlOrId || '').trim();
  if (!s) return '';
  if (isStrictYtVideoId(s)) return s;
  const m = s.match(/(?:v=|youtu\.be\/|\/embed\/|\/v\/)([a-zA-Z0-9_-]{11})/);
  return (m && isStrictYtVideoId(m[1])) ? m[1] : '';
}

function isStreamCacheExpired(cached) {
  if (!cached || !cached.timestamp) return true;
  const rawUrl = cached.data && (cached.data.rawStreamUrl || cached.data.streamUrl);
  if (typeof rawUrl === 'string') {
    if (/(?:[?&]|%3F|%26)c(?:=|%3D)IOS(?:[&%]|$)/i.test(rawUrl)) return true;
    const m = rawUrl.match(/(?:[?&]|%3F|%26)expire(?:=|%3D)(\d+)/i);
    if (m && m[1]) {
      const expSec = parseInt(m[1], 10);
      if (Number.isFinite(expSec) && expSec > 0) {
        return Date.now() >= (expSec - 60) * 1000;
      }
    }
  }
  return (Date.now() - cached.timestamp >= 7200000);
}

function evictStreamCache(rawUrl) {
  for (const [k, v] of streamUrlCache.entries()) {
    if (isStreamCacheExpired(v)) {
      streamUrlCache.delete(k);
      continue;
    }
    if (rawUrl && v && v.data && (v.data.rawStreamUrl === rawUrl || v.data.streamUrl === rawUrl || (typeof v.data.streamUrl === 'string' && v.data.streamUrl.includes(encodeURIComponent(rawUrl))))) {
      streamUrlCache.delete(k);
    }
  }
}

function probeStreamSingleRange(streamUrl, userAgent, rangeSpec, useQueryRange, redirectsLeft = 3, signal = null) {
  return new Promise((resolve) => {
    if (!streamUrl || typeof streamUrl !== 'string') return resolve({ ok: false, status: 0 });
    if (signal && signal.aborted) return resolve({ ok: false, status: 0 });
    let settled = false;
    let activeReq = null;
    const onAbort = () => {
      if (activeReq) { try { activeReq.destroy(); } catch (_) {} }
      done({ ok: false, status: 0 });
    };
    const done = (result) => {
      if (settled) return;
      settled = true;
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve(result);
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    try {
      const parsed = new URL(streamUrl);
      let reqUrl = streamUrl;
      const reqHeaders = {
        'Host': parsed.host,
        'User-Agent': userAgent,
        'Accept': '*/*',
        'Accept-Language': 'en-US,en;q=0.9'
      };
      if (useQueryRange) {
        const uu = new URL(streamUrl);
        uu.searchParams.set('range', rangeSpec);
        reqUrl = uu.toString();
      } else {
        reqHeaders['Range'] = `bytes=${rangeSpec}`;
      }
      if (serverActiveProxy) {
        const link = linkAbortSignal(signal, 2000);
        riffFetch(reqUrl, {
          method: 'GET',
          headers: reqHeaders,
          signal: link.signal
        }).then((r) => done({ ok: r.status === 200 || r.status === 206, status: r.status || 0 }))
          .catch(() => done({ ok: false, status: 0 }))
          .finally(() => link.cleanup());
        return;
      }
      const ipMatch = reqUrl.match(/[?&]ip=([^&]+)/i);
      const ipVal = ipMatch ? decodeURIComponent(ipMatch[1]) : '';
      const isIpv6Stream = ipVal.includes(':');
      const isIpv4Stream = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(ipVal);
      const streamAgent = isIpv6Stream ? keepAliveHttpsAgentV6 : (isIpv4Stream ? keepAliveHttpsAgentV4 : keepAliveHttpsAgent);
      const req = https.request(reqUrl, {
        method: 'GET',
        agent: streamAgent,
        ...(isIpv6Stream ? { family: 6 } : (isIpv4Stream ? { family: 4 } : {})),
        timeout: 2000,
        headers: reqHeaders
      }, (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirectsLeft > 0) {
          res.resume();
          const nextUrl = new URL(res.headers.location, reqUrl).toString();
          return probeStreamSingleRange(nextUrl, userAgent, rangeSpec, useQueryRange, redirectsLeft - 1, signal).then(done);
        }
        const status = res.statusCode || 0;
        res.destroy();
        return done({ ok: status === 200 || status === 206, status });
      });
      activeReq = req;
      req.on('timeout', () => { req.destroy(); done({ ok: false, status: 0 }); });
      req.on('error', () => done({ ok: false, status: 0 }));
      req.end();
    } catch (_) {
      done({ ok: false, status: 0 });
    }
  });
}

async function verifyStreamPlayableStatus(streamUrl, userAgent, redirectsLeft = 3, signal = null) {
  if (!streamUrl || typeof streamUrl !== 'string') return { ok: false, status: 0 };
  if (signal && signal.aborted) return { ok: false, status: 0 };
  if (streamUrl.includes('.m3u8')) return { ok: true, status: 200 };
  try {
    const parsed = new URL(streamUrl);
    const isGv = (parsed.hostname || '').toLowerCase().endsWith('googlevideo.com');
    const cParam = (parsed.searchParams.get('c') || '').toUpperCase();
    if (isGv && cParam === 'IOS') return { ok: false, status: 403 };
    const ua = userAgent || (isGv ? getUa(parsed) : GV_UA.WEB);
    if (isGv) {
      const clen = parseInt(parsed.searchParams.get('clen') || '0', 10) || ytContentLengthByUrl.get(streamUrl) || 0;
      const mid = clen > 131072 ? Math.floor(clen / 2) : 0;
      if (mid > 0) {
        const [rStart, rMid] = await Promise.all([
          probeStreamSingleRange(streamUrl, ua, '0-1023', true, redirectsLeft, signal),
          probeStreamSingleRange(streamUrl, ua, `${mid}-${mid + 1023}`, true, redirectsLeft, signal)
        ]);
        if (rStart.ok && rMid.ok) return { ok: true, status: rMid.status || 200 };
        if (!rStart.ok && !rMid.ok) {
          const [hStart, hMid] = await Promise.all([
            probeStreamSingleRange(streamUrl, ua, '0-1023', false, redirectsLeft, signal),
            probeStreamSingleRange(streamUrl, ua, `${mid}-${mid + 1023}`, false, redirectsLeft, signal)
          ]);
          if (hStart.ok && hMid.ok) return { ok: true, status: hMid.status || 206 };
          return { ok: false, status: hMid.status || rMid.status || hStart.status || rStart.status || 403 };
        }
        return { ok: false, status: rMid.ok ? rStart.status : rMid.status };
      }
      const r0 = await probeStreamSingleRange(streamUrl, ua, '0-1023', true, redirectsLeft, signal);
      if (r0.ok) return r0;
      return probeStreamSingleRange(streamUrl, ua, '0-1023', false, redirectsLeft, signal);
    }
    return probeStreamSingleRange(streamUrl, ua, '0-1023', false, redirectsLeft, signal);
  } catch (_) {
    return { ok: false, status: 0 };
  }
}

function verifyStreamPlayable(streamUrl, userAgent, redirectsLeft = 3, signal = null) {
  return verifyStreamPlayableStatus(streamUrl, userAgent, redirectsLeft, signal).then(r => Boolean(r && r.ok));
}
const verifyGoogleVideoStream = verifyStreamPlayable;

function httpsGetTextKeepAlive(targetUrl, headers = {}, timeoutMs = 4000, redirectsLeft = 2) {
  return new Promise((resolve, reject) => {
    if (serverActiveProxy) {
      return riffFetch(targetUrl, { headers, signal: AbortSignal.timeout(timeoutMs) })
        .then(async (r) => {
          if (!r.ok) throw new Error(`status ${r.status}`);
          return r.text();
        })
        .then(resolve, reject);
    }
    try {
      const req = https.get(targetUrl, { agent: keepAliveHttpsAgent, headers, timeout: timeoutMs }, (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirectsLeft > 0) {
          res.resume();
          const nextUrl = new URL(res.headers.location, targetUrl).toString();
          return httpsGetTextKeepAlive(nextUrl, headers, timeoutMs, redirectsLeft - 1).then(resolve, reject);
        }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          return reject(new Error(`status ${res.statusCode}`));
        }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      });
      req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
      req.on('error', reject);
    } catch (err) {
      reject(err);
    }
  });
}

let cachedYtVisitorData = '';
let cachedYtVisitorTs = 0;
let ytVisitorInflight = null;
async function getYtVisitorData(force = false) {
  const canForce = force && (Date.now() - lastVisitorForceRefreshTs >= SESSION_REFRESH_COOLDOWN_MS);
  if (!canForce && cachedYtVisitorData && (Date.now() - cachedYtVisitorTs < 25 * 60 * 1000)) return cachedYtVisitorData;
  if (force && !canForce && cachedYtVisitorData) return cachedYtVisitorData;
  if (ytVisitorInflight) return ytVisitorInflight;
  if (canForce) lastVisitorForceRefreshTs = Date.now();
  ytVisitorInflight = (async () => {
    try {
      const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
      let randId = '';
      for (let i = 0; i < 11; i++) randId += chars[Math.floor(Math.random() * chars.length)];
      const swTxt = await httpsGetTextKeepAlive('https://www.youtube.com/sw.js_data', {
        'User-Agent': GV_UA.WEB,
        'Accept': '*/*',
        'Accept-Language': 'en-US,en;q=0.9',
        'Referer': 'https://www.youtube.com/sw.js',
        'Cookie': `PREF=tz=Europe.Paris;VISITOR_INFO1_LIVE=${randId};`
      }, 2800);
      if (swTxt && swTxt.startsWith(")]}'")) {
        const parsed = JSON.parse(swTxt.slice(5));
        const devInfo = parsed && parsed[0] && parsed[0][2] && parsed[0][2][0] && parsed[0][2][0][0];
        const vd = String((devInfo && devInfo[13]) || '').trim();
        if (vd && vd.length >= 15) {
          cachedYtVisitorData = vd;
          cachedYtVisitorTs = Date.now();
          return cachedYtVisitorData;
        }
      }
    } catch (_) {}
    const urls = [
      'https://www.youtube.com/watch?bpctr=9999999999&has_verified=1&v=dQw4w9WgXcQ',
      'https://www.youtube.com/'
    ];
    for (const u of urls) {
      try {
        const txt = await httpsGetTextKeepAlive(u, {
          'User-Agent': GV_UA.WEB,
          'Accept-Language': 'en-US,en;q=0.9'
        }, 3500);
        const m = txt.match(/"visitorData"\s*:\s*"([^"]{15,})"/) || txt.match(/"VISITOR_DATA"\s*:\s*"([^"]+)"/);
        if (m && m[1]) {
          cachedYtVisitorData = m[1];
          cachedYtVisitorTs = Date.now();
          return cachedYtVisitorData;
        }
      } catch (_) {}
    }
    return cachedYtVisitorData;
  })().finally(() => { ytVisitorInflight = null; });
  return ytVisitorInflight;
}

const VIS_CLIENT = {
  clientId: '101',
  clientName: 'VISIONOS',
  clientVersion: '1.02',
  deviceMake: 'Apple',
  deviceModel: 'RealityDevice17,1',
  userAgent: GV_UA.VISIONOS,
  osName: 'visionOS',
  osVersion: '26.5.23O471'
};

const VR_CLIENT = {
  clientId: '28',
  clientName: 'ANDROID_VR',
  clientVersion: '1.65.10',
  deviceMake: 'Oculus',
  deviceModel: 'Quest 3',
  androidSdkVersion: 32,
  userAgent: GV_UA.ANDROID_VR,
  osName: 'Android',
  osVersion: '12L'
};

const IOS_PRODUCER_CLIENT = {
  clientId: '92',
  clientName: 'IOS_PRODUCER',
  clientVersion: '0.10',
  deviceMake: 'Apple',
  deviceModel: 'iPhone16,2',
  userAgent: GV_UA.IOS_PRODUCER,
  osName: 'iPhone',
  osVersion: '18.6.2.22G100'
};

const TV_EMB_CLIENT = {
  clientId: '85',
  clientName: 'TVHTML5_SIMPLY_EMBEDDED_PLAYER',
  clientVersion: '2.0',
  userAgent: GV_UA.TV,
  embedded: true
};

async function getVr(videoId, quality = 'medium', signal = null) {
  const vid = extractYtIdFromAny(videoId);
  if (!vid) return null;
  if (signal && signal.aborted) return null;
  const now = Date.now();
  const skipColdVis = now < ytBotCooldownUntil;
  const preferAacOnly = now < opusBlockedUntil;
  let vd = await getYtVisitorData(false);
  if (signal && signal.aborted) return null;

  const extractAudioCandidates = (data) => {
    if (data.playabilityStatus && data.playabilityStatus.status !== 'OK') {
      throw new Error('playability: ' + (data.playabilityStatus.status || 'UNPLAYABLE') + ' ' + (data.playabilityStatus.reason || ''));
    }
    const adaptive = (data.streamingData && data.streamingData.adaptiveFormats) || [];
    const muxed = (data.streamingData && data.streamingData.formats) || [];
    const allFormats = [...adaptive, ...muxed];
    const audioFormats = allFormats.filter(f => f && f.url && !f.signatureCipher && !f.cipher && typeof f.mimeType === 'string' && f.mimeType.startsWith('audio/'));
    if (audioFormats.length > 0) {
      const m4a = audioFormats.filter(f => f.mimeType.includes('mp4') || f.mimeType.includes('m4a'));
      const webm = audioFormats.filter(f => f.mimeType.includes('webm') || f.mimeType.includes('opus'));
      m4a.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
      webm.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
      const allSorted = [...audioFormats].sort((a, b) => quality === 'low' ? ((a.bitrate || 0) - (b.bitrate || 0)) : ((b.bitrate || 0) - (a.bitrate || 0)));
      let ordered;
      if (preferAacOnly && m4a.length > 0) {
        const m4aOrdered = [...m4a].sort((a, b) => quality === 'low' ? ((a.bitrate || 0) - (b.bitrate || 0)) : ((b.bitrate || 0) - (a.bitrate || 0)));
        ordered = [...m4aOrdered, ...webm, ...allSorted];
      } else if (quality === 'low') {
        ordered = [...allSorted, ...m4a];
      } else if (quality === 'high' || quality === 'max') {
        ordered = [...allSorted, ...m4a];
      } else {
        ordered = [...m4a, ...webm, ...allSorted];
      }
      const seen = new Set();
      const out = [];
      for (const f of ordered) {
        if (!f || !f.url || seen.has(f.url)) continue;
        seen.add(f.url);
        if (f.contentLength) rememberYtContentLength(f.url, f.contentLength);
        out.push(f.url);
        if (out.length >= 2) break;
      }
      if (quality === 'low' && !preferAacOnly && m4a.length > 0 && !out.some(u => !isOpusStreamUrl(u))) {
        const fallbackM4a = [...m4a].sort((a, b) => (a.bitrate || 0) - (b.bitrate || 0))[0];
        if (fallbackM4a && fallbackM4a.url && !seen.has(fallbackM4a.url)) {
          if (fallbackM4a.contentLength) rememberYtContentLength(fallbackM4a.url, fallbackM4a.contentLength);
          out.push(fallbackM4a.url);
        }
      }
      if (out.length > 0) return out;
    }
    const itag18 = muxed.find(f => f && f.itag === 18 && f.url && !f.signatureCipher && !f.cipher);
    if (itag18) {
      if (itag18.contentLength) rememberYtContentLength(itag18.url, itag18.contentLength);
      return [itag18.url];
    }
    throw new Error('no audio formats');
  };

  const verifyCandidates = async (candidates, userAgent, clientName) => {
    let lastStatus = 0;
    for (const chosenUrl of candidates) {
      if (signal && signal.aborted) throw new Error('aborted');
      const opusUrl = isOpusStreamUrl(chosenUrl);
      if (opusUrl && Date.now() < opusBlockedUntil) continue;
      const check = await verifyStreamPlayableStatus(chosenUrl, userAgent, 3, signal);
      if (check.ok) return chosenUrl;
      lastStatus = check.status;
      if ((check.status === 403 || check.status === 404) && opusUrl) {
        const wasActive = Date.now() < opusBlockedUntil;
        opusBlockedUntil = Date.now() + STREAM_COOLDOWN_MS;
        if (!wasActive) {
          try { logger.log('warn', `opus 403 cooldown activated (${Math.round(STREAM_COOLDOWN_MS / 1000)}s)`); } catch (_) {}
        }
      }
    }
    throw new Error(`${clientName} ${lastStatus || 403}`);
  };

  const queryClient = async (c, curVd, opts = {}) => {
    if (signal && signal.aborted) throw new Error('aborted');
    const useV6 = Boolean(opts && opts.family === 6);
    const clientPayload = {
      clientName: c.clientName,
      clientVersion: c.clientVersion,
      userAgent: c.userAgent,
      hl: 'en',
      gl: 'US'
    };
    if (curVd && !c.extraHeaders) clientPayload.visitorData = curVd;
    if (c.deviceMake) clientPayload.deviceMake = c.deviceMake;
    if (c.deviceModel) clientPayload.deviceModel = c.deviceModel;
    if (c.androidSdkVersion) clientPayload.androidSdkVersion = c.androidSdkVersion;
    if (c.osName) clientPayload.osName = c.osName;
    if (c.osVersion) clientPayload.osVersion = c.osVersion;

    const ctx = { client: clientPayload };
    if (c.embedded) ctx.thirdParty = { embedUrl: 'https://www.youtube.com/' };

    const bodyPayload = JSON.stringify({
      videoId: vid,
      context: ctx,
      contentCheckOk: true,
      racyCheckOk: true
    });

    const reqHeaders = Object.assign({
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(bodyPayload),
      'User-Agent': c.userAgent,
      'X-Goog-Api-Format-Version': '2'
    }, c.clientId ? {
      'X-YouTube-Client-Name': c.clientId,
      'X-YouTube-Client-Version': c.clientVersion
    } : {}, c.extraHeaders || (curVd ? { 'X-Goog-Visitor-Id': curVd } : {}));

    if (serverActiveProxy) {
      const targetUrl = 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false';
      const link = linkAbortSignal(signal, 2400);
      try {
        const res = await riffFetch(targetUrl, { method: 'POST', headers: reqHeaders, body: bodyPayload, signal: link.signal });
        if (!res.ok) throw new Error('status ' + res.status);
        const data = await res.json();
        const candidates = extractAudioCandidates(data);
        return await verifyCandidates(candidates, c.userAgent, c.clientName);
      } finally {
        link.cleanup();
      }
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      let req = null;
      const onAbort = () => {
        if (req) { try { req.destroy(); } catch (_) {} }
        if (!settled) { settled = true; reject(new Error('aborted')); }
      };
      const doneResolve = (val) => {
        if (settled) return;
        settled = true;
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve(val);
      };
      const doneReject = (err) => {
        if (settled) return;
        settled = true;
        if (signal) signal.removeEventListener('abort', onAbort);
        reject(err);
      };
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      req = https.request({
        hostname: 'www.youtube.com',
        path: '/youtubei/v1/player?prettyPrint=false',
        method: 'POST',
        agent: useV6 ? keepAliveHttpsAgentV6 : keepAliveHttpsAgent,
        ...(useV6 ? { family: 6 } : {}),
        timeout: 2400,
        headers: reqHeaders
      }, (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { raw += chunk; });
        res.on('end', async () => {
          if (res.statusCode !== 200) return doneReject(new Error('status ' + res.statusCode));
          try {
            const data = JSON.parse(raw);
            const candidates = extractAudioCandidates(data);
            const chosenUrl = await verifyCandidates(candidates, c.userAgent, c.clientName);
            doneResolve(chosenUrl);
          } catch (e) {
            doneReject(e);
          }
        });
      });
      req.on('timeout', () => { req.destroy(); doneReject(new Error('timeout')); });
      req.on('error', doneReject);
      req.write(bodyPayload);
      req.end();
    });
  };

  let ageGate = false;
  if (!skipColdVis) {
    try {
      const u = await queryClient(VIS_CLIENT, vd);
      if (u) return u;
    } catch (e) {
      if (signal && signal.aborted) return null;
      const msg = String(e && e.message || '');
      if (/age/i.test(msg)) {
        ageGate = true;
      } else if (/not a bot|LOGIN_REQUIRED/i.test(msg)) {
        ytBotCooldownUntil = Date.now() + STREAM_COOLDOWN_MS;
        try { logger.log('warn', `yt LOGIN_REQUIRED cooldown activated (${Math.round(STREAM_COOLDOWN_MS / 1000)}s)`); } catch (_) {}
        vd = await getYtVisitorData(true);
      } else if (!serverActiveProxy && /playability|UNPLAYABLE|403|status 403|timeout|country|available/i.test(msg)) {
        try {
          const u6 = await queryClient(VIS_CLIENT, vd, { family: 6 });
          if (u6) return u6;
        } catch (_) {}
      }
    }
  }

  const authHeaders = getYtAuthHeaders('https://www.youtube.com');
  if (authHeaders && !(signal && signal.aborted)) {
    try {
      const u = await queryClient({
        clientId: '7',
        clientName: 'TVHTML5',
        clientVersion: '7.20250312.16.00',
        userAgent: GV_UA.TV,
        extraHeaders: authHeaders
      }, '');
      if (u) return u;
    } catch (_) {}
  }

  for (const c of (ageGate ? [TV_EMB_CLIENT, IOS_PRODUCER_CLIENT, VR_CLIENT] : [IOS_PRODUCER_CLIENT, VR_CLIENT, TV_EMB_CLIENT])) {
    if (signal && signal.aborted) return null;
    try {
      const u = await queryClient(c, vd);
      if (u) return u;
    } catch (_) {}
  }
  return null;
}

async function fetchDirectYoutubeStreamServer(videoId, quality = 'medium') {
  return getVr(videoId, quality);
}

function isPlayableScTranscoding(t) {
  if (!t || !t.url || t.snipped === true) return false;
  const proto = String((t.format && t.format.protocol) || '').toLowerCase();
  const mime = String((t.format && t.format.mime_type) || '').toLowerCase();
  if (/encrypted|drm|fairplay/i.test(proto) || /encrypted|drm|fairplay/i.test(mime)) return false;
  return proto === 'progressive' || proto === 'hls';
}

async function resolveScTranscodingServer(trackObj, cid) {
  if (!trackObj || trackObj.policy === 'SNIP' || trackObj.policy === 'BLOCK' || trackObj.snipped === true) return null;
  if (!trackObj.media || !Array.isArray(trackObj.media.transcodings)) return null;
  const list = trackObj.media.transcodings.filter(isPlayableScTranscoding);
  const prog = list.find(t => t.format && t.format.protocol === 'progressive');
  const hls = list.find(t => t.format && t.format.protocol === 'hls');
  const chosen = prog || hls;
  if (!chosen || !chosen.url) return null;
  const sep = chosen.url.includes('?') ? '&' : '?';
  const auth = trackObj.track_authorization ? `&track_authorization=${encodeURIComponent(trackObj.track_authorization)}` : '';
  const res = await fetch(`${chosen.url}${sep}client_id=${cid}${auth}`, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(4000)
  });
  if (!res.ok) return null;
  const j = await res.json();
  const u = (j && j.url) ? j.url : null;
  if (!u || u.includes('/preview/') || u.includes('cf-preview-media') || /cbc-encrypted/i.test(u)) return null;
  return u;
}

let serverScClientId = '7TU25ksePHAUljYcNwlDpH2HcSuW6ILQ';
let serverScClientIdTs = 0;
let scClientIdInflight = null;
scClientCache.set('clientId', serverScClientId);
boundMap(scClientCache, 35);

async function refreshSoundCloudClientId(force = false) {
  if (!force && serverScClientId && serverScClientIdTs > 0 && (Date.now() - serverScClientIdTs < 30 * 60 * 1000)) {
    return serverScClientId;
  }
  if (scClientIdInflight) return scClientIdInflight;
  scClientIdInflight = (async () => {
    try {
      const html = await fetch('https://soundcloud.com', {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36' },
        signal: AbortSignal.timeout(3500)
      }).then(r => r.text());
      const scripts = [...html.matchAll(/src="(https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js)"/g)].map(m => m[1]);
      for (let i = scripts.length - 1; i >= Math.max(0, scripts.length - 8); i--) {
        try {
          const js = await fetch(scripts[i], { signal: AbortSignal.timeout(3500) }).then(r => r.text());
          const m = js.match(/client_id\s*[:=]\s*["']([a-zA-Z0-9]{32})["']/);
          if (m && m[1]) {
            serverScClientId = m[1];
            serverScClientIdTs = Date.now();
            scClientCache.set('clientId', serverScClientId);
            boundMap(scClientCache, 35);
            return serverScClientId;
          }
        } catch (_) {}
      }
    } catch (_) {}
    return serverScClientId;
  })().finally(() => { scClientIdInflight = null; });
  return scClientIdInflight;
}

const refreshServerScClientId = () => refreshSoundCloudClientId(true);

const scStreamMetaByUrl = new Map();
function rememberScStreamMeta(streamUrl, tObj) {
  if (!streamUrl || !tObj) return;
  const rawThumb = tObj.artwork_url || (tObj.user && tObj.user.avatar_url) || '';
  const thumbnail = rawThumb ? rawThumb.replace('-large', '-t500x500') : '';
  scStreamMetaByUrl.set(streamUrl, {
    id: String(tObj.id || ''),
    title: tObj.title || '',
    artist: (tObj.user && (tObj.user.username || tObj.user.name)) || (tObj.publisher_metadata && tObj.publisher_metadata.artist) || '',
    thumbnail: thumbnail || rawThumb,
    url: normalizeSoundCloudUrl(tObj.permalink_url || (tObj.id ? `https://api.soundcloud.com/tracks/${tObj.id}` : '')),
    platform: 'soundcloud'
  });
  boundMap(scStreamMetaByUrl, 100);
}

async function fetchDirectSoundCloudStreamServer(scUrlOrId, queryFallback) {
  let cid = await refreshSoundCloudClientId(false);
  const norm = normalizeSoundCloudUrl(scUrlOrId || '');
  const idMatch = String(norm).match(/(?:tracks\/|^)(\d{6,})/i);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      if (idMatch && idMatch[1]) {
        const r = await fetch(`https://api-v2.soundcloud.com/tracks/${idMatch[1]}?client_id=${cid}`, {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(4000)
        });
        if (r.status === 401 || r.status === 403) { cid = await refreshServerScClientId(); continue; }
        if (r.ok) {
          const tObj = await r.json();
          const u = await resolveScTranscodingServer(tObj, cid);
          if (u && !u.includes('/preview/') && !u.includes('cf-preview-media') && !/cbc-encrypted/i.test(u)) {
            rememberScStreamMeta(u, tObj);
            return u;
          }
        }
      }
      if (norm && /^https?:\/\/(?:www\.|m\.)?soundcloud\.com\/[^/]+\/[^/?#]+/i.test(norm)) {
        const resv = await fetch(`https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(norm)}&client_id=${cid}`, {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(4000)
        });
        if (resv.status === 401 || resv.status === 403) { cid = await refreshServerScClientId(); continue; }
        if (resv.ok) {
          const tObj = await resv.json();
          const u = await resolveScTranscodingServer(tObj, cid);
          if (u && !u.includes('/preview/') && !u.includes('cf-preview-media') && !/cbc-encrypted/i.test(u)) {
            rememberScStreamMeta(u, tObj);
            return u;
          }
        }
      }
      if (queryFallback) {
        const sr = await fetch(`https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(queryFallback)}&limit=5&client_id=${cid}`, {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(4000)
        });
        if (sr.status === 401 || sr.status === 403) { cid = await refreshServerScClientId(); continue; }
        if (sr.ok) {
          const sj = await sr.json();
          const col = (sj && Array.isArray(sj.collection)) ? sj.collection : [];
          const playablePool = col.filter(t => t && t.policy !== 'SNIP' && t.policy !== 'BLOCK' && !t.snipped && (!t.duration || t.duration > 30000) && t.media && Array.isArray(t.media.transcodings) && t.media.transcodings.some(isPlayableScTranscoding));
          for (const pick of playablePool) {
            const u = await resolveScTranscodingServer(pick, cid);
            if (u && !u.includes('/preview/') && !u.includes('cf-preview-media') && !/cbc-encrypted/i.test(u)) {
              rememberScStreamMeta(u, pick);
              return u;
            }
          }
        }
      }
      break;
    } catch (_) {}
  }
  return null;
}

async function searchSoundcloud(query, limit = 14) {
  const cacheKey = `sc:${limit}:${String(query || '').trim().toLowerCase()}`;
  if (searchCache.has(cacheKey)) {
    return searchCache.get(cacheKey);
  }

  const searchPromise = (async () => {
    const args = [
      `scsearch${limit}:${query}`,
      '--dump-single-json',
      '--flat-playlist',
      '--skip-download',
      '--no-warnings',
      '--no-check-certificates'
    ];
    try {
      const raw = await executeYtDlp(args, 18000);
      const data = JSON.parse(raw);
      const entries = (data.entries || []).map((item) => {
        let thumbnail = '';
        if (item.thumbnails && item.thumbnails.length > 0) {
          thumbnail = item.thumbnails[item.thumbnails.length - 1].url;
        } else if (item.thumbnail) {
          thumbnail = item.thumbnail;
        }

        const cleanTitle = (item.title || 'untitled');
        const cleanArtist = (item.uploader || item.channel || item.artist || 'unknown artist');
        const trackUrl = normalizeSoundCloudUrl(item.webpage_url || item.url || '');

        return {
          id: String(item.id || Math.random().toString(36).substring(2)),
          title: cleanTitle,
          artist: cleanArtist,
          duration: item.duration || 0,
          thumbnail: thumbnail,
          url: trackUrl,
          platform: 'soundcloud'
        };
      });

      if (entries.length > 0) {
        searchCache.set(cacheKey, entries);
        setTimeout(() => { searchCache.delete(cacheKey); }, 300000);
      } else if (searchCache.get(cacheKey) === searchPromise) {
        searchCache.delete(cacheKey);
      }
      return entries;
    } catch (err) {
      if (searchCache.get(cacheKey) === searchPromise) {
        searchCache.delete(cacheKey);
      }
      return [];
    }
  })();
  searchCache.set(cacheKey, searchPromise);
  return searchPromise;
}

function buildDiscoveryQueries(profile, seeds = []) {
  const profileArtists = (profile?.topArtists || []).map(a => typeof a === 'string' ? a : a?.name).filter(Boolean);
  const seedArtists = (Array.isArray(seeds) ? seeds : []).map(s => typeof s === 'string' ? s : s?.artist).filter(Boolean);
  const allArtists = Array.from(new Set([...profileArtists, ...seedArtists]));
  const shuffled = [...allArtists].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, 4);
}

function scoreDiscoveryCandidate(track, profile, heardKeys, heardIds, avoid) {
  const normalized = normalizeTrack(track);
  if (!normalized) return null;
  const key = getTrackNormalizedKey(normalized.artist, normalized.title);
  if (!normalized.id) return null;

  if (!/^[a-zA-Z0-9_-]{11}$/.test(normalized.id)) return null;

  if (heardIds && heardIds.has(normalized.id)) return null;
  if (key && heardKeys && heardKeys.has(key)) return null;
  if (heardKeys && (heardKeys instanceof Set || Array.isArray(heardKeys))) {
    for (const hk of heardKeys) {
      const idx = hk.indexOf('::');
      if (idx !== -1) {
        if (isDuplicateOrVariantTrack(normalized, { artist: hk.slice(0, idx), title: hk.slice(idx + 2) })) {
          return null;
        }
      }
    }
  }
  if (recentlyRecommendedTrackIds && recentlyRecommendedTrackIds.has(normalized.id)) return null;
  if (key && recentlyRecommendedKeys && recentlyRecommendedKeys.has(key)) return null;

  const candArtist = normalizeArtistName(normalized.artist);
  if (avoid) {
    if (avoid.ids instanceof Set && avoid.ids.has(normalized.id)) return null;
    if (avoid.keys instanceof Set && key && avoid.keys.has(key)) return null;
    if (avoid.artists instanceof Set && candArtist && avoid.artists.has(candArtist)) return null;
  }

  if (typeof normalized.duration !== 'number' || normalized.duration <= 0 || normalized.duration > 720) return null;
  if (isSpamOrUnofficial(normalized.title, normalized.duration, normalized.artist)) return null;

  if (!normalized.thumbnail) {
    normalized.thumbnail = `https://i.ytimg.com/vi/${normalized.id}/hqdefault.jpg`;
  }
  if (!normalized.thumbnail) return null;

  if (!normalized.url) {
    normalized.url = `https://www.youtube.com/watch?v=${normalized.id}`;
  }

  let score = 1.0;

  const source = track.source || normalized.source;
  if (source === 'ytmix') {
    score += 5.0;
  } else if (source === 'related' || source === 'deezer') {
    score += 3.5;
  } else if (source === 'dzradio') {
    score += 2.0;
  }

  const topArtists = (profile?.topArtists || []).map(a => typeof a === 'string' ? a : a?.name).filter(Boolean);
  if (topArtists.some(a => {
    const na = normalizeArtistName(a);
    if (candArtist && na) return candArtist.includes(na) || na.includes(candArtist);
    return normalized.artist && a && normalized.artist.toLowerCase().includes(String(a).toLowerCase());
  })) {
    score += 4.0;
  }

  const seedArtists = (profile?.seedArtists || []).map(a => typeof a === 'string' ? a : (a?.artist || a?.name)).filter(Boolean);
  if (seedArtists.some(a => {
    const na = normalizeArtistName(a);
    if (candArtist && na) return candArtist.includes(na) || na.includes(candArtist);
    return normalized.artist && a && normalized.artist.toLowerCase().includes(String(a).toLowerCase());
  })) {
    score += 3.0;
  }

  score += Math.random() * 0.15;

  return {
    ...normalized,
    source,
    score
  };
}

async function httpGetJson(url, timeoutMs = 6000, extraHeaders = {}) {
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    let req = null;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(val);
    };
    try {
      const parsed = new URL(url);
      const mod = parsed.protocol === 'http:' ? http : https;
      const headers = Object.assign({ 'User-Agent': 'Riff' }, extraHeaders);
      const agent = parsed.protocol === 'http:' ? keepAliveHttpAgent : keepAliveHttpsAgentV4;
      timer = setTimeout(() => {
        if (req) {
          try { req.destroy(); } catch (_) {}
        }
        finish(null);
      }, timeoutMs);
      req = mod.get(url, { agent, headers, timeout: timeoutMs }, (res) => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          return finish(null);
        }
        let data = '';
        let bytesRead = 0;
        res.on('data', chunk => {
          bytesRead += chunk.length;
          if (bytesRead > 1024 * 1024) {
            res.destroy();
            return finish(null);
          }
          data += chunk;
        });
        res.on('end', () => {
          try {
            finish(JSON.parse(data));
          } catch (_) {
            finish(null);
          }
        });
        res.on('error', () => finish(null));
      });
      req.on('timeout', () => {
        try { req.destroy(); } catch (_) {}
        finish(null);
      });
      req.on('error', () => {
        finish(null);
      });
    } catch (_) {
      finish(null);
    }
  });
}

const dzArtistIdCache = new Map();

async function dzArtistId(name) {
  if (!name || typeof name !== 'string' || !name.trim()) return null;
  const clean = normalizeArtistName(name);
  const cacheKey = clean || name.trim().toLowerCase();
  const cached = dzArtistIdCache.get(cacheKey);
  if (cached && Date.now() < cached.expires) {
    return cached.id;
  }
  if (cached?.promise) {
    return cached.promise;
  }

  const lookupPromise = (async () => {
    try {
      const url = `https://api.deezer.com/search/artist?q=${encodeURIComponent(name.trim())}&limit=5`;
      const data = await httpGetJson(url, 6000);
      const artists = Array.isArray(data?.data) ? data.data : [];
      let match = clean ? artists.find(a => normalizeArtistName(a?.name) === clean) : artists.find(a => String(a?.name || '').toLowerCase().includes(name.trim().toLowerCase()));
      if (!match && artists[0]) {
        const firstNorm = normalizeArtistName(artists[0].name);
        if (clean && firstNorm.includes(clean)) {
          match = artists[0];
        } else if (!clean && String(artists[0].name || '').toLowerCase().includes(name.trim().toLowerCase())) {
          match = artists[0];
        }
      }
      const id = match?.id ? String(match.id) : null;
      dzArtistIdCache.set(cacheKey, { id, expires: Date.now() + 24 * 3600 * 1000 });
      return id;
    } catch (_) {
      if (dzArtistIdCache.get(cacheKey)?.promise === lookupPromise) {
        dzArtistIdCache.delete(cacheKey);
      }
      return null;
    }
  })();
  dzArtistIdCache.set(cacheKey, { promise: lookupPromise, expires: 0 });
  return lookupPromise;
}

async function dzRelatedTracks(artist) {
  try {
    const id = await dzArtistId(artist);
    if (!id) return [];
    const relUrl = `https://api.deezer.com/artist/${encodeURIComponent(id)}/related?limit=25`;
    const relData = await httpGetJson(relUrl, 6000);
    const relatedList = (relData?.data || []).slice().sort(() => Math.random() - 0.5).slice(0, 6);
    if (relatedList.length === 0) return [];

    const tracksNested = await Promise.all(relatedList.map(async (relArtist, relatedIndex) => {
      try {
        if (!relArtist?.id) return [];
        const topUrl = `https://api.deezer.com/artist/${encodeURIComponent(relArtist.id)}/top?limit=15`;
        const topData = await httpGetJson(topUrl, 6000);
        const topTracks = (topData?.data || []).slice().sort(() => Math.random() - 0.5).slice(0, 4);
        const match = 1 - (relatedIndex / 12) * 0.6;
        return topTracks
          .filter(item => !isSpamOrUnofficial(item?.title, item?.duration, item?.artist?.name || relArtist.name))
          .map(item => ({
            artist: item?.artist?.name || relArtist.name || 'unknown artist',
            title: item?.title || 'untitled',
            duration: Number(item?.duration) || 0,
            thumbnail: item?.album?.cover_xl || item?.album?.cover_big || item?.album?.cover_medium || '',
            match,
            source: 'deezer'
          }));
      } catch (_) {
        return [];
      }
    }));
    return tracksNested.flat();
  } catch (_) {
    return [];
  }
}

async function dzRadioTracks(artist) {
  try {
    const id = await dzArtistId(artist);
    if (!id) return [];
    const radUrl = `https://api.deezer.com/artist/${encodeURIComponent(id)}/radio?limit=40`;
    const radData = await httpGetJson(radUrl, 6000);
    const items = (radData?.data || []).slice().sort(() => Math.random() - 0.5).slice(0, 25);
    return items
      .filter(item => !isSpamOrUnofficial(item?.title, item?.duration, item?.artist?.name))
      .map(item => ({
        artist: item?.artist?.name || 'unknown artist',
        title: item?.title || 'untitled',
        duration: Number(item?.duration) || 0,
        thumbnail: item?.album?.cover_xl || item?.album?.cover_big || item?.album?.cover_medium || '',
        match: 0.7,
        source: 'deezer'
      }));
  } catch (_) {
    return [];
  }
}

async function ytmNextRequest(reqBody, timeoutMs = 6000) {
  const body = JSON.stringify(reqBody);
  const headers = {
    'Content-Type': 'application/json',
    'Origin': 'https://music.youtube.com',
    'Referer': 'https://music.youtube.com/',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  };

  if (typeof global.riffSessionFetch === 'function') {
    try {
      const res = await global.riffSessionFetch('https://music.youtube.com/youtubei/v1/next?prettyPrint=false', {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (res && res.ok) return await res.json();
    } catch (_) {}
  }

  return new Promise((resolve) => {
    try {
      const req = https.request({
        hostname: 'music.youtube.com',
        path: '/youtubei/v1/next?prettyPrint=false',
        method: 'POST',
        agent: keepAliveHttpsAgent,
        timeout: timeoutMs,
        headers: {
          ...headers,
          'Content-Length': Buffer.byteLength(body)
        }
      }, (res) => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          return resolve(null);
        }
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { raw += chunk; });
        res.on('end', () => {
          try {
            resolve(JSON.parse(raw));
          } catch (_) {
            resolve(null);
          }
        });
      });
      req.on('timeout', () => { req.destroy(); resolve(null); });
      req.on('error', () => resolve(null));
      req.write(body);
      req.end();
    } catch (_) {
      resolve(null);
    }
  });
}

const ytMixCache = new Map();

async function ytMixTracks(seed) {
  if (!seed || (!seed.artist && !seed.title)) return [];
  const cleanArtist = stripYoutubeTopic(seed.artist || '').trim();
  const cleanTitle = String(seed.title || '').trim();
  if (!cleanArtist && !cleanTitle) return [];
  const cacheKey = `${cleanArtist}::${cleanTitle}`.toLowerCase();
  if (!cacheKey || cacheKey === '::') return [];

  const cached = ytMixCache.get(cacheKey);
  if (cached && Date.now() < cached.expires) {
    return cached.tracks;
  }
  if (cached?.promise) {
    return cached.promise;
  }

  const lookupPromise = (async () => {
    try {
      let vid = extractYtIdFromAny(seed.id);
      if (!vid && (cleanArtist || cleanTitle)) {
        const query = (cleanArtist && cleanTitle) ? `${cleanArtist} - ${cleanTitle}` : (cleanArtist || cleanTitle);
        const resolved = await searchYtmTracks(query, 1).catch(() => []);
        if (resolved && resolved[0] && resolved[0].id) {
          vid = extractYtIdFromAny(resolved[0].id);
        }
      }

      const results = [];

      const nextPromise = vid ? ytmNextRequest({
        context: {
          client: {
            clientName: 'WEB_REMIX',
            clientVersion: typeof YTM_CLIENT_VERSION !== 'undefined' ? YTM_CLIENT_VERSION : '1.20250101.01.00',
            hl: 'en',
            gl: 'US'
          }
        },
        videoId: vid,
        playlistId: 'RDAMVM' + vid,
        isAudioOnly: true
      }, 5000).catch(() => null) : Promise.resolve(null);

      const lfmUrl = 'https://ws.audioscrobbler.com/2.0/?method=track.getsimilar&artist=' + encodeURIComponent(cleanArtist) + '&track=' + encodeURIComponent(cleanTitle) + '&api_key=4cb074e4b8ec4ee9ad3eb37d6f7eb240&format=json&limit=12';
      const lastfmPromise = (cleanArtist && cleanTitle) ? httpGetJson(lfmUrl, 4000).catch(() => null) : Promise.resolve(null);

      const [nextData, lastfmData] = await Promise.all([nextPromise, lastfmPromise]);

      if (nextData) {
        const playlistContents = nextData?.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer?.watchNextTabbedResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.musicQueueRenderer?.content?.playlistPanelRenderer?.contents;
        if (Array.isArray(playlistContents)) {
          playlistContents.forEach((wrap, index) => {
            const p = wrap?.playlistPanelVideoRenderer;
            if (!p || !p.videoId) return;
            if (p.videoId === seed.id || p.videoId === vid) return;
            const title = p.title?.runs?.[0]?.text || '';
            const artist = stripYoutubeTopic(p.longBylineText?.runs?.[0]?.text || p.shortBylineText?.runs?.[0]?.text || '');
            const lengthStr = p.lengthText?.runs?.[0]?.text || '';
            const duration = typeof parseYtmDuration === 'function' ? parseYtmDuration(lengthStr) : 0;
            if (!title) return;
            if (isSpamOrUnofficial(title, duration, artist)) return;
            const thumbs = p.thumbnail?.thumbnails || [];
            let thumbnail = (thumbs.length ? thumbs[thumbs.length - 1].url : `https://i.ytimg.com/vi/${p.videoId}/hqdefault.jpg`) || '';
            thumbnail = thumbnail.replace(/=w\d+-h\d+[^&]*$/, '=w544-h544');
            results.push({
              id: p.videoId,
              title,
              artist: artist || cleanArtist,
              duration,
              thumbnail,
              url: `https://www.youtube.com/watch?v=${p.videoId}`,
              platform: 'youtube',
              isCached: false,
              match: 1 - (index / 40) * 0.4,
              source: 'ytmix',
              playable: true
            });
          });
        }
      }

      if (lastfmData) {
        const lfmRaw = lastfmData?.similartracks?.track;
        const lfmTracks = Array.isArray(lfmRaw) ? lfmRaw : (lfmRaw && typeof lfmRaw === 'object' ? [lfmRaw] : []);
        for (const item of lfmTracks) {
          const title = item.name || item.title;
          const artist = (typeof item.artist === 'string' ? item.artist : item.artist?.name) || '';
          if (!title || !artist) continue;
          const duration = Number(item.duration) || 0;
          if (isSpamOrUnofficial(title, duration, artist)) continue;
          const match = Number(item.match) || 0.7;
          const thumbs = Array.isArray(item.image) ? item.image : [];
          const thumbnail = (thumbs.find(x => x?.size === 'extralarge') || thumbs[thumbs.length - 1])?.['#text'] || '';
          results.push({
            title,
            artist,
            duration,
            thumbnail,
            match,
            source: 'ytmix',
            playable: true
          });
        }
      }

      const dedupedResults = [];
      const seedObj = { artist: cleanArtist, title: cleanTitle };
      for (const t of results) {
        if (isDuplicateOrVariantTrack(t, seedObj)) continue;
        if (dedupedResults.some(existing => isDuplicateOrVariantTrack(t, existing))) continue;
        dedupedResults.push(t);
      }

      ytMixCache.set(cacheKey, { expires: Date.now() + 30 * 60 * 1000, tracks: dedupedResults });
      return dedupedResults;
    } catch (_) {
      ytMixCache.delete(cacheKey);
      return [];
    }
  })();
  ytMixCache.set(cacheKey, { expires: 0, promise: lookupPromise });
  return lookupPromise;
}

async function gatherCandidates(seeds) {
  const seedList = (Array.isArray(seeds) ? seeds : []).slice(0, 4);
  const perSeed = await Promise.all(seedList.map(async (seed) => {
    const weight = Number(seed?.weight) || 1;
    const [ytmix, dzRel, dzRad] = await Promise.all([
      ytMixTracks(seed).catch(() => []),
      dzRelatedTracks(seed?.artist).catch(() => []),
      dzRadioTracks(seed?.artist).catch(() => [])
    ]);
    const list = [];
    (ytmix || []).forEach(t => {
      list.push({ ...t, source: 'ytmix', match: (Number(t.match) || 0.7) * 1.3, seedWeight: weight });
    });
    (dzRel || []).forEach(t => {
      list.push({ ...t, source: 'related', seedWeight: weight });
    });
    (dzRad || []).forEach(t => {
      list.push({ ...t, source: 'dzradio', seedWeight: weight });
    });
    return list;
  }));
  return perSeed.flat();
}

function rankCandidates(cands, profile, heardKeys, avoid, limit = 10) {
  const avoidKeys = avoid?.keys instanceof Set ? avoid.keys : new Set();
  const avoidArtists = avoid?.artists instanceof Set ? avoid.artists : new Set();
  const avoidIds = avoid?.ids instanceof Set ? avoid.ids : new Set();
  const heardKeySet = heardKeys instanceof Set ? heardKeys : new Set();

  const grouped = new Map();
  for (const c of (cands || [])) {
    if (c && (c.platform === 'youtube' || c.source === 'ytmix' || !c.platform)) {
      c.artist = stripYoutubeTopic(c.artist);
    }
    const artist = c.artist || '';
    const title = c.title || '';
    const key = getTrackNormalizedKey(artist, title);
    if (!key) continue;
    if (heardKeySet.has(key)) continue;
    if (c.id && avoidIds.has(c.id)) continue;
    if (recentlyRecommendedKeys && recentlyRecommendedKeys.has(key)) continue;
    if (avoidKeys.has(key)) continue;

    const normArtist = normalizeArtistName(artist);
    if (avoidArtists.has(normArtist)) continue;

    let isHeardDup = false;
    for (const hk of heardKeySet) {
      const idx = hk.indexOf('::');
      if (idx !== -1) {
        if (isDuplicateOrVariantTrack(c, { artist: hk.slice(0, idx), title: hk.slice(idx + 2) })) {
          isHeardDup = true;
          break;
        }
      }
    }
    if (isHeardDup) continue;

    const weight = Number(c.seedWeight) || 1;
    const match = Number(c.match) || 0.5;
    let baseScore = 1.0;
    if (c.source === 'ytmix') {
      baseScore = 8.0;
    } else if (c.source === 'related' || c.source === 'deezer') {
      baseScore = 6.0;
    } else if (c.source === 'dzradio') {
      baseScore = 4.0;
    } else {
      baseScore = 1.0;
    }
    const scoreVal = (baseScore + match) * weight;

    if (!grouped.has(key)) {
      grouped.set(key, {
        key,
        title,
        artist,
        normArtist,
        scoreSum: scoreVal,
        sources: new Set([c.source]),
        bestCand: c
      });
    } else {
      const g = grouped.get(key);
      g.scoreSum += scoreVal;
      g.sources.add(c.source);
      if (c.playable && !g.bestCand.playable) {
        g.bestCand = c;
      }
    }
  }

  const topArtistNames = new Set(
    (profile?.topArtists || [])
      .map(a => typeof a === 'string' ? a : a?.name)
      .filter(Boolean)
      .map(normalizeArtistName)
  );
  const isCyrillicProfile = profile?.dominantScript === 'Cyrillic';

  const scoredList = [];
  for (const entry of grouped.values()) {
    let score = entry.scoreSum;
    const isTop = topArtistNames.has(entry.normArtist) || Array.from(topArtistNames).some(a => entry.normArtist.includes(a) || a.includes(entry.normArtist));
    score += isTop ? 3.0 : 0.0;
    if (isCyrillicProfile && /[\u0400-\u04FF]/.test(entry.title)) {
      score += 0.3;
    }
    score += Math.random() * 0.1;

    scoredList.push({
      ...entry.bestCand,
      key: entry.key,
      normArtist: entry.normArtist,
      isTop,
      rankScore: score
    });
  }

  scoredList.sort((a, b) => b.rankScore - a.rankScore);

  const targetCount = (limit || 10) * 2;
  const artistCounts = {};
  const result = [];

  for (const item of scoredList) {
    const aKey = item.normArtist || item.artist?.toLowerCase() || 'unknown';
    const aCount = artistCounts[aKey] || 0;
    if (aCount >= 2) continue;

    if (result.some(existing => isDuplicateOrVariantTrack(item, existing))) continue;

    artistCounts[aKey] = aCount + 1;
    result.push(item);
    if (result.length >= targetCount) break;
  }

  return result;
}

const resolvedCache = new Map();

async function resolveCandidate(c) {
  if (!c) return null;
  if (c.id && /^[a-zA-Z0-9_-]{11}$/.test(c.id)) {
    return {
      ...c,
      id: c.id,
      duration: Number(c.duration) || 0,
      thumbnail: c.thumbnail || 'https://i.ytimg.com/vi/' + c.id + '/hqdefault.jpg',
      url: 'https://www.youtube.com/watch?v=' + c.id,
      platform: 'youtube',
      source: c.source
    };
  }

  const cacheKey = getTrackNormalizedKey(c.artist, c.title);
  let hit = cacheKey ? resolvedCache.get(cacheKey) : null;
  if (!hit) {
    const hits = await searchYtmTracks(`${c.artist} - ${c.title}`, 5).catch(() => []);
    let bestHit = null;
    let bestScore = -Infinity;
    for (const h of (hits || [])) {
      if (!h || !h.id || !/^[a-zA-Z0-9_-]{11}$/.test(h.id)) continue;
      const score = scoreImportedCandidate(c.title, c.artist, c.duration, h);
      if (score >= 55 && score > bestScore) {
        bestScore = score;
        bestHit = h;
      }
    }
    if (!bestHit) return null;
    hit = bestHit;
    if (cacheKey) {
      resolvedCache.set(cacheKey, hit);
      boundMap(resolvedCache, 200);
    }
  }

  return {
    ...c,
    id: hit.id,
    duration: Number(hit.duration) || Number(c.duration) || 0,
    thumbnail: hit.thumbnail || c.thumbnail || 'https://i.ytimg.com/vi/' + hit.id + '/hqdefault.jpg',
    url: 'https://www.youtube.com/watch?v=' + hit.id,
    platform: 'youtube',
    source: c.source
  };
}

function pickWeightedSeeds(seeds, count = 4) {
  const pool = [...seeds];
  const picked = [];
  while (picked.length < count && pool.length > 0) {
    const totalWeight = pool.reduce((acc, s) => acc + (Number(s.weight) || 1), 0);
    let r = Math.random() * totalWeight;
    let selectedIdx = 0;
    for (let i = 0; i < pool.length; i++) {
      r -= (Number(pool[i].weight) || 1);
      if (r <= 0) {
        selectedIdx = i;
        break;
      }
    }
    picked.push(pool[selectedIdx]);
    pool.splice(selectedIdx, 1);
  }
  return picked;
}

async function recommendVibeTracks(historyTracks, favoriteTracks, platform = 'youtube', limit = 10, clientProfile = null, extra = {}) {
  if (extra?.refresh) {
    vibeCache.clear();
    ytMixCache.clear();
    recentlyRecommendedTrackIds.clear();
    recentlyRecommendedKeys.clear();
  }
  const normalizedHistory = (historyTracks || []).map(normalizeTrack).filter(Boolean);
  const normalizedFavorites = (favoriteTracks || []).map(normalizeTrack).filter(Boolean);
  const totalUserTracks = normalizedFavorites.length + normalizedHistory.length;
  const hasExtraSeeds = Array.isArray(extra?.seeds) && extra.seeds.length > 0;

  const heardIds = new Set();
  const heardKeys = new Set();
  [...normalizedHistory, ...normalizedFavorites].forEach(track => {
    if (track.id) heardIds.add(track.id);
    const key = getTrackNormalizedKey(track.artist, track.title);
    if (key) heardKeys.add(key);
  });

  const artistCounts = {};
  let cyrillicCount = 0;
  const durations = [];

  [...normalizedFavorites, ...normalizedHistory].forEach(t => {
    if (t.artist && t.artist.trim()) {
      const a = normalizeArtistName(t.artist);
      artistCounts[a] = (artistCounts[a] || 0) + 1;
    }
    if (t.title && /[\u0400-\u04FF]/.test(t.title)) cyrillicCount++;
    if (t.duration > 0) durations.push(t.duration);
  });

  const sortedArtists = Object.entries(artistCounts)
    .sort((a, b) => b[1] - a[1])
    .map(e => e[0]);

  const profile = {
    topArtists: (clientProfile?.topArtists && clientProfile.topArtists.length > 0) ? clientProfile.topArtists : sortedArtists.slice(0, 5),
    dominantScript: clientProfile?.dominantScript || (cyrillicCount > (normalizedFavorites.length + normalizedHistory.length) * 0.35 ? 'Cyrillic' : 'Latin'),
    typicalDuration: clientProfile?.avgDuration || (durations.length > 0 ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : 210),
    trackCount: totalUserTracks
  };

  if (totalUserTracks < 1 && !hasExtraSeeds) {
    return {
      profile,
      tracks: []
    };
  }

  let candidateSeeds = [];
  if (hasExtraSeeds) {
    candidateSeeds = extra.seeds.map(s => ({
      artist: s.artist || '',
      title: s.title || '',
      id: s.id || '',
      platform: s.platform || 'youtube',
      weight: Number(s.weight) || 1
    }));
  } else {
    const seedMap = new Map();
    normalizedFavorites.forEach(t => {
      const k = getTrackNormalizedKey(t.artist, t.title);
      if (k && !seedMap.has(k)) {
        seedMap.set(k, { artist: t.artist, title: t.title, id: t.id, platform: t.platform || 'youtube', weight: 3 });
      }
    });
    normalizedHistory.forEach(t => {
      const k = getTrackNormalizedKey(t.artist, t.title);
      if (k && !seedMap.has(k)) {
        seedMap.set(k, { artist: t.artist, title: t.title, id: t.id, platform: t.platform || 'youtube', weight: 1 });
      }
    });
    candidateSeeds = Array.from(seedMap.values()).slice(0, 8);
  }

  const chosenSeeds = pickWeightedSeeds(candidateSeeds, 4);
  profile.seedArtists = chosenSeeds.map(s => s.artist).filter(Boolean);

  const avoidKeys = new Set(Array.isArray(extra?.avoid?.keys) ? extra.avoid.keys : []);
  const avoidArtists = new Set(
    (Array.isArray(extra?.avoid?.artists) ? extra.avoid.artists : [])
      .map(normalizeArtistName)
      .filter(Boolean)
  );
  const rawAvoidIds = Array.isArray(extra?.avoid?.ids)
    ? extra.avoid.ids
    : (Array.isArray(extra?.avoid) ? extra.avoid : (Array.isArray(extra?.ids) ? extra.ids : []));
  const avoidIds = new Set(
    rawAvoidIds.map(id => typeof id === 'string' ? id.trim() : (id?.id ? String(id.id).trim() : '')).filter(Boolean)
  );
  const avoid = { keys: avoidKeys, artists: avoidArtists, ids: avoidIds };
  avoid.keys.length = (extra?.avoid?.keys && typeof extra.avoid.keys.length === 'number') ? extra.avoid.keys.length : avoidKeys.size;
  avoid.artists.length = (extra?.avoid?.artists && typeof extra.avoid.artists.length === 'number') ? extra.avoid.artists.length : avoidArtists.size;
  avoid.ids.length = avoidIds.size;
  const avoidHash = `${avoid.keys.length}:${avoid.artists.length}:${avoid.ids.length}`;

  const sortedSeedKeys = chosenSeeds.map(s => getTrackNormalizedKey(s.artist, s.title) || s.id).sort().join('|');
  const cacheKey = sortedSeedKeys ? `${sortedSeedKeys}#avoid:${avoidHash}` : '';
  if (!extra?.refresh && cacheKey && vibeCache.has(cacheKey)) {
    const cached = vibeCache.get(cacheKey);
    if (cached && Date.now() < cached.expires) {
      const filtered = (cached.tracks || []).filter(t => {
        const k = getTrackNormalizedKey(t.artist, t.title);
        return !recentlyRecommendedTrackIds.has(t.id) && (!k || !recentlyRecommendedKeys.has(k));
      });
      if (filtered.length >= limit) {
        return { profile, tracks: filtered.slice(0, limit) };
      }
    }
  }

  let finalTracks = [];
  try {
    const cands = await gatherCandidates(chosenSeeds);
    (cands || []).forEach(c => {
      if (c && (c.platform === 'youtube' || c.source === 'ytmix' || !c.platform)) {
        c.artist = stripYoutubeTopic(c.artist);
      }
    });
    const ranked = rankCandidates(cands, profile, heardKeys, avoid, limit);
    let rIdx = 0;
    const resolveWorker = async () => {
      while (rIdx < ranked.length && finalTracks.length < limit) {
        const c = ranked[rIdx++];
        if (!c) break;
        try {
          const track = await resolveCandidate(c);
          if (track) {
            const scored = scoreDiscoveryCandidate(track, profile, heardKeys, heardIds, avoid);
            if (scored) {
              const k = getTrackNormalizedKey(scored.artist, scored.title);
              const a = normalizeArtistName(scored.artist);
              const aCount = finalTracks.filter(t => normalizeArtistName(t.artist) === a).length;
              if (aCount < 2 && k && !finalTracks.some(t => getTrackNormalizedKey(t.artist, t.title) === k || isDuplicateOrVariantTrack(t, scored))) {
                if (finalTracks.length < limit) {
                  finalTracks.push(scored);
                }
              }
            }
          }
        } catch (_) {}
      }
    };
    const concurrency = Math.min(4, ranked.length);
    if (concurrency > 0) {
      await Promise.all(Array.from({ length: concurrency }, () => resolveWorker()));
    }
  } catch (_) {}

  if (finalTracks.length < limit) {
    const queries = buildDiscoveryQueries(profile, chosenSeeds);
    if (queries.length > 0) {
      const rawAllowedArtists = [
        ...(profile?.topArtists || []).map(a => typeof a === 'string' ? a : a?.name),
        ...(profile?.seedArtists || []).map(a => typeof a === 'string' ? a : (a?.artist || a?.name)),
        ...chosenSeeds.map(s => s.artist)
      ].filter(Boolean);

      const resultsArr = await Promise.all(queries.slice(0, 4).map(q => searchYtmTracks(q, 16)));
      const fallbackMap = new Map();
      for (const results of resultsArr) {
        if (Array.isArray(results)) {
          for (const track of results) {
            if (!track || !track.duration || track.duration <= 0) continue;
            const candArtist = normalizeArtistName(track.artist);
            const matchesArtist = rawAllowedArtists.some(a => {
              const na = normalizeArtistName(a);
              if (candArtist && na) return candArtist === na || candArtist.includes(na) || na.includes(candArtist);
              return track.artist && a && (track.artist.toLowerCase().includes(String(a).toLowerCase()) || String(a).toLowerCase().includes(track.artist.toLowerCase()));
            });
            if (!matchesArtist) continue;
            const scored = scoreDiscoveryCandidate(track, profile, heardKeys, heardIds, avoid);
            if (scored) {
              const k = getTrackNormalizedKey(scored.artist, scored.title);
              if (k && !finalTracks.some(t => getTrackNormalizedKey(t.artist, t.title) === k)) {
                if (!fallbackMap.has(k) || fallbackMap.get(k).score < scored.score) {
                  fallbackMap.set(k, scored);
                }
              }
            }
          }
        }
      }
      const rankedFallback = Array.from(fallbackMap.values()).sort((a, b) => b.score - a.score);
      const artistTrackCount = {};
      for (const t of rankedFallback) {
        if (finalTracks.length >= limit) break;
        const a = normalizeArtistName(t.artist);
        const curCount = finalTracks.filter(ft => normalizeArtistName(ft.artist) === a).length;
        if (curCount < 2 && (artistTrackCount[a] || 0) < 2) {
          artistTrackCount[a] = (artistTrackCount[a] || 0) + 1;
          const k = getTrackNormalizedKey(t.artist, t.title);
          if (k && !finalTracks.some(ft => getTrackNormalizedKey(ft.artist, ft.title) === k || isDuplicateOrVariantTrack(ft, t))) {
            finalTracks.push(t);
          }
        }
      }
    }
  }

  if (finalTracks.length === 0 && candidateSeeds.length === 0 && (!profile.topArtists || profile.topArtists.length === 0)) {
    const genericQueries = ['Top Hits 2026', 'Trending Music', 'Pop Hits'];
    const genericResults = await Promise.all(genericQueries.slice(0, 2).map(q => searchYtmTracks(q, 16)));
    const genericMap = new Map();
    for (const results of genericResults) {
      if (Array.isArray(results)) {
        for (const track of results) {
          if (!track || !track.duration || track.duration <= 0) continue;
          const scored = scoreDiscoveryCandidate(track, profile, heardKeys, heardIds, avoid);
          if (scored) {
            const k = getTrackNormalizedKey(scored.artist, scored.title);
            if (k && !finalTracks.some(t => getTrackNormalizedKey(t.artist, t.title) === k)) {
              if (!genericMap.has(k) || genericMap.get(k).score < scored.score) {
                genericMap.set(k, scored);
              }
            }
          }
        }
      }
    }
    const rankedGeneric = Array.from(genericMap.values()).sort((a, b) => b.score - a.score);
    for (const t of rankedGeneric) {
      if (finalTracks.length >= limit) break;
      const a = normalizeArtistName(t.artist);
      const curCount = finalTracks.filter(ft => normalizeArtistName(ft.artist) === a).length;
      if (curCount < 2) {
        const k = getTrackNormalizedKey(t.artist, t.title);
        if (k && !finalTracks.some(ft => getTrackNormalizedKey(ft.artist, ft.title) === k || isDuplicateOrVariantTrack(ft, t))) {
          finalTracks.push(t);
        }
      }
    }
  }

  const seenFinalTracks = [];
  finalTracks = finalTracks.filter(track => {
    if (!track) return false;
    const k = getTrackNormalizedKey(track.artist, track.title);
    if (!k) return false;
    if (seenFinalTracks.some(ft => getTrackNormalizedKey(ft.artist, ft.title) === k || isDuplicateOrVariantTrack(ft, track))) return false;
    const a = normalizeArtistName(track.artist);
    const aCount = seenFinalTracks.filter(ft => normalizeArtistName(ft.artist) === a).length;
    if (aCount >= 2) return false;
    seenFinalTracks.push(track);
    return true;
  }).slice(0, limit);

  finalTracks.forEach(track => {
    recentlyRecommendedTrackIds.add(track.id);
    const nKey = getTrackNormalizedKey(track.artist, track.title);
    if (nKey) recentlyRecommendedKeys.add(nKey);
    if (recentlyRecommendedTrackIds.size > 100) {
      const first = recentlyRecommendedTrackIds.values().next().value;
      recentlyRecommendedTrackIds.delete(first);
    }
    if (recentlyRecommendedKeys.size > 100) {
      const firstK = recentlyRecommendedKeys.values().next().value;
      recentlyRecommendedKeys.delete(firstK);
    }
  });

  if (cacheKey && finalTracks.length > 0) {
    vibeCache.set(cacheKey, {
      expires: Date.now() + 20 * 60 * 1000,
      tracks: finalTracks
    });
  }

  return {
    profile,
    tracks: finalTracks
  };
}

function isTextExplicit(text) {
  if (!text) return false;
  return /\bexplicit\b|\[e\]|\(e\)|\[explicit\]|\(explicit\)|\b18\+\b|\[18\+\]|\(18\+\)|\b\+18\b|\[\+18\]|\(\+18\)|\buncensored\b|\[uncensored\]|\(uncensored\)|\bdirty\b|\[dirty\]|\(dirty\)|без\s+цензуры|нецензурн|\bмат\b/i.test(text) || (typeof isLyricsExplicit === 'function' && isLyricsExplicit(text));
}

function directYoutubeSearch(query, isMusic = false, limit = 40) {
  const filterSpam = !!isMusic;
  return new Promise((resolve) => {
    const bodyPayload = JSON.stringify({
      context: { client: { clientName: 'WEB', clientVersion: '2.20250101.00.00', hl: 'en', gl: 'US' } },
      query
    });

    const req = https.request({
      hostname: 'www.youtube.com',
      path: '/youtubei/v1/search?prettyPrint=false',
      method: 'POST',
      agent: keepAliveHttpsAgent,
      timeout: 8000,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(bodyPayload),
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    }, (res) => {
      let raw = '';
      const dec = new StringDecoder('utf8');
      res.on('data', chunk => { raw += dec.write(chunk); });
      res.on('end', async () => {
        try {
          const json = JSON.parse(raw);
          const contents = json.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents ||
                           json.contents?.sectionListRenderer?.contents || [];
          const tracks = [];

          searchLoop:
          for (const section of contents) {
            const items = section.itemSectionRenderer?.contents || [];
            for (const item of items) {
              if (tracks.length >= limit) break searchLoop;
              const v = item.videoRenderer;
              if (v && v.videoId) {
                const vidId = v.videoId;
                const title = (v.title?.runs?.[0]?.text || 'untitled');
                const ownerName = v.ownerText?.runs?.[0]?.text || v.longBylineText?.runs?.[0]?.text || v.shortBylineText?.runs?.[0]?.text || '';
                if (!item.uploader && !item.channel && !item.artist && ownerName) {
                  item.artist = ownerName;
                }
                const artist = stripYoutubeTopic(item.uploader || item.channel || item.artist || 'Unknown Artist');
                const durStr = v.lengthText?.simpleText || '0:00';
                const durSec = parseDurationSeconds(durStr);
                const thumbs = v.thumbnail?.thumbnails || [];
                const thumbnail = thumbs.length > 0 ? thumbs[thumbs.length - 1].url : '';

                if (filterSpam && isSpamOrUnofficial(title, durSec, artist)) {
                  continue;
                }

                const isCached = await findCachedFile(vidId);
                const isExplicit = Boolean(
                  (v.badges && v.badges.some(b => {
                    const mb = b.metadataBadgeRenderer;
                    return mb && (/explicit|18\+/i.test(mb.label || '') || /explicit/i.test(mb.style || '') || /explicit/i.test(mb.accessibilityData?.label || ''));
                  })) || isTextExplicit(title)
                );

                tracks.push({
                  id: vidId,
                  title: title,
                  artist: artist,
                  duration: durSec,
                  thumbnail: thumbnail,
                  url: `https://www.youtube.com/watch?v=${vidId}`,
                  platform: 'youtube',
                  isCached: !!isCached,
                  isExplicit: isExplicit
                });
              }
            }
          }
          resolve(tracks);
        } catch (e) {
          resolve([]);
        }
      });
    });

    req.on('error', () => resolve([]));
    req.on('timeout', () => { req.destroy(); resolve([]); });
    req.write(bodyPayload);
    req.end();
  });
}

const _cachedYtDlpPathEnv = (() => {
  const home = os.homedir();
  const extra = ['/usr/bin', '/usr/local/bin', path.join(home, '.local/bin'), path.join(home, '.deno/bin'), '/opt/homebrew/bin'];
  const cur = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const d of extra) if (!cur.includes(d)) cur.push(d);
  return cur.join(path.delimiter);
})();

function executeYtDlp(args, timeoutMs = 15000, opts = {}) {
  return new Promise((resolve, reject) => {
    const cleanEnv = Object.assign({}, process.env, { PATH: _cachedYtDlpPathEnv });
    let finalArgs = Array.isArray(args) ? [...args] : [];
    const prependFlags = [];
    let cookieJarPath = null;
    const cleanupCookieJar = () => {
      if (!cookieJarPath) return;
      const p = cookieJarPath;
      cookieJarPath = null;
      try { fs.unlinkSync(p); } catch (_) {}
    };
    if (!finalArgs.includes('--geo-bypass')) prependFlags.push('--geo-bypass');
    if (!opts.noCookies && hasYtLoginCookies() && !finalArgs.includes('--cookies')) {
      try {
        cookieJarPath = path.join(DATA_DIR, `.yt-cookies-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.tmp`);
        fs.copyFileSync(YT_COOKIES_FILE, cookieJarPath);
        prependFlags.push('--cookies', cookieJarPath);
      } catch (_) {
        prependFlags.push('--cookies', YT_COOKIES_FILE);
      }
    }
    if (prependFlags.length > 0) {
      finalArgs.unshift(...prependFlags);
    }
    const hasProxy = finalArgs.some(a => typeof a === 'string' && (a === '--proxy' || a.startsWith('--proxy=')));
    if (!hasProxy) {
      if (serverActiveProxy && typeof serverActiveProxy === 'string' && serverActiveProxy.trim()) {
        finalArgs.unshift('--proxy', serverActiveProxy.trim());
      } else {
        delete cleanEnv.HTTP_PROXY;
        delete cleanEnv.HTTPS_PROXY;
        delete cleanEnv.ALL_PROXY;
        delete cleanEnv.http_proxy;
        delete cleanEnv.https_proxy;
        delete cleanEnv.all_proxy;
      }
    }
    let cmd;
    try {
      cmd = ytDlpCommand(finalArgs);
    } catch (cmdErr) {
      cleanupCookieJar();
      return reject(cmdErr);
    }
    const YTDLP_PATH = cmd.bin;
    const proc = trackChildProcess(spawn(YTDLP_PATH, cmd.args, { windowsHide: true, env: cleanEnv }));
    if (opts && typeof opts.onChild === 'function') {
      try { opts.onChild(proc); } catch (_) {}
    }
    let stdout = '';
    let stderr = '';
    const outDecoder = new StringDecoder('utf8');
    const errDecoder = new StringDecoder('utf8');
    let timer = null;
    let settled = false;

    const cleanupProc = () => {
      if (timer) { clearTimeout(timer); timer = null; }
      cleanupCookieJar();
      if (opts && opts.signal && onAbort) {
        try { opts.signal.removeEventListener('abort', onAbort); } catch (_) {}
      }
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      try { proc.kill('SIGKILL'); } catch (_) {}
      try { proc.stdout && proc.stdout.destroy(); } catch (_) {}
      try { proc.stderr && proc.stderr.destroy(); } catch (_) {}
      cleanupProc();
      reject(new Error('yt-dlp aborted'));
    };

    if (opts && opts.signal) {
      if (opts.signal.aborted) {
        onAbort();
        return;
      }
      opts.signal.addEventListener('abort', onAbort, { once: true });
    }

    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { proc.kill('SIGKILL'); } catch (e) {}
        try { proc.stdout && proc.stdout.destroy(); } catch (_) {}
        try { proc.stderr && proc.stderr.destroy(); } catch (_) {}
        cleanupProc();
        reject(new Error(`yt-dlp timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    }

    proc.stdout.on('data', (d) => { stdout += outDecoder.write(d); });
    proc.stderr.on('data', (d) => { stderr += errDecoder.write(d); });

    proc.on('close', (code) => {
      cleanupProc();
      if (settled) return;
      settled = true;
      if (code === 0) {
        resolve(stdout);
      } else {
        const firstArgs = (args || []).slice(0, 3).join(' ');
        const errSnippet = String(stderr || `code ${code}`).slice(0, 300);
        const isWarn = !stderr || /not available|unavailable|private video|timed out/i.test(errSnippet);
        if (!opts.quiet) {
          try { logger.log(isWarn ? 'warn' : 'error', `yt-dlp failed: ${firstArgs} - ${errSnippet}`); } catch (_) {}
        }
        reject(new Error(stderr || `yt-dlp exited with code ${code}`));
      }
    });

    proc.on('error', (err) => {
      cleanupProc();
      if (settled) return;
      settled = true;
      const firstArgs = (args || []).slice(0, 3).join(' ');
      const errSnippet = String(err && err.message ? err.message : err).slice(0, 300);
      try { logger.log('error', `yt-dlp spawn error: ${firstArgs} - ${errSnippet}`); } catch (_) {}
      if (err && err.code === 'ENOENT' && !opts.retried) {
        clearBinaryCache();
        try {
          resolveBinary('yt-dlp');
        } catch (_) {}
        return executeYtDlp(args, timeoutMs, Object.assign({}, opts, { retried: true })).then(resolve, reject);
      }
      reject(err);
    });
  });
}

const thumbHostFails = new Map();
{
  const origSet = thumbHostFails.set.bind(thumbHostFails);
  thumbHostFails.set = function(k, v) {
    const res = origSet(k, v);
    boundMap(thumbHostFails, 100);
    return res;
  };
}

async function lookupCoverArt(artist, title) {
  const key = crypto.createHash('sha1').update(`${artist}\u0000${title}`.toLowerCase()).digest('hex').slice(0, 16);
  const dest = path.join(THUMBNAILS_DIR, `cover-${key}.jpg`);
  if (fs.existsSync(dest)) return dest;
  try {
    const res = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(`${artist} ${title}`)}&entity=song&limit=5`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const data = await res.json();
    const item = (data.results || [])[0];
    if (!item || !item.artworkUrl100) return null;
    const art = await fetch(item.artworkUrl100.replace('100x100', '600x600'), { signal: AbortSignal.timeout(8000) });
    if (!art.ok) return null;
    const buf = Buffer.from(await art.arrayBuffer());
    if (buf.length < 500) return null;
    await fs.promises.writeFile(dest, buf);
    return dest;
  } catch (e) {
    return null;
  }
}

async function fetchTrackCoverUrl(artist, title) {
  if (!artist && !title) return '';
  const term = `${artist || ''} ${title || ''}`.trim();
  try {
    const res = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=1`, { signal: AbortSignal.timeout(6000) });
    if (res.ok) {
      const data = await res.json();
      const item = data?.results?.[0];
      if (item?.artworkUrl100) {
        return item.artworkUrl100.replace('100x100', '600x600');
      }
    }
  } catch (_) {}
  try {
    const dzRes = await fetch(`https://api.deezer.com/search?q=${encodeURIComponent(term)}&limit=1`, { signal: AbortSignal.timeout(6000) });
    if (dzRes.ok) {
      const dzData = await dzRes.json();
      const dzItem = dzData?.data?.[0];
      const c = dzItem?.album?.cover_xl || dzItem?.album?.cover_big || dzItem?.album?.cover_medium;
      if (c) return c;
    }
  } catch (_) {}
  return '';
}

const creditsCache = new Map();

async function fetchTrackCredits(artist, title) {
  const normArtist = (artist || '').trim();
  const normTitle = (title || '').trim();
  const cacheKey = `${normArtist.toLowerCase()}___${normTitle.toLowerCase()}`;
  if (creditsCache.has(cacheKey)) {
    return creditsCache.get(cacheKey);
  }

  let writers = [];
  let composers = [];
  let producers = [];
  let performers = normArtist ? [normArtist] : [];
  let releaseDate = '';
  let album = null;

  const primArtist = normArtist.split(/[,;&\/]|feat\.?|ft\.?/i)[0].trim();
  const normTargetTitle = cleanTitleForMatching(normTitle);

  const matchArtist = (cand) => {
    const na = normalizeArtistName(cand);
    const target = normalizeArtistName(primArtist) || normalizeArtistName(normArtist);
    if (!na || !target) return false;
    return na === target || na.includes(target) || target.includes(na);
  };

  const q = `${normArtist} ${normTitle}`.trim();
  if (q) {
    let dzTrack = null;
    let matchedItunes = null;

    try {
      const itunesQuery = encodeURIComponent(`${primArtist || normArtist} ${normTitle}`.trim());
      const dzPromise = httpGetJson(`https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=10`, 6000).catch(() => null);
      const itunesPromise = httpGetJson(`https://itunes.apple.com/search?term=${itunesQuery}&entity=song&limit=10`, 6000).catch(() => null);

      const [dzSearch, itunesData] = await Promise.all([dzPromise, itunesPromise]);

      const dzItems = Array.isArray(dzSearch?.data) ? dzSearch.data : [];
      const dzMatched = dzItems.find(item => {
        const itemTitle = cleanTitleForMatching(item.title_short || item.title);
        return Boolean(normTargetTitle && itemTitle === normTargetTitle && matchArtist(item.artist?.name));
      });

      const dzId = dzMatched?.id;
      if (dzId) {
        dzTrack = await httpGetJson(`https://api.deezer.com/track/${dzId}`, 6000).catch(() => null);
        if (dzTrack) {
          if (dzTrack.release_date) releaseDate = dzTrack.release_date;
          if (Array.isArray(dzTrack.contributors)) {
            for (const c of dzTrack.contributors) {
              const name = (c.name || '').trim();
              const role = (c.role || '').toLowerCase();
              if (!name) continue;
              if (role.includes('composer')) {
                if (!composers.includes(name)) composers.push(name);
              } else if (role.includes('lyricist') || role.includes('author') || role.includes('writer')) {
                if (!writers.includes(name)) writers.push(name);
              } else if (role.includes('producer')) {
                if (!producers.includes(name)) producers.push(name);
              } else if (role.includes('main') || role.includes('artist')) {
                if (!performers.includes(name)) performers.push(name);
              }
            }
          }
        }
      }

      const itunesItems = Array.isArray(itunesData?.results) ? itunesData.results : [];
      const itunesMatches = itunesItems.filter(item => {
        const itemTitle = cleanTitleForMatching(item.trackName);
        return Boolean(normTargetTitle && itemTitle === normTargetTitle && matchArtist(item.artistName));
      });

      if (itunesMatches.length > 0) {
        matchedItunes = itunesMatches.find(item => {
          const collName = String(item.collectionName || '');
          const notSingle = !/\s*-\s*Single$/i.test(collName);
          const multiTrack = Number(item.trackCount) >= 2;
          return notSingle || multiTrack;
        }) || itunesMatches[0];
      }

      if (!releaseDate && matchedItunes?.releaseDate) {
        releaseDate = matchedItunes.releaseDate;
      }

      if ((matchedItunes && (matchedItunes.collectionId || matchedItunes.collectionName)) || (dzTrack?.album && (dzTrack.album.id || dzTrack.album.title))) {
        const albumTitle = String(matchedItunes?.collectionName || dzTrack?.album?.title || '').replace(/\s*-\s*Single$/i, '').trim();
        if (albumTitle) {
          album = {
            id: String(matchedItunes?.collectionId || dzTrack?.album?.id || ''),
            title: albumTitle,
            artist: primArtist || normArtist,
            cover: upgradeArtworkUrl(matchedItunes?.artworkUrl100 || dzTrack?.album?.cover_medium || ''),
            year: (matchedItunes?.releaseDate || dzTrack?.release_date || '').slice(0, 4)
          };
        }
      }
    } catch (_) {}

    if (!writers.length && !producers.length) {
      try {
        const gData = await httpGetJson(`https://genius.com/api/search/song?q=${encodeURIComponent(q)}`, 6000);
        const hits = gData?.response?.sections?.[0]?.hits || gData?.response?.hits;
        const songId = hits?.[0]?.result?.id;
        if (songId) {
          const songData = await httpGetJson(`https://genius.com/api/songs/${songId}`, 6000);
          const song = songData?.response?.song;
          if (song) {
            if (!releaseDate && song.release_date) {
              releaseDate = song.release_date;
            }
            if (!writers.length && Array.isArray(song.writer_artists)) {
              writers = song.writer_artists.map(x => (x.name || '').trim()).filter(Boolean);
            }
            if (!producers.length && Array.isArray(song.producer_artists)) {
              producers = song.producer_artists.map(x => (x.name || '').trim()).filter(Boolean);
            }
          }
        }
      } catch (_) {}
    }
  }

  const result = {
    writers: [...new Set(writers)],
    composers: [...new Set(composers)],
    producers: [...new Set(producers)],
    performers: performers.length ? [...new Set(performers)] : (normArtist ? [normArtist] : []),
    releaseDate: releaseDate || '',
    album: album || null
  };

  if (creditsCache.size > 500) {
    const first = creditsCache.keys().next().value;
    creditsCache.delete(first);
  }
  creditsCache.set(cacheKey, result);
  return result;
}

async function imageContentType(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50) return 'image/png';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.length > 6 && buf.toString('ascii', 0, 3) === 'GIF') return 'image/gif';
  return 'image/jpeg';
}

async function cacheThumbnailToDisk(cleanId, thumbnailUrl) {
  if (!cleanId || !thumbnailUrl || !thumbnailUrl.startsWith('http')) return null;
  const destPath = path.join(THUMBNAILS_DIR, `${cleanId}.jpg`);
  if (fs.existsSync(destPath)) return destPath;
  try {
    const res = await fetch(thumbnailUrl);
    if (!res.ok) return null;
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length > 500) {
      await fs.promises.writeFile(destPath, buffer);
      return destPath;
    }
  } catch (e) {}
  return null;
}

let activeStreamInfoCount = 0;
let _bgCacheActive = 0;
const _bgCacheQueue = [];
const _bgCachePendingKeys = new Set();

function enqueueBgCacheTask(dedupeKey, fn) {
  const key = String(dedupeKey || '');
  if (key && _bgCachePendingKeys.has(key)) return;
  if (key) _bgCachePendingKeys.add(key);
  const runNext = () => {
    if (_bgCacheActive >= 2 || _bgCacheQueue.length === 0) return;
    if (activeStreamInfoCount > 0 && _bgCacheActive >= 1) {
      const t = setTimeout(runNext, 250);
      if (t && typeof t.unref === 'function') t.unref();
      return;
    }
    const item = _bgCacheQueue.shift();
    if (!item) return;
    _bgCacheActive++;
    Promise.resolve()
      .then(() => {
        if (activeStreamInfoCount > 0) {
          return new Promise((r) => setTimeout(r, 350)).then(item.fn);
        }
        return item.fn();
      })
      .catch(() => {})
      .finally(() => {
        _bgCacheActive = Math.max(0, _bgCacheActive - 1);
        if (item.key) _bgCachePendingKeys.delete(item.key);
        runNext();
      });
  };
  _bgCacheQueue.push({ key, fn });
  runNext();
}

function fetchGoogleVideoChunkBuffer(urlStr, ua, pos, end, useQuery, redirectsLeft = 3, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    let u = urlStr;
    const headers = { 'User-Agent': ua, 'Accept': '*/*', 'Accept-Language': 'en-US,en;q=0.9' };
    if (useQuery) {
      const uu = new URL(urlStr);
      uu.searchParams.set('range', `${pos}-${end}`);
      u = uu.toString();
    } else {
      headers['Range'] = `bytes=${pos}-${end}`;
    }
    const isIpv6 = /ip=[^&]*(?:%3A|:)/i.test(u);
    const isIpv4 = !isIpv6 && /ip=\d+\.\d+\.\d+\.\d+/i.test(u);
    const agent = isIpv6 ? keepAliveHttpsAgentV6 : (isIpv4 ? keepAliveHttpsAgentV4 : keepAliveHttpsAgent);
    const req = https.request(u, {
      method: 'GET',
      ...(isIpv6 ? { family: 6 } : (isIpv4 ? { family: 4 } : {})),
      agent,
      headers,
      timeout: timeoutMs
    }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirectsLeft > 0) {
        res.resume();
        const nextUrl = new URL(res.headers.location, u).toString();
        return fetchGoogleVideoChunkBuffer(nextUrl, ua, pos, end, useQuery, redirectsLeft - 1, timeoutMs).then(resolve, reject);
      }
      if (res.statusCode !== 200 && res.statusCode !== 206) {
        res.resume();
        return reject(new Error('HTTP ' + res.statusCode));
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ buf: Buffer.concat(chunks), contentRange: res.headers['content-range'] || '', contentLength: res.headers['content-length'] || '' }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('chunk timeout')));
    req.on('error', reject);
    req.end();
  });
}

async function downloadGoogleVideoToBuffer(rawStreamUrl, ua) {
  const parsed = new URL(rawStreamUrl);
  let total = parseInt(parsed.searchParams.get('clen') || '0', 10) || ytContentLengthByUrl.get(rawStreamUrl) || 0;
  const CHUNK = 1024 * 1024;
  let useQuery = true;
  if (!total) {
    let probe;
    try {
      probe = await fetchGoogleVideoChunkBuffer(rawStreamUrl, ua, 0, 1023, true);
    } catch (_) {
      useQuery = false;
      probe = await fetchGoogleVideoChunkBuffer(rawStreamUrl, ua, 0, 1023, false);
    }
    const cr = /\/(\d+)\s*$/.exec(probe.contentRange || '');
    if (cr) total = parseInt(cr[1], 10);
  }
  if (!total || total > 64 * 1024 * 1024) {
    const out = [];
    let pos = 0;
    while (pos < 48 * 1024 * 1024) {
      const end = pos + CHUNK - 1;
      let res;
      try {
        res = await fetchGoogleVideoChunkBuffer(rawStreamUrl, ua, pos, end, useQuery);
      } catch (e) {
        if (pos === 0 && useQuery) {
          useQuery = false;
          res = await fetchGoogleVideoChunkBuffer(rawStreamUrl, ua, pos, end, false);
        } else {
          throw e;
        }
      }
      if (!res.buf.length) break;
      out.push(res.buf);
      pos += res.buf.length;
      if (res.buf.length < CHUNK) break;
    }
    return Buffer.concat(out);
  }
  const ranges = [];
  for (let start = 0; start < total; start += CHUNK) {
    ranges.push([start, Math.min(total - 1, start + CHUNK - 1)]);
  }
  const results = new Array(ranges.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < ranges.length) {
      const idx = cursor++;
      const [s, e] = ranges[idx];
      let got;
      try {
        got = await fetchGoogleVideoChunkBuffer(rawStreamUrl, ua, s, e, useQuery);
      } catch (_) {
        got = await fetchGoogleVideoChunkBuffer(rawStreamUrl, ua, s, e, !useQuery);
      }
      results[idx] = got.buf;
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, ranges.length) }, worker));
  return Buffer.concat(results);
}

async function cacheResolvedStreamToDisk(rawStreamUrl, primaryCleanId, secondaryCleanId, platform, meta = {}) {
  const metaCacheId = getMetaCacheId(meta.artist, meta.title);
  const ids = Array.from(new Set([cleanTrackId(primaryCleanId), cleanTrackId(secondaryCleanId), metaCacheId].filter(Boolean)));
  if (!ids.length || !rawStreamUrl) return;
  const mainId = ids[0];
  for (const cid of ids) {
    if (downloadingSet.has(cid)) return;
    const existing = await findCachedFile(cid);
    if (existing) {
      if (meta.isFavorite || meta.pinned) {
        const existingId = path.basename(existing, path.extname(existing));
        saveTrackMetadata(existingId, { isFavorite: true, pinned: true });
      }
      return;
    }
  }
  downloadingSet.add(mainId);

  const isHls = rawStreamUrl.includes('.m3u8');
  const ext = isHls ? '.m4a'
            : ((rawStreamUrl.includes('mime=audio%2Fwebm') || rawStreamUrl.includes('mime=audio/webm')) ? '.webm'
            : (rawStreamUrl.includes('.mp3') ? '.mp3' : '.m4a'));
  const tempPath = path.join(CACHE_DIR, `${mainId}.temp${ext}`);
  const finalPath = path.join(CACHE_DIR, `${mainId}${ext}`);

  if (meta.thumbnail) {
    cacheThumbnailToDisk(mainId, meta.thumbnail).catch(() => {});
  }

  try {
    if (isHls) {
      const ffmpegBin = resolveBinary('ffmpeg');
      if (!ffmpegBin) throw new Error('ffmpeg unavailable for HLS cache');
      await new Promise((resolve, reject) => {
        const proc = trackChildProcess(spawn(ffmpegBin, ['-y', '-i', rawStreamUrl, '-vn', '-c:a', 'aac', '-b:a', '192k', tempPath], { windowsHide: true }));
        const timer = setTimeout(() => { try { proc.kill('SIGKILL'); } catch (_) {} reject(new Error('ffmpeg hls timeout')); }, 120000);
        proc.on('close', code => {
          clearTimeout(timer);
          if (code === 0) resolve();
          else reject(new Error('ffmpeg exit ' + code));
        });
        proc.on('error', err => { clearTimeout(timer); reject(err); });
      });
      const stat = await fs.promises.stat(tempPath);
      if (stat.size > 16000) {
        await fs.promises.rename(tempPath, finalPath);
        saveTrackMetadata(mainId, {
          id: mainId,
          resolvedId: cleanTrackId(secondaryCleanId) || mainId,
          title: meta.title || '',
          artist: meta.artist || '',
          duration: meta.duration || 0,
          thumbnail: meta.thumbnail || '',
          platform: platform || 'soundcloud',
          sourceMeta: meta.sourceMeta || null,
          isAutoCache: true,
          isFavorite: Boolean(meta.isFavorite),
          pinned: Boolean(meta.pinned || meta.isFavorite),
          fileSize: stat.size
        });
        enforceAudioCacheLruCap().catch(() => {});
      } else {
        try { await fs.promises.unlink(tempPath); } catch (_) {}
      }
      return;
    }

    let parsed;
    try { parsed = new URL(rawStreamUrl); } catch (_) { downloadingSet.delete(mainId); return; }
    let buf;
    if (parsed.hostname.endsWith('googlevideo.com')) {
      buf = await downloadGoogleVideoToBuffer(rawStreamUrl, googleVideoUserAgent(parsed));
    } else {
      const headers = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' };
      const resp = await fetch(rawStreamUrl, { headers, signal: AbortSignal.timeout(45000) });
      if (!resp.ok || !resp.body) throw new Error('HTTP ' + resp.status);
      buf = Buffer.from(await resp.arrayBuffer());
    }
    if (buf && buf.length > 16000) {
      await fs.promises.writeFile(tempPath, buf);
      await fs.promises.rename(tempPath, finalPath);
      saveTrackMetadata(mainId, {
        id: mainId,
        resolvedId: cleanTrackId(secondaryCleanId) || mainId,
        title: meta.title || '',
        artist: meta.artist || '',
        duration: meta.duration || 0,
        thumbnail: meta.thumbnail || '',
        platform: platform || 'ytmusic',
        sourceMeta: meta.sourceMeta || null,
        isAutoCache: true,
        isFavorite: Boolean(meta.isFavorite),
        pinned: Boolean(meta.pinned || meta.isFavorite),
        fileSize: buf.length
      });
      enforceAudioCacheLruCap().catch(() => {});
    }
  } catch (_) {
    try { if (fs.existsSync(tempPath)) await fs.promises.unlink(tempPath); } catch (_) {}
    downloadingSet.delete(mainId);
    const ytVid = [secondaryCleanId, primaryCleanId].find(x => /^[a-zA-Z0-9_-]{11}$/.test(String(x || '').trim()));
    if (ytVid) {
      downloadTrackToDisk('https://www.youtube.com/watch?v=' + ytVid, primaryCleanId || ytVid, platform, meta).catch(() => {});
    }
  } finally {
    downloadingSet.delete(mainId);
  }
}

async function downloadTrackToDisk(trackUrl, trackId, platform, meta = {}) {
  const cleanId = cleanTrackId(trackId);
  if (downloadingSet.has(cleanId) || await findCachedFile(cleanId)) return;
  downloadingSet.add(cleanId);

  const tempBase = path.join(CACHE_DIR, `${cleanId}.temp`);

  const args = [
    '--no-config',
    '--no-playlist',
    '--no-check-certificates',
    '--no-warnings',
    '-x',
    '--audio-format', 'best',
    '-o', `${tempBase}.%(ext)s`
  ];

  if (platform === 'youtube') {
    args.push('--extractor-args', YT_EXTRACTOR_ARGS);
  }

  args.push(trackUrl);

  if (meta.thumbnail) {
    cacheThumbnailToDisk(cleanId, meta.thumbnail).catch(() => {});
  }

  let cmd;
  try { cmd = ytDlpCommand(args); } catch (e) { downloadingSet.delete(cleanId); try { logger.error('Download command error: ' + (meta.title || trackId), e); } catch (_) {} return; }

  bgYtDlp(() => new Promise((done) => {
    const proc = trackChildProcess(spawn(cmd.bin, cmd.args, { windowsHide: true }));
    let downloadTimer = null;
    if (DOWNLOAD_TIMEOUT_MS > 0) {
      downloadTimer = setTimeout(() => {
        try { proc.kill('SIGKILL'); } catch (e) {}
      }, DOWNLOAD_TIMEOUT_MS);
    }
    let downloadStderr = '';
    if (proc.stdout) proc.stdout.resume();
    if (proc.stderr) proc.stderr.on('data', (d) => { downloadStderr += d.toString(); });
    proc.on('close', async (code) => {
      if (downloadTimer) clearTimeout(downloadTimer);
      downloadingSet.delete(cleanId);
      if (code !== 0 && downloadStderr) console.error('download failed:', downloadStderr.slice(0, 500));
      if (code === 0) {
        try {
          const files = await fs.promises.readdir(CACHE_DIR);
          const tempFile = files.map(f => path.join(CACHE_DIR, f)).find(f => f.startsWith(tempBase + '.') && !f.endsWith('.part'));
          if (tempFile) {
            const stat = await fs.promises.stat(tempFile);
            if (stat.size > 60000) {
              const ext = path.extname(tempFile);
              const outputPath = path.join(CACHE_DIR, `${cleanId}${ext}`);
              await fs.promises.rename(tempFile, outputPath);
              const isProtectedDl = cleanId.startsWith('tt_') || platform === 'tiktok';
              saveTrackMetadata(cleanId, {
                id: trackId,
                title: meta.title || '',
                artist: meta.artist || '',
                duration: meta.duration || 0,
                thumbnail: meta.thumbnail || '',
                platform: platform || 'youtube',
                isAutoCache: !isProtectedDl,
                fileSize: stat.size
              });
              if (!isProtectedDl) {
                enforceAudioCacheLruCap().catch(() => {});
              }
            } else {
              try { await fs.promises.unlink(tempFile); } catch (e) {}
            }
          }
        } catch (e) {}
      } else {
        try { logger.error('Download failure: ' + (meta.title || trackId) + ' (exit code ' + code + ')'); } catch (_) {}
        try {
          const files = await fs.promises.readdir(CACHE_DIR);
          for (const f of files) {
            if (f.startsWith(`${cleanId}.temp`)) {
              try { await fs.promises.unlink(path.join(CACHE_DIR, f)); } catch (e) {}
            }
          }
        } catch (e) {}
      }
      done();
    });
    proc.on('error', (err) => {
      if (downloadTimer) clearTimeout(downloadTimer);
      downloadingSet.delete(cleanId);
      try { logger.error('Download spawn error: ' + (meta.title || trackId), err); } catch (_) {}
      done();
    });
  })).catch(() => { downloadingSet.delete(cleanId); });
}

async function prefetchTrack(trackUrl, trackId, platform) {
  trackUrl = normalizeSoundCloudUrl(trackUrl);
  let cleanId = cleanTrackId(trackId);
  if (!cleanId && trackUrl && trackUrl.includes('v=')) {
    cleanId = cleanTrackId(trackUrl.split('v=')[1].split('&')[0]);
  }
  const quality = 'medium';
  const cacheKey = (cleanId || trackUrl).toLowerCase() + '_' + quality;
  if (!cacheKey || prefetchingSet.size > 2) return;
  if (streamUrlCache.has(cacheKey) || prefetchingSet.has(cacheKey) || streamInfoInflight.has(cacheKey)) return;
  prefetchingSet.add(cacheKey);
  let resolveInflight;
  const inflightPromise = new Promise(resolve => { resolveInflight = resolve; });
  const inflightEntry = {
    promise: inflightPromise,
    addWaiter: () => {},
    removeWaiter: () => {}
  };
  streamInfoInflight.set(cacheKey, inflightEntry);
  let streamUrl = null;
  try {
    if (platform === 'soundcloud' || (trackUrl && trackUrl.includes('soundcloud.com'))) {
      streamUrl = await fetchDirectSoundCloudStreamServer(trackUrl || cleanId, '');
    } else if (cleanId && extractYtIdFromAny(cleanId)) {
      streamUrl = await fetchDirectYoutubeStreamServer(cleanId, quality);
    }
    if (streamUrl) {
      const portVal = typeof ACTIVE_PORT !== 'undefined' ? ACTIVE_PORT : PORT;
      const isHls = streamUrl.includes('.m3u8');
      const proxied = 'http://127.0.0.1:' + portVal + '/api/audio-proxy?url=' + encodeURIComponent(streamUrl);
      const scMeta = scStreamMetaByUrl.get(streamUrl) || null;
      const prefId = (scMeta && scMeta.id) || extractYtIdFromAny(cleanId) || cleanId || '';
      const data = {
        success: true,
        isLocal: false,
        streamUrl: isHls ? streamUrl : proxied,
        rawStreamUrl: streamUrl,
        proxyUrl: proxied,
        isHls: isHls
      };
      if (prefId) data.resolvedId = prefId;
      if (scMeta) data.sourceMeta = scMeta;
      cacheSet(streamUrlCache, cacheKey, { timestamp: Date.now(), data });
      if (cleanId) cacheSet(streamUrlCache, cleanId.toLowerCase() + '_' + quality, { timestamp: Date.now(), data });
    }
  } catch (_) {
  } finally {
    resolveInflight(streamUrl || null);
    if (streamInfoInflight.get(cacheKey) === inflightEntry) {
      streamInfoInflight.delete(cacheKey);
    }
    prefetchingSet.delete(cacheKey);
  }
}

const YTM_SONGS_PARAMS = 'EgWKAQIIAWoMEA4QChADEAQQCRAF';
let ytmFailUntil = 0;
let ytmFailCount = 0;

const ytmSearchInflight = new Map();

function ytmSearchRequest(query, params = YTM_SONGS_PARAMS, attempt = 0, timeoutMs = 10000, maxRetries = 1) {
  const dedupeKey = `${params || ''}\u0000${query}`;
  if (attempt === 0 && ytmSearchInflight.has(dedupeKey)) {
    return ytmSearchInflight.get(dedupeKey);
  }
  const reqPromise = ytmSearchRequestInner(query, params, attempt, timeoutMs, maxRetries);
  if (attempt === 0) {
    ytmSearchInflight.set(dedupeKey, reqPromise);
    reqPromise.finally(() => {
      if (ytmSearchInflight.get(dedupeKey) === reqPromise) {
        ytmSearchInflight.delete(dedupeKey);
      }
    });
  }
  return reqPromise;
}

async function ytmSearchRequestInner(query, params = YTM_SONGS_PARAMS, attempt = 0, timeoutMs = 10000, maxRetries = 1) {
  const reqBody = {
    context: { client: { clientName: 'WEB_REMIX', clientVersion: YTM_CLIENT_VERSION, hl: 'en', gl: 'US' } },
    query
  };
  if (params) reqBody.params = params;
  const body = JSON.stringify(reqBody);
  const isTransient = (err) => /ECONNRESET|socket hang up|EPIPE|ETIMEDOUT|fetch failed|network|aborted due to timeout/i.test(String((err && err.message) || err || ''));

  if (typeof global.riffSessionFetch === 'function') {
    let lastErr = null;
    const tries = Math.max(1, maxRetries + 1);
    for (let i = 0; i < tries; i++) {
      try {
        const r = await global.riffSessionFetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Origin': 'https://music.youtube.com',
            'Referer': 'https://music.youtube.com/',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
          },
          body,
          signal: AbortSignal.timeout(timeoutMs)
        });
        if (!r.ok) throw new Error('status ' + r.status);
        return await r.json();
      } catch (err) {
        lastErr = err;
        if (i + 1 < tries && isTransient(err)) {
          await new Promise((res) => {
            const t = setTimeout(res, 150 * (i + 1));
            if (t && typeof t.unref === 'function') t.unref();
          });
          continue;
        }
        throw err;
      }
    }
    throw lastErr || new Error('ytmusic search failed');
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    let timedOut = false;
    let retryTimer = null;
    const finishResolve = (val) => {
      if (settled) return;
      settled = true;
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      resolve(val);
    };
    const finishReject = (err) => {
      if (settled) return;
      settled = true;
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      reject(err);
    };
    const doSessionFallback = () => {
      if (typeof global.riffSessionFetch === 'function') {
        return global.riffSessionFetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Origin': 'https://music.youtube.com',
            'Referer': 'https://music.youtube.com/',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
          },
          body,
          signal: AbortSignal.timeout(7000)
        }).then(r => r.json()).then(finishResolve).catch(finishReject);
      }
      return false;
    };

    const req = https.request({
      hostname: 'music.youtube.com',
      path: '/youtubei/v1/search?prettyPrint=false',
      method: 'POST',
      agent: attempt === 0 ? keepAliveHttpsAgentV4 : keepAliveHttpsAgent,
      timeout: timeoutMs,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
        'Origin': 'https://music.youtube.com',
        'Referer': 'https://music.youtube.com/',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
      }
    }, (res) => {
      if (res.statusCode < 200 || res.statusCode >= 300) {
        try { logger.log('warn', `ytmusic search status ${res.statusCode}`); } catch (_) {}
        res.resume();
        if (typeof global.riffSessionFetch === 'function') {
          return doSessionFallback();
        }
        return finishReject(new Error(`ytmusic status ${res.statusCode}`));
      }
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { raw += chunk; });
      res.on('end', () => {
        try {
          finishResolve(JSON.parse(raw));
        } catch (err) {
          try { logger.log('warn', `ytmusic search parse error: ${err.message}`); } catch (_) {}
          if (typeof global.riffSessionFetch === 'function') {
            return doSessionFallback();
          }
          finishReject(err);
        }
      });
    });
    let retryStarted = false;
    const retryOrReject = (err) => {
      if (retryStarted || settled) return;
      retryStarted = true;
      if (attempt < maxRetries) {
        const delayMs = 150 * (attempt + 1);
        retryTimer = setTimeout(() => {
          retryTimer = null;
          ytmSearchRequestInner(query, params, attempt + 1, timeoutMs, maxRetries).then(finishResolve, finishReject);
        }, delayMs);
        if (retryTimer && typeof retryTimer.unref === 'function') retryTimer.unref();
        return;
      }
      if (typeof global.riffSessionFetch === 'function') {
        return doSessionFallback();
      }
      try { logger.log('warn', `ytmusic search error: ${err.message}`); } catch (_) {}
      finishReject(err);
    };
    req.on('timeout', () => {
      timedOut = true;
      req.destroy();
      retryOrReject(new Error('The operation was aborted due to timeout'));
    });
    req.on('error', (err) => {
      if (timedOut) return;
      if (isTransient(err)) {
        return retryOrReject(err);
      }
      if (typeof global.riffSessionFetch === 'function') {
        return doSessionFallback();
      }
      try { logger.log('warn', `ytmusic search error: ${err.message}`); } catch (_) {}
      finishReject(err);
    });
    req.write(body);
    req.end();
  });
}

function parseYtmDuration(text) {
  if (!text || !/^\d+(:\d{1,2}){1,2}$/.test(text.trim())) return 0;
  return text.trim().split(':').map(Number).reduce((acc, n) => acc * 60 + n, 0);
}

function parseListenerCount(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
  if (!raw) return 0;
  const s = String(raw).replace(/[\u00a0\u202f\s]+/g, ' ').trim();
  if (!s) return 0;
  const m = s.match(/(?<![\d.,])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d{1,3}(?:\s\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)(?!\d)(?:\s*(k|m|b|t|тыс\.?|тис\.?|млн\.?|млрд\.?|трлн\.?|thousand|million|billion|trillion)(?![a-zа-яё]))?/i);
  if (!m) return 0;
  let numStr = m[1].trim();
  const suf = (m[2] || '').toLowerCase().replace(/\.$/, '');
  let multiplier = 1;
  if (suf === 'k' || suf === 'тыс' || suf === 'тис' || suf === 'thousand') multiplier = 1e3;
  else if (suf === 'm' || suf === 'млн' || suf === 'million') multiplier = 1e6;
  else if (suf === 'b' || suf === 'млрд' || suf === 'billion') multiplier = 1e9;
  else if (suf === 't' || suf === 'трлн' || suf === 'trillion') multiplier = 1e12;

  if (multiplier > 1) {
    if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(numStr)) {
      numStr = numStr.replace(/,/g, '');
    } else if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(numStr)) {
      numStr = numStr.replace(/\./g, '').replace(',', '.');
    } else if (/^\d{1,3}(?:\s\d{3})+(?:[.,]\d+)?$/.test(numStr)) {
      numStr = numStr.replace(/\s+/g, '').replace(',', '.');
    } else {
      numStr = numStr.replace(/\s+/g, '').replace(',', '.');
    }
    const val = parseFloat(numStr);
    return Number.isFinite(val) && val > 0 ? Math.round(val * multiplier) : 0;
  }

  if (/^\d{1,3}(?:,\d{3})+$/.test(numStr) || /^\d{1,3}(?:\.\d{3})+$/.test(numStr) || /^\d{1,3}(?:\s\d{3})+$/.test(numStr)) {
    const val = parseInt(numStr.replace(/[.,\s]/g, ''), 10);
    return Number.isFinite(val) && val > 0 ? val : 0;
  }
  if (/^\d{1,3}(?:,\d{3})+\.\d+$/.test(numStr)) {
    const val = parseFloat(numStr.replace(/,/g, ''));
    return Number.isFinite(val) && val > 0 ? Math.round(val) : 0;
  }
  if (/^\d{1,3}(?:\.\d{3})+,\d+$/.test(numStr)) {
    const val = parseFloat(numStr.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(val) && val > 0 ? Math.round(val) : 0;
  }
  if (/^\d{1,3}(?:\s\d{3})+[.,]\d+$/.test(numStr)) {
    const val = parseFloat(numStr.replace(/\s+/g, '').replace(',', '.'));
    return Number.isFinite(val) && val > 0 ? Math.round(val) : 0;
  }
  const clean = numStr.replace(/\s+/g, '').replace(',', '.');
  const val = parseFloat(clean);
  return Number.isFinite(val) && val > 0 ? Math.round(val) : 0;
}

function parsePlays(str) {
  if (!str) return 0;
  const s = String(str).replace(/[\u00a0\u202f\s]+/g, ' ').trim();
  const m = s.match(/(?<![\d.,])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d{1,3}(?:\s\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)(?!\d)(?:\s*(k|m|b|t|тыс\.?|тис\.?|млн\.?|млрд\.?|трлн\.?)(?![a-zа-яё]))?\s*(?:monthly\s+)?(?:plays?|views?|listeners?|прослуш\S*|просмотр\S*|слушател\S*|слухач\S*)/i)
    || s.match(/^(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d{1,3}(?:\s\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)\s*(k|m|b|t|тыс\.?|тис\.?|млн\.?|млрд\.?|трлн\.?)?$/i);
  if (!m) return 0;
  return parseListenerCount(`${m[1]}${m[2] ? ' ' + m[2] : ''}`);
}

function extractYtmRunSegments(runs, fallbackPlayRuns = []) {
  const segments = [];
  let cur = [];
  for (const run of (runs || [])) {
    if (run.text === ' • ') {
      segments.push(cur.join('').trim());
      cur = [];
    } else {
      cur.push(run.text);
    }
  }
  segments.push(cur.join('').trim());
  let playCount = 0;
  const clean = [];
  for (const s of segments) {
    if (!s || /^(song|video|single|ep|album)$/i.test(s)) continue;
    const pc = parsePlays(s);
    if (pc > 0 && /plays?|views?|прослуш|просмотр/i.test(s)) {
      playCount = Math.max(playCount, pc);
      continue;
    }
    clean.push(s);
  }
  if (!playCount && fallbackPlayRuns && fallbackPlayRuns.length) {
    const col2Text = fallbackPlayRuns.map((x) => x.text).join('').trim();
    if (col2Text) playCount = parsePlays(col2Text);
  }
  let duration = 0;
  if (clean.length && parseYtmDuration(clean[clean.length - 1])) {
    duration = parseYtmDuration(clean.pop());
  }
  const artist = (clean[0] || '').replace(/\s*-\s*Topic$/i, '').trim();
  const album = clean[1] || '';
  return { artist, album, duration, playCount };
}

function parseYtmSongs(json) {
  const out = [];
  const tabs = (json && json.contents && json.contents.tabbedSearchResultsRenderer && json.contents.tabbedSearchResultsRenderer.tabs) || [];
  const sections = (tabs[0] && tabs[0].tabRenderer && tabs[0].tabRenderer.content && tabs[0].tabRenderer.content.sectionListRenderer && tabs[0].tabRenderer.content.sectionListRenderer.contents) || [];
  for (const section of sections) {
    const items = [];
    if (section && section.musicShelfRenderer && Array.isArray(section.musicShelfRenderer.contents)) {
      items.push(...section.musicShelfRenderer.contents);
    }
    if (section && section.itemSectionRenderer && Array.isArray(section.itemSectionRenderer.contents)) {
      items.push(...section.itemSectionRenderer.contents);
    }
    if (section && section.musicCardShelfRenderer) {
      const card = section.musicCardShelfRenderer;
      const cardWatch = (card.onTap && card.onTap.watchEndpoint) ||
        (card.title && card.title.runs && card.title.runs[0] && card.title.runs[0].navigationEndpoint && card.title.runs[0].navigationEndpoint.watchEndpoint);
      const cardBtnWatch = Array.isArray(card.buttons)
        ? card.buttons.map((b) => b && b.buttonRenderer && b.buttonRenderer.command && b.buttonRenderer.command.watchEndpoint).find(Boolean)
        : null;
      const cardVideoId = (cardWatch && cardWatch.videoId) || (cardBtnWatch && cardBtnWatch.videoId) || '';
      if (cardVideoId && /^[\w-]{11}$/.test(cardVideoId)) {
        const cardTitle = ((card.title && card.title.runs) || []).map((x) => x.text).join('').trim();
        const { artist, album, duration, playCount } = extractYtmRunSegments((card.subtitle && card.subtitle.runs) || []);
        const cardThumbs = (card.thumbnail && card.thumbnail.musicThumbnailRenderer && card.thumbnail.musicThumbnailRenderer.thumbnail && card.thumbnail.musicThumbnailRenderer.thumbnail.thumbnails) || [];
        let cardThumb = cardThumbs.length ? cardThumbs[cardThumbs.length - 1].url : `https://i.ytimg.com/vi/${cardVideoId}/hqdefault.jpg`;
        cardThumb = cardThumb.replace(/=w\d+-h\d+[^&]*$/, '=w544-h544');
        const isExplicit = Boolean(
          (Array.isArray(card.subtitleBadges) && card.subtitleBadges.some((b) => {
            const badge = b.musicInlineBadgeRenderer;
            return badge && (
              badge.icon?.iconType === 'MUSIC_EXPLICIT_BADGE' ||
              /explicit|нецензурн|18\+/i.test(badge.accessibilityData?.accessibilityData?.label || '')
            );
          })) ||
          isTextExplicit(cardTitle) ||
          isTextExplicit(album)
        );
        if (cardTitle && (!duration || duration >= 30)) {
          out.push({
            id: cardVideoId,
            title: cardTitle,
            artist: artist || 'Unknown Artist',
            album,
            duration,
            thumbnail: cardThumb,
            isExplicit,
            playCount,
            playsText: playCount > 0 ? formatListeners(playCount) : '',
            isTopResult: true
          });
        }
      }
      if (Array.isArray(card.contents)) {
        items.push(...card.contents);
      }
    }
    for (const wrap of items) {
      const r = wrap && wrap.musicResponsiveListItemRenderer;
      if (!r) continue;
      const cols = r.flexColumns || [];
      const runsOf = (i) => (cols[i] && cols[i].musicResponsiveListItemFlexColumnRenderer && cols[i].musicResponsiveListItemFlexColumnRenderer.text && cols[i].musicResponsiveListItemFlexColumnRenderer.text.runs) || [];
      const overlay = r.overlay && r.overlay.musicItemThumbnailOverlayRenderer && r.overlay.musicItemThumbnailOverlayRenderer.content && r.overlay.musicItemThumbnailOverlayRenderer.content.musicPlayButtonRenderer;
      const videoId = (r.playlistItemData && r.playlistItemData.videoId) || (overlay && overlay.playNavigationEndpoint && overlay.playNavigationEndpoint.watchEndpoint && overlay.playNavigationEndpoint.watchEndpoint.videoId);
      if (!videoId || !/^[\w-]{11}$/.test(videoId)) continue;

      const title = runsOf(0).map((x) => x.text).join('').trim();
      const { artist, album, duration, playCount } = extractYtmRunSegments(runsOf(1), runsOf(2));

      const thumbs = (r.thumbnail && r.thumbnail.musicThumbnailRenderer && r.thumbnail.musicThumbnailRenderer.thumbnail && r.thumbnail.musicThumbnailRenderer.thumbnail.thumbnails) || [];
      let thumbnail = thumbs.length ? thumbs[thumbs.length - 1].url : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
      thumbnail = thumbnail.replace(/=w\d+-h\d+[^&]*$/, '=w544-h544');

      const isExplicit = Boolean(
        (r.badges && r.badges.some((b) => {
          const badge = b.musicInlineBadgeRenderer;
          return badge && (
            badge.icon?.iconType === 'MUSIC_EXPLICIT_BADGE' ||
            /explicit|нецензурн|18\+/i.test(badge.accessibilityData?.accessibilityData?.label || '')
          );
        })) ||
        isTextExplicit(title) ||
        isTextExplicit(album)
      );

      if (!title || (duration && duration < 30)) continue;
      out.push({
        id: videoId,
        title,
        artist: artist || 'Unknown Artist',
        album,
        duration,
        thumbnail,
        isExplicit,
        playCount,
        playsText: playCount > 0 ? formatListeners(playCount) : ''
      });
    }
  }
  return out;
}

async function searchYtmTracks(query, limit = 16) {
  const cacheKey = `ytm_vibe:${limit}:${String(query || '').trim().toLowerCase()}`;
  if (searchCache.has(cacheKey)) {
    return searchCache.get(cacheKey);
  }
  try {
    const json = await ytmSearchRequest(query);
    const songs = parseYtmSongs(json).slice(0, limit);
    const tracks = songs.map(s => {
      ytArtistCache.set(s.id, s.artist);
      return {
        id: s.id,
        title: s.title,
        artist: s.artist,
        duration: Number(s.duration) || 0,
        thumbnail: s.thumbnail || `https://i.ytimg.com/vi/${s.id}/hqdefault.jpg`,
        url: `https://www.youtube.com/watch?v=${s.id}`,
        platform: 'youtube',
        isExplicit: !!s.isExplicit
      };
    });
    if (tracks.length > 0) {
      searchCache.set(cacheKey, tracks);
      setTimeout(() => { searchCache.delete(cacheKey); }, 300000);
    }
    return tracks;
  } catch (e) {
    try {
      const dy = await directYoutubeSearch(query, true);
      return (dy || []).slice(0, limit).map(t => ({
        ...t,
        platform: 'youtube'
      }));
    } catch (_) {
      return [];
    }
  }
}

function cleanTitleForMatching(t) {
  return (t || '')
    .toLowerCase()
    .replace(/\s*[\(\[][^\)\]]*(?:official|audio|video|lyrics|клип|трек|prod|feat|ft|slowed|reverb|remix)[^\)\]]*[\)\]]/gi, '')
    .replace(/[\(\)\[\]\{\}\-–—_\/\\\"\'ᐸ><,.:;!?]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function fetchDeezerExplicitTitles(query) {
  return new Promise((resolve) => {
    const cleanQ = (query || '').replace(/\s*(official|audio|video|lyrics|клип|трек|slowed|reverb)\b/gi, '').trim();
    if (!cleanQ) return resolve([]);
    const url = `https://api.deezer.com/search?q=${encodeURIComponent(cleanQ)}&limit=50`;
    https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, timeout: 4000 }, (res) => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => {
        try {
          const json = JSON.parse(d);
          const list = [];
          if (json && Array.isArray(json.data)) {
            for (const t of json.data) {
              if (t && (t.explicit_lyrics || t.explicit_content_lyrics === 1 || t.explicit_content_lyrics)) {
                list.push({
                  title: t.title || '',
                  clean: cleanTitleForMatching(t.title),
                  artist: (t.artist && t.artist.name) || ''
                });
              }
            }
          }
          resolve(list);
        } catch (_) {
          resolve([]);
        }
      });
    }).on('error', () => resolve([]));
  });
}

async function fetchSoundCloudSearch(query, limit = 20, timeoutMs = 1500, fastMode = false) {
  try {
    let cid = fastMode ? serverScClientId : await refreshSoundCloudClientId(false);
    if (!cid) return [];
    const maxTry = fastMode ? 1 : 2;
    for (let attempt = 0; attempt < maxTry; attempt++) {
      try {
        const sr = await fetch(`https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(query)}&limit=${limit}&client_id=${cid}`, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
          signal: AbortSignal.timeout(timeoutMs)
        });
        if (sr.status === 401 || sr.status === 403) {
          if (fastMode) {
            refreshServerScClientId().catch(() => {});
            return [];
          }
          cid = await refreshServerScClientId();
          continue;
        }
        if (sr.ok) {
          const sj = await sr.json();
          const col = (sj && Array.isArray(sj.collection)) ? sj.collection : [];
          const hasPlayableScTranscoding = (t) => {
            const list = t?.media?.transcodings;
            if (!Array.isArray(list) || list.length === 0) return true;
            return list.some(tr => {
              if (!tr || tr.snipped || !tr.url) return false;
              const proto = String(tr.format?.protocol || '').toLowerCase();
              const mime = String(tr.format?.mime_type || '').toLowerCase();
              if (/encrypted|cbc|ctr|drm|fairplay/i.test(`${proto} ${mime}`)) return false;
              return proto === 'progressive' || proto === 'hls';
            });
          };
          const tracks = col
            .filter(t => t && t.id && t.title && t.policy !== 'SNIP' && t.policy !== 'BLOCK' && !t.snipped && (t.duration || t.full_duration || 0) >= 25000 && hasPlayableScTranscoding(t))
            .map(t => {
              const rawThumb = t.artwork_url || (t.user && t.user.avatar_url) || '';
              const thumbnail = rawThumb ? rawThumb.replace('-large', '-t500x500') : '';
              const plays = Number(t.playback_count) || 0;
              return {
                id: String(t.id),
                title: t.title || 'untitled',
                artist: (t.user && (t.user.username || t.user.name)) || (t.publisher_metadata && t.publisher_metadata.artist) || 'unknown artist',
                duration: Math.round((t.duration || t.full_duration || 0) / 1000),
                thumbnail: thumbnail || rawThumb,
                url: normalizeSoundCloudUrl(t.permalink_url || ''),
                platform: 'soundcloud',
                playCount: plays,
                playsText: plays > 0 ? formatListeners(plays) : '',
                isCached: false
              };
            });
          if (tracks.length > 0) return tracks;
        }
      } catch (_) {}
    }
  } catch (_) {}
  return [];
}

async function fetchMetadataSearchFallback(query, limit = 24) {
  const q = String(query || '').trim();
  if (!q) return [];
  try {
    const dzData = await httpGetJson('https://api.deezer.com/search?q=' + encodeURIComponent(q) + '&limit=' + limit, 5000);
    if (dzData && Array.isArray(dzData.data) && dzData.data.length > 0) {
      return dzData.data.filter(item => item && item.title).map(item => {
        const art = stripYoutubeTopic(item.artist?.name || 'Unknown Artist');
        const cover = item.album?.cover_xl || item.album?.cover_big || item.album?.cover_medium || '';
        return {
          id: 'dz_' + item.id,
          title: item.title,
          artist: art,
          album: item.album?.title || '',
          duration: Number(item.duration) || 0,
          thumbnail: cover,
          cover: cover,
          url: '',
          searchQuery: (art + ' - ' + item.title).trim(),
          platform: 'ytmusic',
          isExplicit: Boolean(item.explicit_lyrics || item.explicit_content_lyrics === 1)
        };
      });
    }
  } catch (_) {}
  try {
    const itData = await httpGetJson('https://itunes.apple.com/search?term=' + encodeURIComponent(q) + '&entity=song&limit=' + limit, 5000);
    if (itData && Array.isArray(itData.results) && itData.results.length > 0) {
      return itData.results.filter(item => item && item.trackName).map(item => {
        const art = item.artistName || 'Unknown Artist';
        const cover = (item.artworkUrl100 || '').replace('100x100', '600x600');
        return {
          id: 'it_' + item.trackId,
          title: item.trackName,
          artist: art,
          album: item.collectionName || '',
          duration: item.trackTimeMillis ? Math.round(item.trackTimeMillis / 1000) : 0,
          thumbnail: cover,
          cover: cover,
          url: '',
          searchQuery: (art + ' - ' + item.trackName).trim(),
          platform: 'ytmusic',
          isExplicit: item.trackExplicitness === 'explicit'
        };
      });
    }
  } catch (_) {}
  return [];
}

async function ytmusicSearch(query, options = {}) {
  const limit = typeof options === 'number' ? options : (typeof options === 'object' && options?.limit) || 0;
  const timeoutMs = (typeof options === 'object' && options?.timeoutMs) || 10000;
  const maxRetries = (typeof options === 'object' && Number.isInteger(options?.maxRetries)) ? options.maxRetries : 2;
  const useFallback = typeof options === 'object' && options?.fallback !== false;
  let json;
  try {
    json = await ytmSearchRequest(query, YTM_SONGS_PARAMS, 0, timeoutMs, maxRetries);
  } catch (_) {
    if (!useFallback) return [];
    try {
      const fbTracks = await directYoutubeSearch(query, true).then(tracks => tracks || []);
      return limit > 0 ? fbTracks.slice(0, limit) : fbTracks;
    } catch (_) { return []; }
  }
  try {
    let songs = parseYtmSongs(json);
    if (songs && songs.length > 0) {
      if (limit > 0) songs = songs.slice(0, limit);
      return songs.map(s => {
        const artist = stripYoutubeTopic(s.artist);
        ytArtistCache.set(s.id, artist);
        return {
          id: s.id,
          title: s.title,
          artist: stripYoutubeTopic(artist),
          album: s.album,
          duration: Number(s.duration) || 0,
          thumbnail: s.thumbnail || `https://i.ytimg.com/vi/${s.id}/hqdefault.jpg`,
          url: `https://www.youtube.com/watch?v=${s.id}`,
          platform: 'youtube',
          playCount: s.playCount || 0,
          playsText: s.playsText || '',
          isExplicit: !!s.isExplicit,
          isTopResult: !!s.isTopResult
        };
      });
    }
  } catch (_) {}
  if (!useFallback) return [];
  return [];
}

const CYR_LAT = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', і: 'i', ї: 'i', є: 'e', ґ: 'g'
};

function foldText(str) {
  const s = String(str || '').toLowerCase()
    .replace(/\s*-\s*topic$/i, '')
    .replace(/\bvevo$/i, '')
    .replace(/\$/g, 's')
    .split('')
    .map(ch => CYR_LAT[ch] !== undefined ? CYR_LAT[ch] : ch)
    .join('')
    .replace(/ks/g, 'x')
    .replace(/kh/g, 'h')
    .replace(/([a-z])1([a-z])/g, '$1i$2')
    .replace(/([a-z])0([a-z])/g, '$1o$2')
    .replace(/([a-z])3([a-z])/g, '$1e$2')
    .replace(/([a-z])4([a-z])/g, '$1a$2')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/(?:yi|yj|yy|iy|ij|ii)\b/g, 'y')
    .replace(/\s+/g, ' ')
    .trim();
  return s;
}

function editDist(a, b) {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  if (Math.abs(m - n) > 2) return 9;
  const dp = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  return dp[n];
}

function sameName(a, b) {
  const fa = foldText(a);
  const fb = foldText(b);
  if (!fa || !fb) return false;
  if (fa === fb) return true;
  const ca = fa.replace(/\s+/g, '');
  const cb = fb.replace(/\s+/g, '');
  if (ca === cb) return true;
  const maxD = Math.min(ca.length, cb.length) >= 5 ? 1 : 0;
  return maxD > 0 && editDist(ca, cb) <= maxD;
}

function artistHas(trackArtist, targetArtist) {
  if (!trackArtist || !targetArtist) return false;
  if (sameName(trackArtist, targetArtist)) return true;
  const parts = String(trackArtist).split(/[,;&\/×]|\s+(?:feat\.?|ft\.?|with|x)\s+/i).map(s => s.trim()).filter(Boolean);
  return parts.some(p => sameName(p, targetArtist));
}

function parseTopArtist(json) {
  const tabs = json?.contents?.tabbedSearchResultsRenderer?.tabs || [];
  const sections = tabs[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
  for (const sec of sections) {
    const card = sec && sec.musicCardShelfRenderer;
    if (!card) continue;
    const title = (card.title?.runs || []).map(r => r.text).join('').trim();
    const subRuns = (card.subtitle?.runs || []).map(r => r.text).filter(Boolean);
    const subText = subRuns.join('');
    if (title && /\bartist\b|исполнитель|виконавець/i.test(subText)) {
      return { name: stripYoutubeTopic(title), isArtistTop: true };
    }
    if (subRuns.length >= 2 && /\bsong\b|\bvideo\b|песня|трек/i.test(subRuns[0])) {
      const artSeg = subRuns.find((x, idx) => idx > 0 && x !== ' • ' && !/^\d/.test(x));
      if (artSeg) return { name: stripYoutubeTopic(artSeg.trim()), isArtistTop: false };
    }
  }
  return null;
}

const lfmArtistPlaysCache = new Map();
async function fetchLfmPlays(artistName) {
  const key = foldText(artistName);
  if (!key) return new Map();
  const cached = lfmArtistPlaysCache.get(key);
  if (cached && Date.now() < cached.exp) return cached.map;
  const map = new Map();
  try {
    const urlStr = `https://ws.audioscrobbler.com/2.0/?method=artist.gettoptracks&artist=${encodeURIComponent(artistName)}&api_key=4cb074e4b8ec4ee9ad3eb37d6f7eb240&format=json&limit=50`;
    const data = await httpGetJson(urlStr, 1800);
    const raw = data?.toptracks?.track;
    const list = Array.isArray(raw) ? raw : (raw ? [raw] : []);
    for (const item of list) {
      const tk = foldText(cleanTitleForMatching(item?.name || ''));
      const cnt = parseInt(item?.playcount || '0', 10) || 0;
      if (tk && cnt > 0) map.set(tk, Math.max(map.get(tk) || 0, cnt));
    }
    if (map.size > 0) {
      lfmArtistPlaysCache.set(key, { map, exp: Date.now() + 30 * 60 * 1000 });
      boundMap(lfmArtistPlaysCache, 50);
    }
  } catch (_) {}
  return map;
}

function mergeDedupPool(tracks) {
  const byId = new Map();
  const byKey = new Map();
  const out = [];
  for (const raw of (Array.isArray(tracks) ? tracks : [])) {
    if (!raw || !raw.title) continue;
    if (/\b\d+\s*(?:hours?|hrs?)\b/i.test(raw.title) || /\b(?:playlist|compilation)\s+of\b/i.test(raw.title)) continue;
    const t = { ...raw, artist: stripYoutubeTopic(raw.artist || 'Unknown Artist') };
    const idKey = t.id ? `${t.platform || 'ytmusic'}:${t.id}` : '';
    const fp = getTrackNormalizedKey(t.artist, t.title);
    const exist = (idKey && byId.get(idKey)) || (fp && byKey.get(fp)) || null;
    if (exist) {
      const nextPlays = Math.max(Number(exist.playCount) || 0, Number(t.playCount) || 0);
      exist.playCount = nextPlays;
      if (nextPlays > 0) exist.playsText = formatListeners(nextPlays);
      if (exist.platform === 'soundcloud' && t.platform !== 'soundcloud' && (Number(t.playCount) || 0) >= (Number(exist.playCount) || 0) * 0.25) {
        Object.assign(exist, t, { playCount: nextPlays, playsText: nextPlays > 0 ? formatListeners(nextPlays) : '' });
      }
      continue;
    }
    if (idKey) byId.set(idKey, t);
    if (fp) byKey.set(fp, t);
    out.push(t);
  }
  return out;
}

function rankPool(tracks, qStr, canonArtist, isArtistQuery, sortMode, lfmPlaysMap, dzMap) {
  const fq = foldText(qStr);
  const qWords = fq.split(' ').filter(w => w.length > 0);
  const qWordsMulti = qWords.filter(w => w.length > 1);
  const qWordSet = new Set(qWords);
  const badModRe = /\b(slowed|reverb|sped\s*up|speed\s*up|nightcore|8d|type\s*beat|karaoke|instrumental|tribute|cover|bass\s*boosted|phonk\s*remix|remix|rmx|last\s*part|live|acoustic|concert|lofi|lo-fi|перевод|кавер|караоке|минус)\b/i;
  const qHasBadMod = badModRe.test(qStr);

  const enriched = mergeDedupPool(tracks).map((t, origIdx) => {
    let pc = Number(t.playCount) || 0;
    const tk = foldText(cleanTitleForMatching(t.title));
    if (lfmPlaysMap && tk && (!canonArtist || artistHas(t.artist, canonArtist))) {
      const lfmCnt = lfmPlaysMap.get(tk) || 0;
      if (lfmCnt > pc) pc = lfmCnt;
    }
    const dzKey = `${foldText(t.artist.split(/[,;&\/]|feat\.?|ft\.?/i)[0])}::${tk}`;
    const dzHit = dzMap && (dzMap.get(dzKey) || (canonArtist && artistHas(t.artist, canonArtist) ? dzMap.get(`::${tk}`) : null));
    if (dzHit) {
      if (!pc && dzHit.rank > 0) pc = Math.round(dzHit.rank * 3);
      if (!t.album && dzHit.album) t.album = dzHit.album;
      if (dzHit.explicit) t.isExplicit = true;
    }
    t.playCount = pc;
    t.playsText = pc > 0 ? formatListeners(pc) : (t.playsText || '');

    const fa = foldText(t.artist);
    const ft = foldText(t.title);
    const faWords = fa.split(' ').filter(Boolean);
    const ftWords = ft.split(' ').filter(Boolean);
    const faWordSet = new Set(faWords);
    const ftWordSet = new Set(ftWords);
    const full = `${fa} ${ft}`;

    const matchesCanon = Boolean(canonArtist && artistHas(t.artist, canonArtist));
    const matchesQueryArtist = sameName(t.artist, qStr) || artistHas(t.artist, qStr);
    const artistTokensInQ = faWords.length > 0 && faWords.some(w => w.length > 1 && qWordSet.has(w));
    const remQWords = qWords.filter(w => !faWordSet.has(w));
    const remQ = remQWords.join(' ');
    const exactTitle = Boolean(
      (fq && ft === fq) ||
      (remQ && artistTokensInQ && (ft === remQ || tk === remQ))
    );
    const titleHasQ = Boolean(
      (fq && ft.includes(fq)) ||
      (remQ && artistTokensInQ && remQWords.length > 0 && remQWords.every(w => ftWordSet.has(w)))
    );
    const extraFtWords = ftWords.filter(w => w.length > 1 && !qWordSet.has(w)).length;

    let wordHits = 0;
    const hitPool = qWordsMulti.length > 0 ? qWordsMulti : qWords;
    for (const w of hitPool) {
      if (full.includes(w)) wordHits++;
    }
    const wordRatio = hitPool.length > 0 ? wordHits / hitPool.length : 0;

    let rel = 0;
    if (isArtistQuery) {
      if (matchesCanon || matchesQueryArtist) rel += 160;
      else if (fq && fa.includes(fq)) rel += 40;
      else rel -= 130;
    } else {
      if (exactTitle) rel += 180;
      else if (titleHasQ) rel += 120;
      if (matchesCanon || matchesQueryArtist || (artistTokensInQ && faWords.every(w => qWordSet.has(w) || w.length <= 1))) {
        rel += 110;
      } else if (artistTokensInQ) {
        rel += 55;
      }
      rel += Math.round(wordRatio * 90);
      if (extraFtWords > 0 && (exactTitle || titleHasQ)) {
        rel -= Math.min(extraFtWords * 15, 60);
      }
    }

    if (dzHit) rel += 45;
    if (t.isTopResult) rel += 25;
    if (t.platform !== 'soundcloud') rel += 18;
    if (!qHasBadMod && badModRe.test(t.title)) rel -= 140;
    if (pc > 0 && pc < 1000 && !matchesCanon && !exactTitle) rel -= 140;
    if (pc === 0 && !matchesCanon && !dzHit && t.platform === 'soundcloud') rel -= 120;

    const popBoost = pc > 0 ? Math.log10(pc + 1) * 22 : (dzHit ? 55 : 0);
    const score = rel + popBoost - Math.min(origIdx, 30) * 0.4;
    return { track: t, rel, pc, matchesCanon: matchesCanon || matchesQueryArtist, score };
  });

  const canonCount = enriched.filter(x => x.matchesCanon).length;
  let filtered = enriched;
  if (isArtistQuery && canonCount >= 4) {
    filtered = enriched.filter(x => x.matchesCanon || x.pc >= 50000);
  } else {
    const good = enriched.filter(x => x.rel >= 20 || x.pc >= 5000);
    if (good.length >= 6) filtered = good;
  }

  if (sortMode === 'plays') {
    filtered.sort((a, b) => {
      if (isArtistQuery && canonCount >= 4 && a.matchesCanon !== b.matchesCanon) {
        return a.matchesCanon ? -1 : 1;
      }
      if (b.pc !== a.pc) return b.pc - a.pc;
      return b.score - a.score;
    });
  } else {
    filtered.sort((a, b) => b.score - a.score);
  }

  return filtered.map(x => x.track);
}

function normalizeSearchPlatform(platform) {
  const p = String(platform || '').toLowerCase().trim();
  if (!p || p === 'all' || p === 'riff' || p === 'rifflibrary') return 'rifflibrary';
  if (p === 'soundcloud' || p === 'sc') return 'soundcloud';
  if (p === 'youtube' || p === 'yt') return 'youtube';
  if (p === 'ytmusic' || p === 'ytm') return 'ytmusic';
  return 'rifflibrary';
}

async function buildRawPool(qStr, platform) {
  const normPlat = normalizeSearchPlatform(platform);
  const wantSc = normPlat === 'rifflibrary' || normPlat === 'soundcloud';
  const wantYtm = normPlat === 'rifflibrary' || normPlat === 'ytmusic';
  const wantYt = normPlat === 'youtube';

  const [ytmSongs, ytmGenJson, ytDirect, scTracks, dzData] = await Promise.all([
    wantYtm ? ytmusicSearch(qStr, { timeoutMs: 1800, maxRetries: 0, fallback: false }).catch(() => []) : Promise.resolve([]),
    wantYtm ? ytmSearchRequest(qStr, null, 0, 1600, 0).catch(() => null) : Promise.resolve(null),
    wantYt ? directYoutubeSearch(qStr, false, 30).catch(() => []) : Promise.resolve([]),
    wantSc ? fetchSoundCloudSearch(qStr, normPlat === 'soundcloud' ? 25 : 20, normPlat === 'soundcloud' ? 3500 : 1200, normPlat !== 'soundcloud').catch(() => []) : Promise.resolve([]),
    httpGetJson(`https://api.deezer.com/search?q=${encodeURIComponent(qStr)}&limit=15`, 550).catch(() => null)
  ]);

  const dzItems = Array.isArray(dzData?.data) ? dzData.data : [];
  const dzMap = new Map();
  for (const item of dzItems) {
    if (!item || !item.title) continue;
    const tk = foldText(cleanTitleForMatching(item.title_short || item.title));
    const ak = foldText(item.artist?.name || '');
    const info = { rank: Number(item.rank) || 0, album: item.album?.title || '', explicit: Boolean(item.explicit_lyrics) };
    if (tk && ak) dzMap.set(`${ak}::${tk}`, info);
    if (tk && !dzMap.has(`::${tk}`)) dzMap.set(`::${tk}`, info);
  }

  const genSongs = ytmGenJson ? parseYtmSongs(ytmGenJson).map(s => ({
    id: s.id,
    title: s.title,
    artist: stripYoutubeTopic(s.artist),
    album: s.album,
    duration: Number(s.duration) || 0,
    thumbnail: s.thumbnail || `https://i.ytimg.com/vi/${s.id}/hqdefault.jpg`,
    url: `https://www.youtube.com/watch?v=${s.id}`,
    platform: 'ytmusic',
    playCount: s.playCount || 0,
    playsText: s.playsText || '',
    isExplicit: !!s.isExplicit,
    isTopResult: !!s.isTopResult
  })) : [];

  const topInfo = ytmGenJson ? parseTopArtist(ytmGenJson) : null;
  let canonArtist = topInfo ? topInfo.name : '';
  let isArtistQuery = Boolean(topInfo && topInfo.isArtistTop);

  if (!canonArtist) {
    const sample = [...(ytmSongs || []).slice(0, 5), ...genSongs.slice(0, 5)];
    const counts = new Map();
    for (const t of sample) {
      const primary = stripYoutubeTopic(String(t.artist || '').split(/[,;&\/×]|feat\.?|ft\.?/i)[0]).trim();
      const fk = foldText(primary);
      if (!fk) continue;
      counts.set(fk, { name: primary, n: (counts.get(fk)?.n || 0) + 1 });
    }
    const best = Array.from(counts.values()).sort((a, b) => b.n - a.n)[0];
    if (best && (best.n >= 2 || sameName(best.name, qStr))) {
      canonArtist = best.name;
      if (sameName(best.name, qStr) || best.n >= 3) isArtistQuery = true;
    }
  }
  if (!canonArtist && dzItems.length >= 2) {
    const firstArt = dzItems[0]?.artist?.name || '';
    if (firstArt && (sameName(firstArt, qStr) || dzItems.slice(0, 4).filter(x => sameName(x.artist?.name, firstArt)).length >= 3)) {
      canonArtist = firstArt;
      isArtistQuery = true;
    }
  }
  if (canonArtist && sameName(canonArtist, qStr)) {
    isArtistQuery = true;
  }

  let extraYtm = [];
  const needCanonFetch = Boolean(wantYtm && canonArtist && foldText(canonArtist) !== foldText(qStr));
  if (needCanonFetch) {
    extraYtm = await ytmusicSearch(canonArtist, { limit: 25, timeoutMs: 750, maxRetries: 0, fallback: false }).catch(() => []);
  }

  const lfmCached = canonArtist ? lfmArtistPlaysCache.get(foldText(canonArtist)) : null;
  const lfmPlaysMap = (lfmCached && Date.now() < lfmCached.exp) ? lfmCached.map : new Map();
  if (canonArtist && !lfmPlaysMap.size) {
    fetchLfmPlays(canonArtist).catch(() => {});
  }

  let raw = [];
  if (normPlat === 'rifflibrary') {
    const ytmAll = [...(ytmSongs || []), ...genSongs, ...(extraYtm || [])].map(t => ({ ...t, platform: 'ytmusic' }));
    const scAll = [...(scTracks || [])].map(t => ({ ...t, platform: 'soundcloud' }));
    raw = [...ytmAll, ...scAll];
    if (raw.length === 0) raw = await directYoutubeSearch(qStr, false, 30).catch(() => []);
  } else if (normPlat === 'soundcloud') {
    raw = [...(scTracks || [])].map(t => ({ ...t, platform: 'soundcloud' }));
  } else if (normPlat === 'youtube') {
    raw = [...(ytDirect || [])].map(t => ({ ...t, platform: 'youtube' }));
  } else {
    raw = [...(ytmSongs || []), ...genSongs, ...(extraYtm || [])].map(t => ({ ...t, platform: 'ytmusic' }));
  }

  if (normPlat === 'rifflibrary' && raw.length === 0) {
    raw = await fetchMetadataSearchFallback(qStr, 30);
  }

  return { raw, canonArtist, isArtistQuery, lfmPlaysMap, dzMap };
}

async function buildPool(qStr, platform, sortMode) {
  const normPlat = normalizeSearchPlatform(platform);
  const entry = await buildRawPool(qStr, normPlat);
  return rankPool(entry.raw, qStr, entry.canonArtist, entry.isArtistQuery, sortMode, entry.lfmPlaysMap, entry.dzMap);
}

async function fetchRiffLibraryPool(qStr, sortMode = 'relevance') {
  return buildPool(qStr, 'rifflibrary', sortMode);
}

async function handleSearch(req, res, query, platform = 'ytmusic', limit = 12, offset = 0, sortMode = 'relevance') {
  limit = Math.max(1, parseInt(limit, 10) || 12);
  offset = Math.max(0, parseInt(offset, 10) || 0);
  const normPlat = normalizeSearchPlatform(platform);
  const sort = sortMode === 'plays' ? 'plays' : 'relevance';
  const qStr = String(query || '').trim();
  if (!qStr) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true, tracks: [], hasMore: false, serverRanked: true, platform: normPlat }));
  }

  const rawCacheKey = `rawpool:${normPlat}:${qStr.toLowerCase()}`;
  let rawEntry = searchCache.get(rawCacheKey);
  if (!rawEntry || !Array.isArray(rawEntry.raw)) {
    rawEntry = await buildRawPool(qStr, normPlat);
    searchCache.set(rawCacheKey, rawEntry);
    setTimeout(() => { searchCache.delete(rawCacheKey); }, 300000);
  }
  const lfmCached = rawEntry.canonArtist ? lfmArtistPlaysCache.get(foldText(rawEntry.canonArtist)) : null;
  const lfmMap = (lfmCached && Date.now() < lfmCached.exp) ? lfmCached.map : rawEntry.lfmPlaysMap;
  let pool = rankPool(rawEntry.raw, qStr, rawEntry.canonArtist, rawEntry.isArtistQuery, sort, lfmMap, rawEntry.dzMap);
  if (normPlat !== 'rifflibrary') {
    pool = pool.filter(t => t && t.platform === normPlat);
  }

  const sliced = pool.slice(offset, offset + limit);
  await Promise.all(sliced.map(async t => {
    if (t.isCached === undefined && t.id) {
      t.isCached = !!(await findCachedFile(t.id));
    }
  }));

  if (offset === 0 && sliced[0] && sliced[0].url) {
    prefetchTrack(sliced[0].url, sliced[0].id, sliced[0].platform || 'youtube').catch(() => {});
  }

  res.writeHead(200, { 'Content-Type': 'application/json' });
  return res.end(JSON.stringify({
    success: true,
    tracks: sliced,
    hasMore: (offset + limit) < pool.length,
    serverRanked: true,
    platform: normPlat
  }));
}

async function handleVibeRecommendations(req, res, payload) {
  const historyTracks = Array.isArray(payload?.history) ? payload.history : [];
  const favoriteTracks = Array.isArray(payload?.favorites) ? payload.favorites : [];
  const platform = 'youtube';
  const limit = Math.max(4, Math.min(parseInt(payload?.limit || '10', 10) || 10, 16));
  const clientProfile = payload?.clientProfile || null;
  const extra = {
    seeds: payload?.seeds,
    avoid: payload?.avoid,
    refresh: payload?.refresh
  };

  try {
    const vibePromise = recommendVibeTracks(historyTracks, favoriteTracks, platform, limit, clientProfile, extra);
    const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('Vibe recommendation timeout')), 7000));
    const result = await Promise.race([vibePromise, timeoutPromise]);
    if (result && Array.isArray(result.tracks)) {
      result.tracks.forEach(c => {
        if (c && (c.platform === 'youtube' || !c.platform)) {
          c.artist = stripYoutubeTopic(c.artist);
        }
      });
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, ...result }));
  } catch (error) {
    if (!res.writableEnded) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, tracks: [], error: error.message }));
    }
  }
}

let serverTrendingCache = {};
let serverFreshDropsCache = {};

function fetchItunesTopSongs(limit = 24, country = 'us') {
  return new Promise((resolve) => {
    const safeCountry = String(country || 'us').toLowerCase().replace(/[^a-z]/g, '') || 'us';
    const req = https.get(`https://itunes.apple.com/${safeCountry}/rss/topsongs/limit=${limit}/json`, {
      agent: keepAliveHttpsAgent,
      headers: { 'User-Agent': 'Mozilla/5.0', 'Accept': 'application/json' },
      timeout: 6000
    }, (res) => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        try {
          const json = JSON.parse(body);
          const entries = Array.isArray(json?.feed?.entry) ? json.feed.entry : [];
          const tracks = entries.map((e, idx) => {
            const imgs = Array.isArray(e['im:image']) ? e['im:image'] : [];
            const rawImg = imgs.length ? (imgs[imgs.length - 1].label || '') : '';
            const hiImg = rawImg.replace(new RegExp('\\/\\d+x\\d+bb\\.', 'i'), '/600x600bb.');
            const idAttr = e?.id?.attributes?.['im:id'] || String(idx);
            return {
              id: 'it-' + idAttr,
              title: e?.['im:name']?.label || 'Untitled',
              artist: e?.['im:artist']?.label || 'Unknown artist',
              thumbnail: hiImg,
              cover: hiImg,
              duration: 0,
              platform: 'ytmusic',
              url: ''
            };
          }).filter(t => t.title && t.title !== 'Untitled');
          resolve(tracks);
        } catch (_) { resolve([]); }
      });
    });
    req.on('error', () => resolve([]));
    req.on('timeout', () => { req.destroy(); resolve([]); });
  });
}

function formatListeners(num) {
  const n = Math.max(0, Math.round(Number(num) || 0));
  if (n >= 1000000) {
    const m = (n / 1000000).toFixed(1).replace(/\.0$/, '');
    return `${m}M`;
  }
  if (n >= 1000) {
    const k = Math.round(n / 1000);
    return `${k}K`;
  }
  return String(n);
}

function getDeterministicListeners(track, chartIndex, totalTracks = 30) {
  if (track && track.rank && Number(track.rank) > 50000) {
    return Math.round(Number(track.rank));
  }
  const key = `${track?.id || ''}:${track?.title || ''}:${track?.artist || ''}:${chartIndex}`;
  let hash = 0;
  for (let j = 0; j < key.length; j++) {
    hash = ((hash << 5) - hash + key.charCodeAt(j)) | 0;
  }
  const variance = (Math.abs(hash) % 160000) - 80000;
  const progress = chartIndex / Math.max(1, totalTracks - 1);
  const base = 3200000 - progress * (3200000 - 180000);
  return Math.max(180000, Math.min(3200000, Math.round(base + variance)));
}

function dedupeTrendingTracks(tracks) {
  const seen = new Set();
  const out = [];
  for (const t of tracks) {
    if (!t || !t.title || t.title === 'Untitled' || t.title === 'untitled') continue;
    const key = (String(t.title).trim() + ' ' + String(t.artist).trim()).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

async function fetchDeezerChart(limit = 24) {
  try {
    const dzChart = await httpGetJson(`https://api.deezer.com/chart/0/tracks?limit=${limit}`, 5000);
    const entries = Array.isArray(dzChart?.data) ? dzChart.data : [];
    return entries.map(item => {
      const cover = item.album?.cover_xl || item.album?.cover_big || item.album?.cover_medium || '';
      return {
        id: item.id ? `dz-${item.id}` : '',
        title: item.title || 'Untitled',
        artist: item.artist?.name || 'Unknown artist',
        thumbnail: cover,
        cover: cover,
        duration: Number(item.duration) || 0,
        platform: 'ytmusic',
        url: '',
        rank: item.rank
      };
    }).filter(t => t.title && (t.id || t.artist));
  } catch (_) {
    return [];
  }
}

async function checkNetConnectivity() {
  const tryReq = (urlStr, method = 'GET') => new Promise((resolve) => {
    try {
      const parsed = new URL(urlStr);
      const mod = parsed.protocol === 'http:' ? http : https;
      const req = mod.request(parsed, {
        method,
        timeout: 3500,
        headers: { 'User-Agent': 'Mozilla/5.0 (Riff)' }
      }, (res) => {
        res.resume();
        resolve(res.statusCode >= 200 && res.statusCode < 500);
      });
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
      req.on('error', () => {
        resolve(false);
      });
      req.end();
    } catch (_) {
      resolve(false);
    }
  });

  const checks = await Promise.all([
    tryReq('https://www.google.com/generate_204', 'HEAD'),
    tryReq('https://itunes.apple.com/search?term=a&limit=1', 'GET'),
    tryReq('https://api.deezer.com/chart/0/tracks?limit=1', 'GET')
  ]);
  return checks.some(Boolean);
}

const YT_PROFILE_CACHE_FILE = path.join(DATA_DIR, 'yt_profile.json');

async function fetchYoutubeAccountProfileFromCookies() {
  try {
    if (!hasYtLoginCookies()) return null;
    const origins = ['https://www.youtube.com', 'https://music.youtube.com'];
    for (const origin of origins) {
      const authHeaders = getYtAuthHeaders(origin);
      if (!authHeaders) continue;
      const clientName = origin.includes('music.') ? 'WEB_REMIX' : 'WEB';
      const clientVersion = origin.includes('music.') ? '1.20250101.01.00' : '2.20250101.00.00';
      const resp = await fetch(`${origin}/youtubei/v1/account/account_menu?prettyPrint=false`, {
        method: 'POST',
        headers: Object.assign({
          'Content-Type': 'application/json',
          'Referer': `${origin}/`,
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
        }, authHeaders),
        body: JSON.stringify({
          context: {
            client: { clientName, clientVersion, hl: 'en', gl: 'US' }
          }
        }),
        signal: AbortSignal.timeout(6000)
      });
      if (!resp.ok) continue;
      const data = await resp.json();
      let header = null;
      const walk = (node) => {
        if (!node || typeof node !== 'object' || header) return;
        if (node.activeAccountHeaderRenderer) {
          header = node.activeAccountHeaderRenderer;
          return;
        }
        for (const k of Object.keys(node)) walk(node[k]);
      };
      walk(data);
      if (header) {
        const name = header.accountName?.simpleText || (header.accountName?.runs && header.accountName.runs[0]?.text) || '';
        const handle = (header.channelHandle?.runs && header.channelHandle.runs[0]?.text) || header.email?.simpleText || '';
        const thumbs = header.accountPhoto?.thumbnails;
        const avatar = Array.isArray(thumbs) && thumbs.length > 0 ? thumbs[thumbs.length - 1].url : '';
        if (name || handle || avatar) {
          const profile = { name, handle, avatar, avatarUrl: avatar };
          try {
            fs.writeFileSync(YT_PROFILE_CACHE_FILE, JSON.stringify(profile), 'utf8');
          } catch (_) {}
          return profile;
        }
      }
    }
  } catch (_) {}
  try {
    if (fs.existsSync(YT_PROFILE_CACHE_FILE)) {
      const cached = JSON.parse(fs.readFileSync(YT_PROFILE_CACHE_FILE, 'utf8'));
      if (cached && (cached.name || cached.handle || cached.avatar)) return cached;
    }
  } catch (_) {}
  return null;
}

const serverCountryChartCache = new Map();

function ytmBrowseRequest(reqBody, timeoutMs = 4500) {
  const body = JSON.stringify(reqBody);
  const headers = {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
    'Origin': 'https://music.youtube.com',
    'Referer': 'https://music.youtube.com/',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  };
  if (serverActiveProxy && typeof global.riffSessionFetch === 'function') {
    return global.riffSessionFetch('https://music.youtube.com/youtubei/v1/browse?prettyPrint=false', {
      method: 'POST',
      headers,
      body,
      signal: AbortSignal.timeout(timeoutMs)
    }).then(r => (r && r.ok ? r.json() : null)).catch(() => null);
  }
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    try {
      const req = https.request({
        hostname: 'music.youtube.com',
        path: '/youtubei/v1/browse?prettyPrint=false',
        method: 'POST',
        agent: keepAliveHttpsAgentV4,
        timeout: timeoutMs,
        headers
      }, (res) => {
        if (res.statusCode < 200 || res.statusCode >= 300) { res.resume(); return done(null); }
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', c => { raw += c; });
        res.on('end', () => { try { done(JSON.parse(raw)); } catch (_) { done(null); } });
      });
      req.setTimeout(timeoutMs, () => { req.destroy(); done(null); });
      req.on('error', () => done(null));
      req.write(body);
      req.end();
    } catch (_) {
      done(null);
    }
  });
}

function parseYtmChartItems(json) {
  const tracks = [];
  const chartPlaylists = [];
  const seenVid = new Set();
  const seenPl = new Set();

  const textOf = (node) => {
    if (!node) return '';
    if (typeof node === 'string') return node;
    if (node.simpleText) return node.simpleText;
    if (Array.isArray(node.runs)) return node.runs.map(r => (r && r.text) || '').join('');
    return '';
  };

  const walk = (node, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 25) return;
    if (node.musicResponsiveListItemRenderer) {
      const r = node.musicResponsiveListItemRenderer;
      const cols = r.flexColumns || [];
      const runsOf = (i) => (cols[i]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs) || [];
      const overlay = r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer;
      const vid = r.playlistItemData?.videoId || overlay?.playNavigationEndpoint?.watchEndpoint?.videoId;
      if (vid && /^[\w-]{11}$/.test(vid) && !seenVid.has(vid)) {
        seenVid.add(vid);
        const title = runsOf(0).map(x => x.text).join('').trim();
        const segs = [];
        let cur = [];
        for (const run of runsOf(1)) {
          if (run.text === ' • ') { segs.push(cur.join('').trim()); cur = []; }
          else cur.push(run.text);
        }
        segs.push(cur.join('').trim());
        const clean = segs.filter(s => s && !/^(song|video)$/i.test(s));
        let duration = 0;
        let viewsText = '';
        for (const s of [...clean]) {
          const d = parseYtmDuration(s);
          if (d > 0) duration = d;
          else if (/views|plays|просмотр|перегляд/i.test(s)) {
            viewsText = s.replace(/\s*(views|plays|просмотров|переглядів).*/i, '').trim();
          }
        }
        const artist = (clean[0] || '').replace(/\s*-\s*Topic$/i, '').trim();
        const thumbs = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        let thumb = thumbs.length ? thumbs[thumbs.length - 1].url : `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
        thumb = thumb.replace(/=w\d+-h\d+[^&]*$/, '=w544-h544');
        const isExplicit = Boolean(
          r.badges && r.badges.some(b => b.musicInlineBadgeRenderer?.icon?.iconType === 'MUSIC_EXPLICIT_BADGE')
        );
        if (title) {
          tracks.push({
            id: vid,
            title,
            artist: artist || 'Unknown Artist',
            duration: duration || 0,
            thumbnail: thumb,
            cover: thumb,
            url: `https://www.youtube.com/watch?v=${vid}`,
            platform: 'ytmusic',
            listenersText: viewsText || '',
            isExplicit
          });
        }
      }
    }
    if (node.musicTwoRowItemRenderer) {
      const t = node.musicTwoRowItemRenderer;
      const bId = t.navigationEndpoint?.browseEndpoint?.browseId;
      const pTitle = textOf(t.title).trim();
      if (bId && /^(VL|PL|RDCLAK)/.test(bId) && !seenPl.has(bId)) {
        seenPl.add(bId);
        chartPlaylists.push({ browseId: bId.startsWith('VL') ? bId : `VL${bId}`, title: pTitle });
      }
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
    } else {
      for (const k of Object.keys(node)) walk(node[k], depth + 1);
    }
  };
  walk(json, 0);
  return { tracks, chartPlaylists };
}

async function fetchYtmCountryChart(country) {
  const cc = String(country || 'us').toLowerCase();
  const gl = cc === 'global' ? 'ZZ' : cc.toUpperCase();
  const body = {
    context: {
      client: {
        clientName: 'WEB_REMIX',
        clientVersion: YTM_CLIENT_VERSION,
        hl: 'en',
        gl: gl === 'ZZ' ? 'US' : gl
      }
    },
    browseId: 'FEmusic_charts',
    formData: { selectedValues: [gl] }
  };

  const json = await ytmBrowseRequest(body, 8000);
  if (!json) return [];

  const parsed = parseYtmChartItems(json);
  let tracks = parsed.tracks || [];

  if (parsed.chartPlaylists.length > 0) {
    const preferred = parsed.chartPlaylists.find(p => /top\s*(?:100\s*)?songs|top\s*songs/i.test(p.title))
      || parsed.chartPlaylists.find(p => /trending/i.test(p.title))
      || parsed.chartPlaylists[0];
    if (preferred && preferred.browseId) {
      const plJson = await ytmBrowseRequest({
        context: body.context,
        browseId: preferred.browseId
      }, 8000);
      if (plJson) {
        const plParsed = parseYtmChartItems(plJson);
        if (plParsed.tracks && plParsed.tracks.length > 0) {
          tracks = [...plParsed.tracks, ...tracks];
        }
      }
    }
  }

  return dedupeTrendingTracks(tracks);
}

const LASTFM_COUNTRY_NAMES = {
  ua: 'Ukraine',
  ru: 'Russian Federation',
  us: 'United States',
  gb: 'United Kingdom',
  de: 'Germany',
  fr: 'France',
  pl: 'Poland',
  kz: 'Kazakhstan',
  jp: 'Japan',
  kr: 'Korea, Republic of',
  br: 'Brazil',
  es: 'Spain',
  it: 'Italy',
  tr: 'Turkey'
};

async function resolveChartTrackPairs(pairs) {
  const cleanPairs = (Array.isArray(pairs) ? pairs : []).slice(0, 28);
  const resolved = await Promise.all(cleanPairs.map(async (p, i) => {
    const q = `${p.artist} - ${p.title}`.trim();
    const hits = await ytmusicSearch(q, { limit: 5, timeoutMs: 3200, maxRetries: 0, fallback: false }).catch(() => []);
    let hit = null;
    let bestScore = -Infinity;
    for (const h of (hits || [])) {
      if (!h || !h.id || !h.thumbnail) continue;
      const sc = scoreStreamCandidate(p.title, p.artist, 0, h);
      if (sc >= 45 && sc > bestScore) {
        bestScore = sc;
        hit = h;
      }
    }
    if (!hit) return null;
    const est = Math.max(200000, 3400000 - i * 45000);
    return {
      id: hit.id,
      title: p.title || hit.title,
      artist: p.artist || hit.artist,
      duration: Number(hit.duration) || 0,
      thumbnail: hit.thumbnail,
      cover: hit.thumbnail,
      searchQuery: q,
      url: hit.url || `https://www.youtube.com/watch?v=${hit.id}`,
      platform: 'ytmusic',
      listeners: est,
      listenersText: formatListeners(est),
      isExplicit: !!hit.isExplicit
    };
  }));
  return dedupeTrendingTracks(resolved.filter(Boolean));
}

async function fetchKworbChart(chartPath) {
  try {
    const fetched = await fetchHtmlWithRedirects(`https://kworb.net${chartPath}`, 3, 4500).catch(() => null);
    const html = fetched?.body || '';
    if (!html) return [];
    const matches = [
      ...html.matchAll(/<td class="text mp"><div>([\s\S]*?)<\/div><\/td>/gi),
      ...html.matchAll(/<td class="mp text"><div>([\s\S]*?)<\/div><\/td>/gi)
    ];
    const pairs = [];
    for (const m of matches) {
      const raw = decodeHtmlEntities(String(m[1] || '').replace(/<[^>]+>/g, '')).trim();
      const idx = raw.indexOf(' - ');
      if (idx <= 0) continue;
      const artist = raw.slice(0, idx).trim();
      const title = raw.slice(idx + 3).trim();
      if (artist && title) pairs.push({ artist, title });
      if (pairs.length >= 28) break;
    }
    if (!pairs.length) return [];
    return await resolveChartTrackPairs(pairs);
  } catch (_) {
    return [];
  }
}

async function fetchLastFmCountryChart(country) {
  const lfmCountry = LASTFM_COUNTRY_NAMES[country];
  if (!lfmCountry) return [];
  try {
    const urlStr = `https://ws.audioscrobbler.com/2.0/?method=geo.gettoptracks&country=${encodeURIComponent(lfmCountry)}&api_key=${DEFAULT_LFM_KEY}&format=json&limit=28`;
    const data = await httpGetJson(urlStr, 4000).catch(() => null);
    const list = Array.isArray(data?.tracks?.track) ? data.tracks.track : [];
    const pairs = list
      .filter(t => t && t.name && t.artist?.name)
      .map(t => ({ artist: String(t.artist.name).trim(), title: String(t.name).trim() }));
    if (!pairs.length) return [];
    return await resolveChartTrackPairs(pairs);
  } catch (_) {
    return [];
  }
}

async function fetchYandexRussiaChart() {
  const tracks = [];
  const pushYandexList = (items) => {
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const rawT = it?.track || it?.data?.track || (it?.title ? it : null);
      if (!rawT) continue;
      const norm = normalizeYandexTrack(rawT);
      if (!norm || !norm.title) continue;
      const est = Math.max(200000, 3400000 - tracks.length * 45000);
      tracks.push({
        id: 'ym_' + (rawT.id || tracks.length),
        title: norm.title,
        artist: norm.artist || 'Unknown artist',
        album: norm.album || '',
        duration: Number(norm.duration) || 0,
        thumbnail: norm.cover || norm.thumbnail || '',
        cover: norm.cover || norm.thumbnail || '',
        searchQuery: `${norm.artist || ''} - ${norm.title}`.trim(),
        platform: 'ytmusic',
        listeners: est,
        listenersText: formatListeners(est)
      });
    }
  };

  try {
    const [plData, chartData] = await Promise.all([
      httpGetJson(`${YANDEX_API}/users/yamusic-top/playlists/1076`, 4000, YANDEX_HEADERS).catch(() => null),
      httpGetJson(`${YANDEX_API}/landing3/chart`, 4000, YANDEX_HEADERS).catch(() => null)
    ]);
    if (Array.isArray(plData?.result?.tracks) && plData.result.tracks.length > 0) {
      pushYandexList(plData.result.tracks);
    } else if (Array.isArray(chartData?.result?.chart?.tracks) && chartData.result.chart.tracks.length > 0) {
      pushYandexList(chartData.result.chart.tracks);
    }
    if (tracks.length >= 10) return dedupeTrendingTracks(tracks);
  } catch (_) {}

  const kwTracks = await fetchKworbChart('/charts/apple_s/ru.html').catch(() => []);
  if (kwTracks && kwTracks.length >= 8) {
    return kwTracks;
  }

  const lfmRu = await fetchLastFmCountryChart('ru').catch(() => []);
  if (lfmRu && lfmRu.length > 0) {
    return lfmRu;
  }

  return dedupeTrendingTracks(tracks);
}

const RIFF_CHART_URL = 'https://raw.githubusercontent.com/rootscripts/riffchart/main/index.json';
const githubChartTrackCache = new Map();
let githubChartCache = { ts: 0, updatedAt: '', tracks: [] };
let githubChartInFlight = null;

async function resolveGithubChartEntry(entry) {
  const title = String(entry?.title || entry?.name || '').trim();
  const artist = String(entry?.artist || entry?.author || '').trim();
  if (!title) return null;
  const cacheKey = `${artist.toLowerCase()}::${title.toLowerCase()}`;
  const cached = githubChartTrackCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 6 * 60 * 60 * 1000) {
    return { ...cached.track };
  }
  const q = artist ? `${artist} - ${title}` : title;
  const rawId = String(entry?.videoId || entry?.id || '').trim();
  const urlMatch = typeof entry?.url === 'string' ? entry.url.match(/(?:[?&]v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/) : null;
  const directYtId = /^[a-zA-Z0-9_-]{11}$/.test(rawId) ? rawId : (urlMatch ? urlMatch[1] : '');
  const directCover = entry?.cover || entry?.thumbnail || entry?.image || entry?.artwork || entry?.artworkUrl || (directYtId ? `https://i.ytimg.com/vi/${directYtId}/hqdefault.jpg` : '');
  if (directYtId && directCover) {
    const fastTrack = {
      id: directYtId,
      title,
      artist: artist || 'Unknown artist',
      duration: Number(entry.duration) || 0,
      thumbnail: directCover,
      cover: directCover,
      searchQuery: q,
      url: `https://www.youtube.com/watch?v=${directYtId}`,
      platform: 'ytmusic',
      isExplicit: !!entry.isExplicit
    };
    githubChartTrackCache.set(cacheKey, { ts: Date.now(), track: fastTrack });
    boundMap(githubChartTrackCache, 300);
    return { ...fastTrack };
  }
  let hit = null;
  const ytmHits = await ytmusicSearch(q, { limit: 5, timeoutMs: 3200, maxRetries: 0, fallback: false }).catch(() => []);
  let bestScore = -Infinity;
  for (const cand of (Array.isArray(ytmHits) ? ytmHits : [])) {
    if (!cand || !cand.id) continue;
    const sc = scoreStreamCandidate(title, artist, Number(entry.duration) || 0, cand);
    if (sc >= 45 && sc > bestScore) {
      bestScore = sc;
      hit = cand;
    }
  }
  if (!hit && directCover) {
    const fallbackId = directYtId || ('gh_' + crypto.createHash('sha1').update(cacheKey).digest('hex').slice(0, 10));
    const fallbackTrack = {
      id: fallbackId,
      title,
      artist: artist || 'Unknown artist',
      duration: Number(entry.duration) || 0,
      thumbnail: directCover,
      cover: directCover,
      searchQuery: q,
      url: directYtId ? `https://www.youtube.com/watch?v=${directYtId}` : '',
      platform: 'ytmusic',
      isExplicit: !!entry.isExplicit
    };
    return fallbackTrack;
  }
  if (!hit || !hit.id) return null;
  const cover = hit.thumbnail || hit.cover || directCover || `https://i.ytimg.com/vi/${hit.id}/hqdefault.jpg`;
  const track = {
    id: hit.id,
    title: title || hit.title,
    artist: artist || hit.artist || 'Unknown artist',
    duration: Number(hit.duration) || Number(entry.duration) || 0,
    thumbnail: cover,
    cover,
    searchQuery: q,
    url: hit.url || `https://www.youtube.com/watch?v=${hit.id}`,
    platform: hit.platform || 'ytmusic',
    isExplicit: !!(hit.isExplicit || entry.isExplicit)
  };
  githubChartTrackCache.set(cacheKey, { ts: Date.now(), track });
  boundMap(githubChartTrackCache, 300);
  return { ...track };
}

const GITHUB_CHART_DISK_FILE = path.join(DATA_DIR, 'github-chart-cache.json');

function loadGithubChartCacheDisk() {
  try {
    if (fs.existsSync(GITHUB_CHART_DISK_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(GITHUB_CHART_DISK_FILE, 'utf8'));
      if (parsed && Array.isArray(parsed.tracks) && parsed.tracks.length > 0) {
        githubChartCache = {
          ts: Number(parsed.ts) || Date.now(),
          updatedAt: parsed.updatedAt || '',
          tracks: parsed.tracks
        };
        for (const tr of parsed.tracks) {
          if (tr && tr.title && tr.id && !String(tr.id).startsWith('gh_')) {
            const ck = `${String(tr.artist || '').toLowerCase()}::${String(tr.title || '').toLowerCase()}`;
            githubChartTrackCache.set(ck, { ts: Date.now(), track: tr });
          }
        }
      }
    }
  } catch (_) {}
}

function saveGithubChartCacheDisk(cacheObj) {
  try {
    if (cacheObj && Array.isArray(cacheObj.tracks) && cacheObj.tracks.length > 0) {
      fs.writeFileSync(GITHUB_CHART_DISK_FILE, JSON.stringify(cacheObj), 'utf8');
    }
  } catch (_) {}
}

loadGithubChartCacheDisk();

function decorateTopChartTracks(tracks) {
  const list = Array.isArray(tracks) ? tracks.slice(0, 50) : [];
  list.forEach((track, idx) => {
    if (!track.listenersText) {
      const listeners = getDeterministicListeners(track, idx, list.length);
      track.listeners = listeners;
      track.listenersText = formatListeners(listeners);
    }
    if (!track.cover && track.thumbnail) track.cover = track.thumbnail;
    if (!track.thumbnail && track.cover) track.thumbnail = track.cover;
    if (!track.platform) track.platform = 'ytmusic';
  });
  return list;
}

async function fetchGithubRiffChart() {
  const payload = await httpGetJson(RIFF_CHART_URL, 6500, {
    'Accept': 'application/json',
    'Cache-Control': 'no-cache'
  }).catch(() => null);
  const rawList = Array.isArray(payload)
    ? payload
    : (Array.isArray(payload?.tracks) ? payload.tracks : []);
  const updatedAt = (!Array.isArray(payload) && payload?.updatedAt) ? String(payload.updatedAt) : '';
  if (!rawList.length) return { updatedAt, tracks: [] };

  const seen = new Set();
  const entries = [];
  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i];
    if (!item || typeof item !== 'object') continue;
    const title = String(item.title || item.name || '').trim();
    const artist = String(item.artist || item.author || '').trim();
    if (!title) continue;
    const k = `${artist.toLowerCase()}::${title.toLowerCase()}`;
    if (seen.has(k)) continue;
    seen.add(k);
    entries.push({ ...item, title, artist });
    if (entries.length >= 50) break;
  }

  const fastBatchSize = Math.min(12, entries.length);
  const fastResults = await Promise.all(
    entries.slice(0, fastBatchSize).map(e => resolveGithubChartEntry(e).catch(() => null))
  );
  const initialTracks = decorateTopChartTracks(dedupeTrendingTracks(fastResults.filter(Boolean)));
  if (initialTracks.length > 0) {
    githubChartCache = { ts: Date.now(), updatedAt, tracks: initialTracks };
    saveGithubChartCacheDisk(githubChartCache);
  }

  if (entries.length > fastBatchSize) {
    const restEntries = entries.slice(fastBatchSize);
    (async () => {
      try {
        const restResults = new Array(restEntries.length).fill(null);
        let cursor = 0;
        const workerCount = Math.min(6, restEntries.length);
        const workers = Array.from({ length: workerCount }, async () => {
          while (cursor < restEntries.length) {
            const idx = cursor++;
            restResults[idx] = await resolveGithubChartEntry(restEntries[idx]).catch(() => null);
          }
        });
        await Promise.all(workers);
        const fullTracks = decorateTopChartTracks(dedupeTrendingTracks([...fastResults, ...restResults].filter(Boolean)));
        if (fullTracks.length >= initialTracks.length && fullTracks.length > 0) {
          githubChartCache = { ts: Date.now(), updatedAt, tracks: fullTracks };
          saveGithubChartCacheDisk(githubChartCache);
        }
      } catch (_) {}
    })();
  }

  return { updatedAt, tracks: initialTracks };
}

setTimeout(() => {
  if (!Array.isArray(githubChartCache.tracks) || githubChartCache.tracks.length < 15) {
    if (!githubChartInFlight) {
      githubChartInFlight = fetchGithubRiffChart().finally(() => {
        githubChartInFlight = null;
      });
    }
  }
}, 150).unref?.();

async function handleTopChart(req, res) {
  const parsedUrl = url.parse(req.url, true);
  const force = parsedUrl.query.force === '1' || parsedUrl.query.force === 'true';
  if (!force && Array.isArray(githubChartCache.tracks) && githubChartCache.tracks.length > 0 && Date.now() - githubChartCache.ts < 30 * 60 * 1000) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true, updatedAt: githubChartCache.updatedAt, tracks: githubChartCache.tracks }));
  }

  if (!githubChartInFlight) {
    githubChartInFlight = fetchGithubRiffChart().finally(() => {
      githubChartInFlight = null;
    });
  }

  const result = await Promise.race([
    githubChartInFlight,
    new Promise((resolve) => setTimeout(() => resolve({ updatedAt: '', tracks: [] }), 9000))
  ]);

  let tracks = Array.isArray(result?.tracks) ? result.tracks.slice(0, 50) : [];
  let updatedAt = result?.updatedAt || '';

  if (tracks.length === 0 && Array.isArray(githubChartCache.tracks) && githubChartCache.tracks.length > 0) {
    tracks = githubChartCache.tracks;
    updatedAt = githubChartCache.updatedAt;
  }

  tracks = decorateTopChartTracks(tracks);

  if (tracks.length > 0) {
    githubChartCache = { ts: Date.now(), updatedAt, tracks };
    saveGithubChartCacheDisk(githubChartCache);
  }

  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ success: true, updatedAt, tracks }));
}

const COMMUNITY_CACHE_FILE = path.join(DATA_DIR, 'community-playlists-cache.json');
const COMMUNITY_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const communityPlaylistsCache = new Map();
const communityPlaylistTracksCache = new Map();
const communityPlaylistTracksInFlight = new Map();

const COMMUNITY_SLOP_TITLE_RE = /(?:\btop\s*\d+\b|\bтоп\s*\d+\b|\bfor\s+car\b|\bв\s*машин[уе]\b|\bcar\s+(?:music|hits|bass|songs|mix|playlist)\b|\b(?:driving|road\s*trip)\s+(?:hits|music|songs)\b|\bbest\s+.*\b20[12]\d\b|\b20[12]\d\s+(?:old|hits|mix|best|songs|music|chill|phonk|tiktok)\b|\btik\s*tok\s*20[12]\d\b|\b(?:best\s+hits|hits|new\s+songs|viral\s+hits|chart)\s*20\d\d\b|\b(?:новинки|хиты|лучшие\s+песни|лучшие\s+хиты|сборник\s+хитов)\b|\bworkout\b|\bgym\s+(?:music|hits|beats)\b|\bfitness\b|\bтренировк|\bstudy\s+(?:beats|music|lofi)\b|\bfocus\s+music\b|\bдля\s+(?:уч[её]бы|работы|сна)\b|\brelax(?:ing|ation)?\b|\bsleep(?:ing)?\b|\bmeditation\b|\bрелакс\b|\blo-?fi\s+hip\s*hop\s+radio\b|\b24\/7\b|\bnon[\s-]?stop\b|\bmega\s*mix\b|\bbass\s*boosted\b|\bмузыка\s+в\s+машину\b|\bхиты\s+в\s+машину\b|\bclub\s+hits\b|\bparty\s+hits\b|\btik\s*tok\s+hits\b|\bai\s+(?:music|generated|hits)\b)/i;
const COMMUNITY_COLLISION_RE = /(?:\bo\.?s\.?t\.?\b|\boriginal\s+(?:game\s+|motion\s+picture\s+)?(?:soundtrack|score)\b|\bsoundtrack\b|\bgame\s+(?:music|theme|soundtrack|ost|audio|songs)\b|\bvideo\s*game\b|\bgameplay\b|\bboss\s+theme\b|\bbattle\s+theme\b|\bmenu\s+music\b|\bloading\s+screen\b|\bbgm\b|\bsfx\b|\bsound\s+effects?\b|\broulette\b|\bundertale\b|\bminecraft\b|\broblox\b|\bfnf\b|\bfriday\s+night\s+funkin\b|\bfnaf\b|\bgeometry\s+dash\b|\bterraria\b|\bgenshin\b|\bvalorant\b|\bfortnite\b|\bopening\s+theme\b|\bending\s+theme\b|\banime\s+(?:op|ed|opening|ending)\b|\bkaraoke\b|\b8[\s-]?bit\b|\bchiptune\b|\bringtone\b|\bpodcast\b|\baudiobook\b|\basmr\b|\bwhite\s+noise\b|\brain\s+sounds?\b|\btutorial\b|\breview\b|\breaction\b|\bwalkthrough\b|\bplaythrough\b|\bspeedrun\b|\btrailer\b|\bteaser\b|саундтрек|игров(?:ая|ой)\s+музык|меню\s+музык|босс\s+тем|из\s+игр[ы]?)/i;
const COMMUNITY_EDIT_NOISE_RE = /(?:\btik\s*tok\s*(?:slowed|sped|remix|hits|songs|edit)\b|\bslowed\s*(?:\+|&|and|n)?\s*reverb\b|\bsped\s*up\b|\bnightcore\b)/i;
const COMMUNITY_SLOP_AUTHOR_RE = /(?:\btop\s*\d+\b|\bcar\s+music\b|\bworkout\b|\bstudy\s+beats\b|\brelaxing\b|\bbass\s*boosted\b|\bnon[\s-]?stop\b|\bmega\s*mix\b|\bмузыка\s+в\s+машину\b|\bхиты\s+20\d\d\b|\bost\b|\bsoundtracks?\b|\bgaming\b)/i;
const COMMUNITY_AUTO_AUTHOR_RE = /^(?:youtube\s*music|youtube|various\s*artists|topic)$/i;

function getCommunityDayKey() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function hashCommunitySeed(str) {
  let h = 2166136261 >>> 0;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function seededCommunityShuffle(list, seedStr) {
  const arr = Array.isArray(list) ? list.slice() : [];
  let s = hashCommunitySeed(seedStr) || 1;
  const nextRand = () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function hasCommunityWordMatch(hay, term) {
  const cleanHay = String(hay || '').toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();
  const cleanTerm = String(term || '').toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!cleanHay || !cleanTerm || cleanTerm.length < 2) return false;
  return (` ${cleanHay} `).includes(` ${cleanTerm} `);
}

function isCommunityCollisionPlaylist(item, seedCorpus = '') {
  if (!item || !item.title) return true;
  const text = `${item.title || ''} ${item.author || ''} ${item.description || ''}`;
  const corpus = String(seedCorpus || '').toLowerCase();
  if (COMMUNITY_COLLISION_RE.test(text)) {
    const matches = text.toLowerCase().match(COMMUNITY_COLLISION_RE);
    const term = matches && matches[0] ? matches[0].trim() : '';
    if (!term || !corpus.includes(term)) return true;
  }
  if (COMMUNITY_EDIT_NOISE_RE.test(text)) {
    if (!COMMUNITY_EDIT_NOISE_RE.test(corpus)) return true;
  }
  return false;
}

function extractYtmText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.simpleText) return node.simpleText;
  if (Array.isArray(node.runs)) return node.runs.map(r => (r && r.text) || '').join('');
  return '';
}

function pickLargestThumbUrl(thumbs) {
  if (!Array.isArray(thumbs) || thumbs.length === 0) return '';
  let best = thumbs[thumbs.length - 1];
  let bestArea = (Number(best && best.width) || 0) * (Number(best && best.height) || 0);
  for (let i = 0; i < thumbs.length; i++) {
    const item = thumbs[i];
    if (!item || !item.url) continue;
    const area = (Number(item.width) || 0) * (Number(item.height) || 0);
    if (area >= bestArea) {
      best = item;
      bestArea = area;
    }
  }
  return (best && best.url) ? String(best.url) : '';
}

function upgradeGoogleThumbUrl(raw, size = 544) {
  if (!raw || typeof raw !== 'string') return '';
  let u = raw.trim();
  if (!u) return '';
  if (u[0] === '/' && u[1] === '/') u = 'https:' + u;
  if (/(?:googleusercontent\.com|ggpht\.com)/i.test(u)) {
    if (/=w\d+-h\d+/i.test(u)) {
      u = u.replace(/=w\d+-h\d+[^?&#]*/i, `=w${size}-h${size}-p-l90-rj`);
    } else if (/=s\d+/i.test(u)) {
      u = u.replace(/=s\d+([^?&#]*)/i, (_, rest) => {
        const flags = String(rest || '');
        return /(?:^|-)[cp](?:-|$)/i.test(flags) ? `=s${size}${flags}` : `=s${size}-p${flags}`;
      });
    } else if (!/=[^/?&#]+$/.test(u)) {
      u = u + `=w${size}-h${size}-p-l90-rj`;
    }
  } else {
    u = u.replace(/=w\d+-h\d+[^?&#]*/i, `=w${size}-h${size}-p-l90-rj`);
    u = u.replace(/=s\d+([^?&#]*)/i, (_, rest) => {
      const flags = String(rest || '');
      return /(?:^|-)[cp](?:-|$)/i.test(flags) ? `=s${size}${flags}` : `=s${size}-p${flags}`;
    });
  }
  if (/i\.ytimg\.com\/vi\/[^/]+\/(?:default|sddefault)\.jpg/i.test(u)) {
    u = u.replace(/\/(?:default|sddefault)\.jpg/i, '/hqdefault.jpg');
  }
  return u;
}

function normalizeYtmThumb(thumbs, size = 544) {
  if (!Array.isArray(thumbs) || thumbs.length === 0) return '';
  const googleThumbs = thumbs.filter(t => t && t.url && /(?:googleusercontent\.com|ggpht\.com)/i.test(String(t.url)));
  if (googleThumbs.length > 0) {
    return upgradeGoogleThumbUrl(pickLargestThumbUrl(googleThumbs), size);
  }
  const squareThumbs = thumbs.filter(t => t && t.url && Number(t.width) > 0 && Number(t.height) > 0 && Math.abs(Number(t.width) - Number(t.height)) <= 8);
  if (squareThumbs.length > 0) {
    return upgradeGoogleThumbUrl(pickLargestThumbUrl(squareThumbs), size);
  }
  const raw = pickLargestThumbUrl(thumbs);
  if (!raw) return '';
  return upgradeGoogleThumbUrl(raw, size);
}

function findAuthorAvatarInRenderer(node, coverUrl) {
  if (!node || typeof node !== 'object') return '';
  const directBuckets = [
    node.authorThumbnail && node.authorThumbnail.thumbnails,
    node.channelThumbnail && node.channelThumbnail.thumbnails,
    node.ownerThumbnail && node.ownerThumbnail.thumbnails,
    node.avatar && node.avatar.thumbnails,
    node.channelThumbnailSupportedRenderers && node.channelThumbnailSupportedRenderers.channelThumbnailWithLinkRenderer && node.channelThumbnailSupportedRenderers.channelThumbnailWithLinkRenderer.thumbnail && node.channelThumbnailSupportedRenderers.channelThumbnailWithLinkRenderer.thumbnail.thumbnails
  ];
  for (const list of directBuckets) {
    if (Array.isArray(list) && list.length > 0) {
      const raw = pickLargestThumbUrl(list);
      const u = upgradeGoogleThumbUrl(raw, 120);
      if (u && u !== coverUrl && raw !== coverUrl) return u;
    }
  }
  const seen = new Set();
  let found = '';
  const walk = (cur, depth) => {
    if (!cur || typeof cur !== 'object' || depth > 8 || found || seen.has(cur)) return;
    seen.add(cur);
    if (Array.isArray(cur)) {
      for (const item of cur) walk(item, depth + 1);
      return;
    }
    for (const k of Object.keys(cur)) {
      if (k === 'thumbnailRenderer' || k === 'thumbnail') continue;
      const val = cur[k];
      if (/avatar|author|channel|owner/i.test(k) && val && typeof val === 'object') {
        const list = Array.isArray(val.thumbnails) ? val.thumbnails : (val.thumbnail && Array.isArray(val.thumbnail.thumbnails) ? val.thumbnail.thumbnails : null);
        if (list && list.length > 0) {
          const raw = pickLargestThumbUrl(list);
          const u = upgradeGoogleThumbUrl(raw, 120);
          if (u && u !== coverUrl && raw !== coverUrl) {
            found = u;
            return;
          }
        }
      }
      walk(val, depth + 1);
    }
  };
  walk(node, 0);
  return found;
}

function parseCommunitySubtitle(runs) {
  const segs = [];
  let cur = [];
  for (const run of (Array.isArray(runs) ? runs : [])) {
    const txt = (run && run.text) || '';
    if (txt === ' • ' || txt === ' · ') {
      const joined = cur.join('').trim();
      if (joined) segs.push(joined);
      cur = [];
    } else {
      cur.push(txt);
    }
  }
  const tail = cur.join('').trim();
  if (tail) segs.push(tail);
  let author = '';
  let views = '';
  for (const s of segs) {
    if (!s || /^(?:playlist|community\s+playlist|public\s+playlist|album|ep|single|song|video)$/i.test(s)) continue;
    if (/\b(?:views?|plays?|listeners?)\b|просмотр|перегляд/i.test(s)) {
      if (!views) views = s;
      continue;
    }
    if (/^\d+\s*(?:songs?|tracks?|videos?|трек|пес|піс)/i.test(s)) continue;
    if (!author) author = s;
  }
  return { author, views };
}

function extractCommunityPlaylistItem(wrap) {
  if (!wrap || typeof wrap !== 'object') return null;
  const twoRow = wrap.musicTwoRowItemRenderer;
  const resp = wrap.musicResponsiveListItemRenderer;
  if (twoRow) {
    const browseIdRaw = (twoRow.navigationEndpoint && twoRow.navigationEndpoint.browseEndpoint && twoRow.navigationEndpoint.browseEndpoint.browseId)
      || (twoRow.title && Array.isArray(twoRow.title.runs) && twoRow.title.runs[0] && twoRow.title.runs[0].navigationEndpoint && twoRow.title.runs[0].navigationEndpoint.browseEndpoint && twoRow.title.runs[0].navigationEndpoint.browseEndpoint.browseId)
      || '';
    if (!/^(?:VL)?PL[a-zA-Z0-9_-]{8,}$/.test(browseIdRaw)) return null;
    const browseId = browseIdRaw.startsWith('VL') ? browseIdRaw : ('VL' + browseIdRaw);
    const playlistId = browseId.slice(2);
    const title = extractYtmText(twoRow.title).trim();
    if (!title) return null;
    const { author, views } = parseCommunitySubtitle(twoRow.subtitle && twoRow.subtitle.runs);
    const thumbArr = (twoRow.thumbnailRenderer && twoRow.thumbnailRenderer.musicThumbnailRenderer && twoRow.thumbnailRenderer.musicThumbnailRenderer.thumbnail && twoRow.thumbnailRenderer.musicThumbnailRenderer.thumbnail.thumbnails)
      || (twoRow.thumbnailRenderer && twoRow.thumbnailRenderer.croppedSquareThumbnailRenderer && twoRow.thumbnailRenderer.croppedSquareThumbnailRenderer.thumbnail && twoRow.thumbnailRenderer.croppedSquareThumbnailRenderer.thumbnail.thumbnails)
      || [];
    const thumbnail = normalizeYtmThumb(thumbArr, 544);
    const authorAvatar = findAuthorAvatarInRenderer(twoRow, thumbnail);
    return {
      playlistId,
      browseId,
      title,
      author: author || 'Community',
      authorAvatar,
      views,
      thumbnail,
      thumbnails: thumbnail ? [thumbnail] : []
    };
  }
  if (resp) {
    const browseIdRaw = (resp.navigationEndpoint && resp.navigationEndpoint.browseEndpoint && resp.navigationEndpoint.browseEndpoint.browseId) || '';
    if (!/^(?:VL)?PL[a-zA-Z0-9_-]{8,}$/.test(browseIdRaw)) return null;
    const browseId = browseIdRaw.startsWith('VL') ? browseIdRaw : ('VL' + browseIdRaw);
    const playlistId = browseId.slice(2);
    const cols = resp.flexColumns || [];
    const runsOf = (i) => (cols[i] && cols[i].musicResponsiveListItemFlexColumnRenderer && cols[i].musicResponsiveListItemFlexColumnRenderer.text && cols[i].musicResponsiveListItemFlexColumnRenderer.text.runs) || [];
    const title = runsOf(0).map(x => x.text).join('').trim();
    if (!title) return null;
    const { author, views } = parseCommunitySubtitle(runsOf(1));
    const thumbArr = (resp.thumbnail && resp.thumbnail.musicThumbnailRenderer && resp.thumbnail.musicThumbnailRenderer.thumbnail && resp.thumbnail.musicThumbnailRenderer.thumbnail.thumbnails)
      || (resp.thumbnail && resp.thumbnail.croppedSquareThumbnailRenderer && resp.thumbnail.croppedSquareThumbnailRenderer.thumbnail && resp.thumbnail.croppedSquareThumbnailRenderer.thumbnail.thumbnails)
      || [];
    const thumbnail = normalizeYtmThumb(thumbArr, 544);
    const authorAvatar = findAuthorAvatarInRenderer(resp, thumbnail);
    return {
      playlistId,
      browseId,
      title,
      author: author || 'Community',
      authorAvatar,
      views,
      thumbnail,
      thumbnails: thumbnail ? [thumbnail] : []
    };
  }
  return null;
}

function normalizeCommunityTitleKey(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isCommunityPlaylistSlop(item) {
  if (!item || !item.title) return true;
  if (COMMUNITY_SLOP_TITLE_RE.test(item.title)) return true;
  if (item.author && COMMUNITY_SLOP_AUTHOR_RE.test(item.author)) return true;
  return false;
}

function parseCommunityViewsCount(str) {
  if (typeof str === 'number' && Number.isFinite(str)) return Math.max(0, Math.round(str));
  if (!str) return 0;
  const s = String(str).replace(/[\u00a0\u202f]+/g, ' ').trim();
  if (!s) return 0;
  const spacedInt = s.match(/^(\d{1,3}(?:[\s,]\d{3})+)\b/);
  if (spacedInt) {
    const val = parseInt(spacedInt[1].replace(/[\s,]/g, ''), 10);
    return Number.isFinite(val) ? val : 0;
  }
  const m = s.match(/(\d+(?:[.,]\d+)?)\s*([kmb]|тыс\.?|тис\.?|млн\.?|млрд\.?)?/i);
  if (!m) return 0;
  const num = parseFloat(m[1].replace(',', '.'));
  if (!Number.isFinite(num) || num <= 0) return 0;
  const suf = (m[2] || '').toLowerCase();
  if (suf === 'k' || suf.startsWith('тыс') || suf.startsWith('тис')) return Math.round(num * 1e3);
  if (suf === 'm' || suf.startsWith('млн')) return Math.round(num * 1e6);
  if (suf === 'b' || suf.startsWith('млрд')) return Math.round(num * 1e9);
  return Math.round(num);
}

function filterAndRankCommunityPlaylists(items, userArtists = [], userVibes = [], options = {}) {
  const realCreator = [];
  const genericCreator = [];
  const autoCreator = [];
  const seenIds = new Set();
  const seenTitles = new Set();
  const authorCounts = new Map();
  const artistPickCounts = new Map();
  const excludeIds = options && options.excludeIds instanceof Set ? options.excludeIds : new Set();
  const seedCorpus = options && options.seedCorpus ? String(options.seedCorpus) : [...userArtists, ...userVibes].join(' ');
  const dayKey = (options && options.dayKey) || getCommunityDayKey();
  const pageOffset = Number(options && options.pageOffset) || 0;
  const artistTokens = (Array.isArray(userArtists) ? userArtists : [])
    .map(s => String(s || '').toLowerCase().trim())
    .filter(s => s.length >= 2);
  const vibeTokens = (Array.isArray(userVibes) ? userVibes : [])
    .map(s => String(s || '').toLowerCase().trim())
    .filter(s => s.length >= 2);

  for (const raw of (Array.isArray(items) ? items : [])) {
    if (!raw || !raw.playlistId || !raw.title || !raw.thumbnail) continue;
    if (!/^(?:VL)?PL[a-zA-Z0-9_-]{8,}$/.test(raw.browseId || raw.playlistId)) continue;
    if (isCommunityPlaylistSlop(raw)) continue;
    if (isCommunityCollisionPlaylist(raw, seedCorpus)) continue;
    const plId = String(raw.playlistId);
    const plIdLow = plId.toLowerCase();
    if (seenIds.has(plIdLow)) continue;
    const titleKey = normalizeCommunityTitleKey(raw.title);
    if (!titleKey || seenTitles.has(titleKey)) continue;

    const authorClean = String(raw.author || '').trim();
    const authorKey = authorClean.toLowerCase();
    const isAuto = COMMUNITY_AUTO_AUTHOR_RE.test(authorClean);
    const isGeneric = !authorClean || authorKey === 'community' || authorKey === 'unknown';

    if (!isGeneric && !isAuto) {
      const cnt = authorCounts.get(authorKey) || 0;
      if (cnt >= 2) continue;
      authorCounts.set(authorKey, cnt + 1);
    }

    const hay = `${raw.title} ${authorClean}`;
    let matchedArtist = raw._seedArtist ? String(raw._seedArtist).toLowerCase().trim() : '';
    let tasteBoost = 0;
    for (const tok of artistTokens) {
      if (hasCommunityWordMatch(hay, tok)) {
        tasteBoost += 4;
        if (!matchedArtist) matchedArtist = tok;
        break;
      }
    }
    for (const tok of vibeTokens) {
      if (hasCommunityWordMatch(hay, tok)) {
        tasteBoost += 2;
        break;
      }
    }
    if (raw._verifiedMatch) tasteBoost += 3;
    if (raw.authorAvatar) tasteBoost += 1;

    seenIds.add(plIdLow);
    seenTitles.add(titleKey);

    const viewCount = parseCommunityViewsCount(raw.viewCount || raw.views);
    const isRecentlyShown = excludeIds.has(plIdLow) || excludeIds.has(String(raw.browseId || '').toLowerCase());
    const enriched = Object.assign({}, raw, {
      thumbnail: upgradeGoogleThumbUrl(raw.thumbnail, 544),
      thumbnails: [upgradeGoogleThumbUrl(raw.thumbnail, 544)],
      authorAvatar: raw.authorAvatar ? upgradeGoogleThumbUrl(raw.authorAvatar, 120) : '',
      viewCount,
      _seedArtistKey: matchedArtist,
      _tasteBoost: tasteBoost,
      _recent: isRecentlyShown
    });

    if (isAuto) autoCreator.push(enriched);
    else if (isGeneric) genericCreator.push(enriched);
    else realCreator.push(enriched);
  }

  const pickDiversePool = (arr) => {
    const fresh = [];
    const recent = [];
    for (const it of arr) {
      if (it._recent) recent.push(it);
      else fresh.push(it);
    }
    const buildMixedOrder = (bucket, tag) => {
      if (bucket.length === 0) return [];
      const matched = bucket.filter(it => (it._tasteBoost || 0) >= 2);
      const other = bucket.filter(it => (it._tasteBoost || 0) < 2);
      const mixTier = (tier, subTag) => {
        if (tier.length === 0) return [];
        const sorted = tier.slice().sort((a, b) => {
          const tb = (b._tasteBoost || 0) - (a._tasteBoost || 0);
          if (tb !== 0) return tb;
          return (b.viewCount || 0) - (a.viewCount || 0);
        });
        const popularCut = Math.max(1, Math.ceil(sorted.length * 0.45));
        const popular = seededCommunityShuffle(sorted.slice(0, popularCut), `${dayKey}|${pageOffset}|pop|${tag}|${subTag}`);
        const midTier = seededCommunityShuffle(sorted.slice(popularCut), `${dayKey}|${pageOffset}|mid|${tag}|${subTag}`);
        const interleaved = [];
        let pi = 0;
        let mi = 0;
        while (pi < popular.length || mi < midTier.length) {
          if (pi < popular.length) interleaved.push(popular[pi++]);
          if (pi < popular.length) interleaved.push(popular[pi++]);
          if (mi < midTier.length) interleaved.push(midTier[mi++]);
        }
        return interleaved;
      };
      return [...mixTier(matched, 'm'), ...mixTier(other, 'o')];
    };
    const ordered = [...buildMixedOrder(fresh, 'fresh'), ...buildMixedOrder(recent, 'recent')];
    const capped = [];
    const overflow = [];
    for (const item of ordered) {
      const aKey = item._seedArtistKey || '';
      if (aKey) {
        const curCnt = artistPickCounts.get(aKey) || 0;
        if (curCnt >= 2) {
          overflow.push(item);
          continue;
        }
        artistPickCounts.set(aKey, curCnt + 1);
      }
      capped.push(item);
    }
    return [...capped, ...overflow].slice(0, 20).map(item => {
      const copy = Object.assign({}, item);
      delete copy._tasteBoost;
      delete copy._seedArtistKey;
      delete copy._seedArtist;
      delete copy._recent;
      delete copy._verifiedMatch;
      return copy;
    });
  };

  const preferred = [...realCreator, ...genericCreator];
  const pool = preferred.length >= 6 ? preferred : [...preferred, ...autoCreator];
  return pickDiversePool(pool);
}

function extractFromCommunityShelf(json) {
  const found = [];
  const seenIds = new Set();
  const walk = (node, depth) => {
    if (!node || typeof node !== 'object' || depth > 22) return;
    const shelf = node.musicCarouselShelfRenderer || node.musicShelfRenderer;
    if (shelf) {
      const headerText = extractYtmText(
        (shelf.header && shelf.header.musicCarouselShelfBasicHeaderRenderer && shelf.header.musicCarouselShelfBasicHeaderRenderer.title)
        || shelf.title
      ).trim();
      if (/from\s+the\s+community|community\s+playlists?|от\s+сообщества|плейлисты\s+сообщества|від\s+спільноти/i.test(headerText)) {
        const items = Array.isArray(shelf.contents) ? shelf.contents : [];
        for (const item of items) {
          const parsed = extractCommunityPlaylistItem(item);
          if (parsed && !seenIds.has(parsed.playlistId)) {
            seenIds.add(parsed.playlistId);
            found.push(parsed);
          }
        }
      }
    }
    if (Array.isArray(node)) {
      for (const it of node) walk(it, depth + 1);
    } else {
      for (const k of Object.keys(node)) walk(node[k], depth + 1);
    }
  };
  walk(json, 0);
  return found;
}

function extractNextContinuationToken(json) {
  const fromHome = json && json.contents && json.contents.singleColumnBrowseResultsRenderer && json.contents.singleColumnBrowseResultsRenderer.tabs && json.contents.singleColumnBrowseResultsRenderer.tabs[0] && json.contents.singleColumnBrowseResultsRenderer.tabs[0].tabRenderer && json.contents.singleColumnBrowseResultsRenderer.tabs[0].tabRenderer.content && json.contents.singleColumnBrowseResultsRenderer.tabs[0].tabRenderer.content.sectionListRenderer && json.contents.singleColumnBrowseResultsRenderer.tabs[0].tabRenderer.content.sectionListRenderer.continuations && json.contents.singleColumnBrowseResultsRenderer.tabs[0].tabRenderer.content.sectionListRenderer.continuations[0] && json.contents.singleColumnBrowseResultsRenderer.tabs[0].tabRenderer.content.sectionListRenderer.continuations[0].nextContinuationData && json.contents.singleColumnBrowseResultsRenderer.tabs[0].tabRenderer.content.sectionListRenderer.continuations[0].nextContinuationData.continuation;
  if (fromHome) return fromHome;
  const fromCont = json && json.continuationContents && json.continuationContents.sectionListContinuation && json.continuationContents.sectionListContinuation.continuations && json.continuationContents.sectionListContinuation.continuations[0] && json.continuationContents.sectionListContinuation.continuations[0].nextContinuationData && json.continuationContents.sectionListContinuation.continuations[0].nextContinuationData.continuation;
  if (fromCont) return fromCont;
  let token = '';
  const walk = (node, depth) => {
    if (!node || typeof node !== 'object' || depth > 14 || token) return;
    if (node.nextContinuationData && node.nextContinuationData.continuation) {
      token = node.nextContinuationData.continuation;
      return;
    }
    if (node.continuationItemRenderer && node.continuationItemRenderer.continuationEndpoint && node.continuationItemRenderer.continuationEndpoint.continuationCommand && node.continuationItemRenderer.continuationEndpoint.continuationCommand.token) {
      token = node.continuationItemRenderer.continuationEndpoint.continuationCommand.token;
      return;
    }
    if (Array.isArray(node)) {
      for (const it of node) walk(it, depth + 1);
    } else {
      for (const k of Object.keys(node)) walk(node[k], depth + 1);
    }
  };
  walk(json, 0);
  return token;
}

async function ytmAuthedBrowseRequest(payload, timeoutMs = 8000) {
  const authHeaders = typeof getYtAuthHeaders === 'function' ? getYtAuthHeaders('https://music.youtube.com') : null;
  if (!authHeaders) {
    return ytmBrowseRequest(payload, timeoutMs);
  }
  const headers = Object.assign({
    'Content-Type': 'application/json',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'Referer': 'https://music.youtube.com/'
  }, authHeaders);
  try {
    const resp = await fetch('https://music.youtube.com/youtubei/v1/browse?prettyPrint=false', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!resp.ok) return ytmBrowseRequest(payload, timeoutMs);
    return await resp.json();
  } catch (_) {
    return ytmBrowseRequest(payload, timeoutMs);
  }
}

async function fetchCommunityPlaylistsFromHome(region = 'us') {
  const gl = region && region !== 'global' ? region.toUpperCase() : 'US';
  const ytmCtx = {
    client: {
      clientName: 'WEB_REMIX',
      clientVersion: YTM_CLIENT_VERSION,
      hl: 'en',
      gl: /^[A-Z]{2}$/.test(gl) ? gl : 'US'
    }
  };
  const collected = [];
  const seen = new Set();
  const addItems = (list) => {
    for (const item of list) {
      if (item && item.playlistId && !seen.has(item.playlistId)) {
        seen.add(item.playlistId);
        collected.push(item);
      }
    }
  };
  let page = await ytmAuthedBrowseRequest({ context: ytmCtx, browseId: 'FEmusic_home' }, 8000);
  if (!page) return [];
  addItems(extractFromCommunityShelf(page));
  let guard = 0;
  while (collected.length < 10 && guard < 2) {
    guard++;
    const token = extractNextContinuationToken(page);
    if (!token) break;
    page = await ytmAuthedBrowseRequest({ context: ytmCtx, continuation: token }, 7000);
    if (!page) break;
    addItems(extractFromCommunityShelf(page));
  }
  return collected;
}

function buildCommunityTasteQueries(artists, vibes, region, artistTracks = {}, pageOffset = 0) {
  const querySpecs = [];
  const seen = new Set();
  const addQ = (q, seedArtist = '', seedTrack = '') => {
    const clean = String(q || '').replace(/\s+/g, ' ').trim();
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) return;
    seen.add(key);
    querySpecs.push({ q: clean, seedArtist, seedTrack });
  };

  const uniqueArtists = [];
  const seenArt = new Set();
  for (const a of (Array.isArray(artists) ? artists : [])) {
    const clean = String(a || '').trim();
    const k = clean.toLowerCase();
    if (clean && !seenArt.has(k)) {
      seenArt.add(k);
      uniqueArtists.push(clean);
    }
    if (uniqueArtists.length >= 8) break;
  }

  const mods = ['mix', 'songs playlist', 'essentials', 'music mix', 'vibes playlist', 'radio playlist', 'best songs', 'collection'];
  const dayHash = hashCommunitySeed(getCommunityDayKey());
  const vibeList = Array.isArray(vibes) ? vibes.filter(Boolean) : [];

  for (let i = 0; i < uniqueArtists.length; i++) {
    const artist = uniqueArtists[i];
    const artKey = artist.toLowerCase();
    const trackList = Array.isArray(artistTracks[artKey]) ? artistTracks[artKey].filter(Boolean) : [];
    const trackPick = trackList.length > 0 ? trackList[(dayHash + pageOffset + i) % trackList.length] : '';
    const isSingleWord = artist.split(/\s+/).filter(Boolean).length === 1;
    const mod = mods[(dayHash + pageOffset + i) % mods.length];
    if (trackPick && !isSingleWord) {
      addQ(`${artist} ${trackPick} ${mod}`, artist, trackPick);
    } else if (isSingleWord && vibeList.length > 0 && ((dayHash + pageOffset + i) % 2 === 1)) {
      const vb = vibeList[(dayHash + pageOffset + i) % vibeList.length];
      addQ(`${artist} ${vb} playlist`, artist, '');
    } else {
      addQ(`${artist} ${mod}`, artist, '');
    }
    if (querySpecs.length >= 6) break;
  }

  if (querySpecs.length < 6 && vibeList.length > 0) {
    for (let i = 0; i < vibeList.length && querySpecs.length < 6; i++) {
      const mod = mods[(dayHash + pageOffset + i + 3) % mods.length];
      addQ(`${vibeList[i]} ${mod}`, '', '');
    }
  }

  if (querySpecs.length === 0) {
    const starterSeeds = ['ONDA ANDAR music mix', '2hollis vibes playlist', 'урал гайсин songs playlist'];
    for (const d of starterSeeds) addQ(d, '', '');
  }
  return querySpecs.slice(0, 6);
}

async function verifyCommunityPlaylistTracks(item, seedArtist, seedCorpus) {
  if (!item || !item.browseId) return { ok: true, matched: false };
  const rawKey = String(item.browseId).trim();
  const listId = rawKey.startsWith('VL') ? rawKey.slice(2) : rawKey;
  const vlId = 'VL' + listId;
  const cached = communityPlaylistTracksCache.get(listId);
  let tracks = null;
  if (cached && (Date.now() - cached.ts < COMMUNITY_CACHE_TTL_MS)) {
    const cachedTracks = cached.data && Array.isArray(cached.data.tracks) ? cached.data.tracks : (Array.isArray(cached.tracks) ? cached.tracks : null);
    if (cachedTracks) tracks = cachedTracks;
  }
  if (!tracks) {
    try {
      const json = await ytmBrowseRequest({
        context: {
          client: {
            clientName: 'WEB_REMIX',
            clientVersion: YTM_CLIENT_VERSION,
            hl: 'en',
            gl: 'US'
          }
        },
        browseId: vlId
      }, 2800);
      if (json) {
        const parsed = parseYtmPlaylistTracksFromBrowse(json);
        tracks = Array.isArray(parsed.tracks) ? parsed.tracks : [];
        if (tracks.length > 0) {
          communityPlaylistTracksCache.set(listId, {
            ts: Date.now(),
            data: {
              name: parsed.name || item.title || '',
              cover: parsed.cover || item.thumbnail || '',
              author: parsed.author || item.author || '',
              tracks
            }
          });
          boundMap(communityPlaylistTracksCache, 80);
        }
      }
    } catch (_) {
      return { ok: true, matched: false };
    }
  }
  if (!Array.isArray(tracks) || tracks.length === 0) return { ok: true, matched: false };
  const sample = tracks.slice(0, 12);
  let collisionHits = 0;
  let artistHits = 0;
  const targetLow = String(seedArtist || '').toLowerCase().trim();
  const corpus = String(seedCorpus || '').toLowerCase();
  for (const tr of sample) {
    const trText = `${tr.title || ''} ${tr.artist || ''}`;
    if (COMMUNITY_COLLISION_RE.test(trText)) {
      const m = trText.toLowerCase().match(COMMUNITY_COLLISION_RE);
      const term = m && m[0] ? m[0].trim() : '';
      if (!term || !corpus.includes(term)) collisionHits++;
    }
    if (targetLow && (hasCommunityWordMatch(tr.artist || '', targetLow) || hasCommunityWordMatch(tr.title || '', targetLow))) {
      artistHits++;
    }
  }
  if (collisionHits >= Math.max(2, Math.ceil(sample.length * 0.25))) {
    return { ok: false, matched: false };
  }
  if (targetLow && targetLow.split(/\s+/).length === 1 && artistHits === 0) {
    return { ok: false, matched: false };
  }
  return { ok: true, matched: artistHits > 0 };
}

async function fetchCommunityPlaylistsByQueries(querySpecs, seedCorpus = '') {
  const responses = await Promise.all(
    querySpecs.map(spec => ytmSearchRequest(spec.q, 'EgeKAQQoAEAB', 0, 7500, 1).catch(() => null))
  );
  const buckets = responses.map((json, idx) => {
    const spec = querySpecs[idx] || { q: '', seedArtist: '' };
    const out = [];
    if (!json) return out;
    const seenLocal = new Set();
    const walk = (node, depth) => {
      if (!node || typeof node !== 'object' || depth > 22) return;
      if (node.musicResponsiveListItemRenderer || node.musicTwoRowItemRenderer) {
        const parsed = extractCommunityPlaylistItem(node);
        if (parsed && parsed.thumbnail && !isCommunityPlaylistSlop(parsed) && !isCommunityCollisionPlaylist(parsed, seedCorpus) && !seenLocal.has(parsed.playlistId)) {
          seenLocal.add(parsed.playlistId);
          parsed._seedArtist = spec.seedArtist || '';
          out.push(parsed);
        }
        return;
      }
      if (Array.isArray(node)) {
        for (const it of node) walk(it, depth + 1);
      } else {
        for (const k of Object.keys(node)) walk(node[k], depth + 1);
      }
    };
    walk(json, 0);
    return out.slice(0, 5);
  });

  const merged = [];
  const seenIds = new Set();
  for (let i = 0; i < 5; i++) {
    for (const b of buckets) {
      const item = b[i];
      if (item && !seenIds.has(item.playlistId)) {
        seenIds.add(item.playlistId);
        merged.push(item);
      }
    }
  }

  const verifyTargets = [];
  for (const item of merged) {
    if (verifyTargets.length >= 6) break;
    if (item._seedArtist && item._seedArtist.split(/\s+/).filter(Boolean).length === 1) {
      verifyTargets.push(item);
    }
  }
  if (verifyTargets.length > 0) {
    const results = await Promise.allSettled(
      verifyTargets.map(item => verifyCommunityPlaylistTracks(item, item._seedArtist, seedCorpus))
    );
    const rejectedIds = new Set();
    results.forEach((res, idx) => {
      const target = verifyTargets[idx];
      if (!target) return;
      if (res.status === 'fulfilled' && res.value) {
        if (!res.value.ok) rejectedIds.add(target.playlistId);
        else if (res.value.matched) target._verifiedMatch = true;
      }
    });
    if (rejectedIds.size > 0) {
      return merged.filter(it => !rejectedIds.has(it.playlistId));
    }
  }
  return merged;
}

function readCommunityCacheDisk(cacheKey) {
  try {
    if (!fs.existsSync(COMMUNITY_CACHE_FILE)) return null;
    const raw = JSON.parse(fs.readFileSync(COMMUNITY_CACHE_FILE, 'utf8'));
    if (raw && raw.entries && typeof raw.entries === 'object') {
      const entry = raw.entries[cacheKey];
      if (entry && entry.ts && Array.isArray(entry.playlists) && entry.playlists.length > 0 && (Date.now() - entry.ts < COMMUNITY_CACHE_TTL_MS)) {
        return entry;
      }
    }
  } catch (_) {}
  return null;
}

function writeCommunityCacheDisk(cacheKey, entry) {
  try {
    let store = { entries: {} };
    if (fs.existsSync(COMMUNITY_CACHE_FILE)) {
      try {
        const prev = JSON.parse(fs.readFileSync(COMMUNITY_CACHE_FILE, 'utf8'));
        if (prev && prev.entries && typeof prev.entries === 'object') store = prev;
      } catch (_) {}
    }
    store.entries[cacheKey] = entry;
    const keys = Object.keys(store.entries);
    if (keys.length > 12) {
      keys.sort((a, b) => (store.entries[a]?.ts || 0) - (store.entries[b]?.ts || 0));
      for (let i = 0; i < keys.length - 12; i++) delete store.entries[keys[i]];
    }
    fs.writeFileSync(COMMUNITY_CACHE_FILE, JSON.stringify(store), 'utf8');
  } catch (_) {}
}

function shuffleCommunityPool(list) {
  const arr = Array.isArray(list) ? list.slice() : [];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

async function handleCommunityPlaylists(req, res) {
  const parsedUrl = url.parse(req.url, true);
  const q = parsedUrl.query || {};
  const forceRefresh = q.refresh === '1' || q.refresh === 'true';
  const pageOffset = Math.max(0, parseInt(q.page || '0', 10) || 0);
  const region = String(q.region || 'us').toLowerCase().replace(/[^a-z]/g, '') || 'us';
  const dayKey = getCommunityDayKey();
  const excludeIds = new Set(
    String(q.exclude || '')
      .split(/[,;|]/)
      .map(s => s.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 80)
  );
  const artistTracks = {};
  if (q.pairs) {
    try {
      const parsedPairs = JSON.parse(String(q.pairs));
      if (Array.isArray(parsedPairs)) {
        for (const pair of parsedPairs) {
          if (!pair || !pair.artist || !pair.track) continue;
          const ak = stripYoutubeTopic(String(pair.artist)).trim().toLowerCase();
          const tr = String(pair.track).trim();
          if (!ak || !tr) continue;
          if (!artistTracks[ak]) artistTracks[ak] = [];
          if (!artistTracks[ak].includes(tr)) artistTracks[ak].push(tr);
        }
      }
    } catch (_) {}
  }
  let rawArtists = String(q.artists || '')
    .split(/[,;|]/)
    .map(s => stripYoutubeTopic(s).trim())
    .filter(s => s && s.length >= 2 && !/^unknown\s+artist$/i.test(s))
    .slice(0, 12);
  const rawVibes = String(q.vibes || '')
    .split(/[,;|]/)
    .map(s => s.trim())
    .filter(s => s && s.length >= 2)
    .slice(0, 4);
  if (rawArtists.length === 0 && rawVibes.length === 0) {
    rawArtists = ['ONDA ANDAR', '2hollis', 'урал гайсин'];
  }
  const rotArr = (arr, step) => {
    if (arr.length <= 1 || !step) return arr;
    const off = step % arr.length;
    return arr.slice(off).concat(arr.slice(0, off));
  };
  const artists = rotArr(rawArtists, pageOffset + hashCommunitySeed(dayKey)).slice(0, 8);
  const vibes = rotArr(rawVibes, pageOffset + hashCommunitySeed(dayKey));
  const seedCorpus = [
    ...artists,
    ...vibes,
    ...Object.values(artistTracks).flat()
  ].join(' ');

  const tasteSeedStr = JSON.stringify({
    v: 4,
    dayKey,
    region,
    page: pageOffset % 6,
    artists: artists.map(a => a.toLowerCase()),
    vibes: vibes.map(v => v.toLowerCase())
  });
  const tasteHash = crypto.createHash('sha1').update(tasteSeedStr).digest('hex').slice(0, 12);
  const rankOpts = { excludeIds, seedCorpus, dayKey, pageOffset };

  if (!forceRefresh) {
    const mem = communityPlaylistsCache.get(tasteHash);
    if (mem && mem.dayKey === dayKey && Array.isArray(mem.playlists) && mem.playlists.length > 0 && (Date.now() - mem.ts < COMMUNITY_CACHE_TTL_MS)) {
      const reranked = filterAndRankCommunityPlaylists(mem.playlists, artists, vibes, rankOpts);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: true, tasteHash, dayKey, playlists: reranked.length > 0 ? reranked : mem.playlists }));
    }
    const disk = readCommunityCacheDisk(tasteHash);
    if (disk && disk.dayKey === dayKey && Array.isArray(disk.playlists) && disk.playlists.length > 0) {
      communityPlaylistsCache.set(tasteHash, disk);
      boundMap(communityPlaylistsCache, 16);
      const reranked = filterAndRankCommunityPlaylists(disk.playlists, artists, vibes, rankOpts);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: true, tasteHash, dayKey, playlists: reranked.length > 0 ? reranked : disk.playlists }));
    }
  }

  let playlists = [];
  try {
    const hasCookies = typeof hasYtLoginCookies === 'function' && hasYtLoginCookies();
    const querySpecs = buildCommunityTasteQueries(artists, vibes, region, artistTracks, pageOffset);
    const [homeRes, searchRes] = await Promise.allSettled([
      hasCookies ? fetchCommunityPlaylistsFromHome(region).catch(() => []) : Promise.resolve([]),
      fetchCommunityPlaylistsByQueries(querySpecs, seedCorpus).catch(() => [])
    ]);
    const homeList = homeRes.status === 'fulfilled' && Array.isArray(homeRes.value) ? homeRes.value : [];
    const searchList = searchRes.status === 'fulfilled' && Array.isArray(searchRes.value) ? searchRes.value : [];
    let combinedRaw = [...searchList, ...homeList];
    if (!hasCookies && combinedRaw.length < 4) {
      const anonHome = await fetchCommunityPlaylistsFromHome(region).catch(() => []);
      if (Array.isArray(anonHome) && anonHome.length > 0) {
        combinedRaw = [...combinedRaw, ...anonHome];
      }
    }
    playlists = filterAndRankCommunityPlaylists(combinedRaw, artists, vibes, rankOpts);
  } catch (_) {}

  playlists = (playlists || []).slice(0, 20);
  if (playlists.length > 0) {
    const entry = { ts: Date.now(), dayKey, tasteHash, playlists };
    communityPlaylistsCache.set(tasteHash, entry);
    boundMap(communityPlaylistsCache, 16);
    writeCommunityCacheDisk(tasteHash, entry);
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  return res.end(JSON.stringify({ success: true, tasteHash, dayKey, playlists }));
}

function parseYtmPlaylistTracksFromBrowse(json) {
  const result = { name: '', cover: '', author: '', tracks: [], continuation: '' };
  const seenIds = new Set();
  const walk = (node, depth) => {
    if (!node || typeof node !== 'object' || depth > 24) return;
    if (node.musicResponsiveHeaderRenderer) {
      const h = node.musicResponsiveHeaderRenderer;
      if (!result.name) result.name = extractYtmText(h.title).trim();
      if (!result.author) result.author = extractYtmText(h.straplineTextOne).trim();
      if (!result.cover) {
        const th = h.thumbnail && h.thumbnail.musicThumbnailRenderer && h.thumbnail.musicThumbnailRenderer.thumbnail && h.thumbnail.musicThumbnailRenderer.thumbnail.thumbnails;
        result.cover = normalizeYtmThumb(th);
      }
    }
    if (node.musicDetailHeaderRenderer) {
      const h = node.musicDetailHeaderRenderer;
      if (!result.name) result.name = extractYtmText(h.title).trim();
      if (!result.cover) {
        const th = h.thumbnail && h.thumbnail.croppedSquareThumbnailRenderer && h.thumbnail.croppedSquareThumbnailRenderer.thumbnail && h.thumbnail.croppedSquareThumbnailRenderer.thumbnail.thumbnails;
        result.cover = normalizeYtmThumb(th);
      }
    }
    if (node.musicResponsiveListItemRenderer) {
      const r = node.musicResponsiveListItemRenderer;
      const overlay = r.overlay && r.overlay.musicItemThumbnailOverlayRenderer && r.overlay.musicItemThumbnailOverlayRenderer.content && r.overlay.musicItemThumbnailOverlayRenderer.content.musicPlayButtonRenderer;
      const vid = (r.playlistItemData && r.playlistItemData.videoId)
        || (overlay && overlay.playNavigationEndpoint && overlay.playNavigationEndpoint.watchEndpoint && overlay.playNavigationEndpoint.watchEndpoint.videoId)
        || (r.doubleTapCommand && r.doubleTapCommand.watchEndpoint && r.doubleTapCommand.watchEndpoint.videoId);
      if (vid && /^[\w-]{11}$/.test(vid) && !seenIds.has(vid)) {
        seenIds.add(vid);
        const cols = r.flexColumns || [];
        const runsOf = (i) => (cols[i] && cols[i].musicResponsiveListItemFlexColumnRenderer && cols[i].musicResponsiveListItemFlexColumnRenderer.text && cols[i].musicResponsiveListItemFlexColumnRenderer.text.runs) || [];
        const rawTitle = runsOf(0).map(x => x.text).join('').trim();
        const segs = [];
        let cur = [];
        for (const run of runsOf(1)) {
          if (run.text === ' • ') {
            const j = cur.join('').trim();
            if (j) segs.push(j);
            cur = [];
          } else {
            cur.push(run.text || '');
          }
        }
        const last = cur.join('').trim();
        if (last) segs.push(last);
        const cleanSegs = segs.filter(s => s && !/^(?:song|video)$/i.test(s) && !/views?|plays?|просмотр/i.test(s));
        let duration = 0;
        const fixed = r.fixedColumns || [];
        if (fixed[0] && fixed[0].musicResponsiveListItemFixedColumnRenderer && fixed[0].musicResponsiveListItemFixedColumnRenderer.text) {
          duration = parseYtmDuration(extractYtmText(fixed[0].musicResponsiveListItemFixedColumnRenderer.text));
        }
        if (!duration && cleanSegs.length && parseYtmDuration(cleanSegs[cleanSegs.length - 1])) {
          duration = parseYtmDuration(cleanSegs.pop());
        }
        const rawArtist = stripYoutubeTopic(cleanSegs[0] || '');
        if (!rawTitle || /^(?:\[?\s*(?:deleted|private|unavailable)\s+video\s*\]?|удаленное\s+видео|личное\s+видео|видео\s+недоступно)$/i.test(rawTitle.trim())) return;
        const smart = parseSmartArtistAndTitle(rawTitle, rawArtist);
        if (!smart.title || (/^untitled$/i.test(smart.title.trim()) && (!smart.artist || /^unknown\s+artist$/i.test(smart.artist.trim())))) return;
        const ths = (r.thumbnail && r.thumbnail.musicThumbnailRenderer && r.thumbnail.musicThumbnailRenderer.thumbnail && r.thumbnail.musicThumbnailRenderer.thumbnail.thumbnails) || [];
        const thumb = normalizeYtmThumb(ths) || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
        const isExplicit = Boolean(
          (r.badges && r.badges.some(b => b.musicInlineBadgeRenderer && b.musicInlineBadgeRenderer.icon && b.musicInlineBadgeRenderer.icon.iconType === 'MUSIC_EXPLICIT_BADGE'))
          || isTextExplicit(smart.title)
        );
        result.tracks.push({
          id: vid,
          title: smart.title,
          artist: smart.artist,
          duration,
          thumbnail: thumb,
          cover: thumb,
          url: `https://www.youtube.com/watch?v=${vid}`,
          platform: 'ytmusic',
          isExplicit,
          isCached: false
        });
      }
      return;
    }
    if (node.playlistVideoRenderer) {
      const v = node.playlistVideoRenderer;
      const vid = v.videoId;
      if (vid && /^[\w-]{11}$/.test(vid) && !seenIds.has(vid)) {
        seenIds.add(vid);
        const rawTitle = extractYtmText(v.title) || 'untitled';
        const rawArtist = stripYoutubeTopic(extractYtmText(v.shortBylineText) || 'unknown artist');
        const smart = parseSmartArtistAndTitle(rawTitle, rawArtist);
        const duration = v.lengthSeconds ? (parseInt(v.lengthSeconds, 10) || 0) : parseYtmDuration(extractYtmText(v.lengthText));
        const thumb = normalizeYtmThumb(v.thumbnail && v.thumbnail.thumbnails) || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
        result.tracks.push({
          id: vid,
          title: smart.title,
          artist: smart.artist,
          duration,
          thumbnail: thumb,
          cover: thumb,
          url: `https://www.youtube.com/watch?v=${vid}`,
          platform: 'ytmusic',
          isExplicit: isTextExplicit(smart.title),
          isCached: false
        });
      }
      return;
    }
    if (!result.continuation) {
      if (node.nextContinuationData && node.nextContinuationData.continuation) {
        result.continuation = node.nextContinuationData.continuation;
      } else if (node.continuationItemRenderer && node.continuationItemRenderer.continuationEndpoint && node.continuationItemRenderer.continuationEndpoint.continuationCommand && node.continuationItemRenderer.continuationEndpoint.continuationCommand.token) {
        result.continuation = node.continuationItemRenderer.continuationEndpoint.continuationCommand.token;
      }
    }
    if (Array.isArray(node)) {
      for (const it of node) walk(it, depth + 1);
    } else {
      for (const k of Object.keys(node)) walk(node[k], depth + 1);
    }
  };
  walk(json, 0);
  if (!result.cover && result.tracks.length > 0) result.cover = result.tracks[0].thumbnail || '';
  return result;
}

async function fetchCommunityPlaylistTracks(rawId) {
  const clean = String(rawId || '').trim();
  if (!clean) return { name: '', cover: '', author: '', tracks: [] };
  const vlId = clean.startsWith('VL') ? clean : ('VL' + clean);
  const listId = vlId.slice(2);
  const cached = communityPlaylistTracksCache.get(listId);
  if (cached && (Date.now() - cached.ts < COMMUNITY_CACHE_TTL_MS)) {
    if (cached.data && Array.isArray(cached.data.tracks)) return cached.data;
    if (Array.isArray(cached.tracks)) {
      return {
        name: cached.name || '',
        cover: cached.cover || '',
        author: cached.author || '',
        tracks: cached.tracks
      };
    }
  }
  const existingFlight = communityPlaylistTracksInFlight.get(listId);
  if (existingFlight) return existingFlight;

  const task = (async () => {
    const ytmCtx = {
      client: {
        clientName: 'WEB_REMIX',
        clientVersion: YTM_CLIENT_VERSION,
        hl: 'en',
        gl: 'US'
      }
    };
    let parsed = { name: '', cover: '', author: '', tracks: [], continuation: '' };
    const json = await ytmBrowseRequest({ context: ytmCtx, browseId: vlId }, 6500);
    if (json) {
      parsed = parseYtmPlaylistTracksFromBrowse(json);
      if (parsed.continuation && parsed.tracks.length > 0 && parsed.tracks.length < 25) {
        const nextJson = await ytmBrowseRequest({ context: ytmCtx, continuation: parsed.continuation }, 3500);
        if (nextJson) {
          const more = parseYtmPlaylistTracksFromBrowse(nextJson);
          const seen = new Set(parsed.tracks.map(t => t.id));
          for (const tr of more.tracks) {
            if (tr && tr.id && !seen.has(tr.id)) {
              seen.add(tr.id);
              parsed.tracks.push(tr);
            }
          }
          parsed.continuation = '';
        }
      }
    }
    if (!parsed.tracks.length) {
      const fb = await fetchYoutubePlaylistDirect(listId, 'ytmusic').catch(() => null);
      if (fb && Array.isArray(fb.tracks) && fb.tracks.length > 0) {
        parsed = {
          name: parsed.name || fb.name || '',
          cover: parsed.cover || fb.cover || '',
          author: parsed.author || '',
          tracks: fb.tracks,
          continuation: ''
        };
      }
    }
    const data = {
      name: parsed.name || '',
      cover: parsed.cover || '',
      author: parsed.author || '',
      tracks: parsed.tracks || []
    };
    if (data.tracks.length > 0) {
      communityPlaylistTracksCache.set(listId, { ts: Date.now(), data });
      boundMap(communityPlaylistTracksCache, 80);
      if (parsed.continuation && parsed.tracks.length >= 25 && parsed.tracks.length < 150) {
        const bgToken = parsed.continuation;
        const baseData = data;
        ytmBrowseRequest({ context: ytmCtx, continuation: bgToken }, 5500).then((nextJson) => {
          if (!nextJson) return;
          const more = parseYtmPlaylistTracksFromBrowse(nextJson);
          if (!more || !Array.isArray(more.tracks) || more.tracks.length === 0) return;
          const merged = baseData.tracks.slice();
          const seen = new Set(merged.map(t => t.id));
          for (const tr of more.tracks) {
            if (tr && tr.id && !seen.has(tr.id)) {
              seen.add(tr.id);
              merged.push(tr);
            }
          }
          communityPlaylistTracksCache.set(listId, {
            ts: Date.now(),
            data: { ...baseData, tracks: merged }
          });
          boundMap(communityPlaylistTracksCache, 80);
        }).catch(() => {});
      }
    }
    return data;
  })().finally(() => {
    communityPlaylistTracksInFlight.delete(listId);
  });

  communityPlaylistTracksInFlight.set(listId, task);
  return task;
}

async function handleCommunityPlaylistTracks(req, res, rawId) {
  const clean = String(rawId || '').trim();
  if (!clean) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: false, error: 'Missing playlist id' }));
  }
  try {
    const data = await fetchCommunityPlaylistTracks(clean);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true, ...data }));
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: false, error: err && err.message ? err.message : 'Failed to load playlist tracks' }));
  }
}

function isIrrelevantRecommendationTrack(track, userArtists = []) {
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

function trackMatchesSeedArtist(track, seedArtist) {
  if (!track || !seedArtist) return false;
  const seedNorm = String(seedArtist || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!seedNorm) return false;
  const candArtist = stripYoutubeTopic(String(track.artist || '')).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  const candTitle = String(track.title || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (candArtist === seedNorm || candArtist.includes(seedNorm) || seedNorm.includes(candArtist)) return true;
  const seedTokens = seedNorm.split(' ').filter((t) => t.length >= 2);
  if (seedTokens.length > 0 && seedTokens.every((t) => candArtist.includes(t))) return true;
  if (seedTokens.length >= 2 && seedTokens.every((t) => candTitle.includes(t))) return true;
  return false;
}

async function handleTrending(req, res) {
  const parsed = new URL(req.url || '/', 'http://127.0.0.1');
  const region = String(parsed.searchParams.get('region') || 'us').toLowerCase().replace(/[^a-z]/g, '') || 'us';
  const artistsParam = String(parsed.searchParams.get('artists') || '').trim();
  const forceRefresh = parsed.searchParams.get('refresh') === '1';
  const userArtists = artistsParam
    ? artistsParam.split(/[,;|]/).map((a) => a.trim()).filter(Boolean)
    : [];
  const cacheKey = `${region}::${userArtists.slice(0, 6).map((a) => a.toLowerCase()).sort().join(',')}`;

  const cached = serverTrendingCache[cacheKey];
  if (!forceRefresh && cached && Array.isArray(cached.tracks) && cached.tracks.length > 0 && Date.now() - cached.ts < 30 * 60 * 1000) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, tracks: cached.tracks }));
    return;
  }

  const CIS_SCENE_ARTISTS = ['Платина', 'Toxi$', 'Kai Angel', '9mice', 'FRIENDLY THUG 52 NGG', 'ALBLAK 52', 'kizaru', 'OG Buda', 'MAYOT', 'тёмный принц', 'BUSHIDO ZHO', 'Heronwater', 'LOVV66', 'SODA LUV', 'SALUKI', 'Скриптонит', 'Три дня дождя', 'OBLADAET', 'Markul'];
  const GLOBAL_SCENE_ARTISTS = ['Playboi Carti', 'Ken Carson', 'Destroy Lonely', 'Yeat', 'Travis Scott', 'Don Toliver', 'Future', 'Metro Boomin', 'Central Cee', 'Kendrick Lamar', 'The Weeknd', 'Billie Eilish'];
  const isCis = (region === 'ru' || region === 'ua' || region === 'kz');
  const sceneList = isCis ? CIS_SCENE_ARTISTS : GLOBAL_SCENE_ARTISTS;

  const seedArtists = [];
  const seenArtists = new Set();
  for (const art of userArtists) {
    if (seedArtists.length >= 5) break;
    const norm = art.toLowerCase();
    if (!seenArtists.has(norm)) {
      seenArtists.add(norm);
      seedArtists.push(art);
    }
  }
  const shuffledScene = [...sceneList].sort(() => Math.random() - 0.5);
  for (const art of shuffledScene) {
    if (seedArtists.length >= 8) break;
    const norm = art.toLowerCase();
    if (!seenArtists.has(norm)) {
      seenArtists.add(norm);
      seedArtists.push(art);
    }
  }

  const results = await Promise.all(seedArtists.map(async (art) => {
    const hits = await ytmusicSearch(art, { limit: 6, timeoutMs: 3600, maxRetries: 0, fallback: false }).catch(() => []);
    return (Array.isArray(hits) ? hits : [])
      .filter((item) => item && item.id && item.thumbnail && trackMatchesSeedArtist(item, art))
      .map((item) => ({
        id: item.id,
        videoId: item.id,
        title: item.title || 'Untitled',
        artist: stripYoutubeTopic(item.artist || art) || art,
        thumbnail: item.thumbnail,
        cover: item.thumbnail,
        duration: Number(item.duration) || 0,
        searchQuery: `${art} - ${item.title || ''}`.trim(),
        platform: 'ytmusic',
        url: item.url || `https://www.youtube.com/watch?v=${item.id}`,
        isExplicit: Boolean(item.isExplicit)
      }));
  }));

  const rawPool = [];
  for (let i = 0; i < 6; i++) {
    for (const list of results) {
      if (list[i]) rawPool.push(list[i]);
    }
  }

  const seenKeys = new Set();
  const artistCounts = new Map();
  const filtered = [];
  for (const track of rawPool) {
    if (isIrrelevantRecommendationTrack(track, userArtists)) continue;
    const normArtist = String(track.artist || '').trim().toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const normTitle = String(track.title || '').trim().toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const key = `${normArtist}::${normTitle}`;
    if (!normTitle || seenKeys.has(key) || seenKeys.has(track.id)) continue;
    const cnt = artistCounts.get(normArtist) || 0;
    if (cnt >= 2) continue;
    seenKeys.add(key);
    seenKeys.add(track.id);
    artistCounts.set(normArtist, cnt + 1);
    filtered.push(track);
  }

  for (let i = filtered.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [filtered[i], filtered[j]] = [filtered[j], filtered[i]];
  }

  const tracks = filtered.slice(0, 28);
  tracks.forEach((track, idx) => {
    const est = Math.max(120000, 2800000 - idx * 65000);
    track.listeners = est;
    track.listenersText = typeof formatListeners === 'function' ? formatListeners(est) : '';
  });

  if (tracks.length > 0) {
    serverTrendingCache[cacheKey] = { ts: Date.now(), tracks };
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ success: true, tracks }));
}

async function handleFreshDrops(req, res) {
  const parsed = new URL(req.url || '/', 'http://127.0.0.1');
  const region = String(parsed.searchParams.get('region') || 'us').toLowerCase().replace(/[^a-z]/g, '') || 'us';
  const artistsParam = String(parsed.searchParams.get('artists') || '').trim();
  const excludeParam = String(parsed.searchParams.get('exclude') || '').trim();
  const forceRefresh = parsed.searchParams.get('refresh') === '1';

  const userArtists = artistsParam
    ? artistsParam.split(/[,;|]/).map((a) => a.trim()).filter(Boolean)
    : [];
  const excludedSet = new Set(
    excludeParam
      ? excludeParam.split(/[,;|]/).map((x) => x.trim().toLowerCase()).filter(Boolean)
      : []
  );

  const cacheKey = `${region}::${userArtists.slice(0, 8).map((a) => a.toLowerCase()).sort().join(',')}`;
  const cached = serverFreshDropsCache[cacheKey];
  if (!forceRefresh && cached && Array.isArray(cached.tracks) && cached.tracks.length >= 6 && Date.now() - cached.ts < 2 * 3600 * 1000) {
    const cleanCached = cached.tracks.filter((tr) => {
      if (!tr || !tr.id || isIrrelevantRecommendationTrack(tr, userArtists)) return false;
      const tid = String(tr.id).toLowerCase();
      const tkey = `${String(tr.artist || '').toLowerCase()}::${String(tr.title || '').toLowerCase()}`;
      return !excludedSet.has(tid) && !excludedSet.has(tkey);
    });
    if (cleanCached.length >= 6) {
      const copy = cleanCached.slice();
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, tracks: copy.slice(0, 20) }));
      return;
    }
  }

  const CIS_FALLBACK = ['Платина', 'SALUKI', 'Скриптонит', 'Kai Angel', 'MAYOT', 'Три дня дождя'];
  const GLOBAL_FALLBACK = ['The Weeknd', 'Kendrick Lamar', 'Travis Scott', 'Billie Eilish', 'Don Toliver', 'Frank Ocean'];
  const isCis = (region === 'ru' || region === 'ua' || region === 'kz');
  const fallbackPool = isCis ? CIS_FALLBACK : GLOBAL_FALLBACK;

  const seedArtists = [];
  const seenSeed = new Set();
  const rotatedUser = forceRefresh && userArtists.length > 1
    ? userArtists.slice().sort(() => Math.random() - 0.5)
    : userArtists;
  for (const art of rotatedUser) {
    if (seedArtists.length >= 6) break;
    const low = art.toLowerCase();
    if (!seenSeed.has(low)) {
      seenSeed.add(low);
      seedArtists.push(art);
    }
  }
  if (seedArtists.length < 3) {
    const shuffledFb = [...fallbackPool].sort(() => Math.random() - 0.5);
    for (const art of shuffledFb) {
      if (seedArtists.length >= 5) break;
      const low = art.toLowerCase();
      if (!seenSeed.has(low)) {
        seenSeed.add(low);
        seedArtists.push(art);
      }
    }
  }

  const perArtistTracks = await Promise.all(seedArtists.map(async (art) => {
    const [ytmHits, dzData] = await Promise.all([
      ytmusicSearch(art, { limit: 7, timeoutMs: 3600, maxRetries: 0, fallback: false }).catch(() => []),
      httpGetJson(`https://api.deezer.com/search?q=artist:"${encodeURIComponent(art)}"&limit=6`, 2800).catch(() => null)
    ]);

    const collected = [];
    const seenLocal = new Set();
    for (const item of (Array.isArray(ytmHits) ? ytmHits : [])) {
      if (!item || !item.id || !item.thumbnail) continue;
      if (!trackMatchesSeedArtist(item, art)) continue;
      const normKey = `${String(item.title || '').toLowerCase()}::${art.toLowerCase()}`;
      if (seenLocal.has(normKey)) continue;
      seenLocal.add(normKey);
      collected.push({
        id: item.id,
        videoId: item.id,
        title: item.title || 'Untitled',
        artist: stripYoutubeTopic(item.artist || art) || art,
        duration: Number(item.duration) || 0,
        thumbnail: item.thumbnail,
        cover: item.thumbnail,
        searchQuery: `${art} - ${item.title || ''}`.trim(),
        url: item.url || `https://www.youtube.com/watch?v=${item.id}`,
        platform: 'ytmusic',
        isExplicit: Boolean(item.isExplicit)
      });
    }

    const dzItems = (dzData && Array.isArray(dzData.data) ? dzData.data : []).slice(0, 4);
    const missingFromYtm = dzItems.filter((d) => {
      if (!d || !d.title || !d.artist || !d.artist.name) return false;
      if (!trackMatchesSeedArtist({ artist: d.artist.name, title: d.title }, art)) return false;
      const normKey = `${String(d.title || '').toLowerCase()}::${art.toLowerCase()}`;
      return !seenLocal.has(normKey);
    }).slice(0, 2);

    if (missingFromYtm.length > 0) {
      const resolvedExtra = await Promise.all(missingFromYtm.map(async (d) => {
        const q = `${d.artist.name} - ${d.title}`;
        const hits = await ytmusicSearch(q, { limit: 4, timeoutMs: 2800, maxRetries: 0, fallback: false }).catch(() => []);
        let best = null;
        let bestScore = -Infinity;
        for (const h of (Array.isArray(hits) ? hits : [])) {
          if (!h || !h.id || !h.thumbnail) continue;
          const sc = scoreStreamCandidate(d.title, d.artist.name, Number(d.duration) || 0, h);
          if (sc >= 45 && sc > bestScore) {
            bestScore = sc;
            best = h;
          }
        }
        if (!best) return null;
        return {
          id: best.id,
          videoId: best.id,
          title: d.title,
          artist: d.artist.name,
          duration: Number(best.duration) || Number(d.duration) || 0,
          thumbnail: best.thumbnail || (d.album && (d.album.cover_big || d.album.cover_medium)) || '',
          cover: best.thumbnail || (d.album && (d.album.cover_big || d.album.cover_medium)) || '',
          searchQuery: q,
          url: best.url || `https://www.youtube.com/watch?v=${best.id}`,
          platform: 'ytmusic',
          isExplicit: Boolean(best.isExplicit || d.explicit_lyrics)
        };
      }));
      for (const r of resolvedExtra) {
        if (r && r.id && r.thumbnail) collected.push(r);
      }
    }

    return collected;
  }));

  const pool = [];
  for (let i = 0; i < 8; i++) {
    for (const list of perArtistTracks) {
      if (list[i]) pool.push(list[i]);
    }
  }

  const seenIds = new Set();
  const seenKeys = new Set();
  const artistCount = new Map();
  const freshDrops = [];

  for (const tr of pool) {
    if (!tr || !tr.id || !tr.thumbnail) continue;
    if (isIrrelevantRecommendationTrack(tr, userArtists)) continue;
    const tid = String(tr.id).toLowerCase();
    const normArtist = String(tr.artist || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const normTitle = String(tr.title || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const pairKey = `${normArtist}::${normTitle}`;
    const rawPair = `${String(tr.artist || '').toLowerCase()}::${String(tr.title || '').toLowerCase()}`;
    if (!normTitle || seenIds.has(tid) || seenKeys.has(pairKey)) continue;
    if (excludedSet.has(tid) || excludedSet.has(pairKey) || excludedSet.has(rawPair)) continue;
    const cnt = artistCount.get(normArtist) || 0;
    if (cnt >= 3) continue;
    seenIds.add(tid);
    seenKeys.add(pairKey);
    artistCount.set(normArtist, cnt + 1);
    freshDrops.push(tr);
  }

  for (let i = freshDrops.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [freshDrops[i], freshDrops[j]] = [freshDrops[j], freshDrops[i]];
  }

  const finalList = freshDrops.slice(0, 24);
  if (finalList.length > 0) {
    serverFreshDropsCache[cacheKey] = { ts: Date.now(), tracks: finalList };
  }

  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ success: true, tracks: finalList }));
}

const STREAM_VARIANT_MARKERS = [
  'remix',
  'rmx',
  'nightcore',
  'daycore',
  'slowed',
  'sped up',
  'speed up',
  'karaoke',
  'instrumental',
  'backing track',
  'off vocal',
  'cover',
  'tribute',
  '8d',
  'lofi',
  'lo-fi',
  'chopped',
  'screwed',
  'bass boosted',
  'mashup',
  'megamix',
  'live',
  'concert',
  'acoustic',
  'tiny desk',
  'a capella',
  'acapella',
  'snippet',
  'last part',
  'extended',
  'slowed down',
  'sad version',
  'piano',
  'guitar',
  'violin',
  'music box',
  'chiptune',
  '8-bit',
  '8bit',
  'reaction',
  'review',
  'explained',
  'tutorial',
  'breakdown',
  '1 hour',
  '10 hours',
  'перевод',
  'на русском',
  'кавер',
  'минус',
  'караоке',
  'замедленная',
  'ускоренная',
  'лайв',
  'концерт',
  'акустика',
  'акустическая',
  'ремикс',
  'мешап',
  'буст',
  'отрывок',
  'сниппет',
  'слив',
  '歌ってみた',
  'リミックス'
];

const BAD_CHANNEL_MARKERS = [
  'karaoke', 'sing king', 'karafun', 'zzang', 'tribute', 'backing track',
  'instrumental', 'nightcore', '8d audio', 'piano cover', 'guitar cover',
  'lullaby', 'music box', 'караоке', 'минус', 'перевод', 'кавер'
];

const HARMLESS_TITLE_DECORATIONS = new Set([
  'official', 'audio', 'video', 'music', 'lyric', 'lyrics', 'visualizer', 'visualiser',
  'feat', 'ft', 'featuring', 'with', 'prod', 'by', 'explicit', 'clean', 'hq', 'hd', '4k',
  'uhd', 'remaster', 'remastered', 'version', 'ver', 'single', 'album', 'topic', 'vevo',
  'официальное', 'аудио', 'видео', 'клип', 'текст', 'слова'
]);

const STOPWORDS_MATCH = new Set(['a', 'an', 'the', 'of', 'in', 'on', 'to', 'for', 'by', 'is', 'it', 'and', 'or']);

const SOURCE_CYCLE_ORDER = ['ytmusic', 'soundcloud', 'youtube'];
const sourceCycleState = new Map();

function getSourceOrderForCycle(startSource) {
  const idx = SOURCE_CYCLE_ORDER.indexOf(startSource);
  if (idx === -1) return SOURCE_CYCLE_ORDER.slice();
  return [...SOURCE_CYCLE_ORDER.slice(idx), ...SOURCE_CYCLE_ORDER.slice(0, idx)];
}

function getNextCycleSource(prevSource) {
  const idx = SOURCE_CYCLE_ORDER.indexOf(prevSource);
  if (idx === -1) return 'soundcloud';
  return SOURCE_CYCLE_ORDER[(idx + 1) % SOURCE_CYCLE_ORDER.length];
}

function textHasVariantMarker(normStr, tokens, marker) {
  if (!normStr) return false;
  if (/[\u3040-\u30ff\u3400-\u9fff]/.test(marker)) {
    return normStr.includes(marker);
  }
  const padded = ' ' + tokens.join(' ') + ' ';
  const normMarker = normalizeSearch(marker).normalize('NFC').replace(/\s+/g, ' ').trim();
  const foldMarker = foldText(marker);
  if (normMarker && padded.includes(' ' + normMarker + ' ')) return true;
  if (foldMarker) {
    const foldPadded = ' ' + foldText(tokens.join(' ')) + ' ';
    if (foldPadded.includes(' ' + foldMarker + ' ')) return true;
  }
  return false;
}

function scoreStreamCandidate(targetTitle, targetArtist, targetDur, cand) {
  if (!cand || !cand.title) return -999;

  const tokenizeFolded = (s) => foldText(s).split(' ').filter(Boolean);
  const rawTargetTitle = String(targetTitle || '').trim();
  const targetTitleTokens = tokenizeSearch(rawTargetTitle);
  const candTitleRaw = String(cand.title || '').trim();
  const candTitleTokens = tokenizeSearch(candTitleRaw);
  const targetTitleFold = tokenizeFolded(rawTargetTitle);
  const candTitleFold = tokenizeFolded(candTitleRaw);
  if ((!targetTitleTokens.length && !targetTitleFold.length) || (!candTitleTokens.length && !candTitleFold.length)) return -999;

  const rawTargetArtist = stripYoutubeTopic(String(targetArtist || '').trim());
  const isGenericTargetArtist = !rawTargetArtist || /^unknown\s+artist$/i.test(rawTargetArtist);
  const targetArtistTokens = isGenericTargetArtist ? [] : tokenizeSearch(rawTargetArtist);
  const targetArtistFold = isGenericTargetArtist ? [] : tokenizeFolded(rawTargetArtist);

  const rawCandAuthor = String(cand.artist || cand.author || cand.uploader || cand.channel || '').trim();
  const strippedCandAuthor = stripYoutubeTopic(rawCandAuthor).replace(/\s*vevo$/i, '').trim();
  const candAuthorTokens = tokenizeSearch(strippedCandAuthor);
  const candAuthorFold = tokenizeFolded(strippedCandAuthor);
  const candAuthorJoinedNorm = candAuthorTokens.join(' ');
  const candAuthorFoldJoined = candAuthorFold.join(' ');
  const candTitleSet = new Set(candTitleTokens);
  const candTitleFoldSet = new Set(candTitleFold);
  const candAuthorSet = new Set(candAuthorTokens);
  const candAuthorFoldSet = new Set(candAuthorFold);

  const hasTitleToken = (tok, fTok) => candTitleSet.has(tok) || (fTok && candTitleFoldSet.has(fTok));
  const hasAuthorToken = (tok, fTok) => candAuthorSet.has(tok) || (fTok && candAuthorFoldSet.has(fTok));

  let score = 0;

  // Reject karaoke/tribute/cover channels immediately unless requested.
  const reqFullText = `${rawTargetTitle} ${rawTargetArtist}`;
  const reqFullNorm = normalizeSearch(reqFullText).normalize('NFC');
  const reqFullTokens = [...targetTitleTokens, ...targetArtistTokens];
  const candFullText = `${candTitleRaw} ${strippedCandAuthor}`;
  const candFullNorm = normalizeSearch(candFullText).normalize('NFC');
  const candFullTokens = [...candTitleTokens, ...candAuthorTokens];
  const authorLower = `${rawCandAuthor} ${strippedCandAuthor}`.toLowerCase();

  for (const chMark of BAD_CHANNEL_MARKERS) {
    if (authorLower.includes(chMark) && !textHasVariantMarker(reqFullNorm, reqFullTokens, chMark)) {
      return -999;
    }
  }

  // Reject "(By <artist>)" karaoke/cover framing when target didn't ask for karaoke/cover.
  const candByArtistRe = /\(\s*by\s+[^)]+\)|\[\s*by\s+[^\]]+\]|\bmade\s+famous\s+by\b|\boriginally\s+performed\s+by\b/i;
  if (candByArtistRe.test(candTitleRaw) && !candByArtistRe.test(rawTargetTitle)) {
    score -= 160;
  }

  if (targetArtistTokens.length > 0 || targetArtistFold.length > 0) {
    const primaryPart = rawTargetArtist.split(/[,;&\/]|\s+(?:feat\.?|ft\.?|with|x|×)\s+/i)[0] || rawTargetArtist;
    const primaryArtistTokens = tokenizeSearch(primaryPart);
    const primaryArtistFold = tokenizeFolded(primaryPart);
    const targetArtistJoined = targetArtistTokens.join(' ');
    const targetArtistFoldJoined = targetArtistFold.join(' ');
    const primaryArtistJoined = primaryArtistTokens.join(' ');
    const primaryArtistFoldJoined = primaryArtistFold.join(' ');
    const candAuthorParts = strippedCandAuthor
      .split(/[,;&\/×]|\s+(?:feat\.?|ft\.?|with|x)\s+/i)
      .map(p => tokenizeSearch(p).join(' '))
      .filter(Boolean);
    const candAuthorFoldParts = strippedCandAuthor
      .split(/[,;&\/×]|\s+(?:feat\.?|ft\.?|with|x)\s+/i)
      .map(p => tokenizeFolded(p).join(' '))
      .filter(Boolean);

    const isExactAuthor = Boolean(
      sameName(strippedCandAuthor, rawTargetArtist) ||
      sameName(strippedCandAuthor, primaryPart) ||
      (candAuthorJoinedNorm && (candAuthorJoinedNorm === targetArtistJoined || (primaryArtistJoined && candAuthorJoinedNorm === primaryArtistJoined))) ||
      (candAuthorFoldJoined && (candAuthorFoldJoined === targetArtistFoldJoined || (primaryArtistFoldJoined && candAuthorFoldJoined === primaryArtistFoldJoined))) ||
      (primaryArtistJoined && candAuthorParts.includes(primaryArtistJoined)) ||
      (targetArtistJoined && candAuthorParts.includes(targetArtistJoined)) ||
      (primaryArtistFoldJoined && candAuthorFoldParts.includes(primaryArtistFoldJoined)) ||
      (targetArtistFoldJoined && candAuthorFoldParts.includes(targetArtistFoldJoined))
    );

    const authorHitCount = targetArtistTokens.filter((tok, idx) => hasAuthorToken(tok, targetArtistFold[idx] || foldText(tok))).length;
    const primaryAuthorAllMatched = primaryArtistTokens.length > 0 && primaryArtistTokens.every((tok, idx) => hasAuthorToken(tok, primaryArtistFold[idx] || foldText(tok)));
    const hasPartialAuthorMatch = Boolean(
      primaryAuthorAllMatched ||
      (targetArtistTokens.length >= 2 && authorHitCount >= 1 && (authorHitCount / targetArtistTokens.length) >= 0.5)
    );

    // Check if artist only appears in candTitle (common for SC / YT reuploads like "Artist - Title").
    const titleArtistHits = targetArtistTokens.filter((tok, idx) => hasTitleToken(tok, targetArtistFold[idx] || foldText(tok))).length;
    const primaryTitleAllMatched = primaryArtistTokens.length > 0 && primaryArtistTokens.every((tok, idx) => hasTitleToken(tok, primaryArtistFold[idx] || foldText(tok)));
    const hasArtistPrefixSep = candTitleRaw.includes(' - ') || candTitleRaw.includes(' — ') || candTitleRaw.includes(' – ');
    const artistMatchedInTitle = Boolean(
      (targetArtistTokens.length > 0 && targetArtistTokens.every((tok, idx) => hasTitleToken(tok, targetArtistFold[idx] || foldText(tok)))) ||
      primaryTitleAllMatched ||
      (targetArtistTokens.length >= 2 && titleArtistHits / targetArtistTokens.length >= 0.65)
    );

    if (isExactAuthor) {
      score += 75;
    } else if (hasPartialAuthorMatch) {
      score += 55;
    } else if (artistMatchedInTitle) {
      score += hasArtistPrefixSep ? 40 : 20;
    } else {
      return -999;
    }
  }

  // Title token matching using both raw Unicode tokens and folded transliteration.
  const tTokens = targetTitleTokens.length ? targetTitleTokens : targetTitleFold;
  const tFold = targetTitleFold.length ? targetTitleFold : tTokens.map(foldText);
  const meaningfulPairs = [];
  for (let i = 0; i < tTokens.length; i++) {
    const tok = tTokens[i];
    const fTok = tFold[i] || foldText(tok);
    if (!STOPWORDS_MATCH.has(tok) && (tok.length > 1 || /\d/.test(tok))) {
      meaningfulPairs.push({ tok, fTok });
    }
  }
  const activePairs = meaningfulPairs.length > 0
    ? meaningfulPairs
    : tTokens.map((tok, i) => ({ tok, fTok: tFold[i] || foldText(tok) }));

  const titleHitCount = activePairs.filter(({ tok, fTok }) => hasTitleToken(tok, fTok)).length;
  if (titleHitCount === 0) {
    return -999;
  }
  const titleRatio = titleHitCount / activePairs.length;
  score += Math.round(titleRatio * 60);
  if (activePairs.length >= 2 && titleRatio < 0.5) {
    score -= 90;
  } else if (activePairs.length >= 3 && titleRatio < 0.7) {
    score -= 45;
  }

  // Penalize unrequested extra tokens in candidate title (e.g. "Last Part", "Explained", "Mashup").
  const targetCombinedSet = new Set([
    ...targetTitleTokens, ...targetTitleFold,
    ...targetArtistTokens, ...targetArtistFold
  ]);
  const candTitleNoParensFeat = candTitleRaw
    .replace(/\(\s*(?:feat\.?|ft\.?|featuring|with|prod\.?)[^)]*\)/gi, ' ')
    .replace(/\[\s*(?:feat\.?|ft\.?|featuring|with|prod\.?)[^\]]*\]/gi, ' ');
  const candCoreTitleTokens = tokenizeSearch(candTitleNoParensFeat);
  let extraTokens = 0;
  for (const tok of candCoreTitleTokens) {
    const fTok = foldText(tok);
    if (targetCombinedSet.has(tok) || (fTok && targetCombinedSet.has(fTok))) continue;
    if (HARMLESS_TITLE_DECORATIONS.has(tok) || (fTok && HARMLESS_TITLE_DECORATIONS.has(fTok))) continue;
    if (STOPWORDS_MATCH.has(tok)) continue;
    if (/^\d{4}$/.test(tok)) continue;
    extraTokens++;
  }
  if (extraTokens > 0) {
    score -= Math.min(extraTokens * 22, 88);
  }

  // Variant marker checks & variant symmetry (e.g. "(Slowed)" requested vs unrequested).
  let variantPenalty = 0;
  let variantMatches = 0;
  for (const marker of STREAM_VARIANT_MARKERS) {
    const reqHasMarker = textHasVariantMarker(reqFullNorm, reqFullTokens, marker);
    const candHasMarker = textHasVariantMarker(candFullNorm, candFullTokens, marker);
    if (!reqHasMarker && candHasMarker) {
      variantPenalty += 120;
    } else if (reqHasMarker && candHasMarker) {
      variantMatches += 1;
    } else if (reqHasMarker && !candHasMarker) {
      score -= 60;
    }
  }
  score -= Math.min(variantPenalty, 240);
  if (variantMatches > 0) score += 30;

  if (cand.isTopResult) score += 12;

  const tDur = Number(targetDur) || 0;
  const cDur = Number(cand.duration) || 0;
  if (tDur > 0 && cDur > 0) {
    const diff = Math.abs(tDur - cDur);
    if (diff <= 5) score += 25;
    else if (diff <= 12) score += 10;
    else if (diff > 40) score -= 120;
    else if (diff > 20) score -= 45;
  }

  return score;
}

function scoreImportedCandidate(targetTitle, targetArtist, targetDur, cand) {
  return scoreStreamCandidate(targetTitle, targetArtist, targetDur, cand);
}

function buildIntactSearchQueries(artist, title, fallbackQuery = '') {
  const a = stripYoutubeTopic(String(artist || '').trim()).replace(/\s+/g, ' ').trim();
  const t = String(title || '').replace(/\s+/g, ' ').trim();
  const queries = [];
  const pushUnique = (q) => {
    const clean = String(q || '').replace(/\s+/g, ' ').trim();
    if (clean && !queries.includes(clean)) queries.push(clean);
  };
  if (a && t) {
    pushUnique(`${a} - ${t}`);
    pushUnique(`${t} ${a}`);
  } else if (t) {
    pushUnique(t);
  } else if (a) {
    pushUnique(a);
  }
  if (fallbackQuery) pushUnique(fallbackQuery);
  return queries;
}

async function handleStreamInfo(req, res, trackUrl, trackId, platform = 'youtube', title = '', artist = '', duration = 0, thumbnail = '', timeoutSec = 20) {
  const resolveStartMs = Date.now();
  activeStreamInfoCount++;
  let _releasedStreamCount = false;
  const releaseStreamCount = () => {
    if (_releasedStreamCount) return;
    _releasedStreamCount = true;
    activeStreamInfoCount = Math.max(0, activeStreamInfoCount - 1);
  };
  res.once('finish', releaseStreamCount);
  res.once('close', releaseStreamCount);
  const reqAbortCtrl = new AbortController();
  const deadlineAt = resolveStartMs + timeoutSec * 1000;
  let timedOut = false;
  let inflightWaiters = 0;
  let releaseInflightOnTimeout = null;
  const activeYtDlps = new Set();
  const stopActiveYtDlps = () => {
    for (const proc of activeYtDlps) {
      if (!proc.killed) proc.kill('SIGKILL');
    }
  };
  const deadlineTimer = setTimeout(() => {
    timedOut = true;
    if (inflightWaiters <= 0) {
      try { reqAbortCtrl.abort(new Error('timeout')); } catch (_) {}
      stopActiveYtDlps();
    }
    if (typeof releaseInflightOnTimeout === 'function') releaseInflightOnTimeout();
    if (!res.writableEnded) {
      res.writeHead(504, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Stream resolution timed out' }));
    }
  }, timeoutSec * 1000);
  deadlineTimer.unref();
  res.once('finish', () => {
    clearTimeout(deadlineTimer);
  });
  res.once('close', () => {
    clearTimeout(deadlineTimer);
    if (!res.writableEnded && inflightWaiters <= 0) {
      try { reqAbortCtrl.abort(new Error('aborted')); } catch (_) {}
      stopActiveYtDlps();
    }
  });
  const runYtDlp = (args, limit, extraOpts = {}) => {
    const remaining = deadlineAt - Date.now();
    if (timedOut || remaining <= 0) return Promise.reject(new Error('Stream resolution timed out'));
    return executeYtDlp(args, Math.max(1, Math.min(limit, remaining)), {
      ...extraOpts,
      onChild: (proc) => {
        activeYtDlps.add(proc);
        proc.once('close', () => activeYtDlps.delete(proc));
        if (timedOut) proc.kill('SIGKILL');
      }
    });
  };
  artist = stripYoutubeTopic(artist);
  trackUrl = normalizeSoundCloudUrl(trackUrl);
  const parsedUrl = (req && req.url) ? require('url').parse(req.url, true) : { query: {} };
  const bust = Boolean(parsedUrl.query && parsedUrl.query.bust);
  const blockedIds = String(parsedUrl.query?.blocked || '').split(',').map(s => s.trim()).filter(Boolean);
  const forShare = Boolean(parsedUrl.query && parsedUrl.query.forShare === '1');
  const forceYtDlp = Boolean(parsedUrl.query && parsedUrl.query.forceYtDlp === '1');
  const quality = (parsedUrl.query && parsedUrl.query.quality) || 'medium';
  const queryQ = (parsedUrl.query && parsedUrl.query.q) ? String(parsedUrl.query.q).trim() : '';
  const exact = Boolean(parsedUrl.query && (parsedUrl.query.exact === '1' || parsedUrl.query.exact === 'true'));
  const rawPlatform = String((parsedUrl.query && parsedUrl.query.platform) || '').toLowerCase().trim();
  const rawSource = String((parsedUrl.query && parsedUrl.query.source) || '').toLowerCase().trim();
  const forceReset = Boolean(parsedUrl.query && (parsedUrl.query.resetSource === '1' || parsedUrl.query.resetSource === 'true'));
  const explicitSwitch = Boolean(parsedUrl.query && (parsedUrl.query.switchSource === '1' || parsedUrl.query.switchSource === 'true'));
  if (exact && ['youtube', 'ytmusic', 'soundcloud'].includes(rawSource)) {
    platform = rawSource;
  }

  let cleanId = cleanTrackId(trackId);
  if (!cleanId && trackUrl && trackUrl.includes('v=')) {
    cleanId = cleanTrackId(trackUrl.split('v=')[1].split('&')[0]);
  }
  const ytExactId = isStrictYtVideoId(trackId)
    ? String(trackId).trim()
    : (isStrictYtVideoId(cleanId) ? cleanId : extractYtIdFromAny(trackUrl));
  if (!cleanId && ytExactId) cleanId = ytExactId;

  const nonYtOrigins = new Set(['soundcloud', 'spotify', 'local', 'deezer', 'itunes', 'apple', 'yandex', 'tiktok', 'vk', 'genius', 'lastfm', 'musicbrainz', 'archive']);
  const originPlatform = rawPlatform || (nonYtOrigins.has(String(platform || '').toLowerCase()) ? String(platform).toLowerCase() : '');
  const isYtOrigin = Boolean(
    (originPlatform === 'youtube' || originPlatform === 'ytmusic') ||
    (!originPlatform && !rawSource && trackUrl && /(?:youtube\.com|youtu\.be)/i.test(trackUrl))
  );
  const sourceFamily = (p) => (p === 'youtube' || p === 'ytmusic') ? 'yt' : p;
  const isSwitchingSource = Boolean(
    forceReset ||
    explicitSwitch ||
    (!exact && rawSource && rawPlatform && sourceFamily(rawSource) !== sourceFamily(rawPlatform))
  );
  const isSc = platform === 'soundcloud' || rawPlatform === 'soundcloud' || rawSource === 'soundcloud' || (trackUrl && /soundcloud\.com/i.test(trackUrl));
  if (!ytExactId && trackUrl && /cand_|dz_|it_|sp_|ym_|gn_|lfm_|mb_|ia_|tt_|vk_/i.test(trackUrl)) {
    trackUrl = '';
  }
  if (isSc && (!title && !artist) && trackUrl) {
    const slugMatch = trackUrl.match(/soundcloud\.com\/[^/]+\/([^/?#]+)/);
    if (slugMatch && slugMatch[1] && slugMatch[1] !== 'sets') {
      title = slugMatch[1].replace(/[-_]+/g, ' ').trim();
    }
  }

  const meta = { title, artist, duration, thumbnail };

  if (!fs.existsSync(METADATA_PATH)) {
    trackMetadataIndex = {};
  }

  const exactMetaKey = metaKey(artist, title);
  let cachedFile = (!forceReset && !isSwitchingSource && cleanId) ? await findCachedFile(cleanId) : null;
  if (!exact && !forceReset && !isSwitchingSource && !cachedFile && exactMetaKey) {
    cachedFile = findCachedFileByMeta(title, artist);
  }
  if (forceYtDlp && cachedFile) {
    try { await fs.promises.unlink(cachedFile); } catch (_) {}
    cachedFile = null;
  }
  const downloadedName = (!exact && !forceReset && !isSwitchingSource && exactMetaKey) ? await findDownloadedFile(title, artist) : null;

  if (!forceReset && !isSwitchingSource && !forShare && cachedFile) {
    const cachedId = path.basename(cachedFile, path.extname(cachedFile));
    const savedSrc = !exact ? getSavedTrackSource(artist, title) : null;
    const indexedMeta = trackMetadataIndex[cachedId] || {};
    const sourceMeta = savedSrc?.sourceMeta || indexedMeta.sourceMeta || {
      id: savedSrc?.resolvedId || indexedMeta.id || cachedId || cleanId,
      title: indexedMeta.title || title || '',
      artist: indexedMeta.artist || artist || '',
      thumbnail: indexedMeta.thumbnail || thumbnail || '',
      platform: savedSrc?.platform || indexedMeta.platform || platform || 'ytmusic',
      url: savedSrc?.url || trackUrl || ''
    };
    const exactQuery = exact ? '&exact=1' : '';
    const data = {
      success: true,
      isLocal: true,
      cachedId: cachedId || cleanId,
      resolvedId: savedSrc?.resolvedId || indexedMeta.id || cachedId || cleanId,
      sourceMeta,
      streamUrl: `http://127.0.0.1:${ACTIVE_PORT}/api/local-track?id=${encodeURIComponent(cachedId || cleanId)}&title=${encodeURIComponent(title || '')}&artist=${encodeURIComponent(artist || '')}${exactQuery}`
    };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(data));
  }

  if (!bust && !forceReset && !isSwitchingSource && !forShare && downloadedName) {
    const data = {
      success: true,
      isLocal: true,
      isDownload: true,
      streamUrl: `http://127.0.0.1:${ACTIVE_PORT}/api/downloaded-track?name=${encodeURIComponent(downloadedName)}`
    };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(data));
  }

  const metaStreamKey = (!exact && exactMetaKey) ? `${exactMetaKey}\u0000${quality}` : null;
  const cacheKey = (cleanId || trackUrl || queryQ || exactMetaKey).toLowerCase() + '_' + quality;
  if (forceYtDlp || bust || forceReset || isSwitchingSource) {
    if (cacheKey) streamUrlCache.delete(cacheKey);
    if (cleanId) streamUrlCache.delete(cleanId.toLowerCase() + '_' + quality);
    if (metaStreamKey) streamUrlCache.delete(metaStreamKey);
  }
  if (!bust && !forShare && !forceYtDlp && !forceReset && !isSwitchingSource && (
    (cacheKey && streamUrlCache.has(cacheKey)) ||
    (cleanId && streamUrlCache.has(cleanId.toLowerCase() + '_' + quality)) ||
    (metaStreamKey && streamUrlCache.has(metaStreamKey))
  )) {
    const cached = (cacheKey && streamUrlCache.get(cacheKey)) ||
      (cleanId ? streamUrlCache.get(cleanId.toLowerCase() + '_' + quality) : null) ||
      (metaStreamKey ? streamUrlCache.get(metaStreamKey) : null);
    if (cached && !isStreamCacheExpired(cached)) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(cached.data));
    } else if (cached) {
      if (cacheKey) streamUrlCache.delete(cacheKey);
      if (cleanId) streamUrlCache.delete(cleanId.toLowerCase() + '_' + quality);
      if (metaStreamKey) streamUrlCache.delete(metaStreamKey);
    }
  }

  if (!bust && !forceYtDlp && !forceReset && !isSwitchingSource && streamInfoInflight.has(cacheKey)) {
    const existingInflight = streamInfoInflight.get(cacheKey);
    const inflightProm = existingInflight && typeof existingInflight.then === 'function'
      ? existingInflight
      : existingInflight?.promise;
    if (inflightProm) {
      if (existingInflight && typeof existingInflight.addWaiter === 'function') existingInflight.addWaiter();
      const waitMs = Math.max(1000, Math.min(15000, deadlineAt - Date.now()));
      let waitTimer = null;
      const inflightUrl = await Promise.race([
        inflightProm.catch(() => null),
        new Promise((resolve) => { waitTimer = setTimeout(() => resolve(null), waitMs); })
      ]);
      if (waitTimer) clearTimeout(waitTimer);
      if (existingInflight && typeof existingInflight.removeWaiter === 'function') existingInflight.removeWaiter();
      if (res.writableEnded || timedOut) return;
      if (inflightUrl) {
        const freshCached = (cacheKey && streamUrlCache.get(cacheKey)) ||
          (cleanId ? streamUrlCache.get(cleanId.toLowerCase() + '_' + quality) : null) ||
          (metaStreamKey ? streamUrlCache.get(metaStreamKey) : null);
        if (freshCached && !isStreamCacheExpired(freshCached) && freshCached.data) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify(freshCached.data));
        }
        const isHls = inflightUrl.includes('.m3u8');
        const proxied = 'http://127.0.0.1:' + ACTIVE_PORT + '/api/audio-proxy?url=' + encodeURIComponent(inflightUrl);
        const scMeta = scStreamMetaByUrl.get(inflightUrl) || null;
        const data = {
          success: true,
          isLocal: false,
          streamUrl: isHls ? inflightUrl : proxied,
          rawStreamUrl: inflightUrl,
          proxyUrl: proxied,
          isHls
        };
        const infId = (scMeta && scMeta.id) || cleanId || '';
        if (infId) data.resolvedId = infId;
        if (scMeta) data.sourceMeta = scMeta;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(data));
      }
    }
  }

  if (isYtOrigin && ytExactId && (!trackUrl || !trackUrl.startsWith('http'))) {
    trackUrl = `https://www.youtube.com/watch?v=${ytExactId}`;
  }

  let streamUrl = null;
  let needYtAuth = false;
  let shareWebUrl = '';
  let resolveInflight;
  let inflightSettled = false;
  const inflightPromise = new Promise((resolve) => { resolveInflight = resolve; });
  const inflightEntry = {
    promise: inflightPromise,
    addWaiter: () => { inflightWaiters++; },
    removeWaiter: () => { inflightWaiters = Math.max(0, inflightWaiters - 1); }
  };
  const finishInflight = (val) => {
    if (inflightSettled) return;
    inflightSettled = true;
    resolveInflight(val || null);
    if (streamInfoInflight.get(cacheKey) === inflightEntry) {
      streamInfoInflight.delete(cacheKey);
    }
  };
  releaseInflightOnTimeout = () => finishInflight(null);
  streamInfoInflight.set(cacheKey, inflightEntry);

  try {
    needYtAuth = false;
    const isYt = isYtOrigin || platform === 'youtube' || platform === 'ytmusic' || (trackUrl && (trackUrl.includes('youtube.com') || trackUrl.includes('youtu.be')));
    let ytDlpQualityFormat = 'ba[ext=m4a]/ba[ext=webm]/ba/18/b/best';
    if (quality === 'low') ytDlpQualityFormat = 'wa[ext=m4a]/wa/ba/18/b/best';
    else if (quality === 'high' || quality === 'max') ytDlpQualityFormat = 'ba/18/b/best';

    const audioFormat = (forShare || platform === 'soundcloud' || isSc)
      ? 'http_mp3_128/bestaudio[ext=mp3][protocol^=http][protocol!=http_dash_segments]/bestaudio[ext=m4a][protocol^=http]/bestaudio[protocol=https]/bestaudio/18/best'
      : ytDlpQualityFormat;

    const queries = buildIntactSearchQueries(artist, title, queryQ);
    const cycleKey = exactMetaKey || cleanId || queries[0] || '';

    const sendStreamResponse = (resolvedStreamUrl, resolvedId = null, sourceMetaObj = null) => {
      if (!resolvedStreamUrl) {
        finishInflight(null);
        if (!res.writableEnded) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: 'could not extract audio stream' }));
        }
        return;
      }
      const finalId = resolvedId || cleanId;
      if (forShare) {
        finishInflight(resolvedStreamUrl);
        if (res.writableEnded) return;
        const shareWebUrl = (finalId && isStrictYtVideoId(finalId)) ? `https://www.youtube.com/watch?v=${finalId}` : (trackUrl || '');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: true, streamUrl: resolvedStreamUrl, shareWebUrl }));
      }
      const scMeta = scStreamMetaByUrl.get(resolvedStreamUrl) || null;
      const effectiveSourceMeta = sourceMetaObj || scMeta || {
        id: finalId || cleanId || '',
        title: title || '',
        artist: artist || '',
        thumbnail: thumbnail || (finalId && isStrictYtVideoId(finalId) ? `https://i.ytimg.com/vi/${finalId}/hqdefault.jpg` : ''),
        url: (finalId && isStrictYtVideoId(finalId)) ? `https://www.youtube.com/watch?v=${finalId}` : (trackUrl || ''),
        platform: (scMeta ? 'soundcloud' : (platform || 'ytmusic'))
      };
      const effectiveResolvedId = resolvedId || (scMeta && scMeta.id) || finalId;
      const portVal = typeof ACTIVE_PORT !== 'undefined' ? ACTIVE_PORT : PORT;
      const isHls = typeof resolvedStreamUrl === 'string' && resolvedStreamUrl.includes('.m3u8');
      const proxied = 'http://127.0.0.1:' + portVal + '/api/audio-proxy?url=' + encodeURIComponent(resolvedStreamUrl);
      const data = {
        success: true,
        isLocal: false,
        streamUrl: isHls ? resolvedStreamUrl : proxied,
        rawStreamUrl: resolvedStreamUrl,
        proxyUrl: proxied,
        isHls: isHls,
        sourceMeta: effectiveSourceMeta
      };
      if (effectiveResolvedId) data.resolvedId = effectiveResolvedId;
      if (cycleKey && effectiveSourceMeta && effectiveSourceMeta.platform) {
        const rec = sourceCycleState.get(cycleKey) || { lastPlatform: '', triedIds: new Set() };
        rec.lastPlatform = effectiveSourceMeta.platform;
        if (effectiveResolvedId) rec.triedIds.add(String(effectiveResolvedId));
        if (effectiveSourceMeta.url) rec.triedIds.add(String(effectiveSourceMeta.url));
        sourceCycleState.set(cycleKey, rec);
        boundMap(sourceCycleState, 150);
      }
      const reqQuery = (parsedUrl && parsedUrl.query) || {};
      const isPrefetchReq = reqQuery.prefetch === '1' || reqQuery.prefetch === 'true';
      const allowDiskCache = !isPrefetchReq && (reqQuery.allowCache === '1' || reqQuery.allowCache === 'true');
      if (!exact && !isPrefetchReq && exactMetaKey) {
        saveTrackSource(artist, title, {
          resolvedId: effectiveResolvedId || '',
          url: effectiveSourceMeta?.url || (effectiveResolvedId && isStrictYtVideoId(effectiveResolvedId) ? `https://www.youtube.com/watch?v=${effectiveResolvedId}` : (trackUrl || '')),
          platform: effectiveSourceMeta?.platform || platform || 'ytmusic',
          sourceMeta: effectiveSourceMeta
        });
      }
      if (cacheKey) streamUrlCache.set(cacheKey, { timestamp: Date.now(), data });
      if (effectiveResolvedId) streamUrlCache.set(String(effectiveResolvedId).toLowerCase() + '_' + quality, { timestamp: Date.now(), data });
      if (cleanId) streamUrlCache.set(cleanId.toLowerCase() + '_' + quality, { timestamp: Date.now(), data });
      if (!exact && metaStreamKey) streamUrlCache.set(metaStreamKey, { timestamp: Date.now(), data });
      finishInflight(resolvedStreamUrl);
      if (allowDiskCache && !forShare && resolvedStreamUrl) {
        const metaId = getMetaCacheId(artist, title);
        const enrichedMeta = { ...meta, sourceMeta: effectiveSourceMeta };
        setTimeout(() => {
          cacheResolvedStreamToDisk(resolvedStreamUrl, cleanId || metaId, effectiveResolvedId || metaId || cleanId, effectiveSourceMeta?.platform || platform, enrichedMeta).catch(() => {});
        }, 600);
      }
      if (res.writableEnded) return;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(data));
    };

    const resolveYtCandidateStreamDlp = async (candId) => {
      const vid = extractYtIdFromAny(candId);
      if (!vid) return null;
      const vUrl = `https://www.youtube.com/watch?v=${vid}`;
      for (const clientArg of YT_DLP_CLIENTS) {
        const args = [
          '--no-config', '-g', '--no-warnings', '--no-playlist', '--no-check-certificates',
          '--socket-timeout', '6', '--retries', '1',
          '--extractor-args', `youtube:player_client=${clientArg}`,
          '-f', ytDlpQualityFormat,
          '--', vUrl
        ];
        try {
          const raw = await runYtDlp(args, 7500, { quiet: true, noCookies: true });
          const lines = raw.trim().split('\n').map(l => l.trim()).filter(l => l.startsWith('http'));
          for (const line of lines) {
            if (await verifyStreamPlayable(line)) return line;
          }
        } catch (err) {
          const msg = String((err && err.message) || err || '');
          if (/confirm your age|age-restricted|LOGIN_REQUIRED/i.test(msg) && hasYtLoginCookies()) {
            try {
              const retryRaw = await runYtDlp(args, 7500, { quiet: true, noCookies: false });
              const retryLines = retryRaw.trim().split('\n').map(l => l.trim()).filter(l => l.startsWith('http'));
              for (const line of retryLines) {
                if (await verifyStreamPlayable(line)) return line;
              }
            } catch (_) {}
          }
          if (/confirm your age|not a bot|Sign in to confirm|age-restricted|LOGIN_REQUIRED/i.test(msg)) {
            needYtAuth = true;
          }
        }
      }
      return null;
    };

    const resolveYtCandidateStream = async (candId) => {
      const vid = extractYtIdFromAny(candId);
      if (!vid) return null;
      let s = null;
      if (!forceYtDlp) {
        if (forceReset) resetStreamCooldowns();
        try {
          s = await getVr(vid, quality, reqAbortCtrl.signal);
          if (s) {
            try { logger.log('info', `stream resolved id=${vid} route=innertube ms=${Date.now() - resolveStartMs}`); } catch (_) {}
            return s;
          }
        } catch (_) {}
      }
      if (reqAbortCtrl.signal.aborted) return null;
      try {
        s = await resolveYtCandidateStreamDlp(vid);
        if (s) {
          try { logger.log('info', `stream resolved id=${vid} route=yt-dlp ms=${Date.now() - resolveStartMs}`); } catch (_) {}
          return s;
        }
      } catch (_) {}
      return null;
    };

    const resolveScCandidateStream = async (candUrl, candId) => {
      let s = null;
      try {
        s = await fetchDirectSoundCloudStreamServer(candUrl || candId, '');
      } catch (_) {}
      if (!s && candUrl && isSafeMediaUrl(candUrl)) {
        try {
          const args = [
            '--no-config', '-g', '--no-warnings', '--no-playlist', '--no-check-certificates',
            '--socket-timeout', '6', '--retries', '1',
            '-f', audioFormat,
            '--', candUrl
          ];
          const raw = await runYtDlp(args, 7500);
          const lines = raw.trim().split('\n').map(l => l.trim()).filter(l => l.startsWith('http'));
          const nonDrm = lines.find(l => !/preview|drm|cf-preview-media|skd:/i.test(l));
          if (nonDrm && !nonDrm.includes('/preview/') && !nonDrm.includes('cf-preview-media')) s = nonDrm;
        } catch (_) {}
      }
      return s;
    };

    const failedIds = new Set(blockedIds);

    const canUseDirectYtId = Boolean(
      (isYtOrigin || (!isSc && ytExactId)) &&
      ytExactId &&
      isStrictYtVideoId(ytExactId) &&
      !isSwitchingSource &&
      !failedIds.has(ytExactId)
    );

    const hasDirectScRef = Boolean(
      (trackUrl && isSafeMediaUrl(trackUrl) && /soundcloud\.com/i.test(trackUrl)) ||
      (cleanId && /^\d{6,}$/.test(cleanId))
    );

    const canUseExactSc = Boolean(
      exact &&
      (isSc || rawSource === 'soundcloud') &&
      !forceReset &&
      hasDirectScRef &&
      !failedIds.has(trackUrl) &&
      !failedIds.has(cleanId)
    );

    const canUseDirectSc = Boolean(
      !exact &&
      isSc &&
      !isSwitchingSource &&
      !forceReset &&
      hasDirectScRef &&
      !failedIds.has(trackUrl) &&
      !failedIds.has(cleanId)
    );

    if (!forShare && canUseExactSc) {
      streamUrl = await resolveScCandidateStream(trackUrl, cleanId);
      if (streamUrl) return sendStreamResponse(streamUrl, cleanId);
      finishInflight(null);
      if (!res.writableEnded) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, exact: true, needAuth: needYtAuth, error: 'could not extract exact audio stream' }));
      }
      return;
    }

    if (!forShare && exact && ytExactId && isStrictYtVideoId(ytExactId)) {
      streamUrl = !failedIds.has(ytExactId) ? await resolveYtCandidateStream(ytExactId) : null;
      if (streamUrl) {
        const directPlatform = (rawSource === 'youtube' || originPlatform === 'youtube') ? 'youtube' : 'ytmusic';
        return sendStreamResponse(streamUrl, ytExactId, {
          id: ytExactId,
          title: title || '',
          artist: artist || '',
          thumbnail: thumbnail || `https://i.ytimg.com/vi/${ytExactId}/hqdefault.jpg`,
          url: `https://www.youtube.com/watch?v=${ytExactId}`,
          platform: directPlatform
        });
      }
      finishInflight(null);
      if (!res.writableEnded) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, exact: true, needAuth: needYtAuth, error: 'could not extract exact audio stream' }));
      }
      return;
    }

    if (!forShare && canUseDirectYtId) {
      streamUrl = await resolveYtCandidateStream(ytExactId);
      if (streamUrl) {
        const directPlatform = originPlatform === 'youtube' ? 'youtube' : 'ytmusic';
        return sendStreamResponse(streamUrl, ytExactId, {
          id: ytExactId,
          title: title || '',
          artist: artist || '',
          thumbnail: thumbnail || `https://i.ytimg.com/vi/${ytExactId}/hqdefault.jpg`,
          url: `https://www.youtube.com/watch?v=${ytExactId}`,
          platform: directPlatform
        });
      }
      failedIds.add(ytExactId);
    }

    if (!forShare && canUseDirectSc) {
      streamUrl = await resolveScCandidateStream(trackUrl, cleanId);
      if (streamUrl) {
        return sendStreamResponse(streamUrl, cleanId, {
          id: cleanId || '',
          title: title || '',
          artist: artist || '',
          thumbnail: thumbnail || '',
          url: trackUrl || '',
          platform: 'soundcloud'
        });
      }
      if (cleanId) failedIds.add(cleanId);
      if (trackUrl) failedIds.add(trackUrl);
    }

    if (!exact && !forceReset && !isSwitchingSource && !forceYtDlp && exactMetaKey) {
      const savedSrc = getSavedTrackSource(artist, title);
      if (savedSrc) {
        const savedId = String(savedSrc.resolvedId || '').trim();
        const savedUrl = String(savedSrc.url || '').trim();
        if (savedSrc.platform === 'soundcloud' && (savedUrl || savedId) && !failedIds.has(savedId) && !failedIds.has(savedUrl)) {
          const scStream = await resolveScCandidateStream(savedUrl, savedId);
          if (scStream) return sendStreamResponse(scStream, savedId || cleanId, savedSrc.sourceMeta || null);
        } else if (isStrictYtVideoId(savedId) && !failedIds.has(savedId)) {
          const ytStream = await resolveYtCandidateStream(savedId);
          if (ytStream) return sendStreamResponse(ytStream, savedId, savedSrc.sourceMeta || null);
          failedIds.add(savedId);
        }
      }
    }

    if (forShare && canUseDirectYtId) {
      streamUrl = await resolveYtCandidateStream(ytExactId);
      if (streamUrl) return sendStreamResponse(streamUrl, ytExactId);
    }

    if (!exact && !streamUrl && queries.length > 0) {
      const cycleRec = cycleKey ? sourceCycleState.get(cycleKey) : null;
      const prevSaved = (!cycleRec && exactMetaKey) ? getSavedTrackSource(artist, title) : null;
      const prevPlatform = (cycleRec && cycleRec.lastPlatform) || (prevSaved && prevSaved.platform) || '';

      let startSource = 'ytmusic';
      if (forceReset || explicitSwitch) {
        if (['ytmusic', 'soundcloud', 'youtube'].includes(rawSource) && rawSource !== prevPlatform) {
          startSource = rawSource;
        } else if (prevPlatform) {
          startSource = getNextCycleSource(prevPlatform);
        } else if (rawPlatform === 'ytmusic' || rawPlatform === 'soundcloud' || rawPlatform === 'youtube') {
          startSource = getNextCycleSource(rawPlatform);
        } else {
          startSource = 'soundcloud';
        }
        if (cycleRec && cycleRec.triedIds) {
          if (startSource === 'ytmusic' && prevPlatform === 'youtube') {
            cycleRec.triedIds.clear();
          } else {
            for (const tid of cycleRec.triedIds) failedIds.add(tid);
          }
        }
        if (prevSaved) {
          if (prevSaved.resolvedId) failedIds.add(String(prevSaved.resolvedId));
          if (prevSaved.url) failedIds.add(String(prevSaved.url));
        }
      } else if (['ytmusic', 'soundcloud', 'youtube'].includes(rawSource)) {
        startSource = rawSource;
      } else if (isSc) {
        startSource = 'soundcloud';
      }

      const sourceOrder = getSourceOrderForCycle(startSource);
      const targetTitle = title || queryQ || queries[0];
      const targetArtist = artist || '';
      const targetDur = Number(duration) || 0;
      const maxCand = needYtAuth ? 1 : 3;

      const dedupeAndScore = (items, tierPlatform) => {
        const seen = new Set();
        const scored = [];
        for (const raw of (items || [])) {
          if (!raw) continue;
          const cid = String(raw.id || '').trim();
          const curl = String(raw.url || '').trim();
          if (tierPlatform !== 'soundcloud' && !isStrictYtVideoId(cid)) continue;
          if (tierPlatform === 'soundcloud' && !cid && !curl) continue;
          if ((cid && failedIds.has(cid)) || (curl && failedIds.has(curl))) continue;
          const dedupeKey = cid || curl;
          if (!dedupeKey || seen.has(dedupeKey)) continue;
          seen.add(dedupeKey);
          const cand = { ...raw, platform: tierPlatform };
          const score = scoreStreamCandidate(targetTitle, targetArtist, targetDur, cand);
          scored.push({ cand, score });
        }
        scored.sort((a, b) => b.score - a.score);
        return scored;
      };

      const primaryQ = queries[0];
      const secondaryQ = queries[1] || '';
      const warmScPromise = sourceOrder.includes('soundcloud')
        ? fetchSoundCloudSearch(primaryQ, 10, 1800, false).catch(() => [])
        : Promise.resolve([]);
      let usedWarmSc = false;

      const fetchTierCandidates = async (tier) => {
        if (tier === 'ytmusic') {
          const [songsPrimary, genPrimaryJson] = await Promise.all([
            ytmusicSearch(primaryQ, { limit: 10, timeoutMs: 2500, maxRetries: 0, fallback: false }).catch(() => []),
            ytmSearchRequest(primaryQ, null, 0, 2200, 0).catch(() => null)
          ]);
          const genPrimary = genPrimaryJson ? parseYtmSongs(genPrimaryJson) : [];
          let combined = dedupeAndScore([...songsPrimary, ...genPrimary], 'ytmusic');
          if ((!combined.length || combined[0].score < 55) && secondaryQ) {
            const extra = await ytmusicSearch(secondaryQ, { limit: 10, timeoutMs: 2200, maxRetries: 0, fallback: false }).catch(() => []);
            combined = dedupeAndScore([...songsPrimary, ...genPrimary, ...extra], 'ytmusic');
          }
          return combined;
        }
        if (tier === 'soundcloud') {
          const primaryList = usedWarmSc
            ? await fetchSoundCloudSearch(primaryQ, 10, 2000, false).catch(() => [])
            : await warmScPromise;
          usedWarmSc = true;
          let combined = dedupeAndScore(primaryList, 'soundcloud');
          if ((!combined.length || combined[0].score < 55) && secondaryQ) {
            const extra = await fetchSoundCloudSearch(secondaryQ, 10, 2000, false).catch(() => []);
            combined = dedupeAndScore([...primaryList, ...extra], 'soundcloud');
          }
          return combined;
        }
        const primaryList = await directYoutubeSearch(primaryQ, false, 12).catch(() => []);
        let combined = dedupeAndScore(primaryList, 'youtube');
        if ((!combined.length || combined[0].score < 55) && secondaryQ) {
          const extra = await directYoutubeSearch(secondaryQ, false, 10).catch(() => []);
          combined = dedupeAndScore([...primaryList, ...extra], 'youtube');
        }
        return combined;
      };

      const resolveTierBatch = async (rankedList, tier) => {
        const picks = rankedList.slice(0, maxCand);
        if (!picks.length) return null;
        if (tier === 'soundcloud') {
          for (const { cand } of picks) {
            if (cand.id) failedIds.add(String(cand.id));
            if (cand.url) failedIds.add(String(cand.url));
            const s = await resolveScCandidateStream(cand.url, cand.id);
            if (s) {
              return {
                url: s,
                id: cand.id || null,
                sourceMeta: {
                  id: cand.id || '',
                  title: cand.title || '',
                  artist: cand.artist || '',
                  thumbnail: cand.thumbnail || '',
                  url: cand.url || '',
                  platform: 'soundcloud'
                }
              };
            }
          }
          return null;
        }

        for (const { cand } of picks) {
          failedIds.add(cand.id);
          if (!forceYtDlp) {
            try {
              const fastUrl = await getVr(cand.id, quality);
              if (fastUrl) {
                return {
                  url: fastUrl,
                  id: cand.id,
                  sourceMeta: {
                    id: cand.id,
                    title: cand.title || '',
                    artist: cand.artist || '',
                    thumbnail: cand.thumbnail || `https://i.ytimg.com/vi/${cand.id}/hqdefault.jpg`,
                    url: cand.url || `https://www.youtube.com/watch?v=${cand.id}`,
                    platform: tier
                  }
                };
              }
            } catch (_) {}
          }
        }

        for (const { cand } of picks.slice(0, 1)) {
          try {
            const dlpUrl = await resolveYtCandidateStreamDlp(cand.id);
            if (dlpUrl) {
              return {
                url: dlpUrl,
                id: cand.id,
                sourceMeta: {
                  id: cand.id,
                  title: cand.title || '',
                  artist: cand.artist || '',
                  thumbnail: cand.thumbnail || `https://i.ytimg.com/vi/${cand.id}/hqdefault.jpg`,
                  url: cand.url || `https://www.youtube.com/watch?v=${cand.id}`,
                  platform: tier
                }
              };
            }
          } catch (_) {}
        }
        return null;
      };

      const residualPools = [];
      for (const tier of sourceOrder) {
        const ranked = await fetchTierCandidates(tier);
        const strong = ranked.filter(item => item.score >= 55);
        if (strong.length > 0) {
          const resolved = await resolveTierBatch(strong, tier);
          if (resolved) {
            return sendStreamResponse(resolved.url, resolved.id, resolved.sourceMeta);
          }
        }
        for (const item of ranked) {
          if (item.score < 55 && item.score >= 25) {
            residualPools.push({ ...item, tier });
          }
        }
      }

      if (residualPools.length > 0) {
        residualPools.sort((a, b) => b.score - a.score);
        for (const item of residualPools.slice(0, 2)) {
          const resolved = await resolveTierBatch([item], item.tier);
          if (resolved) {
            return sendStreamResponse(resolved.url, resolved.id, resolved.sourceMeta);
          }
        }
      }
    }


    shareWebUrl = '';
    if (forShare && (!streamUrl || streamUrl.includes('.m3u8')) && (title || artist)) {
      try {
        const rawYt = await runYtDlp([
          '--no-config', '--no-warnings', '--no-playlist',
          '--extractor-args', YT_EXTRACTOR_ARGS,
          '--print', '%(webpage_url)s\n%(url)s',
          '-f', 'bestaudio[ext=m4a]/bestaudio',
          'ytsearch1:' + ((artist ? artist + ' - ' : '') + title).trim() + ' audio'
        ], 10000);
        const lines = rawYt.trim().split(String.fromCharCode(10)).map(l => l.trim()).filter(Boolean);
        if (lines.length >= 2) {
          shareWebUrl = lines[0];
          streamUrl = lines[1];
        } else if (lines.length === 1) {
          if (lines[0].startsWith('http') && (lines[0].includes('youtube.com') || lines[0].includes('youtu.be'))) {
            shareWebUrl = lines[0];
          } else if (lines[0].startsWith('http')) {
            streamUrl = lines[0];
          }
        }
      } catch (e) {}
    }
    if (forShare && !shareWebUrl) {
      if (trackUrl && (trackUrl.includes('youtube.com') || trackUrl.includes('youtu.be'))) {
        shareWebUrl = trackUrl;
      } else if (cleanId && isYt) {
        shareWebUrl = `https://www.youtube.com/watch?v=${cleanId}`;
      }
    }

    finishInflight(streamUrl);
  } catch (e) {
    finishInflight(null);
  } finally {
    finishInflight(null);
  }

  if (forShare) {
    if (!res.writableEnded) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        success: true,
        streamUrl: streamUrl || '',
        shareWebUrl: shareWebUrl || ''
      }));
    }
    return;
  }

  if (!streamUrl) {
    if (!res.writableEnded) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, needAuth: needYtAuth, error: 'could not extract audio stream' }));
    }
    return;
  }

  const portVal = typeof ACTIVE_PORT !== 'undefined' ? ACTIVE_PORT : PORT;
  const isHls = streamUrl.includes('.m3u8');
  const proxied = 'http://127.0.0.1:' + portVal + '/api/audio-proxy?url=' + encodeURIComponent(streamUrl);
  const data = {
    success: true,
    isLocal: false,
    streamUrl: isHls ? streamUrl : proxied,
    rawStreamUrl: streamUrl,
    proxyUrl: proxied,
    isHls: isHls
  };

  if (cacheKey) streamUrlCache.set(cacheKey, { timestamp: Date.now(), data });
  if (cleanId) streamUrlCache.set(cleanId.toLowerCase() + '_' + quality, { timestamp: Date.now(), data });

  const reqQueryTail = (parsedUrl && parsedUrl.query) || {};
  const isPrefetchTail = reqQueryTail.prefetch === '1' || reqQueryTail.prefetch === 'true';
  const allowDiskCacheTail = !isPrefetchTail && (reqQueryTail.allowCache === '1' || reqQueryTail.allowCache === 'true');
  if (allowDiskCacheTail && !forShare && streamUrl) {
    setTimeout(() => {
      if (!streamUrl.includes('.m3u8')) {
        cacheResolvedStreamToDisk(streamUrl, cleanId, cleanId, platform, meta).catch(() => {});
      } else {
        downloadTrackToDisk(trackUrl, cleanId, platform, meta).catch(() => {});
      }
    }, 2000);
  }

  if (res.writableEnded) return;
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function upgradeArtworkUrl(u) {
  if (!u || typeof u !== 'string') return '';
  return u
    .replace(new RegExp('\\/(\\d{2,3})x(\\d{2,3})(bb|cc|sr)?\\.(jpg|png|webp)', 'i'), '/1200x1200bb.$4')
    .replace(new RegExp('\\/picture\\/([^/]+)\\/\\d+x\\d+-', 'i'), '/picture/$1/1000x1000-')
    .replace(new RegExp('=w\\d+-h\\d+[^&?]*', 'i'), '=w1400-h1400-l90-rj')
    .replace(new RegExp('-(?:large|t500x500|crop)\\.(jpg|png)', 'i'), '-t1080x1080.$1');
}

async function fetchItunesArtistAlbums(artistName) {
  if (!artistName || !artistName.trim()) return [];
  try {
    const target = artistName.toLowerCase().trim();
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(artistName)}&entity=album&limit=35`;
    const data = await fetchItunesJson(url);
    const results = (data && Array.isArray(data.results)) ? data.results : [];
    return results
      .filter(r => r && String(r.artistName || '').toLowerCase().trim() === target && (r.trackCount || 0) >= 2)
      .map(r => ({
        id: String(r.collectionId),
        title: r.collectionName,
        artist: r.artistName,
        cover: upgradeArtworkUrl(r.artworkUrl100 || ''),
        year: r.releaseDate ? r.releaseDate.slice(0, 4) : '',
        trackCount: r.trackCount || 0,
        source: 'itunes'
      }));
  } catch (e) {
    return [];
  }
}

const LASTFM_ARTIST_API_KEY = '4b4f73bda181868353f9b438604adf52';
const geniusArtCache = new Map();
const geniusArtInFlight = new Map();
const dzArtistFullCache = new Map();
const dzArtistFullInFlight = new Map();
const lfmArtistInfoCache = new Map();
const lfmArtistInfoInFlight = new Map();
const lfmArtistTopCache = new Map();
const lfmArtistTopInFlight = new Map();
const artistMetaCache = new Map();
const artistMetaInFlight = new Map();
const artistAlbumsCache = new Map();
const artistAlbumsInFlight = new Map();
const artistSimilarCache = new Map();
const artistSimilarInFlight = new Map();

function lruGet(map, key) {
  const entry = map.get(key);
  if (!entry) return undefined;
  if (entry.exp && Date.now() > entry.exp) {
    map.delete(key);
    return undefined;
  }
  map.delete(key);
  map.set(key, entry);
  return entry.val;
}

function lruSet(map, key, val, ttlMs, maxSize = 100) {
  map.delete(key);
  map.set(key, { val, exp: Date.now() + ttlMs });
  boundMap(map, maxSize);
}

async function fetchLfmArtistInfoCached(artistName) {
  const clean = (artistName || '').trim();
  if (!clean) return null;
  const key = normalizeArtistName(clean) || clean.toLowerCase();
  const cached = lruGet(lfmArtistInfoCache, key);
  if (cached !== undefined) return cached;
  if (lfmArtistInfoInFlight.has(key)) return lfmArtistInfoInFlight.get(key);
  const p = httpGetJson(
    `https://ws.audioscrobbler.com/2.0/?method=artist.getinfo&artist=${encodeURIComponent(clean)}&api_key=${LASTFM_ARTIST_API_KEY}&format=json`,
    4000
  ).then((data) => {
    if (!data) return null;
    const valid = data.artist ? data : null;
    lruSet(lfmArtistInfoCache, key, valid, valid ? 30 * 60 * 1000 : 15 * 1000, 120);
    return valid;
  }).catch(() => null).finally(() => {
    lfmArtistInfoInFlight.delete(key);
  });
  lfmArtistInfoInFlight.set(key, p);
  return p;
}

async function fetchLfmTopTracksCached(artistName) {
  const clean = (artistName || '').trim();
  if (!clean) return null;
  const key = normalizeArtistName(clean) || clean.toLowerCase();
  const cached = lruGet(lfmArtistTopCache, key);
  if (cached !== undefined) return cached;
  if (lfmArtistTopInFlight.has(key)) return lfmArtistTopInFlight.get(key);
  const p = httpGetJson(
    `https://ws.audioscrobbler.com/2.0/?method=artist.gettoptracks&artist=${encodeURIComponent(clean)}&api_key=${LASTFM_ARTIST_API_KEY}&format=json&limit=50`,
    4000
  ).then((data) => {
    if (!data) return null;
    const valid = data.toptracks ? data : null;
    lruSet(lfmArtistTopCache, key, valid, valid ? 30 * 60 * 1000 : 15 * 1000, 120);
    return valid;
  }).catch(() => null).finally(() => {
    lfmArtistTopInFlight.delete(key);
  });
  lfmArtistTopInFlight.set(key, p);
  return p;
}

const dzArtistAlbumsCache = new Map();
const dzArtistAlbumsInFlight = new Map();

async function fetchDeezerArtistAlbumsCached(artistId) {
  if (!artistId) return null;
  const key = String(artistId);
  const cached = lruGet(dzArtistAlbumsCache, key);
  if (cached !== undefined) return cached;
  if (dzArtistAlbumsInFlight.has(key)) return dzArtistAlbumsInFlight.get(key);
  const p = httpGetJson(`https://api.deezer.com/artist/${encodeURIComponent(key)}/albums?limit=50`, 2600)
    .then((data) => {
      lruSet(dzArtistAlbumsCache, key, data, data ? 20 * 60 * 1000 : 2 * 60 * 1000, 100);
      return data;
    })
    .catch(() => null)
    .finally(() => {
      dzArtistAlbumsInFlight.delete(key);
    });
  dzArtistAlbumsInFlight.set(key, p);
  return p;
}

async function resolveDeezerArtistCached(artistName, hintTrack = '') {
  const cleanName = (artistName || '').replace(/ - Topic|VEVO|Official|Records/gi, '').trim();
  if (!cleanName) return null;
  const norm = (s) => (s || '').toLowerCase().trim();
  const normClean = norm(cleanName);
  const normTranslit = (s) => {
    const cyrMap = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', і: 'i', ї: 'yi', є: 'ye', ґ: 'g' };
    return String(s || '').toLowerCase()
      .split('').map(c => cyrMap[c] !== undefined ? cyrMap[c] : c).join('')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  };
  const cleanHint = hintTrack ? cleanTitleForMatching(hintTrack) : '';
  const baseKey = normalizeArtistName(cleanName) || normClean;
  const key = cleanHint ? `${baseKey}::${cleanHint}` : baseKey;
  const cachedExact = lruGet(dzArtistFullCache, key);
  if (cachedExact !== undefined) return cachedExact;
  if (!cleanHint) {
    const cachedBase = lruGet(dzArtistFullCache, baseKey);
    if (cachedBase !== undefined) return cachedBase;
  }
  if (dzArtistFullInFlight.has(key)) return dzArtistFullInFlight.get(key);
  if (!cleanHint && dzArtistFullInFlight.has(baseKey)) return dzArtistFullInFlight.get(baseKey);

  const p = (async () => {
    try {
      const queries = [
        httpGetJson(`https://api.deezer.com/search/artist?q=${encodeURIComponent(cleanName)}&limit=12`, 2500)
      ];
      if (cleanHint) {
        queries.push(httpGetJson(`https://api.deezer.com/search?q=${encodeURIComponent(cleanName + ' ' + hintTrack)}&limit=10`, 2500));
      }
      const [artRes, trackRes] = await Promise.all(queries);

      const candidates = (artRes && Array.isArray(artRes.data)) ? artRes.data : [];
      let matchingCandidates = candidates.filter(c => c && norm(c.name) === normClean);
      if (!matchingCandidates.length) {
        matchingCandidates = candidates.filter(c => c && normTranslit(c.name) === normTranslit(cleanName));
      }

      if (cleanHint && trackRes && Array.isArray(trackRes.data)) {
        for (const item of trackRes.data) {
          const cTit = cleanTitleForMatching(item?.title_short || item?.title || '');
          const artName = item?.artist?.name || '';
          if (item?.artist?.id && cTit && (cTit === cleanHint || cTit.includes(cleanHint) || cleanHint.includes(cTit)) && (norm(artName) === normClean || normTranslit(artName) === normTranslit(cleanName))) {
            const fromList = matchingCandidates.find(c => c && c.id === item.artist.id) || candidates.find(c => c && c.id === item.artist.id);
            if (fromList) return fromList;
            const fullArtist = await httpGetJson(`https://api.deezer.com/artist/${item.artist.id}`, 2000).catch(() => null);
            return (fullArtist && fullArtist.id) ? fullArtist : item.artist;
          }
        }
      }

      if (matchingCandidates.length > 0) {
        return matchingCandidates[0];
      }
      return null;
    } catch (_) {
      return null;
    }
  })().then((found) => {
    const ttl = found ? 30 * 60 * 1000 : 2 * 60 * 1000;
    lruSet(dzArtistFullCache, key, found, ttl, 120);
    if (found && baseKey !== key && lruGet(dzArtistFullCache, baseKey) === undefined) {
      lruSet(dzArtistFullCache, baseKey, found, ttl, 120);
    }
    return found;
  }).finally(() => {
    dzArtistFullInFlight.delete(key);
  });

  dzArtistFullInFlight.set(key, p);
  return p;
}

async function fetchGeniusArtistArt(artistName, hintTrack = '') {
  const clean = (artistName || '').replace(/ - Topic|VEVO|Official|Records/gi, '').trim();
  if (!clean) return null;
  const cleanHint = (hintTrack || '').trim();

  const cacheKey = (clean + '::' + cleanHint).toLowerCase();
  const cached = lruGet(geniusArtCache, cacheKey);
  if (cached !== undefined) return cached;
  const baseKey = (clean + '::').toLowerCase();
  if (cleanHint) {
    const cachedBase = lruGet(geniusArtCache, baseKey);
    if (cachedBase !== undefined) return cachedBase;
  }
  if (geniusArtInFlight.has(cacheKey)) return geniusArtInFlight.get(cacheKey);
  if (cleanHint && geniusArtInFlight.has(baseKey)) return geniusArtInFlight.get(baseKey);

  const p = (async () => {
    try {
      const nc = normalizeArtistName(clean);
      let artistObj = null;

      const reqs = [
        httpGetJson(`https://genius.com/api/search/multi?q=${encodeURIComponent(clean)}`, 2000, {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        })
      ];
      if (cleanHint) {
        reqs.push(
          httpGetJson(`https://genius.com/api/search/multi?q=${encodeURIComponent(clean + ' ' + cleanHint)}`, 2000, {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
          })
        );
      }
      const [data, hintData] = await Promise.all(reqs);

      if (cleanHint && hintData) {
        const hintSections = hintData?.response?.sections || [];
        const normHint = cleanTitleForMatching(cleanHint);
        for (const sType of ['top_hit', 'song']) {
          const sec = hintSections.find(s => s && s.type === sType);
          if (sec && Array.isArray(sec.hits)) {
            for (const h of sec.hits) {
              const res = h?.result;
              const pa = res?.primary_artist;
              const cTit = cleanTitleForMatching(res?.title || res?.name || '');
              if (pa && pa.name && normalizeArtistName(pa.name) === nc && cTit && normHint && (cTit === normHint || cTit.includes(normHint) || normHint.includes(cTit))) {
                artistObj = pa;
                break;
              }
            }
          }
          if (artistObj) break;
        }
      }

      const sections = data?.response?.sections || [];
      const artistSection = sections.find(s => s && s.type === 'artist');
      if (!artistObj && artistSection && Array.isArray(artistSection.hits) && artistSection.hits.length > 0) {
        const match = artistSection.hits.find(h => {
          const na = normalizeArtistName(h.result?.name);
          return na && nc && na === nc;
        });
        if (match) {
          artistObj = match.result;
        }
      }

      if (!artistObj) {
        for (const sType of ['top_hit', 'song']) {
          const sec = sections.find(s => s && s.type === sType);
          if (sec && Array.isArray(sec.hits) && sec.hits.length > 0) {
            for (const h of sec.hits) {
              const cand = (h.result?._type === 'artist' || h.type === 'artist') ? h.result : h.result?.primary_artist;
              if (cand && cand.name) {
                const na = normalizeArtistName(cand.name);
                if (na && nc && na === nc) {
                  artistObj = cand;
                  break;
                }
              }
            }
            if (artistObj) break;
          }
        }
      }

      if (!artistObj) return null;
      const na = normalizeArtistName(artistObj.name);
      if (!na || !nc || na !== nc) return null;

      const isDefault = u => !u || /default_avatar|default_cover|assets\.genius\.com/i.test(u);
      let banner = !isDefault(artistObj.header_image_url) ? artistObj.header_image_url : '';
      let avatar = !isDefault(artistObj.image_url) ? artistObj.image_url : '';

      if (artistObj.id && !banner) {
        try {
          const artistData = await httpGetJson(`https://genius.com/api/artists/${artistObj.id}?text_format=plain`, 2000, {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
          });
          const a = artistData?.response?.artist;
          if (a) {
            if (!banner && !isDefault(a.header_image_url)) banner = a.header_image_url;
            if (!avatar && !isDefault(a.image_url)) avatar = a.image_url;
          }
        } catch (_) {}
      }

      return {
        banner,
        avatar,
        name: artistObj.name || clean,
        id: artistObj.id
      };
    } catch (_) {
      return null;
    }
  })().then((res) => {
    const ttl = res ? 30 * 60 * 1000 : 10 * 60 * 1000;
    lruSet(geniusArtCache, cacheKey, res, ttl, 100);
    if (baseKey !== cacheKey) lruSet(geniusArtCache, baseKey, res, ttl, 100);
    return res;
  }).finally(() => {
    geniusArtInFlight.delete(cacheKey);
  });

  geniusArtInFlight.set(cacheKey, p);
  return p;
}

async function fetchMusicBio(artistName, geniusArtistId = null) {
  const clean = (artistName || '').trim();
  if (!clean) return '';

  try {
    const lfmData = await fetchLfmArtistInfoCached(clean);
    const bioSummary = lfmData?.artist?.bio?.summary || lfmData?.artist?.bio?.content || '';
    if (bioSummary) {
      const cleanBio = bioSummary.replace(/<[^>]*>/g, '').replace(/\s*Read more on Last\.fm.*/i, '').trim();
      if (cleanBio.length > 20) return cleanBio;
    }
  } catch (_) {}

  let artistId = geniusArtistId;
  if (!artistId) {
    try {
      const gArt = await fetchGeniusArtistArt(clean);
      if (gArt && gArt.id) artistId = gArt.id;
    } catch (_) {}
  }

  if (artistId) {
    try {
      const gData = await httpGetJson(`https://genius.com/api/artists/${artistId}?text_format=plain`, 2200, {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      });
      let plain = gData?.response?.artist?.description?.plain;
      if (!plain && gData?.response?.artist?.description?.dom) {
        const extractDom = (node) => {
          if (!node) return '';
          if (typeof node === 'string') return node;
          if (Array.isArray(node)) return node.map(extractDom).join('');
          if (node.children) return extractDom(node.children);
          return '';
        };
        plain = extractDom(gData.response.artist.description.dom);
      }
      if (plain && typeof plain === 'string') {
        let cleanBio = plain
          .replace(/\n\s*(?:Дискография|Discography|Альбомы|Albums|Треки|Tracks|Официальный сайт|Сообщество ВКонтакте|Страница ВКонтакте|Телеграм-канал|YouTube|TikTok|SoundCloud|Twitch|Instagram|Twitter|VK|Ссылки|Contacts)[\s\S]*$/i, '')
          .replace(/<[^>]*>/g, '')
          .trim();
        if (cleanBio.length > 30) return cleanBio;
      }
    } catch (_) {}
  }

  return '';
}

async function fetchGeniusArtistAlbums(artistName, geniusArtistId = null) {
  if (!artistName) return [];
  const clean = (artistName || '').replace(/ - Topic|VEVO|Official|Records/gi, '').trim();
  if (!clean) return [];
  const targetNorm = normalizeArtistName(clean);
  const out = [];
  const seenTitles = new Set();

  let gId = geniusArtistId;
  if (!gId) {
    try {
      const gArt = await fetchGeniusArtistArt(clean);
      if (gArt && gArt.id) gId = gArt.id;
    } catch (_) {}
  }
  if (!gId) return [];

  const addGeniusAlbum = (alb) => {
    if (!alb || !alb.name || !alb.id) return;
    const albArtist = alb.artist?.name || clean;
    if (alb.artist?.name && normalizeArtistName(alb.artist.name) !== targetNorm && !normalizeArtistName(alb.artist.name).includes(targetNorm)) {
      return;
    }
    const normTitle = cleanTitleForMatching(alb.name);
    if (!normTitle || seenTitles.has(normTitle)) return;
    seenTitles.add(normTitle);
    const isDef = u => !u || /default_avatar|default_cover|assets\.genius\.com/i.test(u);
    const cover = !isDef(alb.cover_art_url) ? alb.cover_art_url : (!isDef(alb.cover_art_thumbnail_url) ? alb.cover_art_thumbnail_url : '');
    const year = alb.release_date_components?.year ? String(alb.release_date_components.year) : (alb.release_date_for_display ? String(alb.release_date_for_display).slice(-4) : '');
    const cleanAlbTitle = String(alb.name || '').trim();
    out.push({
      id: `gn_alb_${alb.id}`,
      title: cleanAlbTitle || alb.name,
      artist: albArtist,
      cover,
      year: /^\d{4}$/.test(year) ? year : '',
      trackCount: 0,
      recordType: 'album',
      source: 'genius'
    });
  };

  try {
    const gAlbData = await httpGetJson(`https://genius.com/api/artists/${gId}/albums?per_page=50`, 2200, {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
    });
    const list = gAlbData?.response?.albums || [];
    for (const a of list) addGeniusAlbum(a);
  } catch (_) {}

  return out;
}

async function fetchArchivedAlbums(artistName) {
  if (!artistName) return [];
  const norm = s => (s || '').toLowerCase().replace(/[^a-z0-9а-яё]/gi, '').trim();
  const targetNorm = norm(artistName);
  const archived = [];
  const seenTitles = new Set();

  const mbUrl = `https://musicbrainz.org/ws/2/release-group?query=artist:%22${encodeURIComponent(artistName)}%22+AND+(type:album+OR+type:ep)&fmt=json&limit=50`;
  const iaUrl = `https://archive.org/advancedsearch.php?q=creator:(%22${encodeURIComponent(artistName)}%22)%20AND%20mediatype:(audio)&fl[]=identifier,title,year,publicdate,creator&rows=25&output=json`;
  const itUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(artistName)}&entity=album&limit=25`;

  const [itRes, mbRes, iaRes] = await Promise.allSettled([
    fetchItunesJson(itUrl, 2600).catch(() => null),
    httpGetJson(mbUrl, 2400, { 'User-Agent': 'RiffMusic/1.0.0 (contact@riffmusic.app)', 'Accept': 'application/json' }),
    httpGetJson(iaUrl, 2400, { 'User-Agent': 'RiffMusic/1.0.0 (contact@riffmusic.app)', 'Accept': 'application/json' })
  ]);

  const itData = itRes.status === 'fulfilled' ? itRes.value : null;
  if (itData && Array.isArray(itData.results)) {
    for (const alb of itData.results) {
      if (!alb || !alb.collectionName || !alb.collectionId) continue;
      const cTitle = norm(alb.collectionName);
      if (!cTitle || seenTitles.has(cTitle)) continue;
      if (norm(alb.artistName) !== targetNorm && !norm(alb.artistName).includes(targetNorm)) continue;
      seenTitles.add(cTitle);
      const year = alb.releaseDate ? alb.releaseDate.slice(0, 4) : '';
      const cover = alb.artworkUrl100 ? alb.artworkUrl100.replace('100x100', '600x600') : '';
      archived.push({
        id: String(alb.collectionId),
        title: alb.collectionName,
        artist: artistName,
        cover: cover,
        year: year,
        trackCount: alb.trackCount || 0,
        recordType: 'album',
        source: 'itunes',
        isArchived: false
      });
    }
  }

  const mbData = mbRes.status === 'fulfilled' ? mbRes.value : null;
  if (mbData && Array.isArray(mbData['release-groups'])) {
    for (const rg of mbData['release-groups']) {
      if (!rg || !rg.title || !rg.id) continue;
      const cTitle = norm(rg.title);
      if (!cTitle || seenTitles.has(cTitle)) continue;
      const credits = Array.isArray(rg['artist-credit']) ? rg['artist-credit'] : [];
      const matchesArtist = credits.some(c => c && (norm(c.name) === targetNorm || norm(c.artist?.name) === targetNorm)) || credits.length === 0;
      if (!matchesArtist) continue;
      seenTitles.add(cTitle);
      const year = rg['first-release-date'] ? rg['first-release-date'].slice(0, 4) : '';
      const cover = `https://coverartarchive.org/release-group/${rg.id}/front-250`;
      archived.push({
        id: `mb_${rg.id}`,
        title: rg.title,
        artist: artistName,
        cover: cover,
        year: year,
        trackCount: rg.count || 0,
        recordType: (rg['primary-type'] || 'album').toLowerCase(),
        source: 'musicbrainz-archive',
        isArchived: true
      });
    }
  }

  const iaData = iaRes.status === 'fulfilled' ? iaRes.value : null;
  if (iaData && iaData.response && Array.isArray(iaData.response.docs)) {
    for (const doc of iaData.response.docs) {
      if (!doc || !doc.title || !doc.identifier) continue;
      let cleanTitle = doc.title.replace(new RegExp(`^${artistName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-–—:]\\s*`, 'i'), '').trim();
      const cTitle = norm(cleanTitle);
      if (!cTitle || seenTitles.has(cTitle)) continue;
      seenTitles.add(cTitle);
      const year = doc.year ? String(doc.year) : (doc.publicdate ? String(doc.publicdate).slice(0, 4) : '');
      const cover = `https://archive.org/services/img/${doc.identifier}`;
      archived.push({
        id: `ia_${doc.identifier}`,
        title: cleanTitle,
        artist: artistName,
        cover: cover,
        year: year,
        trackCount: 0,
        recordType: 'album',
        source: 'internet-archive',
        isArchived: true
      });
    }
  }

  return archived;
}

async function fetchLastFmArtistPhotos(artistName) {
  const clean = (artistName || '').trim();
  if (!clean) return [];
  try {
    const artistSlug = encodeURIComponent(clean).replace(/%20/g, '+');
    const fetched = await fetchHtmlWithRedirects(`https://www.last.fm/music/${artistSlug}/+images`, 3, 2200);
    const html = (fetched && fetched.body) ? fetched.body : '';
    if (!html) return [];
    const urls = [];
    const seenHashes = new Set();
    const re = /(?:lastfm\.freetls\.fastly\.net\/i\/u\/(?:avatar170s|300x300|ar0|770x0|300x300)\/|\/\+images\/)([a-f0-9]{32})/gi;
    let m;
    while ((m = re.exec(html)) !== null) {
      const hash = m[1].toLowerCase();
      if (!hash || hash === '2a96cbd8b46e442fc41c2b86b821562f' || seenHashes.has(hash)) continue;
      seenHashes.add(hash);
      urls.push(`https://lastfm.freetls.fastly.net/i/u/770x0/${hash}.jpg`);
      if (urls.length >= 8) break;
    }
    return urls;
  } catch (_) {
    return [];
  }
}

const artistBannerCache = new Map();

function getCachedArtistBanner(name, artistId = '') {
  const keys = [];
  if (artistId) keys.push(`id:${String(artistId).trim()}`);
  if (name) keys.push(`name:${String(name).trim().toLowerCase()}`);
  const now = Date.now();
  for (const k of keys) {
    const entry = artistBannerCache.get(k);
    if (entry && now < entry.exp) return entry;
  }
  return null;
}

function setCachedArtistBanner(name, artistId, data) {
  if (!data || (!data.banner && (!Array.isArray(data.banners) || data.banners.length === 0))) return;
  const entry = {
    banner: data.banner || (data.banners && data.banners[0]) || '',
    banners: Array.isArray(data.banners) ? data.banners.slice() : [],
    avatar: data.avatar || '',
    exp: Date.now() + 3600 * 1000
  };
  if (name) artistBannerCache.set(`name:${String(name).trim().toLowerCase()}`, entry);
  if (artistId) artistBannerCache.set(`id:${String(artistId).trim()}`, entry);
  boundMap(artistBannerCache, 120);
}

async function fetchArtistInfo(artistName, hintTrack = '') {
  const cleanName = (artistName || '').replace(/ - Topic|VEVO/gi, '').trim();
  if (!cleanName) {
    return { name: '', bio: '', avatar: '', banner: '', albums: [], isVerified: false, isKnownArtist: false, fans: 0, monthlyListeners: '', tracks: [] };
  }
  const norm = (s) => (s || '').toLowerCase().trim();
  const normClean = norm(cleanName);
  const normTranslit = (s) => {
    const cyrMap = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', і: 'i', ї: 'yi', є: 'ye', ґ: 'g' };
    return String(s || '').toLowerCase()
      .split('').map(c => cyrMap[c] !== undefined ? cyrMap[c] : c).join('')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  };
  const matchesTargetArtist = (trackArtist, trackTitle) => {
    const rawArtist = String(trackArtist || '').trim();
    if (!rawArtist) return false;
    const tokens = rawArtist.split(/[,;&\/]|\b(?:feat\.?|ft\.?)\b/i).map(s => s.trim()).filter(Boolean);
    const hasArtistToken = tokens.some(tok => norm(tok) === normClean || normTranslit(tok) === normTranslit(cleanName));
    if (!hasArtistToken) return false;

    const isRemixOrVariant = /\b(remix|bootleg|mashup|nightcore|karaoke|tribute|cover|8d|reworked)\b/i.test(String(trackTitle || ''));
    if (isRemixOrVariant && norm(rawArtist) !== normClean) {
      return false;
    }
    return true;
  };
  const baseCacheKey = 'v5::' + normClean;
  const cacheKey = hintTrack ? ('v5::' + (cleanName + '::' + hintTrack).toLowerCase()) : baseCacheKey;
  const checkArtistCache = (k) => {
    const entry = artistCache.get(k);
    if (!entry) return null;
    if (entry._cachedAt && Date.now() - entry._cachedAt > 20 * 60 * 1000) {
      artistCache.delete(k);
      return null;
    }
    artistCache.delete(k);
    artistCache.set(k, entry);
    return entry;
  };
  const cachedExact = checkArtistCache(cacheKey);
  if (cachedExact) return cachedExact;
  if (hintTrack) {
    const cachedBase = checkArtistCache(baseCacheKey);
    if (cachedBase && Array.isArray(cachedBase.tracks) && cachedBase.tracks.length > 0) {
      const normHint = cleanTitleForMatching(hintTrack);
      if (!normHint || cachedBase.tracks.some(tr => tr && cleanTitleForMatching(tr.title).includes(normHint))) {
        return cachedBase;
      }
    }
  }

  const withTimeout = (promise, ms, fallback) => new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, ms);
    Promise.resolve(promise).then((val) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(val);
      }
    }).catch(() => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(fallback);
      }
    });
  });

  let bio = '';
  let avatar = '';
  let banner = '';
  let isVerified = false;
  let isKnownArtist = false;
  let fansCount = 0;
  let monthlyListeners = '';
  let monthlyListenersCount = 0;
  let tracks = [];
  let albums = [];
  let resolvedName = cleanName;

  const cachedBanner = getCachedArtistBanner(cleanName);
  const pDeezerBundle = resolveDeezerArtistCached(cleanName, hintTrack).then(async (artistMatch) => {
    if (!artistMatch || !artistMatch.id) return { artistMatch: null, topData: null, albData: null };
    const [topData, albData] = await Promise.all([
      httpGetJson(`https://api.deezer.com/artist/${artistMatch.id}/top?limit=100`, 2600).catch(() => null),
      fetchDeezerArtistAlbumsCached(artistMatch.id).catch(() => null)
    ]);
    return { artistMatch, topData, albData };
  }).catch(() => ({ artistMatch: null, topData: null, albData: null }));

  const phase1 = await Promise.allSettled([
    pDeezerBundle,
    cachedBanner ? Promise.resolve(null) : withTimeout(fetchGeniusArtistArt(cleanName, hintTrack), 1800, null),
    withTimeout(fetchLfmArtistInfoCached(cleanName), 3500, null),
    withTimeout(fetchLfmTopTracksCached(cleanName), 3500, null)
  ]);

  const dzBundle = phase1[0].status === 'fulfilled' && phase1[0].value ? phase1[0].value : { artistMatch: null, topData: null, albData: null };
  const artistMatch = dzBundle.artistMatch;
  const topData = dzBundle.topData;
  const albData = dzBundle.albData;
  const geniusArt = phase1[1].status === 'fulfilled' ? phase1[1].value : null;
  const lfmInfoData = phase1[2].status === 'fulfilled' ? phase1[2].value : null;
  const lfmTopData = phase1[3].status === 'fulfilled' ? phase1[3].value : null;

  if (cachedBanner) {
    if (cachedBanner.banner) banner = cachedBanner.banner;
    if (cachedBanner.avatar) avatar = cachedBanner.avatar;
  }
  if (geniusArt && geniusArt.banner) {
    banner = geniusArt.banner;
  }
  if (!avatar && geniusArt && geniusArt.avatar) {
    avatar = geniusArt.avatar;
  }
  if (lfmInfoData && lfmInfoData.artist) {
    const bioSummary = lfmInfoData.artist.bio?.summary || lfmInfoData.artist.bio?.content || '';
    if (bioSummary) {
      const cleanedBio = bioSummary.replace(/<[^>]*>/g, '').replace(/\s*Read more on Last\.fm.*/i, '').trim();
      if (cleanedBio.length > 20) bio = cleanedBio;
    }
    const lfmListeners = parseListenerCount(lfmInfoData.artist.stats?.listeners || 0);
    if (lfmListeners > 0) {
      fansCount = Math.max(fansCount, lfmListeners);
      monthlyListenersCount = lfmListeners;
      monthlyListeners = `${lfmListeners.toLocaleString('en-US')} monthly listeners`;
    }
  }

  if (artistMatch && artistMatch.id) {
    resolvedName = artistMatch.name || cleanName;
    avatar = upgradeArtworkUrl(artistMatch.picture_xl || artistMatch.picture_big || artistMatch.picture_medium || '') || avatar;
    banner = (geniusArt && geniusArt.banner) ? geniusArt.banner : (banner || avatar);
    fansCount = Math.max(fansCount, parseListenerCount(artistMatch.nb_fan || 0));
    isKnownArtist = true;
    isVerified = fansCount > 30000;

    try {
      const [extraBio, geniusAlbums] = await Promise.all([
        (!bio && geniusArt?.id) ? withTimeout(fetchMusicBio(cleanName, geniusArt.id), 1800, '') : Promise.resolve(''),
        (geniusArt?.id) ? withTimeout(fetchGeniusArtistAlbums(resolvedName || cleanName, geniusArt.id), 2000, []) : Promise.resolve([])
      ]);
      if (!bio && extraBio) bio = extraBio;

      if (topData && Array.isArray(topData.data)) {
        const filtered = topData.data.filter(t => t && (t.artist?.id === artistMatch.id || (t.contributors || []).some(c => c && c.id === artistMatch.id)));
        tracks = filtered.map(item => {
          const dur = Number(item.duration) || 0;
          const cover = item.album?.cover_xl || item.album?.cover_big || item.album?.cover_medium || avatar;
          return {
            id: `dz_${item.id}`,
            title: item.title || 'untitled',
            artist: item.artist?.name || resolvedName,
            duration: dur,
            durationMs: dur * 1000,
            thumbnail: cover,
            cover: cover,
            url: '',
            searchQuery: `${item.artist?.name || resolvedName} - ${item.title || ''}`,
            platform: 'youtube',
            isCached: false,
            isExplicit: Boolean(item.explicit_lyrics || item.explicit_content_lyrics === 1 || item.explicit_content_lyrics || isTextExplicit(item.title || ''))
          };
        });
      }

      if (albData && Array.isArray(albData.data)) {
        const rawAlbums = albData.data.filter(a => a && a.title && (a.artist?.id === artistMatch.id || norm(a.artist?.name || artistMatch.name) === normClean));
        albums = [];
        const existingTrackTitles = new Set(tracks.map(t => cleanTitleForMatching(t.title)));
        for (const a of rawAlbums) {
          const isSingle = a.nb_tracks === 1 || (a.record_type === 'single' && (!a.nb_tracks || a.nb_tracks <= 1));
          if (isSingle) {
            const cTitle = cleanTitleForMatching(a.title);
            if (cTitle && !existingTrackTitles.has(cTitle)) {
              existingTrackTitles.add(cTitle);
              tracks.push({
                id: `dz_s_${a.id}`,
                title: a.title,
                artist: artistMatch.name || resolvedName,
                duration: 0,
                durationMs: 0,
                thumbnail: upgradeArtworkUrl(a.cover_xl || a.cover_big || a.cover_medium || avatar),
                url: '',
                searchQuery: `${artistMatch.name || resolvedName} - ${a.title}`,
                platform: 'ytmusic',
                isCached: false,
                isExplicit: Boolean(a.explicit_lyrics || isTextExplicit(a.title))
              });
            }
          } else {
            albums.push({
              id: String(a.id),
              title: a.title,
              artist: artistMatch.name,
              cover: upgradeArtworkUrl(a.cover_xl || a.cover_big || a.cover_medium || ''),
              year: a.release_date ? a.release_date.slice(0, 4) : '',
              trackCount: a.nb_tracks || 0,
              recordType: a.record_type || 'album',
              source: 'deezer'
            });
          }
        }
      }

      if (Array.isArray(geniusAlbums) && geniusAlbums.length > 0) {
        const existingTitles = new Set(albums.map(a => (a.title || '').toLowerCase().replace(/[^a-z0-9а-яё]/gi, '').trim()));
        for (const galb of geniusAlbums) {
          const normT = (galb.title || '').toLowerCase().replace(/[^a-z0-9а-яё]/gi, '').trim();
          if (normT && !existingTitles.has(normT)) {
            existingTitles.add(normT);
            albums.push(galb);
          }
        }
      }
    } catch (_) {}
  } else {
    const itunesSongsUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(cleanName)}&entity=song&limit=30`;
    const itunesAlbumsUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(cleanName)}&entity=album&limit=25`;
    const [ytmRes, itSongsRes, itAlbumsRes] = await Promise.allSettled([
      withTimeout(searchYtmTracks(cleanName, 25), 3200, []),
      withTimeout(fetchItunesJson(itunesSongsUrl, 2600), 2600, null),
      withTimeout(fetchItunesJson(itunesAlbumsUrl, 2600), 2600, null)
    ]);

    const ytmTracks = ytmRes.status === 'fulfilled' && Array.isArray(ytmRes.value) ? ytmRes.value : [];
    const filteredYtm = ytmTracks.filter(t => t && matchesTargetArtist(t.artist, t.title));
    if (filteredYtm.length >= 4) {
      tracks = filteredYtm;
    }

    const itunesSongsData = itSongsRes.status === 'fulfilled' ? itSongsRes.value : null;
    if (tracks.length < 4 && itunesSongsData && Array.isArray(itunesSongsData.results)) {
      const itTracks = itunesSongsData.results
        .filter(item => item && item.wrapperType === 'track' && matchesTargetArtist(item.artistName, item.trackName))
        .map(item => {
          const dur = Math.round((item.trackTimeMillis || 0) / 1000);
          const cover = item.artworkUrl100 ? item.artworkUrl100.replace('100x100', '600x600') : '';
          return {
            id: `it_${item.trackId}`,
            title: item.trackName || 'untitled',
            artist: item.artistName || resolvedName,
            duration: dur,
            durationMs: item.trackTimeMillis || dur * 1000,
            thumbnail: cover,
            cover: cover,
            url: `https://www.youtube.com/results?search_query=${encodeURIComponent((item.artistName || resolvedName) + ' - ' + (item.trackName || '') + ' official audio')}`,
            searchQuery: `${item.artistName || resolvedName} - ${item.trackName || ''} official audio`,
            platform: 'youtube',
            isCached: false,
            isExplicit: Boolean(item.trackExplicitness === 'explicit' || isTextExplicit(item.trackName || ''))
          };
        });
      if (itTracks.length > 0) tracks = itTracks;
    }

    if (tracks.length === 0 && filteredYtm.length > 0) {
      tracks = filteredYtm;
    }

    const itAlbumsData = itAlbumsRes.status === 'fulfilled' ? itAlbumsRes.value : null;
    if (itAlbumsData && Array.isArray(itAlbumsData.results)) {
      const normKey = s => (s || '').toLowerCase().replace(/[^a-z0-9а-яё]/gi, '').trim();
      const targetKey = normKey(cleanName);
      const seenAlb = new Set();
      for (const alb of itAlbumsData.results) {
        if (!alb || !alb.collectionName || !alb.collectionId) continue;
        if ((alb.trackCount || 0) === 1 || /\s-\s*Single$/i.test(alb.collectionName)) continue;
        const cTitle = normKey(alb.collectionName);
        if (!cTitle || seenAlb.has(cTitle)) continue;
        if (normKey(alb.artistName) !== targetKey && !normKey(alb.artistName).includes(targetKey)) continue;
        seenAlb.add(cTitle);
        albums.push({
          id: String(alb.collectionId),
          title: alb.collectionName,
          artist: alb.artistName || resolvedName,
          cover: alb.artworkUrl100 ? alb.artworkUrl100.replace('100x100', '600x600') : '',
          year: alb.releaseDate ? alb.releaseDate.slice(0, 4) : '',
          trackCount: alb.trackCount || 0,
          recordType: 'album',
          source: 'itunes'
        });
      }
    }
  }

  if (tracks.length < 5) {
    const existingNormTitles = new Set(tracks.map(t => cleanTitleForMatching(t.title)));
    const fetchScRaw = async () => {
      try {
        const cid = await refreshSoundCloudClientId(false);
        const sr = await fetch(`https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(cleanName)}&limit=35&client_id=${cid}`, {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(2800)
        });
        if (sr.ok) {
          const sj = await sr.json();
          if (Array.isArray(sj?.collection)) return sj.collection;
        }
      } catch (_) {}
      return [];
    };

    const [scTracksRes, scRawRes, gSongsRes] = await Promise.allSettled([
      withTimeout(fetchSoundCloudSearch(cleanName, 35), 2800, []),
      withTimeout(fetchScRaw(), 2800, []),
      geniusArt?.id
        ? httpGetJson(`https://genius.com/api/artists/${geniusArt.id}/songs?sort=popularity&per_page=30`, 2200, { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' })
        : Promise.resolve(null)
    ]);

    const scTracks = scTracksRes.status === 'fulfilled' && Array.isArray(scTracksRes.value) ? scTracksRes.value : [];
    const scRawCollection = scRawRes.status === 'fulfilled' && Array.isArray(scRawRes.value) ? scRawRes.value : [];
    const gData = gSongsRes.status === 'fulfilled' ? gSongsRes.value : null;

    const findScMatch = (tTitle) => {
      const normT = cleanTitleForMatching(tTitle);
      if (!normT) return null;
      const rawHit = scRawCollection.find(x => x && cleanTitleForMatching(x.title).includes(normT));
      const cleanHit = scTracks.find(x => x && cleanTitleForMatching(x.title).includes(normT));
      return { rawHit, cleanHit };
    };

    const rawGSongs = gData?.response?.songs || [];
    for (const s of rawGSongs) {
      if (!s || !s.title) continue;
      const primaryArtist = s.primary_artist?.name || s.artist_names || '';
      if (!matchesTargetArtist(primaryArtist, s.title)) continue;
      const cTitle = cleanTitleForMatching(s.title);
      if (!cTitle || existingNormTitles.has(cTitle)) continue;
      existingNormTitles.add(cTitle);
      const isDefImg = u => !u || /default_avatar|default_cover|assets\.genius\.com/i.test(u);
      const scMatch = findScMatch(s.title);
      const scRaw = scMatch?.rawHit;
      const scClean = scMatch?.cleanHit;
      const scCover = scRaw?.artwork_url ? scRaw.artwork_url.replace('-large', '-t500x500') : (scClean?.thumbnail || '');
      const cover = (!isDefImg(s.song_art_image_thumbnail_url) ? s.song_art_image_thumbnail_url : (!isDefImg(s.song_art_image_url) ? s.song_art_image_url : (scCover || avatar))) || '';
      const scPlays = Number(scRaw?.playback_count) || 0;
      const gnViews = Number(s.stats?.pageviews) || 0;
      const bestPlays = Math.max(scPlays, gnViews);
      const dur = scClean?.duration || (scRaw?.duration ? Math.round(scRaw.duration / 1000) : 0);
      const cleanSongTitle = String(s.title || '').trim();
      tracks.push({
        id: scClean?.id ? String(scClean.id) : `gn_${s.id}`,
        title: cleanSongTitle,
        artist: s.primary_artist?.name || resolvedName,
        duration: dur,
        durationMs: dur * 1000,
        thumbnail: cover,
        cover: cover,
        playCount: bestPlays > 0 ? bestPlays : undefined,
        playsText: bestPlays > 0 ? bestPlays.toLocaleString('en-US') : undefined,
        url: scClean?.url || scRaw?.permalink_url || '',
        searchQuery: `${s.primary_artist?.name || resolvedName} - ${cleanSongTitle}`,
        platform: 'soundcloud',
        fromGenius: true,
        isCached: false,
        isExplicit: isTextExplicit(cleanSongTitle)
      });
    }

    for (const rawSc of scRawCollection) {
      if (!rawSc || !rawSc.title) continue;
      const scArtist = (rawSc.user && (rawSc.user.username || rawSc.user.name)) || '';
      const parsed = parseSmartArtistAndTitle(rawSc.title, scArtist);
      if (!matchesTargetArtist(parsed.artist, parsed.title) && !matchesTargetArtist(scArtist, rawSc.title)) continue;
      const cTitle = cleanTitleForMatching(parsed.title);
      if (!cTitle || existingNormTitles.has(cTitle)) continue;
      existingNormTitles.add(cTitle);
      const cover = rawSc.artwork_url ? rawSc.artwork_url.replace('-large', '-t500x500') : (avatar || '');
      const plays = Number(rawSc.playback_count) || 0;
      const dur = rawSc.duration ? Math.round(rawSc.duration / 1000) : 0;
      tracks.push({
        id: String(rawSc.id),
        title: parsed.title,
        artist: resolvedName,
        duration: dur,
        durationMs: dur * 1000,
        thumbnail: cover,
        cover: cover,
        playCount: plays > 0 ? plays : undefined,
        playsText: plays > 0 ? plays.toLocaleString('en-US') : undefined,
        url: normalizeSoundCloudUrl(rawSc.permalink_url || ''),
        searchQuery: `${resolvedName} - ${parsed.title}`,
        platform: 'soundcloud',
        isCached: false,
        isExplicit: isTextExplicit(parsed.title)
      });
    }

    if (tracks.length < 10 && lfmTopData?.toptracks?.track) {
      const lfmList = lfmTopData.toptracks.track;
      const arr = Array.isArray(lfmList) ? lfmList : [lfmList];
      for (const item of arr) {
        if (!item || !item.name) continue;
        const artName = item.artist?.name || resolvedName;
        if (!matchesTargetArtist(artName, item.name)) continue;
        const cTitle = cleanTitleForMatching(item.name);
        if (!cTitle || existingNormTitles.has(cTitle)) continue;
        existingNormTitles.add(cTitle);
        const scMatch = findScMatch(item.name);
        const scRaw = scMatch?.rawHit;
        const scClean = scMatch?.cleanHit;
        const imgs = Array.isArray(item.image) ? item.image : [];
        const rawImg = (imgs.find(x => x.size === 'extralarge') || imgs[imgs.length - 1])?.['#text'] || '';
        const scCover = scRaw?.artwork_url ? scRaw.artwork_url.replace('-large', '-t500x500') : '';
        const validImg = (rawImg && !rawImg.includes('2a96cbd8b46e442fc41c2b86b821562f')) ? rawImg : (scCover || avatar || '');
        const playcount = Math.max(Number(scRaw?.playback_count) || 0, parseInt(item.playcount || '0', 10));
        const dur = scClean?.duration || (Number(item.duration) > 0 ? Number(item.duration) : 0);
        const cleanLfmTitle = String(item.name || '').trim();
        tracks.push({
          id: scClean?.id ? String(scClean.id) : `lfm_${crypto.createHash('md5').update(artName + '::' + cleanLfmTitle).digest('hex').slice(0, 10)}`,
          title: cleanLfmTitle,
          artist: artName,
          duration: dur,
          durationMs: dur * 1000,
          thumbnail: validImg,
          cover: validImg,
          playCount: playcount > 0 ? playcount : undefined,
          playsText: playcount > 0 ? playcount.toLocaleString('en-US') : undefined,
          url: scClean?.url || scRaw?.permalink_url || '',
          searchQuery: `${artName} - ${cleanLfmTitle}`,
          platform: 'soundcloud',
          isCached: false,
          isExplicit: isTextExplicit(cleanLfmTitle)
        });
      }
    }
  }

  if (fansCount > 12000 || (tracks && tracks.length >= 5)) {
    isVerified = true;
    isKnownArtist = true;
  }

  if (lfmTopData?.toptracks?.track && tracks.length > 0) {
    const lfmPlaysMap = new Map();
    const lfmTrackList = lfmTopData.toptracks.track;
    const lfmArr = Array.isArray(lfmTrackList) ? lfmTrackList : [lfmTrackList];
    for (const lt of lfmArr) {
      if (lt && lt.name && lt.playcount) {
        const ct = cleanTitleForMatching(lt.name);
        const cnt = parseInt(lt.playcount, 10) || 0;
        if (ct && cnt > 0) lfmPlaysMap.set(ct, Math.max(lfmPlaysMap.get(ct) || 0, cnt));
      }
    }
    tracks.forEach((t, idx) => {
      const ct = cleanTitleForMatching(t.title);
      const lfmCnt = ct ? (lfmPlaysMap.get(ct) || 0) : 0;
      const curCnt = Number(t.playCount || t.plays || t.listeners || 0);
      const best = Math.max(curCnt, lfmCnt);
      if (best > 0) {
        t.playCount = best;
        t.playsText = best.toLocaleString('en-US');
      } else if (!t.playCount) {
        t._origOrder = idx;
      }
    });
    tracks.sort((a, b) => {
      const pa = Number(a.playCount || a.plays || a.listeners || 0);
      const pb = Number(b.playCount || b.plays || b.listeners || 0);
      if (pb !== pa) return pb - pa;
      return (a._origOrder ?? 0) - (b._origOrder ?? 0);
    });
  }

  const uniqueBanners = [];
  const seenBanners = new Set();
  const pushBanner = (u) => {
    const s = String(u || '').trim();
    if (!s) return;
    const k = s.split('?')[0].toLowerCase();
    if (seenBanners.has(k)) return;
    seenBanners.add(k);
    uniqueBanners.push(s);
  };
  if (cachedBanner && Array.isArray(cachedBanner.banners)) cachedBanner.banners.forEach(pushBanner);
  pushBanner(geniusArt?.banner);
  pushBanner(banner);
  pushBanner(avatar);
  if (!avatar && tracks[0] && (tracks[0].thumbnail || tracks[0].cover)) {
    avatar = tracks[0].thumbnail || tracks[0].cover;
    pushBanner(avatar);
  }

  const result = {
    name: resolvedName,
    bio: (bio || '').trim(),
    avatar: avatar || uniqueBanners[0] || '',
    banner: uniqueBanners[0] || '',
    banners: uniqueBanners,
    albums: albums,
    isVerified: isVerified,
    isKnownArtist: isKnownArtist,
    fans: fansCount,
    monthlyListeners: monthlyListeners,
    monthlyListenersCount: monthlyListenersCount,
    tracks: tracks.slice(0, 100),
    _cachedAt: Date.now()
  };

  setCachedArtistBanner(cleanName, artistMatch?.id || '', result);
  artistCache.delete(cacheKey);
  artistCache.set(cacheKey, result);
  if (baseCacheKey !== cacheKey) {
    artistCache.delete(baseCacheKey);
    artistCache.set(baseCacheKey, result);
  }
  boundMap(artistCache, 60);
  const metaNormKey = normalizeArtistName(cleanName) || normClean;
  lruSet(artistMetaCache, metaNormKey, {
    name: result.name,
    avatar: result.avatar,
    banner: result.banner,
    banners: result.banners,
    bio: result.bio,
    fans: result.fans,
    nb_fan: result.fans,
    monthlyListeners: result.monthlyListeners,
    monthlyListenersCount: result.monthlyListenersCount,
    isVerified: result.isVerified
  }, 20 * 60 * 1000, 80);
  return result;
}

async function handleLocalTrack(req, res, trackId) {
  const parsedUrl = (req && req.url) ? url.parse(req.url, true) : { query: {} };
  const qTitle = parsedUrl.query?.title || '';
  const qArtist = parsedUrl.query?.artist || '';
  const exact = Boolean(parsedUrl.query?.exact === '1' || parsedUrl.query?.exact === 'true');
  const cleanId = cleanTrackId(trackId);
  let filePath = cleanId ? await findCachedFile(cleanId) : null;
  if (!filePath && !(exact && cleanId) && (qTitle || qArtist)) {
    filePath = findCachedFileByMeta(qTitle, qArtist);
  }
  if (!filePath) {
    for (const [cid, meta] of Object.entries(trackMetadataIndex)) {
      if (cid === '__sources' || !meta) continue;
      const idMatched = (cid === cleanId) || (meta.id && cleanTrackId(meta.id) === cleanId);
      const titleMatched = !(exact && cleanId) && meta.title && cleanTrackId(meta.title) === cleanId;
      if (idMatched || titleMatched) {
        const extensions = ['.opus', '.webm', '.m4a', '.mp3'];
        for (const ext of extensions) {
          const fp = path.join(CACHE_DIR, `${cid}${ext}`);
          if (fs.existsSync(fp)) { filePath = fp; break; }
        }
        if (!filePath && !(exact && cleanId) && meta.title) {
          filePath = findCachedFileByMeta(meta.title, meta.artist);
        }
      }
      if (filePath) break;
    }
  }

  if (!filePath) {
    res.writeHead(404);
    return res.end('File not found in local cache');
  }

  try {
    const stat = await fs.promises.stat(filePath);
    const fileSize = stat.size;
    const range = req.headers.range;

    const ext = path.extname(filePath).toLowerCase();
    const mimeTypes = {
      '.opus': 'audio/ogg; codecs=opus',
      '.webm': 'audio/webm',
      '.m4a': 'audio/mp4',
      '.mp3': 'audio/mpeg'
    };
    const contentType = mimeTypes[ext] || 'audio/mpeg';

    if (range) {
      const parsed = parseByteRange(range, fileSize);
      if (!parsed) {
        res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
        res.end();
        return;
      }
      const { start, end } = parsed;
      const chunksize = (end - start) + 1;
      const file = fs.createReadStream(filePath, { start, end });
      const head = {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunksize,
        'Content-Type': contentType,
      };
      res.writeHead(206, head);
      streamFileToResponse(file, res);
    } else {
      const head = {
        'Content-Length': fileSize,
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes'
      };
      res.writeHead(200, head);
      streamFileToResponse(fs.createReadStream(filePath), res);
    }
  } catch (e) {
    res.writeHead(500);
    res.end('Error reading local file');
  }
}

const LIBRARY_MIME_TYPES = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.opus': 'audio/ogg; codecs=opus',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.webm': 'audio/webm',
  '.weba': 'audio/webm'
};

async function handleLibraryFile(req, res, trackId) {
  const item = libraryIndex[trackId];
  if (!item || !item.file) {
    res.writeHead(404);
    return res.end('File not found in library');
  }

  const filePath = path.join(LIBRARY_DIR, item.file);
  try {
    const stat = await fs.promises.stat(filePath);
    const fileSize = stat.size;
    const range = req.headers.range;

    const ext = path.extname(filePath).toLowerCase();
    const contentType = LIBRARY_MIME_TYPES[ext] || 'audio/mpeg';

    if (range) {
      const parsed = parseByteRange(range, fileSize);
      if (!parsed) {
        res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
        res.end();
        return;
      }
      const { start, end } = parsed;
      const chunksize = (end - start) + 1;
      const file = fs.createReadStream(filePath, { start, end });
      const head = {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunksize,
        'Content-Type': contentType,
      };
      res.writeHead(206, head);
      streamFileToResponse(file, res);
    } else {
      const head = {
        'Content-Length': fileSize,
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes'
      };
      res.writeHead(200, head);
      streamFileToResponse(fs.createReadStream(filePath), res);
    }
  } catch (e) {
    res.writeHead(404);
    res.end('File not found in library');
  }
}

async function handleDownloadedTrack(req, res, name) {
  const safeName = path.basename(String(name || ''));
  const ext = path.extname(safeName).toLowerCase();
  const dir = getDownloadsDir();
  const filePath = path.join(dir, safeName);

  if (!safeName || !AUDIO_EXTENSIONS.has(ext) || path.dirname(filePath) !== dir) {
    res.writeHead(404);
    return res.end('File not found in downloads');
  }

  try {
    const stat = await fs.promises.stat(filePath);
    const fileSize = stat.size;
    const range = req.headers.range;

    const contentType = LIBRARY_MIME_TYPES[ext] || 'audio/mpeg';

    if (range) {
      const parsed = parseByteRange(range, fileSize);
      if (!parsed) {
        res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
        res.end();
        return;
      }
      const { start, end } = parsed;
      const chunksize = (end - start) + 1;
      const file = fs.createReadStream(filePath, { start, end });
      const head = {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunksize,
        'Content-Type': contentType,
      };
      res.writeHead(206, head);
      streamFileToResponse(file, res);
    } else {
      const head = {
        'Content-Length': fileSize,
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes'
      };
      res.writeHead(200, head);
      streamFileToResponse(fs.createReadStream(filePath), res);
    }
  } catch (e) {
    res.writeHead(404);
    res.end('File not found in downloads');
  }
}

async function handleGoogleVideoChunkedProxy(req, res, targetUrl, initialUrl) {
  let parsed;
  try { parsed = new URL(targetUrl); } catch (_) { res.writeHead(400); return res.end('Invalid url'); }
  const ua = getUa(parsed);
  const cParam = (parsed.searchParams.get('c') || '').toUpperCase();
  const cookieHdr = ((cParam === 'WEB' || cParam === 'WEB_REMIX' || cParam.startsWith('TVHTML5')) && fs.existsSync(YT_COOKIES_FILE))
    ? (getYtAuthHeaders()?.Cookie || '')
    : '';
  const FIRST_CHUNK = 256 * 1024;
  const CHUNK = 1024 * 1024;
  const mime = (parsed.searchParams.get('mime') || 'audio/mp4').replace(/%2F/i, '/');
  let total = parseInt(parsed.searchParams.get('clen') || '0', 10) || ytContentLengthByUrl.get(targetUrl) || 0;

  const rm = /bytes=(\d*)-(\d*)/i.exec(req.headers.range || '');
  let start = rm && rm[1] !== '' ? parseInt(rm[1], 10) : 0;
  let reqEnd = rm && rm[2] !== '' ? parseInt(rm[2], 10) : null;
  const hadRange = Boolean(rm);

  let aborted = false;
  const activeReqs = new Set();
  const activeRess = new Set();
  res.on('close', () => {
    aborted = true;
    for (const r of activeReqs) { try { r.destroy(); } catch (_) {} }
    for (const r of activeRess) { try { r.destroy(); } catch (_) {} }
    activeReqs.clear();
    activeRess.clear();
  });

  const fetchChunk = (pos, end, useQuery, urlStr) => new Promise((resolve, reject) => {
    if (aborted) return reject(new Error('aborted'));
    let u = urlStr;
    const headers = { 'User-Agent': ua, 'Accept': '*/*', 'Accept-Language': 'en-US,en;q=0.9' };
    if (cookieHdr) headers['Cookie'] = cookieHdr;
    if (useQuery) {
      const uu = new URL(urlStr);
      uu.searchParams.set('range', `${pos}-${end}`);
      u = uu.toString();
    } else {
      headers['Range'] = `bytes=${pos}-${end}`;
    }
    const isIpv6Chunk = /ip=[^&]*(?:%3A|:)/i.test(u);
    const isIpv4Chunk = !isIpv6Chunk && /ip=\d+\.\d+\.\d+\.\d+/i.test(u);
    const chunkAgent = isIpv6Chunk ? keepAliveHttpsAgentV6 : (isIpv4Chunk ? keepAliveHttpsAgentV4 : keepAliveHttpsAgent);
    const r = https.request(u, { method: 'GET', ...(isIpv6Chunk ? { family: 6 } : (isIpv4Chunk ? { family: 4 } : {})), agent: chunkAgent, headers, timeout: 15000 }, (pr) => {
      activeReqs.delete(r);
      if ([301, 302, 303, 307, 308].includes(pr.statusCode) && pr.headers.location) {
        pr.resume();
        return resolve({ redirect: new URL(pr.headers.location, u).toString() });
      }
      resolve({ pr });
    });
    activeReqs.add(r);
    r.on('timeout', () => { activeReqs.delete(r); r.destroy(new Error('chunk timeout')); });
    r.on('error', (err) => { activeReqs.delete(r); reject(err); });
    r.end();
  });

  const getChunk = async (pos, end, state) => {
    let lastStatus = 0;
    const modes = state.preferHeader ? [false, true] : [true, false];
    for (let attempt = 0; attempt < 2; attempt++) {
      let sawHardReject = false;
      for (const useQuery of modes) {
        if (aborted) throw new Error('aborted');
        let out;
        try { out = await fetchChunk(pos, end, useQuery, state.url); } catch (e) { continue; }
        if (out.redirect) { state.url = out.redirect; try { out = await fetchChunk(pos, end, useQuery, state.url); } catch (e) { continue; } }
        if (out.pr && (out.pr.statusCode === 206 || out.pr.statusCode === 200)) {
          state.preferHeader = !useQuery;
          return out.pr;
        }
        if (out.pr) {
          lastStatus = out.pr.statusCode || 0;
          out.pr.resume();
          if (lastStatus === 403 || lastStatus === 404 || lastStatus === 410) {
            sawHardReject = true;
          }
        }
      }
      if (sawHardReject && (lastStatus === 403 || lastStatus === 404 || lastStatus === 410)) {
        if (lastStatus === 403 && isOpusStreamUrl(state.url)) {
          const wasActive = Date.now() < opusBlockedUntil;
          opusBlockedUntil = Date.now() + STREAM_COOLDOWN_MS;
          if (!wasActive) {
            try { logger.log('warn', `opus chunk 403 cooldown activated (${Math.round(STREAM_COOLDOWN_MS / 1000)}s)`); } catch (_) {}
          }
        }
        break;
      }
    }
    const err = new Error('chunk refused' + (lastStatus ? ` (${lastStatus})` : ''));
    err.status = lastStatus || 502;
    throw err;
  };

  const state = { url: targetUrl, preferHeader: false };
  try {
    if (!total) {
      const pr0 = await getChunk(start, start + 1, state);
      const cr = /\/(\d+)\s*$/.exec(pr0.headers['content-range'] || '');
      pr0.destroy();
      if (cr) total = parseInt(cr[1], 10);
    }
    if (total && start >= total) { res.writeHead(416, { 'Content-Range': `bytes */${total}`, 'Access-Control-Allow-Origin': '*' }); return res.end(); }
    const finalEnd = total ? Math.min(reqEnd === null ? total - 1 : reqEnd, total - 1) : (reqEnd === null ? start + CHUNK * 64 : reqEnd);

    const headers = {
      'Content-Type': mime,
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*',
      'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges'
    };
    if (total) headers['Content-Length'] = String(finalEnd - start + 1);
    if (hadRange && total) { headers['Content-Range'] = `bytes ${start}-${finalEnd}/${total}`; res.writeHead(206, headers); }
    else res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();

    let pos = start;
    let first = true;
    let prefetched = null;
    while (pos <= finalEnd && !aborted) {
      const chunkLen = first ? FIRST_CHUNK : CHUNK;
      const end = Math.min(pos + chunkLen - 1, finalEnd);
      let pr;
      try {
        if (prefetched && prefetched.pos === pos && prefetched.end === end) {
          pr = await prefetched.promise;
          prefetched = null;
        } else {
          if (prefetched) {
            prefetched.promise.then((p) => { try { p && p.destroy(); } catch (_) {} }).catch(() => {});
            prefetched = null;
          }
          pr = await getChunk(pos, end, state);
        }
      } catch (e) {
        if (first) { evictStreamCache(initialUrl); evictStreamCache(targetUrl); }
        if (!res.headersSent) {
          try {
            res.writeHead((e && e.status) || 502, { 'Content-Type': 'text/plain', 'Access-Control-Allow-Origin': '*' });
            res.end('chunk refused');
          } catch (_) {
            try { res.destroy(); } catch (__) {}
          }
        } else {
          try { res.destroy(); } catch (_) {}
        }
        return;
      }
      first = false;
      activeRess.add(pr);
      const nextPos = end + 1;
      if (nextPos <= finalEnd && !aborted) {
        const nextEnd = Math.min(nextPos + CHUNK - 1, finalEnd);
        const nextProm = getChunk(nextPos, nextEnd, state).then((np) => {
          if (aborted) { try { np && np.destroy(); } catch (_) {} return null; }
          activeRess.add(np);
          return np;
        });
        nextProm.catch(() => {});
        prefetched = { pos: nextPos, end: nextEnd, promise: nextProm };
      }
      let got = 0;
      await new Promise((resolve) => {
        const done = () => {
          res.removeListener('close', done);
          activeRess.delete(pr);
          resolve();
        };
        pr.on('data', (d) => { got += d.length; if (!res.write(d)) { pr.pause(); res.once('drain', () => pr.resume()); } });
        pr.on('end', done);
        pr.on('error', done);
        pr.on('aborted', done);
        res.once('close', done);
      });
      if (got === 0) {
        if (prefetched) {
          prefetched.promise.then((p) => { try { p && p.destroy(); } catch (_) {} }).catch(() => {});
          prefetched = null;
        }
        evictStreamCache(initialUrl);
        evictStreamCache(targetUrl);
        break;
      }
      pos += got;
      if (!total && got < (end - (pos - got) + 1)) break;
    }
    if (prefetched) {
      prefetched.promise.then((p) => { try { p && p.destroy(); } catch (_) {} }).catch(() => {});
    }
    if (!res.writableEnded) res.end();
  } catch (e) {
    evictStreamCache(initialUrl);
    if (!res.headersSent) { res.writeHead((e && e.status) || 502, { 'Access-Control-Allow-Origin': '*' }); res.end('Proxy error'); }
    else { try { res.destroy(); } catch (_) {} }
  }
}

const gvRedirectCache = new Map();

async function handleAudioProxy(req, res, targetUrl, redirectsLeft = 5, origUrl = null) {
  const initialUrl = origUrl || targetUrl;
  if (!targetUrl) {
    res.writeHead(400);
    return res.end('Missing url');
  }
  try {
    let parsed;
    try {
      parsed = new URL(targetUrl);
    } catch (e) {
      res.writeHead(400);
      return res.end('Invalid url');
    }
    if (redirectsLeft === 5 && gvRedirectCache.has(targetUrl)) {
      targetUrl = gvRedirectCache.get(targetUrl);
      try {
        parsed = new URL(targetUrl);
      } catch (e) {
        res.writeHead(400);
        return res.end('Invalid url');
      }
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      res.writeHead(400);
      return res.end('Unsupported protocol');
    }
    const hostLower = (parsed.hostname || '').toLowerCase();
    if (hostLower === 'localhost' || hostLower === '127.0.0.1' || hostLower === '::1') {
      res.writeHead(403);
      return res.end('Blocked target');
    }

    const client = parsed.protocol === 'https:' ? https : http;
    const forward = { host: parsed.host };
    for (const key of ['range', 'accept', 'accept-language']) {
      if (req.headers[key] !== undefined) forward[key] = req.headers[key];
    }

    const isGv = hostLower.endsWith('googlevideo.com');
    if (isGv && (req.method === 'GET' || req.method === 'HEAD')) {
      return handleGoogleVideoChunkedProxy(req, res, targetUrl, initialUrl);
    }
    if (isGv) {
      if (!forward['range']) forward['range'] = 'bytes=0-';
      if (!forward['accept']) forward['accept'] = '*/*';
      const cParam = (parsed.searchParams.get('c') || '').toUpperCase();
      forward['user-agent'] = getUa(parsed);
      if ((cParam === 'WEB' || cParam === 'WEB_REMIX' || cParam.startsWith('TVHTML5')) && fs.existsSync(YT_COOKIES_FILE)) {
        const authHdrs = getYtAuthHeaders();
        if (authHdrs && authHdrs.Cookie) forward['cookie'] = authHdrs.Cookie;
      }
    } else {
      forward['user-agent'] = req.headers['user-agent'] || GV_UA.WEB;
    }

    let activeProxyRes = null;
    const isIpv6Proxy = /ip=[^&]*(?:%3A|:)/i.test(targetUrl);
    const isIpv4Proxy = !isIpv6Proxy && /ip=\d+\.\d+\.\d+\.\d+/i.test(targetUrl);
    const proxyAgent = parsed.protocol === 'https:'
      ? (isIpv6Proxy ? keepAliveHttpsAgentV6 : (isIpv4Proxy ? keepAliveHttpsAgentV4 : keepAliveHttpsAgent))
      : keepAliveHttpAgent;
    const proxyReq = client.request(targetUrl, {
      method: req.method,
      ...(isIpv6Proxy ? { family: 6 } : (isIpv4Proxy ? { family: 4 } : {})),
      agent: proxyAgent,
      headers: forward
    }, (proxyRes) => {
      activeProxyRes = proxyRes;
      if (res.writableEnded || res.destroyed) {
        proxyRes.destroy();
        return;
      }
      if ([301, 302, 303, 307, 308].includes(proxyRes.statusCode) && proxyRes.headers.location && redirectsLeft > 0) {
        proxyRes.resume();
        const nextUrl = new URL(proxyRes.headers.location, targetUrl).toString();
        gvRedirectCache.set(initialUrl, nextUrl);
        boundMap(gvRedirectCache, 100);
        return handleAudioProxy(req, res, nextUrl, redirectsLeft - 1, initialUrl);
      }
      if (isGv && proxyRes.statusCode === 403 && !res.headersSent) {
        proxyRes.resume();
        return handleGoogleVideoChunkedProxy(req, res, targetUrl, initialUrl);
      }
      if (proxyRes.statusCode >= 400) {
        try { logger.log('warn', 'audio-proxy upstream ' + proxyRes.statusCode + ' host=' + parsed.hostname + ' c=' + (parsed.searchParams.get('c') || 'none')); } catch (_) {}
        if (proxyRes.statusCode === 403 || proxyRes.statusCode === 410) {
          evictStreamCache(initialUrl);
          evictStreamCache(targetUrl);
          gvRedirectCache.delete(initialUrl);
        }
        proxyRes.resume();
        res.writeHead(502, { 'Access-Control-Allow-Origin': '*' });
        return res.end('Upstream error');
      }
      const outHeaders = Object.assign({}, proxyRes.headers);
      delete outHeaders['access-control-allow-origin'];
      delete outHeaders['Access-Control-Allow-Origin'];
      delete outHeaders['access-control-allow-credentials'];
      delete outHeaders['x-frame-options'];
      outHeaders['Access-Control-Allow-Origin'] = '*';
      outHeaders['Access-Control-Allow-Headers'] = '*';
      outHeaders['Access-Control-Expose-Headers'] = 'Content-Length, Content-Range, Accept-Ranges';

      res.writeHead(proxyRes.statusCode || 200, outHeaders);
      proxyRes.on('error', () => {
        try { res.destroy(); } catch (e) {}
      });
      proxyRes.pipe(res);
    });

    proxyReq.setTimeout(20000, () => {
      proxyReq.destroy(new Error('Proxy timeout'));
    });

    proxyReq.on('response', () => {
      proxyReq.setTimeout(120000);
    });

    proxyReq.on('error', () => {
      gvRedirectCache.delete(initialUrl);
      if (!res.headersSent) {
        res.writeHead(502, { 'Access-Control-Allow-Origin': '*' });
        res.end('Proxy error');
      } else {
        try { res.destroy(); } catch (err) {}
      }
    });

    req.on('error', () => {
      try { proxyReq.destroy(); } catch (e) {}
      try { if (activeProxyRes && !activeProxyRes.destroyed) activeProxyRes.destroy(); } catch (e) {}
    });
    res.on('close', () => {
      if (!res.writableFinished) {
        try { proxyReq.destroy(); } catch (e) {}
        try { if (activeProxyRes && !activeProxyRes.destroyed) activeProxyRes.destroy(); } catch (e) {}
      }
    });
    if (req.method === 'GET' || req.method === 'HEAD' || req.readableEnded) {
      proxyReq.end();
    } else {
      req.pipe(proxyReq);
    }
  } catch (e) {
    if (!res.headersSent) {
      res.writeHead(500, { 'Access-Control-Allow-Origin': '*' });
      res.end('Proxy failed');
    }
  }
}

function defaultDownloadsDir() {
  return defaultDownloadDir();
}

function getDownloadsDir() {
  const dir = resolveDownloadDir() || defaultDownloadsDir();
  if (!fs.existsSync(dir)) {
    try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {}
  }
  return dir;
}

function sanitizeFilename(str) {
  return (str || 'track')
  .replace(/[<>:"/\\|?*]/g, '')
  .replace(/\s+/g, ' ')
  .trim();
}

const AUDIO_EXTENSIONS = new Set(['.mp3', '.m4a', '.flac', '.opus', '.wav', '.ogg', '.oga', '.aac', '.webm', '.weba']);

let downloadsIndex = null;
let downloadsIndexBuiltAt = 0;
const DOWNLOADS_INDEX_TTL = 15000;

async function buildDownloadsIndex() {
  const dir = getDownloadsDir();
  const map = new Map();
  try {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!AUDIO_EXTENSIONS.has(ext)) continue;
      const base = entry.name.slice(0, entry.name.length - ext.length).toLowerCase();
      if (base) map.set(base, entry.name);
    }
  } catch (e) {}
  downloadsIndex = map;
  downloadsIndexBuiltAt = Date.now();
  return map;
}

async function findDownloadedFile(title, artist) {
  if (!downloadsIndex || Date.now() - downloadsIndexBuiltAt > DOWNLOADS_INDEX_TTL) {
    await buildDownloadsIndex();
  }
  return findDownloadedFileName(downloadsIndex, title, artist);
}

function findDownloadedFileName(index, title, artist) {
  if (!title && !artist) return null;
  const key = `${sanitizeFilename(artist || 'unknown artist')} - ${sanitizeFilename(title || 'untitled')}`.toLowerCase();
  return index.get(key) || null;
}

async function cleanupDownloadArtifacts(dir, beforeSet, baseName, videoId, chosenExt, keepSuccessFile) {
  try {
    const afterFiles = await fs.promises.readdir(dir);
    const trashExts = new Set(['.webp', '.webm', '.part', '.ytdl', '.temp', '.jpg', '.jpeg', '.png', '.json', '.vtt', '.m4a', '.opus', '.mp4']);
    const chosenExtWithDot = '.' + chosenExt.toLowerCase();

    for (const f of afterFiles) {
      if (beforeSet.has(f)) continue;

      const fileExt = path.extname(f).toLowerCase();
      const belongs = f.startsWith(baseName) || (videoId && f.includes(videoId));
      if (!belongs) continue;

      if (keepSuccessFile && f === `${baseName}${chosenExtWithDot}`) {
        continue;
      }

      if (trashExts.has(fileExt) || !keepSuccessFile) {
        if (fileExt === chosenExtWithDot && keepSuccessFile) {
          continue;
        }
        try {
          await fs.promises.unlink(path.join(dir, f));
        } catch (_) {}
      }
    }
  } catch (_) {}
}

async function downloadCoverTemp(thumbUrl, tmpDir) {
  if (!thumbUrl || typeof thumbUrl !== 'string') return null;
  const targetUrl = upgradeArtworkUrl(thumbUrl) || thumbUrl;
  if (!targetUrl) return null;
  const coverTmp = path.join(tmpDir, 'cover_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '.jpg');
  try {
    if (/^https?:\/\//i.test(targetUrl)) {
      const resp = await fetch(targetUrl, { signal: AbortSignal.timeout(10000) });
      if (!resp.ok) return null;
      const buf = Buffer.from(await resp.arrayBuffer());
      if (!buf || buf.length < 32) return null;
      await fs.promises.writeFile(coverTmp, buf);
      return coverTmp;
    } else if (fs.existsSync(targetUrl)) {
      await fs.promises.copyFile(targetUrl, coverTmp);
      return coverTmp;
    }
  } catch (err) {
    try { if (fs.existsSync(coverTmp)) await fs.promises.unlink(coverTmp); } catch (_) {}
  }
  return null;
}

async function handleDownload(req, res, trackUrl, title, artist, format = 'mp3', quality = '0', startParam = null, endParam = null, raw = false, trackId = null, streamUrlParam = null) {
  trackUrl = normalizeSoundCloudUrl(trackUrl);
  if (!trackUrl && (!title || !artist)) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: false, error: 'missing track information' }));
  }

  let start = null;
  if (startParam !== null && startParam !== undefined && startParam !== '') {
    const n = typeof startParam === 'number' ? startParam : parseFloat(startParam);
    if (!isNaN(n)) start = Math.max(0, n);
  }
  let end = null;
  if (endParam !== null && endParam !== undefined && endParam !== '') {
    const n = typeof endParam === 'number' ? endParam : parseFloat(endParam);
    if (!isNaN(n)) end = Math.max(0, n);
  }

  const trimArgs = [];
  if (start !== null || end !== null) {
    const s = start !== null ? start : 0;
    trimArgs.push('--postprocessor-args', 'ffmpeg:-ss ' + s + (end ? ' -to ' + end : ''));
  }

  const isRaw = Boolean(raw);
  const parsedUrl = (req && req.url) ? url.parse(req.url, true) : { query: {} };
  let downloadsDir = getDownloadsDir();
  const customDir = parsedUrl.query && parsedUrl.query.customDir;
  if (customDir) {
    try {
      if (!fs.existsSync(customDir)) {
        fs.mkdirSync(customDir, { recursive: true });
      }
      if (fs.existsSync(customDir)) {
        downloadsDir = customDir;
      }
    } catch (_) {}
  }
  const baseDownloadsDir = downloadsDir;
  const rawSubfolder = parsedUrl.query && parsedUrl.query.subfolder;
  if (rawSubfolder && !isRaw) {
    let safeSub = String(rawSubfolder)
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/[. ]+$/g, '')
      .trim();
    if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(safeSub)) {
      safeSub = safeSub + '_';
    }
    if (!safeSub || safeSub === '.' || safeSub === '..') {
      safeSub = 'Playlist';
    }
    const candidateDir = path.resolve(baseDownloadsDir, safeSub);
    const resolvedBase = path.resolve(baseDownloadsDir);
    if (candidateDir.startsWith(resolvedBase + path.sep)) {
      try {
        if (!fs.existsSync(candidateDir)) {
          fs.mkdirSync(candidateDir, { recursive: true });
        }
        if (fs.existsSync(candidateDir)) {
          downloadsDir = candidateDir;
        }
      } catch (_) {}
    }
  }
  const tmpDir = path.join(baseDownloadsDir, '.tmp');
  if (!fs.existsSync(tmpDir)) {
    try { await fs.promises.mkdir(tmpDir, { recursive: true }); } catch (_) {}
  }

  const thumbUrl = parsedUrl.query && parsedUrl.query.thumbnail;
  let coverTmp = null;
  if (thumbUrl && !isRaw) {
    try {
      coverTmp = await downloadCoverTemp(thumbUrl, tmpDir);
    } catch (_) {}
  }

  const cleanTitle = sanitizeFilename(title || 'untitled');
  const cleanArtist = sanitizeFilename(artist || 'unknown artist');
  const validFormats = ['mp3', 'm4a', 'flac', 'opus', 'wav', 'ogg'];
  const safeFormat = String(format || '').toLowerCase();
  const ext = isRaw ? 'wav' : (validFormats.includes(safeFormat) ? safeFormat : 'mp3');
  const safeQuality = /^\d+$/.test(String(quality)) ? String(quality) : '0';
  const tempName = isRaw ? ('raw_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '.wav') : null;
  const outFilename = isRaw ? tempName : `${cleanArtist} - ${cleanTitle}.${ext}`;
  const outPath = isRaw ? path.join(tmpDir, tempName) : path.join(downloadsDir, outFilename);
  const tempTemplate = isRaw ? path.join(tmpDir, tempName.replace(/\.wav$/, '.%(ext)s')) : path.join(downloadsDir, `${cleanArtist} - ${cleanTitle}.%(ext)s`);

  let targetUrl = trackUrl;
  if (!isSafeMediaUrl(targetUrl) || targetUrl.includes('deezer.com')) {
    targetUrl = `ytsearch1:${cleanArtist} ${cleanTitle} official audio`;
  }

  let cleanId = cleanTrackId(trackId);
  if (!cleanId && targetUrl) {
    const vidMatch = String(targetUrl).match(/(?:v=|\/embed\/|\/watch\/|youtu\.be\/|\/v\/)([a-zA-Z0-9_-]{11})/);
    if (vidMatch) cleanId = cleanTrackId(vidMatch[1]);
  }

  const downloadKey = !isRaw ? JSON.stringify([cleanId || targetUrl, cleanArtist, cleanTitle, ext, safeQuality, start, end, downloadsDir]) : null;
  if (downloadKey && downloadInFlight.has(downloadKey)) {
    const outcome = await downloadInFlight.get(downloadKey);
    res.writeHead(outcome.status, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(outcome.body));
  }

  const emitDlProgress = (payload) => {
    if (typeof global.riffEmitDownloadProgress === 'function') {
      try { global.riffEmitDownloadProgress(payload); } catch (_) {}
    }
  };
  const attachYtDlpProgress = (proc) => {
    if (!proc) return;
    const parseChunk = (buf) => {
      const text = String(buf || '');
      const lines = text.split(/[\r\n]+/);
      for (const line of lines) {
        const m = line.match(/\[download\]\s+(\d+(?:\.\d+)?)%(?:\s+of\s+~?\s*([\d.]+)\s*(KiB|MiB|GiB|B))?/i);
        if (m) {
          const rawPct = parseFloat(m[1]);
          if (!Number.isFinite(rawPct)) continue;
          let totalBytes = 0;
          if (m[2]) {
            const val = parseFloat(m[2]);
            const unit = (m[3] || 'B').toUpperCase();
            const mult = unit === 'GIB' ? 1073741824 : (unit === 'MIB' ? 1048576 : (unit === 'KIB' ? 1024 : 1));
            if (Number.isFinite(val) && val > 0) totalBytes = Math.round(val * mult);
          }
          const receivedBytes = totalBytes > 0 ? Math.round((rawPct / 100) * totalBytes) : 0;
          const scaledPct = isRaw ? Math.min(48, Math.max(4, rawPct * 0.48)) : Math.min(96, Math.max(4, rawPct * 0.94));
          emitDlProgress({
            percent: scaledPct,
            receivedBytes,
            totalBytes,
            done: false,
            error: null
          });
        }
      }
    };
    if (proc.stdout) proc.stdout.on('data', parseChunk);
    if (proc.stderr) proc.stderr.on('data', parseChunk);
  };
  emitDlProgress({ percent: 4, receivedBytes: 0, totalBytes: 0, done: false, error: null });

  let resolveDownload;
  const downloadPromise = downloadKey ? new Promise(resolve => { resolveDownload = resolve; }) : null;
  if (downloadKey) downloadInFlight.set(downloadKey, downloadPromise);
  let downloadOutcome = null;
  const sendDownloadResponse = (status, body) => {
    downloadOutcome = { status, body };
    if (!isRaw) {
      if (status === 200 && body && body.success) {
        let finalSize = 0;
        try {
          if (fs.existsSync(outPath)) finalSize = fs.statSync(outPath).size || 0;
        } catch (_) {}
        emitDlProgress({
          percent: 100,
          receivedBytes: finalSize,
          totalBytes: finalSize,
          done: true,
          error: null
        });
      } else {
        emitDlProgress({
          percent: 0,
          receivedBytes: 0,
          totalBytes: 0,
          done: false,
          error: (body && body.error) || 'Download failed'
        });
      }
    } else if (status === 200 && body && body.success) {
      emitDlProgress({ percent: 50, receivedBytes: 0, totalBytes: 0, done: false, error: null });
    } else if (status !== 200 || !body || !body.success) {
      emitDlProgress({
        percent: 0,
        receivedBytes: 0,
        totalBytes: 0,
        done: false,
        error: (body && body.error) || 'Download failed'
      });
    }
    if (resolveDownload) resolveDownload(downloadOutcome);
    if (!res.writableEnded) {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    }
  };

  try {
  const cachedFile = cleanId ? await findCachedFile(cleanId) : null;
  if (cachedFile) {
    const ffmpegBin = resolveBinary('ffmpeg');
    if (ffmpegBin) {
      const bitrateMap = { '0': '320k', '2': '256k', '4': '192k', '5': '128k' };
      const bitrate = bitrateMap[safeQuality] || '320k';
      let ffmpegArgs;
      if (coverTmp && ext === 'mp3') {
        ffmpegArgs = ['-y'];
        if (start !== null) ffmpegArgs.push('-ss', String(start));
        if (end !== null) ffmpegArgs.push('-to', String(end));
        ffmpegArgs.push('-i', cachedFile, '-i', coverTmp, '-map', '0:a:0', '-map', '1:v:0', '-c:v', 'mjpeg', '-id3v2_version', '3', '-metadata:s:v', 'title=Album cover', '-metadata:s:v', 'comment=Cover (front)', '-b:a', bitrate, '-metadata', 'title=' + (title || cleanTitle), '-metadata', 'artist=' + (artist || cleanArtist), outPath);
      } else {
        ffmpegArgs = ['-y'];
        if (start !== null) ffmpegArgs.push('-ss', String(start));
        if (end !== null) ffmpegArgs.push('-to', String(end));
        ffmpegArgs.push('-i', cachedFile);
        if (coverTmp && ['m4a', 'flac'].includes(ext)) {
          ffmpegArgs.push('-i', coverTmp, '-map', '0:a:0', '-map', '1:v:0', '-c:v', 'mjpeg', '-disposition:v:0', 'attached_pic');
        }
        if (['mp3', 'm4a', 'opus', 'ogg'].includes(ext)) {
          ffmpegArgs.push('-b:a', bitrate);
        }
        ffmpegArgs.push('-metadata', `title=${title || cleanTitle}`);
        ffmpegArgs.push('-metadata', `artist=${artist || cleanArtist}`);
        ffmpegArgs.push(outPath);
      }

      let ffmpegProc = null;
      res.on('close', () => {
        if (coverTmp) {
          try { fs.unlinkSync(coverTmp); } catch (_) {}
        }
        if (!res.writableEnded && ffmpegProc) {
          try { ffmpegProc.kill('SIGKILL'); } catch (_) {}
          try { fs.unlinkSync(outPath); } catch (_) {}
        }
      });

      try {
        await new Promise((resolve, reject) => {
          ffmpegProc = trackChildProcess(spawn(ffmpegBin, ffmpegArgs, { windowsHide: true }));
          ffmpegProc.on('close', code => {
            if (code === 0) resolve();
            else reject(new Error(`ffmpeg exited with code ${code}`));
          });
          ffmpegProc.on('error', reject);
        });
        downloadsIndex = null;
        return sendDownloadResponse(200, isRaw ? {
          success: true,
          tempName: tempName
        } : {
          success: true,
          filename: outFilename,
          directory: downloadsDir
        });
      } catch (cachedErr) {
        try { await fs.promises.unlink(outPath); } catch (_) {}
      }
    }
  }

  const targetDir = isRaw ? tmpDir : downloadsDir;
  const beforeFiles = new Set(await fs.promises.readdir(targetDir).catch(() => []));
  let child = null;

  async function cleanupPartial() {
    try {
      const files = await fs.promises.readdir(targetDir);
      const prefix = isRaw ? tempName.replace(/\.wav$/, '') : `${cleanArtist} - ${cleanTitle}.`;
      for (const f of files) {
        if (beforeFiles.has(f)) continue;
        if (!f.startsWith(prefix)) continue;
        const lower = f.toLowerCase();
        if (
          lower.endsWith('.part') ||
          lower.endsWith('.ytdl') ||
          lower.endsWith('.temp') ||
          f === outFilename ||
          !res.writableEnded
        ) {
          try { await fs.promises.unlink(path.join(targetDir, f)); } catch (_) {}
        }
      }
    } catch (_) {}
  }

  res.on('close', () => {
    if (coverTmp) {
      try { fs.unlinkSync(coverTmp); } catch (_) {}
    }
    if (!res.writableEnded && child) {
      try { child.kill('SIGKILL'); } catch (e) {}
      cleanupPartial();
    }
  });

  const baseName = isRaw ? tempName.replace(/\.wav$/, '') : `${cleanArtist} - ${cleanTitle}`;
  const videoId = cleanId;

  const coverFormats = ['mp3', 'm4a', 'flac', 'opus', 'ogg'];
  const canCarryCover = !isRaw && coverFormats.includes(ext);

  const args = [
    '--no-playlist',
    '--no-check-certificates',
    '--no-warnings',
    '--newline',
    '--progress',
    '-x',
    '--audio-format', ext,
    '--audio-quality', safeQuality,
    '--embed-metadata',
    '-o', tempTemplate,
    '--extractor-args', YT_EXTRACTOR_ARGS,
  ];
  if (canCarryCover) {
    args.push('--embed-thumbnail', '--convert-thumbnails', 'jpg');
  }
  if (trimArgs.length) {
    args.push(...trimArgs);
  }
  args.push('--', targetUrl);

  async function finalizeDownloadSuccess() {
    if (!isRaw) {
      await cleanupDownloadArtifacts(downloadsDir, beforeFiles, baseName, videoId, ext, true);
      downloadsIndex = null;
      if (coverTmp && ['mp3', 'm4a', 'flac'].includes(ext) && fs.existsSync(outPath)) {
        try {
          const embedTmp = outPath + '.cover.' + ext;
          const bitrateMap = { '0': '320k', '2': '256k', '4': '192k', '5': '128k' };
          const bitrate = bitrateMap[safeQuality] || '320k';
          const ffmpegBin = resolveBinary('ffmpeg');
          if (ffmpegBin) {
            let embedArgs;
            if (ext === 'mp3') {
              embedArgs = ['-y', '-i', outPath, '-i', coverTmp, '-map', '0:a:0', '-map', '1:v:0', '-c:v', 'mjpeg', '-id3v2_version', '3', '-metadata:s:v', 'title=Album cover', '-metadata:s:v', 'comment=Cover (front)', '-b:a', bitrate, '-metadata', 'title=' + (title || cleanTitle), '-metadata', 'artist=' + (artist || cleanArtist), embedTmp];
            } else {
              embedArgs = ['-y', '-i', outPath, '-i', coverTmp, '-map', '0:a:0', '-map', '1:v:0', '-c:v', 'mjpeg', '-disposition:v:0', 'attached_pic'];
              if (['m4a', 'opus', 'ogg'].includes(ext)) embedArgs.push('-b:a', bitrate);
              embedArgs.push('-metadata', 'title=' + (title || cleanTitle), '-metadata', 'artist=' + (artist || cleanArtist), embedTmp);
            }
            await new Promise((resolve, reject) => {
              const proc = trackChildProcess(spawn(ffmpegBin, embedArgs, { windowsHide: true }));
              proc.on('close', code => (code === 0 ? resolve() : reject(new Error('ffmpeg failed ' + code))));
              proc.on('error', reject);
            });
            await fs.promises.rename(embedTmp, outPath);
          }
        } catch (_) {
          try { if (fs.existsSync(outPath + '.cover.' + ext)) await fs.promises.unlink(outPath + '.cover.' + ext); } catch (_) {}
        }
      }
    }
    return sendDownloadResponse(200, isRaw ? {
      success: true,
      tempName: tempName
    } : {
      success: true,
      filename: outFilename,
      directory: downloadsDir
    });
  }

  try {
    await executeYtDlp(args, 60000, { onChild: c => { child = c; attachYtDlpProgress(c); } });
    return finalizeDownloadSuccess();
  } catch (err) {
    try { logger.error('Download primary failed: ' + (title || trackUrl), err); } catch (_) {}
    if (res.writableEnded) {
      sendDownloadResponse(500, { success: false, error: err.message });
      return;
    }

    const errMsg = (err && (err.message || String(err))) || '';
    const isRetryable = /403|not a bot|sign in to confirm|drm protected/i.test(errMsg);

    if (isRetryable && (title || artist)) {
      const q = (artist && title) ? `${artist} - ${title}` : (title || artist);
      const isSc = /soundcloud\.com|scsearch/i.test(targetUrl);
      const fallbackTarget = isSc ? `ytsearch1:${q} audio` : `scsearch1:${q}`;
      try {
        const retryArgs = [
          '--no-playlist',
          '--no-check-certificates',
          '--no-warnings',
          '-x',
          '--audio-format', ext,
          '--audio-quality', safeQuality,
          '--embed-metadata',
          '-o', tempTemplate,
          '--extractor-args', YT_EXTRACTOR_ARGS,
        ];
        if (canCarryCover) {
          retryArgs.push('--embed-thumbnail', '--convert-thumbnails', 'jpg');
        }
        if (trimArgs.length) {
          retryArgs.push(...trimArgs);
        }
        retryArgs.push('--', fallbackTarget);

        retryArgs.push('--newline', '--progress');
        await executeYtDlp(retryArgs, 60000, { onChild: c => { child = c; attachYtDlpProgress(c); } });
        return finalizeDownloadSuccess();
      } catch (retryErr) {
        try { logger.error('Download fallback retry failed: ' + fallbackTarget, retryErr); } catch (_) {}
      }
    }

    if (res.writableEnded) {
      sendDownloadResponse(500, { success: false, error: err.message });
      return;
    }

    try {
      const fallbackArgs = [
        '--no-playlist',
        '--no-check-certificates',
        '--no-warnings',
        '--newline',
        '--progress',
        '-x',
        '--audio-format', ext,
        '--audio-quality', safeQuality,
        '--embed-metadata',
        '-o', tempTemplate,
        '--extractor-args', YT_EXTRACTOR_ARGS,
      ];
      if (canCarryCover) {
        fallbackArgs.push('--embed-thumbnail', '--convert-thumbnails', 'jpg');
      }
      if (trimArgs.length) {
        fallbackArgs.push(...trimArgs);
      }
      fallbackArgs.push('--', targetUrl);

      await executeYtDlp(fallbackArgs, 60000, { onChild: c => { child = c; attachYtDlpProgress(c); } });
      return finalizeDownloadSuccess();
    } catch (e2) {
      if (!isRaw) {
        await cleanupDownloadArtifacts(downloadsDir, beforeFiles, baseName, videoId, ext, false);
      } else {
        await cleanupPartial();
      }
      try { logger.error('Download failure: ' + (title || trackUrl) + ' (' + (e2.message || err.message) + ')', e2); } catch (_) {}
      sendDownloadResponse(500, { success: false, error: e2.message || err.message });
    }
  }
  } finally {
    if (coverTmp) {
      try { await fs.promises.unlink(coverTmp); } catch (_) {}
    }
    if (downloadKey && downloadInFlight.get(downloadKey) === downloadPromise) {
      downloadInFlight.delete(downloadKey);
    }
    if (resolveDownload && !downloadOutcome) {
      resolveDownload({ status: 500, body: { success: false, error: 'Download ended without a result' } });
    }
  }
}

function handleTmpFile(req, res, parsedUrl) {
  const fileName = parsedUrl.query.name || '';
  if (!/^[\w .-]+\.wav$/.test(fileName) || fileName.includes('/') || fileName.includes('\\') || fileName.includes('..')) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: false, error: 'Invalid file name' }));
  }
  const downloadsDir = getDownloadsDir();
  const filePath = path.join(downloadsDir, '.tmp', fileName);
  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: false, error: 'File not found' }));
  }
  const stat = fs.statSync(filePath);
  res.writeHead(200, {
    'Content-Type': 'audio/wav',
    'Content-Length': stat.size
  });
  const stream = fs.createReadStream(filePath);
  stream.pipe(res);
  req.on('close', () => {
    if (!res.writableEnded) stream.destroy();
  });
}

async function handleEncode(req, res, parsedUrl) {
  const sourceName = parsedUrl.query.name || '';
  const title = parsedUrl.query.title || 'untitled';
  const artist = parsedUrl.query.artist || 'unknown artist';
  const format = parsedUrl.query.format || 'mp3';
  const quality = parsedUrl.query.quality || '0';

  const validFormats = ['mp3', 'm4a', 'flac', 'opus', 'wav', 'ogg'];
  const safeFormat = String(format || '').toLowerCase();
  const ext = validFormats.includes(safeFormat) ? safeFormat : 'mp3';
  const bitrateMap = {
    '0': '320k',
    '2': '256k',
    '4': '192k',
    '5': '128k',
  };
  const bitrate = bitrateMap[String(quality)] || '320k';

  let downloadsDir = getDownloadsDir();
  const customDir = parsedUrl.query && parsedUrl.query.customDir;
  if (customDir) {
    try {
      if (!fs.existsSync(customDir)) {
        fs.mkdirSync(customDir, { recursive: true });
      }
      if (fs.existsSync(customDir)) {
        downloadsDir = customDir;
      }
    } catch (_) {}
  }
  const baseDownloadsDir = downloadsDir;
  const rawSubfolder = parsedUrl.query && parsedUrl.query.subfolder;
  if (rawSubfolder) {
    let safeSub = String(rawSubfolder)
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/[. ]+$/g, '')
      .trim();
    if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(safeSub)) {
      safeSub = safeSub + '_';
    }
    if (!safeSub || safeSub === '.' || safeSub === '..') {
      safeSub = 'Playlist';
    }
    const candidateDir = path.resolve(baseDownloadsDir, safeSub);
    const resolvedBase = path.resolve(baseDownloadsDir);
    if (candidateDir.startsWith(resolvedBase + path.sep)) {
      try {
        if (!fs.existsSync(candidateDir)) {
          fs.mkdirSync(candidateDir, { recursive: true });
        }
        if (fs.existsSync(candidateDir)) {
          downloadsDir = candidateDir;
        }
      } catch (_) {}
    }
  }
  const tmpDir = path.join(baseDownloadsDir, '.tmp');
  if (!fs.existsSync(tmpDir)) {
    try { await fs.promises.mkdir(tmpDir, { recursive: true }); } catch (_) {}
  }
  const thumbUrl = parsedUrl.query && parsedUrl.query.thumbnail;
  let coverTmp = null;
  if (thumbUrl) {
    try {
      coverTmp = await downloadCoverTemp(thumbUrl, tmpDir);
    } catch (_) {}
  }
  const cleanTitle = sanitizeFilename(title);
  const cleanArtist = sanitizeFilename(artist);
  const outFilename = `${cleanArtist} - ${cleanTitle}.${ext}`;
  const outPath = path.join(downloadsDir, outFilename);

  const renderTempName = 'render_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '.wav';
  const renderTempPath = path.join(tmpDir, renderTempName);

  const MAX_BODY_SIZE = 500 * 1024 * 1024;
  let receivedBytes = 0;
  let aborted = false;

  const fileWriteStream = fs.createWriteStream(renderTempPath);

  try {
    await new Promise((resolve, reject) => {
      req.on('data', chunk => {
        receivedBytes += chunk.length;
        if (receivedBytes > MAX_BODY_SIZE) {
          aborted = true;
          try { req.destroy(new Error('Payload too large')); } catch (_) {}
          try { fileWriteStream.destroy(); } catch (_) {}
          try { fs.unlinkSync(renderTempPath); } catch (_) {}
          if (!res.writableEnded) {
            res.writeHead(413, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'WAV exceeds 300MB limit' }));
          }
          reject(new Error('Payload too large'));
          return;
        }
        fileWriteStream.write(chunk);
      });
      req.on('end', () => {
        fileWriteStream.end(() => resolve());
      });
      req.on('error', err => {
        try { fs.unlinkSync(renderTempPath); } catch (_) {}
        reject(err);
      });
      fileWriteStream.on('error', err => {
        try { fs.unlinkSync(renderTempPath); } catch (_) {}
        reject(err);
      });
    });
  } catch (readErr) {
    if (aborted) return;
    try { fs.unlinkSync(renderTempPath); } catch (_) {}
    if (!res.writableEnded) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: readErr.message || 'Failed to read audio body' }));
    }
    return;
  }

  const ffmpegBin = resolveBinary('ffmpeg');
  if (!ffmpegBin) {
    try { await fs.promises.unlink(renderTempPath); } catch (_) {}
    if (!res.writableEnded) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'ffmpeg not found' }));
    }
    return;
  }

  let ffmpegProc = null;
  res.on('close', () => {
    if (coverTmp) {
      try { fs.unlinkSync(coverTmp); } catch (_) {}
    }
    if (!res.writableEnded && ffmpegProc) {
      try { ffmpegProc.kill('SIGKILL'); } catch (_) {}
      try { fs.unlinkSync(renderTempPath); } catch (_) {}
      try { fs.unlinkSync(outPath); } catch (_) {}
    }
  });

  let ffmpegArgs;
  if (coverTmp && ext === 'mp3') {
    ffmpegArgs = ['-y', '-i', renderTempPath, '-i', coverTmp, '-map', '0:a:0', '-map', '1:v:0', '-c:v', 'mjpeg', '-id3v2_version', '3', '-metadata:s:v', 'title=Album cover', '-metadata:s:v', 'comment=Cover (front)', '-b:a', bitrate, '-metadata', 'title=' + title, '-metadata', 'artist=' + artist, outPath];
  } else {
    ffmpegArgs = ['-y', '-i', renderTempPath];
    if (coverTmp && ['m4a', 'flac'].includes(ext)) {
      ffmpegArgs.push('-i', coverTmp, '-map', '0:a:0', '-map', '1:v:0', '-c:v', 'mjpeg', '-disposition:v:0', 'attached_pic');
    }
    if (['mp3', 'm4a', 'opus', 'ogg'].includes(ext)) {
      ffmpegArgs.push('-b:a', bitrate);
    }
    ffmpegArgs.push('-metadata', `title=${title}`);
    ffmpegArgs.push('-metadata', `artist=${artist}`);
    ffmpegArgs.push(outPath);
  }

  const emitEncodeProgress = (payload) => {
    if (typeof global.riffEmitDownloadProgress === 'function') {
      try { global.riffEmitDownloadProgress(payload); } catch (_) {}
    }
  };
  emitEncodeProgress({ percent: 65, receivedBytes, totalBytes: receivedBytes, done: false, error: null });

  try {
    await new Promise((resolve, reject) => {
      ffmpegProc = trackChildProcess(spawn(ffmpegBin, ffmpegArgs, { windowsHide: true }));
      ffmpegProc.on('close', code => {
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg exited with code ${code}`));
      });
      ffmpegProc.on('error', reject);
    });

    downloadsIndex = null;
    let finalSize = receivedBytes;
    try {
      if (fs.existsSync(outPath)) finalSize = fs.statSync(outPath).size || receivedBytes;
    } catch (_) {}
    emitEncodeProgress({ percent: 100, receivedBytes: finalSize, totalBytes: finalSize, done: true, error: null });
    if (!res.writableEnded) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: true,
        filename: outFilename,
        directory: downloadsDir
      }));
    }
  } catch (err) {
    emitEncodeProgress({ percent: 0, receivedBytes: 0, totalBytes: 0, done: false, error: err.message || 'Encoding failed' });
    try { logger.error('Encode failure: ' + (title || sourceName) + ' (' + err.message + ')', err); } catch (_) {}
    try { await fs.promises.unlink(outPath); } catch (_) {}
    if (!res.writableEnded) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: err.message || 'Encoding failed' }));
    }
  } finally {
    if (coverTmp) {
      try { await fs.promises.unlink(coverTmp); } catch (_) {}
    }
    try { await fs.promises.unlink(renderTempPath); } catch (_) {}
    if (sourceName && /^[\w .-]+\.wav$/.test(sourceName)) {
      try { await fs.promises.unlink(path.join(tmpDir, sourceName)); } catch (_) {}
    }
  }
}

function sanitizeForLyrics(title, artist) {
  let cleanTitle = (title || '')
  .replace(/\[.*?\]|\(.*?\)/g, '')
  .replace(/official\s*(music)?\s*video|official\s*audio|lyrics|hd|4k|remastered|visualizer|clip\s*officiel|video\s*clip/gi, '')
  .replace(/ft\.?|feat\.?/gi, '')
  .replace(/[^\w\s\u0400-\u04FF]/gi, ' ')
  .replace(/\s+/g, ' ')
  .trim();

  let cleanArtist = (artist || '')
  .replace(/\[.*?\]|\(.*?\)/g, '')
  .replace(/- topic|vevo|records|official/gi, '')
  .replace(/[^\w\s\u0400-\u04FF]/gi, ' ')
  .replace(/\s+/g, ' ')
  .trim();

  return { cleanTitle, cleanArtist };
}

function logNetworkFailure(targetUrl) {
  try {
    const u = new URL(targetUrl);
    logger.log('warn', `${u.host}${u.pathname}`);
  } catch (_) {}
}

function decodeUtf8Chunks(chunks) {
  return Buffer.concat(chunks).toString('utf8');
}

function hasBrokenLyricText(text) {
  return typeof text === 'string' && text.includes('\uFFFD');
}

function isInstrumentalOrBreakcore(title, artist) {
  return /\b(?:instrumental|breakcore|type\s+beat|backing\s+track|minus\s+one|minusovka|минусовка|karaoke\s+version|karaoke\s+mix)\b/i.test(`${title || ''} ${artist || ''}`);
}

function normalizeLyricMeta(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/\s*-\s*topic$/i, '')
    .replace(/\s*[\(\[][^)\]]*(?:official\s*(?:music\s*)?(?:audio|video)|lyric\s*video|lyrics?|visualizer|hd|hq|4k)[^)\]]*[\)\]]/gi, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isStrictLyricMatch(reqTitle, reqArtist, candTitle, candArtist) {
  if (isInstrumentalOrBreakcore(reqTitle, reqArtist) || isInstrumentalOrBreakcore(candTitle, candArtist)) {
    return false;
  }
  const t1 = normalizeLyricMeta(reqTitle);
  const t2 = normalizeLyricMeta(candTitle);
  if (!t1 || !t2 || t1 !== t2) return false;
  const a1 = normalizeLyricMeta(reqArtist);
  const a2 = normalizeLyricMeta(candArtist);
  if (!a1 || !a2) return false;
  return a1 === a2;
}

function fetchLyricsDirect(title, artist) {
  return new Promise((resolve) => {
    if (isInstrumentalOrBreakcore(title, artist)) {
      return resolve({ instrumental: true, syncedLyrics: '', plainLyrics: '' });
    }
    const { cleanTitle, cleanArtist } = sanitizeForLyrics(title, artist);
    const apiUrl = `https://lrclib.net/api/get?track_name=${encodeURIComponent(cleanTitle)}&artist_name=${encodeURIComponent(cleanArtist)}`;

    const req1 = https.get(apiUrl, { headers: { 'User-Agent': 'devsize/2.0' }, timeout: 8000 }, (res) => {
      let data = '';
      const dec = new StringDecoder('utf8');
      res.on('data', c => data += dec.write(c));
      res.on('end', () => {
        data += dec.end();
        try {
          if (res.statusCode === 200) {
            const parsed = JSON.parse(data);
            if (isStrictLyricMatch(title, artist, parsed.trackName || parsed.title || parsed.name, parsed.artistName || parsed.artist)) {
              if (parsed.instrumental) {
                return resolve({ instrumental: true, syncedLyrics: '', plainLyrics: '' });
              }
              if (parsed.syncedLyrics || parsed.plainLyrics) {
                return resolve(parsed.syncedLyrics || parsed.plainLyrics);
              }
            }
          }
        } catch (e) {}

        const query = `${cleanArtist} ${cleanTitle}`.trim();
        const searchUrl = `https://lrclib.net/api/search?q=${encodeURIComponent(query)}`;
        const req2 = https.get(searchUrl, { headers: { 'User-Agent': 'devsize/2.0' }, timeout: 8000 }, (res2) => {
          const chunks = [];
          res2.on('data', chunk => chunks.push(chunk));
          res2.on('end', () => {
            const data2 = decodeUtf8Chunks(chunks);
            try {
              const list = JSON.parse(data2);
              if (Array.isArray(list) && list.length > 0) {
                const matched = list.find(item => item && isStrictLyricMatch(title, artist, item.trackName || item.title || item.name, item.artistName || item.artist));
                if (matched) {
                  if (matched.instrumental) {
                    return resolve({ instrumental: true, syncedLyrics: '', plainLyrics: '' });
                  }
                  return resolve(matched.syncedLyrics || matched.plainLyrics || null);
                }
              }
            } catch (e) {}
            resolve(null);
          });
        });
        req2.on('timeout', () => {
          req2.destroy();
          logNetworkFailure(searchUrl);
          resolve(null);
        });
        req2.on('error', () => {
          logNetworkFailure(searchUrl);
          resolve(null);
        });
      });
    });
    req1.on('timeout', () => {
      req1.destroy();
      logNetworkFailure(apiUrl);
      resolve(null);
    });
    req1.on('error', () => {
      logNetworkFailure(apiUrl);
      resolve(null);
    });
  });
}

function curlFetch(url, headers = {}, timeoutSec = 10) {
  return new Promise((resolve) => {
    const headerArgs = [];
    for (const [k, v] of Object.entries(headers)) {
      headerArgs.push('-H', `${k}: ${v}`);
    }
    const defaultHeaders = [
      '-A', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
    ];
    const args = ['-s', '-L', ...defaultHeaders, ...headerArgs, '--max-time', String(timeoutSec), url];
    execFile('curl', args, { maxBuffer: 10 * 1024 * 1024 }, (err, stdout) => {
      if (err) return resolve(null);
      resolve(stdout);
    });
  });
}

function extractGeniusLyrics(html) {
  if (!html || typeof html !== 'string') return '';
  let lyrics = '';
  const marker = 'data-lyrics-container="true"';
  let pos = 0;
  while (true) {
    const idx = html.indexOf(marker, pos);
    if (idx === -1) break;
    const contentStart = html.indexOf('>', idx) + 1;
    let depth = 1;
    let cur = contentStart;
    while (depth > 0 && cur < html.length) {
      const nextOpen = html.indexOf('<div', cur);
      const nextClose = html.indexOf('</div>', cur);
      if (nextClose === -1) break;
      if (nextOpen !== -1 && nextOpen < nextClose) {
        depth++;
        cur = nextOpen + 4;
      } else {
        depth--;
        if (depth === 0) {
          const block = html.substring(contentStart, nextClose);
          lyrics += (lyrics ? '\n' : '') + block;
          pos = nextClose + 6;
          break;
        }
        cur = nextClose + 6;
      }
    }
    if (depth > 0) break;
  }
  lyrics = lyrics.replace(/<div[^>]*data-exclude-from-selection="true"[^>]*>[\s\S]*?<\/div>/gi, '');
  let text = lyrics
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (m, dec) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (m, hex) => String.fromCharCode(parseInt(hex, 16)));

  text = text.replace(/\[(?!(?:instrumental|music|intro|outro|solo)\b)[^\]]*\]/gi, '').replace(/\n{3,}/g, '\n\n');

  const lines = text.split('\n')
    .map(l => l.trim())
    .filter(l => {
      if (!l) return false;
      if (/Read More/i.test(l)) return false;
      if (/\b(?:Contributors|Translations|Romanization)\b/i.test(l)) return false;
      if (/^\d*\s*Contributors/i.test(l)) return false;
      if (/(?:Lyrics|Текст песни)\s*$/i.test(l)) return false;
      if (/\b(?:Lyrics|Текст песни)\b/i.test(l) && (l.length > 40 || /Read More/i.test(l))) return false;
      if (/^You might also like$/i.test(l)) return false;
      if (/^\d*\s*Embed$/i.test(l)) return false;
      return true;
    });
  let cleanLyrics = lines.join('\n').trim();
  cleanLyrics = cleanLyrics.replace(/^[^\n]*\b(?:Lyrics|Текст песни)\b[^\n]*\n+/i, '').trim();
  const splitted = cleanLyrics.split('\n');
  if (splitted.length >= 8) {
    const half = Math.floor(splitted.length / 2);
    if (splitted.slice(0, half).join('\n').trim() === splitted.slice(half).join('\n').trim()) {
      cleanLyrics = splitted.slice(0, half).join('\n').trim();
    }
  }
  return cleanLyrics;
}

const GENIUS_BROWSER_HEADERS = {
  'Accept': 'application/json, text/plain, */*',
  'Referer': 'https://genius.com/',
  'Origin': 'https://genius.com',
  'Sec-Fetch-Dest': 'empty',
  'Sec-Fetch-Mode': 'cors',
  'Sec-Fetch-Site': 'same-origin',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
};

async function fetchGeniusApiJson(endpointUrl, timeoutMs = 7000) {
  try {
    const raw = await curlFetch(endpointUrl, GENIUS_BROWSER_HEADERS, Math.ceil(timeoutMs / 1000));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed) return parsed;
    }
  } catch (_) {}
  return await httpGetJson(endpointUrl, timeoutMs, GENIUS_BROWSER_HEADERS);
}

async function fetchGeniusPageHtml(pageUrl, timeoutMs = 8000) {
  try {
    const raw = await curlFetch(pageUrl, {
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Referer': 'https://genius.com/'
    }, Math.ceil(timeoutMs / 1000));
    if (raw && raw.length > 500) return raw;
  } catch (_) {}
  const res = await fetchHtmlWithRedirects(pageUrl, 5, timeoutMs).catch(() => null);
  return res?.body || null;
}

function isGeniusLyricMatch(reqTitle, reqArtist, candTitle, candArtist) {
  if (isInstrumentalOrBreakcore(reqTitle, reqArtist) || isInstrumentalOrBreakcore(candTitle, candArtist)) {
    return false;
  }
  const t1 = normalizeLyricMeta(reqTitle);
  const t2 = normalizeLyricMeta(candTitle);
  if (!t1 || !t2) return false;

  const a1 = normalizeLyricMeta(reqArtist);
  const a2 = normalizeLyricMeta(candArtist);

  if (a1 && a2) {
    const artistMatch = a1 === a2 || a1.includes(a2) || a2.includes(a1);
    if (!artistMatch) return false;
  }

  if (t1 === t2) return true;
  if (t2.startsWith(t1) || t1.startsWith(t2)) return true;
  if (t2.includes(t1) || t1.includes(t2)) return true;
  return false;
}

async function fetchGeniusCandidates(title, artist, duration = 0) {
  const candidates = [];
  try {
    if (isInstrumentalOrBreakcore(title, artist)) return [];
    const { cleanTitle, cleanArtist } = sanitizeForLyrics(title, artist);
    const queries = [];
    const q1 = `${cleanTitle} ${cleanArtist}`.trim();
    if (q1) queries.push(q1);
    const q2 = `${title || ''} ${artist || ''}`.trim();
    if (q2 && q2 !== q1) queries.push(q2);
    if (!queries.length) return [];

    const seenUrls = new Set();
    const hitsToFetch = [];

    for (const q of queries) {
      const data = await fetchGeniusApiJson(`https://genius.com/api/search/multi?q=${encodeURIComponent(q)}`, 6000);
      const sections = data?.response?.sections || [];
      for (const sec of sections) {
        if (!Array.isArray(sec?.hits)) continue;
        for (const h of sec.hits) {
          const res = h?.result;
          const url = res?.url;
          if (!url || typeof url !== 'string' || !url.endsWith('-lyrics') || seenUrls.has(url)) continue;
          if (res.instrumental) continue;

          const cTitle = res.title || '';
          const cArtist = res.primary_artist?.name || res.artist_names || '';
          if (isGeniusLyricMatch(title, artist, cTitle, cArtist) || isGeniusLyricMatch(cleanTitle, cleanArtist, cTitle, cArtist)) {
            seenUrls.add(url);
            hitsToFetch.push({
              id: res.id,
              title: cTitle,
              artist: cArtist,
              url
            });
            if (hitsToFetch.length >= 3) break;
          }
        }
        if (hitsToFetch.length >= 3) break;
      }
      if (hitsToFetch.length >= 3) break;
    }

    const lyricsPromises = hitsToFetch.map(async (hit) => {
      try {
        const html = await fetchGeniusPageHtml(hit.url, 8000);
        if (!html) return null;
        const lyrics = extractGeniusLyrics(html);
        if (!lyrics || !lyrics.trim()) return null;
        return {
          id: `genius_${hit.id}`,
          provider: 'genius',
          providerKey: `genius:${hit.id}`,
          trackName: hit.title,
          artistName: hit.artist,
          duration: duration || 0,
          syncedLyrics: '',
          plainLyrics: lyrics,
          instrumental: false,
          url: hit.url
        };
      } catch (_) {
        return null;
      }
    });

    const results = await Promise.allSettled(lyricsPromises);
    for (const r of results) {
      if (r.status === 'fulfilled' && r.value) {
        candidates.push(r.value);
      }
    }
  } catch (_) {}
  return candidates;
}

async function fetchGeniusLyrics(title, artist) {
  try {
    const candidates = await fetchGeniusCandidates(title, artist, 0);
    if (candidates && candidates.length > 0) {
      return candidates[0].plainLyrics || null;
    }
    return null;
  } catch (_) {
    return null;
  }
}

function parseYrcWords(rest) {
  const wordRegex = /\((\d+),(\d+)(?:,\d+)?\)([^\(]*)/g;
  const words = [];
  let curWord = null;
  let wMatch;
  while ((wMatch = wordRegex.exec(rest)) !== null) {
    const wStartMs = parseInt(wMatch[1], 10);
    const wDurMs = parseInt(wMatch[2], 10);
    const rawText = wMatch[3];
    const startSec = wStartMs / 1000;
    const endSec = (wStartMs + wDurMs) / 1000;
    const isCjk = /[\u4e00-\u9fa5\u3040-\u30ff]/.test(rawText);

    if (curWord && (isCjk || /[\u4e00-\u9fa5\u3040-\u30ff]/.test(curWord.text))) {
      curWord.text = curWord.text.trim();
      if (curWord.text) words.push(curWord);
      curWord = null;
    }

    if (!curWord) {
      curWord = { text: rawText, start: startSec, end: endSec };
    } else {
      curWord.text += rawText;
      curWord.end = Math.max(curWord.end, endSec);
    }

    if (/\s/.test(rawText) || isCjk) {
      curWord.text = curWord.text.trim();
      if (curWord.text) words.push(curWord);
      curWord = null;
    }
  }
  if (curWord) {
    curWord.text = curWord.text.trim();
    if (curWord.text) words.push(curWord);
  }
  return words;
}

function parseYrc(yrcText) {
  const lines = [];
  const lineRegex = /^\[(\d+),(\d+)\](.*)$/;

  for (const rawLine of (yrcText || '').split('\n')) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const match = lineRegex.exec(trimmed);
    if (!match) continue;

    const lineStartMs = parseInt(match[1], 10);
    const lineDurMs = parseInt(match[2], 10);
    const lineStart = lineStartMs / 1000;
    const lineEnd = (lineStartMs + lineDurMs) / 1000;
    const rest = match[3];

    const words = parseYrcWords(rest);
    if (words.length > 0) {
      const fullText = words.map(w => w.text).join(' ').trim();
      if (fullText && !fullText.startsWith('作词') && !fullText.startsWith('作曲') && !fullText.startsWith('制作人')) {
        lines.push({
          start: lineStart,
          end: lineEnd,
          text: fullText,
          words: words
        });
      }
    }
  }
  return lines;
}

let musixmatchToken = null;
let musixmatchTokenExpires = 0;

async function getMusixmatchToken() {
  if (musixmatchToken && Date.now() < musixmatchTokenExpires) {
    return musixmatchToken;
  }
  try {
    const res = await fetch('https://apic-desktop.musixmatch.com/ws/1.1/token.get?app_id=web-desktop-app-v1.0', {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
    });
    if (res.ok) {
      const data = await res.json();
      const token = data?.message?.body?.user_token;
      if (token) {
        musixmatchToken = token;
        musixmatchTokenExpires = Date.now() + 24 * 3600 * 1000;
        return token;
      }
    }
  } catch (_) {}
  return musixmatchToken || '';
}

const fetchLrcLib = fetchLyricsDirect;

async function fetchMusixmatchLyrics(title, artist) {
  try {
    const token = await getMusixmatchToken();
    const cleanTitle = (title || '').replace(/\s*[\(\[][^\)\]]*(?:feat|ft|remix|official|audio)[^\)\]]*[\)\]]/gi, '').trim();
    const cleanArtist = (artist || '').replace(/ - Topic|VEVO/gi, '').trim();
    const qTrack = encodeURIComponent(cleanTitle || title);
    const qArtist = encodeURIComponent(cleanArtist || artist);
    const tokParam = token ? `&usertoken=${encodeURIComponent(token)}` : '';

    const macroUrl = `https://apic-desktop.musixmatch.com/ws/1.1/macro.subtitles.get?app_id=web-desktop-app-v1.0${tokParam}&q_track=${qTrack}&q_artist=${qArtist}`;
    const res = await fetch(macroUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
    });
    if (res.ok) {
      const data = await res.json();
      const macro = data?.message?.body?.macro_calls;
      if (macro) {
        const trackObj = macro['matcher.track.get']?.message?.body?.track || macro['track.get']?.message?.body?.track;
        if (!trackObj || !isStrictLyricMatch(title, artist, trackObj.track_name, trackObj.artist_name)) {
          return null;
        }
        const subList = macro['track.subtitles.get']?.message?.body?.subtitle_list;
        const subBody = subList?.[0]?.subtitle?.subtitle_body || '';
        const lyrBody = macro['track.lyrics.get']?.message?.body?.lyrics?.lyrics_body || '';
        if (subBody || lyrBody) {
          return { syncedLyrics: subBody || '', plainLyrics: lyrBody || '' };
        }
      }
    }

    const trackRes = await fetch(`https://apic-desktop.musixmatch.com/ws/1.1/matcher.track.get?app_id=web-desktop-app-v1.0${tokParam}&q_track=${qTrack}&q_artist=${qArtist}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
    }).catch(() => null);
    if (trackRes && trackRes.ok) {
      const trackData = await trackRes.json().catch(() => null);
      const trackObj = trackData?.message?.body?.track;
      if (!trackObj || !isStrictLyricMatch(title, artist, trackObj.track_name, trackObj.artist_name)) {
        return null;
      }
    } else {
      return null;
    }

    let synced = '';
    let plain = '';
    const subUrl = `https://apic-desktop.musixmatch.com/ws/1.1/matcher.subtitle.get?app_id=web-desktop-app-v1.0${tokParam}&q_track=${qTrack}&q_artist=${qArtist}`;
    const subRes = await fetch(subUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } }).catch(() => null);
    if (subRes && subRes.ok) {
      const subData = await subRes.json().catch(() => null);
      synced = subData?.message?.body?.subtitle?.subtitle_body || '';
    }

    const lyrUrl = `https://apic-desktop.musixmatch.com/ws/1.1/matcher.lyrics.get?app_id=web-desktop-app-v1.0${tokParam}&q_track=${qTrack}&q_artist=${qArtist}`;
    const lyrRes = await fetch(lyrUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } }).catch(() => null);
    if (lyrRes && lyrRes.ok) {
      const lyrData = await lyrRes.json().catch(() => null);
      plain = lyrData?.message?.body?.lyrics?.lyrics_body || '';
    }

    if (synced || plain) {
      return { syncedLyrics: synced, plainLyrics: plain };
    }
  } catch (_) {}
  return null;
}

async function fetchKugouLyrics(title, artist, durationSec = 0) {
  try {
    const durMs = Math.round((durationSec || 0) * 1000);
    const searchUrl = `http://lyrics.kugou.com/search?ver=1&man=yes&client=pc&keyword=${encodeURIComponent(artist + ' - ' + title)}&duration=${durMs}&hash=`;
    const res = await fetch(searchUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
    });
    if (!res.ok) return null;
    const json = await res.json();
    const candidates = Array.isArray(json?.candidates) ? json.candidates : [];
    const validCandidates = candidates.filter(cand =>
      cand && isStrictLyricMatch(title, artist, cand.songname || cand.filename?.split('-')[1], cand.singername || cand.filename?.split('-')[0])
    );
    if (!validCandidates.length) return null;
    const cand = validCandidates[0];
    if (!cand || !cand.id || !cand.accesskey) return null;

    const dlUrl = `http://lyrics.kugou.com/download?ver=1&client=pc&id=${cand.id}&accesskey=${cand.accesskey}&fmt=lrc&charset=utf8`;
    const dlRes = await fetch(dlUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
    });
    if (!dlRes.ok) return null;
    const dlJson = await dlRes.json();
    if (!dlJson || !dlJson.content) return null;

    let lrcText = Buffer.from(dlJson.content, 'base64').toString('utf8');
    lrcText = lrcText.replace(/^\[(id|ti|ar|al|by|hash|sign|qq|total|offset):[^\]]*\]\r?\n?/gim, '').trim();

    if (lrcText) {
      return { syncedLyrics: lrcText, plainLyrics: '' };
    }
  } catch (_) {}
  return null;
}

function fetchNeteaseLyrics(title, artist, targetDuration) {
  return new Promise((resolve) => {
    if (isInstrumentalOrBreakcore(title, artist)) return resolve(null);
    const cleanQuery = (title + ' ' + artist)
      .replace(/\s*\(feat\.[^)]*\)/gi, '')
      .replace(/\s*\[feat\.[^\]]*\]/gi, '')
      .replace(/\s*\(featuring[^)]*\)/gi, '')
      .replace(/\s*feat\.[^\s]+/gi, '')
      .replace(/\s*-\s*remaster(ed)?(\s*\d+)?/gi, '')
      .replace(/\s*\(live[^)]*\)/gi, '')
      .replace(/\s*\[live[^\]]*\]/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

    const fetchLyric = (songId) => {
      const lyricUrl = `http://music.163.com/api/song/lyric?id=${songId}&lv=1&kv=1&tv=-1`;
      const lReq = http.get(lyricUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Referer': 'https://music.163.com' },
        timeout: 8000
      }, res => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => {
          const d = decodeUtf8Chunks(chunks);
          if (res.statusCode !== 200) return resolve(null);
          try {
            const j = JSON.parse(d);
            const lrc = j.lrc && j.lrc.lyric;
            if (lrc && /\[\d{2}:\d{2}/.test(lrc)) {
              return resolve({ syncedLyrics: lrc, plainLyrics: '' });
            } else if (lrc) {
              return resolve({ syncedLyrics: '', plainLyrics: lrc });
            }
          } catch (_) {}
          resolve(null);
        });
      });
      lReq.on('timeout', () => { lReq.destroy(); resolve(null); });
      lReq.on('error', () => resolve(null));
    };

    const searchUrl = `http://music.163.com/api/search/get/web?s=${encodeURIComponent(cleanQuery)}&type=1&limit=5`;
    const u = new URL(searchUrl);
    const sReq = http.get({
      hostname: u.hostname,
      path: u.pathname + u.search,
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Referer': 'https://music.163.com' },
      timeout: 8000
    }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        const d = decodeUtf8Chunks(chunks);
        if (res.statusCode !== 200) return resolve(null);
        try {
          const j = JSON.parse(d);
          const songs = (j.result && j.result.songs) || [];
          const validSongs = songs.filter(s =>
            s && isStrictLyricMatch(title, artist, s.name, (s.artists || s.ar || []).map(a => a.name).join(' '))
          );
          if (!validSongs.length) return resolve(null);
          const matched = validSongs.find(song => {
            if (targetDuration && targetDuration > 0) {
              const songDur = (song.dt || song.duration || 0) / 1000;
              if (Math.abs(songDur - targetDuration) > 4) return false;
            }
            return true;
          });
          if (matched && matched.id) {
            return fetchLyric(matched.id);
          }
        } catch (_) {}
        resolve(null);
      });
    });
    sReq.on('timeout', () => { sReq.destroy(); resolve(null); });
    sReq.on('error', () => resolve(null));
  });
}

function fetchNetEaseWords(title, artist, targetDuration) {
  return new Promise((resolve) => {
    if (isInstrumentalOrBreakcore(title, artist)) return resolve(null);
    const cleanQuery = (title + ' ' + artist)
      .replace(/\s*\(feat\.[^)]*\)/gi, '')
      .replace(/\s*\[feat\.[^\]]*\]/gi, '')
      .replace(/\s*\(featuring[^)]*\)/gi, '')
      .replace(/\s*feat\.[^\s]+/gi, '')
      .replace(/\s*-\s*remaster(ed)?(\s*\d+)?/gi, '')
      .replace(/\s*\(live[^)]*\)/gi, '')
      .replace(/\s*\[live[^\]]*\]/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

    const fetchLyric = (songId) => {
      const lyricUrl = `http://music.163.com/api/song/lyric?id=${songId}&lv=1&kv=1&tv=-1&yv=1`;
      const lReq = http.get(lyricUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Referer': 'https://music.163.com' },
        timeout: 8000
      }, res => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => {
          const d = decodeUtf8Chunks(chunks);
          if (res.statusCode !== 200) {
            logNetworkFailure(lyricUrl);
            return resolve(null);
          }
          try {
            const j = JSON.parse(d);
            if (j.yrc && j.yrc.lyric) {
              const lines = parseYrc(j.yrc.lyric);
              if (lines.length > 0) return resolve(lines);
            }
          } catch (_) {}
          resolve(null);
        });
      });
      lReq.on('timeout', () => {
        lReq.destroy();
        logNetworkFailure(lyricUrl);
        resolve(null);
      });
      lReq.on('error', () => {
        logNetworkFailure(lyricUrl);
        resolve(null);
      });
    };

    const trySearch = (searchUrl, isWeb) => {
      const u = new URL(searchUrl);
      const sReq = http.get({
        hostname: u.hostname,
        path: u.pathname + u.search,
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Referer': 'https://music.163.com' },
        timeout: 8000
      }, res => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => {
          const d = decodeUtf8Chunks(chunks);
          if (res.statusCode !== 200) {
            logNetworkFailure(searchUrl);
            if (isWeb) {
              return trySearch(`http://music.163.com/api/search/get?s=${encodeURIComponent(cleanQuery)}&type=1&limit=5`, false);
            }
            return resolve(null);
          }
          try {
            const j = JSON.parse(d);
            const songs = (j.result && j.result.songs) || [];
            const validSongs = songs.filter(s =>
              s && isStrictLyricMatch(title, artist, s.name, (s.artists || s.ar || []).map(a => a.name).join(' '))
            );
            if (validSongs.length > 0) {
              const matched = validSongs.find(song => {
                if (targetDuration && targetDuration > 0) {
                  const songDur = (song.dt || song.duration || 0) / 1000;
                  if (Math.abs(songDur - targetDuration) > 3) return false;
                }
                return true;
              });
              if (matched && matched.id) {
                return fetchLyric(matched.id);
              }
            }
          } catch (_) {}
          if (isWeb) {
            trySearch(`http://music.163.com/api/search/get?s=${encodeURIComponent(cleanQuery)}&type=1&limit=5`, false);
          } else {
            resolve(null);
          }
        });
      });
      sReq.on('timeout', () => {
        sReq.destroy();
        logNetworkFailure(searchUrl);
        if (isWeb) {
          trySearch(`http://music.163.com/api/search/get?s=${encodeURIComponent(cleanQuery)}&type=1&limit=5`, false);
        } else {
          resolve(null);
        }
      });
      sReq.on('error', () => {
        logNetworkFailure(searchUrl);
        if (isWeb) {
          trySearch(`http://music.163.com/api/search/get?s=${encodeURIComponent(cleanQuery)}&type=1&limit=5`, false);
        } else {
          resolve(null);
        }
      });
    };

    trySearch(`http://music.163.com/api/search/get/web?s=${encodeURIComponent(cleanQuery)}&type=1&limit=5`, true);
  });
}

function normalizeLyricsProvider(raw) {
  const v = String(raw || '').toLowerCase().trim();
  if (!v || v === 'auto' || v === 'ttml') return '';
  if (v.includes('apple') || v === 'amll' || v === 'amll-ttml') return 'apple-music';
  if (v.includes('musixmatch') || v === 'mxm' || v === 'richsync') return 'musixmatch';
  if (v.includes('lyricsplus') || v.includes('lyrics-plus') || v === 'kpoe') return 'lyricsplus';
  if (v.includes('lrclib') || v === 'lrc') return 'lrclib';
  if (v.includes('netease') || v === 'ncm' || v === 'yrc') return 'netease';
  if (v.includes('genius')) return 'genius';
  if (v.includes('qq') || v === 'qrc') return 'qqmusic';
  if (v.includes('kugou') || v === 'krc') return 'kugou';
  if (v.includes('spotify')) return 'spotify';
  if (v === 'custom' || v === 'local') return 'local';
  return v;
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)));
}

function parseTtmlTime(ts) {
  const s = String(ts || '').trim();
  if (!s) return NaN;
  if (/^\d+(?:\.\d+)?ms$/i.test(s)) return parseFloat(s) / 1000;
  if (/^\d+(?:\.\d+)?s$/i.test(s)) return parseFloat(s);
  const parts = s.split(':');
  if (parts.length === 3) {
    return parseFloat(parts[0]) * 3600 + parseFloat(parts[1]) * 60 + parseFloat(parts[2]);
  }
  if (parts.length === 2) {
    return parseFloat(parts[0]) * 60 + parseFloat(parts[1]);
  }
  return parseFloat(s);
}

function mergeSyllableTokens(tokens) {
  const words = [];
  let cur = null;
  const cjkRe = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    if (!tk || typeof tk.text !== 'string') continue;
    const raw = tk.text;
    const trimmed = raw.trim();
    const start = Number(tk.start);
    const end = Math.max(start + 0.05, Number(tk.end) || (start + 0.25));
    const startsWithSpace = /^\s/.test(raw);
    const endsWithSpace = /\s$/.test(raw) || Boolean(tk.hasSpaceAfter);
    if (!trimmed) {
      if (cur) {
        words.push(cur);
        cur = null;
      }
      continue;
    }
    const isCjk = cjkRe.test(trimmed);
    if (cur && (startsWithSpace || isCjk || cjkRe.test(cur.text))) {
      words.push(cur);
      cur = null;
    }
    if (!cur) {
      cur = { text: trimmed, start, end };
    } else {
      cur.text += trimmed;
      cur.end = Math.max(cur.end, end);
    }
    if (endsWithSpace || isCjk) {
      words.push(cur);
      cur = null;
    }
  }
  if (cur) words.push(cur);
  return words;
}

function stripTtmlRoleSpans(xml) {
  let out = String(xml || '');
  const openRoleRe = /<span\b[^>]*\bttm:role=["']x-(?:translation|roman|bg)["'][^>]*>/i;
  let guard = 0;
  while (guard++ < 500) {
    const m = openRoleRe.exec(out);
    if (!m) break;
    let depth = 1;
    let cur = m.index + m[0].length;
    while (depth > 0 && cur < out.length) {
      const nextOpen = out.indexOf('<span', cur);
      const nextClose = out.indexOf('</span>', cur);
      if (nextClose === -1) {
        cur = out.length;
        break;
      }
      if (nextOpen !== -1 && nextOpen < nextClose) {
        depth++;
        cur = nextOpen + 5;
      } else {
        depth--;
        cur = nextClose + 7;
      }
    }
    out = out.slice(0, m.index) + out.slice(cur);
  }
  return out;
}

function parseTtmlLyrics(xml) {
  if (!xml || typeof xml !== 'string') return [];
  const cleaned = stripTtmlRoleSpans(xml).replace(/<br\s*\/?>/gi, ' ');
  const pRegex = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
  const spanRegex = /<span\b([^>]*)>([\s\S]*?)<\/span>/gi;
  const attrVal = (attrs, name) => {
    const m = new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`, 'i').exec(attrs || '');
    return m ? m[1] : '';
  };
  const lines = [];
  let pm;
  while ((pm = pRegex.exec(cleaned)) !== null) {
    const pAttrs = pm[1];
    const pInner = pm[2];
    const pBegin = parseTtmlTime(attrVal(pAttrs, 'begin'));
    const tokens = [];
    spanRegex.lastIndex = 0;
    let sm;
    let lastEndIdx = 0;
    while ((sm = spanRegex.exec(pInner)) !== null) {
      const sAttrs = sm[1];
      if (/x-(?:translation|roman|bg)/i.test(sAttrs)) {
        lastEndIdx = spanRegex.lastIndex;
        continue;
      }
      const between = pInner.slice(lastEndIdx, sm.index).replace(/<[^>]+>/g, '');
      if (tokens.length > 0 && /\s/.test(between)) {
        tokens[tokens.length - 1].hasSpaceAfter = true;
      }
      lastEndIdx = spanRegex.lastIndex;
      const sBegin = parseTtmlTime(attrVal(sAttrs, 'begin'));
      const sEnd = parseTtmlTime(attrVal(sAttrs, 'end'));
      const sText = decodeXmlEntities(sm[2].replace(/<[^>]+>/g, ''));
      if (!isNaN(sBegin) && sText) {
        tokens.push({
          text: sText,
          start: sBegin,
          end: (!isNaN(sEnd) && sEnd > sBegin) ? sEnd : (sBegin + 0.25),
          hasSpaceAfter: /\s$/.test(sText)
        });
      }
    }
    const words = mergeSyllableTokens(tokens);
    if (words.length > 0) {
      const lineStart = words[0].start;
      const lineEnd = words[words.length - 1].end;
      const fullText = words.map(w => w.text).join(' ').trim();
      if (fullText) {
        lines.push({
          start: !isNaN(pBegin) ? Math.min(pBegin, lineStart) : lineStart,
          end: Math.max(lineStart + 0.05, lineEnd),
          text: fullText,
          words
        });
      }
    }
  }
  return lines.length >= 3 ? lines : [];
}

function formatEnhancedLrcTimestamp(sec) {
  const safe = Math.max(0, Number(sec) || 0);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const whole = Math.floor(rem);
  const cs = Math.min(99, Math.round((rem - whole) * 100));
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function wordLinesToLrc(lines) {
  if (!Array.isArray(lines) || !lines.length) return '';
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const lineStart = Number(line.start);
    if (isNaN(lineStart)) continue;
    const prefix = `[${formatEnhancedLrcTimestamp(lineStart)}]`;
    if (Array.isArray(line.words) && line.words.length > 0) {
      const parts = [];
      for (let j = 0; j < line.words.length; j++) {
        const w = line.words[j];
        if (!w || !w.text) continue;
        const wStart = Number(w.start);
        if (isNaN(wStart)) continue;
        const rawEnd = Number(w.end);
        const wEnd = (!isNaN(rawEnd) && rawEnd > wStart) ? Math.max(wStart + 0.05, rawEnd) : (wStart + 0.25);
        parts.push(`<${formatEnhancedLrcTimestamp(wStart)}>${w.text}<${formatEnhancedLrcTimestamp(wEnd)}>`);
      }
      if (parts.length > 0) {
        out.push(`${prefix}${parts.join(' ')}`);
      }
    } else if (line.text) {
      out.push(`${prefix}${line.text}`);
    }
  }
  return out.join('\n');
}

function firstPriorityResult(promises) {
  return new Promise((resolve) => {
    const total = promises.length;
    if (total === 0) return resolve(null);
    const results = new Array(total).fill(null);
    const settled = new Array(total).fill(false);
    let done = false;
    const check = () => {
      if (done) return;
      for (let i = 0; i < total; i++) {
        if (!settled[i]) return;
        if (results[i]) {
          done = true;
          return resolve(results[i]);
        }
      }
      done = true;
      resolve(null);
    };
    promises.forEach((p, idx) => {
      Promise.resolve(p)
        .then(val => { results[idx] = val || null; })
        .catch(() => { results[idx] = null; })
        .finally(() => {
          settled[idx] = true;
          check();
        });
    });
  });
}

async function fetchLyricsPlusWords(title, artist, durationSec = 0) {
  if (isInstrumentalOrBreakcore(title, artist)) return null;
  const { cleanTitle, cleanArtist } = sanitizeForLyrics(title, artist);
  if (!cleanTitle) return null;
  const durParam = durationSec > 0 ? `&duration=${Math.round(durationSec)}` : '';
  const query = `title=${encodeURIComponent(cleanTitle)}&artist=${encodeURIComponent(cleanArtist)}${durParam}&source=apple,lyricsplus,musixmatch,spotify,musixmatch-word`;
  const endpoints = [
    `https://lyricsplus.prjktla.workers.dev/v2/lyrics/get?${query}`,
    `https://lyrics-plus-backend.vercel.app/v2/lyrics/get?${query}`
  ];
  for (const endpoint of endpoints) {
    try {
      const res = await fetch(endpoint, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
        signal: AbortSignal.timeout(6000)
      });
      if (!res.ok) continue;
      const data = await res.json();
      if (!data) continue;
      const meta = data.metadata || {};
      if (meta.title && meta.artist && !isGeniusLyricMatch(title, artist, meta.title, meta.artist) && !isGeniusLyricMatch(cleanTitle, cleanArtist, meta.title, meta.artist)) {
        continue;
      }
      const provider = normalizeLyricsProvider(meta.source || data.source || 'lyricsplus') || 'lyricsplus';
      if (typeof data.ttml === 'string' && data.ttml.includes('<p')) {
        const parsed = parseTtmlLyrics(data.ttml);
        if (parsed.length >= 3) return { provider, lines: parsed };
      }
      if (Array.isArray(data.lyrics) && data.lyrics.length >= 3) {
        const lines = [];
        let wordTimedLines = 0;
        for (const item of data.lyrics) {
          if (!item) continue;
          const lStart = Number(item.time) / 1000;
          const lDur = Number(item.duration) / 1000;
          if (isNaN(lStart)) continue;
          const lEnd = lDur > 0 ? (lStart + lDur) : (lStart + 3.0);
          if (Array.isArray(item.syllabus) && item.syllabus.length > 0) {
            const syllabusItems = item.syllabus.filter(s => s && !s.isBackground && typeof s.text === 'string');
            const tokens = syllabusItems.map((s, sIdx) => {
              const st = Number(s.time) / 1000;
              const sd = Number(s.duration) / 1000;
              const nextS = syllabusItems[sIdx + 1];
              const nextSt = nextS ? Number(nextS.time) / 1000 : NaN;
              const safeStart = isNaN(st) ? lStart : st;
              const fallbackEnd = (Number.isFinite(nextSt) && nextSt > safeStart)
                ? nextSt
                : (lEnd > safeStart ? lEnd : safeStart + 0.4);
              return {
                text: s.text,
                start: safeStart,
                end: (sd > 0) ? (safeStart + sd) : fallbackEnd,
                hasSpaceAfter: /\s$/.test(s.text)
              };
            });
            const words = mergeSyllableTokens(tokens);
            if (words.length > 0) {
              wordTimedLines++;
              const text = words.map(w => w.text).join(' ').trim();
              if (text) {
                lines.push({
                  start: lStart,
                  end: Math.max(lEnd, words[words.length - 1].end),
                  text,
                  words
                });
              }
            }
          }
        }
        if (wordTimedLines >= 3 && lines.length >= 3) {
          return { provider, lines };
        }
      }
    } catch (_) {}
  }
  return null;
}

async function fetchAmllTtmlWords(title, artist, durationSec = 0) {
  if (isInstrumentalOrBreakcore(title, artist)) return null;
  const { cleanTitle, cleanArtist } = sanitizeForLyrics(title, artist);
  if (!cleanTitle) return null;
  try {
    const searchUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(`${cleanArtist} ${cleanTitle}`.trim())}&entity=song&limit=6`;
    const sr = await fetch(searchUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      signal: AbortSignal.timeout(2400)
    });
    if (!sr.ok) return null;
    const sj = await sr.json();
    const results = Array.isArray(sj?.results) ? sj.results : [];
    const matched = results.find(item => {
      if (!item || !item.trackId) return false;
      if (!isGeniusLyricMatch(title, artist, item.trackName, item.artistName) && !isGeniusLyricMatch(cleanTitle, cleanArtist, item.trackName, item.artistName)) {
        return false;
      }
      if (durationSec > 0 && item.trackTimeMillis) {
        const diff = Math.abs((item.trackTimeMillis / 1000) - durationSec);
        if (diff > 8) return false;
      }
      return true;
    });
    if (!matched || !matched.trackId) return null;
    const ttmlUrls = [
      `https://cdn.jsdelivr.net/gh/Steve-xmh/amll-ttml-db@main/am-lyrics/${matched.trackId}.ttml`,
      `https://raw.githubusercontent.com/Steve-xmh/amll-ttml-db/main/am-lyrics/${matched.trackId}.ttml`
    ];
    for (const ttmlUrl of ttmlUrls) {
      try {
        const tr = await fetch(ttmlUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
          signal: AbortSignal.timeout(2400)
        });
        if (!tr.ok) continue;
        const xml = await tr.text();
        const lines = parseTtmlLyrics(xml);
        if (lines.length >= 3) {
          return { provider: 'apple-music', lines };
        }
      } catch (_) {}
    }
  } catch (_) {}
  return null;
}

async function fetchMusixmatchRichsyncWords(title, artist, durationSec = 0) {
  if (isInstrumentalOrBreakcore(title, artist)) return null;
  try {
    const token = await getMusixmatchToken();
    const { cleanTitle, cleanArtist } = sanitizeForLyrics(title, artist);
    const qTrack = encodeURIComponent(cleanTitle || title);
    const qArtist = encodeURIComponent(cleanArtist || artist);
    const tokParam = token ? `&usertoken=${encodeURIComponent(token)}` : '';
    const macroUrl = `https://apic-desktop.musixmatch.com/ws/1.1/macro.subtitles.get?format=json&namespace=lyrics_richsynched&subtitle_format=mxm&app_id=web-desktop-app-v1.0${tokParam}&q_track=${qTrack}&q_artist=${qArtist}`;
    const res = await fetch(macroUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      signal: AbortSignal.timeout(3400)
    });
    if (!res.ok) return null;
    const data = await res.json();
    const macro = data?.message?.body?.macro_calls;
    if (!macro) return null;
    const trackObj = macro['matcher.track.get']?.message?.body?.track || macro['track.get']?.message?.body?.track;
    if (!trackObj || !isStrictLyricMatch(title, artist, trackObj.track_name, trackObj.artist_name)) {
      return null;
    }
    if (durationSec > 0 && trackObj.track_length && Math.abs(Number(trackObj.track_length) - durationSec) > 8) {
      return null;
    }
    let richBody = macro['track.richsync.get']?.message?.body?.richsync?.richsync_body || '';
    if (!richBody && trackObj.commontrack_id) {
      const rsRes = await fetch(`https://apic-desktop.musixmatch.com/ws/1.1/track.richsync.get?format=json&app_id=web-desktop-app-v1.0${tokParam}&commontrack_id=${encodeURIComponent(trackObj.commontrack_id)}`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
        signal: AbortSignal.timeout(2500)
      }).catch(() => null);
      if (rsRes && rsRes.ok) {
        const rsData = await rsRes.json().catch(() => null);
        richBody = rsData?.message?.body?.richsync?.richsync_body || '';
      }
    }
    if (!richBody) return null;
    const parsed = typeof richBody === 'string' ? JSON.parse(richBody) : richBody;
    if (!Array.isArray(parsed) || parsed.length < 3) return null;
    const lines = [];
    for (const row of parsed) {
      if (!row || !Array.isArray(row.l)) continue;
      const lineStart = Number(row.ts);
      const lineEnd = Number(row.te);
      if (isNaN(lineStart)) continue;
      const tokens = [];
      for (let i = 0; i < row.l.length; i++) {
        const seg = row.l[i];
        const nextSeg = row.l[i + 1];
        if (!seg || typeof seg.c !== 'string') continue;
        const wStart = lineStart + (Number(seg.o) || 0);
        let wEnd;
        if (nextSeg) {
          wEnd = lineStart + (Number(nextSeg.o) || 0);
        } else {
          const rawTail = lineEnd > wStart ? (lineEnd - wStart) : 0.35;
          const maxTail = Math.max(0.45, Math.min(2.2, seg.c.trim().length * 0.22));
          wEnd = wStart + (rawTail > 2.2 ? maxTail : rawTail);
        }
        tokens.push({
          text: seg.c,
          start: wStart,
          end: Math.max(wStart + 0.05, wEnd),
          hasSpaceAfter: /\s$/.test(seg.c)
        });
      }
      const words = mergeSyllableTokens(tokens);
      if (words.length > 0) {
        const text = words.map(w => w.text).join(' ').trim();
        if (text) {
          lines.push({
            start: lineStart,
            end: Math.max(lineEnd || lineStart + 0.5, words[words.length - 1].end),
            text,
            words
          });
        }
      }
    }
    return lines.length >= 3 ? { provider: 'musixmatch', lines } : null;
  } catch (_) {
    return null;
  }
}

function parseQrcWordLines(qrcText) {
  if (!qrcText || typeof qrcText !== 'string') return [];
  const lines = [];
  const lineRe = /^\[(\d+),(\d+)\](.*)$/;
  const wordRe = /([^\(\r\n]+?)\((\d+),(\d+)\)/g;
  for (const rawLine of qrcText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    const lm = lineRe.exec(trimmed);
    if (!lm) continue;
    const lStart = parseInt(lm[1], 10) / 1000;
    const lDur = parseInt(lm[2], 10) / 1000;
    const rest = lm[3];
    const tokens = [];
    wordRe.lastIndex = 0;
    let wm;
    while ((wm = wordRe.exec(rest)) !== null) {
      const wText = wm[1];
      const wStart = parseInt(wm[2], 10) / 1000;
      const wDur = parseInt(wm[3], 10) / 1000;
      tokens.push({
        text: wText,
        start: wStart,
        end: wStart + Math.max(0.05, wDur),
        hasSpaceAfter: /\s$/.test(wText)
      });
    }
    const words = mergeSyllableTokens(tokens);
    if (words.length > 0) {
      const fullText = words.map(w => w.text).join(' ').trim();
      if (fullText) {
        lines.push({ start: lStart, end: lStart + Math.max(0.1, lDur), text: fullText, words });
      }
    }
  }
  return lines.length >= 3 ? lines : [];
}

async function fetchQQMusicWords(title, artist, durationSec = 0) {
  if (isInstrumentalOrBreakcore(title, artist)) return null;
  const { cleanTitle, cleanArtist } = sanitizeForLyrics(title, artist);
  if (!cleanTitle) return null;
  try {
    const searchUrl = `https://c.y.qq.com/soso/fcgi-bin/client_search_cp?w=${encodeURIComponent(`${cleanArtist} ${cleanTitle}`.trim())}&format=json&n=6`;
    const sr = await fetch(searchUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        'Referer': 'https://y.qq.com/'
      },
      signal: AbortSignal.timeout(2600)
    });
    if (!sr.ok) return null;
    const sj = await sr.json();
    const list = sj?.data?.song?.list || [];
    const matched = list.find(song => {
      if (!song || !song.songmid) return false;
      const singers = Array.isArray(song.singer) ? song.singer.map(s => s.name).join(' ') : '';
      if (!isStrictLyricMatch(title, artist, song.songname, singers)) return false;
      if (durationSec > 0 && song.interval && Math.abs(Number(song.interval) - durationSec) > 6) return false;
      return true;
    });
    if (!matched) return null;
    const lyricUrl = `https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=${encodeURIComponent(matched.songmid)}&format=json&nobase64=1`;
    const lr = await fetch(lyricUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        'Referer': 'https://y.qq.com/'
      },
      signal: AbortSignal.timeout(2600)
    });
    if (!lr.ok) return null;
    const lj = await lr.json();
    let raw = lj?.lyric || '';
    if (!raw) return null;
    if (!/[\[\(]\d+/.test(raw)) {
      try { raw = Buffer.from(raw, 'base64').toString('utf8'); } catch (_) {}
    }
    const qrcLines = parseQrcWordLines(raw);
    if (qrcLines.length >= 3) {
      return { provider: 'qqmusic', lines: qrcLines };
    }
    const yrcLines = parseYrc(raw);
    if (yrcLines.length >= 3) {
      return { provider: 'qqmusic', lines: yrcLines };
    }
  } catch (_) {}
  return null;
}

function parseKrcWordLines(krcText) {
  if (!krcText || typeof krcText !== 'string') return [];
  const lines = [];
  const lineRe = /^\[(\d+),(\d+)\](.*)$/;
  const wordRe = /<(\d+),(\d+),\d+>([^<]*)/g;
  for (const rawLine of krcText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    const lm = lineRe.exec(trimmed);
    if (!lm) continue;
    const lStart = parseInt(lm[1], 10) / 1000;
    const lDur = parseInt(lm[2], 10) / 1000;
    const rest = lm[3];
    const tokens = [];
    wordRe.lastIndex = 0;
    let wm;
    while ((wm = wordRe.exec(rest)) !== null) {
      const wOff = parseInt(wm[1], 10) / 1000;
      const wDur = parseInt(wm[2], 10) / 1000;
      const wText = wm[3];
      tokens.push({
        text: wText,
        start: lStart + wOff,
        end: lStart + wOff + Math.max(0.05, wDur),
        hasSpaceAfter: /\s$/.test(wText)
      });
    }
    const words = mergeSyllableTokens(tokens);
    if (words.length > 0) {
      const fullText = words.map(w => w.text).join(' ').trim();
      if (fullText) {
        lines.push({ start: lStart, end: lStart + Math.max(0.1, lDur), text: fullText, words });
      }
    }
  }
  return lines.length >= 3 ? lines : [];
}

async function fetchKugouWords(title, artist, durationSec = 0) {
  if (isInstrumentalOrBreakcore(title, artist)) return null;
  const { cleanTitle, cleanArtist } = sanitizeForLyrics(title, artist);
  if (!cleanTitle) return null;
  try {
    const durMs = Math.round((durationSec || 0) * 1000);
    const searchUrl = `http://lyrics.kugou.com/search?ver=1&man=yes&client=pc&keyword=${encodeURIComponent(`${cleanArtist} - ${cleanTitle}`)}&duration=${durMs}&hash=`;
    const res = await fetch(searchUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      signal: AbortSignal.timeout(2600)
    });
    if (!res.ok) return null;
    const json = await res.json();
    const candidates = Array.isArray(json?.candidates) ? json.candidates : [];
    const cand = candidates.find(c =>
      c && c.id && c.accesskey && isStrictLyricMatch(title, artist, c.songname || c.filename?.split('-')[1], c.singername || c.filename?.split('-')[0])
    );
    if (!cand) return null;
    const dlUrl = `http://lyrics.kugou.com/download?ver=1&client=pc&id=${cand.id}&accesskey=${cand.accesskey}&fmt=krc&charset=utf8`;
    const dlRes = await fetch(dlUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      signal: AbortSignal.timeout(2600)
    });
    if (!dlRes.ok) return null;
    const dlJson = await dlRes.json();
    if (!dlJson || !dlJson.content) return null;
    const rawBuf = Buffer.from(dlJson.content, 'base64');
    if (rawBuf.length <= 4) return null;
    const enc = rawBuf.subarray(4);
    const key = [64, 71, 97, 119, 94, 50, 116, 71, 81, 54, 49, 45, 206, 210, 110, 105];
    const dec = Buffer.alloc(enc.length);
    for (let i = 0; i < enc.length; i++) {
      dec[i] = enc[i] ^ key[i % 16];
    }
    const krcText = require('zlib').inflateSync(dec).toString('utf8');
    const lines = parseKrcWordLines(krcText);
    if (lines.length >= 3) {
      return { provider: 'kugou', lines };
    }
  } catch (_) {}
  return null;
}

async function fetchWordLevelTier1(title, artist, durationSec = 0) {
  return await firstPriorityResult([
    fetchLyricsPlusWords(title, artist, durationSec),
    fetchAmllTtmlWords(title, artist, durationSec),
    fetchMusixmatchRichsyncWords(title, artist, durationSec)
  ]);
}

async function fetchWordLevelTier2(title, artist, durationSec = 0) {
  return await firstPriorityResult([
    fetchQQMusicWords(title, artist, durationSec),
    fetchKugouWords(title, artist, durationSec),
    fetchNetEaseWords(title, artist, durationSec).then(lines => (lines && lines.length >= 3 ? { provider: 'netease', lines } : null))
  ]);
}

async function fetchWordLevelLyrics(title, artist, durationSec = 0) {
  if (isInstrumentalOrBreakcore(title, artist)) return null;
  const tier1 = await fetchWordLevelTier1(title, artist, durationSec);
  if (tier1 && Array.isArray(tier1.lines) && tier1.lines.length >= 3) return tier1;
  const tier2 = await fetchWordLevelTier2(title, artist, durationSec);
  if (tier2 && Array.isArray(tier2.lines) && tier2.lines.length >= 3) return tier2;
  return null;
}

const SERVER_TOKEN = crypto.randomBytes(24).toString('hex');

const TOKEN_PROTECTED_ROUTES = new Set([
  '/api/yt-cookies-from-browser',
  '/api/save-track-source',
  '/api/save-default-settings',
  '/api/state',
  '/api/translate',
  '/api/i18n-batch',
  '/api/vibe',
  '/api/track-radio',
  '/api/search',
  '/api/artist',
  '/api/artist/meta',
  '/api/artist/tracks',
  '/api/artist/albums',
  '/api/artist/similar',
  '/api/lyrics',
  '/api/download',
  '/api/spotify-import',
  '/api/spotify-auth-start',
  '/api/spotify-status',
  '/api/spotify-library',
  '/api/spotify-logout',
  '/api/prefetch',
  '/api/check-cache',
  '/api/cache-track',
  '/api/stream-info',
  '/api/track-analysis',
  '/api/tools-status',
  '/api/tools-install',
  '/api/tools-cancel',
  '/api/tools/status',
  '/api/tools/install',
  '/api/tools/cancel',
  '/api/library',
  '/api/library-add',
  '/api/library-update',
  '/api/library-remove',
  '/api/offline-library',
  '/api/offline-delete',
  '/api/clear-offline-library',
  '/api/save-custom-lyrics',
  '/api/encode',
  '/api/yandex-import',
  '/api/tiktok-import',
  '/api/vk-import',
  '/api/check-playlist-unavailable'
]);

function getServerToken() {
  return SERVER_TOKEN;
}

function tokenMatches(provided) {
  if (typeof provided !== 'string') return false;
  const expected = Buffer.from(SERVER_TOKEN);
  const given = Buffer.from(provided);
  if (given.length !== expected.length) return false;
  try {
    return crypto.timingSafeEqual(given, expected);
  } catch (e) {
    return false;
  }
}

function legacyCustomLyricsPath(title, artist) {
  const safeName = `${(artist || 'unknown').replace(/[^\w\s-]/g, '_')}_${(title || 'untitled').replace(/[^\w\s-]/g, '_')}.lrc`.toLowerCase().replace(/\s+/g, '_');
  return path.join(CUSTOM_LYRICS_DIR, safeName);
}

function lyricsKey(title, artist) {
  return crypto.createHash('sha1').update(`${(artist || '').trim().toLowerCase()}\u0000${(title || '').trim().toLowerCase()}`).digest('hex').slice(0, 16);
}

function getCustomLyricsPath(title, artist) {
  return path.join(CUSTOM_LYRICS_DIR, lyricsKey(title, artist) + '.lrc');
}

function getFetchedLyricsPath(title, artist, source = 'lrclib') {
  return path.join(LYRICS_DIR, lyricsKey(title, artist) + '_strict_v2_' + (source === 'genius' ? 'genius' : 'lrc') + '.lrc');
}

function isLyricsExplicit(lyrics) {
  if (!lyrics || typeof lyrics !== 'string') return false;
  return /\b(fuck|fucking|fucked|fucker|fucks|shit|bitch|bitches|bitching|asshole|cunt|nigger|nigga|dick|pussy)\b|ху[йеяёюи]|пизд|залуп|муда[кч]|мудил|г[ао]ндон|дерьм|дроч|(?:^|[^а-яё])(?:бля[а-яё]*|сук[аиуео]|суч[екьяа][а-яё]*)|(?:^|[^а-яё])(?:[её]б[а-яё]+|[её]б\b|(?:вы|за|на|до|по|пере|про|разъ|раз|съ|въ|под|от|у)[её]б[а-яё]*)/i.test(lyrics);
}

async function handleLyrics(req, res, title, artist, allowOnline = true, source = 'auto', duration = 0, bust = false) {
  const normSource = source || 'auto';
  const cacheKey = `${artist || ''}:${title || ''}:${normSource}`.toLowerCase();

  if (bust) {
    lyricsCache.delete(cacheKey);
    for (const k of lyricsCache.keys()) {
      if (k.startsWith(`${artist || ''}:${title || ''}:`.toLowerCase())) {
        lyricsCache.delete(k);
      }
    }
  }

  let cached = bust ? null : lyricsCache.get(cacheKey);
  if (cached?.promise) {
    const outcome = await cached.promise;
    if (!hasBrokenLyricText(outcome.lyrics)) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(outcome));
    }
    if (lyricsCache.get(cacheKey) === cached) lyricsCache.delete(cacheKey);
    cached = null;
  }
  if (cached) {
    if (cached.instrumental) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: true, instrumental: true, syncedLyrics: '', plainLyrics: '', provider: '' }));
    }
    if (!hasBrokenLyricText(cached.text)) {
      const cachedProvider = normalizeLyricsProvider(cached.provider || '') || (cached.isCustom ? 'local' : '');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: true, lyrics: cached.text, isCustom: cached.isCustom || false, provider: cachedProvider, isExplicit: isLyricsExplicit(cached.text) }));
    }
    lyricsCache.delete(cacheKey);
  }

  let resolveLyrics;
  const lyricsPromise = new Promise(resolve => { resolveLyrics = resolve; });
  const inFlightEntry = { promise: lyricsPromise };
  lyricsCache.set(cacheKey, inFlightEntry);
  let outcome = null;
  const sendLyrics = (lyrics, isCustom = false, provider = '') => {
    const normProvider = normalizeLyricsProvider(provider) || (isCustom ? 'local' : '');
    outcome = { success: true, lyrics, isCustom, provider: normProvider, isExplicit: isLyricsExplicit(lyrics) };
    resolveLyrics(outcome);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(outcome));
  };
  const sendInstrumental = () => {
    outcome = { success: true, instrumental: true, syncedLyrics: '', plainLyrics: '', provider: '' };
    if (lyricsCache.get(cacheKey) === inFlightEntry) {
      lyricsCache.set(cacheKey, { text: '', instrumental: true, isCustom: false, provider: '' });
    }
    resolveLyrics(outcome);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(outcome));
  };

  try {
    let customPath = getCustomLyricsPath(title, artist);
    if (!fs.existsSync(customPath) && /^[\x00-\x7F]*$/.test((title || '') + (artist || ''))) {
      const legacyPath = legacyCustomLyricsPath(title, artist);
      if (fs.existsSync(legacyPath)) {
        customPath = legacyPath;
      }
    }

    if (fs.existsSync(customPath)) {
      try {
        const customLyrics = await fs.promises.readFile(customPath, 'utf-8');
        let customProvider = '';
        const customProvPath = `${customPath}.provider`;
        try {
          if (fs.existsSync(customProvPath)) {
            customProvider = normalizeLyricsProvider(await fs.promises.readFile(customProvPath, 'utf-8'));
          }
        } catch (_) {}
        if (!customProvider) customProvider = 'local';
        if (lyricsCache.get(cacheKey) === inFlightEntry) {
          lyricsCache.set(cacheKey, { text: customLyrics, isCustom: true, provider: customProvider });
        }
        return sendLyrics(customLyrics, true, customProvider);
      } catch (e) {}
    }

    if (isInstrumentalOrBreakcore(title, artist)) {
      return sendInstrumental();
    }

    let fetchedLyricsPath = getFetchedLyricsPath(title, artist, normSource);
    const providerMetaPath = `${fetchedLyricsPath}.provider`;

    if (bust && fs.existsSync(fetchedLyricsPath)) {
      try {
        await fs.promises.unlink(fetchedLyricsPath);
      } catch (e) {}
      try {
        if (fs.existsSync(providerMetaPath)) await fs.promises.unlink(providerMetaPath);
      } catch (e) {}
    } else if (fs.existsSync(fetchedLyricsPath)) {
      try {
        const diskLyrics = await fs.promises.readFile(fetchedLyricsPath, 'utf-8');
        if (hasBrokenLyricText(diskLyrics)) {
          await fs.promises.unlink(fetchedLyricsPath);
          if (fs.existsSync(providerMetaPath)) await fs.promises.unlink(providerMetaPath).catch(() => {});
        } else {
          let diskProvider = '';
          try {
            if (fs.existsSync(providerMetaPath)) {
              diskProvider = normalizeLyricsProvider(await fs.promises.readFile(providerMetaPath, 'utf-8'));
            }
          } catch (_) {}
          if (!diskProvider) {
            diskProvider = normSource !== 'auto'
              ? normalizeLyricsProvider(normSource)
              : (/_genius\.lrc$/i.test(fetchedLyricsPath) ? 'genius' : 'lrclib');
          }
          if (lyricsCache.get(cacheKey) === inFlightEntry) {
            lyricsCache.set(cacheKey, { text: diskLyrics, isCustom: false, provider: diskProvider });
          }
          return sendLyrics(diskLyrics, false, diskProvider);
        }
      } catch (e) {}
    }

    if (!allowOnline) {
      return sendLyrics('', false, '');
    }

    try {
      let rawLyrics = null;
      let successfulBackend = null;

      if (normSource === 'lyricsplus') {
        const lp = await fetchLyricsPlusWords(title, artist, duration);
        rawLyrics = lp ? wordLinesToLrc(lp.lines) : '';
        successfulBackend = lp ? lp.provider : 'lyricsplus';
      } else if (normSource === 'apple-music') {
        const am = await fetchAmllTtmlWords(title, artist, duration);
        rawLyrics = am ? wordLinesToLrc(am.lines) : '';
        successfulBackend = 'apple-music';
      } else if (normSource === 'qqmusic') {
        const qq = await fetchQQMusicWords(title, artist, duration);
        rawLyrics = qq ? wordLinesToLrc(qq.lines) : '';
        successfulBackend = 'qqmusic';
      } else if (normSource === 'musixmatch') {
        const rs = await fetchMusixmatchRichsyncWords(title, artist, duration);
        if (rs && rs.lines.length) {
          rawLyrics = wordLinesToLrc(rs.lines);
        } else {
          const mm = await fetchMusixmatchLyrics(title, artist);
          rawLyrics = mm ? (mm.syncedLyrics || mm.plainLyrics || '') : '';
        }
        successfulBackend = 'musixmatch';
      } else if (normSource === 'kugou') {
        const kw = await fetchKugouWords(title, artist, duration);
        if (kw && kw.lines.length) {
          rawLyrics = wordLinesToLrc(kw.lines);
        } else {
          const kg = await fetchKugouLyrics(title, artist, duration);
          rawLyrics = kg ? (kg.syncedLyrics || kg.plainLyrics || '') : '';
        }
        successfulBackend = 'kugou';
      } else if (normSource === 'netease') {
        const nw = await fetchNetEaseWords(title, artist, duration);
        if (nw && nw.length) {
          rawLyrics = wordLinesToLrc(nw);
        } else {
          const ne = await fetchNeteaseLyrics(title, artist, duration);
          rawLyrics = ne ? (ne.syncedLyrics || ne.plainLyrics || '') : '';
        }
        successfulBackend = 'netease';
      } else if (normSource === 'genius') {
        rawLyrics = await fetchGeniusLyrics(title, artist);
        successfulBackend = 'genius';
      } else if (normSource === 'lrclib') {
        const lrcLib = await fetchLrcLib(title, artist);
        if (lrcLib && lrcLib.instrumental) return sendInstrumental();
        rawLyrics = typeof lrcLib === 'string' ? lrcLib : (lrcLib?.syncedLyrics || lrcLib?.plainLyrics || '');
        successfulBackend = 'lrclib';
      } else {
        let plainFallback = '';
        let plainFallbackBackend = '';

        const tier1Promise = fetchWordLevelTier1(title, artist, duration).catch(() => null);
        const lrcPromise = fetchLrcLib(title, artist).catch(() => null);
        const tier1 = await tier1Promise;

        if (tier1 && Array.isArray(tier1.lines) && tier1.lines.length >= 3) {
          rawLyrics = wordLinesToLrc(tier1.lines);
          successfulBackend = tier1.provider;
        }

        if (!rawLyrics) {
          const [tier2, lrcLib] = await Promise.all([
            fetchWordLevelTier2(title, artist, duration).catch(() => null),
            lrcPromise
          ]);

          if (lrcLib && lrcLib.instrumental && !tier2) {
            return sendInstrumental();
          }

          if (tier2 && Array.isArray(tier2.lines) && tier2.lines.length >= 3) {
            rawLyrics = wordLinesToLrc(tier2.lines);
            successfulBackend = tier2.provider;
          } else {
            const lrcText = typeof lrcLib === 'string' ? lrcLib : (lrcLib?.syncedLyrics || lrcLib?.plainLyrics || '');
            if (lrcText && /\[\d{2}:\d{2}/.test(lrcText)) {
              rawLyrics = lrcText;
              successfulBackend = 'lrclib';
            } else if (lrcText) {
              plainFallback = lrcText;
              plainFallbackBackend = 'lrclib';
            }
          }
        }

        if (!rawLyrics) {
          const mm = await fetchMusixmatchLyrics(title, artist);
          if (mm?.syncedLyrics && /\[\d{2}:\d{2}/.test(mm.syncedLyrics)) {
            rawLyrics = mm.syncedLyrics;
            successfulBackend = 'musixmatch';
          } else if (mm?.plainLyrics && !plainFallback) {
            plainFallback = mm.plainLyrics;
            plainFallbackBackend = 'musixmatch';
          }
        }

        if (!rawLyrics) {
          const kg = await fetchKugouLyrics(title, artist, duration);
          if (kg?.syncedLyrics && /\[\d{2}:\d{2}/.test(kg.syncedLyrics)) {
            rawLyrics = kg.syncedLyrics;
            successfulBackend = 'kugou';
          } else if (kg?.plainLyrics && !plainFallback) {
            plainFallback = kg.plainLyrics;
            plainFallbackBackend = 'kugou';
          }
        }

        if (!rawLyrics) {
          const ne = await fetchNeteaseLyrics(title, artist, duration);
          if (ne?.syncedLyrics && /\[\d{2}:\d{2}/.test(ne.syncedLyrics)) {
            rawLyrics = ne.syncedLyrics;
            successfulBackend = 'netease';
          } else if (ne?.plainLyrics && !plainFallback) {
            plainFallback = ne.plainLyrics;
            plainFallbackBackend = 'netease';
          }
        }

        if (!rawLyrics) {
          const gn = await fetchGeniusLyrics(title, artist);
          if (gn) {
            rawLyrics = gn;
            successfulBackend = 'genius';
          }
        }

        if (!rawLyrics && plainFallback) {
          rawLyrics = plainFallback;
          successfulBackend = plainFallbackBackend || 'lrclib';
        }
      }

      if (hasBrokenLyricText(rawLyrics)) rawLyrics = '';

      if (rawLyrics && rawLyrics.trim().length > 0) {
        const normBackend = normalizeLyricsProvider(successfulBackend || '');
        if (normBackend) {
          try {
            await fs.promises.writeFile(fetchedLyricsPath, rawLyrics, 'utf-8');
            await fs.promises.writeFile(providerMetaPath, normBackend, 'utf-8');
          } catch (e) {}
        }
        if (lyricsCache.get(cacheKey) === inFlightEntry) {
          lyricsCache.set(cacheKey, { text: rawLyrics, isCustom: false, provider: normBackend });
        }
        return sendLyrics(rawLyrics, false, normBackend);
      }

      if (lyricsCache.get(cacheKey) === inFlightEntry) {
        lyricsCache.delete(cacheKey);
      }
      return sendLyrics('', false, '');
    } catch (err) {
      return sendLyrics('', false, '');
    }
  } finally {
    if (!outcome) {
      outcome = { success: true, lyrics: '', isCustom: false, provider: '', isExplicit: false };
      resolveLyrics(outcome);
    }
    if (lyricsCache.get(cacheKey) === inFlightEntry) {
      lyricsCache.delete(cacheKey);
    }
  }
}

async function handleSaveCustomLyrics(req, res, title, artist) {
  let body = '';
  req.on('data', chunk => { if (res.writableEnded) return; body += chunk; if (body.length > MAX_BODY_BYTES) { body = ''; req.removeAllListeners('data'); req.removeAllListeners('end'); res.writeHead(413, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'payload too large' })); req.resume(); } });
  req.on('end', async () => {
    try {
      const { lyrics, provider } = JSON.parse(body);
      if (typeof lyrics !== 'string') {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: 'No lyrics provided' }));
      }

      const customPath = getCustomLyricsPath(title, artist);
      const customProvPath = `${customPath}.provider`;
      await fs.promises.writeFile(customPath, lyrics, 'utf-8');

      if (!lyrics.trim()) {
        if (fs.existsSync(customProvPath)) {
          await fs.promises.unlink(customProvPath).catch(() => {});
        }
      } else {
        let resolvedProvider = normalizeLyricsProvider(provider || '');
        if (!resolvedProvider && fs.existsSync(customProvPath)) {
          try {
            resolvedProvider = normalizeLyricsProvider(await fs.promises.readFile(customProvPath, 'utf-8'));
          } catch (_) {}
        }
        if (!resolvedProvider) {
          const fetchedProbe = [
            `${getFetchedLyricsPath(title, artist, 'auto')}.provider`,
            `${getFetchedLyricsPath(title, artist, 'lrclib')}.provider`,
            `${getFetchedLyricsPath(title, artist, 'genius')}.provider`
          ];
          for (const probe of fetchedProbe) {
            if (fs.existsSync(probe)) {
              try {
                resolvedProvider = normalizeLyricsProvider(await fs.promises.readFile(probe, 'utf-8'));
                if (resolvedProvider) break;
              } catch (_) {}
            }
          }
        }
        await fs.promises.writeFile(customProvPath, resolvedProvider || 'local', 'utf-8').catch(() => {});
      }

      lyricsCache.clear();

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true }));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: e.message }));
    }
  });
}

async function handleSaveFetchedLyrics(req, res) {
  let body = '';
  req.on('data', chunk => {
    if (res.writableEnded) return;
    body += chunk;
    if (body.length > MAX_BODY_BYTES) {
      body = '';
      req.removeAllListeners('data');
      req.removeAllListeners('end');
      res.writeHead(413, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'payload too large' }));
      req.resume();
    }
  });
  req.on('end', async () => {
    try {
      const { title, artist, lyrics, source } = JSON.parse(body);
      if (!title || typeof lyrics !== 'string') {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: 'Invalid parameters' }));
      }
      const normSource = normalizeLyricsProvider(source || 'lrclib') || 'lrclib';
      const fetchedPath = getFetchedLyricsPath(title, artist, normSource);
      await fs.promises.writeFile(fetchedPath, lyrics, 'utf-8');
      await fs.promises.writeFile(`${fetchedPath}.provider`, normSource, 'utf-8').catch(() => {});
      const cacheKey = `${artist || ''}:${title || ''}:${normSource}`.toLowerCase();
      lyricsCache.set(cacheKey, { text: lyrics, isCustom: false, provider: normSource });
      const autoKey = `${artist || ''}:${title || ''}:auto`.toLowerCase();
      lyricsCache.set(autoKey, { text: lyrics, isCustom: false, provider: normSource });

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true }));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: e.message }));
    }
  });
}

async function handleClearLyricsCache(req, res, title, artist, source = 'auto') {
  try {
    const normSource = source || 'auto';
    const cacheKey = `${artist || ''}:${title || ''}:${normSource}`.toLowerCase();
    lyricsCache.delete(cacheKey);
    for (const k of lyricsCache.keys()) {
      if (k.startsWith(`${artist || ''}:${title || ''}:`.toLowerCase())) {
        lyricsCache.delete(k);
      }
    }
    const pathsToClear = [
      getFetchedLyricsPath(title, artist, normSource),
      getFetchedLyricsPath(title, artist, 'lrclib'),
      getFetchedLyricsPath(title, artist, 'genius')
    ];
    for (const p of pathsToClear) {
      if (fs.existsSync(p)) {
        try { await fs.promises.unlink(p); } catch (_) {}
      }
      if (fs.existsSync(`${p}.provider`)) {
        try { await fs.promises.unlink(`${p}.provider`); } catch (_) {}
      }
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true }));
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: false, error: e.message }));
  }
}

async function handleLyricsCandidates(req, res, query) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', 'application/json');

  const title = query.title || '';
  const artist = query.artist || '';
  const cleanTitle = query.cleanTitle || title;
  const cleanArtist = query.cleanArtist || artist;
  const duration = parseFloat(query.duration) || 0;

  const candidates = [];
  const seenCandidateKeys = new Set();

  const addCandidate = (cand) => {
    if (!cand) return;
    const text = cand.syncedLyrics || cand.plainLyrics || '';
    if (!text || !text.trim()) return;
    const key = (cand.id ? String(cand.id) : '') + ':' + text.slice(0, 100);
    if (seenCandidateKeys.has(key)) return;
    seenCandidateKeys.add(key);
    candidates.push(cand);
  };

  const tasks = [];

  
  const lrclibQueries = [
    `track_name=${encodeURIComponent(cleanTitle)}&artist_name=${encodeURIComponent(cleanArtist)}`,
    `q=${encodeURIComponent(`${cleanArtist} ${cleanTitle}`.trim())}`
  ];
  if (cleanTitle !== title || cleanArtist !== artist) {
    lrclibQueries.push(`track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(artist)}`);
    lrclibQueries.push(`q=${encodeURIComponent(`${artist} ${title}`.trim())}`);
  }

  for (const qStr of lrclibQueries) {
    tasks.push((async () => {
      try {
        const u = `https://lrclib.net/api/search?${qStr}`;
        const data = await httpGetJson(u, 5000, { 'User-Agent': 'devsize/2.0' });
        if (Array.isArray(data)) {
          for (const item of data) {
            if (item && !item.instrumental && (item.syncedLyrics || item.plainLyrics)) {
              addCandidate({
                id: item.id ? `lrclib_${item.id}` : null,
                provider: 'lrclib',
                providerKey: item.id ? `lrclib:${item.id}` : null,
                trackName: item.trackName || item.name || '',
                artistName: item.artistName || '',
                duration: item.duration || 0,
                syncedLyrics: item.syncedLyrics || '',
                plainLyrics: item.plainLyrics || '',
                instrumental: !!item.instrumental
              });
            }
          }
        }
      } catch (_) {}
    })());
  }

  
  tasks.push((async () => {
    try {
      const u = `https://lrclib.net/api/get?track_name=${encodeURIComponent(cleanTitle)}&artist_name=${encodeURIComponent(cleanArtist)}`;
      const item = await httpGetJson(u, 4000, { 'User-Agent': 'devsize/2.0' });
      if (item && !item.instrumental && (item.syncedLyrics || item.plainLyrics)) {
        addCandidate({
          id: item.id ? `lrclib_${item.id}` : null,
          provider: 'lrclib',
          providerKey: item.id ? `lrclib:${item.id}` : null,
          trackName: item.trackName || item.name || '',
          artistName: item.artistName || '',
          duration: item.duration || 0,
          syncedLyrics: item.syncedLyrics || '',
          plainLyrics: item.plainLyrics || '',
          instrumental: !!item.instrumental
        });
      }
    } catch (_) {}
  })());

  
  tasks.push((async () => {
    try {
      const gCands = await fetchGeniusCandidates(title, artist, duration);
      if (Array.isArray(gCands)) {
        for (const gc of gCands) {
          addCandidate(gc);
        }
      }
      if ((!gCands || !gCands.length) && (cleanTitle !== title || cleanArtist !== artist)) {
        const altCands = await fetchGeniusCandidates(cleanTitle, cleanArtist, duration);
        if (Array.isArray(altCands)) {
          for (const ac of altCands) {
            addCandidate(ac);
          }
        }
      }
    } catch (_) {}
  })());

  tasks.push((async () => {
    try {
      const wordRes = await fetchWordLevelLyrics(cleanTitle, cleanArtist, duration);
      if (wordRes && Array.isArray(wordRes.lines) && wordRes.lines.length >= 3) {
        const enhanced = wordLinesToLrc(wordRes.lines);
        if (enhanced) {
          const prov = normalizeLyricsProvider(wordRes.provider) || 'lyricsplus';
          addCandidate({
            id: `${prov}_${lyricsKey(cleanTitle, cleanArtist)}`,
            provider: prov,
            providerKey: `${prov}:${lyricsKey(cleanTitle, cleanArtist)}`,
            trackName: cleanTitle,
            artistName: cleanArtist,
            duration: duration,
            syncedLyrics: enhanced,
            plainLyrics: '',
            instrumental: false
          });
        }
      }
    } catch (_) {}
  })());

  tasks.push((async () => {
    try {
      const mm = await fetchMusixmatchLyrics(cleanTitle, cleanArtist);
      if (mm && (mm.syncedLyrics || mm.plainLyrics)) {
        addCandidate({
          id: `musixmatch_${lyricsKey(cleanTitle, cleanArtist)}`,
          provider: 'musixmatch',
          providerKey: `musixmatch:${lyricsKey(cleanTitle, cleanArtist)}`,
          trackName: cleanTitle,
          artistName: cleanArtist,
          duration: duration,
          syncedLyrics: mm.syncedLyrics || '',
          plainLyrics: mm.plainLyrics || '',
          instrumental: false
        });
      }
    } catch (_) {}
  })());

  await Promise.allSettled(tasks);

  res.writeHead(200);
  return res.end(JSON.stringify({ success: true, candidates }));
}

const SPOTIFY_PATHFINDER_URL = 'https://api-partner.spotify.com/pathfinder/v1/query';
const SPOTIFY_FETCH_PLAYLIST_HASH = '8964e8eafb21aa992a7d951d256d83285c04be2105d209262901de70cb97584a';

function pathfinderRequest(accessToken, variables) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify({
      variables,
      operationName: 'fetchPlaylist',
      extensions: { persistedQuery: { version: 1, sha256Hash: SPOTIFY_FETCH_PLAYLIST_HASH } }
    });
    const req = https.request(SPOTIFY_PATHFINDER_URL, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'Accept': 'text/html,application/json',
        'Accept-Language': 'en-US,en;q=0.9',
        'Referer': 'https://open.spotify.com/',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      },
      timeout: 15000
    }, (r) => {
      if (r.statusCode !== 200) {
        try { logger.log('error', `api-partner.spotify.com status ${r.statusCode}`); } catch (_) {}
      }
      let b = '';
      r.on('data', c => b += c);
      r.on('end', () => {
        if (r.statusCode !== 200) return reject(new Error(`Pathfinder status ${r.statusCode}`));
        try { resolve(JSON.parse(b)); } catch (e) { reject(new Error('Invalid pathfinder response')); }
      });
    });
    req.on('error', (err) => {
      try { logger.log('error', `api-partner.spotify.com error: ${err.message}`); } catch (_) {}
      reject(err);
    });
    req.on('timeout', () => {
      req.destroy();
      try { logger.log('error', 'api-partner.spotify.com timeout'); } catch (_) {}
      reject(new Error('Pathfinder request timed out'));
    });
    req.write(payload);
    req.end();
  });
}

async function fetchFullSpotifyPlaylist(playlistId, accessToken) {
  const uri = `spotify:playlist:${playlistId}`;
  const first = await pathfinderRequest(accessToken, { uri, offset: 0, limit: 100, enableWatchFeedEntrypoint: true });
  const content = first?.data?.playlistV2?.content;
  if (!content || !Array.isArray(content.items)) return null;
  const total = content.totalCount || content.items.length;
  const items = content.items.slice();
  let offset = items.length;
  let guard = 0;
  while (offset < total && guard++ < 100) {
    const page = await pathfinderRequest(accessToken, { uri, offset, limit: 100, enableWatchFeedEntrypoint: true });
    const pageItems = page?.data?.playlistV2?.content?.items;
    if (!Array.isArray(pageItems) || pageItems.length === 0) throw new Error('Incomplete Pathfinder playlist');
    items.push(...pageItems);
    offset += pageItems.length;
  }
  if (offset < total) throw new Error('Incomplete Pathfinder playlist');
  const tracks = items.map(it => {
    const t = it?.itemV2?.data || it?.item?.data || {};
    const artists = (t.albumOfTrack?.artists?.items || []).map(a => a.profile?.name).filter(Boolean);
    const durationMs = t.trackDuration?.totalMilliseconds || t.duration?.totalMilliseconds || t.duration_ms;
    const duration = typeof durationMs === 'number' ? Math.round(durationMs / 1000) : 0;
    const sources = t.albumOfTrack?.coverArt?.sources || [];
    const cover = sources.length ? sources[sources.length - 1].url : '';
    return {
      title: (t.name || '').trim(),
      artist: artists.join(', '),
      duration,
      cover,
      thumbnail: cover,
      isUnavailable: Boolean(t.playability?.playable === false || t.isPlayable === false || t.is_playable === false)
    };
  }).filter(t => t.title);
  return { tracks, total };
}

async function trySpotifyWebApi(playlistId) {
  loadSpotifyAuth();
  if (!spotifyAuth.token && !spotifyAuth.refreshToken) return null;
  try {
    const resp = await spotifyGetWithRetry(`https://api.spotify.com/v1/playlists/${encodeURIComponent(playlistId)}`);
    if (resp.status >= 200 && resp.status < 300) {
      const d = JSON.parse(resp.body);
      const name = d.name || 'Spotify Playlist';
      const cover = (d.images && Array.isArray(d.images) && d.images[0] && d.images[0].url) ? d.images[0].url : '';
      const playlistItems = d.items || d.tracks;
      if (!Array.isArray(playlistItems?.items)) return null;
      let items = playlistItems.items.slice();
      let nextUrl = playlistItems?.next;
      let guard = 0;
      while (nextUrl && guard++ < 100) {
        const nextResp = await spotifyGetWithRetry(nextUrl);
        if (nextResp.status < 200 || nextResp.status >= 300) return null;
        const nextData = JSON.parse(nextResp.body);
        if (!Array.isArray(nextData.items) || !nextData.items.length) return null;
        items.push(...nextData.items);
        nextUrl = nextData.next;
      }
      if (nextUrl || (Number.isInteger(playlistItems.total) && items.length < playlistItems.total)) return null;
      const tracks = items.map(it => {
        const t = it?.item || it?.track || it || {};
        const imgs = t.album?.images || [];
        const cover = imgs.length ? imgs[0].url : '';
        return {
          title: t.name || '',
          artist: Array.isArray(t.artists) ? t.artists.map(a => a.name).join(', ') : '',
          duration: t.duration_ms ? Math.round(t.duration_ms / 1000) : undefined,
          cover,
          thumbnail: cover,
          isUnavailable: Boolean(t.playability?.playable === false || t.isPlayable === false || t.is_playable === false)
        };
      }).filter(t => t.title);
      return { success: true, name, cover, tracks, total: tracks.length };
    }
  } catch (e) {}
  return null;
}

function fetchSpotifyEmbed(playlistId, ua) {
  return new Promise((resolve, reject) => {
    const embedUrl = `https://open.spotify.com/embed/playlist/${playlistId}`;
    const req = https.get(embedUrl, {
      headers: {
        'User-Agent': ua,
        'Accept-Language': 'en-US,en;q=0.9',
        'Accept': 'text/html,application/json',
        'Referer': 'https://open.spotify.com/'
      },
      timeout: 10000
    }, (res) => {
      if (res.statusCode !== 200) {
        try { logger.log('error', `open.spotify.com status ${res.statusCode}`); } catch (_) {}
      }
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', (err) => {
      try { logger.log('error', `open.spotify.com error: ${err.message}`); } catch (_) {}
      reject(err);
    });
    req.on('timeout', () => {
      req.destroy();
      try { logger.log('error', 'open.spotify.com timeout'); } catch (_) {}
      reject(new Error('timeout'));
    });
  });
}

const BRAND_ICON_COLORS = {
  spotify: '1ED760',
  youtubemusic: 'FF0000',
  youtube: 'FF0000',
  soundcloud: 'FF5500',
  applemusic: 'FA243C',
  deezer: 'A238FF',
  yandexmusic: 'FFCC00',
  tiktok: 'FFFFFF',
  vk: '0077FF',
  json: '7E7A8A'
};

async function handleBrandIcon(req, res, brandName) {
  const brand = String(brandName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!brand) {
    res.writeHead(400); return res.end();
  }
  const color = BRAND_ICON_COLORS[brand] || '';
  const cachedFile = path.join(THUMBNAILS_DIR, `brand_${brand}.svg`);
  if (fs.existsSync(cachedFile)) {
    res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=604800' });
    return fs.createReadStream(cachedFile).pipe(res);
  }
  try {
    const cdnUrl = color ? `https://cdn.simpleicons.org/${brand}/${color}` : `https://cdn.simpleicons.org/${brand}`;
    const resp = await fetch(cdnUrl, { signal: AbortSignal.timeout(6000) });
    if (resp.ok) {
      const svgText = await resp.text();
      if (svgText && svgText.includes('<svg')) {
        await fs.promises.writeFile(cachedFile, svgText, 'utf8');
        res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=604800' });
        return res.end(svgText);
      }
    }
  } catch (_) {}
  res.writeHead(302, { Location: `https://cdn.simpleicons.org/${brand}${color ? '/' + color : ''}` });
  res.end();
}

async function handleSpotifyImport(req, res, inputUrl) {
  const m = (inputUrl || '').match(/^(?:(?:https:\/\/)?open\.spotify\.com\/(?:embed\/)?playlist\/|spotify:playlist:)([a-zA-Z0-9]{22})(?:[/?#]|$)/);
  if (!m) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: false, code: 'spotify_error', error: 'Invalid Spotify playlist URL' }));
  }
  const playlistId = m[1];
  const apiResult = await trySpotifyWebApi(playlistId);
  if (apiResult && apiResult.tracks.length) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(apiResult));
  }
  const primaryUa = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
  const retryUa = 'Mozilla/5.0 (X11; Linux x86_64; rv:125.0) Gecko/20100101 Firefox/125.0';

  let embedRes;
  try {
    embedRes = await fetchSpotifyEmbed(playlistId, primaryUa);
    if (embedRes.status === 403 || embedRes.status === 429) {
      await new Promise(r => setTimeout(r, 800));
      embedRes = await fetchSpotifyEmbed(playlistId, retryUa);
    }
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: false, code: 'spotify_error', error: 'Network error connecting to Spotify' }));
  }

  if (embedRes.status === 404) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: false, code: 'spotify_not_found', error: 'Playlist not found' }));
  }
  if (embedRes.status === 403) {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: false, code: 'spotify_forbidden', error: 'Spotify refused request (403)' }));
  }
  if (embedRes.status === 429) {
    res.writeHead(429, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: false, code: 'spotify_rate_limited', error: 'Spotify rate limited (429)' }));
  }
  if (embedRes.status !== 200) {
    res.writeHead(embedRes.status || 500, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: false, code: 'spotify_error', error: `Spotify returned status ${embedRes.status}` }));
  }

  try {
    const body = embedRes.body;
    const nextDataMatch = body.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (!nextDataMatch) {
      const isPriv = /private/i.test(body);
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, code: isPriv ? 'spotify_forbidden' : 'spotify_error', error: isPriv ? 'Private playlist' : 'Could not parse playlist' }));
    }

    const data = JSON.parse(nextDataMatch[1]);
    const pageProps = data?.props?.pageProps;
    if (pageProps?.status === 404) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, code: 'spotify_not_found', error: 'Playlist not found' }));
    }

    const entity = pageProps?.state?.data?.entity;
    const name = entity?.name || pageProps?.title || 'Spotify Playlist';
    const ogMatch = body.match(/<meta\s+(?:property|name)=["'](?:og:image|twitter:image)["']\s+content=["']([^"']+)["']/i);
    let cover = (entity?.images && Array.isArray(entity.images) && entity.images[0]?.url) ||
                (entity?.coverArt?.sources && Array.isArray(entity.coverArt.sources) && entity.coverArt.sources[0]?.url) ||
                entity?.image ||
                pageProps?.metadata?.image ||
                (ogMatch ? ogMatch[1] : '') ||
                '';

    let tracks = [];
    let limited = false;
    const accessToken = pageProps?.state?.settings?.session?.accessToken;
    let total = 0;
    if (accessToken) {
      try {
        const full = await fetchFullSpotifyPlaylist(playlistId, accessToken);
        if (full && full.tracks && full.tracks.length) {
          tracks = full.tracks;
          total = full.total || full.tracks.length;
        } else {
          limited = true;
          try { logger.log('warn', 'Spotify pathfinder non-200 or empty, falling back to embed trackList'); } catch (_) {}
        }
      } catch (e) {
        limited = true;
        try { logger.log('warn', `Spotify pathfinder error: ${e.message}, falling back to embed trackList`); } catch (_) {}
      }
    } else {
      limited = true;
    }

    if (!tracks.length) {
      if (Array.isArray(entity?.trackList) && entity.trackList.length > 0) {
        tracks = entity.trackList.slice(0, 100).map(t => {
          const duration = typeof t.duration === 'number' ? Math.round(t.duration / 1000) : (typeof t.duration_ms === 'number' ? Math.round(t.duration_ms / 1000) : 0);
          const trackCover = t.image || t.coverArt?.sources?.[0]?.url || '';
          return {
            title: (t.title || t.name || '').trim(),
            artist: (t.subtitle || t.artist || '').trim(),
            duration,
            thumbnail: trackCover,
            cover: trackCover,
            isUnavailable: Boolean(t.playability?.playable === false || t.isPlayable === false || t.is_playable === false)
          };
        }).filter(t => t.title);
      }
      if (!tracks.length) {
        const seen = new Set();
        function walk(node) {
          if (!node || typeof node !== 'object') return;
          if (Array.isArray(node)) { for (const item of node) walk(item); return; }
          const uri = typeof node.uri === 'string' ? node.uri : '';
          const title = node.title || node.name;
          const subtitle = node.subtitle || node.artist || (Array.isArray(node.artists) ? node.artists.map(a => typeof a === 'string' ? a : (a.name || a.profile?.name)).filter(Boolean).join(', ') : (node.albumOfTrack?.artists?.items || []).map(a => a.profile?.name).filter(Boolean).join(', '));
          const duration = node.duration?.totalMilliseconds || node.trackDuration?.totalMilliseconds || node.duration_ms || (typeof node.duration === 'number' ? node.duration : 0);
          if (title && typeof title === 'string' && (subtitle || uri.startsWith('spotify:track:')) && (uri.startsWith('spotify:track:') || node.entityType === 'track' || duration)) {
            const key = `${title}__${subtitle || ''}`;
            if (!seen.has(key)) {
              seen.add(key);
              const durSec = typeof duration === 'number' ? (duration > 1000 ? Math.round(duration / 1000) : Math.round(duration)) : 0;
              const trackCover = node.image || node.coverArt?.sources?.[0]?.url || '';
              tracks.push({ title: title.trim(), artist: typeof subtitle === 'string' ? subtitle.trim() : '', duration: durSec, thumbnail: trackCover, cover: trackCover });
            }
            return;
          }
          for (const k of Object.keys(node)) walk(node[k]);
        }
        walk(data);
        tracks = tracks.slice(0, 100);
      }
    }

    if (!total) {
      total = entity?.totalCount || (Array.isArray(entity?.trackList) ? entity.trackList.length : 0) || tracks.length;
    }

    if (!tracks.length) {
      const isPriv = /private/i.test(body) || /private/i.test(JSON.stringify(pageProps || {}));
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, code: isPriv ? 'spotify_forbidden' : 'spotify_error', error: isPriv ? 'Private playlist' : 'Could not read tracks' }));
    }

    if (limited && (!Array.isArray(entity?.trackList) || !Number.isInteger(entity.totalCount) || entity.totalCount > entity.trackList.length || entity.trackList.length > 100)) {
      res.writeHead(409, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, code: 'spotify_incomplete', error: 'Spotify exposed only part of this playlist. Connect your account or use Export files.' }));
    }
    const hasMore = false;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, name, cover, tracks, hasMore, total, limited }));
  } catch (err) {
    try { logger.log('error', `Spotify import failed: ${err.message}`); } catch (_) {}
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: false, code: 'spotify_error', error: 'Internal server error' }));
  }
}

function fetchHtmlWithRedirects(targetUrl, maxRedirects = 5, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    let redirects = 0;
    function fetchUrl(currentUrl) {
      let parsed;
      try { parsed = new URL(currentUrl); } catch (e) { return reject(e); }
      const client = parsed.protocol === 'http:' ? http : https;
      const req = client.get(currentUrl, {
        agent: parsed.protocol === 'https:' ? keepAliveHttpsAgentV4 : keepAliveHttpAgent,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9'
        },
        timeout: timeoutMs
      }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          if (++redirects > maxRedirects) {
            return reject(new Error('Too many redirects'));
          }
          const nextUrl = new URL(res.headers.location, currentUrl).toString();
          return fetchUrl(nextUrl);
        }
        let body = '';
        res.on('data', c => body += c);
        res.on('end', () => resolve({ statusCode: res.statusCode, headers: res.headers, body }));
      });
      req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
      req.on('error', reject);
    }
    fetchUrl(targetUrl);
  });
}

async function handleAppleImport(req, res, inputUrl) {
  const albumMatch = (inputUrl || '').match(/music\.apple\.com\/(?:[a-z]{2}\/)?album\/(?:[^/]+\/)?(\d+)/i);
  if (albumMatch) {
    try {
      const data = await fetchItunesJson(`https://itunes.apple.com/lookup?id=${albumMatch[1]}&entity=song`);
      const results = (data && Array.isArray(data.results)) ? data.results : [];
      const albumItem = results.find(r => r && r.wrapperType === 'collection');
      if (albumItem) {
        const tracks = results
          .filter(r => r && r.wrapperType === 'track')
          .map(item => {
            const artUrl = (item.artworkUrl100 || albumItem.artworkUrl100 || '').replace('100x100', '600x600');
            return {
              title: item.trackName || '',
              artist: item.artistName || albumItem.artistName || '',
              duration: item.trackTimeMillis ? Math.round(item.trackTimeMillis / 1000) : 0,
              thumbnail: artUrl,
              cover: artUrl
            };
          });
        if (tracks.length > 0) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({
            success: true,
            name: albumItem.collectionName || 'Album',
            cover: (albumItem.artworkUrl100 || '').replace('100x100', '600x600'),
            tracks
          }));
        }
      }
    } catch (_) {}
  }

  const m = (inputUrl || '').match(/music\.apple\.com\/.*?(pl\.(?:u-)?[a-zA-Z0-9_-]+)/i);
  if (!m) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: false, error: 'Invalid Apple Music playlist URL' }));
  }

  try {
    const fetched = await fetchHtmlWithRedirects(inputUrl, 5, 15000);
    const { statusCode, body } = fetched;

    if (statusCode === 404) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: 'not_found', status: 404 }));
    }
    if (statusCode === 429) {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: 'rate_limit', status: 429 }));
    }
    if (statusCode === 401 || statusCode === 403) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: 'private', status: 403 }));
    }

    let parsedData = null;
    const serverDataMatch = body.match(/<script\s+type=["']application\/json["']\s+id=["']serialized-server-data["'][^>]*>([\s\S]*?)<\/script>/i);
    if (serverDataMatch) {
      try { parsedData = JSON.parse(serverDataMatch[1]); } catch (e) {}
    }
    if (!parsedData) {
      const ldMatch = body.match(/<script\s+id=["']schema:music-playlist["']\s+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i);
      if (ldMatch) {
        try { parsedData = JSON.parse(ldMatch[1]); } catch (e) {}
      }
    }

    if (!parsedData) {
      const isPriv = /private|sign\s*in|login/i.test(body);
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: isPriv ? 'private' : 'restricted', status: 403 }));
    }

    const tracks = [];
    const seen = new Set();
    let plTitle = '';
    let plCover = '';
    let totalCount = 0;

    function walk(node) {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        for (const item of node) walk(item);
        return;
      }

      if (!plTitle) {
        if (node.contentDescriptor?.kind === 'playlist' || node.type === 'playlists' || node.type === 'playlist') {
          plTitle = node.title || node.name || node.attributes?.name || '';
          if (node.artwork?.dictionary?.url) plCover = node.artwork.dictionary.url;
          else if (node.artwork?.url) plCover = node.artwork.url;
        } else if (node['@type'] === 'MusicPlaylist') {
          plTitle = node.name || '';
        }
      }

      if (!totalCount && typeof node.trackCount === 'number') {
        totalCount = node.trackCount;
      }

      const title = (typeof node.title === 'string' ? node.title : (typeof node.name === 'string' && (node['@type'] === 'MusicRecording' || node.type === 'songs') ? node.name : '')).trim();
      const artist = (typeof node.artistName === 'string' ? node.artistName : (typeof node.artist === 'string' ? node.artist : (typeof node.byArtist?.name === 'string' ? node.byArtist.name : ''))).trim();
      const durRaw = node.durationInMillis || node.duration || node.duration_ms;
      let duration;
      if (typeof durRaw === 'number') {
        duration = durRaw > 1000 ? Math.round(durRaw / 1000) : Math.round(durRaw);
      } else if (typeof durRaw === 'string' && durRaw.startsWith('PT')) {
        const mDur = durRaw.match(/PT(?:(\d+)M)?(?:(\d+)S)?/);
        if (mDur) duration = (parseInt(mDur[1] || '0', 10) * 60) + parseInt(mDur[2] || '0', 10);
      }

      if (title && artist && (node.contentDescriptor?.kind === 'song' || node.contentDescriptor?.kind === 'music-video' || node.type === 'songs' || node.type === 'song' || node.type === 'library-songs' || node['@type'] === 'MusicRecording' || duration || node.audioTraits)) {
        const key = `${title.toLowerCase()}___${artist.toLowerCase()}`;
        if (!seen.has(key)) {
          seen.add(key);
          let artUrl = node.artwork?.dictionary?.url || node.artwork?.url || '';
          if (artUrl) artUrl = artUrl.replace('{w}x{h}bb.{f}', '600x600bb.jpg').replace('{w}x{h}', '600x600');
          tracks.push({ title, artist, duration, thumbnail: artUrl, cover: artUrl });
        }
        return;
      }

      for (const k of Object.keys(node)) {
        walk(node[k]);
      }
    }

    walk(parsedData);

    if (!plTitle) {
      const ogMatch = body.match(/<meta\s+property=["']og:title["']\s+content=["']([^"']*)["']/i);
      if (ogMatch) {
        plTitle = ogMatch[1].replace(/\s*on Apple Music\s*$/i, '').trim();
      } else {
        const titleMatch = body.match(/<title>([^<]*)<\/title>/i);
        if (titleMatch) {
          plTitle = titleMatch[1].replace(/\s*-\s*Playlist\s*-\s*Apple Music\s*$/i, '').replace(/^[^\w\s]+/, '').trim();
        }
      }
    }

    if (plCover && typeof plCover === 'string' && plCover.includes('{w}x{h}bb.{f}')) {
      plCover = plCover.replace('{w}x{h}bb.{f}', '600x600bb.jpg');
    }

    if (!tracks.length) {
      const isPriv = /private|sign\s*in|login/i.test(body) || !tracks.length;
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: isPriv ? 'private' : 'restricted', status: 403 }));
    }

    const total = totalCount || tracks.length;
    const hasMore = total > tracks.length;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true, name: plTitle || 'Apple Music Playlist', cover: plCover, tracks, hasMore, total }));
  } catch (err) {
    try { logger.error('Apple import failed: ' + inputUrl, err); } catch (_) {}
    const isNet = err.message === 'timeout' || /fetch|network|dns|econnrefused|etimedout/i.test(err.message || '');
    res.writeHead(isNet ? 504 : 500, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: false, error: isNet ? 'network' : 'unknown', status: isNet ? 504 : 500 }));
  }
}

const YANDEX_API = 'https://api.music.yandex.net';
const YANDEX_HEADERS = {
  'User-Agent': 'Yandex-Music-API',
  'X-Yandex-Music-Client': 'YandexMusicAndroid/24023231',
  'Accept': 'application/json'
};

function parseYandexLink(input) {
  const text = String(input || '').trim();
  let m = text.match(/users\/([^/?#]+)\/playlists\/(\d+)/i);
  if (m) return { type: 'playlist', path: `/users/${m[1]}/playlists/${m[2]}` };
  m = text.match(/playlists\/((?:lk\.)?[a-f0-9-]{8,})/i);
  if (m) return { type: 'playlist', path: `/playlist/${m[1]}` };
  m = text.match(/album\/(\d+)\/track\/(\d+)/i);
  if (m) return { type: 'track', ids: [`${m[2]}:${m[1]}`] };
  m = text.match(/track\/(\d+)/i);
  if (m) return { type: 'track', ids: [m[1]] };
  m = text.match(/album\/(\d+)/i);
  if (m) return { type: 'album', id: m[1] };
  return null;
}

async function yandexRequest(apiPath, options = {}) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(YANDEX_API + apiPath, {
        method: options.method || 'GET',
        headers: Object.assign({}, YANDEX_HEADERS, options.headers || {}),
        body: options.body,
        signal: AbortSignal.timeout(15000)
      });
      if (response.status >= 500 && attempt === 0) {
        await new Promise(r => setTimeout(r, 400));
        continue;
      }
      return response;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('network');
}

async function fetchYandexTracksByIds(ids) {
  const found = new Map();
  for (let i = 0; i < ids.length; i += 100) {
    const body = new URLSearchParams({ 'track-ids': ids.slice(i, i + 100).join(',') });
    const response = await yandexRequest('/tracks', {
      method: 'POST',
      body,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
    });
    if (!response.ok) continue;
    const data = await response.json().catch(() => null);
    const list = data && Array.isArray(data.result) ? data.result : [];
    for (const t of list) {
      if (t && t.id != null) found.set(String(t.id), t);
    }
  }
  return found;
}

function yandexCoverUrl(uri, size = '400x400') {
  if (!uri || typeof uri !== 'string') return '';
  const value = uri.replace('%%', size);
  return /^https?:\/\//i.test(value) ? value : 'https://' + value;
}

function normalizeYandexTrack(t, fallbackAlbum = '') {
  if (!t || !t.title) return null;
  let title = String(t.title).trim();
  const version = typeof t.version === 'string' ? t.version.trim() : '';
  if (version && !title.toLowerCase().includes(version.toLowerCase())) title += ` (${version})`;
  const names = Array.isArray(t.artists) ? t.artists.map(a => a && a.name).filter(Boolean) : [];
  const artist = names.join(', ') || (typeof t.artist === 'string' ? t.artist : '');
  const album = Array.isArray(t.albums) && t.albums[0] ? t.albums[0] : null;
  const cover = yandexCoverUrl(t.ogImage || t.coverUri || (album && album.coverUri) || (typeof t.cover === 'string' ? t.cover : '')) || t.thumbnail || t.image || '';
  const duration = t.durationMs ? Math.round(t.durationMs / 1000) : (t.duration ? Math.round(t.duration) : 0);
  return { title, artist, album: (album && album.title) || fallbackAlbum, duration, cover, thumbnail: cover, image: cover };
}

async function handleYandexImport(req, res, inputUrl) {
  const send = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(body));
  };
  const fail = (status) => {
    if (status === 401 || status === 403) return send(403, { success: false, error: 'private', status: 403 });
    if (status === 404) return send(404, { success: false, error: 'not found', status: 404 });
    if (status === 429) return send(429, { success: false, error: 'too many requests', status: 429 });
    return send(status || 502, { success: false, error: 'Failed to fetch from Yandex Music', status: status || 502 });
  };

  const link = parseYandexLink(inputUrl);
  if (!link) return send(400, { success: false, error: 'unsupported link', status: 400 });

  try {
    let name = 'Yandex Music Playlist';
    let cover = '';
    let rawTracks = [];

    if (link.type === 'playlist') {
      const response = await yandexRequest(link.path);
      if (!response.ok) return fail(response.status);
      const data = await response.json();
      const r = data && data.result ? data.result : (data || {});
      name = r.title || r.name || name;
      cover = yandexCoverUrl(r.ogImage || r.coverUrl || (r.cover && r.cover.uri) || (typeof r.cover === 'string' ? r.cover : ''));
      const items = Array.isArray(r.tracks) ? r.tracks : [];
      const resolved = new Array(items.length).fill(null);
      const missing = [];
      items.forEach((item, idx) => {
        const t = item && item.track ? item.track : (item && item.title ? item : null);
        if (t && t.title) resolved[idx] = t;
        else if (item && item.id != null) missing.push({ idx, id: String(item.id), key: item.albumId != null ? `${item.id}:${item.albumId}` : String(item.id) });
      });
      if (missing.length) {
        const found = await fetchYandexTracksByIds(missing.map(m => m.key));
        for (const m of missing) resolved[m.idx] = found.get(m.id) || null;
      }
      rawTracks = resolved;
    } else if (link.type === 'album') {
      const response = await yandexRequest(`/albums/${link.id}/with-tracks`);
      if (!response.ok) return fail(response.status);
      const data = await response.json();
      const r = data && data.result ? data.result : {};
      name = r.title || 'Yandex Music Album';
      cover = yandexCoverUrl(r.ogImage || r.coverUri);
      rawTracks = (Array.isArray(r.volumes) ? r.volumes : []).flat();
      rawTracks = rawTracks.map(t => (t && !t.albums ? Object.assign({}, t, { albums: [{ title: r.title, coverUri: r.coverUri }] }) : t));
    } else {
      const found = await fetchYandexTracksByIds(link.ids);
      rawTracks = Array.from(found.values());
      if (!rawTracks.length) return fail(404);
      const first = normalizeYandexTrack(rawTracks[0]);
      name = first ? first.title : 'Yandex Music Track';
      cover = first ? first.cover : '';
    }

    const tracks = rawTracks.map(t => normalizeYandexTrack(t)).filter(Boolean);
    if (!tracks.length) return fail(404);
    return send(200, { success: true, name, cover, tracks, total: rawTracks.length, skipped: rawTracks.length - tracks.length });
  } catch (err) {
    try { logger.error('Yandex import failed: ' + inputUrl, err); } catch (_) {}
    const isNet = err && (err.name === 'TimeoutError' || err.name === 'AbortError' || /fetch|network|dns|econnrefused|etimedout|timeout/i.test(err.message || ''));
    return send(isNet ? 504 : 500, { success: false, error: isNet ? 'network' : (err.message || 'unknown'), status: isNet ? 504 : 500 });
  }
}

function parseSmartArtistAndTitle(rawTitle, rawArtist) {
  let title = String(rawTitle || '').trim();
  let artist = String(rawArtist || '').replace(/\s*-\s*Topic$/i, '').replace(/\bVEVO$/i, '').trim();

  title = title
    .replace(/\s*[\(\[]\s*(?:official\s*(?:music\s*)?(?:video|audio|lyric\s*video|visualizer)|lyrics?\s*video|lyrics?|visualizer|hd|hq|4k|remastered\s*\d*|mv|clip\s*officiel|официальный\s*клип|премьера\s*клипа|премьера\s*трека)\s*[\)\]]/gi, '')
    .trim();

  const sepMatch = title.match(/^(.+?)\s+(?:[-–—]|\/\/)\s+(.+)$/);
  if (sepMatch) {
    const left = sepMatch[1].trim();
    const right = sepMatch[2].trim();
    const normLeft = left.toLowerCase();
    const normUploader = artist.toLowerCase();
    const isGenericChannel = !normUploader || /unknown|various|music|records|channel|archive|vibes|lyrics|topic|sound|audio|prod|beats|ost|ch\./i.test(normUploader);
    if (left.length >= 2 && left.length <= 60 && right.length >= 2) {
      if (isGenericChannel || normUploader === normLeft || normUploader.includes(normLeft) || !right.toLowerCase().includes(normUploader)) {
        artist = left;
        title = right;
      }
    }
  }

  return {
    title: title || 'untitled',
    artist: artist || 'unknown artist'
  };
}

async function fetchYoutubePlaylistDirect(listId, platform) {
  const result = { name: 'YouTube Playlist', cover: '', tracks: [] };
  try {
    const browseId = listId.startsWith('VL') ? listId : ('VL' + listId);
    let json = null;

    if (platform === 'ytmusic') {
      try {
        const ytmRes = await fetch('https://music.youtube.com/youtubei/v1/browse?prettyPrint=false', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Origin': 'https://music.youtube.com',
            'Referer': 'https://music.youtube.com/',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
          },
          body: JSON.stringify({
            context: {
              client: {
                clientName: 'WEB_REMIX',
                clientVersion: '1.20240101.01.00',
                hl: 'en',
                gl: 'US'
              }
            },
            browseId
          })
        });
        if (ytmRes.ok) {
          const ytmJson = await ytmRes.json();
          if (ytmJson && (ytmJson.contents || ytmJson.header)) {
            json = ytmJson;
          }
        }
      } catch (_) {}
    }

    if (!json) {
      const body = {
        context: {
          client: {
            clientName: 'WEB',
            clientVersion: '2.20250101.00.00',
            hl: 'en',
            gl: 'US'
          }
        },
        browseId
      };

      const res = await fetch('https://www.youtube.com/youtubei/v1/browse?prettyPrint=false', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        },
        body: JSON.stringify(body)
      });

      if (!res.ok) return result;
      json = await res.json();
    }

    function getText(obj) {
      if (!obj) return '';
      if (typeof obj === 'string') return obj;
      if (obj.simpleText) return obj.simpleText;
      if (Array.isArray(obj.runs)) return obj.runs.map(r => r && r.text ? r.text : '').join('');
      return '';
    }

    if (json.header) {
      const phr = json.header.playlistHeaderRenderer;
      if (phr) {
        if (phr.title) result.name = getText(phr.title) || result.name;
        if (phr.playlistHeaderBannerRenderer?.heroImage?.thumbnails) {
          result.cover = normalizeYtmThumb(phr.playlistHeaderBannerRenderer.heroImage.thumbnails) || result.cover;
        }
      }
      const mdhr = json.header.musicDetailHeaderRenderer;
      if (mdhr) {
        if (mdhr.title) result.name = getText(mdhr.title) || result.name;
        const mdThumbs = mdhr.thumbnail?.croppedSquareThumbnailRenderer?.thumbnail?.thumbnails
          || mdhr.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails;
        if (mdThumbs) {
          result.cover = normalizeYtmThumb(mdThumbs) || result.cover;
        }
      }
      const mrhr = json.header.musicResponsiveHeaderRenderer;
      if (mrhr) {
        if (mrhr.title) result.name = getText(mrhr.title) || result.name;
        const mrThumbs = mrhr.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails;
        if (mrThumbs) {
          result.cover = normalizeYtmThumb(mrThumbs) || result.cover;
        }
      }
    }
    if (!result.cover && json.microformat?.microformatDataRenderer?.thumbnail?.thumbnails) {
      result.cover = normalizeYtmThumb(json.microformat.microformatDataRenderer.thumbnail.thumbnails) || result.cover;
    }
    if (json.microformat?.microformatDataRenderer?.title) {
      result.name = getText(json.microformat.microformatDataRenderer.title) || result.name;
    }

    function parseDurationStr(str) {
      if (!str) return 0;
      const parts = str.trim().split(':').map(Number);
      if (parts.some(isNaN)) return 0;
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
      if (parts.length === 2) return parts[0] * 60 + parts[1];
      return parts[0] || 0;
    }

    const seenIds = new Set();
    const isDeletedOrGhostTitle = (t) => {
      const s = String(t || '').trim();
      if (!s) return true;
      return /^(?:\[?\s*(?:deleted|private|unavailable)\s+video\s*\]?|удаленное\s+видео|личное\s+видео|видео\s+недоступно)$/i.test(s);
    };
    const hasLoopKeywords = (t) => /\b(?:1\s*hour|one\s*hour|\d+\s*hours?|hour\s*loop|extended(?:\s+version|\s+mix)?|1\s*час|часовая(?:\s+версия)?|10\s*часов)\b/i.test(String(t || ''));
    const stripLoopKeywords = (t) => String(t || '')
      .replace(/[\(\[\{][^\)\]\}]*\b(?:1\s*hour|one\s*hour|\d+\s*hours?|hour\s*loop|extended|1\s*час|часовая)\b[^\)\]\}]*[\)\]\}]/gi, '')
      .replace(/\b(?:1\s*hour|one\s*hour|\d+\s*hours?|hour\s*loop|1\s*час|часовая\s+версия)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

    function walk(node) {
      if (!node || typeof node !== 'object') return;

      if (node.musicResponsiveHeaderRenderer) {
        const h = node.musicResponsiveHeaderRenderer;
        if (!result.name && h.title) result.name = getText(h.title).trim() || result.name;
        const ths = h.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails
          || h.thumbnail?.croppedSquareThumbnailRenderer?.thumbnail?.thumbnails;
        if (ths && !result.cover) {
          result.cover = normalizeYtmThumb(ths) || result.cover;
        }
      }

      if (node.musicDetailHeaderRenderer) {
        const h = node.musicDetailHeaderRenderer;
        if (!result.name && h.title) result.name = getText(h.title).trim() || result.name;
        const ths = h.thumbnail?.croppedSquareThumbnailRenderer?.thumbnail?.thumbnails
          || h.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails;
        if (ths && !result.cover) {
          result.cover = normalizeYtmThumb(ths) || result.cover;
        }
      }

      if (node.playlistHeaderRenderer) {
        const h = node.playlistHeaderRenderer;
        if (!result.name && h.title) result.name = getText(h.title).trim() || result.name;
        const ths = h.playlistHeaderBannerRenderer?.heroImage?.thumbnails
          || h.playlistHeaderBannerRenderer?.thumbnail?.thumbnails;
        if (ths && !result.cover) {
          result.cover = normalizeYtmThumb(ths) || result.cover;
        }
      }

      if (node.playlistVideoRenderer) {
        const item = node.playlistVideoRenderer;
        const id = item.videoId;
        if (id && /^[\w-]{11}$/.test(id) && !seenIds.has(id)) {
          const rawT = getText(item.title).trim();
          const rawA = stripYoutubeTopic(getText(item.shortBylineText).trim());
          if (!isDeletedOrGhostTitle(rawT)) {
            const smartMeta = parseSmartArtistAndTitle(rawT, rawA || 'Unknown Artist');
            const title = (smartMeta.title || '').trim();
            const artist = (smartMeta.artist || '').trim();
            if (title && !(/^untitled$/i.test(title) && (!artist || /^unknown\s+artist$/i.test(artist)))) {
              seenIds.add(id);
              let duration = 0;
              if (item.lengthSeconds) {
                duration = parseInt(item.lengthSeconds, 10) || 0;
              } else if (item.lengthText) {
                duration = parseDurationStr(getText(item.lengthText));
              }
              let thumbnail = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
              if (item.thumbnail?.thumbnails?.length) {
                thumbnail = normalizeYtmThumb(item.thumbnail.thumbnails) || thumbnail;
              }
              result.tracks.push({
                id: String(id),
                title,
                artist: artist || 'Unknown Artist',
                duration,
                thumbnail,
                url: `https://www.youtube.com/watch?v=${id}`,
                platform: platform === 'ytmusic' ? 'ytmusic' : 'youtube',
                isCached: false
              });
            }
          }
        }
      }

      if (node.musicResponsiveListItemRenderer) {
        const item = node.musicResponsiveListItemRenderer;
        const overlay = item.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer;
        const id = item.playlistItemData?.videoId
          || overlay?.playNavigationEndpoint?.watchEndpoint?.videoId
          || item.doubleTapCommand?.watchEndpoint?.videoId;
        if (id && /^[\w-]{11}$/.test(id) && !seenIds.has(id)) {
          const flex = item.flexColumns || [];
          let rawT = '';
          let rawA = '';
          if (flex[0]?.musicResponsiveListItemFlexColumnRenderer?.text) {
            rawT = getText(flex[0].musicResponsiveListItemFlexColumnRenderer.text).trim();
          }
          if (flex[1]?.musicResponsiveListItemFlexColumnRenderer?.text) {
            const runs = flex[1].musicResponsiveListItemFlexColumnRenderer.text.runs || [];
            const parts = [];
            let cur = [];
            for (const r of runs) {
              if (r.text === ' • ') {
                const seg = cur.join('').trim();
                if (seg) parts.push(seg);
                cur = [];
              } else {
                cur.push(r.text || '');
              }
            }
            const last = cur.join('').trim();
            if (last) parts.push(last);
            const cleanParts = parts.filter(s => s && !/^(?:song|video|песня|видео)$/i.test(s) && !/views?|plays?|просмотр/i.test(s));
            rawA = stripYoutubeTopic(cleanParts[0] || '');
          }
          if (!isDeletedOrGhostTitle(rawT)) {
            const smartMeta = parseSmartArtistAndTitle(rawT, rawA || 'Unknown Artist');
            const title = (smartMeta.title || '').trim();
            const artist = (smartMeta.artist || '').trim();
            if (title && !(/^untitled$/i.test(title) && (!artist || /^unknown\s+artist$/i.test(artist)))) {
              seenIds.add(id);
              let duration = 0;
              const fixed = item.fixedColumns || [];
              if (fixed[0]?.musicResponsiveListItemFixedColumnRenderer?.text) {
                duration = parseDurationStr(getText(fixed[0].musicResponsiveListItemFixedColumnRenderer.text));
              }
              let thumbnail = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
              if (item.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails?.length) {
                const ths = item.thumbnail.musicThumbnailRenderer.thumbnail.thumbnails;
                thumbnail = normalizeYtmThumb(ths) || thumbnail;
              }
              result.tracks.push({
                id: String(id),
                title,
                artist: artist || 'Unknown Artist',
                duration,
                thumbnail,
                url: `https://www.youtube.com/watch?v=${id}`,
                platform: platform === 'ytmusic' ? 'ytmusic' : 'youtube',
                isCached: false
              });
            }
          }
        }
      }

      for (const key of Object.keys(node)) {
        walk(node[key]);
      }
    }

    walk(json);

    const resolveLongOrLoopTrack = async (tr) => {
      if (!tr || !tr.title) return tr;
      const baseTitle = stripLoopKeywords(tr.title) || tr.title;
      const explicitLong = /\b(?:hour|hours|mix|set|live\s+set|full\s+album)\b/i.test(baseTitle);
      const isSuspicious = (!explicitLong && tr.duration > 900) || (!explicitLong && hasLoopKeywords(tr.title));
      if (!isSuspicious || typeof ytmSearchRequest !== 'function') return tr;
      try {
        const q = `${tr.artist && !/^unknown\s+artist$/i.test(tr.artist) ? tr.artist + ' ' : ''}${baseTitle}`.trim();
        const searchJson = await ytmSearchRequest(q, 'EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D', 0, 6000, 1).catch(() => null);
        if (!searchJson) return tr;
        const candidates = [];
        const walkSearch = (n, d) => {
          if (!n || typeof n !== 'object' || d > 20) return;
          if (n.musicResponsiveListItemRenderer) {
            const r = n.musicResponsiveListItemRenderer;
            const ov = r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer;
            const vid = r.playlistItemData?.videoId
              || ov?.playNavigationEndpoint?.watchEndpoint?.videoId
              || r.doubleTapCommand?.watchEndpoint?.videoId;
            if (vid && /^[\w-]{11}$/.test(vid)) {
              const cols = r.flexColumns || [];
              const cTitle = getText(cols[0]?.musicResponsiveListItemFlexColumnRenderer?.text).trim();
              const cMetaRuns = cols[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
              let cDur = 0;
              for (let i = cMetaRuns.length - 1; i >= 0; i--) {
                const dVal = parseDurationStr(cMetaRuns[i]?.text || '');
                if (dVal > 0) { cDur = dVal; break; }
              }
              const ths = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
              const cThumb = normalizeYtmThumb(ths) || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
              if (cTitle && (cDur === 0 || cDur <= 900) && !hasLoopKeywords(cTitle)) {
                candidates.push({ id: vid, title: baseTitle, duration: cDur, thumbnail: cThumb });
              }
            }
            return;
          }
          for (const k of Object.keys(n)) walkSearch(n[k], d + 1);
        };
        walkSearch(searchJson, 0);
        if (candidates.length > 0) {
          const best = candidates.find(c => c.duration > 30 && c.duration <= 600) || candidates[0];
          tr.id = best.id;
          tr.title = best.title || tr.title;
          if (best.duration > 0) tr.duration = best.duration;
          if (best.thumbnail) tr.thumbnail = best.thumbnail;
          tr.url = `https://www.youtube.com/watch?v=${best.id}`;
          tr.platform = 'ytmusic';
        }
      } catch (_) {}
      return tr;
    };

    const suspiciousTracks = result.tracks.filter(t => t && (t.duration > 900 || hasLoopKeywords(t.title))).slice(0, 12);
    if (suspiciousTracks.length > 0) {
      await Promise.all(suspiciousTracks.map(t => resolveLongOrLoopTrack(t)));
    }
    result.tracks = result.tracks.filter(t => {
      if (!t || !t.id || !t.title) return false;
      const baseTitle = stripLoopKeywords(t.title) || t.title;
      const explicitLong = /\b(?:hour|hours|mix|set|live\s+set|full\s+album)\b/i.test(baseTitle);
      if (!explicitLong && t.duration > 900) return false;
      return true;
    });
  } catch (err) {
    try { logger.error('fetchYoutubePlaylistDirect failed: ' + err.message); } catch (_) {}
  }
  return result;
}

async function handlePlaylistImport(req, res, inputUrl) {
  if (typeof inputUrl === 'string' && (inputUrl.includes('on.soundcloud.com') || inputUrl.includes('soundcloud.app.goo.gl') || inputUrl.includes('link.deezer.com') || inputUrl.includes('deezer.page.link') || inputUrl.includes('vm.tiktok.com') || inputUrl.includes('vt.tiktok.com') || inputUrl.includes('spotify.link'))) {
    try {
      const resp = await fetch(inputUrl, { redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0' } });
      if (resp && resp.url) inputUrl = resp.url;
    } catch (_) {}
  }

  let parsed;
  try {
    parsed = new URL(inputUrl);
  } catch (e) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: false, error: 'Unsupported link' }));
  }

  const host = (parsed.hostname || '').toLowerCase();
  const isSoundCloud = host === 'soundcloud.com' || host === 'www.soundcloud.com' || host.endsWith('.soundcloud.com');
  const isYouTube = host === 'youtube.com' || host === 'music.youtube.com' || host === 'www.youtube.com' || host === 'youtu.be' || host.endsWith('.youtube.com');
  const isDeezer = host === 'deezer.com' || host === 'www.deezer.com' || host.endsWith('.deezer.com') || host === 'deezer.page.link';
  const isSpotify = host === 'spotify.com' || host === 'open.spotify.com' || host.endsWith('.spotify.com') || (typeof inputUrl === 'string' && inputUrl.startsWith('spotify:'));
  const isApple = host === 'music.apple.com' || host.endsWith('.music.apple.com');
  const isYandex = host.startsWith('music.yandex.');
  const isTikTok = host === 'tiktok.com' || host === 'www.tiktok.com' || host.endsWith('.tiktok.com');
  const isVk = host === 'vk.com' || host === 'www.vk.com' || host === 'vk.ru' || host === 'www.vk.ru' || host.endsWith('.vk.com') || host.endsWith('.vk.ru');

  if (isSpotify) {
    return handleSpotifyImport(req, res, inputUrl);
  }
  if (isApple) {
    return handleAppleImport(req, res, inputUrl);
  }
  if (isYandex) {
    return handleYandexImport(req, res, inputUrl);
  }
  if (isTikTok) {
    return handleTikTokImport(req, res, inputUrl);
  }
  if (isVk) {
    return handleVkImport(req, res, { url: inputUrl });
  }

  if (isDeezer) {
    const dzMatch = parsed.pathname.match(/\/(playlist|album|track)\/(\d+)(?:\/|$)/i);
    if (!dzMatch) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: 'Unsupported Deezer link' }));
    }

    try {
      const dzType = dzMatch[1].toLowerCase();
      const dzId = dzMatch[2];
      if (dzType === 'track') {
        const tr = await fetchItunesJson(`https://api.deezer.com/track/${dzId}`);
        if (!tr || tr.error || !tr.id) throw new Error('Deezer track was not found');
        const cover = (tr.album && (tr.album.cover_xl || tr.album.cover_big || tr.album.cover)) || '';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: true,
          name: tr.title || 'Deezer Track',
          cover,
          tracks: [{
            id: String(tr.id),
            title: String(tr.title || ''),
            artist: String((tr.artist && tr.artist.name) || ''),
            duration: Number(tr.duration) || 0,
            thumbnail: cover,
            url: tr.link || '',
            platform: 'deezer',
            isExplicit: Boolean(tr.explicit_lyrics)
          }]
        }));
      }
      const playlist = await fetchItunesJson(`https://api.deezer.com/${dzType}/${dzId}`);
      if (!playlist || playlist.error || !playlist.id) throw new Error('Deezer playlist was not found');
      const items = [];
      let next = playlist.tracks && playlist.tracks.next;
      if (playlist.tracks && Array.isArray(playlist.tracks.data)) items.push(...playlist.tracks.data);
      let pages = 0;
      while (next && pages < 100) {
        const page = await fetchItunesJson(next);
        if (page && Array.isArray(page.data)) items.push(...page.data);
        next = page && page.next;
        pages++;
      }

      const tracks = items.filter(track => track && track.id && track.title && track.artist && track.artist.name)
        .map(track => ({
          id: String(track.id),
          title: String(track.title),
          artist: String(track.artist.name),
          duration: Number(track.duration) || 0,
          thumbnail: track.album && (track.album.cover_xl || track.album.cover_big || track.album.cover) || '',
          url: track.link || '',
          platform: 'deezer',
          isExplicit: Boolean(track.explicit_lyrics)
        }));

      if (!tracks.length) throw new Error('No tracks found in this Deezer playlist');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        success: true,
        name: playlist.title || 'Deezer Playlist',
        cover: playlist.picture_xl || playlist.picture_big || playlist.picture || '',
        tracks
      }));
    } catch (error) {
      try { logger.error('Deezer playlist import failed: ' + error.message); } catch (_) {}
      res.writeHead(502, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: error.message || 'Deezer playlist import failed' }));
    }
  }

  if (!isSoundCloud && !isYouTube) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: false, error: 'Unsupported link' }));
  }

  if (isSoundCloud && !inputUrl.includes('/s-')) {
    try {
      const cleanUrlObj = new URL(inputUrl);
      const toDelete = [];
      for (const key of cleanUrlObj.searchParams.keys()) {
        if (key === 'si' || key.toLowerCase().startsWith('utm_')) {
          toDelete.push(key);
        }
      }
      for (const k of toDelete) cleanUrlObj.searchParams.delete(k);
      inputUrl = cleanUrlObj.toString();
      parsed = new URL(inputUrl);
    } catch (_) {}
  }

  const platform = isSoundCloud ? 'soundcloud' : (host === 'music.youtube.com' ? 'ytmusic' : 'youtube');
  const listId = parsed.searchParams.get('list') || '';

  if (isSoundCloud && /\/likes\/?(?:[?#]|$)/i.test(inputUrl)) {
    try {
      let cid = await refreshSoundCloudClientId(false);
      let user = null;

      try {
        const pageRes = await fetch(inputUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36' } });
        if (pageRes.ok) {
          const pageHtml = await pageRes.text();
          const hyd = pageHtml.match(/window\.__sc_hydration\s*=\s*(\[[\s\S]*?\]);\s*<\/script>/);
          if (hyd) {
            const list = JSON.parse(hyd[1]);
            user = list.find(x => x.hydratable === 'user')?.data;
          }
        }
      } catch (_) {}

      if (!user) {
        const cleanUserUrl = inputUrl.replace(/\/likes\/?(?:[?#].*)?$/i, '');
        let resolveUrl = `https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(cleanUserUrl)}&client_id=${cid}`;
        let resolveRes = await fetch(resolveUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        if (resolveRes.status === 401 || resolveRes.status === 403) {
          cid = await refreshSoundCloudClientId(true);
          resolveUrl = `https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(cleanUserUrl)}&client_id=${cid}`;
          resolveRes = await fetch(resolveUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        }
        if (resolveRes.ok) {
          user = await resolveRes.json();
        }
      }

      const userId = user && (user.id || user.urn?.split(':').pop());
      if (userId) {
        const userName = user.username || user.name || 'User';
        const cover = user.avatar_url || (user.visuals && user.visuals.visuals?.[0]?.visual_url) || '';
        let nextUrl = `https://api-v2.soundcloud.com/users/${userId}/likes?limit=200&client_id=${cid}`;
        let pageCount = 0;
        const allItems = [];

        while (nextUrl && pageCount < 25) {
          pageCount++;
          const fetchUrl = nextUrl.includes('client_id=') ? nextUrl : `${nextUrl}&client_id=${cid}`;
          let lRes = await fetch(fetchUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } });
          if (lRes.status === 401 || lRes.status === 403) {
            cid = await refreshSoundCloudClientId(true);
            const retryUrl = fetchUrl.replace(/client_id=[^&]+/, `client_id=${cid}`);
            lRes = await fetch(retryUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } });
          }
          if (!lRes.ok) break;
          const lData = await lRes.json();
          if (Array.isArray(lData.collection)) {
            allItems.push(...lData.collection);
          }
          nextUrl = lData.next_href || null;
        }

        const tracks = [];
        for (const item of allItems) {
          const t = item?.track || (item?.title ? item : null);
          if (!t || !t.id || !t.title) continue;
          const smartMeta = parseSmartArtistAndTitle(t.title || 'untitled', (t.user && (t.user.username || t.user.name)) || 'unknown artist');
          tracks.push({
            id: String(t.id),
            title: smartMeta.title,
            artist: smartMeta.artist,
            duration: Math.round((t.duration || t.full_duration || 0) / 1000),
            thumbnail: t.artwork_url || (t.user && t.user.avatar_url) || '',
            url: t.permalink_url || '',
            platform: 'soundcloud',
            isCached: false
          });
        }


        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: true,
          name: userName + ' - Likes',
          cover,
          tracks
        }));
      }
    } catch (scLikesErr) {
      try { logger.error('SoundCloud likes import failed: ' + scLikesErr.message); } catch (_) {}
    }
  }

  if (isSoundCloud && inputUrl.includes('/sets/')) {
    try {
      const secretMatch = inputUrl.match(/\/(s-[a-zA-Z0-9_-]+)/);
      const secretToken = secretMatch ? secretMatch[1] : '';
      let cid = await refreshSoundCloudClientId(false);
      let pl = null;

      try {
        const page = await fetch(inputUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36' } }).then(r => r.text());
        const hyd = page.match(/window\.__sc_hydration\s*=\s*(\[[\s\S]*?\]);\s*<\/script>/);
        if (hyd) {
          const list = JSON.parse(hyd[1]);
          pl = list.find(x => x.hydratable === 'playlist')?.data;
          if (!pl) {
            for (const item of list) {
              if (item.data && (item.data.kind === 'playlist' || Array.isArray(item.data.tracks))) {
                pl = item.data;
                break;
              }
            }
          }
        }
      } catch (_) {}

      if (!pl) {
        let resolveUrl = `https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(inputUrl)}&client_id=${cid}${secretToken ? '&secret_token=' + secretToken : ''}`;
        let resolveRes = await fetch(resolveUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        if (resolveRes.status === 401 || resolveRes.status === 403) {
          cid = await refreshSoundCloudClientId(true);
          resolveUrl = `https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(inputUrl)}&client_id=${cid}${secretToken ? '&secret_token=' + secretToken : ''}`;
          resolveRes = await fetch(resolveUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        }
        if (resolveRes.ok) {
          pl = await resolveRes.json();
        }
      }

      if (pl && Array.isArray(pl.tracks)) {
        const tracksById = new Map();
        for (const t of pl.tracks) {
          if (t && t.title) tracksById.set(t.id, t);
        }
        const missing = pl.tracks.filter(t => t && !t.title).map(t => t.id);
        for (let i = 0; i < missing.length; i += 50) {
          const chunk = missing.slice(i, i + 50);
          try {
            let u = `https://api-v2.soundcloud.com/tracks?ids=${chunk.join(',')}&client_id=${cid}${secretToken ? '&secret_token=' + secretToken : ''}`;
            let tRes = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0' } });
            if (tRes.status === 401 || tRes.status === 403) {
              cid = await refreshSoundCloudClientId(true);
              u = `https://api-v2.soundcloud.com/tracks?ids=${chunk.join(',')}&client_id=${cid}${secretToken ? '&secret_token=' + secretToken : ''}`;
              tRes = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0' } });
            }
            if (tRes.ok) {
              const items = await tRes.json();
              if (Array.isArray(items)) {
                for (const it of items) {
                  if (it && it.id) tracksById.set(it.id, it);
                }
              }
            }
          } catch (_) {}
        }
        const full = pl.tracks.map(t => (t && t.id ? (tracksById.get(t.id) || t) : t)).filter(t => t && t.title);
        const tracks = full.map(t => {
          const smartMeta = parseSmartArtistAndTitle(t.title || 'untitled', (t.user && (t.user.username || t.user.name)) || 'unknown artist');
          return {
            id: String(t.id),
            title: smartMeta.title,
            artist: smartMeta.artist,
            duration: Math.round((t.duration || t.full_duration || 0) / 1000),
            thumbnail: t.artwork_url || (t.user && t.user.avatar_url) || '',
            url: t.permalink_url || '',
            platform: 'soundcloud',
            isCached: false
          };
        });

        const plCover = pl.artwork_url || '';
        if (tracks.length > 0) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({
            success: true,
            name: pl.title || 'SoundCloud Playlist',
            cover: plCover,
            tracks
          }));
        }
      }
    } catch (_) {}
  }
  const targetUrl = (isYouTube && listId) ? ('https://www.youtube.com/playlist?list=' + encodeURIComponent(listId)) : inputUrl;
  const args = [
    '--dump-single-json',
    '--ignore-errors',
    '--no-warnings',
    '--no-check-certificates',
    '--playlist-end',
    '5000'
  ];
  if (isYouTube) {
    args.unshift('--flat-playlist');
    args.push('--extractor-args', YT_EXTRACTOR_ARGS);
  }
  args.push(targetUrl);

  try {
    let raw = await executeYtDlp(args, 60000);
    let data = JSON.parse(raw);
    let entries = Array.isArray(data.entries) ? data.entries : [data];

    if (entries.length > 0 && !entries[0].title && args.includes('--flat-playlist')) {
      const deepArgs = args.filter(a => a !== '--flat-playlist');
      const deepRaw = await executeYtDlp(deepArgs, 60000);
      data = JSON.parse(deepRaw);
      entries = Array.isArray(data.entries) ? data.entries : [data];
    }

    const tracks = [];

    for (const item of entries) {
      if (!item || !item.id) continue;
      if (item.title === '[Private video]' || item.title === '[Deleted video]') continue;

      const trackUrl = isYouTube
        ? `https://www.youtube.com/watch?v=${item.id}`
        : (item.webpage_url || item.url);
      if (!trackUrl) continue;

      let rawTitleVal = (item.title || item.track || item.fulltitle || item.name || '').trim();
      let rawArtistVal = (item.artist || (Array.isArray(item.artists) ? item.artists.join(', ') : '') || item.creator || item.channel || item.uploader || item.album_artist || '').trim();
      const smartMeta = parseSmartArtistAndTitle(rawTitleVal, rawArtistVal);
      let titleVal = smartMeta.title;
      let artistVal = smartMeta.artist;

      let thumbnail = '';
      if (isYouTube) {
        if (Array.isArray(item.thumbnails) && item.thumbnails.length > 0) {
          thumbnail = normalizeYtmThumb(item.thumbnails) || '';
        }
        if (!thumbnail && item.thumbnail) {
          thumbnail = upgradeGoogleThumbUrl(item.thumbnail, 544);
        }
        if (!thumbnail) {
          thumbnail = `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`;
        }
      } else {
        if (Array.isArray(item.thumbnails) && item.thumbnails.length > 0) {
          const t = item.thumbnails.find(x => x.id === 't500x500' || x.id === 'large' || x.id === 'crop' || x.id === 'original') || item.thumbnails[item.thumbnails.length - 1];
          thumbnail = (t && t.url) ? t.url : '';
        }
        if (!thumbnail) thumbnail = item.thumbnail || item.artwork_url || item.avatar_url || '';
      }

      tracks.push({
        id: String(item.id),
        title: titleVal,
        artist: artistVal,
        duration: Math.round(item.duration || 0),
        thumbnail,
        url: trackUrl,
        platform,
        isCached: false
      });
    }

    if (!tracks.length) {
      if (isYouTube && listId) {
        const fallbackPl = await fetchYoutubePlaylistDirect(listId, platform);
        if (fallbackPl && fallbackPl.tracks && fallbackPl.tracks.length > 0) {
          const fbCover = fallbackPl.cover || '';
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({
            success: true,
            name: fallbackPl.name || data.title || 'YouTube Playlist',
            cover: fbCover,
            tracks: fallbackPl.tracks
          }));
        }
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: 'No tracks found' }));
    }

    let cover = data.coverUrl || data.ogImage || '';
    if (!cover && Array.isArray(data.thumbnails) && data.thumbnails.length > 0) {
      const last = data.thumbnails[data.thumbnails.length - 1];
      cover = (last && last.url) ? last.url : (typeof last === 'string' ? last : '');
    }
    if (!cover && data.thumbnail) {
      cover = typeof data.thumbnail === 'string' ? data.thumbnail : (data.thumbnail.url || '');
    }
    if (!cover && tracks.length === 1 && tracks[0] && tracks[0].thumbnail) {
      cover = tracks[0].thumbnail;
    }
    if (!cover) cover = '';

    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true, name: data.title || 'Imported playlist', cover, tracks }));
  } catch (err) {
    if (isYouTube && listId) {
      try {
        const fallbackPl = await fetchYoutubePlaylistDirect(listId, platform);
        if (fallbackPl && fallbackPl.tracks && fallbackPl.tracks.length > 0) {
          const fbCover = fallbackPl.cover || '';
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({
            success: true,
            name: fallbackPl.name || 'YouTube Playlist',
            cover: fbCover,
            tracks: fallbackPl.tracks
          }));
        }
      } catch (_) {}
    }
    try { logger.error('Playlist import failed: ' + inputUrl, err); } catch (_) {}
    res.writeHead(500, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: false, error: err.message }));
  }
}

async function handleTikTokImport(req, res, inputUrl) {
  const send = (status, body) => {
    if (res.writableEnded) return;
    res.writeHead(status, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(body));
  };
  const fail = (status, msg) => {
    return send(status || 500, { success: false, error: msg || 'Failed to import TikTok track' });
  };

  const rawUrl = String(inputUrl || '').trim();
  if (!rawUrl) return fail(400, 'Missing TikTok URL');

  try {
    const data = await httpGetJson(`https://www.tikwm.com/api/?url=${encodeURIComponent(rawUrl)}`, 6000).catch(() => null);
    if (data && data.code === 0 && data.data) {
      const d = data.data;
      const m = d.music_info || {};
      const isOrig = Boolean(m.original || !m.title || /original sound|оригинальный звук|звук\s*-/i.test(m.title || ''));
      const rawTitle = (!isOrig && m.title) ? m.title : (d.title || m.title || 'TikTok Sound');
      const cleanTitle = rawTitle.replace(/#[^\s#]+/g, '').replace(/\s+/g, ' ').trim() || (m.title || 'TikTok Audio');
      const cleanArtist = (!isOrig && m.author) ? m.author : (d.author?.nickname || d.author?.unique_id || m.author || 'TikTok');
      const cover = m.cover || d.origin_cover || d.cover || '';
      const audioUrl = m.play || d.play || d.wmplay || '';
      const dur = Number(m.duration || d.duration) || 0;

      if (audioUrl) {
        try {
          const tid = 'tt_' + String(d.id || m.id || crypto.createHash('md5').update(inputUrl).digest('hex').slice(0, 12)).replace(/[^a-zA-Z0-9_-]/g, '');
          const fp = path.join(CACHE_DIR, tid + '.mp3');
          const fpLib = path.join(LIBRARY_DIR, tid + '.mp3');
          const resp = await fetch(audioUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            signal: AbortSignal.timeout(10000)
          });
          if (resp.ok) {
            const buf = Buffer.from(await resp.arrayBuffer());
            if (buf && buf.length > 1000) {
              await fs.promises.writeFile(fp, buf);
              try { await fs.promises.writeFile(fpLib, buf); } catch (_) {}
              saveTrackMetadata(tid, {
                id: tid,
                title: cleanTitle,
                artist: cleanArtist,
                duration: dur,
                thumbnail: cover,
                platform: 'tiktok'
              });
              return send(200, {
                success: true,
                name: cleanTitle,
                cover,
                tracks: [{
                  id: tid,
                  title: cleanTitle,
                  artist: cleanArtist,
                  duration: dur,
                  thumbnail: cover,
                  cover,
                  isCached: true,
                  isTikTok: true,
                  staticAudio: true,
                  url: 'http://127.0.0.1:' + ACTIVE_PORT + '/api/local-track?id=' + encodeURIComponent(tid),
                  platform: 'tiktok'
                }]
              });
            }
          }
        } catch (_) {}
      }
    }

    const rawJson = await executeYtDlp(['--no-playlist', '--dump-single-json', '--no-warnings', rawUrl], 12000);
    const info = JSON.parse(rawJson);
    const rawInfoTitle = info.track || info.title || 'TikTok Sound';
    const cleanTitle = rawInfoTitle.replace(/#[^\s#]+/g, '').replace(/\s+/g, ' ').trim() || 'TikTok Audio';
    const cleanArtist = String(info.artist || info.uploader || info.creator || 'TikTok').trim();
    const cover = info.thumbnail || '';
    const dur = Math.round(Number(info.duration) || 0);
    const tid = 'tt_' + String(info.id || crypto.createHash('md5').update(inputUrl).digest('hex').slice(0, 12)).replace(/[^a-zA-Z0-9_-]/g, '');

    await downloadTrackToDisk(rawUrl, tid, 'tiktok', {
      title: cleanTitle,
      artist: cleanArtist,
      duration: dur,
      thumbnail: cover
    }).catch(() => {});

    const cachedFp = await findCachedFile(tid);
    if (cachedFp) {
      try {
        const ext = path.extname(cachedFp);
        await fs.promises.copyFile(cachedFp, path.join(LIBRARY_DIR, `${tid}${ext}`));
      } catch (_) {}
    }

    saveTrackMetadata(tid, {
      id: tid,
      title: cleanTitle,
      artist: cleanArtist,
      duration: dur,
      thumbnail: cover,
      platform: 'tiktok'
    });

    return send(200, {
      success: true,
      name: cleanTitle,
      cover,
      tracks: [{
        id: tid,
        title: cleanTitle,
        artist: cleanArtist,
        duration: dur,
        thumbnail: cover,
        cover,
        isCached: true,
        isTikTok: true,
        staticAudio: true,
        url: 'http://127.0.0.1:' + ACTIVE_PORT + '/api/local-track?id=' + encodeURIComponent(tid),
        platform: 'tiktok'
      }]
    });
  } catch (err) {
    try { logger.error('TikTok import failed: ' + inputUrl, err); } catch (_) {}
    return fail(500, err.message || 'TikTok import failed');
  }
}

function decodeHtmlEntities(str) {
  if (!str) return '';
  return String(str)
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, code) => String.fromCharCode(parseInt(code, 16)));
}

function parseVkImportText(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => {
      if (!l) return false;
      if (/^(?:мне нравится|слушать всё|слушать все|перемешать|плейлист)$/i.test(l)) return false;
      if (/^[eе]$/i.test(l)) return false;
      if (/^\d+$/.test(l)) return false;
      return true;
    });

  if (!lines.length) return [];

                                                                            
  const singleLineTracks = [];
  for (const line of lines) {
    if (/^\d{1,2}:\d{2}$/.test(line)) continue;
    const match = line.match(/^(\d+[\.\)]\s*)?([^-–—\t]+?)\s*(?:[-–—]|\t)\s*(.+?)(?:\s*[\(\[]?(\d{1,2}:\d{2})[\)\]]?)?$/);
    if (match) {
      const artist = match[2].trim();
      const title = match[3].trim();
      const duration = match[4] ? parseDurationSeconds(match[4]) : 0;
      if (artist && title && artist.length < 100 && title.length < 150) {
        singleLineTracks.push({ title, artist, duration });
      }
    }
  }

                                                                                                                    
  const multiLineTracks = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^\d{1,2}:\d{2}$/.test(lines[i])) {
      if (i >= 2) {
        const title = lines[i - 2];
        const artist = lines[i - 1];
        const duration = parseDurationSeconds(lines[i]);
        if (title && artist && !/^\d{1,2}:\d{2}$/.test(title) && !/^\d{1,2}:\d{2}$/.test(artist)) {
          multiLineTracks.push({ title, artist, duration });
        }
      }
    }
  }

  if (multiLineTracks.length > singleLineTracks.length) {
    return multiLineTracks;
  }
  if (singleLineTracks.length > 0) {
    return singleLineTracks;
  }
  return multiLineTracks;
}

async function enrichVkTracks(rawItems) {
  const tracksToResolve = rawItems.slice(0, 100);
  const enriched = [];
  const BATCH_SIZE = 6;

  for (let i = 0; i < tracksToResolve.length; i += BATCH_SIZE) {
    const batch = tracksToResolve.slice(i, i + BATCH_SIZE);
    const batchResults = await Promise.all(batch.map(async (item, batchIdx) => {
      const idx = i + batchIdx;
      const query = `${item.artist} - ${item.title}`.trim();
      try {
        const ytHits = await ytmusicSearch(query, 5).catch(() => []);
        let hit = null;
        let bestScore = -Infinity;
        for (const cand of (ytHits || [])) {
          if (!cand || !cand.id) continue;
          const sc = scoreStreamCandidate(item.title, item.artist, item.duration || 0, cand);
          if (sc >= 50 && sc > bestScore) {
            bestScore = sc;
            hit = cand;
          }
        }
        if (hit) {
          let thumb = hit.thumbnail || hit.cover || '';
          if (thumb.includes('=w')) thumb = thumb.replace(/=w\d+-h\d+[^"]*/, '=w600-h600-l90-rj');
          return {
            id: hit.id,
            title: hit.title || item.title,
            artist: hit.artist || item.artist,
            album: hit.album || '',
            duration: Number(hit.duration) || Number(item.duration) || 0,
            thumbnail: thumb,
            cover: thumb,
            url: hit.url || `https://www.youtube.com/watch?v=${hit.id}`,
            platform: 'ytmusic'
          };
        }
      } catch (_) {}

      return {
        id: 'vk_' + idx,
        title: item.title,
        artist: item.artist,
        duration: Number(item.duration) || 0,
        thumbnail: item.thumbnail || '',
        cover: item.thumbnail || '',
        searchQuery: `${item.artist} ${item.title}`.trim(),
        platform: 'ytmusic'
      };
    }));
    enriched.push(...batchResults);
  }
  return enriched;
}

async function handleVkImport(req, res, payload = {}) {
  const send = (status, body) => {
    if (res.writableEnded) return;
    res.writeHead(status, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(body));
  };
  const fail = (status, msg) => {
    return send(status || 500, { success: false, error: msg || 'VK import failed' });
  };

  const parsedQuery = (req && req.url) ? url.parse(req.url, true).query : {};
  const text = String(payload?.text || parsedQuery?.text || '').trim();
  const targetUrl = String(payload?.url || parsedQuery?.url || '').trim();
  let name = payload?.name || parsedQuery?.name || 'VK Music';
  let cover = '';

  if (text) {
    const rawTracks = parseVkImportText(text);
    if (!rawTracks.length) {
      return fail(400, 'Could not parse any tracks from pasted text');
    }
    const enriched = await enrichVkTracks(rawTracks);
    return send(200, {
      success: true,
      name,
      cover: cover || enriched[0]?.cover || enriched[0]?.thumbnail || '',
      tracks: enriched
    });
  }

  if (targetUrl) {
    try {
      const tracks = [];
      const seen = new Set();
      const stripTags = (s) => decodeHtmlEntities(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

      try {
        const fetched = await fetchHtmlWithRedirects(targetUrl, 5, 10000);
        const html = fetched && fetched.body ? fetched.body : '';

        const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
        if (titleMatch) {
          name = titleMatch[1].replace(/\s*\|\s*(?:VK|ВКонтакте).*$/i, '').trim() || name;
        }

        const coverMatch = html.match(/<meta\s+property="og:image"\s+content="([^"]+)"/i) || html.match(/class="[^"]*audio_pl_snippet__cover[^"]*"[^>]*style="[^"]*background-image:\s*url\('?([^'\)]+)'?\)/i);
        if (coverMatch) cover = coverMatch[1];

                                                                                        
        const dataAudioRegex = /data-audio\s*=\s*(["'])([\s\S]*?)\1/gi;
        let daMatch;
        while ((daMatch = dataAudioRegex.exec(html)) !== null) {
          try {
            const jsonStr = decodeHtmlEntities(daMatch[2]);
            const arr = JSON.parse(jsonStr);
            if (Array.isArray(arr) && arr.length >= 5) {
              const rawTitle = arr[3];
              const rawArtist = arr[4];
              if (rawTitle && rawArtist) {
                const title = stripTags(rawTitle);
                const artist = stripTags(rawArtist);
                const duration = Number(arr[5]) || 0;
                if (title && artist) {
                  const key = `${artist.toLowerCase()} - ${title.toLowerCase()}`;
                  if (!seen.has(key)) {
                    seen.add(key);
                    tracks.push({ title, artist, duration });
                  }
                }
              }
            }
          } catch (_) {}
        }

                                                                                                       
        const rowRegex = /class="[^"]*(?:audio_row__performer_title|audio_row)[^"]*"[\s\S]*?(?=class="[^"]*(?:audio_row__performer_title|audio_row)[^"]*"|$)/gi;
        let rMatch;
        while ((rMatch = rowRegex.exec(html)) !== null) {
          const rowHtml = rMatch[0];
          const perfMatch = rowHtml.match(/class="[^"]*audio_row__performers?[^"]*"[^>]*>([\s\S]*?)<\/(?:div|span|a)>/i);
          const titleMatch2 = rowHtml.match(/class="[^"]*(?:audio_row__title_inner|audio_row__title|ai_title)[^"]*"[^>]*>([\s\S]*?)<\/(?:div|span|a)>/i);
          const durMatch = rowHtml.match(/class="[^"]*(?:audio_row__duration|ai_dur)[^"]*"[^>]*>([^<]+)<\/(?:div|span|a)>/i);

          if (perfMatch && titleMatch2) {
            const artist = stripTags(perfMatch[1]);
            const title = stripTags(titleMatch2[1]);
            let duration = 0;
            if (durMatch) {
              duration = parseDurationSeconds(durMatch[1].trim());
            }
            if (title && artist) {
              const key = `${artist.toLowerCase()} - ${title.toLowerCase()}`;
              if (!seen.has(key)) {
                seen.add(key);
                tracks.push({ title, artist, duration });
              }
            }
          }
        }
      } catch (_) {}

                                                             
      if (tracks.length === 0) {
        try {
          const raw = await executeYtDlp(['--flat-playlist', '--dump-single-json', targetUrl], 30000);
          const data = JSON.parse(raw);
          if (data.title && name === 'VK Music') name = data.title;
          if (data.thumbnail && !cover) cover = data.thumbnail;
          const entries = Array.isArray(data.entries) ? data.entries : [data];
          for (const item of entries) {
            if (!item) continue;
            const rawTitle = (item.title || item.track || '').trim();
            const rawArtist = (item.artist || item.uploader || item.creator || '').trim();
            const smart = parseSmartArtistAndTitle(rawTitle, rawArtist);
            if (smart.title && smart.title !== 'untitled') {
              tracks.push({
                title: smart.title,
                artist: smart.artist || 'Unknown Artist',
                duration: Math.round(item.duration || 0),
                thumbnail: item.thumbnail || ''
              });
            }
          }
        } catch (_) {}
      }

      if (tracks.length === 0) {
        return fail(404, 'No tracks found in VK link');
      }

      const enriched = await enrichVkTracks(tracks);
      return send(200, {
        success: true,
        name,
        cover: cover || enriched[0]?.cover || enriched[0]?.thumbnail || '',
        tracks: enriched
      });
    } catch (err) {
      try { logger.error('VK import failed: ' + targetUrl, err); } catch (_) {}
      return fail(500, err.message || 'VK import failed');
    }
  }

  return fail(400, 'Neither url nor text was provided');
}

const SPOTIFY_SCOPES = 'user-library-read playlist-read-private playlist-read-collaborative';
let spotifyAuth = { verifier: '', state: '', clientId: '', token: '', refreshToken: '', expiresAt: 0 };
let spotifyAuthError = '';
let spotifyAuthLoaded = false;

let spotifyRefreshPromise = null;
const spotifyAuthPath = path.join(DATA_DIR, 'spotify-auth.enc');
const spotifySafeStorage = process.versions.electron ? require('electron').safeStorage : null;

function canStoreSpotifyAuth() {
  return spotifySafeStorage?.isEncryptionAvailable() &&
    (process.platform !== 'linux' || (typeof spotifySafeStorage.getSelectedStorageBackend === 'function' ? spotifySafeStorage.getSelectedStorageBackend() !== 'basic_text' : true));
}

function loadSpotifyAuth() {
  if (spotifyAuthLoaded) return;
  if (!canStoreSpotifyAuth()) return;
  spotifyAuthLoaded = true;
  try {
    const saved = JSON.parse(spotifySafeStorage.decryptString(fs.readFileSync(spotifyAuthPath)));
    if (/^[a-f0-9]{32}$/i.test(saved.clientId) && typeof saved.refreshToken === 'string' && saved.refreshToken) {
      spotifyAuth = { ...spotifyAuth, clientId: saved.clientId, refreshToken: saved.refreshToken };
    }
  } catch (e) {
    if (e.code !== 'ENOENT') spotifyAuthError = 'Stored Spotify login could not be read. Please connect again.';
  }
}

function saveSpotifyAuth() {
  if (!canStoreSpotifyAuth()) return false;
  const tmp = `${spotifyAuthPath}.tmp`;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(tmp, spotifySafeStorage.encryptString(JSON.stringify({ clientId: spotifyAuth.clientId, refreshToken: spotifyAuth.refreshToken })), { mode: 0o600 });
    fs.renameSync(tmp, spotifyAuthPath);
    return true;
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch (_) {}
    return false;
  }
}

function clearStoredSpotifyAuth() {
  fs.rmSync(spotifyAuthPath, { force: true });
}

function getSpotifyRedirectUri() {
  const a = server.address();
  const port = (a && typeof a === 'object' && a.port) ? a.port : PORT;
  return `http://127.0.0.1:${port}/api/spotify-callback`;
}

function requestSpotifyToken(params) {
  return new Promise((resolve, reject) => {
    const postData = new URLSearchParams(params).toString();

    const req = https.request('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(postData)
      },
      timeout: 15000
    }, (resp) => {
      let body = '';
      resp.on('data', c => body += c);
      resp.on('end', () => {
        try {
          const data = JSON.parse(body);
          resolve({ status: resp.statusCode, data });
        } catch (e) {
          resolve({ status: resp.statusCode, error: e });
        }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Token exchange timed out')); });
    req.write(postData);
    req.end();
  });
}

async function getSpotifyAccessToken(forceRefresh = false) {
  loadSpotifyAuth();
  if (!forceRefresh && spotifyAuth.token && (!spotifyAuth.expiresAt || Date.now() < spotifyAuth.expiresAt - 60000)) return spotifyAuth.token;
  if (!spotifyAuth.refreshToken) throw new Error('Spotify session expired. Connect your account again.');
  if (!spotifyRefreshPromise) {
    spotifyRefreshPromise = (async () => {
      const session = spotifyAuth;
      let result;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          result = await requestSpotifyToken({ grant_type: 'refresh_token', refresh_token: session.refreshToken, client_id: session.clientId });
        } catch (err) {
          result = undefined;
          if (attempt === 2) throw err;
        }
        if (result && result.status !== 429 && result.status < 500) break;
        if (attempt < 2) await new Promise(r => setTimeout(r, 250 * (attempt + 1)));
      }
      if (spotifyAuth !== session) throw new Error('Spotify session changed. Try again.');
      if (result.data?.error === 'invalid_grant') {
        spotifyAuth.token = '';
        spotifyAuth.refreshToken = '';
        spotifyAuth.expiresAt = 0;
        clearStoredSpotifyAuth();
        throw new Error('Spotify login expired. Connect your account again.');
      }
      if (result.status !== 200 || typeof result.data?.access_token !== 'string' || !result.data.access_token || !Number.isFinite(result.data.expires_in) || result.data.expires_in <= 0) {
        throw new Error(`Spotify token refresh failed (HTTP ${result.status}). Try again later.`);
      }
      spotifyAuth.token = result.data.access_token;
      spotifyAuth.expiresAt = Date.now() + result.data.expires_in * 1000;
      spotifyAuthError = '';
      if (typeof result.data.refresh_token === 'string' && result.data.refresh_token) {
        spotifyAuth.refreshToken = result.data.refresh_token;
        if (!saveSpotifyAuth()) spotifyAuthError = 'Spotify login could not be saved securely; reconnect after restarting Riff.';
      }
      return spotifyAuth.token;
    })().finally(() => { spotifyRefreshPromise = null; });
  }
  return spotifyRefreshPromise;
}

function spotifyApiGet(requestUrl, token, timeoutMs = 7000) {
  return new Promise((resolve, reject) => {
    const u = new URL(requestUrl);
    if (u.protocol !== 'https:' || u.hostname !== 'api.spotify.com') return reject(new Error('Invalid Spotify API URL'));
    const options = {
      headers: {
        'Authorization': `Bearer ${token}`,
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      },
      timeout: timeoutMs
    };
    if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) {
      try {
        options.signal = AbortSignal.timeout(timeoutMs);
      } catch (_) {}
    }
    const req = https.get(u, options, (resp) => {
      let body = '';
      resp.on('data', c => body += c);
      resp.on('end', () => {
        resolve({ status: resp.statusCode, headers: resp.headers, body });
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Spotify API timed out')); });
  });
}

async function spotifyGetWithRetry(requestUrl, timeoutMs = 7000, deadline = 0) {
  let token = await getSpotifyAccessToken();
  let resp = await spotifyApiGet(requestUrl, token, timeoutMs);
  if (resp.status === 401 && spotifyAuth.refreshToken) {
    token = await getSpotifyAccessToken(true);
    resp = await spotifyApiGet(requestUrl, token, timeoutMs);
  }
  for (let attempt = 0; resp.status === 429 && attempt < 3; attempt++) {
    const retryAfter = spotifyRetryAfterSeconds(resp);
    if (retryAfter > 15 || (deadline > 0 && Date.now() + (retryAfter * 1000) >= deadline)) {
      return resp;
    }
    await new Promise(r => setTimeout(r, retryAfter * 1000));
    resp = await spotifyApiGet(requestUrl, token, timeoutMs);
  }
  return resp;
}

function spotifyRetryAfterSeconds(resp) {
  const raw = resp.headers?.['retry-after'];
  const seconds = Number(raw);
  if (raw !== undefined && Number.isFinite(seconds) && seconds >= 0) return seconds;
  const date = Date.parse(raw);
  return Number.isFinite(date) ? Math.max(0, (date - Date.now()) / 1000) : 1;
}

function spotifyApiFailure(resp, endpoint) {
  let detail = '';
  try {
    const error = JSON.parse(resp.body).error;
    detail = typeof error === 'string' ? error : (error?.message || '');
  } catch (e) {}
  const failure = new Error(resp.status === 429
    ? 'Spotify rate limited the request. Try again later.'
    : `Spotify ${endpoint} returned HTTP ${resp.status}${detail ? `: ${detail}` : ''}`);
  failure.status = resp.status;
  return failure;
}

async function handleSpotifyLibrary(req, res, query) {
  loadSpotifyAuth();
  if (!spotifyAuth.token && !spotifyAuth.refreshToken) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: false, error: 'Unauthorized' }));
  }

  const wantLikes = query.likes === '1' || query.likes === 'true';
  const wantPlaylists = query.playlists === '1' || query.playlists === 'true';

  let likes = [];
  let playlists = [];
  const skippedPlaylists = [];
  const startTime = Date.now();
  const deadline = startTime + 20000;

  try {
    if (wantLikes) {
      let nextUrl = 'https://api.spotify.com/v1/me/tracks?limit=50';
      const seenLikes = new Set();
      while (nextUrl && likes.length < 5000) {
        if (seenLikes.has(nextUrl)) break;
        seenLikes.add(nextUrl);
        if (Date.now() >= deadline) break;
        const resp = await spotifyGetWithRetry(nextUrl, 6000, deadline);
        if (resp.status < 200 || resp.status >= 300) {
          if (likes.length > 0) break;
          throw spotifyApiFailure(resp, 'saved tracks');
        }
        const data = JSON.parse(resp.body);
        if (!Array.isArray(data.items)) throw new Error('Invalid Spotify saved tracks response');
        const items = data.items;
        for (const it of items) {
          const t = it?.item || it?.track;
          if (!t || t.is_local || t.type === 'episode') continue;
          const artist = (Array.isArray(t.artists) && t.artists[0]?.name) || '';
          const title = t.name || '';
          const duration = t.duration_ms ? Math.round(t.duration_ms / 1000) : undefined;
          if (title) likes.push({ title, artist, duration });
          if (likes.length >= 5000) break;
        }
        nextUrl = data.next || null;
      }
    }

    if (wantPlaylists) {
      let userPlaylists = [];
      let plNext = 'https://api.spotify.com/v1/me/playlists?limit=50';
      const seenPlaylists = new Set();
      while (plNext && userPlaylists.length < 200) {
        if (seenPlaylists.has(plNext)) break;
        seenPlaylists.add(plNext);
        if (Date.now() >= deadline) break;
        const resp = await spotifyGetWithRetry(plNext, 6000, deadline);
        if (resp.status < 200 || resp.status >= 300) {
          if (userPlaylists.length > 0) break;
          throw spotifyApiFailure(resp, 'playlists');
        }
        const data = JSON.parse(resp.body);
        if (!Array.isArray(data.items)) throw new Error('Invalid Spotify playlists response');
        const items = data.items;
        for (const pl of items) {
          if (pl && pl.id && pl.name) {
            userPlaylists.push({ id: pl.id, name: pl.name });
          }
        }
        plNext = data.next || null;
      }

      playlistLoop: for (const pl of userPlaylists) {
        if (Date.now() >= deadline) {
          skippedPlaylists.push({ name: pl.name, error: 'Import time limit reached; playlist deferred.' });
          continue;
        }
        const plTracks = [];
        let itemUrl = `https://api.spotify.com/v1/playlists/${encodeURIComponent(pl.id)}/items?limit=50`;
        let resp = await spotifyGetWithRetry(itemUrl, 6000, deadline);
        if (resp.status === 404 || resp.status === 400) {
          itemUrl = `https://api.spotify.com/v1/playlists/${encodeURIComponent(pl.id)}/tracks?limit=50`;
          resp = await spotifyGetWithRetry(itemUrl, 6000, deadline);
        }

        if (resp.status === 403) {
          skippedPlaylists.push({ name: pl.name, error: spotifyApiFailure(resp, `playlist items (${pl.name})`).message });
          continue;
        }
        if (resp.status < 200 || resp.status >= 300) {
          skippedPlaylists.push({ name: pl.name, error: spotifyApiFailure(resp, `playlist items (${pl.name})`).message });
          continue;
        }

        const pageData = JSON.parse(resp.body);
        if (!Array.isArray(pageData.items)) throw new Error(`Invalid Spotify playlist items (${pl.name}) response`);
        const pageItems = pageData.items;
        for (const it of pageItems) {
          const t = it?.item || it?.track;
          if (!t || t.is_local || t.type === 'episode') continue;
          const artist = (Array.isArray(t.artists) && t.artists[0]?.name) || '';
          const title = t.name || '';
          const duration = t.duration_ms ? Math.round(t.duration_ms / 1000) : undefined;
          if (title) plTracks.push({ title, artist, duration });
        }
        let trackNext = pageData.next || null;
        const seenTracks = new Set();
        while (trackNext && plTracks.length < 1000) {
          if (seenTracks.has(trackNext)) break;
          seenTracks.add(trackNext);
          if (Date.now() >= deadline) {
            skippedPlaylists.push({ name: pl.name, error: 'Import time limit reached; partial tracks loaded.' });
            break;
          }
          const nextResp = await spotifyGetWithRetry(trackNext, 6000, deadline);
          if (nextResp.status === 403) {
            skippedPlaylists.push({ name: pl.name, error: spotifyApiFailure(nextResp, `playlist items (${pl.name})`).message });
            continue playlistLoop;
          }
          if (nextResp.status < 200 || nextResp.status >= 300) {
            skippedPlaylists.push({ name: pl.name, error: spotifyApiFailure(nextResp, `playlist items (${pl.name})`).message });
            break;
          }
          const nextData = JSON.parse(nextResp.body);
          if (!Array.isArray(nextData.items)) throw new Error(`Invalid Spotify playlist items (${pl.name}) response`);
          const nextItems = nextData.items;
          for (const it of nextItems) {
            const t = it?.item || it?.track;
            if (!t || t.is_local || t.type === 'episode') continue;
            const artist = (Array.isArray(t.artists) && t.artists[0]?.name) || '';
            const title = t.name || '';
            const duration = t.duration_ms ? Math.round(t.duration_ms / 1000) : undefined;
            if (title) plTracks.push({ title, artist, duration });
          }
          trackNext = nextData.next || null;
        }
        playlists.push({ name: pl.name, tracks: plTracks });
      }
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, partial: skippedPlaylists.length > 0, likes, playlists, skippedPlaylists }));
  } catch (err) {
    res.writeHead(err.status === 403 ? 403 : err.status === 429 ? 429 : 500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: false, error: err.message }));
  }
}

const DEEPL_LANG_MAP = {
  'en': 'EN', 'ru': 'RU', 'uk': 'UK', 'de': 'DE', 'fr': 'FR',
  'es': 'ES', 'it': 'IT', 'pt': 'PT', 'pl': 'PL', 'nl': 'NL',
  'ja': 'JA', 'zh-CN': 'ZH', 'zh-TW': 'ZH', 'ko': 'KO', 'tr': 'TR',
  'sv': 'SV', 'da': 'DA', 'fi': 'FI', 'cs': 'CS', 'ro': 'RO',
  'hu': 'HU', 'el': 'EL', 'bg': 'BG', 'id': 'ID'
};

async function queryOfficialDeepLApi(text, targetLang, key) {
  const isFree = key.endsWith(':fx');
  const host = isFree ? 'api-free.deepl.com' : 'api.deepl.com';
  const postData = JSON.stringify({
    text: text.split('\n'),
    target_lang: targetLang,
    preserve_formatting: true
  });
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: host,
      path: '/v2/translate',
      method: 'POST',
      headers: {
        'Authorization': `DeepL-Auth-Key ${key}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      },
      timeout: 9000
    }, (res) => {
      let b = '';
      res.on('data', chunk => b += chunk);
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`DeepL API HTTP ${res.statusCode}`));
        try {
          const json = JSON.parse(b);
          if (Array.isArray(json?.translations)) {
            resolve(json.translations.map(t => t.text));
          } else reject(new Error('Invalid DeepL response'));
        } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('DeepL timeout')); });
    req.write(postData);
    req.end();
  });
}

async function queryDeepLXInstance(text, targetLang) {
  const instances = [
    'https://deeplx.mingming.dev/translate',
    'https://api.deeplx.org/translate',
    'https://deepl.tr1ck.top/translate'
  ];
  for (const endpoint of instances) {
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, source_lang: 'auto', target_lang: targetLang }),
        signal: AbortSignal.timeout(5000)
      });
      if (resp.ok) {
        const json = await resp.json();
        const resText = json?.data || json?.text || (json?.translations && json.translations[0]?.text);
        if (typeof resText === 'string' && resText.trim()) {
          return resText.split('\n');
        }
      }
    } catch (_) {}
  }
  return null;
}

function queryGoogleTranslateFallback(text, to) {
  return new Promise((resolve) => {
    if (!text || !to) return resolve(null);
    const rawTo = String(to).trim();
    const cleanTo = /^(zh-(?:CN|TW)|mni-Mtei)$/i.test(rawTo) ? rawTo : rawTo.split(/[-_]/)[0];
    const postData = 'q=' + encodeURIComponent(text);
    const req = https.request({
      hostname: 'translate.googleapis.com',
      path: `/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(cleanTo)}&dt=t`,
      method: 'POST',
      agent: keepAliveHttpsAgent,
      timeout: 6000,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'Content-Length': Buffer.byteLength(postData),
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36'
      }
    }, (res) => {
      let b = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { b += chunk; });
      res.on('end', () => {
        if (res.statusCode !== 200) return resolve(null);
        try {
          const data = JSON.parse(b);
          if (data && Array.isArray(data[0])) {
            const out = data[0].map(s => s[0] || '').join('');
            return resolve(out.split('\n').map(s => s.trim()));
          }
        } catch (_) {}
        resolve(null);
      });
    });
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.on('error', () => resolve(null));
    req.write(postData);
    req.end();
  });
}

async function callDeepLTranslate(text, toLang, apiKey = '') {
  if (!text || typeof text !== 'string') return null;
  const safeText = text.replace(/\bRiff\b/g, '__RIFF_BRAND__');
  if (!DEEPL_LANG_MAP[toLang]) {
    const googleResult = await queryGoogleTranslateFallback(safeText, toLang);
    const gArr = Array.isArray(googleResult) ? googleResult : (typeof googleResult === 'string' ? googleResult.split('\n') : null);
    if (gArr) {
      return gArr.map(str => { const s = String(str || '').replace(/__RIFF_BRAND__/g, 'Riff').replace(/__RIFF_APP__/g, 'Riff').trim(); return (!s || s.includes('linux.do') || /https?:\/\//i.test(s)) ? '' : s; });
    }
    return null;
  }
  const targetCode = DEEPL_LANG_MAP[toLang];

  let results = null;
  if (apiKey && apiKey.trim()) {
    try {
      results = await queryOfficialDeepLApi(safeText, targetCode, apiKey.trim());
    } catch (err) {
      console.warn('[DeepL] Official API failed, falling back to Google Translate:', err.message);
      results = await queryGoogleTranslateFallback(safeText, toLang);
    }
  } else {
    results = await queryGoogleTranslateFallback(safeText, toLang);
  }

  const resArr = Array.isArray(results) ? results : (typeof results === 'string' ? results.split('\n') : null);
  if (resArr) {
    return resArr.map(str => { const s = String(str || '').replace(/__RIFF_BRAND__/g, 'Riff').replace(/__RIFF_APP__/g, 'Riff').trim(); return (!s || s.includes('linux.do') || /https?:\/\//i.test(s)) ? '' : s; });
  }
  return null;
}

async function handleTranslate(req, res, lines, to = 'en', apiKey = '') {
  if (!Array.isArray(lines) || lines.length === 0) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true, translations: [] }));
  }

  const chunks = [];
  let curChunk = [];
  let curLen = 0;
  for (const line of lines) {
    if (curChunk.length > 0 && curLen + line.length + 1 > 1800) {
      chunks.push(curChunk);
      curChunk = [];
      curLen = 0;
    }
    curChunk.push(line);
    curLen += line.length + 1;
  }
  if (curChunk.length > 0) chunks.push(curChunk);

  const allTranslations = [];
  for (const chunk of chunks) {
    const joined = chunk.join('\n');
    let chunkTrans = await callDeepLTranslate(joined, to, apiKey);
    if (!chunkTrans || chunkTrans.length !== chunk.length) {
      chunkTrans = [];
      for (const line of chunk) {
        if (!line.trim()) {
          chunkTrans.push('');
          continue;
        }
        const single = await callDeepLTranslate(line, to, apiKey);
        chunkTrans.push((single && single[0]) ? single[0] : line);
      }
    }
    allTranslations.push(...chunkTrans);
  }

  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ success: true, translations: allTranslations }));
}

const albumCache = new Map();

function getAlbumCache(key) {
  const entry = albumCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expires) {
    albumCache.delete(key);
    return null;
  }
  return entry.data;
}

function setAlbumCache(key, data) {
  if (albumCache.has(key)) {
    albumCache.delete(key);
  } else if (albumCache.size >= 100) {
    const oldestKey = albumCache.keys().next().value;
    albumCache.delete(oldestKey);
  }
  albumCache.set(key, { data, expires: Date.now() + 15 * 60 * 1000 });
}

function fetchItunesJson(url, timeoutMs = 4500) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let req = null;
    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve(val);
    };
    const timer = setTimeout(() => {
      if (req) {
        try { req.destroy(); } catch (_) {}
      }
      finish(new Error('timeout'));
    }, timeoutMs);
    req = https.get(url, {
      agent: keepAliveHttpsAgentV4,
      headers: { 'User-Agent': 'Mozilla/5.0' },
      timeout: timeoutMs
    }, (res) => {
      if (res.statusCode < 200 || res.statusCode >= 300) {
        res.resume();
        return finish(new Error(`HTTP ${res.statusCode}`));
      }
      let raw = '';
      res.on('data', c => raw += c);
      res.on('end', () => {
        try {
          finish(null, JSON.parse(raw));
        } catch (e) {
          finish(e);
        }
      });
      res.on('error', err => finish(err));
    });
    req.on('timeout', () => {
      try { req.destroy(); } catch (_) {}
      finish(new Error('timeout'));
    });
    req.on('error', err => finish(err));
  });
}

async function handleAlbumSearch(req, res, parsedUrl) {
  const q = (parsedUrl.query.q || '').trim();

  if (!q) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true, albums: [] }));
  }

  const cacheKey = `search:${q.toLowerCase()}`;
  const cached = getAlbumCache(cacheKey);
  if (cached) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(cached));
  }

  const inFlight = albumCache.get(cacheKey);
  if (inFlight?.promise) {
    const outcome = await inFlight.promise;
    res.writeHead(outcome.status, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(outcome.body));
  }

  let resolveSearch;
  const searchPromise = new Promise(resolve => { resolveSearch = resolve; });
  const inFlightEntry = { promise: searchPromise };
  albumCache.set(cacheKey, inFlightEntry);
  let outcome = null;
  const sendResponse = (status, body) => {
    outcome = { status, body };
    resolveSearch(outcome);
    res.writeHead(status, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(body));
  };

  try {
    const albumUrlMatch = q.match(/music\.apple\.com\/(?:[a-z]{2}\/)?album\/(?:[^/]+\/)?(\d+)/i);
    if (albumUrlMatch) {
      const data = await fetchItunesJson(`https://itunes.apple.com/lookup?id=${albumUrlMatch[1]}&entity=album`);
      const results = (data && Array.isArray(data.results)) ? data.results : [];
      const item = results.find(r => r && r.wrapperType === 'collection');
      if (item) {
        const responseData = {
          success: true,
          albums: [{
            id: String(item.collectionId),
            title: item.collectionName || '',
            artist: item.artistName || '',
            year: item.releaseDate ? item.releaseDate.slice(0, 4) : '',
            trackCount: item.trackCount || 0,
            cover: (item.artworkUrl100 || '').replace('100x100', '600x600')
          }]
        };
        setAlbumCache(cacheKey, responseData);
        return sendResponse(200, responseData);
      }
    }

    const cleanQ = q.replace(/\s+-\s+/g, ' ').replace(/\bby\b/gi, ' ').replace(/\s+/g, ' ').trim();
    const urls = [
      `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=album&media=music&limit=25`,
      `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&limit=25`
    ];
    if (cleanQ && cleanQ.toLowerCase() !== q.toLowerCase()) {
      urls.push(`https://itunes.apple.com/search?term=${encodeURIComponent(cleanQ)}&entity=album&media=music&limit=25`);
      urls.push(`https://itunes.apple.com/search?term=${encodeURIComponent(cleanQ)}&media=music&limit=25`);
    }

    const responses = await Promise.all(urls.map(u => fetchItunesJson(u).catch(() => null)));
    const results = [];
    for (const data of responses) {
      if (data && Array.isArray(data.results)) {
        results.push(...data.results);
      }
    }

    const albums = [];
    const seen = new Set();
    const normalize = (s) => (s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

    for (const item of results) {
      if (!item || item.collectionId == null) continue;
      const name = item.collectionName || '';
      if (/\s-\s*Single$/i.test(name)) continue;
      const trackCount = item.trackCount || 0;
      if (trackCount < 4 && !/\s-\s*EP$/i.test(name)) continue;

      const normKey = `${normalize(name)}:${normalize(item.artistName)}`;
      if (seen.has(normKey)) continue;
      seen.add(normKey);

      albums.push({
        id: String(item.collectionId),
        title: name,
        artist: item.artistName || '',
        year: item.releaseDate ? item.releaseDate.slice(0, 4) : '',
        trackCount: trackCount,
        cover: (item.artworkUrl100 || '').replace('100x100', '600x600')
      });
    }

    const words = cleanQ.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(w => w.length > 1);
    const scoreAlbum = (album) => {
      const title = (album.title || '').toLowerCase();
      const artist = (album.artist || '').toLowerCase();
      const full = title + ' ' + artist;
      let score = 0;
      for (const w of words) {
        if (title.includes(w)) score += 15;
        else if (artist.includes(w)) score += 10;
      }
      if (title === cleanQ.toLowerCase() || full === cleanQ.toLowerCase()) score += 50;
      else if (full.includes(cleanQ.toLowerCase()) || cleanQ.toLowerCase().includes(title)) score += 25;
      return score;
    };

    albums.sort((a, b) => scoreAlbum(b) - scoreAlbum(a));
    const responseData = { success: true, albums: albums.slice(0, 12) };
    setAlbumCache(cacheKey, responseData);
    return sendResponse(200, responseData);
  } catch (err) {
    return sendResponse(502, { success: false, error: 'Album service unavailable' });
  } finally {
    if (!outcome) {
      outcome = { status: 502, body: { success: false, error: 'Album service unavailable' } };
      resolveSearch(outcome);
    }
    if (albumCache.get(cacheKey) === inFlightEntry) {
      albumCache.delete(cacheKey);
    }
  }
}

async function handlePlaylistSearch(req, res, parsedUrl) {
  const q = (parsedUrl.query.q || '').trim();
  if (!q) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true, playlists: [] }));
  }

  const playlists = [];
  loadSpotifyAuth();
  if (spotifyAuth && spotifyAuth.token) {
    try {
      const spResp = await spotifyGetWithRetry(`https://api.spotify.com/v1/search?type=playlist&limit=10&q=${encodeURIComponent(q)}`);
      if (spResp && spResp.status >= 200 && spResp.status < 300) {
        const spData = JSON.parse(spResp.body);
        const spItems = spData?.playlists?.items || [];
        for (const item of spItems) {
          if (!item) continue;
          playlists.push({
            id: 'sppl_' + item.id,
            title: item.name || '',
            author: item.owner?.display_name || 'Spotify',
            trackCount: item.tracks?.total || 0,
            cover: item.images?.[0]?.url || '',
            url: item.external_urls?.spotify || ('https://open.spotify.com/playlist/' + item.id),
            source: 'spotify'
          });
        }
      }
    } catch (_) {}
  }

  try {
    const dzUrl = `https://api.deezer.com/search/playlist?q=${encodeURIComponent(q)}&limit=12`;
    const dzData = await httpGetJson(dzUrl, 5000);
    const dzItems = (dzData && Array.isArray(dzData.data)) ? dzData.data : [];
    for (const item of dzItems) {
      if (!item) continue;
      playlists.push({
        id: 'dzpl_' + item.id,
        title: item.title || '',
        author: item.user?.name || 'Playlist',
        trackCount: item.nb_tracks || 0,
        cover: item.picture_xl || item.picture_big || item.picture_medium || '',
        url: item.link || ('https://www.deezer.com/playlist/' + item.id),
        source: 'deezer'
      });
    }
  } catch (_) {}

  res.writeHead(200, { 'Content-Type': 'application/json' });
  return res.end(JSON.stringify({ success: true, playlists }));
}

async function handleAlbumTracks(req, res, parsedUrl) {
  const id = (parsedUrl.query.id || '').trim();
  const title = (parsedUrl.query.title || '').trim();
  const artist = (parsedUrl.query.artist || '').trim();

  if (!id && !title) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: false, error: 'Invalid album id' }));
  }

  const cacheKey = `tracks:${id || (artist + ':' + title)}`;
  const cached = getAlbumCache(cacheKey);
  if (cached) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(cached));
  }

  const inFlight = albumCache.get(cacheKey);
  if (inFlight?.promise) {
    const outcome = await inFlight.promise;
    res.writeHead(outcome.status, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(outcome.body));
  }

  let resolveLookup;
  const lookupPromise = new Promise(resolve => { resolveLookup = resolve; });
  const inFlightEntry = { promise: lookupPromise };
  albumCache.set(cacheKey, inFlightEntry);
  let outcome = null;
  const sendResponse = (status, body) => {
    outcome = { status, body };
    resolveLookup(outcome);
    res.writeHead(status, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(body));
  };

  try {
    let album = null;
    let tracks = [];

    if (id && id.startsWith('gn_alb_')) {
      try {
        const gnAlbumId = id.slice(7);
        const [albMetaRes, albTracksRes] = await Promise.all([
          httpGetJson(`https://genius.com/api/albums/${encodeURIComponent(gnAlbumId)}`, 5000, {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
          }).catch(() => null),
          httpGetJson(`https://genius.com/api/albums/${encodeURIComponent(gnAlbumId)}/tracks?per_page=50`, 5000, {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
          }).catch(() => null)
        ]);
        const gAlb = albMetaRes?.response?.album;
        const gTracks = albTracksRes?.response?.tracks || [];
        if (gTracks.length > 0) {
          const albCover = gAlb?.cover_art_url || gAlb?.cover_art_thumbnail_url || '';
          const albArtist = gAlb?.artist?.name || artist || '';
          tracks = gTracks.map((item, idx) => {
            const s = item?.song || {};
            const sTitle = String(s.title || `Track ${idx + 1}`).trim();
            const sArtist = s.primary_artist?.name || albArtist;
            const sCover = s.song_art_image_thumbnail_url || albCover || '';
            return {
              id: `gn_${s.id || idx}`,
              no: item.number || (idx + 1),
              disc: 1,
              title: sTitle,
              artist: sArtist,
              duration: Number(s.duration) || 0,
              durationMs: (Number(s.duration) || 0) * 1000,
              thumbnail: sCover,
              cover: sCover,
              platform: 'soundcloud',
              fromGenius: true,
              isExplicit: isTextExplicit(sTitle)
            };
          });
          album = {
            id,
            title: gAlb?.name || title || '',
            artist: albArtist,
            year: gAlb?.release_date_components?.year ? String(gAlb.release_date_components.year) : '',
            trackCount: tracks.length,
            cover: albCover
          };
        }
      } catch (_) {}
    }

    if (id && id.startsWith('mb_') && tracks.length === 0) {
      try {
        const rgId = id.slice(3);
        const rgUrl = `https://musicbrainz.org/ws/2/release-group/${encodeURIComponent(rgId)}?inc=releases&fmt=json`;
        const rgData = await httpGetJson(rgUrl, 5000, {
          'User-Agent': 'RiffMusic/1.0.0 (contact@riffmusic.app)',
          'Accept': 'application/json'
        });
        const releases = (rgData && Array.isArray(rgData.releases)) ? rgData.releases : [];
        if (releases.length > 0) {
          const relId = releases[0].id;
          const relUrl = `https://musicbrainz.org/ws/2/release/${encodeURIComponent(relId)}?inc=recordings&fmt=json`;
          const relData = await httpGetJson(relUrl, 5000, {
            'User-Agent': 'RiffMusic/1.0.0 (contact@riffmusic.app)',
            'Accept': 'application/json'
          });
          const media = (relData && Array.isArray(relData.media)) ? relData.media : [];
          const mbTracks = [];
          media.forEach(m => {
            const trks = Array.isArray(m.tracks) ? m.tracks : [];
            trks.forEach(t => {
              if (!t || !t.title) return;
              const dur = t.length ? Math.round(t.length / 1000) : 0;
              mbTracks.push({
                id: `mb_${t.id || t.position}`,
                no: t.position || mbTracks.length + 1,
                disc: m.position || 1,
                title: t.title,
                artist: artist || (t['artist-credit'] && t['artist-credit'][0]?.name) || '',
                duration: dur,
                durationMs: t.length || (dur * 1000),
                thumbnail: `https://coverartarchive.org/release-group/${rgId}/front-250`,
                isExplicit: isTextExplicit(t.title)
              });
            });
          });
          if (mbTracks.length > 0) {
            tracks = mbTracks;
            album = {
              id: id,
              title: title || rgData.title || '',
              artist: artist || '',
              year: rgData['first-release-date'] ? rgData['first-release-date'].slice(0, 4) : '',
              trackCount: tracks.length,
              cover: `https://coverartarchive.org/release-group/${rgId}/front-250`
            };
          }
        }
      } catch (_) {}
    }

    if (id && id.startsWith('ia_') && tracks.length === 0) {
      try {
        const iaId = id.slice(3);
        const iaMetaUrl = `https://archive.org/metadata/${encodeURIComponent(iaId)}/files`;
        const iaData = await httpGetJson(iaMetaUrl, 5000, {
          'User-Agent': 'RiffMusic/1.0.0 (contact@riffmusic.app)',
          'Accept': 'application/json'
        });
        const files = (iaData && Array.isArray(iaData.result)) ? iaData.result : [];
        const audioFiles = files.filter(f => f && (/\.(mp3|m4a|flac|wav|ogg)$/i.test(f.name || '') || /audio/i.test(f.format || '')));
        if (audioFiles.length > 0) {
          tracks = audioFiles.map((f, idx) => {
            const trackTitle = (f.title || f.name || '').replace(/\.[^/.]+$/, '').replace(/^\d+[\s.-]+/, '').trim();
            const dur = Math.round(parseFloat(f.length || '180') || 180);
            return {
              id: `ia_${iaId}_${idx}`,
              no: parseInt(f.track || `${idx + 1}`, 10) || (idx + 1),
              disc: 1,
              title: trackTitle || f.name || `Track ${idx + 1}`,
              artist: f.creator || artist || '',
              duration: dur,
              durationMs: dur * 1000,
              thumbnail: `https://archive.org/services/img/${iaId}`,
              isExplicit: isTextExplicit(trackTitle)
            };
          });
          album = {
            id: id,
            title: title || '',
            artist: artist || '',
            year: '',
            trackCount: tracks.length,
            cover: `https://archive.org/services/img/${iaId}`
          };
        }
      } catch (_) {}
    }

    if (tracks.length === 0 && id && !id.startsWith('mb_') && !id.startsWith('ia_')) {
      try {
        const url = `https://itunes.apple.com/lookup?id=${encodeURIComponent(id)}&entity=song`;
        const data = await fetchItunesJson(url);
        const results = (data && Array.isArray(data.results)) ? data.results : [];
        const albumItem = results.find(r => r && (r.wrapperType === 'collection' || r.collectionType === 'Album'));
        const songTracks = results
          .filter(r => r && (r.wrapperType === 'track' || r.kind === 'song'))
          .map(item => ({
            id: String(item.trackId || ''),
            no: item.trackNumber || 1,
            disc: item.discNumber || 1,
            title: item.trackName || '',
            artist: item.artistName || artist || '',
            duration: Math.round((item.trackTimeMillis || 0) / 1000),
            durationMs: item.trackTimeMillis || 0,
            thumbnail: item.artworkUrl100 ? item.artworkUrl100.replace('100x100', '600x600') : '',
            isExplicit: Boolean(item.trackExplicitness === 'explicit' || isTextExplicit(item.trackName || ''))
          }))
          .sort((a, b) => (a.disc - b.disc) || (a.no - b.no));

        if (songTracks.length > 0) {
          tracks = songTracks;
          album = {
            id: String(albumItem ? albumItem.collectionId : id),
            title: (albumItem && albumItem.collectionName) || title || '',
            artist: (albumItem && albumItem.artistName) || artist || '',
            year: (albumItem && albumItem.releaseDate) ? albumItem.releaseDate.slice(0, 4) : '',
            trackCount: (albumItem && albumItem.trackCount) || tracks.length,
            cover: albumItem ? upgradeArtworkUrl(albumItem.artworkUrl100 || '') : ''
          };
        }
      } catch (_) {}
    }

    if (tracks.length === 0 && id && !id.startsWith('mb_') && !id.startsWith('ia_')) {
      try {
        const dzUrl = `https://api.deezer.com/album/${encodeURIComponent(id)}/tracks?limit=50`;
        const dzData = await new Promise((resolve) => {
          https.get(dzUrl, { headers: { 'User-Agent': 'Mozilla/5.0' }, timeout: 4500 }, (dRes) => {
            let d = '';
            dRes.on('data', c => d += c);
            dRes.on('end', () => {
              try { resolve(JSON.parse(d)); } catch (_) { resolve(null); }
            });
          }).on('error', () => resolve(null));
        });

        if (dzData && Array.isArray(dzData.data) && dzData.data.length > 0) {
          tracks = dzData.data.map((item, idx) => ({
            id: String(item.id || ''),
            no: item.track_position || idx + 1,
            disc: item.disk_number || 1,
            title: item.title || '',
            artist: item.artist?.name || artist || '',
            duration: item.duration || 0,
            durationMs: (item.duration || 0) * 1000,
            thumbnail: item.album?.cover_xl || item.album?.cover_big || item.album?.cover_medium || '',
            isExplicit: Boolean(item.explicit_lyrics || isTextExplicit(item.title || ''))
          })).sort((a, b) => (a.disc - b.disc) || (a.no - b.no));

          album = {
            id: String(id),
            title: title || (tracks[0] && tracks[0].title) || '',
            artist: artist || (tracks[0] && tracks[0].artist) || '',
            year: '',
            trackCount: tracks.length,
            cover: ''
          };
        }
      } catch (_) {}
    }

    if (tracks.length === 0 && (title || artist)) {
      try {
        const term = `${artist || ''} ${title || ''}`.trim();
        const searchUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=25`;
        const searchData = await fetchItunesJson(searchUrl);
        const results = (searchData && Array.isArray(searchData.results)) ? searchData.results : [];
        const songTracks = results
          .filter(r => r && (r.wrapperType === 'track' || r.kind === 'song'))
          .map(item => ({
            id: String(item.trackId || ''),
            no: item.trackNumber || 1,
            disc: item.discNumber || 1,
            title: item.trackName || '',
            artist: item.artistName || artist || '',
            duration: Math.round((item.trackTimeMillis || 0) / 1000),
            durationMs: item.trackTimeMillis || 0,
            thumbnail: item.artworkUrl100 ? item.artworkUrl100.replace('100x100', '600x600') : '',
            isExplicit: Boolean(item.trackExplicitness === 'explicit' || isTextExplicit(item.trackName || ''))
          }))
          .sort((a, b) => (a.disc - b.disc) || (a.no - b.no));

        if (songTracks.length > 0) {
          tracks = songTracks;
          const first = results[0];
          album = {
            id: String(id || (first && first.collectionId) || ''),
            title: title || (first && first.collectionName) || '',
            artist: artist || (first && first.artistName) || '',
            year: (first && first.releaseDate) ? first.releaseDate.slice(0, 4) : '',
            trackCount: tracks.length,
            cover: first ? upgradeArtworkUrl(first.artworkUrl100 || '') : ''
          };
        }
      } catch (_) {}
    }

    if (tracks.length === 0 && (title || artist)) {
      try {
        const query = `${artist || ''} ${title || ''} album`.trim();
        const ytmTracks = await searchYtmTracks(query, 25).catch(() => []);
        if (ytmTracks && ytmTracks.length > 0) {
          tracks = ytmTracks.map((item, idx) => ({
            id: item.id || `yt_${idx}`,
            no: idx + 1,
            disc: 1,
            title: item.title,
            artist: item.artist || artist || '',
            duration: Number(item.duration) || 0,
            durationMs: (Number(item.duration) || 0) * 1000,
            thumbnail: item.thumbnail || '',
            isExplicit: item.isExplicit || false
          }));
          album = album || {
            id,
            title: title || '',
            artist: artist || '',
            year: '',
            trackCount: tracks.length,
            cover: tracks[0]?.thumbnail || ''
          };
        }
      } catch (_) {}
    }

    if (tracks.length > 0) {
      const responseData = { success: true, album: album || { id, title, artist, year: '', trackCount: tracks.length, cover: '' }, tracks };
      setAlbumCache(cacheKey, responseData);
      return sendResponse(200, responseData);
    }

    return sendResponse(404, { success: false, error: 'Failed to load album' });
  } catch (err) {
    return sendResponse(502, { success: false, error: 'Album service unavailable' });
  } finally {
    if (!outcome) {
      outcome = { status: 502, body: { success: false, error: 'Album service unavailable' } };
      resolveLookup(outcome);
    }
    if (albumCache.get(cacheKey) === inFlightEntry) {
      albumCache.delete(cacheKey);
    }
  }
}

let hotPicksCache = { data: null, expires: 0 };

async function handleHotPicks(req, res, parsedUrl) {
  const limit = Math.max(1, Math.min(25, parseInt(parsedUrl.query.limit || '12', 10) || 12));

  if (hotPicksCache.promise) {
    const outcome = await hotPicksCache.promise;
    res.writeHead(outcome.status, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(outcome.body.success ? {
      success: true,
      title: outcome.body.title,
      tracks: outcome.body.tracks.slice(0, limit)
    } : outcome.body));
  }

  if (hotPicksCache.data && Date.now() < hotPicksCache.expires) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      title: hotPicksCache.data.title,
      tracks: hotPicksCache.data.tracks.slice(0, limit)
    }));
  }

  let resolveLookup;
  const lookupPromise = new Promise(resolve => { resolveLookup = resolve; });
  hotPicksCache = { data: null, expires: 0, promise: lookupPromise };
  let outcome = null;
  const sendResponse = (status, body) => {
    outcome = { status, body };
    resolveLookup(outcome);
    res.writeHead(status, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(body));
  };

  try {
    const data = await fetchItunesJson('https://api.deezer.com/chart/0/tracks?limit=40');
    const rawItems = (data && Array.isArray(data.data)) ? data.data : [];
    const candidates = rawItems
      .filter(item => item && item.title && item.artist && item.artist.name)
      .map(item => ({
        artist: item.artist.name,
        title: item.title,
        duration: Number(item.duration) || 0,
        isExplicit: Boolean(item.explicit_lyrics || item.explicit_content_lyrics === 1 || isTextExplicit(item.title))
      }));

    if (candidates.length === 0) {
      return sendResponse(200, { success: false });
    }

    const resolvedTracks = [];
    const seenIds = new Set();
    let cIdx = 0;

    const worker = async () => {
      while (cIdx < candidates.length && resolvedTracks.length < 12) {
        const c = candidates[cIdx++];
        if (!c) break;
        try {
          const track = await resolveCandidate(c);
          if (track && !seenIds.has(track.id)) {
            if (c.isExplicit) track.isExplicit = true;
            seenIds.add(track.id);
            if (resolvedTracks.length < 12) {
              resolvedTracks.push(track);
            }
          }
        } catch (_) {}
      }
    };

    await Promise.all([worker(), worker(), worker(), worker()]);

    if (resolvedTracks.length === 0) {
      return sendResponse(200, { success: false });
    }

    const title = 'Hot picks ' + new Date().getFullYear();
    hotPicksCache = {
      data: { title, tracks: resolvedTracks },
      expires: Date.now() + 60 * 60 * 1000
    };

    return sendResponse(200, {
      success: true,
      title,
      tracks: resolvedTracks
    });
  } catch (err) {
    return sendResponse(200, { success: false });
  } finally {
    if (!outcome) {
      outcome = { status: 200, body: { success: false } };
      resolveLookup(outcome);
    }
    if (hotPicksCache.promise === lookupPromise) {
      hotPicksCache = { data: null, expires: 0 };
    }
  }
}

const DEFAULT_LFM_KEY = '4b4f73bda181868353f9b438604adf52';
const DEFAULT_LFM_SECRET = '716cc0a784bb62835de5bd674e65eb57';

function signLastFmParams(params, secret) {
  const keys = Object.keys(params).filter(k => k !== 'format' && k !== 'callback').sort();
  let sigStr = '';
  for (const k of keys) sigStr += k + String(params[k]);
  sigStr += (secret || DEFAULT_LFM_SECRET);
  return crypto.createHash('md5').update(sigStr, 'utf8').digest('hex');
}

function callLastFmApi(params, secret, method = 'POST') {
  return new Promise((resolve) => {
    const apiKey = params.api_key || DEFAULT_LFM_KEY;
    const apiSecret = secret || DEFAULT_LFM_SECRET;
    const fullParams = { ...params, api_key: apiKey };
    fullParams.api_sig = signLastFmParams(fullParams, apiSecret);
    fullParams.format = 'json';
    const bodyData = new URLSearchParams(fullParams).toString();
    const isGet = method === 'GET';
    const reqPath = isGet ? ('/2.0/?' + bodyData) : '/2.0/';
    const req = https.request({
      hostname: 'ws.audioscrobbler.com',
      path: reqPath,
      method,
      headers: isGet ? { 'User-Agent': 'Riff-Desktop-Player/43.0' } : {
        'User-Agent': 'Riff-Desktop-Player/43.0',
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(bodyData)
      },
      timeout: 10000
    }, (res) => {
      let raw = '';
      res.on('data', chunk => { raw += chunk; });
      res.on('end', () => {
        try { resolve(JSON.parse(raw)); } catch (_) { resolve({ error: 1, message: 'Invalid Last.fm response' }); }
      });
    });
    req.on('error', (e) => resolve({ error: 1, message: e.message }));
    req.on('timeout', () => { req.destroy(); resolve({ error: 1, message: 'Last.fm request timeout' }); });
    if (!isGet) req.write(bodyData);
    req.end();
  });
}

async function handleLastFmRoute(req, res, pathname) {
  let body = {};
  if (req.method === 'POST') {
    body = await new Promise((r) => {
      let d = '';
      req.on('data', c => { if (d.length < 100000) d += c; });
      req.on('end', () => { try { r(JSON.parse(d || '{}')); } catch (_) { r({}); } });
    });
  }
  const hasCustomPair = Boolean(body.apiKey && String(body.apiKey).trim() && body.apiSecret && String(body.apiSecret).trim());
  const apiKey = hasCustomPair ? String(body.apiKey).trim() : DEFAULT_LFM_KEY;
  const apiSecret = hasCustomPair ? String(body.apiSecret).trim() : DEFAULT_LFM_SECRET;

  if (pathname === '/api/lastfm/token') {
    const r = await callLastFmApi({ method: 'auth.getToken', api_key: apiKey }, apiSecret, 'GET');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      success: !!r.token,
      token: r.token || '',
      authUrl: r.token ? ('https://www.last.fm/api/auth/?api_key=' + encodeURIComponent(apiKey) + '&token=' + encodeURIComponent(r.token)) : '',
      error: r.message || ''
    }));
    return;
  }

  if (pathname === '/api/lastfm/session') {
    const r = await callLastFmApi({ method: 'auth.getSession', api_key: apiKey, token: String(body.token || '') }, apiSecret, 'GET');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      success: !!(r.session && r.session.key),
      sessionKey: r.session?.key || '',
      username: r.session?.name || '',
      error: r.message || ''
    }));
    return;
  }

  if (pathname === '/api/lastfm/mobile-session') {
    const r = await callLastFmApi({
      method: 'auth.getMobileSession',
      api_key: apiKey,
      username: String(body.username || '').trim(),
      password: String(body.password || '')
    }, apiSecret, 'POST');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      success: !!(r.session && r.session.key),
      sessionKey: r.session?.key || '',
      username: r.session?.name || '',
      error: r.message || ''
    }));
    return;
  }

  if (pathname === '/api/lastfm/now-playing') {
    if (!body.sk || !body.artist || !body.track) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Missing sk/artist/track' }));
      return;
    }
    const p = { method: 'track.updateNowPlaying', api_key: apiKey, sk: body.sk, artist: body.artist, track: body.track };
    if (body.album) p.album = body.album;
    if (body.duration && Number(body.duration) > 0) p.duration = String(Math.round(Number(body.duration)));
    const r = await callLastFmApi(p, apiSecret, 'POST');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: !r.error, data: r, error: r.message || '' }));
    return;
  }

  if (pathname === '/api/lastfm/scrobble') {
    if (!body.sk || !body.artist || !body.track) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Missing sk/artist/track' }));
      return;
    }
    const p = {
      method: 'track.scrobble',
      api_key: apiKey,
      sk: body.sk,
      'artist[0]': body.artist,
      'track[0]': body.track,
      'timestamp[0]': String(body.timestamp || Math.floor(Date.now() / 1000))
    };
    if (body.album) p['album[0]'] = body.album;
    if (body.duration && Number(body.duration) > 0) p['duration[0]'] = String(Math.round(Number(body.duration)));
    const r = await callLastFmApi(p, apiSecret, 'POST');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: !r.error, data: r, error: r.message || '' }));
    return;
  }
}

let i18nJobRunning = false;
const activeRequests = new Map();
let activeReqSeq = 0;
const LONG_LIVED_ROUTES = new Set([
  '/api/audio-proxy', '/api/lyrics-stream', '/api/local-track', '/api/downloaded-track',
  '/api/library-file', '/api/download', '/api/encode',
  '/api/playlist-import', '/api/spotify-import', '/api/spotify-library', '/api/apple-import', '/api/yandex-import',
  '/api/tiktok-import', '/api/vk-import', '/api/ytm-liked-songs'
]);
setInterval(() => {
  if (activeRequests.size === 0) return;
  try {
    const now = Date.now();
    const stuck = [];
    for (const r of activeRequests.values()) if (now - r.t > 8000) stuck.push(`${r.path} ${Math.round((now - r.t) / 1000)}s${r.sent ? ' (headers sent)' : ' (NO RESPONSE)'}`);
    if (stuck.length) logger.log('warn', `Open requests (${activeRequests.size} total): ` + stuck.slice(0, 12).join(' | '));
  } catch (_) {}
}, 10000).unref();

const server = http.createServer((req, res) => {
  const _reqId = ++activeReqSeq;
  const _reqPath = String(req.url || '').split('?')[0];
  const _rec = { t: Date.now(), path: _reqPath, sent: false };
  activeRequests.set(_reqId, _rec);
  const _done = () => activeRequests.delete(_reqId);
  res.once('close', _done);
  res.once('finish', _done);
  if (!LONG_LIVED_ROUTES.has(_reqPath)) {
    const wd = setTimeout(() => {
      try {
        if (!res.headersSent && !res.writableEnded) {
          logger.log('error', `Watchdog 504: ${_reqPath} did not respond in 25s`);
          res.writeHead(504, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'server timeout' }));
        }
      } catch (_) {}
    }, 25000);
    res.once('close', () => clearTimeout(wd));
    res.once('finish', () => clearTimeout(wd));
  }
  const _wh = res.writeHead.bind(res);
  res.writeHead = (...a) => { if (res.headersSent || res.writableEnded) return res; _rec.sent = true; return _wh(...a); };
  const _end = res.end.bind(res);
  res.end = (...a) => res.writableEnded ? res : _end(...a);
  Promise.resolve(requestHandler(req, res)).catch((err) => {
    try { logger.log('error', 'Request failed: ' + (req.url || '').split('?')[0] + ' - ' + (err && err.message)); } catch (_) {}
    try {
      if (!res.headersSent) { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'internal error' })); }
      else res.destroy();
    } catch (_) {}
  });
});
server.keepAliveTimeout = 60000;
server.headersTimeout = 65000;
async function requestHandler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');

  const requestOrigin = req.headers.origin;
  if (requestOrigin && requestOrigin !== 'null') {
    let originAllowed = false;
    try {
      const originUrl = new URL(requestOrigin);
      originAllowed = originUrl.protocol === 'file:' || originUrl.hostname === '127.0.0.1' || originUrl.hostname === 'localhost' || originUrl.hostname === '::1';
    } catch (e) {
      originAllowed = false;
    }
    if (!originAllowed) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: 'forbidden' }));
    }
  }

  const hostName = (req.headers.host || '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  if (hostName && hostName !== '127.0.0.1' && hostName !== 'localhost' && hostName !== '::1') {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: false, error: 'forbidden' }));
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;

  if (pathname.startsWith('/api/lastfm/')) { handleLastFmRoute(req, res, pathname); return; }

  if (TOKEN_PROTECTED_ROUTES.has(parsedUrl.pathname) && !tokenMatches(req.headers['x-riff-token'])) {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: false, error: 'forbidden' }));
  }

  if (parsedUrl.pathname === '/api/default-settings' && req.method === 'GET') {
    let defaults = {};
    try {
      if (fs.existsSync(DEFAULTS_FILE)) {
        defaults = JSON.parse(fs.readFileSync(DEFAULTS_FILE, 'utf8'));
      }
    } catch (_) {}
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true, defaults, isOwnerEnv: fs.existsSync('/home/rootless') }));
  }

  if (parsedUrl.pathname === '/api/save-default-settings' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => {
      if (res.writableEnded) return;
      body += chunk;
      if (body.length > MAX_BODY_BYTES) {
        body = '';
        req.removeAllListeners('data');
        req.removeAllListeners('end');
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'payload too large' }));
        req.resume();
      }
    });
    req.on('end', () => {
      try {
        const payload = safeJsonParse(body, {});
        const rawDefaults = payload && typeof payload.defaults === 'object' && payload.defaults !== null ? payload.defaults : {};
        const serverExcludedKeys = new Set([
          'devsize_favorites', 'devsize_history', 'devsize_playlists',
          'riff_local_tracks', 'riff_local_files', 'devsize_local_tracks', 'devsize_local_files',
          'riff_saved_albums', 'riff_search_history_v2', 'riff_favorite_artists',
          'riff_unfollowed_artists', 'riff_artist_meta_cache', 'riff_daily_mixes',
          'riff_my_wave_cache', 'riff_trending_cache', 'riff_wave_skips',
          'riff_failed_tracks', 'riff_mix_feedback', 'riff_pinned_tracks',
          'riff_sidebar_pinned_tracks', 'riff_pinned_playlists', 'riff_user_nickname',
          'riff_user_avatar', 'riff_lastfm_sk', 'riff_lastfm_user',
          'riff_spotify_client_id', 'riff_owner_profile_backup',
          'devsize_custom_presets', 'riff_track_trims', 'riff_queue_state',
          'riff_track_art', 'riff_welcome_bg', 'riff_track_renames',
          'riff_last_playback_state', 'riff_sidebar_library_tracks',
          'riff_blocked_tracks', 'riff_top_moments', 'riff_blocked_audio_sources',
          'riff_lottie_lib_cache', 'riff_track_stats',
          'riff_playlist_folders', 'riff_blocked_artists', 'riff_custom_css',
          'riff_custom_css_backup', 'riff_removed_local_paths',
          'riff_sidebar_custom_order', 'riff_rejected_lyrics', 'riff_lyrics_offsets',
          'riff_mobile_themes', 'riff_solar_hud_pos', 'riff_defaults_hash',
          'riff_artist_profile_cache_v1', 'riff_home_discovery_cache',
          'riff_trending_region', 'undefined', 'null'
        ]);
        const cleanDefaults = {};
        for (const [k, v] of Object.entries(rawDefaults)) {
          if (!k || k === 'undefined' || k === 'null') continue;
          if (serverExcludedKeys.has(k)) continue;
          if (k.startsWith('riff_i18n_') || k.startsWith('riff_audio_analysis_') || k.startsWith('riff_cache_') || k.startsWith('riff_artist_profile_cache_') || k.startsWith('riff_trending_') || k.startsWith('riff_search_history_') || k.startsWith('riff_wave_') || k.startsWith('riff_community_playlists_cache_')) continue;
          if (typeof v === 'string' && (v.includes('/home/') || v.includes('/Users/') || v.includes('C:\\Users\\') || v.includes('D:\\Users\\'))) continue;
          cleanDefaults[k] = v;
        }
        fs.writeFileSync(DEFAULTS_FILE, JSON.stringify(cleanDefaults, null, 2), 'utf8');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: true }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: err.message }));
      }
    });
    return;
  }

  if (parsedUrl.pathname === '/api/audio-output-info' && req.method === 'GET') {
    const info = await getSystemAudioOutputInfo();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(info));
  }

  if (parsedUrl.pathname === '/api/check-playlist-unavailable' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => {
      if (res.writableEnded) return;
      body += chunk;
      if (body.length > MAX_BODY_BYTES) {
        body = '';
        req.removeAllListeners('data');
        req.removeAllListeners('end');
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'payload too large' }));
        req.resume();
      }
    });
    req.on('end', async () => {
      try {
        const payload = safeJsonParse(body, {});
        const tracks = Array.isArray(payload.tracks) ? payload.tracks.slice(0, 50) : [];
        const norm = s => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
        const badWords = ['slowed', 'reverb', 'sped up', 'remix', 'cover'];

        const unavailableIds = [];
        let cursor = 0;

        const worker = async () => {
          while (cursor < tracks.length) {
            const t = tracks[cursor++];
            if (!t) break;
            const primArtist = norm(String(t.artist || '').split(/[,;&\/]|feat\.?|ft\.?/i)[0]);
            const tTitle = norm(t.title);
            let hasMatch = false;

            try {
              const artist = t.artist || '';
              const title = t.title || '';
              const searchUrl = 'https://api.deezer.com/search?q=' + encodeURIComponent(artist + ' ' + title) + '&limit=8';
              const resData = await httpGetJson(searchUrl, 4000);
              const items = Array.isArray(resData?.data) ? resData.data : [];

              for (const item of items) {
                if (!item) continue;
                const itemTitleNorm = norm(item.title_short || item.title);
                if (itemTitleNorm !== tTitle) continue;

                const fullItemTitleNorm = norm(item.title);
                const hasForbidden = badWords.some(w => fullItemTitleNorm.includes(w) && !tTitle.includes(w));
                if (hasForbidden) continue;

                const itemArtistNorm = norm(item.artist?.name);
                const artistMatches = itemArtistNorm && primArtist && (itemArtistNorm.includes(primArtist) || primArtist.includes(itemArtistNorm));
                if (!artistMatches) continue;

                const durationMatches = !t.duration || !item.duration || Math.abs(Number(t.duration) - Number(item.duration)) <= 6;
                if (!durationMatches) continue;

                hasMatch = true;
                break;
              }
            } catch (_) {}

            if (!hasMatch && t.id) {
              unavailableIds.push(t.id);
            }
          }
        };

        await Promise.all([worker(), worker(), worker(), worker()]);

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, unavailableIds }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
    });
    return;
  }

  if (parsedUrl.pathname === '/api/devsize-memes' && req.method === 'GET') {
    let files = [];
    try {
      const dir = path.join(__dirname, '../../assets/devsize');
      if (fs.existsSync(dir)) {
        files = fs.readdirSync(dir)
          .filter(f => /\.(png|jpe?g|webp|gif|svg)$/i.test(f))
          .map(f => '../../assets/devsize/' + encodeURIComponent(f));
      }
    } catch (_) {}
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true, files }));
  }

  if (parsedUrl.pathname === '/api/translate' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { if (res.writableEnded) return; body += chunk; if (body.length > MAX_BODY_BYTES) { body = ''; req.removeAllListeners('data'); req.removeAllListeners('end'); res.writeHead(413, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'payload too large' })); req.resume(); } });
    req.on('end', () => {
      const payload = safeJsonParse(body, {});
      const texts = payload.texts || payload.lines || [];
      const targetLang = payload.targetLang || payload.to || 'en';
      const apiKey = String(payload.apiKey || payload.deeplKey || '').trim();
      handleTranslate(req, res, texts, targetLang, apiKey);
    });
    return;
  }

  if (parsedUrl.pathname === '/api/i18n-batch' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => {
      if (res.writableEnded) return;
      body += chunk;
      if (body.length > MAX_BODY_BYTES) {
        body = '';
        req.removeAllListeners('data');
        req.removeAllListeners('end');
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'payload too large' }));
        req.resume();
      }
    });
    req.on('end', async () => {
      const payload = safeJsonParse(body, {});
      const apiKey = String(payload.apiKey || payload.deeplKey || '').trim();
      const target = payload.target || payload.targetLang || payload.to || 'en';
      const texts = Array.isArray(payload.texts) ? payload.texts : [];
      const safeLang = String(target || 'en').replace(/[^a-zA-Z0-9_-]/g, '');
      const langFile = path.join(I18N_DIR, safeLang + '.json');
      let dict = {};
      try { dict = JSON.parse(fs.readFileSync(langFile, 'utf8')); } catch (_) {}
      let dictDirty = false;
      if (safeLang !== 'en') {
        for (const k of Object.keys(dict)) {
          if (dict[k] === k || i18nValueBroken(k, dict[k])) {
            delete dict[k];
            dictDirty = true;
          }
        }
      }
      const langFixes = I18N_FIX[safeLang] || {};
      for (const fk of Object.keys(langFixes)) {
        if (dict[fk] !== langFixes[fk]) {
          dict[fk] = langFixes[fk];
          dictDirty = true;
        }
      }

      const missing = [];
      for (const str of texts) {
        if (typeof str === 'string' && str.trim() && !dict[str] && !missing.includes(str)) {
          missing.push(str);
        }
      }

      if (missing.length > 0) {
        let changed = false;
        if (safeLang === 'en') {
          for (const str of missing) { dict[str] = str; changed = true; }
        } else {
          const batches = [];
          for (let i = 0; i < missing.length; i += 25) {
            batches.push(missing.slice(i, i + 25));
          }
          for (let i = 0; i < batches.length; i += 3) {
            const batchChunk = batches.slice(i, i + 3);
            await Promise.all(batchChunk.map(async (batch) => {
              const joined = batch.map(s => s.replace(/\r?\n+/g, ' ')).join('\n');
              const resLines = await callDeepLTranslate(joined, safeLang, apiKey);
              if (resLines && resLines.length === batch.length) {
                for (let j = 0; j < batch.length; j++) {
                  const tr = (resLines[j] || '').trim();
                  if (tr && tr !== batch[j] && !i18nValueBroken(batch[j], tr)) {
                    dict[batch[j]] = tr;
                    changed = true;
                  }
                }
              } else if (resLines && resLines.length !== batch.length) {
                for (const s of batch) {
                  const single = await callDeepLTranslate(s.replace(/\r?\n+/g, ' '), safeLang, apiKey);
                  const tr = (single && (Array.isArray(single) ? single[0] : single) || '').trim();
                  if (tr && tr !== s && !i18nValueBroken(s, tr)) {
                    dict[s] = tr;
                    changed = true;
                  }
                }
              }
            }));
          }
          Object.assign(dict, I18N_FIX[safeLang] || {});
        }
        if (changed || dictDirty) {
          try { fs.writeFileSync(langFile, JSON.stringify(dict, null, 2), 'utf8'); } catch (_) {}
        }
      } else if (dictDirty) {
        try { fs.writeFileSync(langFile, JSON.stringify(dict, null, 2), 'utf8'); } catch (_) {}
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (safeLang !== 'en' && missing.length > 0 && !texts.some(s => dict[s] && !i18nValueBroken(s, dict[s]))) {
        return res.end(JSON.stringify({ success: false, error: 'Translation failed', translations: [] }));
      }
      res.end(JSON.stringify({ success: true, translations: texts.map(s => (dict[s] && !i18nValueBroken(s, dict[s]) ? dict[s] : '')) }));
    });
    return;
  }

  if (parsedUrl.pathname === '/api/state' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { if (res.writableEnded) return; body += chunk; if (body.length > MAX_BODY_BYTES) { body = ''; req.removeAllListeners('data'); req.removeAllListeners('end'); res.writeHead(413, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'payload too large' })); req.resume(); } });
    req.on('end', () => {
      try {
        const state = JSON.parse(body);
        currentAppState = state;
        broadcastSSE(state);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true }));
      } catch (e) {
        res.writeHead(400); res.end();
      }
    });
    return;
  }

  if (parsedUrl.pathname === '/api/proxy-config' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { if (res.writableEnded) return; body += chunk; if (body.length > MAX_BODY_BYTES) { body = ''; req.removeAllListeners('data'); req.removeAllListeners('end'); res.writeHead(413, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'payload too large' })); req.resume(); } });
    req.on('end', async () => {
      const payload = safeJsonParse(body, {});
      const enabled = Boolean(payload.enabled);
      const proxyUrl = payload.proxyUrl;
      const candidateProxy = enabled ? String(proxyUrl || '').trim() : '';
      if (candidateProxy) {
        const alive = await checkProxyAlive(candidateProxy, 1500);
        serverActiveProxy = alive ? candidateProxy : '';
      } else {
        serverActiveProxy = '';
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true }));
    });
    return;
  }

  if (parsedUrl.pathname === '/api/proxy-test' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { if (res.writableEnded) return; body += chunk; if (body.length > MAX_BODY_BYTES) { body = ''; req.removeAllListeners('data'); req.removeAllListeners('end'); res.writeHead(413, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'payload too large' })); req.resume(); } });
    req.on('end', async () => {
      const payload = safeJsonParse(body, {});
      const proxyUrl = String(payload.proxyUrl || '').trim();
      const t0 = Date.now();
      try {
        await executeYtDlp(['--no-config', '--proxy', proxyUrl, '--simulate', '--no-warnings', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'], 8000);
        const pingMs = Date.now() - t0;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, pingMs }));
      } catch (err) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
    });
    return;
  }

  if (parsedUrl.pathname === '/api/lyrics-stream') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*'
    });
    sseClients.add(res);
    res.write(`data: ${JSON.stringify(currentAppState)}\n\n`);
    req.on('close', () => sseClients.delete(res));
    return;
  }

  if (parsedUrl.pathname === '/api/download') {
    const trackUrl = parsedUrl.query.url || '';
    const trackId = parsedUrl.query.id || '';
    const streamUrl = parsedUrl.query.streamUrl || '';
    const title = parsedUrl.query.title || '';
    const artist = parsedUrl.query.artist || '';
    const format = parsedUrl.query.format || 'mp3';
    const quality = parsedUrl.query.quality || '0';
    const raw = parsedUrl.query.raw === '1' || parsedUrl.query.raw === 'true';
    let start = null;
    if (parsedUrl.query.start !== undefined && parsedUrl.query.start !== '') {
      const n = parseFloat(parsedUrl.query.start);
      if (!isNaN(n)) start = Math.max(0, n);
    }
    let end = null;
    if (parsedUrl.query.end !== undefined && parsedUrl.query.end !== '') {
      const n = parseFloat(parsedUrl.query.end);
      if (!isNaN(n)) end = Math.max(0, n);
    }
    return handleDownload(req, res, trackUrl, title, artist, format, quality, start, end, raw, trackId, streamUrl);
  }

  if (parsedUrl.pathname === '/api/tmp-file') {
    return handleTmpFile(req, res, parsedUrl);
  }

  if (parsedUrl.pathname === '/api/encode' && req.method === 'POST') {
    return handleEncode(req, res, parsedUrl);
  }

  if (parsedUrl.pathname === '/api/brand-icon') {
    return handleBrandIcon(req, res, parsedUrl.query.name || '');
  }

  if (parsedUrl.pathname === '/api/spotify-import') {
    const spotifyUrl = parsedUrl.query.url || '';
    return handleSpotifyImport(req, res, spotifyUrl);
  }

  if (parsedUrl.pathname === '/api/apple-import') {
    const appleUrl = parsedUrl.query.url || '';
    return handleAppleImport(req, res, appleUrl);
  }

  if (parsedUrl.pathname === '/api/yandex-import') {
    const yandexUrl = parsedUrl.query.url || '';
    return handleYandexImport(req, res, yandexUrl);
  }

  if (parsedUrl.pathname === '/api/playlist-import') {
    const playlistUrl = parsedUrl.query.url || '';
    return handlePlaylistImport(req, res, playlistUrl);
  }

  if (parsedUrl.pathname === '/api/tiktok-import') {
    if (req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { if (res.writableEnded) return; body += chunk; if (body.length > MAX_BODY_BYTES) { body = ''; req.removeAllListeners('data'); req.removeAllListeners('end'); res.writeHead(413, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'payload too large' })); req.resume(); } });
      req.on('end', () => {
        const payload = safeJsonParse(body, {});
        const inputUrl = payload.url || parsedUrl.query.url || '';
        return handleTikTokImport(req, res, inputUrl);
      });
      return;
    }
    const inputUrl = parsedUrl.query.url || '';
    return handleTikTokImport(req, res, inputUrl);
  }

  if (parsedUrl.pathname === '/api/vk-import') {
    if (req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { if (res.writableEnded) return; body += chunk; if (body.length > MAX_BODY_BYTES) { body = ''; req.removeAllListeners('data'); req.removeAllListeners('end'); res.writeHead(413, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'payload too large' })); req.resume(); } });
      req.on('end', () => {
        const payload = safeJsonParse(body, {});
        return handleVkImport(req, res, payload);
      });
      return;
    }
    const payload = { url: parsedUrl.query.url || '', text: parsedUrl.query.text || '' };
    return handleVkImport(req, res, payload);
  }

  if (parsedUrl.pathname === '/api/track-cover') {
    const artist = (parsedUrl.query && parsedUrl.query.artist) || '';
    const title = (parsedUrl.query && parsedUrl.query.title) || '';
    const cover = await fetchTrackCoverUrl(artist, title);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: !!cover, cover: cover || '' }));
  }

  if (parsedUrl.pathname === '/api/track-credits') {
    const artist = (parsedUrl.query && parsedUrl.query.artist) || '';
    const title = (parsedUrl.query && parsedUrl.query.title) || '';
    const credits = await fetchTrackCredits(artist, title);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true, credits }));
  }

  if (parsedUrl.pathname === '/api/albums/search') {
    return handleAlbumSearch(req, res, parsedUrl);
  }

  if (parsedUrl.pathname === '/api/playlists/search') {
    return handlePlaylistSearch(req, res, parsedUrl);
  }

  if (parsedUrl.pathname === '/api/albums/tracks' || parsedUrl.pathname === '/api/album' || parsedUrl.pathname === '/api/album-tracks') {
    return handleAlbumTracks(req, res, parsedUrl);
  }

  if (parsedUrl.pathname === '/api/hot') {
    return handleHotPicks(req, res, parsedUrl);
  }

  if (parsedUrl.pathname === '/api/spotify-auth-start') {
    loadSpotifyAuth();
    spotifyAuthLoaded = true;
    const clientId = parsedUrl.query.clientId || '';
    if (!/^[a-f0-9]{32}$/i.test(clientId)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: 'Invalid Client ID' }));
    }
    const verifier = crypto.randomBytes(48).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    const state = crypto.randomBytes(16).toString('hex');
    spotifyAuth = { verifier, state, clientId, token: '', refreshToken: '', expiresAt: 0 };
    spotifyAuthError = '';
    const redirectUri = getSpotifyRedirectUri();
    const authUrl = `https://accounts.spotify.com/authorize?response_type=code&client_id=${encodeURIComponent(clientId)}&scope=${encodeURIComponent(SPOTIFY_SCOPES)}&redirect_uri=${encodeURIComponent(redirectUri)}&state=${encodeURIComponent(state)}&code_challenge_method=S256&code_challenge=${encodeURIComponent(challenge)}`;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true, url: authUrl, redirectUri }));
  }

  if (parsedUrl.pathname === '/api/spotify-callback') {
    const code = parsedUrl.query.code;
    const state = parsedUrl.query.state;
    const errParam = parsedUrl.query.error;
    if (!spotifyAuth.state || !state || state !== spotifyAuth.state) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<!DOCTYPE html><html><body><p>Invalid Spotify login session.</p></body></html>');
    }
    if (errParam || !code) {
      spotifyAuthError = errParam === 'access_denied' ? 'Spotify authorization was denied.' : 'Spotify login failed. Check the Client ID, allowed account and redirect URI.';
      spotifyAuth.state = '';
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<!DOCTYPE html><html><body><p>Spotify login failed. Return to Riff for details.</p></body></html>');
    }
    const redirectUri = getSpotifyRedirectUri();
    try {
      const session = spotifyAuth;
      const tokenResult = await requestSpotifyToken({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: spotifyAuth.clientId, code_verifier: spotifyAuth.verifier });
      if (spotifyAuth !== session) {
        res.writeHead(409, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end('<!DOCTYPE html><html><body><p>Spotify login session changed. Return to Riff and try again.</p></body></html>');
      }
      spotifyAuth.state = '';
      if (tokenResult.status >= 200 && tokenResult.status < 300 && typeof tokenResult.data?.access_token === 'string' && tokenResult.data.access_token) {
        spotifyAuth.token = tokenResult.data.access_token;
        spotifyAuth.refreshToken = typeof tokenResult.data.refresh_token === 'string' ? tokenResult.data.refresh_token : '';
        spotifyAuth.expiresAt = Date.now() + (Number.isFinite(tokenResult.data.expires_in) && tokenResult.data.expires_in > 0 ? tokenResult.data.expires_in : 3600) * 1000;
        if (!spotifyAuth.refreshToken) spotifyAuthError = 'Spotify did not provide a refresh token; reconnect when this session expires.';
        else if (!saveSpotifyAuth()) spotifyAuthError = 'Spotify login could not be saved securely; reconnect after restarting Riff.';
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end('<!DOCTYPE html><html><body><p>Riff is connected to Spotify. You can close this tab.</p></body></html>');
      } else {
        const reason = tokenResult.data?.error_description || tokenResult.data?.error || `HTTP ${tokenResult.status}`;
        spotifyAuthError = `Spotify token exchange failed: ${reason}`;
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end('<!DOCTYPE html><html><body><p>Spotify login failed. Return to Riff for details.</p></body></html>');
      }
    } catch (err) {
      spotifyAuth.state = '';
      spotifyAuthError = `Could not reach Spotify: ${err.message}`;
      res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<!DOCTYPE html><html><body><p>Spotify login failed. Return to Riff for details.</p></body></html>');
    }
  }

  if (parsedUrl.pathname === '/api/spotify-status') {
    loadSpotifyAuth();
    if (spotifyAuth.refreshToken) {
      try { await getSpotifyAccessToken(); }
      catch (e) { spotifyAuthError = e.message; }
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ connected: Boolean(spotifyAuth.token && (!spotifyAuth.expiresAt || Date.now() < spotifyAuth.expiresAt)), error: spotifyAuthError }));
  }

  if (parsedUrl.pathname === '/api/spotify-logout') {
    try { clearStoredSpotifyAuth(); }
    catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: 'Could not remove saved Spotify login' }));
    }
    spotifyAuth = { verifier: '', state: '', clientId: '', token: '', refreshToken: '', expiresAt: 0 };
    spotifyAuthError = '';
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true }));
  }

  if (parsedUrl.pathname === '/api/spotify-library') {
    return handleSpotifyLibrary(req, res, parsedUrl.query);
  }

  if (parsedUrl.pathname === '/api/search') {
    const q = parsedUrl.query.q || '';
    const platform = parsedUrl.query.platform || 'ytmusic';
    const limit = parseInt(parsedUrl.query.limit || '12', 10);
    const offset = parseInt(parsedUrl.query.offset || '0', 10);
    const sort = parsedUrl.query.sort || 'relevance';
    return handleSearch(req, res, q, platform, limit, offset, sort);
  }

  if (parsedUrl.pathname === '/api/vibe' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { if (res.writableEnded) return; body += chunk; if (body.length > MAX_BODY_BYTES) { body = ''; req.removeAllListeners('data'); req.removeAllListeners('end'); res.writeHead(413, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'payload too large' })); req.resume(); } });
    req.on('end', () => {
      const payload = safeJsonParse(body, {});
      handleVibeRecommendations(req, res, payload);
    });
    return;
  }

  if (parsedUrl.pathname === '/api/track-radio' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { if (res.writableEnded) return; body += chunk; if (body.length > MAX_BODY_BYTES) { body = ''; req.removeAllListeners('data'); req.removeAllListeners('end'); res.writeHead(413, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'payload too large' })); req.resume(); } });
    req.on('end', async () => {
      if (res.writableEnded) return;
      try {
        const payload = safeJsonParse(body, {});
        const rawSeedId = String(payload.id || '').trim();
        const cleanArtist = String(payload.artist || '').trim();
        const cleanTitle = String(payload.title || '').trim();
        const maxLimit = Math.min(50, Math.max(5, parseInt(payload.limit, 10) || 25));
        let vid = extractYtIdFromAny(payload.videoId || payload.resolvedYtId || payload.id || payload.url || '');
        if (!vid && (cleanArtist || cleanTitle)) {
          const query = (cleanArtist && cleanTitle) ? `${cleanArtist} - ${cleanTitle}` : (cleanArtist || cleanTitle);
          const resolved = await searchYtmTracks(query, 1).catch(() => []);
          if (resolved && resolved[0] && resolved[0].id) {
            vid = extractYtIdFromAny(resolved[0].id);
          }
        }
        if (!vid) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, tracks: [], error: 'No valid track ID' }));
        }
        const nextData = await ytmNextRequest({
          context: {
            client: {
              clientName: 'WEB_REMIX',
              clientVersion: typeof YTM_CLIENT_VERSION !== 'undefined' ? YTM_CLIENT_VERSION : '1.20250101.01.00',
              hl: 'en',
              gl: 'US'
            }
          },
          videoId: vid,
          playlistId: 'RDAMVM' + vid,
          isAudioOnly: true
        }, 8000).catch(() => null);
        const playlistContents = nextData?.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer?.watchNextTabbedResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.musicQueueRenderer?.content?.playlistPanelRenderer?.contents;
        const seenIds = new Set([vid]);
        if (rawSeedId) seenIds.add(rawSeedId);
        if (payload.avoid && Array.isArray(payload.avoid.ids)) {
          payload.avoid.ids.forEach(x => { if (x) seenIds.add(String(x)); });
        }
        const seenKeys = new Set();
        if (cleanArtist && cleanTitle) {
          seenKeys.add(`${cleanArtist.toLowerCase()}::${cleanTitle.toLowerCase()}`);
        }
        if (payload.avoid && Array.isArray(payload.avoid.keys)) {
          payload.avoid.keys.forEach(k => { if (k) seenKeys.add(String(k).toLowerCase()); });
        }
        const tracks = [];
        if (Array.isArray(playlistContents)) {
          for (const wrap of playlistContents) {
            if (tracks.length >= maxLimit) break;
            const p = wrap?.playlistPanelVideoRenderer || wrap?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer;
            if (!p || !p.videoId) continue;
            if (seenIds.has(p.videoId)) continue;
            const title = (p.title?.runs?.[0]?.text || '').trim();
            const artist = stripYoutubeTopic(p.longBylineText?.runs?.[0]?.text || p.shortBylineText?.runs?.[0]?.text || '').trim();
            const lengthStr = p.lengthText?.runs?.[0]?.text || '';
            const duration = typeof parseYtmDuration === 'function' ? parseYtmDuration(lengthStr) : 0;
            if (!title) continue;
            if (isSpamOrUnofficial(title, duration, artist)) continue;
            const normKey = `${artist.toLowerCase()}::${title.toLowerCase()}`;
            if (artist && seenKeys.has(normKey)) continue;
            seenIds.add(p.videoId);
            if (artist) seenKeys.add(normKey);
            const thumbs = p.thumbnail?.thumbnails || [];
            let thumbnail = (thumbs.length ? thumbs[thumbs.length - 1].url : `https://i.ytimg.com/vi/${p.videoId}/hqdefault.jpg`) || '';
            thumbnail = thumbnail.replace(/=w\d+-h\d+[^&]*$/, '=w544-h544');
            tracks.push({
              id: p.videoId,
              videoId: p.videoId,
              title,
              artist: artist || 'Unknown Artist',
              duration: duration || 0,
              thumbnail,
              url: `https://www.youtube.com/watch?v=${p.videoId}`,
              platform: 'ytmusic'
            });
          }
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, videoId: vid, tracks }));
      } catch (err) {
        if (!res.writableEnded) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, tracks: [], error: (err && err.message) ? err.message : 'Track radio failed' }));
        }
      }
    });
    return;
  }

  if (parsedUrl.pathname === '/api/net-check') {
    const online = await checkNetConnectivity();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ online: Boolean(online) }));
  }

  if (parsedUrl.pathname === '/api/trending') {
    return handleTrending(req, res);
  }

  if (parsedUrl.pathname === '/api/fresh-drops') {
    return handleFreshDrops(req, res);
  }

  if (parsedUrl.pathname === '/api/top-chart') {
    return handleTopChart(req, res);
  }

  if (parsedUrl.pathname === '/api/community-playlists') {
    return handleCommunityPlaylists(req, res);
  }

  if (parsedUrl.pathname === '/api/community-playlist-tracks') {
    const rawId = parsedUrl.query.id || parsedUrl.query.browseId || parsedUrl.query.playlistId || '';
    return handleCommunityPlaylistTracks(req, res, rawId);
  }

  if (parsedUrl.pathname === '/api/ytm-liked-songs') {
    if (!hasYtLoginCookies() && process.versions && process.versions.electron) {
      try {
        const { session } = require('electron');
        if (session && session.defaultSession) {
          await exportSessionCookiesToYtFile(session.defaultSession);
        }
      } catch (_) {}
    }
    if (!hasYtLoginCookies()) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, needAuth: true, tracks: [], error: 'Not logged into YouTube' }));
    }
    try {
      const buildFullYtAuthHeaders = (origin) => {
        try {
          if (!fs.existsSync(YT_COOKIES_FILE)) return getYtAuthHeaders(origin);
          const raw = fs.readFileSync(YT_COOKIES_FILE, 'utf8');
          const cookieMap = new Map();
          for (const line of raw.split('\n')) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#')) continue;
            const parts = trimmed.split('\t');
            if (parts.length >= 7) {
              const domain = parts[0];
              const name = parts[5];
              const val = parts[6];
              if (domain.includes('youtube.com') || domain.includes('google.com')) {
                if (!cookieMap.has(name) || domain.includes('youtube.com')) {
                  cookieMap.set(name, val);
                }
              }
            }
          }
          const sapisid = cookieMap.get('SAPISID') || cookieMap.get('__Secure-3PAPISID') || cookieMap.get('__Secure-1PAPISID') || '';
          if (!sapisid || !cookieMap.size) return getYtAuthHeaders(origin);
          const sapisid1p = cookieMap.get('__Secure-1PAPISID') || sapisid;
          const sapisid3p = cookieMap.get('__Secure-3PAPISID') || sapisid;
          const ts = Math.floor(Date.now() / 1000);
          const h0 = crypto.createHash('sha1').update(`${ts} ${sapisid} ${origin}`).digest('hex');
          const h1 = crypto.createHash('sha1').update(`${ts} ${sapisid1p} ${origin}`).digest('hex');
          const h3 = crypto.createHash('sha1').update(`${ts} ${sapisid3p} ${origin}`).digest('hex');
          const pairs = [];
          for (const [k, v] of cookieMap.entries()) pairs.push(`${k}=${v}`);
          return {
            'Cookie': pairs.join('; '),
            'Authorization': `SAPISIDHASH ${ts}_${h0} SAPISID1PHASH ${ts}_${h1} SAPISID3PHASH ${ts}_${h3}`,
            'Origin': origin,
            'X-Origin': origin,
            'X-Goog-AuthUser': '0'
          };
        } catch (_) {
          return getYtAuthHeaders(origin);
        }
      };

      const tracks = [];
      const seenIds = new Set();
      const readText = (node) => {
        if (!node) return '';
        if (typeof node.simpleText === 'string') return node.simpleText;
        if (Array.isArray(node.runs)) return node.runs.map(r => r.text || '').join('');
        return '';
      };
      const parseDur = (s) => {
        const clean = String(s || '').trim();
        if (!/^\d+(?::\d+)+$/.test(clean)) return 0;
        const parts = clean.split(':').map(n => parseInt(n, 10) || 0);
        if (parts.length === 2) return parts[0] * 60 + parts[1];
        if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
        return 0;
      };
      const findWatchVideoId = (obj, depth = 0) => {
        if (!obj || typeof obj !== 'object' || depth > 16) return '';
        if (obj.watchEndpoint && typeof obj.watchEndpoint.videoId === 'string' && /^[\w-]{11}$/.test(obj.watchEndpoint.videoId)) {
          return obj.watchEndpoint.videoId;
        }
        if (obj.playlistItemData && typeof obj.playlistItemData.videoId === 'string' && /^[\w-]{11}$/.test(obj.playlistItemData.videoId)) {
          return obj.playlistItemData.videoId;
        }
        for (const k of Object.keys(obj)) {
          if (k === 'menu' || k === 'badges' || k === 'thumbnail') continue;
          const found = findWatchVideoId(obj[k], depth + 1);
          if (found) return found;
        }
        return '';
      };
      const usedContinuations = new Set();
      const extractLikedFromJson = (json) => {
        const foundContinuations = [];
        const addCont = (tok) => {
          if (typeof tok === 'string' && tok.length > 8 && !usedContinuations.has(tok) && !foundContinuations.includes(tok)) {
            foundContinuations.push(tok);
          }
        };
        const walk = (node, depth) => {
          if (!node || typeof node !== 'object' || depth > 34) return;
          if (node.nextContinuationData && typeof node.nextContinuationData.continuation === 'string') {
            addCont(node.nextContinuationData.continuation);
          }
          if (node.continuationCommand && typeof node.continuationCommand.token === 'string') {
            addCont(node.continuationCommand.token);
          }
          if (node.continuationItemRenderer && node.continuationItemRenderer.continuationEndpoint) {
            const ep = node.continuationItemRenderer.continuationEndpoint;
            if (ep.continuationCommand && typeof ep.continuationCommand.token === 'string') {
              addCont(ep.continuationCommand.token);
            }
          }
          if (node.musicResponsiveListItemRenderer) {
            const r = node.musicResponsiveListItemRenderer;
            const vid = (r.playlistItemData && r.playlistItemData.videoId)
              || (r.overlay && r.overlay.musicItemThumbnailOverlayRenderer && r.overlay.musicItemThumbnailOverlayRenderer.content && r.overlay.musicItemThumbnailOverlayRenderer.content.musicPlayButtonRenderer && r.overlay.musicItemThumbnailOverlayRenderer.content.musicPlayButtonRenderer.playNavigationEndpoint && r.overlay.musicItemThumbnailOverlayRenderer.content.musicPlayButtonRenderer.playNavigationEndpoint.watchEndpoint && r.overlay.musicItemThumbnailOverlayRenderer.content.musicPlayButtonRenderer.playNavigationEndpoint.watchEndpoint.videoId)
              || (r.doubleTapCommand && r.doubleTapCommand.watchEndpoint && r.doubleTapCommand.watchEndpoint.videoId)
              || findWatchVideoId(r);
            if (vid && /^[\w-]{11}$/.test(vid) && !seenIds.has(vid)) {
              seenIds.add(vid);
              const cols = r.flexColumns || [];
              const runsOf = (i) => (cols[i] && cols[i].musicResponsiveListItemFlexColumnRenderer && cols[i].musicResponsiveListItemFlexColumnRenderer.text && cols[i].musicResponsiveListItemFlexColumnRenderer.text.runs) || [];
              let rawTitle = runsOf(0).map(x => x.text || '').join('').trim();
              if (!rawTitle && cols[0] && cols[0].musicResponsiveListItemFlexColumnRenderer) {
                rawTitle = readText(cols[0].musicResponsiveListItemFlexColumnRenderer.text).trim();
              }
              const segs = [];
              for (let ci = 1; ci < cols.length; ci++) {
                const cRuns = runsOf(ci);
                let cur = [];
                for (const run of cRuns) {
                  if (run.text === ' • ') {
                    const j = cur.join('').trim();
                    if (j) segs.push(j);
                    cur = [];
                  } else {
                    cur.push(run.text || '');
                  }
                }
                const last = cur.join('').trim();
                if (last) segs.push(last);
              }
              const cleanSegs = segs.filter(s => s && !/^(?:song|video|песня|видео|трек)$/i.test(s) && !/views?|plays?|просмотр|likes?/i.test(s));
              let duration = 0;
              const fixed = r.fixedColumns || [];
              if (fixed[0] && fixed[0].musicResponsiveListItemFixedColumnRenderer && fixed[0].musicResponsiveListItemFixedColumnRenderer.text) {
                duration = parseDur(readText(fixed[0].musicResponsiveListItemFixedColumnRenderer.text));
              }
              if (!duration && cleanSegs.length && parseDur(cleanSegs[cleanSegs.length - 1])) {
                duration = parseDur(cleanSegs.pop());
              }
              const rawArtist = String(cleanSegs[0] || 'Unknown Artist').replace(/\s*-\s*Topic$/i, '').trim() || 'Unknown Artist';
              const smart = typeof parseSmartArtistAndTitle === 'function'
                ? parseSmartArtistAndTitle(rawTitle || 'Untitled', rawArtist)
                : { title: rawTitle || 'Untitled', artist: rawArtist };
              const ths = (r.thumbnail && r.thumbnail.musicThumbnailRenderer && r.thumbnail.musicThumbnailRenderer.thumbnail && r.thumbnail.musicThumbnailRenderer.thumbnail.thumbnails) || [];
              const thumb = (typeof normalizeYtmThumb === 'function' ? normalizeYtmThumb(ths) : (ths.length ? ths[ths.length - 1].url : '')) || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
              tracks.push({
                id: vid,
                title: smart.title || rawTitle || 'Untitled',
                artist: smart.artist || rawArtist || 'Unknown Artist',
                duration,
                thumbnail: thumb,
                cover: thumb,
                url: `https://www.youtube.com/watch?v=${vid}`,
                platform: 'ytmusic',
                isExplicit: false,
                isCached: false
              });
            }
            return;
          }
          if (node.playlistVideoRenderer) {
            const v = node.playlistVideoRenderer;
            const vid = (typeof v.videoId === 'string' && /^[\w-]{11}$/.test(v.videoId)) ? v.videoId : findWatchVideoId(v);
            if (vid && !seenIds.has(vid)) {
              seenIds.add(vid);
              const rawTitle = readText(v.title).trim() || 'Untitled';
              const rawArtist = String(readText(v.shortBylineText) || 'Unknown Artist').replace(/\s*-\s*Topic$/i, '').trim() || 'Unknown Artist';
              const smart = typeof parseSmartArtistAndTitle === 'function'
                ? parseSmartArtistAndTitle(rawTitle, rawArtist)
                : { title: rawTitle, artist: rawArtist };
              const duration = v.lengthSeconds ? (parseInt(v.lengthSeconds, 10) || 0) : parseDur(readText(v.lengthText));
              const ths = (v.thumbnail && v.thumbnail.thumbnails) || [];
              const thumb = (typeof normalizeYtmThumb === 'function' ? normalizeYtmThumb(ths) : (ths.length ? ths[ths.length - 1].url : '')) || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
              tracks.push({
                id: vid,
                title: smart.title || rawTitle,
                artist: smart.artist || rawArtist,
                duration,
                thumbnail: thumb,
                cover: thumb,
                url: `https://www.youtube.com/watch?v=${vid}`,
                platform: 'ytmusic',
                isExplicit: false,
                isCached: false
              });
            }
            return;
          }
          if (node.musicTwoRowItemRenderer) {
            const m = node.musicTwoRowItemRenderer;
            const vid = findWatchVideoId(m);
            if (vid && !seenIds.has(vid)) {
              seenIds.add(vid);
              const rawTitle = readText(m.title).trim() || 'Untitled';
              const subText = readText(m.subtitle).trim();
              const subParts = subText.split('•').map(s => s.trim()).filter(s => s && !/^(?:song|video)$/i.test(s));
              const rawArtist = String(subParts[0] || 'Unknown Artist').replace(/\s*-\s*Topic$/i, '').trim() || 'Unknown Artist';
              const ths = (m.thumbnailRenderer && m.thumbnailRenderer.musicThumbnailRenderer && m.thumbnailRenderer.musicThumbnailRenderer.thumbnail && m.thumbnailRenderer.musicThumbnailRenderer.thumbnail.thumbnails) || [];
              const thumb = (typeof normalizeYtmThumb === 'function' ? normalizeYtmThumb(ths) : (ths.length ? ths[ths.length - 1].url : '')) || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
              tracks.push({
                id: vid,
                title: rawTitle,
                artist: rawArtist,
                duration: 0,
                thumbnail: thumb,
                cover: thumb,
                url: `https://www.youtube.com/watch?v=${vid}`,
                platform: 'ytmusic',
                isExplicit: false,
                isCached: false
              });
            }
            return;
          }
          if (Array.isArray(node)) {
            for (const it of node) walk(it, depth + 1);
          } else {
            for (const k of Object.keys(node)) walk(node[k], depth + 1);
          }
        };
        walk(json, 0);
        return foundContinuations;
      };

      const ytmOrigin = 'https://music.youtube.com';
      const ytmHeaders = buildFullYtAuthHeaders(ytmOrigin);
      const ytmCtx = {
        client: {
          clientName: 'WEB_REMIX',
          clientVersion: '1.20241118.01.00',
          hl: 'en',
          gl: 'US'
        }
      };
      const callYtmAuthBrowse = async (payload, contToken = '') => {
        if (!ytmHeaders) return null;
        const q = contToken
          ? `?ctoken=${encodeURIComponent(contToken)}&continuation=${encodeURIComponent(contToken)}&type=next&prettyPrint=false`
          : '?prettyPrint=false';
        const resp = await fetch(`${ytmOrigin}/youtubei/v1/browse${q}`, {
          method: 'POST',
          headers: Object.assign({
            'Content-Type': 'application/json',
            'Referer': `${ytmOrigin}/`,
            'X-Youtube-Client-Name': '67',
            'X-Youtube-Client-Version': '1.20241118.01.00',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
          }, ytmHeaders),
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(10000)
        }).catch(() => null);
        return (resp && resp.ok) ? await resp.json().catch(() => null) : null;
      };
      for (const bId of ['VLLM', 'FEmusic_liked_videos']) {
        if (tracks.length >= 25) break;
        const firstJson = await callYtmAuthBrowse({ context: ytmCtx, browseId: bId });
        if (firstJson) {
          const queue = extractLikedFromJson(firstJson);
          let guard = 0;
          while (queue.length > 0 && guard < 25 && tracks.length < 2500) {
            const cont = queue.shift();
            if (!cont || usedContinuations.has(cont)) continue;
            usedContinuations.add(cont);
            guard++;
            const prevLen = tracks.length;
            const nextJson = await callYtmAuthBrowse({ context: ytmCtx, continuation: cont }, cont);
            if (!nextJson) continue;
            const nextConts = extractLikedFromJson(nextJson);
            if (tracks.length > prevLen) {
              for (const nc of nextConts) {
                if (!usedContinuations.has(nc) && !queue.includes(nc)) queue.push(nc);
              }
            }
          }
        }
      }
      if (tracks.length < 15) {
        const webOrigin = 'https://www.youtube.com';
        const webHeaders = buildFullYtAuthHeaders(webOrigin);
        if (webHeaders) {
          const callWebAuthBrowse = async (payload, contToken = '') => {
            const q = contToken
              ? `?ctoken=${encodeURIComponent(contToken)}&continuation=${encodeURIComponent(contToken)}&type=next&prettyPrint=false`
              : '?prettyPrint=false';
            const webResp = await fetch(`${webOrigin}/youtubei/v1/browse${q}`, {
              method: 'POST',
              headers: Object.assign({
                'Content-Type': 'application/json',
                'Referer': `${webOrigin}/`,
                'X-Youtube-Client-Name': '1',
                'X-Youtube-Client-Version': '2.20241118.01.00',
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
              }, webHeaders),
              body: JSON.stringify(payload),
              signal: AbortSignal.timeout(10000)
            }).catch(() => null);
            return (webResp && webResp.ok) ? await webResp.json().catch(() => null) : null;
          };
          const webCtx = { client: { clientName: 'WEB', clientVersion: '2.20241118.01.00', hl: 'en', gl: 'US' } };
          for (const webBrowseId of ['VLLM', 'FElibrary']) {
            if (tracks.length >= 25) break;
            const webJson = await callWebAuthBrowse({ context: webCtx, browseId: webBrowseId });
            if (webJson) {
              const queue = extractLikedFromJson(webJson);
              let guard = 0;
              while (queue.length > 0 && guard < 25 && tracks.length < 2500) {
                const cont = queue.shift();
                if (!cont || usedContinuations.has(cont)) continue;
                usedContinuations.add(cont);
                guard++;
                const prevLen = tracks.length;
                const nextJson = await callWebAuthBrowse({ context: webCtx, continuation: cont }, cont);
                if (!nextJson) continue;
                const nextConts = extractLikedFromJson(nextJson);
                if (tracks.length > prevLen) {
                  for (const nc of nextConts) {
                    if (!usedContinuations.has(nc) && !queue.includes(nc)) queue.push(nc);
                  }
                }
              }
            }
          }
        }
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        success: true,
        name: 'Liked Songs',
        cover: '../../assets/likedytm.png',
        tracks
      }));
    } catch (err) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        success: false,
        tracks: [],
        error: String((err && err.message) || 'Failed to fetch YouTube Music liked songs')
      }));
    }
  }

  if (parsedUrl.pathname === '/api/youtube-account-info') {
    if (!hasYtLoginCookies() && process.versions && process.versions.electron) {
      try {
        const { session } = require('electron');
        if (session && session.defaultSession) {
          await exportSessionCookiesToYtFile(session.defaultSession);
        }
      } catch (_) {}
    }
    const loggedIn = hasYtLoginCookies();
    const user = loggedIn ? await fetchYoutubeAccountProfileFromCookies() : null;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true, loggedIn, user }));
  }

  if (parsedUrl.pathname === '/api/yt-cookies-from-browser' && req.method === 'POST') {
    const browsers = ['firefox', 'edge', 'chrome', 'brave', 'opera', 'vivaldi', 'chromium'];
    let importedBrowser = '';
    for (const br of browsers) {
      const tmpCookiePath = path.join(DATA_DIR, `.yt-browser-${br}-${Date.now()}.txt`);
      try {
        await executeYtDlp([
          '--cookies-from-browser', br,
          '--cookies', tmpCookiePath,
          '--skip-download',
          '--no-warnings',
          '--playlist-items', '0',
          'https://www.youtube.com'
        ], 12000, { noCookies: true, quiet: true });
      } catch (_) {}
      try {
        if (fs.existsSync(tmpCookiePath)) {
          const txt = fs.readFileSync(tmpCookiePath, 'utf8');
          if (cookieJarHasYtLogin(txt)) {
            fs.copyFileSync(tmpCookiePath, YT_COOKIES_FILE);
            try { fs.unlinkSync(tmpCookiePath); } catch (_) {}
            ytCookieCache = { mtime: -1, valid: false };
            importedBrowser = br;
            if (process.versions && process.versions.electron) {
              try {
                const { session } = require('electron');
                if (session && session.defaultSession) {
                  for (const line of txt.split('\n')) {
                    const trimmed = line.trim();
                    if (!trimmed || trimmed.startsWith('#')) continue;
                    const parts = trimmed.split('\t');
                    if (parts.length >= 7 && (parts[0].includes('youtube.com') || parts[0].includes('google.com'))) {
                      const cleanDom = parts[0].replace(/^\./, '');
                      const isSec = parts[3] === 'TRUE';
                      await session.defaultSession.cookies.set({
                        url: `${isSec ? 'https' : 'http'}://${cleanDom}${parts[2] || '/'}`,
                        domain: parts[0],
                        path: parts[2] || '/',
                        secure: isSec,
                        expirationDate: parseInt(parts[4], 10) || (Math.floor(Date.now() / 1000) + 31536000),
                        name: parts[5],
                        value: parts[6]
                      }).catch(() => {});
                    }
                  }
                }
              } catch (_) {}
            }
            break;
          }
          try { fs.unlinkSync(tmpCookiePath); } catch (_) {}
        }
      } catch (_) {}
    }
    const loggedIn = hasYtLoginCookies();
    const user = loggedIn ? await fetchYoutubeAccountProfileFromCookies() : null;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: Boolean(importedBrowser && loggedIn),
      loggedIn,
      browser: importedBrowser,
      user,
      error: importedBrowser ? '' : 'No active YouTube session found in system browsers (try Firefox, Edge, Brave, or Chrome)'
    }));
  }

  if (parsedUrl.pathname === '/api/artist/meta') {
    const name = (parsedUrl.query.name || '').trim();
    if (!name) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: 'Missing artist name' }));
    }
    const targetNorm = normalizeArtistName(name) || name.toLowerCase();
    const cachedMeta = lruGet(artistMetaCache, targetNorm);
    if (cachedMeta) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: true, meta: cachedMeta }));
    }
    let pending = artistMetaInFlight.get(targetNorm);
    if (!pending) {
      pending = (async () => {
        const [dzRes, gnRes, lfmRes] = await Promise.allSettled([
          resolveDeezerArtistCached(name),
          fetchGeniusArtistArt(name),
          fetchLfmArtistInfoCached(name)
        ]);
        const dzArtist = dzRes.status === 'fulfilled' ? dzRes.value : null;
        const gnArt = gnRes.status === 'fulfilled' ? gnRes.value : null;
        const lfmInfo = lfmRes.status === 'fulfilled' ? lfmRes.value : null;
        let bio = '';
        let monthlyListeners = '';
        let monthlyListenersCount = 0;
        let fans = Number(dzArtist?.nb_fan) || 0;
        if (lfmInfo && lfmInfo.artist) {
          const bioSummary = lfmInfo.artist.bio?.summary || lfmInfo.artist.bio?.content || '';
          if (bioSummary) {
            const cleanBio = bioSummary.replace(/<[^>]*>/g, '').replace(/\s*Read more on Last\.fm.*/i, '').trim();
            if (cleanBio.length > 20) bio = cleanBio;
          }
          const lfmListeners = parseListenerCount(lfmInfo.artist.stats?.listeners || 0);
          if (lfmListeners > 0) {
            fans = Math.max(fans, lfmListeners);
            monthlyListenersCount = lfmListeners;
            monthlyListeners = `${lfmListeners.toLocaleString('en-US')} monthly listeners`;
          }
        }
        const banners = [];
        const seen = new Set();
        const pushImg = (u) => {
          const s = String(u || '').trim();
          if (!s) return;
          const k = s.split('?')[0].toLowerCase();
          if (seen.has(k)) return;
          seen.add(k);
          banners.push(s);
        };
        pushImg(gnArt?.banner);
        pushImg(dzArtist?.picture_xl || dzArtist?.picture_big);
        pushImg(gnArt?.avatar);
        const avatar = dzArtist?.picture_xl || dzArtist?.picture_big || dzArtist?.picture_medium || gnArt?.avatar || banners[0] || '';
        const meta = {
          name: dzArtist?.name || gnArt?.name || name,
          avatar,
          banner: banners[0] || avatar,
          banners,
          bio,
          fans,
          nb_fan: fans,
          monthlyListeners,
          monthlyListenersCount,
          isVerified: fans > 12000
        };
        lruSet(artistMetaCache, targetNorm, meta, 20 * 60 * 1000, 80);
        return meta;
      })().finally(() => {
        artistMetaInFlight.delete(targetNorm);
      });
      artistMetaInFlight.set(targetNorm, pending);
    }
    const meta = await pending;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true, meta }));
  }

  if (parsedUrl.pathname === '/api/artist/albums') {
    const name = (parsedUrl.query.name || '').trim();
    if (!name) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: 'Missing artist name' }));
    }
    const targetNorm = normalizeArtistName(name) || name.toLowerCase();
    const cachedAlbums = lruGet(artistAlbumsCache, targetNorm);
    if (cachedAlbums) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: true, albums: cachedAlbums }));
    }
    let pending = artistAlbumsInFlight.get(targetNorm);
    if (!pending) {
      pending = (async () => {
        const fetchDeezerAlbums = async () => {
          try {
            const dzArtist = await resolveDeezerArtistCached(name);
            if (!dzArtist || !dzArtist.id) return [];
            const albData = await fetchDeezerArtistAlbumsCached(dzArtist.id);
            const rows = Array.isArray(albData?.data) ? albData.data : [];
            return rows.map(a => ({
              id: String(a.id),
              title: String(a.title || '').trim(),
              artist: dzArtist.name || name,
              cover: a.cover_xl || a.cover_big || a.cover_medium || '',
              year: a.release_date ? String(a.release_date).slice(0, 4) : '',
              trackCount: Number(a.nb_tracks) || 0,
              recordType: a.record_type || 'album',
              source: 'deezer'
            })).filter(a => a.title && a.recordType !== 'single' && (a.trackCount === 0 || a.trackCount > 1));
          } catch (_) {
            return [];
          }
        };
        const [dzAlbRes, gnAlbRes] = await Promise.allSettled([
          fetchDeezerAlbums(),
          fetchGeniusArtistAlbums(name)
        ]);
        const combined = [];
        const seenTitles = new Set();
        const addAlb = (a) => {
          if (!a || !a.title) return;
          const key = cleanTitleForMatching(a.title);
          if (!key || seenTitles.has(key)) return;
          seenTitles.add(key);
          combined.push(a);
        };
        if (dzAlbRes.status === 'fulfilled' && Array.isArray(dzAlbRes.value)) {
          dzAlbRes.value.forEach(addAlb);
        }
        if (gnAlbRes.status === 'fulfilled' && Array.isArray(gnAlbRes.value)) {
          gnAlbRes.value.forEach(addAlb);
        }
        if (combined.length === 0) {
          const itAlbums = await fetchArchivedAlbums(name).catch(() => []);
          if (Array.isArray(itAlbums)) itAlbums.forEach(addAlb);
        }
        lruSet(artistAlbumsCache, targetNorm, combined, combined.length > 0 ? 20 * 60 * 1000 : 2 * 60 * 1000, 80);
        return combined;
      })().finally(() => {
        artistAlbumsInFlight.delete(targetNorm);
      });
      artistAlbumsInFlight.set(targetNorm, pending);
    }
    const combined = await pending;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true, albums: combined }));
  }

  if (parsedUrl.pathname === '/api/artist/similar') {
    const name = (parsedUrl.query.name || '').trim();
    if (!name) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: 'Missing artist name' }));
    }
    const targetNorm = normalizeArtistName(name) || name.toLowerCase();
    const cachedSimilar = lruGet(artistSimilarCache, targetNorm);
    if (cachedSimilar) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: true, artists: cachedSimilar }));
    }
    let pending = artistSimilarInFlight.get(targetNorm);
    if (!pending) {
      pending = (async () => {
        const fetchDeezerRelated = async () => {
          try {
            const dzArtist = await resolveDeezerArtistCached(name);
            if (!dzArtist || !dzArtist.id) return [];
            const relData = await httpGetJson(`https://api.deezer.com/artist/${dzArtist.id}/related?limit=14`, 2600);
            const rows = Array.isArray(relData?.data) ? relData.data : [];
            return rows.filter(a => a && a.name && normalizeArtistName(a.name) !== targetNorm).map(a => ({
              name: String(a.name).trim(),
              avatar: a.picture_big || a.picture_medium || a.picture_xl || '',
              fans: Number(a.nb_fan) || 0
            }));
          } catch (_) {
            return [];
          }
        };
        const fetchLfmSimilar = async () => {
          try {
            const lfm = await httpGetJson(`https://ws.audioscrobbler.com/2.0/?method=artist.getsimilar&artist=${encodeURIComponent(name)}&api_key=${LASTFM_ARTIST_API_KEY}&format=json&limit=12`, 2400);
            const rows = Array.isArray(lfm?.similarartists?.artist) ? lfm.similarartists.artist : [];
            return rows.filter(a => a && a.name && normalizeArtistName(a.name) !== targetNorm).map(a => ({
              name: String(a.name).trim(),
              avatar: '',
              fans: 0
            }));
          } catch (_) {
            return [];
          }
        };
        const [dzRelRes, lfmRelRes] = await Promise.allSettled([
          fetchDeezerRelated(),
          fetchLfmSimilar()
        ]);
        const artists = [];
        const seenNames = new Set([targetNorm]);
        const addArtist = (a) => {
          if (!a || !a.name) return;
          const k = normalizeArtistName(a.name);
          if (!k || seenNames.has(k)) return;
          seenNames.add(k);
          artists.push(a);
        };
        if (dzRelRes.status === 'fulfilled' && Array.isArray(dzRelRes.value)) {
          dzRelRes.value.forEach(addArtist);
        }
        if (artists.length < 8 && lfmRelRes.status === 'fulfilled' && Array.isArray(lfmRelRes.value)) {
          lfmRelRes.value.forEach(addArtist);
        }
        const finalList = artists.slice(0, 14);
        lruSet(artistSimilarCache, targetNorm, finalList, finalList.length > 0 ? 20 * 60 * 1000 : 2 * 60 * 1000, 80);
        return finalList;
      })().finally(() => {
        artistSimilarInFlight.delete(targetNorm);
      });
      artistSimilarInFlight.set(targetNorm, pending);
    }
    const finalList = await pending;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true, artists: finalList }));
  }

  if (parsedUrl.pathname === '/api/artist/tracks' || parsedUrl.pathname === '/api/artist') {
    const name = parsedUrl.query.name || '';
    const hintTrack = parsedUrl.query.hintTrack || '';
    if (!name) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: 'Missing artist name' }));
    }
    if (!global._riffInFlightArtistInfo) global._riffInFlightArtistInfo = new Map();
    const dedupKey = `${String(name).trim().toLowerCase()}::${String(hintTrack).trim().toLowerCase()}`;
    let pending = global._riffInFlightArtistInfo.get(dedupKey);
    if (!pending) {
      pending = Promise.resolve().then(() => fetchArtistInfo(name, hintTrack)).finally(() => {
        global._riffInFlightArtistInfo.delete(dedupKey);
      });
      global._riffInFlightArtistInfo.set(dedupKey, pending);
    }
    const info = await pending;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (parsedUrl.pathname === '/api/artist/tracks') {
      return res.end(JSON.stringify({ success: true, artist: info, tracks: Array.isArray(info?.tracks) ? info.tracks : [] }));
    }
    return res.end(JSON.stringify({ success: true, artist: info }));
  }

  if (parsedUrl.pathname === '/api/prefetch') {
    const trackUrl = parsedUrl.query.url || '';
    const trackId = parsedUrl.query.id || '';
    const platform = parsedUrl.query.platform || 'ytmusic';
    prefetchTrack(trackUrl, trackId, platform);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true }));
  }

  if (parsedUrl.pathname === '/api/check-cache') {
    const trackId = parsedUrl.query.id || '';
    const qTitle = parsedUrl.query.title || '';
    const qArtist = parsedUrl.query.artist || '';
    const cleanId = cleanTrackId(trackId);
    let cachedFile = cleanId ? await findCachedFile(cleanId) : null;
    if (!cachedFile && (qTitle || qArtist)) {
      cachedFile = findCachedFileByMeta(qTitle, qArtist);
    }
    const cachedId = cachedFile ? path.basename(cachedFile, path.extname(cachedFile)) : cleanId;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ 
      cached: !!cachedFile,
      cachedId,
      streamUrl: cachedFile ? `http://127.0.0.1:${ACTIVE_PORT}/api/local-track?id=${encodeURIComponent(cachedId)}` : null 
    }));
  }

  if (parsedUrl.pathname === '/api/tools-status' || parsedUrl.pathname === '/api/tools/status') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(require('./tools').toolsStatus()));
  }

  if (parsedUrl.pathname === '/api/tools-install' || parsedUrl.pathname === '/api/tools/install') {
    require('./tools').ensureTools().catch(() => {});
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ started: true }));
  }

  if (parsedUrl.pathname === '/api/tools-cancel' || parsedUrl.pathname === '/api/tools/cancel') {
    const st = require('./tools').cancelToolsInstall();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(Object.assign({ cancelled: true }, st)));
  }

  if (parsedUrl.pathname === '/api/stream-info') {
    const trackUrl = parsedUrl.query.url || '';
    const trackId = parsedUrl.query.id || '';
    const platform = parsedUrl.query.source || parsedUrl.query.platform || 'ytmusic';
    const title = parsedUrl.query.title || '';
    const artist = parsedUrl.query.artist || '';
    const duration = parsedUrl.query.duration || 0;
    const thumbnail = parsedUrl.query.thumbnail || '';
    const rawTimeout = parseInt(parsedUrl.query.timeout, 10);
    const timeoutSec = isNaN(rawTimeout) ? 20 : Math.max(5, Math.min(30, rawTimeout));
    return handleStreamInfo(req, res, trackUrl, trackId, platform, title, artist, duration, thumbnail, timeoutSec);
  }

  if (parsedUrl.pathname === '/api/local-track') {
    const trackId = parsedUrl.query.id || '';
    return handleLocalTrack(req, res, trackId);
  }

  if (parsedUrl.pathname === '/api/downloaded-track') {
    const name = parsedUrl.query.name || '';
    return handleDownloadedTrack(req, res, name);
  }

  if (parsedUrl.pathname === '/api/library-add' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { if (res.writableEnded) return; body += chunk; if (body.length > MAX_BODY_BYTES) { body = ''; req.removeAllListeners('data'); req.removeAllListeners('end'); res.writeHead(413, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'payload too large' })); req.resume(); } });
    req.on('end', () => {
      try {
        const payload = JSON.parse(body || '{}');
        const items = Array.isArray(payload.items) ? payload.items : [];
        const fileRegex = /^local_[a-f0-9]{12}\.[a-z0-9]+$/;
        let addedCount = 0;
        for (const item of items) {
          if (!item || !item.id || !item.file) continue;
          if (!fileRegex.test(item.file)) continue;
          const fullPath = path.join(LIBRARY_DIR, item.file);
          if (!fs.existsSync(fullPath)) continue;

          let rawName = (item.name || '').trim();
          let cleanName = rawName.replace(/^\d+(?:[.\s-]+)\s*/, '').trim() || rawName || 'Untitled';

          const dashIdx = cleanName.indexOf(' - ');
          let artist = 'Unknown artist';
          let title = cleanName;
          if (dashIdx !== -1) {
            artist = cleanName.slice(0, dashIdx).trim() || 'Unknown artist';
            title = cleanName.slice(dashIdx + 3).trim() || cleanName;
          }

          libraryIndex[item.id] = {
            id: item.id,
            file: item.file,
            ext: item.ext || path.extname(item.file).slice(1).toLowerCase(),
            title: title,
            artist: artist,
            duration: 0,
            addedAt: Date.now()
          };
          addedCount++;
        }
        saveLibraryIndex();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, count: addedCount }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
    });
    return;
  }

  if (parsedUrl.pathname === '/api/library-update' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { if (res.writableEnded) return; body += chunk; if (body.length > MAX_BODY_BYTES) { body = ''; req.removeAllListeners('data'); req.removeAllListeners('end'); res.writeHead(413, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'payload too large' })); req.resume(); } });
    req.on('end', () => {
      try {
        const payload = JSON.parse(body || '{}');
        const { id, duration } = payload;
        if (id && libraryIndex[id] && typeof duration === 'number' && !isNaN(duration)) {
          libraryIndex[id].duration = duration;
          saveLibraryIndex();
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
    });
    return;
  }

  if (parsedUrl.pathname === '/api/library') {
    const list = Object.values(libraryIndex)
      .sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0))
      .map(item => ({
        id: item.id,
        platform: 'local',
        title: item.title,
        artist: item.artist,
        duration: Number(item.duration) || 0,
        thumbnail: ''
      }));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(list));
  }

  if (parsedUrl.pathname === '/api/library-file') {
    const trackId = parsedUrl.query.id || '';
    return handleLibraryFile(req, res, trackId);
  }

  if (parsedUrl.pathname === '/api/library-remove' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { if (res.writableEnded) return; body += chunk; if (body.length > MAX_BODY_BYTES) { body = ''; req.removeAllListeners('data'); req.removeAllListeners('end'); res.writeHead(413, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'payload too large' })); req.resume(); } });
    req.on('end', () => {
      try {
        const payload = JSON.parse(body || '{}');
        if (payload.clearAll) {
          try {
            if (fs.existsSync(LIBRARY_DIR)) {
              const files = fs.readdirSync(LIBRARY_DIR);
              for (const f of files) {
                try { fs.unlinkSync(path.join(LIBRARY_DIR, f)); } catch (e) {}
              }
            }
          } catch (e) {}
          libraryIndex = {};
          saveLibraryIndex();
        } else if (Array.isArray(payload.ids)) {
          for (const id of payload.ids) {
            if (id && libraryIndex[id]) {
              const item = libraryIndex[id];
              if (item.file) {
                const fullPath = path.join(LIBRARY_DIR, item.file);
                try {
                  if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
                } catch (e) {}
              }
              delete libraryIndex[id];
            }
          }
          saveLibraryIndex();
        } else {
          const id = payload.id || parsedUrl.query.id || '';
          if (id && libraryIndex[id]) {
            const item = libraryIndex[id];
            if (item.file) {
              const fullPath = path.join(LIBRARY_DIR, item.file);
              try {
                if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
              } catch (e) {}
            }
            delete libraryIndex[id];
            saveLibraryIndex();
          }
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
    });
    return;
  }

  if (parsedUrl.pathname === '/api/image-proxy') {
    const target = parsedUrl.query.url || '';
    if (!/^https?:\/\//i.test(target)) {
      res.writeHead(400);
      return res.end();
    }
    const key = crypto.createHash('sha1').update(target).digest('hex');
    const cachePath = path.join(THUMBNAILS_DIR, `proxy-${key}.img`);
    let buffer = null;
    try {
      if (fs.existsSync(cachePath)) buffer = await fs.promises.readFile(cachePath);
    } catch (e) {}
    let host = '';
    try { host = new URL(target).hostname; } catch (e) {}
    const hostDead = !!host && (thumbHostFails.get(host) || 0) > Date.now();
    if (!buffer && !hostDead) {
      try {
        const r = await fetch(target, {
          signal: AbortSignal.timeout(6000),
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36' }
        });
        if (!r.ok) throw new Error(String(r.status));
        const data = Buffer.from(await r.arrayBuffer());
        if (data.length < 500) throw new Error('empty image');
        buffer = data;
        fs.promises.writeFile(cachePath, data).catch(() => {});
      } catch (e) {
        if (host) thumbHostFails.set(host, Date.now() + 600000);
      }
    }
    if (!buffer && parsedUrl.query.artist && parsedUrl.query.title) {
      const alt = await lookupCoverArt(parsedUrl.query.artist, parsedUrl.query.title);
      if (alt) {
        try { buffer = await fs.promises.readFile(alt); } catch (e) {}
      }
    }
    if (!buffer) {
      res.writeHead(302, { Location: target });
      return res.end();
    }
    res.writeHead(200, { 'Content-Type': imageContentType(buffer), 'Cache-Control': 'public, max-age=31536000' });
    return res.end(buffer);
  }

  if (parsedUrl.pathname === '/api/local-thumbnail') {
    const trackId = parsedUrl.query.id || '';
    const cleanId = cleanTrackId(trackId);
    const thumbPath = path.join(THUMBNAILS_DIR, `${cleanId}.jpg`);
    if (fs.existsSync(thumbPath)) {
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000' });
      return streamFileToResponse(fs.createReadStream(thumbPath), res);
    }
    res.writeHead(404);
    return res.end('Thumbnail not cached');
  }

  if (parsedUrl.pathname === '/api/offline-library') {
    const tracks = [];
    let totalBytes = 0;
    try {
      const files = await fs.promises.readdir(CACHE_DIR);
      const audioExtRegex = /\.(opus|webm|m4a|mp3)$/i;
      for (const file of files) {
        if (audioExtRegex.test(file) && !file.includes('.temp.')) {
          const cleanId = file.replace(audioExtRegex, '');
          const stat = await fs.promises.stat(path.join(CACHE_DIR, file));
          totalBytes += stat.size;
          const meta = trackMetadataIndex[cleanId] || {};
          tracks.push({
            id: meta.id || cleanId,
            cleanId: cleanId,
            resolvedId: meta.resolvedId || (meta.sourceMeta && meta.sourceMeta.id) || '',
            title: meta.title || cleanId,
            artist: meta.artist || 'Unknown artist',
            duration: meta.duration || 0,
            thumbnail: meta.thumbnail || '',
            localThumbnail: fs.existsSync(path.join(THUMBNAILS_DIR, `${cleanId}.jpg`)) ? `http://127.0.0.1:${ACTIVE_PORT}/api/local-thumbnail?id=${cleanId}` : (meta.thumbnail || ''),
            platform: meta.platform || 'youtube',
            isFavorite: Boolean(meta.isFavorite || meta.pinned),
            fileSize: stat.size,
            lastPlayed: meta.lastPlayed || stat.mtimeMs,
            analysis: meta.analysis || null
          });
        }
      }
    } catch (e) {}
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true, count: tracks.length, totalBytes, tracks }));
  }

  if (parsedUrl.pathname === '/api/track-analysis') {
    if (req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { if (res.writableEnded) return; body += chunk; if (body.length > MAX_BODY_BYTES) { body = ''; req.removeAllListeners('data'); req.removeAllListeners('end'); res.writeHead(413, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'payload too large' })); req.resume(); } });
      req.on('end', () => {
        try {
          const payload = JSON.parse(body || '{}');
          const cleanId = cleanTrackId(payload.id || '');
          if (cleanId && payload.analysis) {
            saveTrackMetadata(cleanId, { analysis: payload.analysis });
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true }));
        } catch (e) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: e.message }));
        }
      });
      return;
    }
    const cleanId = cleanTrackId(parsedUrl.query.id || '');
    const meta = trackMetadataIndex[cleanId] || {};
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true, analysis: meta.analysis || null }));
  }

  if (parsedUrl.pathname === '/api/cache-track' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => {
      if (res.writableEnded) return;
      body += chunk;
      if (body.length > MAX_BODY_BYTES) {
        body = '';
        req.removeAllListeners('data');
        req.removeAllListeners('end');
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'payload too large' }));
        req.resume();
      }
    });
    req.on('end', async () => {
      if (res.writableEnded) return;
      try {
        const payload = safeJsonParse(body, {});
        const rawId = String(payload.id || '').trim();
        const resolvedId = String(payload.resolvedId || '').trim();
        const platform = String(payload.platform || 'ytmusic').trim();
        const title = String(payload.title || '').trim();
        const artist = String(payload.artist || '').trim();
        const duration = Number(payload.duration) || 0;
        const thumbnail = String(payload.thumbnail || '').trim();
        const sourceMeta = (payload.sourceMeta && typeof payload.sourceMeta === 'object') ? payload.sourceMeta : null;
        const rawStreamUrl = typeof payload.rawStreamUrl === 'string' ? payload.rawStreamUrl.trim() : '';
        const trackUrl = typeof payload.url === 'string' ? payload.url.trim() : '';
        const shouldCache = Boolean(payload.shouldCache);
        const isFavorite = Boolean(payload.isFavorite);
        const resolveIfMissing = Boolean(payload.resolveIfMissing);
        const quality = String(payload.quality || 'medium').trim() || 'medium';

        const cleanId = cleanTrackId(rawId);
        const resolvedCleanId = cleanTrackId(resolvedId);
        const metaId = getMetaCacheId(artist, title);

        let existingFile = null;
        for (const cid of [cleanId, resolvedCleanId, metaId]) {
          if (!cid) continue;
          existingFile = await findCachedFile(cid);
          if (existingFile) break;
        }
        if (!existingFile && (title || artist)) {
          existingFile = findCachedFileByMeta(title, artist);
        }

        if (existingFile) {
          const existingId = path.basename(existingFile, path.extname(existingFile));
          const now = new Date();
          if (existingId) {
            const metaPatch = { lastPlayed: now.getTime() };
            if (isFavorite) {
              metaPatch.isFavorite = true;
              metaPatch.pinned = true;
            }
            if (resolvedCleanId) metaPatch.resolvedId = resolvedCleanId;
            if (title && !trackMetadataIndex[existingId]?.title) metaPatch.title = title;
            if (artist && !trackMetadataIndex[existingId]?.artist) metaPatch.artist = artist;
            saveTrackMetadata(existingId, metaPatch);
          }
          fs.promises.utimes(existingFile, now, now).catch(() => {});
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: true, cached: true, id: existingId }));
        }

        const primaryId = cleanId || metaId || resolvedCleanId;
        const secondaryId = resolvedCleanId || metaId || cleanId;
        if (shouldCache && primaryId) {
          if (rawStreamUrl && /^https?:\/\//i.test(rawStreamUrl)) {
            enqueueBgCacheTask(primaryId, () => cacheResolvedStreamToDisk(
              rawStreamUrl,
              primaryId,
              secondaryId,
              (sourceMeta && sourceMeta.platform) || platform,
              { title, artist, duration, thumbnail, sourceMeta, isFavorite, pinned: isFavorite, lastPlayed: Date.now() }
            ));
            res.writeHead(200, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ success: true, queued: true, id: primaryId }));
          }
          if (resolveIfMissing) {
            enqueueBgCacheTask(primaryId, async () => {
              let targetRawUrl = '';
              let finalResolvedId = secondaryId || primaryId;
              let finalPlatform = (sourceMeta && sourceMeta.platform) || platform;
              const isScTrack = finalPlatform === 'soundcloud' || (trackUrl && /soundcloud\.com/i.test(trackUrl));
              const ytVid = extractYtIdFromAny(resolvedId) || extractYtIdFromAny(rawId) || extractYtIdFromAny(trackUrl);
              if (isScTrack && (trackUrl || cleanId)) {
                try { targetRawUrl = await fetchDirectSoundCloudStreamServer(trackUrl || cleanId, ''); } catch (_) {}
              } else if (ytVid) {
                try { targetRawUrl = await getVr(ytVid, quality); } catch (_) {}
                finalResolvedId = ytVid;
              }
              if (!targetRawUrl && (artist || title)) {
                const savedSrc = getSavedTrackSource(artist, title);
                if (savedSrc) {
                  if (savedSrc.platform === 'soundcloud' && (savedSrc.url || savedSrc.resolvedId)) {
                    try { targetRawUrl = await fetchDirectSoundCloudStreamServer(savedSrc.url || savedSrc.resolvedId, ''); } catch (_) {}
                    if (targetRawUrl) {
                      finalPlatform = 'soundcloud';
                      finalResolvedId = savedSrc.resolvedId || finalResolvedId;
                    }
                  } else if (isStrictYtVideoId(savedSrc.resolvedId)) {
                    try { targetRawUrl = await getVr(savedSrc.resolvedId, quality); } catch (_) {}
                    if (targetRawUrl) {
                      finalResolvedId = savedSrc.resolvedId;
                    }
                  }
                }
              }
              if (!targetRawUrl && (artist || title)) {
                const qStr = [stripYoutubeTopic(artist), title].filter(Boolean).join(' - ');
                try {
                  const hits = await ytmusicSearch(qStr, { limit: 5, timeoutMs: 2500, maxRetries: 0, fallback: false });
                  const best = Array.isArray(hits) ? hits.find(h => h && isStrictYtVideoId(h.id)) : null;
                  if (best && best.id) {
                    targetRawUrl = await getVr(best.id, quality);
                    if (targetRawUrl) {
                      finalResolvedId = best.id;
                      finalPlatform = 'ytmusic';
                    }
                  }
                } catch (_) {}
              }
              if (targetRawUrl) {
                await cacheResolvedStreamToDisk(
                  targetRawUrl,
                  primaryId,
                  finalResolvedId,
                  finalPlatform,
                  { title, artist, duration, thumbnail, sourceMeta, isFavorite, pinned: isFavorite, lastPlayed: Date.now() }
                );
              }
            });
            res.writeHead(200, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ success: true, queued: true, id: primaryId }));
          }
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: true, queued: false }));
      } catch (err) {
        if (!res.writableEnded) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: err && err.message ? err.message : 'cache error' }));
        }
      }
    });
    return;
  }

  if (parsedUrl.pathname === '/api/save-track-source' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { if (body.length < MAX_BODY_BYTES) body += chunk; });
    req.on('end', () => {
      const payload = safeJsonParse(body, {});
      if (payload.artist || payload.title) {
        saveTrackSource(payload.artist || '', payload.title || '', {
          resolvedId: payload.resolvedId || '',
          url: payload.url || '',
          platform: payload.platform || 'ytmusic',
          sourceMeta: payload.sourceMeta || null
        });
      }
      try { streamUrlCache.clear(); } catch (_) {}
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true }));
    });
    return;
  }

  if (parsedUrl.pathname === '/api/offline-delete' && req.method === 'POST') {
    const trackId = parsedUrl.query.id || '';
    const qTitle = parsedUrl.query.title || '';
    const qArtist = parsedUrl.query.artist || '';
    const cleanId = cleanTrackId(trackId);
    const metaCacheId = getMetaCacheId(qArtist, qTitle);
    const idsToDelete = Array.from(new Set([cleanId, metaCacheId].filter(Boolean)));
    for (const cid of idsToDelete) {
      const p = await findCachedFile(cid);
      try { if (p && fs.existsSync(p)) await fs.promises.unlink(p); } catch (_) {}
      delete trackMetadataIndex[cid];
    }
    const byMetaPath = (qTitle || qArtist) ? findCachedFileByMeta(qTitle, qArtist) : null;
    try { if (byMetaPath && fs.existsSync(byMetaPath)) await fs.promises.unlink(byMetaPath); } catch (_) {}
    if (qTitle || qArtist) {
      deleteSavedTrackSource(qArtist, qTitle);
      for (const [k, v] of Object.entries(trackMetadataIndex)) {
        if (k !== '__sources' && v && v.title === qTitle && v.artist === qArtist) {
          delete trackMetadataIndex[k];
        }
      }
    }
    const thumbPath = cleanId ? path.join(THUMBNAILS_DIR, `${cleanId}.jpg`) : null;
    try { if (thumbPath && fs.existsSync(thumbPath)) await fs.promises.unlink(thumbPath); } catch (_) {}
    try { streamUrlCache.clear(); } catch (_) {}
    try { fs.writeFileSync(METADATA_PATH, JSON.stringify(trackMetadataIndex, null, 2), 'utf-8'); } catch (e) {}
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true }));
  }

  if (parsedUrl.pathname === '/api/clear-offline-library' && req.method === 'POST') {
    try {
      const files = await fs.promises.readdir(CACHE_DIR);
      const audioExtRegex = /\.(opus|webm|m4a|mp3)$/i;
      for (const file of files) {
        if (audioExtRegex.test(file)) {
          try { await fs.promises.unlink(path.join(CACHE_DIR, file)); } catch (e) {}
        }
      }
      const thumbFiles = await fs.promises.readdir(THUMBNAILS_DIR);
      for (const file of thumbFiles) {
        try { await fs.promises.unlink(path.join(THUMBNAILS_DIR, file)); } catch (e) {}
      }
      trackMetadataIndex = {};
      try { fs.writeFileSync(METADATA_PATH, '{}', 'utf-8'); } catch (e) {}
    } catch (e) {}
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true }));
  }

  if (parsedUrl.pathname === '/api/cache-limit') {
    if (req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: true, limitGb: readConfiguredCacheLimitGb() }));
    }
    if (req.method === 'POST') {
      let body = '';
      req.on('data', chunk => {
        if (res.writableEnded) return;
        body += chunk;
        if (body.length > 4096) {
          body = '';
          req.removeAllListeners('data');
          req.removeAllListeners('end');
          res.writeHead(413, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'payload too large' }));
          req.resume();
        }
      });
      req.on('end', async () => {
        if (res.writableEnded) return;
        try {
          const payload = JSON.parse(body || '{}');
          const limitGb = writeConfiguredCacheLimitGb(payload.limitGb);
          await enforceAudioCacheLruCap();
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, limitGb }));
        } catch (e) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: e.message }));
        }
      });
      return;
    }
  }

  if (parsedUrl.pathname === '/api/audio-proxy') {
    const targetUrl = parsedUrl.query.url || '';
    return handleAudioProxy(req, res, targetUrl);
  }

  if (parsedUrl.pathname === '/api/save-custom-lyrics' && req.method === 'POST') {
    const title = parsedUrl.query.title || '';
    const artist = parsedUrl.query.artist || '';
    return handleSaveCustomLyrics(req, res, title, artist);
  }

  if (parsedUrl.pathname === '/api/lyrics-words') {
    const title = parsedUrl.query.title || '';
    const artist = parsedUrl.query.artist || '';
    const duration = parseFloat(parsedUrl.query.duration) || 0;
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'application/json');
    try {
      const wordRes = await fetchWordLevelLyrics(title, artist, duration);
      if (wordRes && Array.isArray(wordRes.lines) && wordRes.lines.length > 0) {
        res.writeHead(200);
        return res.end(JSON.stringify({ success: true, lines: wordRes.lines, provider: normalizeLyricsProvider(wordRes.provider) }));
      }
    } catch (_) {}
    res.writeHead(200);
    return res.end(JSON.stringify({ success: false, lines: [], provider: '' }));
  }

  if (parsedUrl.pathname === '/api/save-fetched-lyrics' && req.method === 'POST') {
    return handleSaveFetchedLyrics(req, res);
  }

  if (parsedUrl.pathname === '/api/clear-lyrics-cache') {
    const title = parsedUrl.query.title || '';
    const artist = parsedUrl.query.artist || '';
    const source = parsedUrl.query.source || 'auto';
    return handleClearLyricsCache(req, res, title, artist, source);
  }

  if (parsedUrl.pathname === '/api/lyrics-candidates') {
    return handleLyricsCandidates(req, res, parsedUrl.query || {});
  }

  if (parsedUrl.pathname === '/api/lyrics') {
    const title = parsedUrl.query.title || '';
    const artist = parsedUrl.query.artist || '';
    const allowOnline = parsedUrl.query.online !== '0';
    const source = parsedUrl.query.source || 'auto';
    const duration = parseFloat(parsedUrl.query.duration) || 0;
    const bust = parsedUrl.query.bust === '1' || parsedUrl.query.bust === 'true';
    return handleLyrics(req, res, title, artist, allowOnline, source, duration, bust);
  }

  res.writeHead(404);
  res.end('Not found');
}

function startServer(port = PORT) {
  const scheduleWarmups = () => {
    const t = setTimeout(() => {
      getYtVisitorData().catch(() => {});
      refreshSoundCloudClientId(false).catch(() => {});
      scheduleSilentYtDlpUpdate(3500);
    }, 25);
    if (t && typeof t.unref === 'function') t.unref();
  };
  if (server.listening) {
    const address = server.address();
    return Promise.resolve(address && typeof address === 'object' ? address.port : port);
  }
  return new Promise((resolve, reject) => {
    server.listen(port, '127.0.0.1', () => {
      const p = server.address().port;
      ACTIVE_PORT = p;
      try { logger.log('info', `server.js build fix9 listening on ${p} (ACTIVE_PORT)`); } catch (_) {}
      console.log(`devsize internal server running on http://127.0.0.1:${p}`);
      scheduleWarmups();
      resolve(p);
    }).on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        server.listen(0, '127.0.0.1', () => {
          const p = server.address().port;
          ACTIVE_PORT = p;
          try { logger.log('warn', `server.js build fix9: port ${PORT} busy, fallback to ${p}`); } catch (_) {}
          console.log(`devsize internal server running on fallback port http://127.0.0.1:${p}`);
          scheduleWarmups();
          resolve(p);
        });
      } else {
        reject(err);
      }
    });
  });
}

function stopServer() {
  killAllChildProcesses();
  try { keepAliveHttpAgent.destroy(); } catch (_) {}
  try { keepAliveHttpsAgent.destroy(); } catch (_) {}
  try { if (typeof keepAliveHttpsAgentV4 !== 'undefined') keepAliveHttpsAgentV4.destroy(); } catch (_) {}
  try { if (typeof keepAliveHttpsAgentV6 !== 'undefined') keepAliveHttpsAgentV6.destroy(); } catch (_) {}
  if (!server.listening) return Promise.resolve();
  return new Promise((resolve, reject) => {
    try { if (typeof server.closeAllConnections === 'function') server.closeAllConnections(); } catch (_) {}
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

module.exports = { startServer, stopServer, killAllChildProcesses, PORT, getServerToken, resolveYtDlpBinary, scheduleSilentYtDlpUpdate, fetchLyricsDirect, fetchLrcLib, fetchGeniusLyrics, fetchGeniusCandidates, fetchNetEaseWords, fetchWordLevelLyrics, fetchLyricsPlusWords, fetchAmllTtmlWords, fetchMusixmatchRichsyncWords, fetchQQMusicWords, fetchKugouWords, parseTtmlLyrics, normalizeLyricsProvider, fetchKugouLyrics, fetchMusixmatchLyrics, fetchNeteaseLyrics, fetchSoundCloudSearch, ytmusicSearch, parseYrc, cleanSearchResults, scoreStreamCandidate };

if (require.main === module) {
  startServer();
}