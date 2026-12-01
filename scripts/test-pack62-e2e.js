const { app, BrowserWindow } = require('electron');

let verified = false;

function attach(win) {
  const runVerification = async () => {
    if (verified) return;
    verified = true;

    try {
      console.log('[E2E] Waiting for renderer DOMContentLoaded...');
      await win.webContents.executeJavaScript(`
        new Promise(resolve => {
          const check = () => {
            if (typeof window.addTrackToQueue === 'function') resolve();
            else setTimeout(check, 100);
          };
          check();
        })
      `);

      console.log('[E2E] Running Pack 6.2 automated verification...');

      const results = await win.webContents.executeJavaScript(`
        (async () => {
          const res = { t1: {}, t2: {}, pass: true };
          const btn = document.getElementById('btn-play-pause');

          // --- T1 Verification ---
          btn.classList.add('playing', 'is-loading');

          const sBtn = window.getComputedStyle(btn);
          const sBefore = window.getComputedStyle(btn, '::before');
          const sAfter = window.getComputedStyle(btn, '::after');
          const svg = btn.querySelector('.play-pause-morph');
          const sSvg = svg ? window.getComputedStyle(svg) : {};

          res.t1.overflow = sBtn.overflow;
          res.t1.position = sBtn.position;
          res.t1.boxShadow = sBtn.boxShadow;
          res.t1.ringAnimation = sBefore.animationName;
          res.t1.ringDuration = sBefore.animationDuration;
          res.t1.ringPadding = sBefore.padding;
          res.t1.glowAnimation = sAfter.animationName;
          res.t1.glowDuration = sAfter.animationDuration;
          res.t1.iconZIndex = sSvg.zIndex;
          res.t1.ringZIndex = sBefore.zIndex;
          res.t1.glowZIndex = sAfter.zIndex;

          if (sBefore.animationName !== 'riff-ring') res.pass = false;
          if (sAfter.animationName !== 'riff-glow') res.pass = false;
          if (sBefore.animationDuration !== '1.6s' || sAfter.animationDuration !== '1.6s') res.pass = false;
          if (sSvg.zIndex !== '2' || sBefore.zIndex !== '1' || sAfter.zIndex !== '1') res.pass = false;

          // Test body.perf
          document.body.classList.add('perf');
          const pBefore = window.getComputedStyle(btn, '::before');
          const pAfter = window.getComputedStyle(btn, '::after');
          res.t1.perfRingAnimation = pBefore.animationName;
          res.t1.perfGlowDisplay = pAfter.display;

          if (pBefore.animationName !== 'none' || pAfter.display !== 'none') res.pass = false;
          document.body.classList.remove('perf');

          // Clean T1 test classes
          btn.classList.remove('playing', 'is-loading');

          // --- T2 Verification ---
          // Test clicking a track that fails on initial preloaded stream
          const testTrack = {
            id: 'e2e_t2_test_track',
            title: 'E2E T2 Test Song',
            artist: 'E2E Artist',
            duration: 180,
            platform: 'ytmusic',
            _preloadedAt: Date.now(),
            _preloadedStreamUrl: 'http://127.0.0.1:12345/nonexistent-audio.mp3'
          };

          window.addTrackToQueue(testTrack);

          // Check UI state 400ms after track triggered error
          await new Promise(r => setTimeout(r, 400));
          res.t2.buttonHasLoadingDuringRecovery = btn.classList.contains('is-loading');
          res.t2.buttonClassesDuringRecovery = btn.className;

          if (!res.t2.buttonHasLoadingDuringRecovery) {
            res.pass = false;
            res.t2.failureReason = 'Button lost is-loading state during recovery!';
          }

          // Test user cancel click during loading
          const clickEvt = new MouseEvent('click', { bubbles: true, cancelable: true });
          btn.dispatchEvent(clickEvt);

          await new Promise(r => setTimeout(r, 200));
          res.t2.buttonLoadingAfterUserCancel = btn.classList.contains('is-loading');
          res.t2.buttonClassesAfterUserCancel = btn.className;

          if (res.t2.buttonLoadingAfterUserCancel) {
            res.pass = false;
            res.t2.failureReason = 'User click did not cancel loading!';
          }

          return res;
        })()
      `);

      console.log('[E2E] Results:', JSON.stringify(results, null, 2));
      if (!results.pass) {
        console.error('[E2E] FAILED!');
        process.exitCode = 1;
      } else {
        console.log('[E2E] ALL VERIFICATIONS PASSED SUCCESSFULLY!');
      }
    } catch (err) {
      console.error('[E2E] Error running verification:', err);
      process.exitCode = 1;
    } finally {
      app.quit();
    }
  };

  if (win.webContents.isLoading()) {
    win.webContents.on('did-finish-load', runVerification);
  } else {
    runVerification();
  }
}

app.on('browser-window-created', (event, win) => attach(win));
app.whenReady().then(() => {
  BrowserWindow.getAllWindows().forEach(attach);
});
