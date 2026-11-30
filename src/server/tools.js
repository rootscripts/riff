const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { IS_WIN, BIN_DIR, resolveBinary, clearBinaryCache } = require('../shared/platform');
const logger = require('../shared/logger');

const state = { status: 'idle', tool: '', percent: 0, downloadedBytes: 0, totalBytes: 0, error: '', ffmpegError: '' };
const STAMP = path.join(BIN_DIR, '.ytdlp-update-stamp');
let simulateMissingActive = process.env.RIFF_SIMULATE_MISSING_TOOLS === '1';
let activeAbortController = null;
const activeRequests = new Set();
const activeTempFiles = new Set();
const toolBytes = {
  ytdlp: { downloaded: 0, total: 0 },
  ffmpeg: { downloaded: 0, total: 0 }
};

function setSimulateMissingTools(enabled) {
  simulateMissingActive = !!enabled;
}

function createAbortError() {
  const err = new Error('Download cancelled');
  err.name = 'AbortError';
  return err;
}

function syncCombinedProgress() {
  const dl = (toolBytes.ytdlp.downloaded || 0) + (toolBytes.ffmpeg.downloaded || 0);
  const tot = (toolBytes.ytdlp.total || 0) + (toolBytes.ffmpeg.total || 0);
  state.downloadedBytes = dl;
  state.totalBytes = tot;
  state.percent = tot > 0 ? Math.min(99, Math.floor((dl / tot) * 100)) : 0;
}

function cleanupTempFiles() {
  for (const p of Array.from(activeTempFiles)) {
    try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {}
  }
  activeTempFiles.clear();
}

function ytDlpAsset() {
  const a = process.arch;
  if (IS_WIN) return a === 'arm64' ? 'yt-dlp_arm64.exe' : a === 'ia32' ? 'yt-dlp_x86.exe' : 'yt-dlp.exe';
  if (process.platform === 'darwin') return 'yt-dlp_macos';
  return a === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux';
}

function ffmpegAsset() {
  const a = process.arch === 'arm64' ? 'arm64' : '64';
  if (IS_WIN) return { name: `ffmpeg-master-latest-win${a}-gpl.zip` };
  if (process.platform === 'linux') return { name: `ffmpeg-master-latest-linux${a}-gpl.tar.xz` };
  return null;
}

function get(url, redirects = 6, extraHeaders = {}, signal = null) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(createAbortError());
    let settled = false;
    const req = https.get(url, {
      headers: Object.assign({ 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Riff/43.1' }, extraHeaders),
      timeout: 25000
    }, (res) => {
      activeRequests.delete(req);
      if (signal) signal.removeEventListener('abort', onAbort);
      if (settled) {
        res.destroy();
        return;
      }
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
        res.resume();
        settled = true;
        return resolve(get(new URL(res.headers.location, url).toString(), redirects - 1, extraHeaders, signal));
      }
      if (res.statusCode !== 200 && res.statusCode !== 206) {
        res.resume();
        settled = true;
        return reject(new Error(`HTTP ${res.statusCode} for ${url}`));
      }
      settled = true;
      resolve(res);
    });
    const onAbort = () => {
      activeRequests.delete(req);
      if (!settled) {
        settled = true;
        try { req.destroy(createAbortError()); } catch (_) {}
        reject(createAbortError());
      }
    };
    activeRequests.add(req);
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    req.on('timeout', () => { req.destroy(new Error('Request timeout')); });
    req.on('error', (err) => {
      activeRequests.delete(req);
      if (signal) signal.removeEventListener('abort', onAbort);
      if (!settled) {
        settled = true;
        reject(signal && signal.aborted ? createAbortError() : err);
      }
    });
  });
}

async function getText(url, signal = null) {
  const res = await get(url, 6, {}, signal);
  return new Promise((resolve, reject) => {
    let out = '';
    let settled = false;
    const onAbort = () => {
      if (!settled) {
        settled = true;
        try { res.destroy(); } catch (_) {}
        reject(createAbortError());
      }
    };
    if (signal) {
      if (signal.aborted) return onAbort();
      signal.addEventListener('abort', onAbort, { once: true });
    }
    res.setEncoding('utf8');
    res.on('data', (chunk) => { out += chunk; });
    res.on('end', () => {
      if (signal) signal.removeEventListener('abort', onAbort);
      if (!settled) { settled = true; resolve(out); }
    });
    res.on('error', (err) => {
      if (signal) signal.removeEventListener('abort', onAbort);
      if (!settled) { settled = true; reject(signal && signal.aborted ? createAbortError() : err); }
    });
  });
}

async function downloadToolFile(url, dest, toolKey, signal = null, baseOffset = 0) {
  if (signal && signal.aborted) throw createAbortError();
  activeTempFiles.add(dest);
  const res = await get(url, 6, {}, signal);
  const len = parseInt(res.headers['content-length'] || '0', 10) || 0;
  if (toolKey && toolBytes[toolKey] && len > 0) {
    toolBytes[toolKey].total = baseOffset + len;
    syncCombinedProgress();
  }
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const out = fs.createWriteStream(dest);
    let localBytes = 0;
    let settled = false;
    const cleanup = () => {
      if (signal) signal.removeEventListener('abort', onAbort);
      try { res.destroy(); } catch (_) {}
      try { out.destroy(); } catch (_) {}
      try { fs.rmSync(dest, { force: true }); } catch (_) {}
      activeTempFiles.delete(dest);
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };
    const onAbort = () => fail(createAbortError());
    if (signal) {
      if (signal.aborted) return onAbort();
      signal.addEventListener('abort', onAbort, { once: true });
    }
    res.on('data', (chunk) => {
      if (settled) return;
      hash.update(chunk);
      localBytes += chunk.length;
      if (toolKey && toolBytes[toolKey]) {
        toolBytes[toolKey].downloaded = baseOffset + localBytes;
        syncCombinedProgress();
      }
    });
    res.on('error', (err) => fail(signal && signal.aborted ? createAbortError() : err));
    res.on('aborted', () => fail(signal && signal.aborted ? createAbortError() : new Error('Connection aborted')));
    out.on('error', (err) => fail(err));
    out.on('finish', () => {
      if (signal) signal.removeEventListener('abort', onAbort);
      if (settled) return;
      if (signal && signal.aborted) return fail(createAbortError());
      settled = true;
      resolve(hash.digest('hex'));
    });
    res.pipe(out);
  });
}

function runAbortable(cmd, args, timeoutMs = 180000, signal = null) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(createAbortError());
    const p = spawn(cmd, args, { windowsHide: true });
    let settled = false;
    let errText = '';
    const timer = timeoutMs > 0 ? setTimeout(() => {
      try { p.kill('SIGKILL'); } catch (_) {}
      if (!settled) { settled = true; reject(new Error(`${cmd} timed out`)); }
    }, timeoutMs) : null;
    const onAbort = () => {
      if (timer) clearTimeout(timer);
      try { p.kill('SIGKILL'); } catch (_) {}
      if (!settled) { settled = true; reject(createAbortError()); }
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    if (p.stderr) p.stderr.on('data', (d) => { errText += String(d); });
    p.on('error', (err) => {
      if (timer) clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      if (!settled) { settled = true; reject(err); }
    });
    p.on('close', (code) => {
      if (timer) clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      if (settled) return;
      settled = true;
      if (signal && signal.aborted) return reject(createAbortError());
      if (code === 0) resolve();
      else reject(new Error(errText.trim() || `${cmd} exited with ${code}`));
    });
  });
}

async function downloadFile(url, dest) {
  try { fs.rmSync(dest, { force: true }); } catch (_) {}
  let lastErr = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    let existingBytes = 0;
    try {
      if (fs.existsSync(dest)) existingBytes = fs.statSync(dest).size;
    } catch (_) {}
    try {
      const headers = existingBytes > 0 ? { Range: `bytes=${existingBytes}-` } : {};
      const res = await get(url, 6, headers);
      const isPartial = res.statusCode === 206;
      if (!isPartial && existingBytes > 0) {
        existingBytes = 0;
        try { fs.rmSync(dest, { force: true }); } catch (_) {}
      }
      const contentLen = Number(res.headers['content-length']) || 0;
      const total = contentLen ? (existingBytes + contentLen) : 0;
      let done = existingBytes;
      await new Promise((resolve, reject) => {
        const out = fs.createWriteStream(dest, { flags: isPartial ? 'a' : 'w' });
        res.on('data', (c) => {
          done += c.length;
          if (total) state.percent = Math.min(99, Math.round((done / total) * 100));
        });
        res.on('error', reject);
        out.on('error', reject);
        out.on('finish', resolve);
        res.pipe(out);
      });
      state.percent = 100;
      const fileBuf = await fs.promises.readFile(dest);
      return crypto.createHash('sha256').update(fileBuf).digest('hex');
    } catch (err) {
      lastErr = err;
      await new Promise(r => setTimeout(r, 1200 * (attempt + 1)));
    }
  }
  try {
    const curlBin = IS_WIN ? 'curl.exe' : 'curl';
    await run(curlBin, ['-L', '--fail', '--retry', '5', '--retry-delay', '2', '-C', '-', '-A', 'Mozilla/5.0', '-o', dest, url], 600000);
    state.percent = 100;
    const fileBuf = await fs.promises.readFile(dest);
    return crypto.createHash('sha256').update(fileBuf).digest('hex');
  } catch (_) {
    throw lastErr || new Error('Download failed');
  }
}

function expectedHash(sums, fileName) {
  for (const line of sums.split(/\r?\n/)) {
    const m = line.trim().match(/^([a-f0-9]{64})\s+\*?(?:\.\/)?(.+)$/i);
    if (m && m[2].trim() === fileName) return m[1].toLowerCase();
  }
  return null;
}

function run(cmd, args, timeoutMs = 600000) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { windowsHide: true });
    let err = '';
    const t = setTimeout(() => { p.kill(); reject(new Error(`${cmd} timed out`)); }, timeoutMs);
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => {
      clearTimeout(t);
      try { logger.error(`${cmd} spawn error`, e); } catch (_) {}
      reject(e);
    });
    p.on('close', (code) => {
      clearTimeout(t);
      if (code === 0) {
        resolve();
      } else {
        const lastStderr = (err || '').split('\n').slice(-20).join('\n');
        try { logger.error(`${cmd} exited with ${code}`, new Error(lastStderr)); } catch (_) {}
        reject(new Error(err || `${cmd} exited with ${code}`));
      }
    });
  });
}

function findFile(dir, fileName) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const hit = findFile(full, fileName);
      if (hit) return hit;
    } else if (entry.name === fileName) return full;
  }
  return null;
}

async function safeMoveBinary(tmp, target) {
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      try {
        fs.renameSync(tmp, target);
        return;
      } catch (_) {
        fs.copyFileSync(tmp, target);
        try { fs.rmSync(tmp, { force: true }); } catch (_) {}
        return;
      }
    } catch (err) {
      lastErr = err;
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 500));
      }
    }
  }
  throw lastErr || new Error(`Failed to move binary from ${tmp} to ${target}`);
}

async function tryWingetInstall(pkgId) {
  if (!IS_WIN) return false;
  const winget = resolveBinary('winget') || 'winget';
  try {
    await run(winget, [
      'install',
      '--id', pkgId,
      '-e',
      '--accept-source-agreements',
      '--accept-package-agreements',
      '--silent',
      '--disable-interactivity'
    ], 180000);
    return true;
  } catch (err) {
    try { logger.error(`WinGet install failed for ${pkgId}`, err); } catch (_) {}
    return false;
  }
}

async function installYtDlp(signal = null, opts = {}) {
  const asset = ytDlpAsset();
  const base = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download';
  const sums = await getText(`${base}/SHA2-256SUMS`, signal);
  const want = expectedHash(sums, asset);
  if (!want) throw new Error(`No checksum published for ${asset}`);
  const target = path.join(BIN_DIR, IS_WIN ? 'yt-dlp.exe' : 'yt-dlp');
  const tmp = opts.dryRun ? path.join(os.tmpdir(), `riff-sim-${Date.now()}-${asset}`) : `${target}.download`;
  const got = await downloadToolFile(`${base}/${asset}`, tmp, 'ytdlp', signal);
  if (got !== want) {
    try { fs.rmSync(tmp, { force: true }); } catch (_) {}
    activeTempFiles.delete(tmp);
    throw new Error('yt-dlp checksum mismatch');
  }
  if (opts.dryRun) {
    try { fs.rmSync(tmp, { force: true }); } catch (_) {}
    activeTempFiles.delete(tmp);
    return;
  }
  if (!IS_WIN) fs.chmodSync(tmp, 0o755);
  await safeMoveBinary(tmp, target);
  activeTempFiles.delete(tmp);
}

async function installFfmpeg(signal = null, opts = {}) {
  const asset = ffmpegAsset();
  if (process.platform === 'darwin' && !asset) {
    await installFfmpegMac(signal, opts);
    return;
  }
  if (!asset) throw new Error('No ffmpeg build for this system. Install ffmpeg with your package manager (for macOS: brew install ffmpeg).');
  const base = 'https://github.com/yt-dlp/FFmpeg-Builds/releases/latest/download';
  const sums = await getText(`${base}/checksums.sha256`, signal);
  const want = expectedHash(sums, asset.name);
  if (!want) throw new Error(`No checksum published for ${asset.name}`);
  const archive = path.join(os.tmpdir(), `riff-${opts.dryRun ? `sim-${Date.now()}-` : ''}${asset.name}`);
  const got = await downloadToolFile(`${base}/${asset.name}`, archive, 'ffmpeg', signal);
  if (got !== want) {
    try { fs.rmSync(archive, { force: true }); } catch (_) {}
    activeTempFiles.delete(archive);
    throw new Error('ffmpeg checksum mismatch');
  }
  if (opts.dryRun) {
    try { fs.rmSync(archive, { force: true }); } catch (_) {}
    activeTempFiles.delete(archive);
    return;
  }
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'riff-ffmpeg-'));
  activeTempFiles.add(work);
  try {
    if (IS_WIN) {
      try {
        await runAbortable('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `[System.IO.Compression.ZipFile]::ExtractToDirectory('${archive.replace(/'/g, "''")}', '${work.replace(/'/g, "''")}')`], 180000, signal);
      } catch (psErr) {
        if (signal && signal.aborted) throw createAbortError();
        try {
          await runAbortable('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -LiteralPath '${archive.replace(/'/g, "''")}' -DestinationPath '${work.replace(/'/g, "''")}' -Force`], 180000, signal);
        } catch (_) {
          if (signal && signal.aborted) throw createAbortError();
          const sys32Tar = 'C:\\Windows\\System32\\tar.exe';
          const tarCmd = fs.existsSync(sys32Tar) ? sys32Tar : 'tar.exe';
          await runAbortable(tarCmd, ['-xf', archive, '-C', work], 180000, signal);
        }
      }
    } else {
      await runAbortable('tar', ['-xf', archive, '-C', work], 180000, signal);
    }
    if (signal && signal.aborted) throw createAbortError();
    for (const name of ['ffmpeg', 'ffprobe']) {
      const exe = IS_WIN ? `${name}.exe` : name;
      const src = findFile(work, exe);
      if (!src) throw new Error(`${exe} not found inside the archive`);
      const dest = path.join(BIN_DIR, exe);
      fs.copyFileSync(src, dest);
      if (!IS_WIN) fs.chmodSync(dest, 0o755);
    }
  } finally {
    try { fs.rmSync(work, { recursive: true, force: true }); } catch (_) {}
    try { fs.rmSync(archive, { force: true }); } catch (_) {}
    activeTempFiles.delete(work);
    activeTempFiles.delete(archive);
  }
}

async function installFfmpegMac(signal = null, opts = {}) {
  const failures = [];
  for (const name of ['ffmpeg', 'ffprobe']) {
    if (signal && signal.aborted) throw createAbortError();
    const archive = path.join(os.tmpdir(), `riff-${opts.dryRun ? `sim-${Date.now()}-` : ''}${name}-macos.zip`);
    const dest = path.join(BIN_DIR, name);
    const offset = toolBytes.ffmpeg.downloaded || 0;
    try {
      await downloadToolFile(`https://evermeet.cx/ffmpeg/getrelease/${name}/zip`, archive, 'ffmpeg', signal, offset);
      if (!opts.dryRun) {
        await runAbortable('/usr/bin/unzip', ['-o', archive, '-d', BIN_DIR], 180000, signal);
        fs.chmodSync(dest, 0o755);
        await runAbortable(dest, ['-version'], 30000, signal);
      }
    } catch (e) {
      if (signal && signal.aborted) throw createAbortError();
      if (!opts.dryRun) {
        try { fs.rmSync(dest, { force: true }); } catch (_) {}
      }
      failures.push(`${name}: ${e.message}`);
    } finally {
      try { fs.rmSync(archive, { force: true }); } catch (_) {}
      activeTempFiles.delete(archive);
    }
  }
  if (failures.length) {
    const hint = process.arch === 'arm64'
      ? ' On Apple Silicon this build needs Rosetta (softwareupdate --install-rosetta), or run: brew install ffmpeg'
      : ' Install it with: brew install ffmpeg';
    throw new Error(`Could not install ffmpeg (${failures.join('; ')}).${hint}`);
  }
}

function toolsStatus() {
  const ytdlp = simulateMissingActive ? false : !!resolveBinary('yt-dlp');
  const ffmpeg = simulateMissingActive ? false : !!resolveBinary('ffmpeg');
  const status = {
    ytDlp: ytdlp,
    ytdlp,
    ffmpeg,
    percent: state.percent,
    downloadedBytes: state.downloadedBytes,
    totalBytes: state.totalBytes,
    step: state.tool ? `downloading ${state.tool}` : '',
    error: state.error,
    progress: Object.assign({}, state)
  };
  status.ffmpegOptional = !simulateMissingActive && process.platform === 'darwin';
  status.ffmpegError = state.ffmpegError;
  return status;
}

const checkStatus = toolsStatus;

function cancelToolsInstall() {
  if (activeAbortController) {
    try { activeAbortController.abort(); } catch (_) {}
    activeAbortController = null;
  }
  for (const req of Array.from(activeRequests)) {
    try { req.destroy(createAbortError()); } catch (_) {}
  }
  activeRequests.clear();
  cleanupTempFiles();
  toolBytes.ytdlp.downloaded = 0;
  toolBytes.ytdlp.total = 0;
  toolBytes.ffmpeg.downloaded = 0;
  toolBytes.ffmpeg.total = 0;
  state.status = 'cancelled';
  state.tool = '';
  state.percent = 0;
  state.downloadedBytes = 0;
  state.totalBytes = 0;
  state.error = '';
  return toolsStatus();
}

async function ensureTools() {
  if (state.status === 'downloading') return toolsStatus();
  fs.mkdirSync(BIN_DIR, { recursive: true });
  activeAbortController = new AbortController();
  const signal = activeAbortController.signal;
  toolBytes.ytdlp.downloaded = 0;
  toolBytes.ytdlp.total = 0;
  toolBytes.ffmpeg.downloaded = 0;
  toolBytes.ffmpeg.total = 0;
  state.status = 'downloading';
  state.error = '';
  state.ffmpegError = '';
  state.percent = 0;
  state.downloadedBytes = 0;
  state.totalBytes = 0;

  const hasRealYtDlp = !!resolveBinary('yt-dlp');
  const hasRealFfmpeg = !!resolveBinary('ffmpeg');
  const needYtDlp = simulateMissingActive || !hasRealYtDlp;
  const needFfmpeg = simulateMissingActive || !hasRealFfmpeg;
  state.tool = needYtDlp && needFfmpeg ? 'yt-dlp & ffmpeg' : (needYtDlp ? 'yt-dlp' : (needFfmpeg ? 'ffmpeg' : ''));

  const tasks = [];

  if (needYtDlp) {
    tasks.push((async () => {
      try {
        await installYtDlp(signal, { dryRun: simulateMissingActive && hasRealYtDlp });
      } catch (err) {
        if (signal.aborted || (err && err.name === 'AbortError')) throw createAbortError();
        if (IS_WIN && !simulateMissingActive) {
          await tryWingetInstall('yt-dlp.yt-dlp');
          clearBinaryCache();
          if (!resolveBinary('yt-dlp')) throw err;
        } else {
          throw err;
        }
      }
      if (!simulateMissingActive) clearBinaryCache();
    })());
  }

  if (needFfmpeg) {
    tasks.push((async () => {
      try {
        await installFfmpeg(signal, { dryRun: simulateMissingActive && hasRealFfmpeg });
        state.ffmpegError = '';
      } catch (err) {
        if (signal.aborted || (err && err.name === 'AbortError')) throw createAbortError();
        if (IS_WIN && !simulateMissingActive) {
          await tryWingetInstall('Gyan.FFmpeg');
          clearBinaryCache();
          if (!resolveBinary('ffmpeg')) {
            if (process.platform !== 'darwin') throw err;
          } else {
            state.ffmpegError = '';
          }
        } else if (process.platform !== 'darwin' || simulateMissingActive) {
          throw err;
        } else {
          state.ffmpegError = err.message;
          try { logger.error('ffmpeg install failed', err); } catch (_) {}
        }
      }
      if (!simulateMissingActive) clearBinaryCache();
    })());
  }

  try {
    await Promise.all(tasks);
    if (signal.aborted) {
      cleanupTempFiles();
      state.status = 'cancelled';
      state.tool = '';
      return toolsStatus();
    }
    clearBinaryCache();
    simulateMissingActive = false;
    state.status = 'done';
    state.percent = 100;
    state.tool = '';
  } catch (e) {
    if (signal.aborted || (e && e.name === 'AbortError')) {
      cleanupTempFiles();
      state.status = 'cancelled';
      state.tool = '';
      state.error = '';
    } else {
      try { activeAbortController && activeAbortController.abort(); } catch (_) {}
      cleanupTempFiles();
      try { logger.error(`Tool download failed: ${state.tool}`, e); } catch (_) {}
      state.status = 'error';
      state.error = e && e.message ? e.message : String(e);
    }
  } finally {
    activeAbortController = null;
    activeRequests.clear();
  }
  return toolsStatus();
}

async function updateYtDlpIfManaged() {
  const bin = resolveBinary('yt-dlp');
  if (!bin || path.dirname(bin) !== BIN_DIR) return false;
  try {
    const last = Number(fs.readFileSync(STAMP, 'utf8')) || 0;
    if (Date.now() - last < 24 * 3600 * 1000) return false;
  } catch (e) {}
  try {
    await run(bin, ['-U'], 120000);
    if (!fs.existsSync(bin)) {
      try { logger.log('warn', 'yt-dlp disappeared after self-update, reinstalling'); } catch (_) {}
      await installYtDlp();
    }
    clearBinaryCache();
    resolveBinary('yt-dlp');
    fs.writeFileSync(STAMP, String(Date.now()));
    return true;
  } catch (e) {
    clearBinaryCache();
    try { logger.error('yt-dlp update failed', e); } catch (_) {}
    return false;
  }
}

module.exports = { ensureTools, cancelToolsInstall, setSimulateMissingTools, toolsStatus, checkStatus, updateYtDlpIfManaged, expectedHash, ytDlpAsset, ffmpegAsset, tryWingetInstall, safeMoveBinary };
