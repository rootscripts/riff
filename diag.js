const https = require('https');
const http = require('http');
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

console.log('=== [1] СИСТЕМА И БИНАРНИКИ ===');
console.log('OS:', process.platform, process.arch, os.release());
console.log('Node:', process.version);
try {
  const ytv = execSync('yt-dlp --version', { encoding: 'utf8' }).trim();
  console.log('yt-dlp version:', ytv);
} catch (e) {
  console.log('yt-dlp: ОШИБКА ВЫЗОВА ->', e.message);
}
try {
  const ffv = execSync('ffmpeg -version', { encoding: 'utf8' }).split('\n')[0];
  console.log('ffmpeg:', ffv);
} catch (e) {
  console.log('ffmpeg: ОШИБКА ВЫЗОВА ->', e.message);
}

console.log('\n=== [2] ПРОВЕРКА КУК YOUTUBE ===');
const dataDir = path.join(os.homedir(), '.cache', 'devsize');
const cookieFile = path.join(dataDir, 'yt-cookies.txt');
if (fs.existsSync(cookieFile)) {
  const cText = fs.readFileSync(cookieFile, 'utf8');
  console.log('yt-cookies.txt найден, размер:', cText.length, 'байт');
  console.log('Содержит SAPISID:', cText.includes('SAPISID'));
  console.log('Содержит LOGIN_INFO:', cText.includes('LOGIN_INFO'));
  console.log('Содержит SID:', cText.includes('\tSID\t'));
} else {
  console.log('yt-cookies.txt: ФАЙЛ НЕ НАЙДЕН');
}

console.log('\n=== [3] ПРОВЕРКА ИСХОДНОГО КОДА ===');
function checkCode() {
  const appJsPath = path.join(__dirname, 'src', 'renderer', 'app.js');
  const serverJsPath = path.join(__dirname, 'src', 'server', 'server.js');
  
  if (fs.existsSync(appJsPath)) {
    const appCode = fs.readFileSync(appJsPath, 'utf8');
    console.log('app.js содержит cleanTrackId:', appCode.includes('cleanTrackId'));
    console.log('app.js содержит CleanTrackId:', appCode.includes('CleanTrackId'));
    console.log('app.js содержит closeSbInlinePresets:', appCode.includes('closeSbInlinePresets'));
  } else {
    console.log('src/renderer/app.js не найден по пути:', appJsPath);
  }

  try {
    execSync(`node --check "${serverJsPath}"`);
    console.log('server.js: синтаксис OK');
  } catch (e) {
    console.log('server.js: СИНТАКСИЧЕСКАЯ ОШИБКА ->', e.message);
  }
}
checkCode();

console.log('\n=== [4] ПРЯМОЙ ТЕСТ INNERTUBE API YOUTUBE (БЕЗ YT-DLP) ===');
const testVideoId = 'kJQP7kiw5Fk'; // Despacito (всегда доступно публично)

const clients = [
  {
    name: 'ANDROID_VR',
    payload: {
      clientName: 'ANDROID_VR',
      clientVersion: '1.62.27',
      androidSdkVersion: 34,
      deviceMake: 'Oculus',
      deviceModel: 'Quest 3',
      userAgent: 'com.google.android.apps.youtube.vr.oculus/1.62.27 (Linux; U; Android 14; en_US; Quest 3 Build/UP1A.231005.007.A1) gzip'
    }
  },
  {
    name: 'TVHTML5_SIMPLY_EMBEDDED_PLAYER',
    payload: {
      clientName: 'TVHTML5_SIMPLY_EMBEDDED_PLAYER',
      clientVersion: '2.0',
      userAgent: 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.5) AppleWebKit/537.36 (KHTML, like Gecko) 85.0.4183.93/6.5 TV Safari/537.36',
      embedded: true
    }
  },
  {
    name: 'IOS',
    payload: {
      clientName: 'IOS',
      clientVersion: '20.10.4',
      deviceMake: 'Apple',
      deviceModel: 'iPhone16,2',
      userAgent: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)'
    }
  }
];

function testClient(c) {
  return new Promise((resolve) => {
    const ctx = {
      client: {
        clientName: c.payload.clientName,
        clientVersion: c.payload.clientVersion,
        hl: 'en',
        gl: 'US'
      }
    };
    if (c.payload.androidSdkVersion) ctx.client.androidSdkVersion = c.payload.androidSdkVersion;
    if (c.payload.deviceMake) ctx.client.deviceMake = c.payload.deviceMake;
    if (c.payload.deviceModel) ctx.client.deviceModel = c.payload.deviceModel;
    if (c.payload.embedded) ctx.thirdParty = { embedUrl: 'https://www.youtube.com/' };

    const body = JSON.stringify({
      videoId: testVideoId,
      context: ctx,
      contentCheckOk: true,
      racyCheckOk: true
    });

    const t0 = Date.now();
    const req = https.request({
      hostname: 'www.youtube.com',
      path: '/youtubei/v1/player?prettyPrint=false',
      method: 'POST',
      timeout: 6000,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
        'User-Agent': c.payload.userAgent
      }
    }, (res) => {
      let raw = '';
      res.on('data', chunk => raw += chunk);
      res.on('end', () => {
        const ms = Date.now() - t0;
        try {
          const json = JSON.parse(raw);
          const status = json.playabilityStatus?.status;
          const reason = json.playabilityStatus?.reason || '';
          const adaptive = json.streamingData?.adaptiveFormats || [];
          const audio = adaptive.filter(f => f.mimeType && f.mimeType.startsWith('audio/'));
          const hasDirectUrl = audio.some(f => f.url && !f.cipher && !f.signatureCipher);
          console.log(`[Client ${c.name}] HTTP ${res.statusCode} (${ms}ms) | Статус: ${status} | Аудио форматов: ${audio.length} | Прямой URL без шифра: ${hasDirectUrl} | Причина: ${reason}`);
        } catch (e) {
          console.log(`[Client ${c.name}] Ошибка парсинга JSON (HTTP ${res.statusCode}):`, raw.slice(0, 150));
        }
        resolve();
      });
    });
    req.on('timeout', () => { req.destroy(); console.log(`[Client ${c.name}] ТАЙМАУТ 6с`); resolve(); });
    req.on('error', (err) => { console.log(`[Client ${c.name}] СЕТЕВАЯ ОШИБКА:`, err.message); resolve(); });
    req.write(body);
    req.end();
  });
}

console.log('\n=== [5] ТЕСТ СЫРОГО ВЫЗОВА YT-DLP ===');
function testYtDlp() {
  return new Promise((resolve) => {
    const args = [
      '--no-config',
      '-g',
      '--no-warnings',
      '--no-playlist',
      '--no-check-certificates',
      '--socket-timeout', '10',
      '-f', 'ba[ext=m4a]/ba[ext=webm]/ba/18/b',
      '--', `https://www.youtube.com/watch?v=${testVideoId}`
    ];
    console.log('Выполняем команду:', 'yt-dlp', args.join(' '));
    const t0 = Date.now();
    const p = spawn('yt-dlp', args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    p.stdout.on('data', d => stdout += d.toString());
    p.stderr.on('data', d => stderr += d.toString());
    p.on('close', (code, signal) => {
      console.log(`yt-dlp завершился: code=${code}, signal=${signal} (${Date.now() - t0}ms)`);
      if (stdout.trim()) {
        console.log('yt-dlp STDOUT (первые 100 симв):', stdout.trim().slice(0, 100));
      }
      if (stderr.trim()) {
        console.log('yt-dlp STDERR:', stderr.trim());
      }
      resolve();
    });
    p.on('error', (err) => {
      console.log('yt-dlp SPAWN ERROR:', err.message);
      resolve();
    });
  });
}

console.log('\n=== [6] ТЕСТ ПЕРЕВОДА GOOGLE TRANSLATE (AFRIKAANS) ===');
function testTranslation() {
  return new Promise((resolve) => {
    const postData = 'q=' + encodeURIComponent('Home\nPlaylists\nQueue\nFavorites');
    const req = https.request({
      hostname: 'translate.googleapis.com',
      path: '/translate_a/single?client=gtx&sl=en&tl=af&dt=t',
      method: 'POST',
      timeout: 5000,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'Content-Length': Buffer.byteLength(postData),
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36'
      }
    }, (res) => {
      let b = '';
      res.on('data', c => b += c);
      res.on('end', () => {
        console.log(`Google Translate HTTP: ${res.statusCode}`);
        try {
          const json = JSON.parse(b);
          console.log('Ответ перевода:', JSON.stringify(json[0]));
        } catch (e) {
          console.log('Ошибка ответа Google:', b.slice(0, 200));
        }
        resolve();
      });
    });
    req.on('timeout', () => { req.destroy(); console.log('Google Translate: ТАЙМАУТ'); resolve(); });
    req.on('error', (e) => { console.log('Google Translate ОШИБКА:', e.message); resolve(); });
    req.write(postData);
    req.end();
  });
}

async function runAll() {
  for (const c of clients) {
    await testClient(c);
  }
  await testYtDlp();
  await testTranslation();
  console.log('\n=== ДИАГНОСТИКА ЗАВЕРШЕНА ===');
}
runAll();
