const { app, ipcMain, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');

const CHECK_DELAY_MS = 1500;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

function readIgnored(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')).version || ''; } catch (e) { return ''; }
}

function writeIgnored(file, version) {
  try { fs.writeFileSync(file, JSON.stringify({ version })); } catch (e) {}
}

function isNewer(latest, current) {
  const cleanL = String(latest || '').trim().replace(/^v/i, '');
  const cleanC = String(current || '').trim().replace(/^v/i, '');
  if (!cleanL || cleanL === cleanC) return false;
  const p1 = cleanL.split('.').map(n => parseInt(n, 10) || 0);
  const p2 = cleanC.split('.').map(n => parseInt(n, 10) || 0);
  if (p2[0] >= 40 && p1[0] < 40) return true;
  if (p1[0] >= 40 && p2[0] < 40) return false;
  for (let i = 0; i < Math.max(p1.length, p2.length); i++) {
    const a = p1[i] || 0;
    const b = p2[i] || 0;
    if (a > b) return true;
    if (a < b) return false;
  }
  return false;
}

function getPlatformYmlFilename() {
  if (process.platform === 'linux') return 'latest-linux.yml';
  if (process.platform === 'darwin') return 'latest-mac.yml';
  return 'latest.yml';
}

function parseExpectedHashFromYml(ymlText, assetName) {
  if (!ymlText || typeof ymlText !== 'string') return null;
  const lines = ymlText.split(/\r?\n/);
  const escapedName = String(assetName || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const nameRe = escapedName ? new RegExp(`(?:url|path)\\s*:\\s*['"]?[^'"]*${escapedName}['"]?`, 'i') : null;

  if (nameRe) {
    for (let i = 0; i < lines.length; i++) {
      if (nameRe.test(lines[i])) {
        const windowStart = Math.max(0, i - 3);
        const windowEnd = Math.min(lines.length - 1, i + 5);
        for (let j = windowStart; j <= windowEnd; j++) {
          const m256 = lines[j].match(/sha256\s*:\s*['"]?([A-Za-z0-9+/=_-]{40,128})['"]?/i);
          if (m256 && m256[1]) return { algo: 'sha256', value: m256[1].trim() };
          const m512 = lines[j].match(/sha512\s*:\s*['"]?([A-Za-z0-9+/=_-]{60,160})['"]?/i);
          if (m512 && m512[1]) return { algo: 'sha512', value: m512[1].trim() };
        }
      }
    }
  }

  for (const line of lines) {
    const m256 = line.match(/^\s*sha256\s*:\s*['"]?([A-Za-z0-9+/=_-]{40,128})['"]?/i);
    if (m256 && m256[1]) return { algo: 'sha256', value: m256[1].trim() };
    const m512 = line.match(/^\s*sha512\s*:\s*['"]?([A-Za-z0-9+/=_-]{60,160})['"]?/i);
    if (m512 && m512[1]) return { algo: 'sha512', value: m512[1].trim() };
  }
  return null;
}

function computeFileHashes(filePath) {
  return new Promise((resolve, reject) => {
    const h256 = crypto.createHash('sha256');
    const h512 = crypto.createHash('sha512');
    const stream = fs.createReadStream(filePath);
    stream.on('error', reject);
    stream.on('data', (chunk) => {
      h256.update(chunk);
      h512.update(chunk);
    });
    stream.on('end', () => {
      const d256 = h256.digest();
      const d512 = h512.digest();
      resolve({
        sha256Hex: d256.toString('hex').toLowerCase(),
        sha256Base64: d256.toString('base64'),
        sha512Hex: d512.toString('hex').toLowerCase(),
        sha512Base64: d512.toString('base64')
      });
    });
  });
}

async function verifyDownloadedAssetHash(filePath, assetName, expectedMeta) {
  let expected = null;
  if (expectedMeta && expectedMeta.sha256) {
    expected = { algo: 'sha256', value: String(expectedMeta.sha256).trim() };
  } else if (expectedMeta && expectedMeta.sha512) {
    expected = { algo: 'sha512', value: String(expectedMeta.sha512).trim() };
  }

  if (!expected && expectedMeta && expectedMeta.ymlUrl) {
    const ymlMirrors = [
      expectedMeta.ymlUrl,
      `https://ghfast.top/${expectedMeta.ymlUrl}`,
      `https://ghp.ci/${expectedMeta.ymlUrl}`
    ];
    for (const u of ymlMirrors) {
      try {
        const res = await fetch(u, {
          headers: { 'User-Agent': 'Riff-Player' },
          signal: AbortSignal.timeout(8000)
        });
        if (res.ok) {
          const txt = await res.text();
          expected = parseExpectedHashFromYml(txt, assetName);
          if (expected) break;
        }
      } catch (_) {}
    }
  }

  if (!expected || !expected.value) {
    return false;
  }

  const hashes = await computeFileHashes(filePath);
  const val = expected.value.replace(/^sha(?:256|512):/i, '').trim();
  if (expected.algo === 'sha256') {
    return hashes.sha256Hex === val.toLowerCase() || hashes.sha256Base64 === val;
  }
  return hashes.sha512Base64 === val || hashes.sha512Hex === val.toLowerCase();
}

function selectPlatformAsset(assets) {
  const list = Array.isArray(assets) ? assets : [];
  if (process.platform === 'win32') {
    const isPortable = !!process.env.PORTABLE_EXECUTABLE_FILE;
    if (isPortable) {
      const port = list.find(a => a && a.name && a.name.toLowerCase().endsWith('.exe') && /portable/i.test(a.name));
      if (port) return port;
    }
    return list.find(a => a && a.name && a.name.toLowerCase().endsWith('.exe') && !/blockmap/i.test(a.name) && (isPortable ? true : !/portable/i.test(a.name)))
      || list.find(a => a && a.name && a.name.toLowerCase().endsWith('.exe') && !/blockmap/i.test(a.name))
      || null;
  }
  if (process.platform === 'linux') {
    if (process.env.APPIMAGE) {
      return list.find(a => a && a.name && a.name.endsWith('.AppImage')) || null;
    }
    return list.find(a => a && a.name && a.name.endsWith('.AppImage'))
      || list.find(a => a && a.name && a.name.endsWith('.deb'))
      || null;
  }
  if (process.platform === 'darwin') {
    return list.find(a => a && a.name && a.name.toLowerCase().endsWith('.dmg'))
      || list.find(a => a && a.name && a.name.toLowerCase().endsWith('.zip') && /mac|darwin/i.test(a.name))
      || null;
  }
  return null;
}

function initUpdater(getWindow) {
  const ignoreFile = path.join(app.getPath('userData'), 'ignored-update.json');
  const pkg = require('../../package.json');
  if (pkg.version) {
    app.setVersion(pkg.version);
  }
  const releasesUrl = `${pkg.homepage || 'https://github.com/rootscripts/riff'}/releases`;
  let manualCheck = false;
  let installNow = false;
  let current = null;

  try { ipcMain.removeHandler('get-app-version'); } catch (_) {}
  ipcMain.handle('get-app-version', () => app.getVersion());

  const isDev = !app.isPackaged;
  const devConfigFile = path.join(__dirname, '../../dev-app-update.yml');
  const canInstall = !isDev && (process.platform === 'win32' || (process.platform === 'linux' && !!process.env.APPIMAGE));

  const send = (channel, payload) => {
    const win = getWindow();
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  };

  let isDownloadingAsset = false;
  async function downloadAndInstallAsset(assetUrl, assetName, sendProgress) {
    if (isDownloadingAsset) return;
    isDownloadingAsset = true;

    const safeName = path.basename(String(assetName || 'riff-update.bin'));
    const mirrors = [assetUrl, `https://ghfast.top/${assetUrl}`, `https://ghp.ci/${assetUrl}`];
    const tmpFile = path.join(os.tmpdir(), safeName);
    let downloaded = false;

    for (const url of mirrors) {
      let timer = null;
      let fileStream = null;
      const controller = new AbortController();
      const resetTimer = () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          controller.abort(new Error('Download timeout/stall'));
        }, 12000);
      };

      try {
        resetTimer();
        const res = await fetch(url, {
          signal: controller.signal,
          headers: { 'User-Agent': 'Riff-Player' }
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const total = parseInt(res.headers.get('content-length') || '0', 10);
        let done = 0;
        fileStream = fs.createWriteStream(tmpFile);

        for await (const chunk of res.body) {
          resetTimer();
          fileStream.write(chunk);
          done += chunk.length;
          if (total > 0 && typeof sendProgress === 'function') {
            sendProgress('update-progress', { percent: Math.round((done / total) * 100) });
          }
        }

        await new Promise((resolve, reject) => {
          fileStream.on('error', reject);
          fileStream.end(resolve);
        });
        if (timer) clearTimeout(timer);

        if (total > 0 && done < total) {
          throw new Error('Download incomplete');
        }

        downloaded = true;
        break;
      } catch (err) {
        if (timer) clearTimeout(timer);
        if (fileStream) {
          try { fileStream.destroy(); } catch (_) {}
        }
        try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch (_) {}
      }
    }

    if (!downloaded) {
      isDownloadingAsset = false;
      if (typeof sendProgress === 'function') {
        sendProgress('update-error', { message: 'Download failed from all mirrors' });
      }
      return;
    }

    try {
      const verified = await verifyDownloadedAssetHash(tmpFile, safeName, current);
      if (!verified) {
        try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch (_) {}
        isDownloadingAsset = false;
        if (typeof sendProgress === 'function') {
          sendProgress('update-error', { message: 'SHA hash verification failed' });
        }
        return;
      }
    } catch (err) {
      try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch (_) {}
      isDownloadingAsset = false;
      if (typeof sendProgress === 'function') {
        sendProgress('update-error', { message: 'SHA verification error' });
      }
      return;
    }

    if (typeof sendProgress === 'function') {
      sendProgress('update-progress', { percent: 100 });
    }

    if (process.platform === 'linux' && process.env.APPIMAGE) {
      try {
        fs.chmodSync(tmpFile, 0o755);
        fs.copyFileSync(tmpFile, process.env.APPIMAGE);
        try { fs.unlinkSync(tmpFile); } catch (_) {}
        app.relaunch();
        app.exit(0);
      } catch (e) {
        if (typeof sendProgress === 'function') sendProgress('update-error', { message: e.message });
        isDownloadingAsset = false;
      }
      return;
    }

    if (process.platform === 'win32') {
      try {
        if (process.env.PORTABLE_EXECUTABLE_FILE) {
          const batFile = path.join(os.tmpdir(), `riff-update-${Date.now()}.bat`);
          const targetExe = process.env.PORTABLE_EXECUTABLE_FILE;
          const batContent = `@echo off\r\ntimeout /t 2 /nobreak >nul\r\ncopy /y "${tmpFile}" "${targetExe}"\r\nstart "" "${targetExe}"\r\ndel "%~f0"\r\n`;
          fs.writeFileSync(batFile, batContent);
          const child = spawn('cmd.exe', ['/c', batFile], {
            detached: true,
            stdio: 'ignore'
          });
          child.unref();
          app.exit(0);
        } else {
          const child = spawn(tmpFile, ['/S', '--updated', '--force-run'], {
            detached: true,
            stdio: 'ignore'
          });
          child.unref();
          app.exit(0);
        }
      } catch (e) {
        if (typeof sendProgress === 'function') sendProgress('update-error', { message: e.message });
        isDownloadingAsset = false;
      }
      return;
    }

    shell.showItemInFolder(tmpFile);
    isDownloadingAsset = false;
  }

  const checkViaGithubApi = async () => {
    try {
      const currentVersion = pkg.version || app.getVersion();
      let json = null;
      try {
        const res = await fetch('https://api.github.com/repos/rootscripts/riff/releases/latest', {
          headers: { 'User-Agent': 'Riff-Player' },
          signal: AbortSignal.timeout(9000)
        });
        if (res.ok) json = await res.json();
      } catch (_) {}

      if (json && json.tag_name) {
        const latestVer = String(json.tag_name || '').replace(/^v/i, '').trim();
        if (isNewer(latestVer, currentVersion)) {
          const assets = Array.isArray(json.assets) ? json.assets : [];
          const matchedAsset = selectPlatformAsset(assets);
          const ymlName = getPlatformYmlFilename();
          const ymlAsset = assets.find(a => a && a.name === ymlName) || assets.find(a => a && /^latest.*\.yml$/i.test(a.name || ''));
          const ymlUrl = (ymlAsset && ymlAsset.browser_download_url)
            || `https://github.com/rootscripts/riff/releases/download/v${latestVer}/${ymlName}`;
          const assetDigest = matchedAsset && typeof matchedAsset.digest === 'string' && matchedAsset.digest.startsWith('sha256:')
            ? matchedAsset.digest.slice(7).trim()
            : '';

          const canInstallFromAsset = (process.platform === 'win32' || (process.platform === 'linux' && !!process.env.APPIMAGE)) && !!matchedAsset;

          current = {
            version: latestVer,
            releaseNotes: json.body || '',
            publishedAt: json.published_at || '',
            htmlUrl: json.html_url || `${releasesUrl}/tag/v${latestVer}`,
            assetUrl: matchedAsset ? matchedAsset.browser_download_url : null,
            assetName: matchedAsset ? matchedAsset.name : null,
            ymlUrl,
            sha256: assetDigest
          };
          const ignored = readIgnored(ignoreFile) === latestVer;
          if (ignored && !manualCheck) return;
          manualCheck = false;
          send('update-available', {
            version: latestVer,
            releaseNotes: json.body || '',
            publishedAt: json.published_at || '',
            htmlUrl: current.htmlUrl,
            canInstall: canInstallFromAsset,
            url: current.htmlUrl
          });
          return;
        }
        if (manualCheck) {
          send('update-not-available', { version: currentVersion });
        }
        manualCheck = false;
        return;
      }

      const ymlName = getPlatformYmlFilename();
      const rawYmlUrl = `https://github.com/rootscripts/riff/releases/latest/download/${ymlName}`;
      const ymlMirrors = [rawYmlUrl, `https://ghfast.top/${rawYmlUrl}`, `https://ghp.ci/${rawYmlUrl}`];
      for (const u of ymlMirrors) {
        try {
          const r = await fetch(u, {
            headers: { 'User-Agent': 'Riff-Player' },
            signal: AbortSignal.timeout(8000)
          });
          if (!r.ok) continue;
          const ymlText = await r.text();
          const verMatch = ymlText.match(/^\s*version\s*:\s*['"]?([0-9]+\.[0-9]+\.[0-9]+[^\s'"]*)['"]?/m);
          const pathMatch = ymlText.match(/^\s*path\s*:\s*['"]?([^\r\n'"]+)['"]?/m) || ymlText.match(/^\s*url\s*:\s*['"]?([^\r\n'"]+)['"]?/m);
          if (verMatch && verMatch[1]) {
            const latestVer = verMatch[1].trim().replace(/^v/i, '');
            if (isNewer(latestVer, currentVersion)) {
              const assetName = pathMatch && pathMatch[1] ? pathMatch[1].trim() : '';
              const parsedHash = parseExpectedHashFromYml(ymlText, assetName);
              const assetUrl = assetName ? `https://github.com/rootscripts/riff/releases/download/v${latestVer}/${assetName}` : null;
              const htmlUrl = `${releasesUrl}/tag/v${latestVer}`;
              const canInstallFromAsset = (process.platform === 'win32' || (process.platform === 'linux' && !!process.env.APPIMAGE)) && !!assetUrl;
              current = {
                version: latestVer,
                releaseNotes: '',
                publishedAt: '',
                htmlUrl,
                assetUrl,
                assetName,
                ymlUrl: rawYmlUrl,
                sha256: parsedHash && parsedHash.algo === 'sha256' ? parsedHash.value : '',
                sha512: parsedHash && parsedHash.algo === 'sha512' ? parsedHash.value : ''
              };
              const ignored = readIgnored(ignoreFile) === latestVer;
              if (ignored && !manualCheck) return;
              manualCheck = false;
              send('update-available', {
                version: latestVer,
                releaseNotes: '',
                publishedAt: '',
                htmlUrl,
                canInstall: canInstallFromAsset,
                url: htmlUrl
              });
              return;
            }
            if (manualCheck) {
              send('update-not-available', { version: currentVersion });
            }
            manualCheck = false;
            return;
          }
        } catch (_) {}
      }
      throw new Error('Could not reach update servers');
    } catch (err) {
      if (manualCheck) {
        send('update-error', { message: err && err.message ? err.message : 'Update failed' });
      }
      manualCheck = false;
    }
  };
  const fallbackFetchGitHub = checkViaGithubApi;
  let autoUpdater = null;
  let isDownloaded = false;

  const check = () => {
    return checkViaGithubApi();
  };

  try { ipcMain.removeHandler('update-check'); } catch (_) {}
  ipcMain.handle('update-check', () => {
    manualCheck = true;
    check();
    return { ok: true };
  });

  const doInstallNow = () => {
    installNow = true;
    if (isDownloaded && autoUpdater && canInstall) {
      try {
        return autoUpdater.quitAndInstall();
      } catch (_) {}
    }
    if (current && current.assetUrl) {
      downloadAndInstallAsset(current.assetUrl, current.assetName, send);
      return;
    }
    if (autoUpdater && canInstall) {
      try {
        autoUpdater.quitAndInstall();
      } catch (_) {
        autoUpdater.downloadUpdate().then(() => {
          autoUpdater.quitAndInstall();
        }).catch(() => {
          if (current && current.assetUrl) {
            downloadAndInstallAsset(current.assetUrl, current.assetName, send);
          } else {
            shell.openExternal((current && current.htmlUrl) || releasesUrl);
          }
        });
      }
    } else {
      shell.openExternal((current && current.htmlUrl) || releasesUrl);
    }
  };

  try { ipcMain.removeHandler('install-update-now'); } catch (_) {}
  ipcMain.on('install-update-now', doInstallNow);

  try { ipcMain.removeAllListeners('update-action'); } catch (_) {}
  ipcMain.on('update-action', (event, action) => {
    if (action === 'ignore') {
      if (current) writeIgnored(ignoreFile, current.version);
      return;
    }
    if (action === 'now') {
      doInstallNow();
    } else if (action === 'later') {
      installNow = false;
      if (autoUpdater && canInstall) {
        autoUpdater.autoInstallOnAppQuit = true;
        autoUpdater.downloadUpdate().catch(() => {});
      }
    }
  });

  setTimeout(check, CHECK_DELAY_MS);
  setInterval(check, CHECK_EVERY_MS).unref();
}

module.exports = { initUpdater };
