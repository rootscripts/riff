const { app } = require('electron');

app.on('browser-window-created', (event, win) => {
  console.log('[TEST-RUNNER] BrowserWindow created');

  win.webContents.on('console-message', (e, level, message, line, sourceId) => {
    console.log(`[RENDERER] ${message}`);
  });

  win.webContents.on('did-finish-load', async () => {
    const url = win.webContents.getURL();
    console.log('[TEST-RUNNER] Loaded URL:', url);
    if (!url.includes('index.html')) return;

    // Give renderer time to initialize
    await new Promise(r => setTimeout(r, 2500));

    try {
      console.log('[TEST-RUNNER] Executing test script in renderer...');
      const result = await win.webContents.executeJavaScript(`
        (async () => {
          try {
            console.log('[TEST-IN-RENDERER] Setting up audio & track...');
            const audio = el.nativeAudio;
            console.log('[TEST-IN-RENDERER] Initial audio state: src =', audio?.src, 'paused =', audio?.paused, 'readyState =', audio?.readyState);

            // Use one of the real local files
            state.currentTrack = {
              id: 'local_11c6489cd667',
              file: 'local_11c6489cd667.mp3',
              title: 'Test Song',
              artist: 'Test Artist',
              duration: 90,
              platform: 'local',
              url: 'http://127.0.0.1:' + state.serverPort + '/api/local-track?id=local_11c6489cd667'
            };

            state.syncedLyrics = [
              { text: 'Line one of song', time: 0 },
              { text: 'Line two of song', time: 0 },
              { text: 'Line three of song', time: 0 },
              { text: 'Line four of song', time: 0 },
              { text: 'Line five of song', time: 0 }
            ];

            // Set source and start playback
            audio.src = state.currentTrack.url;
            await audio.play().catch(e => console.log('play() catch:', e));
            console.log('[TEST-IN-RENDERER] Playing! audio readyState =', audio.readyState, 'currentTime =', audio.currentTime);

            // Now open sync mode!
            console.log('[TEST-IN-RENDERER] Calling openSyncMode()...');
            openSyncMode();

            console.log('[TEST-IN-RENDERER] Directly after openSyncMode(): syncState.active =', syncState.active, 'overlay hidden =', el.syncModeOverlay.classList.contains('hidden'), 'visible =', el.syncModeOverlay.classList.contains('visible'));

            // Wait a little bit for any async stall watchdog, playTrack, etc.
            await new Promise(r => setTimeout(r, 600));

            console.log('[TEST-IN-RENDERER] 600ms after openSyncMode(): syncState.active =', syncState.active, 'audio.currentTime =', audio.currentTime, 'paused =', audio.paused, 'readyState =', audio.readyState);

            const lines = el.syncModeLyrics ? el.syncModeLyrics.querySelectorAll('.sync-line') : [];
            console.log('[TEST-IN-RENDERER] Found sync-line elements:', lines.length);

            // Check elementFromPoint
            if (lines.length > 0) {
              const rect = lines[0].getBoundingClientRect();
              const hitEl = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
              console.log('[TEST-IN-RENDERER] elementFromPoint for line 0:', hitEl ? (hitEl.tagName + '.' + hitEl.className) : 'null', hitEl === lines[0] ? '(exact match)' : hitEl?.outerHTML?.slice(0, 100));
            }

            // Let the audio play for 1 second so currentTime advances
            await new Promise(r => setTimeout(r, 1000));
            console.log('[TEST-IN-RENDERER] Audio currentTime before taps:', audio.currentTime);

            // Tap 3 lines
            for (let i = 0; i < 3 && i < lines.length; i++) {
              console.log('[TEST-IN-RENDERER] === Triggering click on line', i, '===');
              lines[i].click();
              await new Promise(r => setTimeout(r, 800));
              console.log('[TEST-IN-RENDERER] After click on line', i, ': time =', syncState.lines[i].time, 'currentIndex =', syncState.currentIndex, 'syncedText =', el.syncProgressText?.textContent);
            }

            // Also test Space key!
            console.log('[TEST-IN-RENDERER] === Triggering Space keydown ===');
            const spaceEvent = new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true, cancelable: true });
            window.dispatchEvent(spaceEvent);
            await new Promise(r => setTimeout(r, 500));
            console.log('[TEST-IN-RENDERER] After Space: currentIndex =', syncState.currentIndex, 'syncedText =', el.syncProgressText?.textContent);

            return { success: true };
          } catch (err) {
            console.error('[TEST-IN-RENDERER] Error:', err);
            return { success: false, error: err.stack };
          }
        })()
      `);
      console.log('[TEST-RUNNER] Result:', result);
    } catch (err) {
      console.error('[TEST-RUNNER] executeJavaScript error:', err);
    } finally {
      setTimeout(() => {
        console.log('[TEST-RUNNER] Quitting app...');
        app.quit();
      }, 1500);
    }
  });
});
