const https = require('https');
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const TARGET_VID = 'WVDH2Rm-ECA'; // Тот самый "web 2.0 - тёмный принц"
const BASELINE_VID = 'kJQP7kiw5Fk'; // Despacito (для контроля)

const cookieFile = path.join(os.homedir(), '.cache', 'devsize', 'yt-cookies.txt');
const hasCookies = fs.existsSync(cookieFile);

function getAuthHeaders(origin = 'https://www.youtube.com') {
  if (!hasCookies) return null;
  try {
    const raw = fs.readFileSync(cookieFile, 'utf8');
    const pairs = [];
    let sapisid = '';
    for (const l of raw.split('\n')) {
      if (!l || l.startsWith('#')) continue;
      const p = l.split('\t');
      if (p.length >= 7 && p[0].includes('youtube.com')) {
        pairs.push(`${p[5]}=${p[6]}`);
        if (p[5] === 'SAPISID' || (!sapisid && p[5] === '__Secure-3PAPISID')) sapisid = p[6];
      }
    }
    if (!sapisid || !pairs.length) return null;
    const ts = Math.floor(Date.now() / 1000);
    const hash = crypto.createHash('sha1').update(`${ts} ${sapisid} ${origin}`).digest('hex');
    return {
      'Cookie': pairs.join('; '),
      'Authorization': `SAPISIDHASH ${ts}_${hash}`,
      'Origin': origin,
      'X-Origin': origin
    };
  } catch (_) { return null; }
}

const authHeadersYt = getAuthHeaders('https://www.youtube.com');
const authHeadersYtm = getAuthHeaders('https://music.youtube.com');

function verifyStreamChunk(streamUrl, userAgent) {
  return new Promise((resolve) => {
    if (!streamUrl || typeof streamUrl !== 'string') return resolve({ ok: false, status: 0, ms: 0 });
    const t0 = Date.now();
    try {
      const u = new URL(streamUrl);
      const req = https.request(streamUrl, {
        method: 'GET',
        headers: {
          'Host': u.host,
          'Range': 'bytes=0-16384',
          'User-Agent': userAgent || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36',
          'Accept': '*/*'
        },
        timeout: 4500
      }, (res) => {
        let bytes = 0;
        res.on('data', c => {
          bytes += c.length;
          if (bytes >= 4096) {
            req.destroy();
            resolve({ ok: res.statusCode === 200 || res.statusCode === 206, status: res.statusCode, bytes, ms: Date.now() - t0 });
          }
        });
        res.on('end', () => resolve({ ok: res.statusCode === 200 || res.statusCode === 206, status: res.statusCode, bytes, ms: Date.now() - t0 }));
      });
      req.on('timeout', () => { req.destroy(); resolve({ ok: false, status: 408, ms: Date.now() - t0 }); });
      req.on('error', (err) => resolve({ ok: false, status: 0, error: err.message, ms: Date.now() - t0 }));
      req.end();
    } catch (e) {
      resolve({ ok: false, status: 0, error: e.message, ms: Date.now() - t0 });
    }
  });
}

const testResults = [];

function queryInnerTube(vid, name, clientConfig, useAuth = false) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const ctx = {
      client: {
        clientName: clientConfig.clientName,
        clientVersion: clientConfig.clientVersion,
        hl: 'en',
        gl: 'US'
      }
    };
    if (clientConfig.androidSdkVersion) ctx.client.androidSdkVersion = clientConfig.androidSdkVersion;
    if (clientConfig.deviceMake) ctx.client.deviceMake = clientConfig.deviceMake;
    if (clientConfig.deviceModel) ctx.client.deviceModel = clientConfig.deviceModel;
    if (clientConfig.embedded) ctx.thirdParty = { embedUrl: 'https://www.youtube.com/' };

    const body = JSON.stringify({ videoId: vid, context: ctx, contentCheckOk: true, racyCheckOk: true });
    const host = clientConfig.host || 'www.youtube.com';
    const headers = Object.assign({
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body),
      'User-Agent': clientConfig.userAgent
    }, (useAuth ? (host.includes('music') ? authHeadersYtm : authHeadersYt) : null) || {});

    const req = https.request({
      hostname: host,
      path: '/youtubei/v1/player?prettyPrint=false',
      method: 'POST',
      timeout: 5000,
      headers
    }, (res) => {
      let raw = '';
      res.on('data', c => raw += c);
      res.on('end', async () => {
        const ms = Date.now() - t0;
        try {
          const json = JSON.parse(raw);
          const status = json.playabilityStatus?.status || 'UNKNOWN';
          const reason = json.playabilityStatus?.reason || '';
          const adaptive = json.streamingData?.adaptiveFormats || [];
          const formats = json.streamingData?.formats || [];
          const all = [...adaptive, ...formats];
          const audio = all.filter(f => f.mimeType && f.mimeType.startsWith('audio/') && f.url && !f.cipher && !f.signatureCipher);
          const itag18 = formats.find(f => f.itag === 18 && f.url);
          const bestUrl = (audio.length && audio[0].url) || (itag18 && itag18.url) || null;

          let chunkVerify = { ok: false, status: 0 };
          if (bestUrl) {
            chunkVerify = await verifyStreamChunk(bestUrl, clientConfig.userAgent);
          }

          const success = Boolean(bestUrl && chunkVerify.ok);
          const entry = {
            category: 'InnerTube (Direct)',
            name: `${name} ${useAuth ? '[+Auth]' : '[-Auth]'}`,
            vid,
            success,
            status: `${status} (HTTP ${res.statusCode})`,
            playable: chunkVerify.ok ? '206 OK' : (chunkVerify.status ? `HTTP ${chunkVerify.status}` : 'FAIL'),
            reason,
            ms: ms + (chunkVerify.ms || 0),
            url: bestUrl
          };
          testResults.push(entry);
          console.log(`[${entry.success ? '✔ УСПЕХ' : '✖ ОТКАЗ'}] ${entry.name.padEnd(35)} | ${entry.ms}ms | Playable: ${entry.playable} | Info: ${status} ${reason ? '(' + reason.slice(0, 30) + ')' : ''}`);
          resolve(entry);
        } catch (e) {
          const entry = { category: 'InnerTube', name: `${name} ${useAuth ? '[+Auth]' : '[-Auth]'}`, vid, success: false, status: 'PARSE_ERR', ms, reason: e.message };
          testResults.push(entry);
          console.log(`[✖ ОШИБКА] ${entry.name.padEnd(35)} | ${ms}ms | JSON Parse error`);
          resolve(entry);
        }
      });
    });
    req.on('timeout', () => { req.destroy(); resolve({ success: false, ms: Date.now() - t0 }); });
    req.on('error', (err) => resolve({ success: false, ms: Date.now() - t0, reason: err.message }));
    req.write(body);
    req.end();
  });
}

function runYtDlpTest(vid, name, extraArgs, withCookies = false) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const args = [
      '--no-config', '-g', '--no-warnings', '--no-playlist', '--no-check-certificates',
      '--socket-timeout', '10', '--retries', '1'
    ];
    if (withCookies && hasCookies) args.push('--cookies', cookieFile);
    args.push(...extraArgs);
    args.push('--', `https://www.youtube.com/watch?v=${vid}`);

    const p = spawn('yt-dlp', args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    p.stdout.on('data', d => stdout += d.toString());
    p.stderr.on('data', d => stderr += d.toString());

    const timer = setTimeout(() => {
      try { p.kill('SIGKILL'); } catch (_) {}
    }, 15000);

    p.on('close', async (code, signal) => {
      clearTimeout(timer);
      const ms = Date.now() - t0;
      const lines = stdout.trim().split('\n').filter(l => l.startsWith('http'));
      const bestUrl = lines[0] || null;

      let chunkVerify = { ok: false, status: 0 };
      if (bestUrl) {
        chunkVerify = await verifyStreamChunk(bestUrl);
      }

      const success = Boolean(code === 0 && bestUrl && chunkVerify.ok);
      const errBrief = (stderr || '').trim().split('\n').pop() || '';
      const entry = {
        category: 'yt-dlp CLI',
        name: `${name} ${withCookies ? '[+Cookies]' : '[-Cookies]'}`,
        vid,
        success,
        status: code === 0 ? 'Code 0' : (signal ? `Kill ${signal}` : `Code ${code}`),
        playable: chunkVerify.ok ? '206 OK' : (chunkVerify.status ? `HTTP ${chunkVerify.status}` : 'FAIL'),
        reason: errBrief.slice(0, 45),
        ms: ms + (chunkVerify.ms || 0),
        url: bestUrl
      };
      testResults.push(entry);
      console.log(`[${entry.success ? '✔ УСПЕХ' : '✖ ОТКАЗ'}] ${entry.name.padEnd(35)} | ${entry.ms}ms | Playable: ${entry.playable} | ${entry.status} ${errBrief ? '| ' + errBrief.slice(0, 40) : ''}`);
      resolve(entry);
    });
    p.on('error', (e) => {
      clearTimeout(timer);
      resolve({ success: false, ms: Date.now() - t0, reason: e.message });
    });
  });
}

async function main() {
  console.log(`\n================================================================`);
  console.log(`       ULTIMATE STREAMING BENCHMARK: Riff Engine Test`);
  console.log(`================================================================`);
  console.log(`Целевой сложный трек: [${TARGET_VID}] (web 2.0 - тёмный принц)`);
  console.log(`Файл кук: ${hasCookies ? cookieFile + ' (НАЙДЕН)' : 'НЕ НАЙДЕН'}`);
  console.log(`----------------------------------------------------------------\n`);

  console.log(`>>> ЭТАП 1: ТЕСТИРОВАНИЕ INNERTUBE КЛИЕНТОВ (ПРЯМОЙ HTTP В НОДЕ)`);
  
  const innerClients = [
    { name: 'IOS Client (20.10.4)', cfg: { clientName: 'IOS', clientVersion: '20.10.4', userAgent: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)' } },
    { name: 'ANDROID_MUSIC Client', cfg: { host: 'music.youtube.com', clientName: 'ANDROID_MUSIC', clientVersion: '7.27.52', androidSdkVersion: 34, userAgent: 'com.google.android.apps.youtube.music/7.27.52 (Linux; U; Android 14; en_US; Quest 3) gzip' } },
    { name: 'ANDROID Client (19.44)', cfg: { clientName: 'ANDROID', clientVersion: '19.44.38', androidSdkVersion: 34, userAgent: 'com.google.android.youtube/19.44.38 (Linux; U; Android 14; en_US) gzip' } },
    { name: 'ANDROID_VR Client (1.62)', cfg: { clientName: 'ANDROID_VR', clientVersion: '1.62.27', androidSdkVersion: 34, userAgent: 'com.google.android.apps.youtube.vr.oculus/1.62.27 (Linux; U; Android 14; en_US; Quest 3) gzip' } },
    { name: 'WEB_REMIX (YTM Web)', cfg: { host: 'music.youtube.com', clientName: 'WEB_REMIX', clientVersion: '1.20250101.01.00', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36' } },
    { name: 'TV_EMBEDDED Client', cfg: { clientName: 'TVHTML5_SIMPLY_EMBEDDED_PLAYER', clientVersion: '2.0', embedded: true, userAgent: 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.5) AppleWebkit/537.36 TV Safari/537.36' } }
  ];

  for (const c of innerClients) {
    await queryInnerTube(TARGET_VID, c.name, c.cfg, false);
    if (hasCookies) await queryInnerTube(TARGET_VID, c.name, c.cfg, true);
  }

  console.log(`\n>>> ЭТАП 2: ТЕСТИРОВАНИЕ ФЛАГОВ И КЛИЕНТОВ В YT-DLP`);

  const ytdlpVariants = [
    { name: 'yt-dlp [player=android]', args: ['-f', 'ba/b', '--extractor-args', 'youtube:player_client=android'] },
    { name: 'yt-dlp [player=ios]', args: ['-f', 'ba/b', '--extractor-args', 'youtube:player_client=ios'] },
    { name: 'yt-dlp [player=android,web]', args: ['-f', 'ba/b', '--extractor-args', 'youtube:player_client=android,web'] },
    { name: 'yt-dlp [player=mweb]', args: ['-f', 'ba/b', '--extractor-args', 'youtube:player_client=mweb'] },
    { name: 'yt-dlp [player=android_music]', args: ['-f', 'ba/b', '--extractor-args', 'youtube:player_client=android_music'] },
    { name: 'yt-dlp [fmt:ba[ext=m4a]]', args: ['-f', 'ba[ext=m4a]/ba[ext=webm]/ba/18/b'] },
    { name: 'yt-dlp [fmt:bestaudio/best]', args: ['-f', 'bestaudio/best'] }
  ];

  for (const y of ytdlpVariants) {
    await runYtDlpTest(TARGET_VID, y.name, y.args, false);
    if (hasCookies) await runYtDlpTest(TARGET_VID, y.name, y.args, true);
  }

  console.log(`\n================================================================`);
  console.log(`                    ИТОГОВЫЙ СВОДНЫЙ РЕЙТИНГ                   `);
  console.log(`================================================================`);

  testResults.sort((a, b) => {
    if (a.success !== b.success) return a.success ? -1 : 1;
    return a.ms - b.ms;
  });

  console.log(`\nТОП-5 САМЫХ БЫСТРЫХ И НАДЁЖНЫХ СПОСОБОВ ДЛЯ RIFF:\n`);
  const top = testResults.filter(r => r.success).slice(0, 5);

  if (top.length === 0) {
    console.log(`ВНИМАНИЕ: Ни один тест не дал успешного воспроизведения!`);
    console.log(`Похоже, IP адрес заблокирован YouTube или требуется верификация.`);
  } else {
    top.forEach((r, idx) => {
      console.log(`  #${idx + 1} [${r.ms}ms] [${r.category}] -> ${r.name}`);
      console.log(`     Воспроизведение: ${r.playable} | URL: ${r.url.slice(0, 70)}...`);
    });
  }

  console.log(`\n================================================================`);
  console.log(`Диагностика завершена. Скопируй вывод отчета сюда!`);
  console.log(`================================================================\n`);
}

main();
