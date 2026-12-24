'use strict';

const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const {
  startServer,
  stopServer,
  getServerToken,
  scoreStreamCandidate
} = require('../src/server/server');

test('scoreStreamCandidate rejects karaoke, tribute, and wrong-song candidates', () => {
  const karaokeChannel = scoreStreamCandidate('Yellow', 'Coldplay', 266, {
    title: 'Yellow',
    artist: 'Sing King Karaoke',
    duration: 266
  });
  assert.strictEqual(karaokeChannel, -999);

  const byFraming = scoreStreamCandidate('One Way Ticket', 'ONDA ANDAR', 165, {
    title: 'One Way Ticket (By ONDA ANDAR) [Karaoke Version]',
    artist: 'ONDA ANDAR',
    duration: 165
  });
  const official = scoreStreamCandidate('One Way Ticket', 'ONDA ANDAR', 165, {
    title: 'One Way Ticket',
    artist: 'ONDA ANDAR',
    duration: 165
  });
  assert.ok(official >= 100, `expected official >= 100, got ${official}`);
  assert.ok(byFraming < 0, `expected karaoke/by framing to score negative, got ${byFraming}`);

  const wrongSongSameArtist = scoreStreamCandidate('Hotline Bling', 'Drake', 267, {
    title: "God's Plan",
    artist: 'Drake',
    duration: 200
  });
  assert.strictEqual(wrongSongSameArtist, -999);

  const wrongArtist = scoreStreamCandidate('Yellow', 'Coldplay', 266, {
    title: 'Yellow',
    artist: 'Completely Different Singer',
    duration: 266
  });
  assert.strictEqual(wrongArtist, -999);
});

test('scoreStreamCandidate handles Cyrillic transliteration, variant symmetry, extra tokens, and duration mismatch', () => {
  const cyrExact = scoreStreamCandidate('Ржавый', 'Кишлак', 190, {
    title: 'Rzhavyj',
    artist: 'Kishlak',
    duration: 191
  });
  assert.ok(cyrExact >= 55, `expected Cyrillic/Latin match >= 55, got ${cyrExact}`);

  const orig = scoreStreamCandidate('Maple', 'Chainsaww', 130, {
    title: 'Maple',
    artist: 'Chainsaww',
    duration: 130
  });
  const unrequestedSlowed = scoreStreamCandidate('Maple', 'Chainsaww', 130, {
    title: 'Maple (Slowed & Reverb)',
    artist: 'Chainsaww',
    duration: 155
  });
  assert.ok(orig > unrequestedSlowed + 100, `expected original (${orig}) to strongly beat unrequested slowed (${unrequestedSlowed})`);

  const reqSlowedMatch = scoreStreamCandidate('Maple (Slowed)', 'Chainsaww', 155, {
    title: 'Maple (Slowed)',
    artist: 'Chainsaww',
    duration: 155
  });
  const reqSlowedPlain = scoreStreamCandidate('Maple (Slowed)', 'Chainsaww', 155, {
    title: 'Maple',
    artist: 'Chainsaww',
    duration: 130
  });
  assert.ok(reqSlowedMatch > reqSlowedPlain, `expected requested variant (${reqSlowedMatch}) to beat plain (${reqSlowedPlain})`);

  const clipLastPart = scoreStreamCandidate('Masquerade', 'Siouxxie', 160, {
    title: 'Masquerade Last Part Loop',
    artist: 'Siouxxie',
    duration: 45
  });
  const trueTrack = scoreStreamCandidate('Masquerade', 'Siouxxie', 160, {
    title: 'Masquerade',
    artist: 'Siouxxie',
    duration: 160
  });
  assert.ok(trueTrack >= 100 && clipLastPart < 0, `expected clip/extra-token mismatch (${clipLastPart}) to lose badly against true track (${trueTrack})`);
});

test('exact search lock does not serialize into Favorites or trigger outside search/search-queue', () => {
  const uiCode = fs.readFileSync(path.join(__dirname, '../src/renderer/modules/ui.js'), 'utf8');
  const markStart = uiCode.indexOf('var searchSet = new WeakSet();');
  const hasNativeEnd = uiCode.indexOf('var _dlBarHideTimer = null;', markStart);
  assert.ok(markStart >= 0 && hasNativeEnd > markStart);

  const audioCode = fs.readFileSync(path.join(__dirname, '../src/renderer/modules/audio.js'), 'utf8');
  const helperStart = audioCode.indexOf('function isTrackExactFromSearch(');
  const helperEnd = audioCode.indexOf('function clearPlaybackLoadingUI', helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart);

  const sandbox = {
    window: {},
    state: { platform: 'ytmusic', currentTrackContext: null },
    Object,
    WeakSet,
    String
  };
  vm.runInNewContext(
    uiCode.slice(markStart, hasNativeEnd) + '\n' + audioCode.slice(helperStart, helperEnd),
    sandbox
  );

  const searchTrack = { id: 'dQw4w9WgXcQ', title: 'Track', artist: 'Artist', platform: 'youtube' };
  sandbox.markSearch([searchTrack]);

  assert.strictEqual(searchTrack.exact, true);
  assert.strictEqual(searchTrack._fromSearch, true);

  // Saving to Favorites copies only enumerable properties via JSON/spread.
  const persistedFavorite = JSON.parse(JSON.stringify(searchTrack));
  assert.strictEqual(persistedFavorite._fromSearch, undefined);

  // Even with leftover `exact: true`, Favorites & regular Queue must not lock exact.
  assert.strictEqual(sandbox.isTrackExactFromSearch(persistedFavorite, 'favorites'), false);
  assert.strictEqual(sandbox.isTrackExactFromSearch(persistedFavorite, 'playlist'), false);
  assert.strictEqual(sandbox.isTrackExactFromSearch(persistedFavorite, 'queue'), false);
  assert.strictEqual(sandbox.isTrackExactFromSearch(persistedFavorite, null), false);

  // Search and search-originated tracks remain exact-locked.
  assert.strictEqual(sandbox.isTrackExactFromSearch(searchTrack, 'search'), true);
  assert.strictEqual(sandbox.isTrackExactFromSearch(searchTrack, 'queue'), true);
});

test('/api/local-track?exact=1 rejects title-only fallback lookups', async () => {
  const port = await startServer(0);
  try {
    const res = await new Promise((resolve, reject) => {
      const req = http.get({
        host: '127.0.0.1',
        port,
        path: '/api/local-track?id=ExactMissingId1&title=AnySong&artist=AnyArtist&exact=1',
        headers: { 'x-riff-token': getServerToken() }
      }, (r) => {
        let body = '';
        r.on('data', (c) => { body += c; });
        r.on('end', () => resolve({ statusCode: r.statusCode, body }));
      });
      req.on('error', reject);
    });
    assert.strictEqual(res.statusCode, 404);
  } finally {
    await stopServer();
  }
});
