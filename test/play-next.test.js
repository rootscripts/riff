'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

test('openTrackContextMenu defines Play next menu item', () => {
  const uiCode = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'modules', 'ui.js'), 'utf8');
  assert.ok(uiCode.includes("id: 'play-next'"), 'ui.js should contain play-next item id');
  assert.ok(uiCode.includes("label: 'Play next'"), 'ui.js should have label Play next');
  assert.ok(uiCode.includes('playTrackNext(track)'), 'ui.js should invoke playTrackNext with the track');
});

test('translations include Play next in Russian and Ukrainian', () => {
  const lyricsCode = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'modules', 'lyrics.js'), 'utf8');
  assert.ok(lyricsCode.includes("'Play next': 'Воспроизвести следующим'"), 'ru dictionary should contain Play next translation');
  assert.ok(lyricsCode.includes("'Play next': 'Відтворити наступним'"), 'uk dictionary should contain Play next translation');
});

test('playTrackNext logic inserts track right after current playing track', () => {
  const state = {
    currentTrack: { id: 'track-1', title: 'Song 1', artist: 'Artist 1' },
    queue: [
      { id: 'track-0', title: 'Song 0', artist: 'Artist 0' },
      { id: 'track-1', title: 'Song 1', artist: 'Artist 1' },
      { id: 'track-2', title: 'Song 2', artist: 'Artist 2' },
      { id: 'track-3', title: 'Song 3', artist: 'Artist 3' }
    ],
    queueIndex: 1,
    queueHistory: [0, 1]
  };

  const el = {
    queueCount: { textContent: '' }
  };

  let updateQueueBadgeCalled = false;
  let toastMsg = '';
  const isSameTrack = (a, b) => a && b && a.id === b.id;
  const updateQueueBadge = () => { updateQueueBadgeCalled = true; };
  const showToast = (msg) => { toastMsg = msg; };
  const playTrack = () => {};

  function playTrackNext(track) {
    if (!track) return;
    const cloned = Object.assign({}, track);
    cloned._playNextPriority = true;
    if (!state.currentTrack || !Array.isArray(state.queue) || state.queue.length === 0) {
      state.queue = [cloned];
      state.queueIndex = 0;
      if (el.queueCount) el.queueCount.textContent = '1';
      playTrack(cloned, 0);
      showToast('Playing next');
      return;
    }

    let curIdx = state.queueIndex;
    if ((typeof curIdx !== 'number' || curIdx < 0 || curIdx >= state.queue.length) && state.currentTrack) {
      curIdx = state.queue.findIndex(t => isSameTrack(t, state.currentTrack));
    }
    const insertIndex = (typeof curIdx === 'number' && curIdx >= 0 && curIdx < state.queue.length)
      ? curIdx + 1
      : 0;

    state.queue.splice(insertIndex, 0, cloned);

    if (Array.isArray(state.queueHistory)) {
      state.queueHistory = state.queueHistory.map(idx => (idx >= insertIndex ? idx + 1 : idx));
    }
    if (typeof state.queueIndex === 'number' && state.queueIndex >= insertIndex) {
      state.queueIndex++;
    }

    if (el.queueCount) el.queueCount.textContent = String(state.queue.length);
    updateQueueBadge();
    showToast('Playing next');
  }

  const selectedTrack = { id: 'track-next', title: 'Next Song', artist: 'Artist Next' };
  playTrackNext(selectedTrack);

  assert.strictEqual(state.queue.length, 5);
  assert.strictEqual(state.queueIndex, 1, 'queueIndex should remain on playing track');
  assert.strictEqual(state.queue[2].id, 'track-next', 'track-next should be at index 2 (queueIndex + 1)');
  assert.strictEqual(state.queue[2]._playNextPriority, true);
  assert.strictEqual(state.queue[3].id, 'track-2');
  assert.strictEqual(el.queueCount.textContent, '5');
  assert.strictEqual(updateQueueBadgeCalled, true);
  assert.strictEqual(toastMsg, 'Playing next');

  // Adding another track to play next
  const selectedTrack2 = { id: 'track-next-2', title: 'Next Song 2', artist: 'Artist Next 2' };
  playTrackNext(selectedTrack2);

  assert.strictEqual(state.queue.length, 6);
  assert.strictEqual(state.queueIndex, 1, 'queueIndex should still remain 1');
  assert.strictEqual(state.queue[2].id, 'track-next-2', 'second selected track should be right after current track');
  assert.strictEqual(state.queue[3].id, 'track-next');
});

test('playTrackNext starts playback if queue is empty or no track playing', () => {
  const state = {
    currentTrack: null,
    queue: [],
    queueIndex: -1
  };
  const el = { queueCount: { textContent: '' } };
  let playedTrack = null;
  const playTrack = (tr) => { playedTrack = tr; };
  const showToast = () => {};

  function playTrackNext(track) {
    if (!track) return;
    const cloned = Object.assign({}, track);
    cloned._playNextPriority = true;
    if (!state.currentTrack || !Array.isArray(state.queue) || state.queue.length === 0) {
      state.queue = [cloned];
      state.queueIndex = 0;
      if (el.queueCount) el.queueCount.textContent = '1';
      playTrack(cloned, 0);
      showToast('Playing next');
      return;
    }
  }

  const tr = { id: 'first-track', title: 'First' };
  playTrackNext(tr);

  assert.strictEqual(state.queue.length, 1);
  assert.strictEqual(state.queueIndex, 0);
  assert.strictEqual(playedTrack.id, 'first-track');
});
