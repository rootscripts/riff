
'use strict';

  async function updateRightPanelCredits(track) {
    const card = document.getElementById('rp-credits-card');
    const panel = el.rightPanel || document.getElementById('right-panel');
    if (!card || !panel) return;

    if (!track) {
      if (card) { card.classList.add('hidden'); card.innerHTML = ''; }
      panel?.classList.remove('has-credits');
      return;
    }

    if (!getAdv('track_credits', true)) {
      card.classList.add('hidden');
      card.innerHTML = '';
      if (panel.classList.contains('has-credits')) {
        const artworkBox = el.rightPanelArtworkBox || document.getElementById('right-panel-artwork-box');
        if (artworkBox) {
          flipAnimate([artworkBox], () => {
            panel.classList.remove('has-credits');
          });
        } else {
          panel.classList.remove('has-credits');
        }
      }
      return;
    }

    const isLocal = track.platform === 'local' || String(track.id || '').startsWith('local_') || Boolean(track.isLocal);
    const isTikTok = isStaticTikTokTrack(track) || (track && track.platform === 'tiktok');

    const hasInlineLyrics = !isLyricsFullscreenOnly() && ((state.syncedLyrics && state.syncedLyrics.length > 0) || !panel.classList.contains('lyrics-empty'));
    if (!isLocal && !isTikTok && hasInlineLyrics) {
      card.classList.add('hidden');
      card.innerHTML = '';
      if (panel.classList.contains('has-credits')) {
        const artworkBox = el.rightPanelArtworkBox || document.getElementById('right-panel-artwork-box');
        if (artworkBox) {
          flipAnimate([artworkBox], () => {
            panel.classList.remove('has-credits');
          });
        } else {
          panel.classList.remove('has-credits');
        }
      }
      return;
    }

    const token = ++currentCreditsToken;
    try {
      let credits = null;
      let writers = [];
      let composers = [];
      let producers = [];
      let performers = track.artist ? [track.artist] : [];

      if (!isLocal && !isTikTok) {
        const serverBase = state.serverPort ? `http://127.0.0.1:${state.serverPort}` : '';
        const res = await fetch(`${serverBase}/api/track-credits?title=${encodeURIComponent(track.title || '')}&artist=${encodeURIComponent(track.artist || '')}`);
        const data = await res.json();
        if (token !== currentCreditsToken) return;

        const hasInlineLyricsAfterFetch = !isLyricsFullscreenOnly() && ((state.syncedLyrics && state.syncedLyrics.length > 0) || !panel.classList.contains('lyrics-empty'));
        if (!getAdv('track_credits', true) || hasInlineLyricsAfterFetch) {
          card.classList.add('hidden');
          card.innerHTML = '';
          if (panel.classList.contains('has-credits')) {
            const artworkBox = el.rightPanelArtworkBox || document.getElementById('right-panel-artwork-box');
            if (artworkBox) {
              flipAnimate([artworkBox], () => {
                panel.classList.remove('has-credits');
              });
            } else {
              panel.classList.remove('has-credits');
            }
          }
          return;
        }

        credits = data && data.success ? data.credits : null;
        writers = (credits && credits.writers) || [];
        composers = (credits && credits.composers) || [];
        producers = (credits && credits.producers) || [];
        performers = (credits && credits.performers && credits.performers.length) ? credits.performers : (track.artist ? [track.artist] : []);
      }

      const matchedAlbum = (credits && credits.album && credits.album.title) ? credits.album : null;
      if (matchedAlbum && !track.album) {
        track.album = matchedAlbum.title;
      }

    const hasRealCredits = (composers.length > 0 || writers.length > 0 || producers.length > 0);
    const useFallback = isLocal || isTikTok || (!hasRealCredits && getAdv('credits_fallback', true));
    if (!hasRealCredits && !useFallback) {
      card.classList.add('hidden');
      card.innerHTML = '';
      if (panel.classList.contains('has-credits')) {
        const artworkBox = el.rightPanelArtworkBox || document.getElementById('right-panel-artwork-box');
        if (artworkBox) {
          flipAnimate([artworkBox], () => {
            panel.classList.remove('has-credits');
          });
        } else {
          panel.classList.remove('has-credits');
        }
      }
      return;
    }

      const peopleMap = new Map();
      const addPersonRole = (rawName, role) => {
        if (!rawName || typeof rawName !== 'string') return;
        const tokens = (typeof splitArtistTokens === 'function')
          ? splitArtistTokens(rawName).filter(tok => tok.type === 'artist')
          : [{ type: 'artist', value: rawName }];
        for (const tok of tokens) {
          const name = (tok.value || '').trim();
          if (!name) continue;
          const key = name.toLowerCase();
          if (!peopleMap.has(key)) {
            peopleMap.set(key, { displayName: name, roles: new Set() });
          }
          peopleMap.get(key).roles.add(role);
        }
      };

      if (useFallback) {
        const fallbackArtist = track.artist || 'Unknown Artist';
        ['Main Artist', 'Lyricist', 'Producer'].forEach(r => addPersonRole(fallbackArtist, r));
      } else {
        performers.forEach(name => addPersonRole(name, 'Main Artist'));
        composers.forEach(name => addPersonRole(name, 'Composer'));
        writers.forEach(name => addPersonRole(name, 'Lyricist'));
        producers.forEach(name => addPersonRole(name, 'Producer'));
      }

      const platInfo = getTrackPlatformInfo(track);

      let rowsHtml = '';
      let idx = 0;
      for (const p of peopleMap.values()) {
        const rolesStr = Array.from(p.roles).map(r => escapeHtml(t(r))).join(' • ');
        const isFollowed = typeof isArtistFollowed === 'function' ? isArtistFollowed(p.displayName) : false;
        const followBtn = (idx === 0 || p.roles.has('Main Artist'))
          ? `<button type="button" class="rp-credit-follow-btn ${isFollowed ? 'following' : ''}" data-artist="${escapeHtml(p.displayName)}">${escapeHtml(t(isFollowed ? 'Following' : 'Follow'))}</button>`
          : '';
        rowsHtml += `
          <div class="rp-credit-person-row">
            <div class="rp-credit-person-info">
              <span class="rp-credit-person-name" data-artist="${escapeHtml(p.displayName)}">${escapeHtml(p.displayName)}</span>
              <span class="rp-credit-person-roles">${rolesStr}</span>
            </div>
            ${followBtn}
          </div>
        `;
        idx++;
      }

      const albumRowHtml = matchedAlbum ? `
        <div class="rp-credits-album-row" id="rp-credits-album-btn"><img class="rp-credits-album-cover" src="${escapeHtml(matchedAlbum.cover || '')}" alt="" onerror="this.style.display='none'" /><div class="rp-credit-person-info"><span class="rp-credit-person-roles">${escapeHtml(t('Album'))}</span><span class="rp-credits-album-name">${escapeHtml(matchedAlbum.title)}${matchedAlbum.year ? ' • ' + escapeHtml(matchedAlbum.year) : ''}</span></div></div>
      ` : '';

      card.innerHTML = `
        <div class="rp-credits-head"><span class="rp-credits-heading">${escapeHtml(t('Credits'))}</span></div>
        ${rowsHtml}
        ${albumRowHtml}
        <div class="rp-credits-source-row"><span class="rp-credit-person-roles">${escapeHtml(t('Audio source'))}</span><div class="rp-credits-source-badge">${platInfo.svg}<span>${escapeHtml(platInfo.name)}</span></div></div>
      `;
      card.classList.remove('hidden');

      const albumBtn = card.querySelector('#rp-credits-album-btn');
      if (albumBtn && matchedAlbum) {
        albumBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (typeof openAlbum === 'function') {
            openAlbum(matchedAlbum);
          }
        });
      }

      card.querySelectorAll('.rp-credit-person-name').forEach(elem => {
        elem.addEventListener('click', (e) => {
          e.stopPropagation();
          const artistName = elem.getAttribute('data-artist');
          if (artistName && typeof openArtistProfile === 'function') {
            openArtistProfile(artistName);
          }
        });
      });

      card.querySelectorAll('.rp-credit-follow-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const artistName = btn.getAttribute('data-artist');
          if (artistName && typeof toggleFollowArtist === 'function') {
            const nowFollowed = toggleFollowArtist(artistName);
            btn.classList.toggle('following', !!nowFollowed);
            btn.textContent = t(nowFollowed ? 'Following' : 'Follow');
          }
        });
      });

      const artworkBox = el.rightPanelArtworkBox || document.getElementById('right-panel-artwork-box');
      if (!panel.classList.contains('has-credits')) {
        if (artworkBox) {
          flipAnimate([artworkBox], () => {
            panel.classList.add('has-credits');
          });
        } else {
          panel.classList.add('has-credits');
        }
      } else {
        panel.classList.add('has-credits');
      }
    } catch (_) {
      if (token !== currentCreditsToken) return;
      card.classList.add('hidden');
      card.innerHTML = '';
      if (panel.classList.contains('has-credits')) {
        const artworkBox = el.rightPanelArtworkBox || document.getElementById('right-panel-artwork-box');
        if (artworkBox) {
          flipAnimate([artworkBox], () => {
            panel.classList.remove('has-credits');
          });
        } else {
          panel.classList.remove('has-credits');
        }
      }
    }
  }

  function updatePlaylistDetailBanner(thumbUrl) {
    const banner = document.getElementById('playlist-header-banner');
    if (!banner) return;
    if (!getAdv('banners', true)) {
      banner.style.display = 'none';
      return;
    }
    banner.style.display = '';
    const bannerImg = banner.querySelector('.banner-image') || banner;
    const globalMedia = localStorage.getItem('riff_banner_media');
    const mediaToUse = globalMedia || thumbUrl;

    if (!mediaToUse) {
      banner.style.opacity = '0';
      bannerImg.style.backgroundImage = 'none';
      const vid = banner.querySelector('video.banner-video');
      if (vid) vid.remove();
      return;
    }

    const isVideo = /\.(mp4|webm)($|\?)/i.test(mediaToUse);
    if (isVideo) {
      bannerImg.style.backgroundImage = 'none';
      let vid = banner.querySelector('video.banner-video');
      if (!vid) {
        vid = document.createElement('video');
        vid.className = 'banner-video';
        vid.autoplay = true;
        vid.loop = true;
        vid.muted = true;
        vid.playsInline = true;
        banner.appendChild(vid);
      }
      if (vid.src !== mediaToUse) {
        vid.src = mediaToUse;
        vid.play().catch(() => {});
      }
      banner.style.opacity = '1';
      return;
    }

    const vid = banner.querySelector('video.banner-video');
    if (vid) vid.remove();

    const img = new Image();
    img.src = mediaToUse;
    img.onload = () => {
      bannerImg.style.backgroundImage = `url("${mediaToUse}")`;
      banner.style.opacity = '1';
    };
    img.onerror = () => {
      banner.style.opacity = '0';
    };
  }


  async function fetchArtistCardForSearch(query, token, searchTracks) {
    const container = document.getElementById('search-artist-card-container');
    if (!container) return;
    try {
      const normQ = normalizeImportText(query);
      let lookupName = query;
      let viaTrack = false;
      const topArtist = Array.isArray(searchTracks) && searchTracks[0] ? autoplayArtistList(searchTracks[0])[0] : '';
      if (topArtist) {
        const na = normalizeImportText(topArtist);
        const latQ = typeof normalizeForMatch === 'function' ? normalizeForMatch(query) : normQ;
        const latA = typeof normalizeForMatch === 'function' ? normalizeForMatch(topArtist) : na;
        const escaped = na.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const first3 = searchTracks.slice(0, 3);
        const shareArtist = first3.length > 0 && first3.every(t => {
          const a = autoplayArtistList(t)[0] || '';
          return a && (a.toLowerCase() === topArtist.toLowerCase() || (typeof normalizeForMatch === 'function' && normalizeForMatch(a) === latA));
        });
        const translitMatch = Boolean(latA && latQ && (latA === latQ || latQ.includes(latA) || latA.includes(latQ)));
        const regexMatch = na.length >= 2 && na !== normQ && new RegExp('(^|\\s)' + escaped + '(\\s|$)').test(normQ);

        if (shareArtist || translitMatch || regexMatch) {
          lookupName = topArtist;
          viaTrack = true;
        }
      }

      const hintForSearch = (Array.isArray(searchTracks) && searchTracks[0] && searchTracks[0].title) ? searchTracks[0].title : '';
      const res = await fetch(`http://127.0.0.1:${state.serverPort}/api/artist?name=${encodeURIComponent(lookupName)}&hintTrack=${encodeURIComponent(hintForSearch)}`);
      const data = await res.json();
      if (state.searchToken !== token) return;
      if (!data.success || !data.artist || !data.artist.name) return;
      if (!data.artist.isKnownArtist) return;

      const artist = data.artist;
      const normA = normalizeImportText(artist.name);
      const latArtist = typeof normalizeForMatch === 'function' ? normalizeForMatch(artist.name) : normA;
      const latQ = typeof normalizeForMatch === 'function' ? normalizeForMatch(query) : normQ;

      if (!viaTrack) {
        const isExact = (normA === normQ) || (latArtist && latQ && latArtist === latQ);
        const isClose = ((normA.startsWith(normQ) || normQ.startsWith(normA)) && Math.abs(normA.length - normQ.length) <= 3) ||
                        ((latArtist.startsWith(latQ) || latQ.startsWith(latArtist)) && Math.abs(latArtist.length - latQ.length) <= 3);
        if (!isExact && !isClose) return;
        if (Array.isArray(searchTracks) && searchTracks.length > 0) {
          const topTrackTitle = normalizeImportText(searchTracks[0].title || '');
          const latTopTrackTitle = typeof normalizeForMatch === 'function' ? normalizeForMatch(searchTracks[0].title || '') : topTrackTitle;
          if ((topTrackTitle === normQ || latTopTrackTitle === latQ) && normA !== normQ && latArtist !== latQ) return;
        }
      }

      const avatarUrl = artist.avatar || (searchTracks && searchTracks[0] ? searchTracks[0].thumbnail : '');
      const directMonthly = Number(artist.monthlyListenersCount);
      const fans = (Number.isFinite(directMonthly) && directMonthly > 0)
        ? Math.round(directMonthly)
        : (parseListenerCount(artist.monthlyListeners) || parseListenerCount(artist.fans || artist.nb_fan || 0));
      const formattedFans = fans > 0 ? formatCount(fans) : '';
      const label = formattedFans ? `Artist \u2022 ${formattedFans} listeners` : 'Artist';
      container.innerHTML = `
        <div class="search-artist-section">
          <div class="section-sub-header">
            <h3 data-i18n>${typeof t === 'function' ? t('Top result') : 'Top result'}</h3>
          </div>
          <div class="search-artist-card" role="button" tabindex="0">
            <div class="search-artist-avatar-wrap">
              ${avatarUrl ? `<img class="search-artist-avatar" loading="lazy" decoding="async" src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(artist.name)}" />` : '<div style="width:100%;height:100%;background:var(--md-sys-color-surface-container);"></div>'}
            </div>
            <div class="search-artist-info">
              <span class="search-artist-name">${escapeHtml(artist.name)}${artist.isVerified ? VERIFIED_CHECK_SVG : ''}</span>
              <span class="search-artist-label">${escapeHtml(label)}</span>
            </div>
          </div>
        </div>
      `;
      const open = () => {
        recordSearchArtist(artist.name, avatarUrl, artist.isVerified);
        openArtistProfile(artist.name, searchTracks && searchTracks[0] ? searchTracks[0] : null);
      };
      const card = container.querySelector('.search-artist-card');
      if (card) {
        card.addEventListener('click', open);
      }
      if (typeof applySearchFilter === 'function') applySearchFilter(currentSearchFilter);
    } catch (e) {}
  }

  var albumResolved = new Map();
  {
    const origAlbumSet = albumResolved.set.bind(albumResolved);
    albumResolved.set = (k, v) => {
      const res = origAlbumSet(k, v);
      if (albumResolved.size > 40) {
        if (typeof boundMap === 'function') boundMap(albumResolved, 40);
        else {
          const oldest = albumResolved.keys().next().value;
          if (oldest !== undefined) albumResolved.delete(oldest);
        }
      }
      return res;
    };
  }

  function normalizeMatchText(str) {
    if (!str) return '';
    return str
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
  }


  async function resolveAlbumTrack(album, t) {
    if (!album || !t) return null;
    if (t.url || t.platform === 'local') return t;
    const albumId = album.id || '';
    const trackNo = t.no != null ? t.no : 1;
    const cacheKey = `${albumId}:${trackNo}`;
    if (albumResolved.has(cacheKey)) {
      return albumResolved.get(cacheKey);
    }

    const query = `${t.artist || album.artist || ''} ${t.title || ''}`.trim();
    const platform = state.platform || 'youtube';
    let picked = null;
    try {
      const url = `http://127.0.0.1:${state.serverPort}/api/search?q=${encodeURIComponent(query)}&platform=${platform}&limit=5`;
      const res = await fetch(url);
      const data = await res.json();
      const results = (data && Array.isArray(data.tracks)) ? data.tracks.slice(0, 5) : [];
      if (results.length > 0) {
        const normAlbumTitle = normalizeMatchText(t.title);
        const matching = normAlbumTitle
          ? results.filter(cand => normalizeMatchText(cand.title).includes(normAlbumTitle))
          : results;
        const targetSec = t.durationMs ? t.durationMs / 1000 : null;

        if (matching.length > 0) {
          if (targetSec != null) {
            picked = matching.find(c => {
              const cSec = toSeconds(c.duration);
              return cSec > 0 && Math.abs(cSec - targetSec) <= 6;
            }) || matching[0];
          } else {
            picked = matching[0];
          }
        } else {
          picked = results[0];
        }
      }
    } catch (err) {
      console.warn('[albums] resolve error:', err);
    }

    if (picked) {
      albumResolved.set(cacheKey, picked);
    }
    return picked;
  }

  async function playAlbumFrom(album, tracks, startIndex = 0) {
    if (!album || !tracks || !tracks.length) return;
    const runId = ++currentAlbumPlayRunId;

    const startIdx = Math.max(0, Math.min(startIndex, tracks.length - 1));
    const firstResolved = await resolveAlbumTrack(album, tracks[startIdx]);

    if (currentAlbumPlayRunId !== runId) return;

    if (!firstResolved) {
      showToast('Track not found', 'warning');
      return;
    }

    playTrack(firstResolved, [firstResolved], 0, 'album');

    const hasBusy = typeof beginBusy === 'function';
    if (hasBusy) beginBusy('import');

    try {
      const remaining = tracks.map((t, idx) => ({ t, idx })).filter(item => item.idx !== startIdx);
      const resolvedMap = new Map();
      let skippedCount = 0;

      await pool(remaining, 4, async (item) => {
        if (currentAlbumPlayRunId !== runId) return;
        const resTrack = await resolveAlbumTrack(album, item.t);
        if (currentAlbumPlayRunId !== runId) return;
        if (resTrack) {
          resolvedMap.set(item.idx, resTrack);
        } else {
          skippedCount++;
        }
      });

      if (currentAlbumPlayRunId !== runId) return;

      for (let i = 0; i < tracks.length; i++) {
        if (i === startIdx) continue;
        const cand = resolvedMap.get(i);
        if (!cand) continue;
        const alreadyInQueue = state.queue.some(q => isSameTrack(q, cand));
        if (!alreadyInQueue) {
          state.queue.push(cand);
        }
      }
      updateQueueBadge();
      if (state.currentView === 'queue') renderQueueView();

      if (skippedCount > 0) {
        showToast(`${skippedCount} tracks not found`, 'warning');
      }
    } finally {
      if (hasBusy) endBusy('import');
    }
  }

  var currentAlbumForFeedback = null;
  var mixFeedbackBusy = false;


  function getSavedAlbums() {
    try {
      const raw = localStorage.getItem('riff_saved_albums');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function setSavedAlbums(list) {
    try {
      localStorage.setItem('riff_saved_albums', JSON.stringify(list));
    } catch (_) {}
    updateAlbumsCount();
    if (typeof renderSidebarLibraryFeed === 'function') renderSidebarLibraryFeed();
  }

  window.updateAlbumsCount = updateAlbumsCount;
  function updateAlbumsCount() {
    setNavCount(document.getElementById('albums-count'), getSavedAlbums().length);
  }

  function renderSavedAlbums() {
    const container = document.getElementById('saved-albums-grid');
    if (!container) return;
    const saved = typeof getSavedAlbums === 'function' ? [...getSavedAlbums()] : [];
    const showLocal = localStorage.getItem('riff_show_local') !== 'false';
    const localCnt = (state.localTracks && state.localTracks.length) || 0;

    if (!showLocal && saved.length === 0) {
      container.innerHTML = '<div class="empty-hint" style="padding: 48px 0; text-align: center; width: 100%;">No saved albums yet. Save albums from the album view.</div>';
      return;
    }

    let html = '';
    if (showLocal) {
      html += `
        <div class="search-album-card local-album-card" id="card-saved-local" role="button" tabindex="0">
          <div class="search-album-cover local-grad" style="display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg, #1e293b, #0f172a);">
            <img class="search-album-cover" src="../../assets/local.png" alt="My files" onerror="this.style.display='none'" style="width:100%;height:100%;object-fit:cover;border-radius:inherit;" />
          </div>
          <div class="search-album-info">
            <span class="search-album-title">${escapeHtml(t('My files'))}</span>
            <span class="search-album-sub">${localCnt} ${localCnt === 1 ? 'file' : 'files'}</span>
          </div>
        </div>
      `;
    }

    html += saved.map((album, idx) => {
      const sub = [album.type || 'Album', album.artist || ''].filter(Boolean).join(' · ');
      return `
        <div class="search-album-card" data-album-idx="${idx}" role="button" tabindex="0">
          ${album.cover ? `<img class="search-album-cover" src="${escapeHtml(album.cover)}" alt="${escapeHtml(album.title || '')}" loading="lazy" decoding="async" onerror="this.style.display='none'" />` : '<div class="search-album-cover" style="display:flex;align-items:center;justify-content:center;background:var(--md-sys-color-surface-container-high);"><svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor" style="color:var(--md-sys-color-outline);"><path fill="currentColor" d="M13.75 2C13.75 1.58579 13.4142 1.25 13 1.25C12.5858 1.25 12.25 1.58579 12.25 2V14.5359C11.4003 13.7384 10.2572 13.25 9 13.25C6.37665 13.25 4.25 15.3766 4.25 18C4.25 20.6234 6.37665 22.75 9 22.75C11.6234 22.75 13.75 20.6234 13.75 18V6.243C14.9875 7.77225 16.8795 8.75 19 8.75C19.4142 8.75 19.75 8.41421 19.75 8C19.75 7.58579 19.4142 7.25 19 7.25C16.1005 7.25 13.75 4.8995 13.75 2Z"/></svg></div>'}
          <div class="search-album-info">
            <span class="search-album-title" data-tooltip="${escapeHtml(album.title || '')}">${escapeHtml(album.title || '')}</span>
            <span class="search-album-sub" data-tooltip="${escapeHtml(sub)}">${escapeHtml(sub)}</span>
          </div>
        </div>
      `;
    }).join('');

    container.innerHTML = html;

    const localCard = container.querySelector('#card-saved-local');
    if (localCard) {
      localCard.addEventListener('click', () => switchView('local'));
      localCard.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          switchView('local');
        }
      });
    }

    const cards = container.querySelectorAll('.search-album-card[data-album-idx]');
    cards.forEach(card => {
      const idx = parseInt(card.dataset.albumIdx, 10);
      const alb = saved[idx];
      if (!alb) return;
      card.addEventListener('click', () => openAlbum(alb));
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          openAlbum(alb);
        }
      });
    });
  }
  window.renderSavedAlbums = renderSavedAlbums;

  var currentAlbumRunId = 0;

  async function openAlbum(album) {
    if (!album || !album.id) return;
    if (state.currentView === 'album' && state.currentAlbum && state.currentAlbum.id === album.id && state.currentAlbum._tracks && state.currentAlbum._tracks.length > 0) {
      return;
    }
    const runId = ++currentAlbumRunId;

    state.currentAlbum = album;
    currentAlbumForFeedback = album;
    state.previousView = state.currentView;
    switchView('album');

    const albumView = document.getElementById('view-album');
    const isDailyMix = album.type === 'Daily Mix' || !!album.isDailyMix || String(album.id || '').startsWith('daily-mix') || String(album.id || '').startsWith('dm_');
    if (albumView) {
      albumView.classList.toggle('is-daily-mix', isDailyMix);
    }
    const feedbackData = getMixFeedback();
    const existingRating = (feedbackData.ratingsByMix && album.id) ? feedbackData.ratingsByMix[album.id] : null;

    const bLike = document.getElementById('btn-dm-like');
    const bDislike = document.getElementById('btn-dm-dislike');
    if (bLike && bDislike) {
      if (isDailyMix) {
        bLike.style.display = 'inline-flex';
        bDislike.style.display = 'inline-flex';
        syncDailyMixRatingButtons(existingRating);
        bLike.onclick = (e) => { e.preventDefault(); e.stopPropagation(); handleDailyMixRating(true); };
        bDislike.onclick = (e) => { e.preventDefault(); e.stopPropagation(); handleDailyMixRating(false); };
      } else {
        bLike.style.display = 'none';
        bDislike.style.display = 'none';
      }
    }

    const mixFeedbackEl = document.getElementById('daily-mix-feedback');
    const btnSaveAlbum = document.getElementById('btn-save-album');
    if (!isDailyMix) {
      if (mixFeedbackEl) {
        mixFeedbackEl.classList.add('hidden');
        mixFeedbackEl.style.display = 'none';
      }
      if (btnSaveAlbum) {
        btnSaveAlbum.style.display = 'inline-flex';
        const updateBtnState = () => {
          const list = getSavedAlbums();
          const isSaved = list.some(a => (album.id && a.id === album.id) || (album.title && a.title === album.title && a.artist === album.artist));
          const svg = btnSaveAlbum.querySelector('svg');
          if (svg) svg.setAttribute('fill', isSaved ? 'currentColor' : 'none');
          btnSaveAlbum.classList.toggle('active', isSaved);
          btnSaveAlbum.setAttribute('data-tooltip', isSaved ? 'Remove from saved albums' : 'Save album');
        };
        updateBtnState();
        btnSaveAlbum.onclick = (e) => {
          e.stopPropagation();
          let list = getSavedAlbums();
          const idx = list.findIndex(a => (album.id && a.id === album.id) || (album.title && a.title === album.title && a.artist === album.artist));
          if (idx >= 0) {
            list.splice(idx, 1);
          } else {
            list.unshift({
              id: album.id,
              title: album.title || '',
              artist: album.artist || '',
              cover: album.cover || '',
              type: album.type || 'Album',
              year: album.year || '',
              trackCount: album.trackCount || (album._tracks ? album._tracks.length : 0)
            });
            if (localStorage.getItem('riff_like_album_tracks') === 'true' && album._tracks && Array.isArray(album._tracks)) {
              let favAdded = false;
              album._tracks.forEach(tr => {
                if (tr && !state.favorites.some(f => isSameTrack(f, tr))) {
                  state.favorites.unshift(typeof stampAddedAt === 'function' ? stampAddedAt(tr) : tr);
                  if (typeof window.invalidateFavoritesIndex === 'function') window.invalidateFavoritesIndex();
                  favAdded = true;
                }
              });
              if (favAdded) {
                localStorage.setItem('devsize_favorites', JSON.stringify(state.favorites));
                if (typeof updateFavoritesBadge === 'function') updateFavoritesBadge();
                if (typeof updateFavoriteIcon === 'function') updateFavoriteIcon();
                if (state.currentView === 'favorites' && typeof renderFavoritesView === 'function') renderFavoritesView();
              }
            }
          }
          setSavedAlbums(list);
          updateBtnState();
          if (state.currentView === 'albums') {
            renderSavedAlbums();
          }
        };
      }
    } else {
      if (btnSaveAlbum) {
        btnSaveAlbum.style.display = 'none';
      }
      if (mixFeedbackEl) {
        if (!existingRating) {
          mixFeedbackEl.classList.remove('hidden');
          mixFeedbackEl.style.display = 'inline-flex';
        } else {
          mixFeedbackEl.classList.add('hidden');
          mixFeedbackEl.style.display = 'none';
        }
      }
    }

    const btnPlayAlbum = document.getElementById('btn-play-album');
    if (btnPlayAlbum) {
      btnPlayAlbum.onclick = (e) => {
        if (e) e.stopPropagation();
        const list = album._tracks || [];
        if (!list.length) return;
        state.isRadioQueue = false;
        state.queueHistory = [];
        if (state.isShuffle) {
          state.isShuffle = false;
          localStorage.setItem('riff_shuffle', '0');
          if (el.btnShuffle) el.btnShuffle.classList.remove('active');
          const btnTvkShuffle = document.getElementById('btn-tvk-shuffle');
          if (btnTvkShuffle) btnTvkShuffle.classList.remove('active');
        }
        playTrack(list[0], list, 0, 'album');
      };
    }

    const btnShuffleAlbum = document.getElementById('btn-shuffle-album');
    if (btnShuffleAlbum) {
      btnShuffleAlbum.onclick = (e) => {
        if (e) e.stopPropagation();
        const list = album._tracks || [];
        if (!list.length) return;
        const shuffled = typeof window.smartShuffleList === 'function' ? window.smartShuffleList(list) : [...list];
        state.isRadioQueue = false;
        state.queueHistory = [];
        if (!state.isShuffle) {
          state.isShuffle = true;
          localStorage.setItem('riff_shuffle', '1');
          if (el.btnShuffle) el.btnShuffle.classList.add('active');
          const btnTvkShuffle = document.getElementById('btn-tvk-shuffle');
          if (btnTvkShuffle) btnTvkShuffle.classList.add('active');
        }
        playTrack(shuffled[0], shuffled, 0, 'album');
      };
    }

    const btnQueueAlbum = document.getElementById('btn-album-queue');
    if (btnQueueAlbum) {
      btnQueueAlbum.onclick = (e) => {
        if (e) e.stopPropagation();
        const list = album._tracks || [];
        if (!list.length) return;
        if (!Array.isArray(state.queue)) state.queue = [];
        state.queue.push(...list);
        if (typeof updateQueueBadge === 'function') updateQueueBadge();
        if (typeof window.refreshQueuePanel === 'function') window.refreshQueuePanel();
      };
    }

    const handleAlbumMore = (e) => {
      openAlbumInAppMenu(e, album);
    };
    const btnAlbumMore = document.getElementById('btn-album-more');
    if (btnAlbumMore) {
      btnAlbumMore.onclick = handleAlbumMore;
    }
    const albumSide = document.querySelector('.album-side');
    if (albumSide) {
      albumSide.oncontextmenu = handleAlbumMore;
    }

    const resolvedAlbumCover = Array.isArray(album.cover)
      ? (album.cover.find(u => typeof u === 'string' && u.trim()) || '')
      : (typeof album.cover === 'string' ? album.cover.trim() : '');
    const albMainScrollEl = el.mainContent || document.getElementById('main-content') || document.querySelector('.main-content');
    if (albMainScrollEl) albMainScrollEl.scrollTop = 0;
    const albViewScrollEl = document.getElementById('view-album');
    if (albViewScrollEl) albViewScrollEl.scrollTop = 0;
    const coverEl = document.getElementById('album-detail-cover');
    if (coverEl) {
      coverEl.classList.remove('dm-cover-wrap', 'mix-halftone-ready', 'mix-halftone-fallback');
      delete coverEl.dataset.halftoneToken;
      if (isDailyMix) {
        const rawGrid = Array.isArray(album.gridCovers) ? album.gridCovers.filter(u => typeof u === 'string' && u.trim()) : [];
        const uniqueCovers = [];
        const seenCovers = new Set();
        const pushCover = (u) => {
          const clean = typeof u === 'string' ? u.trim() : '';
          if (clean && !seenCovers.has(clean) && uniqueCovers.length < 4) {
            seenCovers.add(clean);
            uniqueCovers.push(clean);
          }
        };
        rawGrid.forEach(pushCover);
        if (uniqueCovers.length < 4 && Array.isArray(album.tracks)) {
          album.tracks.forEach((tr) => {
            if (!tr || uniqueCovers.length >= 4) return;
            const thumb = (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(tr) : '') || tr.cover || tr.thumbnail || tr.image || tr.artworkUrl || '';
            pushCover(thumb);
          });
        }
        if (uniqueCovers.length === 0 && resolvedAlbumCover) pushCover(resolvedAlbumCover);
        const fourCovers = [];
        for (let i = 0; i < 4; i++) {
          fourCovers.push(uniqueCovers.length > 0 ? uniqueCovers[i % uniqueCovers.length] : '');
        }
        const titleNumMatch = typeof album.title === 'string' ? album.title.match(/(\d+)\s*$/) : null;
        const idNumMatch = typeof album.id === 'string' ? album.id.match(/(?:daily-mix-|dm_\d{4}-\d{2}-\d{2}_)(\d+)/) : null;
        const mixNum = titleNumMatch ? titleNumMatch[1] : (idNumMatch ? idNumMatch[1] : '');
        coverEl.innerHTML = `<div class="sp-grid-cover dm-detail-grid">${fourCovers.map(c => c ? `<img decoding="async" src="${escapeHtml(c)}" alt="" onerror="this.style.visibility='hidden'" />` : '<span></span>').join('')}</div>`;
        if (mixNum && typeof window.attachDailyMixOverlay === 'function') {
          window.attachDailyMixOverlay(coverEl, fourCovers, mixNum);
        } else if (uniqueCovers.length > 0) {
          coverEl.classList.add('dm-cover-wrap');
          const htImg = document.createElement('img');
          htImg.className = 'mix-halftone-img';
          htImg.alt = '';
          htImg.decoding = 'async';
          htImg.setAttribute('aria-hidden', 'true');
          coverEl.appendChild(htImg);
          if (typeof window.applyMixHalftone === 'function') {
            window.applyMixHalftone(coverEl, fourCovers);
          }
        }
      } else if (album.gridCovers && Array.isArray(album.gridCovers) && album.gridCovers.length >= 4) {
        coverEl.innerHTML = `
          <div class="sp-grid-cover" style="width:100%;height:100%;aspect-ratio:1;border-radius:10px;overflow:hidden;gap:2px;padding:2px;background:var(--md-sys-color-surface-container);">
            ${album.gridCovers.slice(0, 4).map(c => `<img loading="lazy" decoding="async" src="${escapeHtml(c)}" style="border-radius:4px;" />`).join('')}
          </div>
        `;
      } else {
        coverEl.innerHTML = resolvedAlbumCover
          ? `<img decoding="async" src="${escapeHtml(resolvedAlbumCover)}" alt="${escapeHtml(album.title)}" style="width:100%;height:100%;aspect-ratio:1;border-radius:10px;object-fit:cover;box-shadow:none;" />`
          : '<div style="width:100%;height:100%;aspect-ratio:1;border-radius:10px;background:var(--md-sys-color-surface-container);"></div>';
      }
      if (typeof bindCoverHoldZoom === 'function') bindCoverHoldZoom(coverEl);
    }

    const titleEl = document.getElementById('album-detail-title');
    if (titleEl) titleEl.textContent = album.title || 'Untitled album';

    const artistBtn = document.getElementById('album-detail-artist');
    if (artistBtn) {
      if (isDailyMix) {
        artistBtn.textContent = '';
        artistBtn.style.display = 'none';
      } else {
        artistBtn.style.display = '';
        const artistName = album.artist || '';
        renderClickableArtists(artistBtn, artistName);
        if (typeof applyArtistAvatar === 'function') applyArtistAvatar(artistBtn, artistName, null, 20);
        artistBtn.setAttribute('data-tooltip', `View ${artistName}`);
      }
      artistBtn.onclick = null;
    }

    const countEl = document.getElementById('album-detail-count');
    const buildMixMetaText = (trackArr) => {
      const list = Array.isArray(trackArr) ? trackArr : [];
      const seenA = new Set();
      const artistList = [];
      let totalSec = 0;
      for (const tr of list) {
        if (!tr) continue;
        const d = Number(tr.duration) || 0;
        if (d > 0) totalSec += d;
        const rawA = String(tr.artist || tr.uploader || '').replace(/\s*-\s*Topic$/i, '').trim();
        if (rawA) {
          const primary = rawA.split(/[,;&\/]|\s+(?:feat\.?|ft\.?|featuring)\s+/i)[0].trim();
          const key = primary.toLowerCase();
          if (primary && !seenA.has(key) && key !== 'various artists' && key !== 'unknown artist' && artistList.length < 4) {
            seenA.add(key);
            artistList.push(primary);
          }
        }
      }
      if (artistList.length === 0 && typeof album.artist === 'string' && album.artist.trim() && album.artist !== 'Daily Mix') {
        album.artist.split(',').slice(0, 4).forEach(s => { const t = s.trim(); if (t) artistList.push(t); });
      }
      const n = list.length || album.trackCount || 0;
      const cntTxt = n > 0 ? `${n} track${n === 1 ? '' : 's'}` : '';
      let durTxt = '';
      if (totalSec > 0) {
        const hrs = Math.floor(totalSec / 3600);
        const mins = Math.floor((totalSec % 3600) / 60);
        const secs = Math.round(totalSec % 60);
        if (hrs > 0) durTxt = `${hrs}h ${mins}m`;
        else if (mins > 0) durTxt = `${mins} min ${secs} sec`;
        else durTxt = `${secs} sec`;
      }
      return [artistList.join(', '), cntTxt, durTxt].filter(Boolean).join(' · ') || 'Daily Mix';
    };
    const baseCount = album.trackCount ? `${album.trackCount} track${album.trackCount === 1 ? '' : 's'}` : '';
    const initialMeta = isDailyMix ? buildMixMetaText(album.tracks) : [album.type || 'Album', album.year, baseCount].filter(Boolean).join(' · ');
    if (countEl) countEl.textContent = initialMeta || 'Album';

    const albumHeroFx = document.getElementById('album-hero-fx');
    const firstTrackThumb = (Array.isArray(album.tracks) && album.tracks[0])
      ? ((typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(album.tracks[0]) : '') || album.tracks[0].thumbnail || album.tracks[0].cover || '')
      : '';
    const colorCover = (album.gridCovers && album.gridCovers[0]) || resolvedAlbumCover || firstTrackThumb || '';
    if (colorCover) {
      getCoverDominantColors(colorCover).then(([domColor]) => {
        if (state.currentView === 'album' && currentAlbumRunId === runId) {
          if (albumView) albumView.style.setProperty('--playlist-accent-color', domColor);
          if (albumHeroFx) albumHeroFx.style.setProperty('--playlist-accent-color', domColor);
          document.documentElement.style.setProperty('--playlist-accent-color', domColor);
        }
      });
    } else {
      if (albumView) albumView.style.removeProperty('--playlist-accent-color');
      if (albumHeroFx) albumHeroFx.style.removeProperty('--playlist-accent-color');
      document.documentElement.style.removeProperty('--playlist-accent-color');
    }

    const listEl = document.getElementById('album-tracks-list');

    const renderAlbumTracks = (tracksToRender, albumArtistToUse, albumYearToUse, resetScroll = true) => {
      if (artistBtn) {
        if (album.type === 'Daily Mix') {
          artistBtn.textContent = '';
          artistBtn.style.display = 'none';
        } else if (albumArtistToUse) {
          artistBtn.style.display = '';
          renderClickableArtists(artistBtn, albumArtistToUse);
          artistBtn.setAttribute('data-tooltip', `View ${albumArtistToUse}`);
          artistBtn.onclick = null;
        }
      }

      if (countEl) {
        if (isDailyMix) {
          countEl.textContent = buildMixMetaText(tracksToRender);
        } else {
          const cnt = `${tracksToRender.length} track${tracksToRender.length === 1 ? '' : 's'}`;
          countEl.textContent = [album.type || 'Album', albumYearToUse, cnt].filter(Boolean).join(' · ');
        }
      }

      const currentCanonicalId = state.currentTrack ? getTrackCanonicalId(state.currentTrack) : '';
      const albumTrackItems = tracksToRender.map((t, idx) => {
        const strippedTitle = typeof stripBracketTranslation === 'function' ? stripBracketTranslation(t.title || '') : (t.title || '');
        const cleanTitleNoFeat = String(strippedTitle).replace(/\s*[\(\[]\s*(?:feat\.?|ft\.?|prod\.?|featuring)[^)]*[\)\]]/gi, '').trim();
        const cleanArtistMain = String(t.artist || albumArtistToUse || album.artist || '').split(/[,;&\/]|feat\.?|ft\.?/i)[0].trim();
        return {
          id: (t.url || t.platform === 'local') ? t.id : ('alb_' + album.id + '_' + idx),
          title: strippedTitle,
          artist: t.artist || albumArtistToUse || album.artist || 'Unknown artist',
          albumArtist: albumArtistToUse || album.artist || '',
          album: album.title || '',
          duration: t.duration || Math.round((t.durationMs || 0) / 1000),
          durationMs: t.durationMs || (t.duration ? t.duration * 1000 : 0),
          cover: t.cover || t.thumbnail || resolvedAlbumCover || '',
          thumbnail: t.thumbnail || t.cover || resolvedAlbumCover || '',
          url: t.url || '',
          searchQuery: `${cleanArtistMain} ${cleanTitleNoFeat}`.trim(),
          platform: t.platform || 'ytmusic',
          no: t.no || (idx + 1),
          disc: t.disc || 1,
          isExplicit: t.isExplicit
        };
      });
      album._tracks = albumTrackItems;

      if (listEl) {
        if (listEl._cascadeTimer) {
          clearTimeout(listEl._cascadeTimer);
          listEl._cascadeTimer = null;
        }
        const allowCascade = false;
        listEl.classList.add('cascade-done', 'no-enter-anim');
        const frag = document.createDocumentFragment();
        albumTrackItems.forEach((trackItem, idx) => {
          const row = createTrackRow(trackItem, idx, currentCanonicalId, 'album', albumTrackItems, listEl);
          if (allowCascade) {
            row.style.setProperty('--row-idx', String(Math.min(idx, 12)));
          } else {
            row.classList.add('no-enter-anim');
            row.style.animation = 'none';
            row.style.animationDelay = '0ms';
          }
          row.addEventListener('click', (e) => {
            if (e.target.closest('.track-row-actions')) return;
            if (e.target.classList.contains('track-row-artist')) {
              e.stopPropagation();
              openArtistProfile(trackItem.artist, trackItem);
              return;
            }
            e.stopImmediatePropagation();
            playTrack(trackItem, albumTrackItems, idx, 'album');
          }, true);
          frag.appendChild(row);
        });
        listEl.replaceChildren(frag);
        highlightPlayingRow();
        if (allowCascade) {
          listEl._cascadeTimer = setTimeout(() => {
            listEl._cascadeTimer = null;
            listEl.classList.add('cascade-done', 'no-enter-anim');
          }, 320);
        }
        const mcEl = el.mainContent || document.getElementById('main-content') || document.querySelector('.main-content');
        if (resetScroll) {
          if (mcEl) mcEl.scrollTop = 0;
          const vAlbEl = document.getElementById('view-album');
          if (vAlbEl) vAlbEl.scrollTop = 0;
        }
        if (mcEl && !mcEl._albumCascadeBound) {
          mcEl._albumCascadeBound = true;
          mcEl.addEventListener('scroll', () => {
            const albList = document.getElementById('album-tracks-list');
            if (albList) {
              if (albList._cascadeTimer) {
                clearTimeout(albList._cascadeTimer);
                albList._cascadeTimer = null;
              }
              albList.classList.add('cascade-done', 'no-enter-anim');
            }
          }, { passive: true });
        }
        const albumTracksCol = document.querySelector('#view-album .album-tracks-col');
        if (albumTracksCol) {
          if (resetScroll) albumTracksCol.scrollTop = 0;
          invalidateFadeCache(albumTracksCol);
          updateFade(albumTracksCol);
          if (!albumTracksCol._fadeBound) {
            albumTracksCol._fadeBound = true;
            albumTracksCol.addEventListener('scroll', () => {
              const albList = document.getElementById('album-tracks-list');
              if (albList) {
                if (albList._cascadeTimer) {
                  clearTimeout(albList._cascadeTimer);
                  albList._cascadeTimer = null;
                }
                albList.classList.add('cascade-done', 'no-enter-anim');
              }
              updateFade(albumTracksCol);
            }, { passive: true });
          }
        }
      }
    };

    const albumCacheKey = album.remotePlaylistUrl ? ('remote_pl_tracks_' + album.id) : ('album_tracks_' + album.id);
    const cachedAlbum = window.HomeCache && window.HomeCache.get(albumCacheKey, 24 * 3600 * 1000);

    let initialTracks = (album.tracks && Array.isArray(album.tracks) && album.tracks.length > 0)
      ? album.tracks
      : ((album._tracks && Array.isArray(album._tracks) && album._tracks.length > 0)
        ? album._tracks
        : (cachedAlbum && Array.isArray(cachedAlbum.tracks) && cachedAlbum.tracks.length > 0 ? cachedAlbum.tracks : null));

    let hasRenderedFromCache = false;
    let albumArtist = album.artist || (cachedAlbum && cachedAlbum.album && cachedAlbum.album.artist) || '';
    let albumYear = album.year || (cachedAlbum && cachedAlbum.album && cachedAlbum.album.year) || '';

    if (initialTracks) {
      if (cachedAlbum && (!album.tracks || !album.tracks.length) && (!album._tracks || !album._tracks.length)) {
        hasRenderedFromCache = true;
      }
      renderAlbumTracks(initialTracks, albumArtist, albumYear, true);
    } else if (listEl) {
      listEl.innerHTML = '<div class="view-loading-spinner-wrap"><svg class="riff-g-spinner lg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" pathLength="100" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg></div>';
    }

    if (!album.tracks || !album.tracks.length || hasRenderedFromCache) {
      try {
        const fetchUrl = album.remotePlaylistUrl
          ? `http://127.0.0.1:${state.serverPort}/api/playlist-import?url=${encodeURIComponent(album.remotePlaylistUrl)}`
          : `http://127.0.0.1:${state.serverPort}/api/albums/tracks?id=${encodeURIComponent(album.id)}&title=${encodeURIComponent(album.title || '')}&artist=${encodeURIComponent(album.artist || '')}`;
        const res = await fetch(fetchUrl);
        const data = await res.json();
        if (currentAlbumRunId !== runId) return;

        if (!data || !data.success || !Array.isArray(data.tracks) || data.tracks.length === 0) {
          if (!hasRenderedFromCache) {
            throw new Error(data && data.error ? data.error : 'Failed to load album tracks');
          }
          return;
        }

        if (data.cover && !resolvedAlbumCover && coverEl && !(album.gridCovers && album.gridCovers.length >= 4)) {
          album.cover = data.cover;
          coverEl.innerHTML = `<img decoding="async" src="${escapeHtml(data.cover)}" alt="${escapeHtml(album.title || '')}" style="width:100%;height:100%;aspect-ratio:1;border-radius:10px;object-fit:cover;box-shadow:none;" />`;
        }

        if (window.HomeCache) {
          window.HomeCache.set(albumCacheKey, { tracks: data.tracks, album: data.album });
        }

        if (data.album && data.album.artist) albumArtist = data.album.artist;
        if (data.album && data.album.year) albumYear = data.album.year;

        if (hasRenderedFromCache && initialTracks) {
          const sameTracks = initialTracks.length === data.tracks.length &&
            (initialTracks.length === 0 || initialTracks[0]?.id === data.tracks[0]?.id || initialTracks[0]?.title === data.tracks[0]?.title);
          if (sameTracks) {
            return;
          }
        }

        renderAlbumTracks(data.tracks, albumArtist, albumYear, !hasRenderedFromCache);
      } catch (err) {
        if (currentAlbumRunId !== runId) return;
        if (!hasRenderedFromCache && listEl) {
          listEl.innerHTML = `<div class="empty-hint" style="color: var(--md-sys-color-error, #ba1a1a);">Failed to load album: ${escapeHtml(err.message)}</div>`;
        }
      }
    }
  }
  window.openAlbum = openAlbum;


  function getTopMomentsMap() {
    try {
      return JSON.parse(localStorage.getItem('riff_top_moments') || '{}');
    } catch (_) {
      return {};
    }
  }

  function getTopMoment(track) {
    if (!track) return null;
    const map = getTopMomentsMap();
    if (typeof track === 'string' || typeof track === 'number') {
      const v = map[String(track)];
      return (typeof v === 'number' && Number.isFinite(v)) ? v : null;
    }
    const cid = (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(track) : '') || track.id;
    if (cid && typeof map[cid] === 'number') return map[cid];
    if (track.id && typeof map[track.id] === 'number') return map[track.id];
    const norm = (track.artist && track.title) ? `${track.artist.trim().toLowerCase()} - ${track.title.trim().toLowerCase()}` : '';
    if (norm && typeof map[norm] === 'number') return map[norm];
    return null;
  }

  function setTopMoment(track, timestamp) {
    if (!track || typeof timestamp !== 'number' || !Number.isFinite(timestamp)) return;
    const map = getTopMomentsMap();
    const val = Math.max(0, Math.round(timestamp * 100) / 100);
    const cid = (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(track) : '') || track.id;
    if (cid) map[cid] = val;
    if (track.id) map[track.id] = val;
    const norm = (track.artist && track.title) ? `${track.artist.trim().toLowerCase()} - ${track.title.trim().toLowerCase()}` : '';
    if (norm) map[norm] = val;
    localStorage.setItem('riff_top_moments', JSON.stringify(map));
    updateTopMomentPin();
  }

  function removeTopMoment(track) {
    if (!track) return;
    const map = getTopMomentsMap();
    const cid = (typeof getTrackCanonicalId === 'function' ? getTrackCanonicalId(track) : '') || track.id;
    if (cid) delete map[cid];
    if (track.id) delete map[track.id];
    const norm = (track.artist && track.title) ? `${track.artist.trim().toLowerCase()} - ${track.title.trim().toLowerCase()}` : '';
    if (norm) delete map[norm];
    localStorage.setItem('riff_top_moments', JSON.stringify(map));
    updateTopMomentPin();
  }

  function getTopMomentIconHtml() {
    const iconType = localStorage.getItem('riff_top_moment_icon') || 'heart';
    if (iconType === 'minecraft') {
      const mcSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9" shape-rendering="crispEdges" width="18" height="18" style="display:block;image-rendering:pixelated;"><rect x="2" y="0" width="1" height="1" fill="#000000"/><rect x="3" y="0" width="1" height="1" fill="#000000"/><rect x="5" y="0" width="1" height="1" fill="#000000"/><rect x="6" y="0" width="1" height="1" fill="#000000"/><rect x="1" y="1" width="1" height="1" fill="#000000"/><rect x="2" y="1" width="1" height="1" fill="#ff1313"/><rect x="3" y="1" width="1" height="1" fill="#ff1313"/><rect x="4" y="1" width="1" height="1" fill="#000000"/><rect x="5" y="1" width="1" height="1" fill="#ff1313"/><rect x="6" y="1" width="1" height="1" fill="#ff1313"/><rect x="7" y="1" width="1" height="1" fill="#000000"/><rect x="0" y="2" width="1" height="1" fill="#000000"/><rect x="1" y="2" width="1" height="1" fill="#ff1313"/><rect x="2" y="2" width="1" height="1" fill="#ffc8c8"/><rect x="3" y="2" width="1" height="1" fill="#ff1313"/><rect x="4" y="2" width="1" height="1" fill="#ff1313"/><rect x="5" y="2" width="1" height="1" fill="#ff1313"/><rect x="6" y="2" width="1" height="1" fill="#ff1313"/><rect x="7" y="2" width="1" height="1" fill="#ff1313"/><rect x="8" y="2" width="1" height="1" fill="#000000"/><rect x="0" y="3" width="1" height="1" fill="#000000"/><rect x="1" y="3" width="1" height="1" fill="#ff1313"/><rect x="2" y="3" width="1" height="1" fill="#ff1313"/><rect x="3" y="3" width="1" height="1" fill="#ff1313"/><rect x="4" y="3" width="1" height="1" fill="#ff1313"/><rect x="5" y="3" width="1" height="1" fill="#ff1313"/><rect x="6" y="3" width="1" height="1" fill="#ff1313"/><rect x="7" y="3" width="1" height="1" fill="#ff1313"/><rect x="8" y="3" width="1" height="1" fill="#000000"/><rect x="0" y="4" width="1" height="1" fill="#000000"/><rect x="1" y="4" width="1" height="1" fill="#bb1313"/><rect x="2" y="4" width="1" height="1" fill="#ff1313"/><rect x="3" y="4" width="1" height="1" fill="#ff1313"/><rect x="4" y="4" width="1" height="1" fill="#ff1313"/><rect x="5" y="4" width="1" height="1" fill="#ff1313"/><rect x="6" y="4" width="1" height="1" fill="#ff1313"/><rect x="7" y="4" width="1" height="1" fill="#bb1313"/><rect x="8" y="4" width="1" height="1" fill="#000000"/><rect x="1" y="5" width="1" height="1" fill="#000000"/><rect x="2" y="5" width="1" height="1" fill="#bb1313"/><rect x="3" y="5" width="1" height="1" fill="#ff1313"/><rect x="4" y="5" width="1" height="1" fill="#ff1313"/><rect x="5" y="5" width="1" height="1" fill="#ff1313"/><rect x="6" y="5" width="1" height="1" fill="#bb1313"/><rect x="7" y="5" width="1" height="1" fill="#000000"/><rect x="2" y="6" width="1" height="1" fill="#000000"/><rect x="3" y="6" width="1" height="1" fill="#bb1313"/><rect x="4" y="6" width="1" height="1" fill="#ff1313"/><rect x="5" y="6" width="1" height="1" fill="#bb1313"/><rect x="6" y="6" width="1" height="1" fill="#000000"/><rect x="3" y="7" width="1" height="1" fill="#000000"/><rect x="4" y="7" width="1" height="1" fill="#bb1313"/><rect x="5" y="7" width="1" height="1" fill="#000000"/><rect x="4" y="8" width="1" height="1" fill="#000000"/></svg>';
      return `<div class="top-moment-inner top-moment-mc" style="width:18px;height:18px;position:relative;background:none !important;border-radius:0 !important;mask:none !important;-webkit-mask:none !important;filter:drop-shadow(0 1px 2px rgba(0,0,0,0.5));">
        <div style="position:absolute;inset:0;opacity:0.42;pointer-events:none;">${mcSvg}</div>
        <div style="position:absolute;inset:0;clip-path:inset(0 calc(100% - var(--fill-pct, 0%)) 0 0);pointer-events:none;">${mcSvg}</div>
      </div>`;
    }
    let maskUrl = '';
    if (iconType === 'honey') {
      maskUrl = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#000" stroke="#000" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" d="M12 3.5c-.38 0-.73.16-1 .44L6.44 8.7C4.9 10.3 4 12.44 4 14.7 4 19.12 7.58 22.7 12 22.7s8-3.58 8-8c0-2.26-.9-4.4-2.44-6l-4.56-4.76c-.27-.28-.62-.44-1-.44z"/></svg>');
    } else if (iconType === 'star') {
      maskUrl = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#000" stroke="#000" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" d="m12 17.27 4.15 2.51c.76.46 1.69-.22 1.49-1.08l-1.1-4.73 3.67-3.18c.67-.58.31-1.68-.57-1.75l-4.83-.41-1.89-4.46c-.34-.81-1.5-.81-1.84 0L9.19 8.63l-4.83.41c-.88.07-1.24 1.17-.57 1.75l3.67 3.18-1.1 4.73c-.2.86.73 1.54 1.49 1.08l4.15-2.5z"/></svg>');
    } else if (iconType === 'fire') {
      maskUrl = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#000" stroke="#000" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" d="M13.5 1.5s.74 2.3.74 4.17c0 1.8-.9 3.25-2.7 3.25-1.8 0-3.15-1.45-3.15-3.25l.03-.31C6.2 7.36 5 9.8 5 13c0 4.1 3.13 7.5 7 7.5s7-3.4 7-7.5c0-4.7-2.25-8.9-5.5-11.5z"/></svg>');
    } else {
      maskUrl = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#000" stroke="#000" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round" d="M12 20.4c-.38 0-.74-.15-1.02-.42-1.3-1.18-2.61-2.29-3.8-3.32C4.1 14.01 2 11.75 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.25-2.1 5.51-5.18 8.16-1.19 1.03-2.5 2.14-3.8 3.32-.28.27-.64.42-1.02.42z"/></svg>');
    }
    return `<div class="top-moment-inner" style="-webkit-mask-image: url('${maskUrl}'); mask-image: url('${maskUrl}'); border-radius: 6px;"></div>`;
  }

  function updateTopMomentPin() {
    const track = state.currentTrack;
    if (!track) return;
    const momentTime = getTopMoment(track);
    const dur = getReliableTrackDuration();

    ['scrubber-track', 'tvk-progress-row'].forEach(containerId => {
      const container = document.getElementById(containerId);
      if (!container) return;
      let pin = container.querySelector('.top-moment-pin');
      if (momentTime === null || dur <= 0 || momentTime > dur) {
        if (pin) {
          pin.classList.remove('visible');
          setTimeout(() => { if (pin && !pin.classList.contains('visible')) pin.style.display = 'none'; }, 240);
        }
        return;
      }
      const isNewPin = !pin;
      if (!pin) {
        pin = document.createElement('div');
        pin.className = 'top-moment-pin';
        pin.id = containerId === 'scrubber-track' ? 'top-moment-pin' : 'tvk-top-moment-pin';
        container.appendChild(pin);
      }

      const currentIconType = localStorage.getItem('riff_top_moment_icon') || 'heart';
      if (!pin.firstElementChild || pin.dataset.iconType !== currentIconType) {
        pin.innerHTML = getTopMomentIconHtml();
        pin.dataset.iconType = currentIconType;
      }

      const ratio = Math.max(0, Math.min(1, momentTime / dur));
      let targetLeft = '';
      if (containerId === 'tvk-progress-row') {
        targetLeft = `calc(10px + (100% - 20px) * ${ratio.toFixed(4)})`;
      } else {
        targetLeft = `calc(5.5px + (100% - 11px) * ${ratio.toFixed(4)})`;
      }

      const wasVisible = !isNewPin && pin.classList.contains('visible');
      pin.style.display = 'flex';

      if (!wasVisible) {
        pin.style.transition = 'none';
        pin.style.left = targetLeft;
        void pin.offsetWidth;
        pin.style.transition = '';
        requestAnimationFrame(() => pin.classList.add('visible'));
      } else {
        pin.classList.add('visible');
        pin.style.left = targetLeft;
      }

      pin.setAttribute('data-tooltip', `${typeof t === 'function' ? t('Top moment') : 'Top moment'}: ${formatDuration(momentTime)} (click to jump, right click to remove)`);

      pin.onclick = (e) => {
        e.stopPropagation();
        if (el.nativeAudio && Number.isFinite(momentTime)) {
          el.nativeAudio.currentTime = momentTime;
          updateMediaPositionState();
        }
      };
      pin.oncontextmenu = (e) => {
        e.preventDefault();
        e.stopPropagation();
        removeTopMoment(track);
      };
    });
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
  window.parseListenerCount = parseListenerCount;

  function formatCount(raw) {
    const num = (typeof raw === 'number')
      ? (Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0)
      : parseListenerCount(raw);
    if (!num || num <= 0) return '';
    const lang = localStorage.getItem('riff_ui_lang') || 'en';
    try {
      return new Intl.NumberFormat(lang, { notation: 'compact', maximumFractionDigits: 1 }).format(num);
    } catch (e) {
      if (num >= 1e12) {
        const v = (num / 1e12).toFixed(1);
        return (v.endsWith('.0') ? v.slice(0, -2) : v) + 'T';
      }
      if (num >= 1e9) {
        const v = (num / 1e9).toFixed(1);
        return (v.endsWith('.0') ? v.slice(0, -2) : v) + 'B';
      }
      if (num >= 1000000) {
        const v = (num / 1000000).toFixed(1);
        return (v.endsWith('.0') ? v.slice(0, -2) : v) + 'M';
      }
      if (num >= 1000) return Math.round(num / 1000) + 'K';
      return String(num);
    }
  }
  window.formatCount = formatCount;

var MULTI_ARTIST_EXCEPTIONS = new Set([
  'simon & garfunkel', 'hall & oates', 'brooks & dunn', 'tegan and sara',
  'earth, wind & fire', 'crosby, stills & nash', 'crosby, stills, nash & young',
  'mumford & sons', 'florence + the machine', 'florence & the machine',
  'belle & sebastian', 'belle and sebastian', 'emerson, lake & palmer',
  'kc & the sunshine band', 'kool & the gang', 'sly & the family stone',
  'echo & the bunnymen', 'coheed and cambria', 'angus & julia stone',
  'above & beyond', 'chase & status', 'gnarls barkley',
  'twenty one pilots', 'ac/dc', 't.a.t.u.', 'tylerthecreator', 'tyler, the creator'
]);
var FEAT_BRACKET_RE = new RegExp('\\s*[\\(\\[]\\s*(?:feat\\.?|ft\\.?|featuring|prod\\.?\\s*by)\\s+([^\\)\\]]+)[\\)\\]]', 'gi');
var ARTIST_SEP_RE = new RegExp('(\\s+(?:feat\\.?|ft\\.?|featuring|with|vs\\.?|\\u00d7|x)\\s+|\\s*(?:&|,|;|\\/|\\+)\\s*)', 'gi');

function splitArtistTokens(rawArtist) {
  rawArtist = stripYoutubeTopic(rawArtist);
  const str = String(rawArtist || '').trim();
  if (!str) return [{ type: 'artist', value: 'Unknown artist' }];
  if (MULTI_ARTIST_EXCEPTIONS.has(str.toLowerCase())) return [{ type: 'artist', value: str }];
  const cleanStr = str.replace(FEAT_BRACKET_RE, ' feat. $1');
  const parts = cleanStr.split(ARTIST_SEP_RE).filter(Boolean);
  if (parts.length <= 1) return [{ type: 'artist', value: str }];
  const tokens = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    ARTIST_SEP_RE.lastIndex = 0;
    if (ARTIST_SEP_RE.test(p)) {
      ARTIST_SEP_RE.lastIndex = 0;
      tokens.push({ type: 'sep', value: p });
    } else {
      const trimmed = p.trim();
      if (trimmed) tokens.push({ type: 'artist', value: trimmed });
    }
  }
  return tokens.length ? tokens : [{ type: 'artist', value: str }];
}

function normalizeArtistMatchKey(rawName) {
  return String(typeof stripYoutubeTopic === 'function' ? stripYoutubeTopic(rawName) : (rawName || ''))
    .replace(/ - Topic|VEVO|Official|Records/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function isSameAsActiveArtistView(candidateName) {
  const viewArtistNode = (typeof el !== 'undefined' && el && el.viewArtist) || document.getElementById('view-artist');
  if (!viewArtistNode || !viewArtistNode.classList.contains('active') || state.currentView !== 'artist') return false;
  const candKey = normalizeArtistMatchKey(candidateName);
  if (!candKey) return false;
  const keys = [
    state.currentArtist,
    state.currentArtistRequestedName,
    state.currentArtistData && state.currentArtistData.name,
    state.currentArtistData && state.currentArtistData._requestedName
  ].map(normalizeArtistMatchKey).filter(Boolean);
  return keys.includes(candKey);
}
window.isSameAsActiveArtistView = isSameAsActiveArtistView;

function syncArtistOverflowFades(root) {
  const host = root || document.getElementById('view-artist');
  if (!host) return;
  if (!window._artistOverflowResizeBound) {
    window._artistOverflowResizeBound = true;
    let resizeRaf = 0;
    window.addEventListener('resize', () => {
      if (resizeRaf) return;
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        const va = document.getElementById('view-artist');
        if (va && va.classList.contains('active')) syncArtistOverflowFades(va);
      });
    }, { passive: true });
  }
  if (host._overflowFadeRaf) return;
  host._overflowFadeRaf = requestAnimationFrame(() => {
    host._overflowFadeRaf = 0;
    const sel = '#artist-profile-name, .artist-fans-line, .track-row-title, .track-title-text, .track-row-artist, .search-album-title, .search-album-sub, .search-album-artist, .hd-artist-name, .hd-artist-sub';
    const nodes = host.querySelectorAll(sel);
    const flags = new Array(nodes.length);
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      flags[i] = node.scrollWidth > (node.clientWidth + 1);
    }
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const isOver = flags[i];
      if (node.classList.contains('is-overflowing') !== isOver) node.classList.toggle('is-overflowing', isOver);
      if (node.classList.contains('fade-end') !== isOver) node.classList.toggle('fade-end', isOver);
      if (node.classList.contains('fade-overflow') !== isOver) node.classList.toggle('fade-overflow', isOver);
    }
  });
}

function renderClickableArtists(container, rawArtist, hintTrack = null) {
  rawArtist = stripYoutubeTopic(rawArtist);
  if (!container) return;
  container.innerHTML = '';
  const isLocal = Boolean(hintTrack && (hintTrack.platform === 'local' || hintTrack.source === 'local' || String(hintTrack.id || '').startsWith('local_') || String(hintTrack.url || '').startsWith('file:')));
  const inArtistView = Boolean(container.closest && container.closest('#view-artist'));
  splitArtistTokens(rawArtist).forEach((tok) => {
    if (tok.type === 'sep') {
      const sep = document.createElement('span');
      sep.className = 'artist-sep';
      sep.textContent = tok.value;
      container.appendChild(sep);
    } else if (isLocal) {
      const span = document.createElement('span');
      span.className = 'artist-link-part is-local-artist';
      span.textContent = tok.value;
      container.appendChild(span);
    } else {
      const span = document.createElement('span');
      span.className = 'artist-link-part';
      span.textContent = tok.value;
      span.dataset.artist = tok.value;
      if (inArtistView && isSameAsActiveArtistView(tok.value)) {
        span.classList.add('is-same-artist');
      }
      span.addEventListener('click', (e) => {
        e.stopPropagation();
        if (isSameAsActiveArtistView(tok.value)) {
          return;
        }
        if (tok.value && tok.value.toLowerCase() !== 'unknown artist') {
          if (el.tvKaraoke && !el.tvKaraoke.classList.contains('hidden') && typeof closeTvKaraoke === 'function') closeTvKaraoke();
          openArtistProfile(tok.value, hintTrack || state.currentTrack);
        }
      });
      container.appendChild(span);
    }
  });
}

  var _artistAvatarCache = new Map();
  var _artistAvatarLoadedUrls = new Set();
  var _artistAvatarInFlight = new Map();
  var _artistAvatarSeq = 0;

  function _isAvatarMotionReduced() {
    const cls = document.body && document.body.classList;
    if (cls && (cls.contains('disable-animations') || cls.contains('force-reduced-motion') || cls.contains('perf'))) return true;
    return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function _normArtistAvatarKey(name) {
    return String(stripYoutubeTopic(name) || '').trim().toLowerCase();
  }

  function getPrimaryArtistName(rawArtist) {
    const tokens = splitArtistTokens(rawArtist);
    const first = tokens.find(t => t && t.type === 'artist' && t.value && t.value.toLowerCase() !== 'unknown artist');
    return first ? first.value.trim() : '';
  }

  function _cacheArtistAvatar(name, url) {
    const key = _normArtistAvatarKey(name);
    if (!key) return;
    const cleanUrl = String(url || '').trim();
    if (_artistAvatarCache.size > 200 && !_artistAvatarCache.has(key)) {
      const oldest = _artistAvatarCache.keys().next().value;
      if (oldest !== undefined) _artistAvatarCache.delete(oldest);
    }
    _artistAvatarCache.set(key, cleanUrl);
  }

  function _getCachedArtistAvatarSync(name, hintTrack) {
    if (hintTrack) {
      const direct = String(hintTrack.artistImage || hintTrack.artistAvatar || '').trim();
      if (direct) return direct;
    }
    const key = _normArtistAvatarKey(name);
    if (!key) return undefined;
    if (_artistAvatarCache.has(key)) return _artistAvatarCache.get(key);
    if (state.currentArtistData && state.currentArtistData.avatar) {
      const curKey = _normArtistAvatarKey(state.currentArtistData.name || state.currentArtistData._requestedName || '');
      if (curKey === key) {
        _cacheArtistAvatar(name, state.currentArtistData.avatar);
        return state.currentArtistData.avatar;
      }
    }
    if (window.HomeCache && typeof window.HomeCache.get === 'function') {
      const cached = window.HomeCache.get('artist_cache_v7_' + key, 6 * 3600 * 1000) || window.HomeCache.get('artist_cache_v6_' + key, 6 * 3600 * 1000);
      const url = cached && (cached.avatar || (Array.isArray(cached.banners) && cached.banners[0]) || '');
      if (url) {
        _cacheArtistAvatar(name, url);
        return url;
      }
    }
    return undefined;
  }

  function fetchArtistAvatarUrl(rawArtist, hintTrack) {
    const isLocal = Boolean(hintTrack && (hintTrack.platform === 'local' || hintTrack.source === 'local' || String(hintTrack.id || '').startsWith('local_') || String(hintTrack.url || '').startsWith('file:')));
    if (isLocal) return Promise.resolve('');
    const primary = getPrimaryArtistName(rawArtist);
    if (!primary) return Promise.resolve('');
    const key = _normArtistAvatarKey(primary);
    const syncHit = _getCachedArtistAvatarSync(primary, hintTrack);
    if (syncHit !== undefined) return Promise.resolve(syncHit);
    if (_artistAvatarInFlight.has(key)) return _artistAvatarInFlight.get(key);
    if (!state.serverPort) return Promise.resolve('');
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 5000) : 0;
    const p = fetch(`http://127.0.0.1:${state.serverPort}/api/artist/meta?name=${encodeURIComponent(primary)}`, ctrl ? { signal: ctrl.signal } : undefined)
      .then(r => (r && r.ok ? r.json() : null))
      .then(data => {
        const meta = data && data.success && data.meta ? data.meta : null;
        const url = String((meta && (meta.avatar || (Array.isArray(meta.banners) && meta.banners[0]))) || '').trim();
        _cacheArtistAvatar(primary, url);
        return url;
      })
      .catch(err => {
        const isAbort = Boolean(err && err.name === 'AbortError');
        if (!isAbort) _cacheArtistAvatar(primary, '');
        return '';
      })
      .finally(() => {
        if (timer) clearTimeout(timer);
        _artistAvatarInFlight.delete(key);
      });
    _artistAvatarInFlight.set(key, p);
    return p;
  }

  function _ensureArtistAvatarSiblingRow(hostEl) {
    if (!hostEl || !hostEl.parentNode) return null;
    if (hostEl.id === 'tv-karaoke-artist') {
      let row = document.getElementById('tv-karaoke-artist-row');
      if (!row) {
        row = document.createElement('div');
        row.id = 'tv-karaoke-artist-row';
        row.className = 'tv-karaoke-artist-row';
        hostEl.parentNode.insertBefore(row, hostEl);
        row.appendChild(hostEl);
      } else if (hostEl.parentNode !== row) {
        row.appendChild(hostEl);
      }
      return row;
    }
    if (hostEl.id === 'playbar-artist') {
      let row = document.getElementById('playbar-artist-row');
      if (!row) {
        row = document.createElement('div');
        row.id = 'playbar-artist-row';
        row.className = 'playbar-artist-row';
        hostEl.parentNode.insertBefore(row, hostEl);
        row.appendChild(hostEl);
      } else if (hostEl.parentNode !== row) {
        row.appendChild(hostEl);
      }
      return row;
    }
    return null;
  }

  function _clearAvatarNodes(hostEl, siblingRow) {
    if (siblingRow) {
      hostEl.querySelectorAll('.riff-artist-avatar, .riff-artist-avatar-slot').forEach(n => n.remove());
      siblingRow.querySelectorAll(':scope > .riff-artist-avatar, :scope > .riff-artist-avatar-slot').forEach(n => n.remove());
    } else {
      hostEl.querySelectorAll(':scope > .riff-artist-avatar, :scope > .riff-artist-avatar-slot').forEach(n => n.remove());
    }
  }

  function _getAvatarGapPx(hostEl, siblingRow) {
    if (hostEl.id === 'tv-karaoke-artist' || (siblingRow && siblingRow.id === 'tv-karaoke-artist-row')) return 7;
    if (hostEl.id === 'album-detail-artist') return 7;
    return 6;
  }

  function applyArtistAvatar(hostEl, rawArtist, hintTrack = null, sizePx = 18, opts = null) {
    if (!hostEl) return;
    const siblingRow = (opts && opts.siblingRow) || _ensureArtistAvatarSiblingRow(hostEl);
    const guardEl = siblingRow || hostEl;
    const isPlayerHost = hostEl.id === 'playbar-artist' || hostEl.id === 'tv-karaoke-artist';
    const isLocal = Boolean(hintTrack && (hintTrack.platform === 'local' || hintTrack.source === 'local' || String(hintTrack.id || '').startsWith('local_') || String(hintTrack.url || '').startsWith('file:')));
    const trackId = hintTrack && hintTrack.id != null ? String(hintTrack.id) : '';
    const gapPx = _getAvatarGapPx(hostEl, siblingRow);
    const reduced = _isAvatarMotionReduced();

    const collapseExisting = () => {
      const existingSlot = siblingRow
        ? siblingRow.querySelector(':scope > .riff-artist-avatar-slot')
        : hostEl.querySelector(':scope > .riff-artist-avatar-slot');
      if (existingSlot && !reduced && !existingSlot.classList.contains('is-collapsing')) {
        guardEl._riffAvatarToken = ++_artistAvatarSeq;
        guardEl._riffAvatarKey = '';
        guardEl._riffAvatarPending = false;
        existingSlot.classList.add('is-collapsing');
        setTimeout(() => { if (existingSlot.isConnected) existingSlot.remove(); }, 200);
        return;
      }
      _clearAvatarNodes(hostEl, siblingRow);
      guardEl._riffAvatarToken = ++_artistAvatarSeq;
      guardEl._riffAvatarKey = '';
      guardEl._riffAvatarPending = false;
    };

    if (isLocal) {
      collapseExisting();
      return;
    }
    const primary = getPrimaryArtistName(rawArtist);
    if (!primary) {
      collapseExisting();
      return;
    }
    const key = _normArtistAvatarKey(primary);
    const existingSlot = siblingRow
      ? siblingRow.querySelector(':scope > .riff-artist-avatar-slot')
      : hostEl.querySelector(':scope > .riff-artist-avatar-slot');
    if (guardEl._riffAvatarKey === key && existingSlot && existingSlot.isConnected && !existingSlot.classList.contains('is-collapsing')) {
      guardEl._riffAvatarTrackId = trackId;
      return;
    }

    _clearAvatarNodes(hostEl, siblingRow);
    const token = ++_artistAvatarSeq;
    guardEl._riffAvatarToken = token;
    guardEl._riffAvatarKey = key;
    guardEl._riffAvatarTrackId = trackId;
    guardEl._riffAvatarPending = false;

    const isStillActive = () => {
      if (!hostEl.isConnected || guardEl._riffAvatarToken !== token || guardEl._riffAvatarKey !== key) return false;
      if (siblingRow && !siblingRow.isConnected) return false;
      if (isPlayerHost && guardEl._riffAvatarTrackId && state.currentTrack && state.currentTrack.id != null && String(state.currentTrack.id) !== guardEl._riffAvatarTrackId) return false;
      return true;
    };

    const makeSlot = (withSkel) => {
      const slot = document.createElement('span');
      slot.className = 'riff-artist-avatar-slot';
      slot.dataset.artistKey = key;
      slot.setAttribute('aria-hidden', 'true');
      slot.style.setProperty('width', sizePx + 'px', 'important');
      slot.style.setProperty('min-width', sizePx + 'px', 'important');
      slot.style.setProperty('height', sizePx + 'px', 'important');
      slot.style.setProperty('margin-right', gapPx + 'px', 'important');
      slot.style.setProperty('border-radius', '50%', 'important');
      slot.style.setProperty('aspect-ratio', '1 / 1', 'important');
      slot.style.setProperty('flex', '0 0 auto', 'important');
      if (withSkel) {
        const skel = document.createElement('span');
        skel.className = 'riff-artist-avatar-skel';
        skel.setAttribute('aria-hidden', 'true');
        slot.appendChild(skel);
      }
      if (siblingRow) {
        siblingRow.insertBefore(slot, hostEl);
      } else {
        hostEl.prepend(slot);
      }
      return slot;
    };

    const collapseSlot = (slot) => {
      if (!slot || !slot.isConnected) return;
      if (guardEl._riffAvatarToken === token) {
        guardEl._riffAvatarPending = false;
        guardEl._riffAvatarKey = '';
      }
      if (reduced) {
        slot.remove();
        return;
      }
      if (slot.classList.contains('is-collapsing')) return;
      slot.classList.add('is-collapsing');
      setTimeout(() => { if (slot.isConnected) slot.remove(); }, 200);
    };

    const mountImgIntoSlot = (slot, url, isInstantCacheHit) => {
      if (!isStillActive() || !slot.isConnected) {
        if (slot && slot.isConnected && guardEl._riffAvatarToken !== token) slot.remove();
        return;
      }
      const img = document.createElement('img');
      img.className = 'riff-artist-avatar';
      img.alt = '';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      img.setAttribute('aria-hidden', 'true');
      img.dataset.artistKey = key;
      img.style.setProperty('border-radius', '50%', 'important');
      img.style.setProperty('aspect-ratio', '1 / 1', 'important');
      img.style.setProperty('object-fit', 'cover', 'important');

      const reveal = (forceInstant) => {
        if (!img.isConnected || !isStillActive()) {
          if (img.isConnected) img.remove();
          return;
        }
        if (img.naturalWidth > 0) {
          _artistAvatarLoadedUrls.add(url);
          guardEl._riffAvatarPending = false;
          if (forceInstant || reduced) {
            img.classList.add('is-instant', 'is-loaded');
            slot.classList.add('is-resolved');
            const skel = slot.querySelector('.riff-artist-avatar-skel');
            if (skel) skel.remove();
          } else {
            slot.classList.add('is-resolved');
            requestAnimationFrame(() => {
              if (img.isConnected && isStillActive()) {
                img.classList.add('is-loaded');
              }
            });
            setTimeout(() => {
              if (slot.isConnected) {
                const skel = slot.querySelector('.riff-artist-avatar-skel');
                if (skel) skel.remove();
              }
            }, 230);
          }
        } else {
          img.remove();
          collapseSlot(slot);
        }
      };

      img.onload = () => reveal(isInstantCacheHit && _artistAvatarLoadedUrls.has(url));
      img.onerror = () => {
        _cacheArtistAvatar(primary, '');
        img.remove();
        if (isStillActive()) collapseSlot(slot);
      };
      img.src = url;
      slot.appendChild(img);
      if (img.complete && img.naturalWidth > 0) {
        reveal(isInstantCacheHit);
      }
    };

    const syncHit = _getCachedArtistAvatarSync(primary, hintTrack);
    if (syncHit !== undefined) {
      if (syncHit) {
        const slot = makeSlot(false);
        mountImgIntoSlot(slot, syncHit, true);
      } else {
        guardEl._riffAvatarKey = '';
      }
      return;
    }

    guardEl._riffAvatarPending = true;
    const pendingSlot = makeSlot(true);
    fetchArtistAvatarUrl(primary, hintTrack).then(url => {
      if (!isStillActive() || !pendingSlot.isConnected) {
        if (pendingSlot.isConnected && guardEl._riffAvatarToken !== token) pendingSlot.remove();
        return;
      }
      guardEl._riffAvatarPending = false;
      if (url) {
        mountImgIntoSlot(pendingSlot, url, false);
      } else {
        collapseSlot(pendingSlot);
      }
    });
  }

  window.getPrimaryArtistName = getPrimaryArtistName;
  window.fetchArtistAvatarUrl = fetchArtistAvatarUrl;
  window.applyArtistAvatar = applyArtistAvatar;

  var favArtistsCurrentList = [];

  function isArtistFollowed(artistName) {
    if (!artistName) return false;
    const lower = artistName.trim().toLowerCase();
    const favs = safeArray('riff_favorite_artists');
    return favs.some(x => (typeof x === 'string' ? x : x.name || '').toLowerCase().trim() === lower);
  }

  function getFavoriteArtistsList() {
    const favsRaw = safeArray('riff_favorite_artists');
    if (!favsRaw || favsRaw.length === 0) return [];

    const unfollowedList = safeArray('riff_unfollowed_artists');
    const unfollowed = new Set(unfollowedList.map(a => (typeof a === 'string' ? a : a.name || '').toLowerCase().trim()));
    const metaCache = safeJson('riff_artist_meta_cache', {});

    const result = [];
    const seen = new Set();

    favsRaw.forEach(item => {
      const name = (typeof item === 'string' ? item : item.name || '').trim();
      if (!name) return;
      const lower = name.toLowerCase();
      if (unfollowed.has(lower) || seen.has(lower)) return;
      seen.add(lower);

      const cached = metaCache[lower] || {};
      result.push({
        name: name,
        avatar: (typeof item === 'object' && item.avatar) || cached.avatar || '',
        fans: (typeof item === 'object' && item.fans) || cached.fans || 0,
        plays: (typeof item === 'object' && item.plays) || 0,
        followed: true
      });
    });

    return result;
  }

  function toggleFollowArtist(artistName, meta = {}) {
    if (!artistName || !artistName.trim()) return false;
    const cleanName = artistName.trim();
    const lower = cleanName.toLowerCase();

    let favs = safeArray('riff_favorite_artists');
    let unfollowed = safeArray('riff_unfollowed_artists');
    const metaCache = safeJson('riff_artist_meta_cache', {});

    const isFav = favs.some(x => (typeof x === 'string' ? x : x.name || '').toLowerCase().trim() === lower);

    if (isFav) {
      favs = favs.filter(x => (typeof x === 'string' ? x : x.name || '').toLowerCase().trim() !== lower);
      if (!unfollowed.some(x => (typeof x === 'string' ? x : x.name || '').toLowerCase().trim() === lower)) {
        unfollowed.push(cleanName);
      }
    } else {
      unfollowed = unfollowed.filter(x => (typeof x === 'string' ? x : x.name || '').toLowerCase().trim() !== lower);
      const existingObj = favs.find(x => (typeof x === 'string' ? x : x.name || '').toLowerCase().trim() === lower);
      const obj = (typeof existingObj === 'object' && existingObj) ? existingObj : {
        name: cleanName,
        avatar: meta.avatar || metaCache[lower]?.avatar || '',
        fans: meta.fans || metaCache[lower]?.fans || 0
      };
      if (meta.avatar) obj.avatar = meta.avatar;
      if (meta.fans) obj.fans = meta.fans;
      favs.push(obj);
    }

    if (meta && (meta.avatar || meta.fans)) {
      metaCache[lower] = { ...(metaCache[lower] || {}), ...meta };
      localStorage.setItem('riff_artist_meta_cache', JSON.stringify(metaCache));
    }

    localStorage.setItem('riff_favorite_artists', JSON.stringify(favs));
    localStorage.setItem('riff_unfollowed_artists', JSON.stringify(unfollowed));

    const followed = !isFav;
    const btnFollow = document.getElementById('btn-artist-follow');
    const profName = document.getElementById('artist-profile-name');
    const curProfKey = profName ? normalizeArtistMatchKey(profName.textContent) : '';
    const curStateKey = state.currentArtist ? normalizeArtistMatchKey(state.currentArtist) : '';
    if (btnFollow && (curProfKey === lower || curStateKey === lower || isSameAsActiveArtistView(cleanName))) {
      btnFollow.classList.toggle('active', followed);
      btnFollow.classList.toggle('following', followed);
      btnFollow.innerHTML = followed
        ? '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M16.5 15C18.1499 15 18.9747 15.0001 19.4873 15.5127C19.9999 16.0253 20 16.8501 20 18.5C20 20.1499 19.9999 20.9747 19.4873 21.4873C18.9747 21.9999 18.1499 22 16.5 22C14.8501 22 14.0253 21.9999 13.5127 21.4873C13.0001 20.9747 13 20.1499 13 18.5C13 16.8501 13.0001 16.0253 13.5127 15.5127C14.0253 15.0001 14.8501 15 16.5 15ZM18.4678 16.9209C18.24 16.6933 17.8713 16.6933 17.6436 16.9209L15.7227 18.8418L15.3564 18.4766C15.1286 18.2489 14.76 18.2489 14.5322 18.4766C14.3044 18.7044 14.3044 19.074 14.5322 19.3018L15.3096 20.0791C15.5374 20.3069 15.907 20.3069 16.1348 20.0791L18.4678 17.7461C18.6956 17.5183 18.6956 17.1487 18.4678 16.9209Z" clip-rule="evenodd"/><path fill="currentColor" d="M12 13C13.24 13 14.4049 13.1846 15.415 13.5078C15.0415 13.5166 14.6918 13.5352 14.3799 13.5771C13.737 13.6636 13.0336 13.8707 12.4521 14.4521C11.8707 15.0336 11.6636 15.737 11.5771 16.3799C11.4995 16.9576 11.4999 17.6635 11.5 18.4141V18.5859C11.4999 19.3365 11.4995 20.0424 11.5771 20.6201C11.5937 20.7432 11.6154 20.8688 11.6426 20.9951C7.94288 20.8887 5 19.1406 5 17C5 14.7909 8.13401 13 12 13Z"/><path fill="currentColor" d="M12 2C14.2091 2 16 3.79086 16 6C16 8.20914 14.2091 10 12 10C9.79086 10 8 8.20914 8 6C8 3.79086 9.79086 2 12 2Z"/></svg>'
        : '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M16.5 15C18.1499 15 18.9747 15.0001 19.4873 15.5127C19.9999 16.0253 20 16.8501 20 18.5C20 20.1499 19.9999 20.9747 19.4873 21.4873C18.9747 21.9999 18.1499 22 16.5 22C14.8501 22 14.0253 21.9999 13.5127 21.4873C13.0001 20.9747 13 20.1499 13 18.5C13 16.8501 13.0001 16.0253 13.5127 15.5127C14.0253 15.0001 14.8501 15 16.5 15ZM16.5 16.3613C16.1779 16.3613 15.9171 16.6222 15.917 16.9443V17.917H14.9443C14.6222 17.9171 14.3613 18.1779 14.3613 18.5C14.3613 18.8221 14.6222 19.0829 14.9443 19.083H15.917V20.0557C15.9171 20.3778 16.1779 20.6387 16.5 20.6387C16.8221 20.6387 17.0829 20.3778 17.083 20.0557V19.083H18.0557C18.3778 19.0829 18.6387 18.8221 18.6387 18.5C18.6387 18.1779 18.3778 17.9171 18.0557 17.917H17.083V16.9443C17.0829 16.6222 16.8221 16.3613 16.5 16.3613Z" clip-rule="evenodd"/><path fill="currentColor" d="M12 13C13.24 13 14.4049 13.1846 15.415 13.5078C15.0415 13.5166 14.6918 13.5352 14.3799 13.5771C13.737 13.6636 13.0336 13.8707 12.4521 14.4521C11.8707 15.0336 11.6636 15.737 11.5771 16.3799C11.4995 16.9576 11.4999 17.6635 11.5 18.4141V18.5859C11.4999 19.3365 11.4995 20.0424 11.5771 20.6201C11.5937 20.7432 11.6154 20.8688 11.6426 20.9951C7.94288 20.8887 5 19.1406 5 17C5 14.7909 8.13401 13 12 13Z"/><path fill="currentColor" d="M12 2C14.2091 2 16 3.79086 16 6C16 8.20914 14.2091 10 12 10C9.79086 10 8 8.20914 8 6C8 3.79086 9.79086 2 12 2Z"/></svg>';
      btnFollow.setAttribute('data-tooltip', followed ? 'Following' : 'Follow');
      btnFollow.setAttribute('aria-label', followed ? 'Following' : 'Follow');
    }

    try {
      if (typeof renderSpotifyHome === 'function') renderSpotifyHome();
      if (typeof homeMode !== 'undefined' && homeMode === 'artists' && typeof renderHomeCarousel === 'function') renderHomeCarousel('artists');
    } catch (_) {}

    return followed;
  }

  function fetchFavArtistMeta(artistObj, card) {
    if (!artistObj || !artistObj.name) return Promise.resolve();
    const lower = (artistObj.name || '').toLowerCase();
    return fetch(`http://127.0.0.1:${state.serverPort}/api/artist?name=${encodeURIComponent(artistObj.name)}`)
      .then(r => r.json())
      .then(data => {
        if (data && data.success && data.artist) {
          const newAvatar = data.artist.avatar || data.artist.banner || '';
          const newFans = data.artist.fans || data.artist.nb_fan || 0;
          if (newAvatar) {
            if (card) {
              const img = card.querySelector('.fav-artist-img');
              if (img) img.src = newAvatar;
            }
            artistObj.avatar = newAvatar;
          }
          if (newFans) {
            artistObj.fans = newFans;
            if (!artistObj.plays || artistObj.plays <= 0) {
              if (card) {
                const badgeSpan = card.querySelector('.fav-artist-plays span');
                if (badgeSpan) badgeSpan.textContent = `${formatCount(newFans)} listeners`;
              }
            }
          }
          const cache = safeJson('riff_artist_meta_cache', {});
          cache[lower] = {
            avatar: artistObj.avatar || '',
            fans: artistObj.fans || 0,
            plays: artistObj.plays || 0
          };
          localStorage.setItem('riff_artist_meta_cache', JSON.stringify(cache));
        }
      })
      .catch(() => {});
  }

  function buildFavArtistCircleCard(artistObj, forCarousel = false, idx = 0, autoFetch = true) {
    const card = document.createElement('div');
    if (forCarousel) {
      card.className = 'my-wave-track-card fav-artist-carousel-card';
      if (typeof idx === 'number') card.dataset.index = String(idx);
    } else {
      card.className = 'fav-artist-card';
    }

    const metaCache = safeJson('riff_artist_meta_cache', {});
    const lower = (artistObj.name || '').toLowerCase();
    const cached = metaCache[lower];

    let avatar = artistObj.avatar || (cached && cached.avatar) || '';
    let fans = artistObj.fans || (cached && cached.fans) || 0;
    let plays = artistObj.plays || (cached && cached.plays) || 0;
    artistObj.avatar = avatar;
    artistObj.fans = fans;
    artistObj.plays = plays;

    const playText = plays > 0
      ? `${formatCount(plays)} play${plays === 1 ? '' : 's'}`
      : (fans > 0 ? `${formatCount(fans)} listeners` : '0 plays');

    const circleHtml = `
      <div class="fav-artist-circle">
        <img class="fav-artist-img" loading="lazy" decoding="async" src="${escapeHtml(avatar)}" alt="${escapeHtml(artistObj.name)}" onerror="this.src='data:image/svg+xml;utf8,<svg xmlns=\\'http://www.w3.org/2000/svg\\' width=\\'152\\' height=\\'152\\' fill=\\'%23333\\'><circle cx=\\'76\\' cy=\\'76\\' r=\\'76\\' fill=\\'%232a2a2a\\'/></svg>'">
        <div class="fav-artist-plays"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" style="flex-shrink:0;"><polygon points="6 4 20 12 6 20 6 4"/></svg><span>${escapeHtml(playText)}</span></div>
        <div class="fav-artist-hover">
          <button type="button" class="fav-artist-action-btn primary btn-play-fav" data-tooltip="Play ${escapeHtml(artistObj.name)}">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>
            <span>Play</span>
          </button>
          <button type="button" class="fav-artist-action-btn btn-view-fav" data-tooltip="View profile">Profile</button>
        </div>
      </div>
    `;

    if (forCarousel) {
      card.innerHTML = circleHtml;
    } else {
      card.innerHTML = `
        ${circleHtml}
        <div class="fav-artist-name" data-tooltip="${escapeHtml(artistObj.name)}">${escapeHtml(artistObj.name)}</div>
      `;
    }

    if (autoFetch && (!avatar || !fans)) {
      fetchFavArtistMeta(artistObj, card);
    }

    const btnPlay = card.querySelector('.btn-play-fav');
    if (btnPlay) {
      btnPlay.addEventListener('click', (e) => {
        e.stopPropagation();
        openArtistProfile(artistObj.name).then(() => {
          const btnPlayTracks = document.getElementById('btn-play-artist-tracks');
          if (btnPlayTracks) btnPlayTracks.click();
        }).catch(() => {});
      });
    }

    const btnView = card.querySelector('.btn-view-fav');
    if (btnView) {
      btnView.addEventListener('click', (e) => {
        e.stopPropagation();
        openArtistProfile(artistObj.name);
      });
    }

    const nameEl = card.querySelector('.fav-artist-name');
    if (nameEl) {
      nameEl.addEventListener('click', (e) => {
        e.stopPropagation();
        openArtistProfile(artistObj.name);
      });
    }

    if (forCarousel) {
      card.addEventListener('click', (e) => {
        if (e.target.closest('.fav-artist-hover')) return;
        const row = document.getElementById('home-vibe-grid');
        const focusedIndex = (row && typeof row._focusedIndex === 'number') ? row._focusedIndex : 0;
        if (idx === focusedIndex) {
          openArtistProfile(artistObj.name);
        } else if (row) {
          scrollCarouselTo(row, idx);
        }
      });
    } else {
      card.addEventListener('click', (e) => {
        if (e.target.closest('.fav-artist-hover')) return;
        openArtistProfile(artistObj.name);
      });
    }

    return card;
  }

  function renderM3Loader(container) {
    if (!container) return;
    container.innerHTML = `
      <div class="m3-loader-container" style="display:flex;justify-content:center;align-items:center;padding:36px 0;width:100%;">
        <svg class="riff-g-spinner lg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" pathLength="100" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>
      </div>
    `;
  }

  var currentArtistCatType = null;

  function ensureArtistTableHead(container) {
    if (!container || !container.parentElement) return;
    let tableHead = container.parentElement.querySelector(':scope > .artist-tracks-table-head');
    if (!tableHead) {
      tableHead = document.createElement('div');
      tableHead.className = 'sp-tracks-table-head artist-tracks-table-head';
      tableHead.innerHTML = `
        <span class="sp-th-num">#</span>
        <span></span>
        <span class="sp-th-title" data-i18n>Title</span>
        <span class="sp-th-album" data-i18n>Album</span>
        <span></span>
        <span class="sp-th-dur">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M12 2C17.5228 2 22 6.47715 22 12C22 17.5228 17.5228 22 12 22C6.47715 22 2 17.5228 2 12C2 6.47715 6.47715 2 12 2ZM12 7.25C11.5858 7.25 11.25 7.58579 11.25 8V12C11.25 12.1989 11.3291 12.3896 11.4697 12.5303L13.9697 15.0303C14.2626 15.3232 14.7374 15.3232 15.0303 15.0303C15.3232 14.7374 15.3232 14.2626 15.0303 13.9697L12.75 11.6895V8C12.75 7.58579 12.4142 7.25 12 7.25Z" clip-rule="evenodd"/></svg>
        </span>
      `;
      container.parentElement.insertBefore(tableHead, container);
    }
  }

  function renderArtistAlbumCards(container, albums, cleanName) {
    if (!container) return;
    if (!albums || albums.length === 0) {
      container.innerHTML = '';
      return;
    }
    container.innerHTML = albums.map(alb => {
      const sub = alb.year ? `${escapeHtml(alb.artist || cleanName)} · ${escapeHtml(alb.year)}` : escapeHtml(alb.artist || cleanName);
      return `
        <div class="search-album-card" role="button" tabindex="0" data-tooltip="${escapeHtml(alb.title || '')}">
          <div class="search-album-cover-box">${alb.cover ? `<img class="search-album-cover" src="${escapeHtml(alb.cover)}" alt="${escapeHtml(alb.title || '')}" loading="lazy" decoding="async" onerror="this.style.display='none'" />` : '<div class="search-album-cover" style="display:flex;align-items:center;justify-content:center;background:var(--md-sys-color-surface-container-high);"><svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor" style="color:var(--md-sys-color-outline);"><path fill="currentColor" d="M13.75 2C13.75 1.58579 13.4142 1.25 13 1.25C12.5858 1.25 12.25 1.58579 12.25 2V14.5359C11.4003 13.7384 10.2572 13.25 9 13.25C6.37665 13.25 4.25 15.3766 4.25 18C4.25 20.6234 6.37665 22.75 9 22.75C11.6234 22.75 13.75 20.6234 13.75 18V6.243C14.9875 7.77225 16.8795 8.75 19 8.75C19.4142 8.75 19.75 8.41421 19.75 8C19.75 7.58579 19.4142 7.25 19 7.25C16.1005 7.25 13.75 4.8995 13.75 2Z"/></svg></div>'}</div>
          <div class="search-album-info">
            <span class="search-album-title" data-tooltip="${escapeHtml(alb.title || '')}">${escapeHtml(alb.title || '')}</span>
            <span class="search-album-sub" data-tooltip="${sub}">${sub}</span>
          </div>
        </div>
      `;
    }).join('');

    const cards = container.querySelectorAll('.search-album-card');
    cards.forEach((card, idx) => {
      const alb = albums[idx];
      if (!alb) return;
      card.addEventListener('click', () => openAlbum(alb));
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          openAlbum(alb);
        }
      });
    });
    bindHorizontalWheel(container);
  }

  function closeArtistCategory() {
    currentArtistCatType = null;
    const catDetail = document.getElementById('artist-category-detail');
    const mainContent = document.getElementById('artist-main-content');
    if (catDetail) catDetail.classList.add('hidden');
    if (mainContent) mainContent.classList.remove('hidden');
  }

  function openArtistCategory(type, artistData) {
    const data = artistData || state.currentArtistData;
    if (!data) return;
    const catDetail = document.getElementById('artist-category-detail');
    const mainContent = document.getElementById('artist-main-content');
    const catTitle = document.getElementById('artist-category-title');
    const catSub = document.getElementById('artist-category-sub');
    const catTracksList = document.getElementById('artist-cat-tracks-list');
    const catAlbumsGrid = document.getElementById('artist-cat-albums-grid');

    if (!catDetail || !mainContent) return;
    currentArtistCatType = type;

    mainContent.classList.add('hidden');
    catDetail.classList.remove('hidden');

    const cleanName = data.name || state.currentArtist || 'Artist';
    const lang = localStorage.getItem('riff_ui_lang') || 'en';

    if (type === 'albums') {
      if (catTitle) catTitle.textContent = lang === 'ru' ? 'Альбомы' : (t('Albums') || 'Albums');
      const validAlbums = (Array.isArray(data.albums) ? data.albums : [])
        .filter(a => a && a.title && a.artist && a.artist.toLowerCase().trim() === cleanName.toLowerCase().trim())
        .filter(a => (a.trackCount === undefined || a.trackCount === 0 || a.trackCount > 1) && a.recordType !== 'single');
      const albSuffix = lang === 'ru' ? 'альбомов' : 'albums';
      if (catSub) catSub.textContent = `${validAlbums.length} ${albSuffix} · ${cleanName}`;
      if (catTracksList) catTracksList.classList.add('hidden');
      if (catAlbumsGrid) {
        catAlbumsGrid.classList.remove('hidden');
        renderArtistAlbumCards(catAlbumsGrid, validAlbums, cleanName);
      }
    } else if (type === 'popular') {
      if (catTitle) catTitle.textContent = lang === 'ru' ? 'Популярные треки' : (t('Popular songs') || 'Popular songs');
      const tracks = data.tracks || [];
      if (catSub) catSub.textContent = cleanName;
      if (catAlbumsGrid) catAlbumsGrid.classList.add('hidden');
      if (catTracksList) {
        catTracksList.classList.remove('hidden');
        ensureArtistTableHead(catTracksList);
        renderTracks(catTracksList, tracks, 'artist');
      }
    } else {  
      if (catTitle) catTitle.textContent = lang === 'ru' ? 'Все треки' : (t('All tracks') || 'All tracks');
      const tracks = data.tracks || [];
      const trkSuffix = lang === 'ru' ? 'треков' : 'tracks';
      if (catSub) catSub.textContent = `${tracks.length} ${trkSuffix} · ${cleanName}`;
      if (catAlbumsGrid) catAlbumsGrid.classList.add('hidden');
      if (catTracksList) {
        catTracksList.classList.remove('hidden');
        ensureArtistTableHead(catTracksList);
        renderTracks(catTracksList, tracks, 'artist');
      }
    }

    const scrollParent = document.querySelector('.main-content');
    if (scrollParent) scrollParent.scrollTop = 0;
  }

  var artistSearchQuery = '';
  var artistSortMode = 'popular';

  function getArtistTrackPlaysCount(t) {
    if (!t) return 0;
    const cleanTitle = (t.title || '').replace(/\[.*?\]|\(.*?\)/g, '').replace(/official\s*(music)?\s*video|official\s*audio|lyrics|hd|4k|remastered|visualizer/gi, '').trim().toLowerCase();
    const cleanArtist = (t.artist || '').replace(/\[.*?\]|\(.*?\)/g, '').replace(/- topic|vevo|records|official/gi, '').trim().toLowerCase();
    const cached = Number(
      globalPlayCountCache.get(cleanArtist + ':::' + cleanTitle) ||
      globalPlayCountCache.get(((t.artist || '') + ':::' + (t.title || '')).toLowerCase().trim()) ||
      0
    );
    const direct = Number(t.playCount || t.plays || t.listeners || 0);
    const fromTxt = (t.playsText || t.listenersText) ? (parseInt(String(t.playsText || t.listenersText).replace(/[^\d]/g, ''), 10) || 0) : 0;
    return Math.max(cached, direct, fromTxt);
  }

  function sortAndFilterArtistTracks(rawTracks, mode = artistSortMode, query = artistSearchQuery) {
    if (!Array.isArray(rawTracks)) return [];
    let list = [...rawTracks];
    const q = String(query || '').trim().toLowerCase();
    if (q) {
      list = list.filter(t =>
        (t.title && t.title.toLowerCase().includes(q)) ||
        (t.artist && t.artist.toLowerCase().includes(q)) ||
        (t.album && t.album.toLowerCase().includes(q))
      );
    }
    if (mode === 'title-asc') {
      list.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    } else if (mode === 'duration-desc') {
      list.sort((a, b) => (Number(b.duration) || 0) - (Number(a.duration) || 0));
    } else if (mode === 'duration-asc') {
      list.sort((a, b) => (Number(a.duration) || 0) - (Number(b.duration) || 0));
    } else {
      list.sort((a, b) => getArtistTrackPlaysCount(b) - getArtistTrackPlaysCount(a));
    }
    return list;
  }

  function refreshArtistTracksView() {
    const artistData = state.currentArtistData;
    if (!artistData) return;
    const allTracks = artistData.tracks || [];
    const sortedAll = sortAndFilterArtistTracks(allTracks, artistSortMode, artistSearchQuery);
    const popularSorted = sortedAll.slice(0, 5);

    const popularList = document.getElementById('artist-popular-tracks-list');
    if (popularList && allTracks.length > 0) {
      if (popularSorted.length === 0 && artistSearchQuery.trim()) {
        popularList.innerHTML = `<div class="vibe-empty-hint" style="padding:18px 12px;">${escapeHtml(t('No tracks found'))}</div>`;
      } else {
        renderArtistPopularTracks(popularList, popularSorted);
      }
    }
    const allTracksList = document.getElementById('artist-all-tracks-list');
    if (allTracksList && allTracks.length > 0) {
      renderTracks(allTracksList, sortedAll, 'artist');
      hydrateArtistTrackRowsFast(allTracksList, sortedAll, artistData && artistData.albums, state.currentArtist);
    }
    const catTracksList = document.getElementById('artist-cat-tracks-list');
    if (catTracksList && currentArtistCatType && currentArtistCatType !== 'albums') {
      renderTracks(catTracksList, sortedAll, 'artist');
      hydrateArtistTrackRowsFast(catTracksList, sortedAll, artistData && artistData.albums, state.currentArtist);
    }
    syncArtistOverflowFades(document.getElementById('view-artist'));
  }

  function ensureArtistSearchSortToolbar() {
    const hdrPopular = document.getElementById('artist-hdr-popular');
    const btnMorePopular = document.getElementById('btn-more-popular');
    const mainContent = document.getElementById('artist-main-content');
    const secPopular = document.getElementById('artist-section-popular');
    if (!hdrPopular && (!mainContent || !secPopular)) return;
    let bar = document.getElementById('artist-tracks-toolbar');
    let searchRow = document.getElementById('artist-search-row');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'artist-tracks-toolbar';
      bar.className = 'playlist-table-toolbar artist-tracks-toolbar';
      bar.style.cssText = 'padding: 0; margin: 0 2px 0 auto; justify-content: flex-end; align-items: center; gap: 4px; width: auto;';
      bar.innerHTML = `
        <button class="btn-icon-pill sp-quiet-icon-btn" id="btn-toggle-artist-search" type="button" data-tooltip="Search in artist tracks" aria-label="Search in artist tracks">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M11.5 2.75C6.66751 2.75 2.75 6.66751 2.75 11.5C2.75 16.3325 6.66751 20.25 11.5 20.25C16.3325 20.25 20.25 16.3325 20.25 11.5C20.25 6.66751 16.3325 2.75 11.5 2.75ZM1.25 11.5C1.25 5.83908 5.83908 1.25 11.5 1.25C17.1609 1.25 21.75 5.83908 21.75 11.5C21.75 14.0605 20.8111 16.4017 19.2589 18.1982L22.5303 21.4697C22.8232 21.7626 22.8232 22.2374 22.5303 22.5303C22.2374 22.8232 21.7626 22.8232 21.4697 22.5303L18.1982 19.2589C16.4017 20.8111 14.0605 21.75 11.5 21.75C5.83908 21.75 1.25 17.1609 1.25 11.5Z" clip-rule="evenodd"/></svg>
        </button>
        <div class="m3-dropdown" id="artist-sort-dropdown" style="width: auto; flex-shrink: 0;">
          <button class="m3-dropdown-trigger sp-quiet-icon-btn" id="artist-sort-trigger" type="button" data-tooltip="Sort" aria-label="Sort">
            <span class="m3-dropdown-label" id="artist-sort-label" style="display:none;">Popular</span>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M17 3.25C17.4142 3.25 17.75 3.58579 17.75 4V17.75L19.4 15.55C19.6485 15.2186 20.1186 15.1515 20.45 15.4C20.7814 15.6485 20.8485 16.1186 20.6 16.45L17.6 20.45C17.4063 20.7083 17.0691 20.8136 16.7628 20.7115C16.4566 20.6094 16.25 20.3228 16.25 20V4C16.25 3.58579 16.5858 3.25 17 3.25ZM7.25 6C7.25 5.58579 7.58579 5.25 8 5.25H13C13.4142 5.25 13.75 5.58579 13.75 6C13.75 6.41421 13.4142 6.75 13 6.75H8C7.58579 6.75 7.25 6.41421 7.25 6ZM5.25 11C5.25 10.5858 5.58579 10.25 6 10.25H13C13.4142 10.25 13.75 10.5858 13.75 11C13.75 11.4142 13.4142 11.75 13 11.75H6C5.58579 11.75 5.25 11.4142 5.25 11ZM3.25 16C3.25 15.5858 3.58579 15.25 4 15.25H13C13.4142 15.25 13.75 15.5858 13.75 16C13.75 16.4142 13.4142 16.75 13 16.75H4C3.58579 16.75 3.25 16.4142 3.25 16Z" clip-rule="evenodd"/></svg>
          </button>
          <div class="m3-dropdown-menu" id="artist-sort-menu" style="right: 0; left: auto; width: 196px;">
            <button class="m3-dropdown-option selected" data-value="popular" type="button">${escapeHtml(t('Popular Songs'))}</button>
            <button class="m3-dropdown-option" data-value="title-asc" type="button">${escapeHtml(t('Title (A–Z)'))}</button>
            <button class="m3-dropdown-option" data-value="duration-desc" type="button">${escapeHtml(t('Duration (longest)'))}</button>
            <button class="m3-dropdown-option" data-value="duration-asc" type="button">${escapeHtml(t('Duration (shortest)'))}</button>
          </div>
        </div>
      `;
      if (hdrPopular) {
        hdrPopular.insertBefore(bar, btnMorePopular || null);
      } else {
        mainContent.insertBefore(bar, secPopular);
      }
      bar.addEventListener('click', (e) => e.stopPropagation());

      if (!searchRow) {
        searchRow = document.createElement('div');
        searchRow.id = 'artist-search-row';
        searchRow.className = 'artist-search-collapse-wrap';
        searchRow.innerHTML = `
          <div class="artist-search-collapse-inner">
            <div class="view-search-box" id="artist-search-box" data-managed="1">
              <svg class="artist-search-ico" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M11.5 2.75C6.66751 2.75 2.75 6.66751 2.75 11.5C2.75 16.3325 6.66751 20.25 11.5 20.25C16.3325 20.25 20.25 16.3325 20.25 11.5C20.25 6.66751 16.3325 2.75 11.5 2.75ZM1.25 11.5C1.25 5.83908 5.83908 1.25 11.5 1.25C17.1609 1.25 21.75 5.83908 21.75 11.5C21.75 14.0605 20.8111 16.4017 19.2589 18.1982L22.5303 21.4697C22.8232 21.7626 22.8232 22.2374 22.5303 22.5303C22.2374 22.8232 21.7626 22.8232 21.4697 22.5303L18.1982 19.2589C16.4017 20.8111 14.0605 21.75 11.5 21.75C5.83908 21.75 1.25 17.1609 1.25 11.5Z" clip-rule="evenodd"/></svg>
              <input type="text" id="artist-search-input" class="view-search-input" placeholder="${escapeHtml(t('Search tracks'))}" autocomplete="off">
              <button type="button" class="view-search-clear hidden" id="btn-clear-artist-search" aria-label="Clear">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
              </button>
            </div>
          </div>
        `;
        if (hdrPopular && hdrPopular.parentElement) {
          hdrPopular.insertAdjacentElement('afterend', searchRow);
        } else if (mainContent && secPopular) {
          mainContent.insertBefore(searchRow, secPopular);
        }
      }

      const btnSearch = bar.querySelector('#btn-toggle-artist-search');
      const searchBox = searchRow.querySelector('#artist-search-box');
      const searchInput = searchRow.querySelector('#artist-search-input');
      const btnClearSearch = searchRow.querySelector('#btn-clear-artist-search');
      const sortDropdown = bar.querySelector('#artist-sort-dropdown');
      const sortTrigger = bar.querySelector('#artist-sort-trigger');
      const sortMenu = bar.querySelector('#artist-sort-menu');

      const closeArtistSearchRow = () => {
        searchRow.classList.remove('open');
        if (searchBox) searchBox.classList.remove('open');
        if (btnSearch) btnSearch.classList.remove('is-search-open');
        if (searchInput) searchInput.value = '';
        if (btnClearSearch) btnClearSearch.classList.add('hidden');
        if (artistSearchQuery) {
          artistSearchQuery = '';
          refreshArtistTracksView();
        }
      };

      if (btnSearch && searchBox && searchInput) {
        btnSearch.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const willOpen = !searchRow.classList.contains('open');
          if (willOpen) {
            searchRow.classList.add('open');
            searchBox.classList.add('open');
            btnSearch.classList.add('is-search-open');
            setTimeout(() => searchInput.focus(), 40);
          } else {
            closeArtistSearchRow();
          }
        });
        searchInput.addEventListener('input', () => {
          artistSearchQuery = searchInput.value;
          if (btnClearSearch) btnClearSearch.classList.toggle('hidden', !searchInput.value);
          refreshArtistTracksView();
        });
        searchInput.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            closeArtistSearchRow();
          }
        });
      }

      if (btnClearSearch && searchInput) {
        btnClearSearch.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (searchInput.value) {
            searchInput.value = '';
            artistSearchQuery = '';
            btnClearSearch.classList.add('hidden');
            refreshArtistTracksView();
            searchInput.focus();
          } else {
            closeArtistSearchRow();
          }
        });
      }

      const syncSortSectionState = (isOpen) => {
        if (secPopular) secPopular.classList.toggle('is-sort-open', isOpen);
        if (hdrPopular) hdrPopular.classList.toggle('is-sort-open', isOpen);
      };

      if (sortDropdown && sortTrigger && sortMenu) {
        sortTrigger.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const willOpen = !sortDropdown.classList.contains('open');
          sortDropdown.classList.toggle('open', willOpen);
          syncSortSectionState(willOpen);
        });
        if (!document._artistSortDocBound) {
          document._artistSortDocBound = true;
          document.addEventListener('click', (e) => {
            const dd = document.getElementById('artist-sort-dropdown');
            if (!dd || !dd.classList.contains('open')) return;
            if (e.target && dd.contains(e.target)) return;
            dd.classList.remove('open');
            const sp = document.getElementById('artist-section-popular');
            const hp = document.getElementById('artist-hdr-popular');
            if (sp) sp.classList.remove('is-sort-open');
            if (hp) hp.classList.remove('is-sort-open');
          });
        }
        sortMenu.querySelectorAll('.m3-dropdown-option').forEach(opt => {
          opt.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            artistSortMode = opt.dataset.value || 'popular';
            sortMenu.querySelectorAll('.m3-dropdown-option').forEach(o => o.classList.toggle('selected', o === opt));
            sortDropdown.classList.remove('open');
            syncSortSectionState(false);
            refreshArtistTracksView();
          });
        });
      }
    }
  }

  function hydrateArtistTrackRowsFast(container, tracks, albumsList, cleanName) {
    if (!container) return;
    const albCoverMap = new Map();
    let fallbackAlbumCover = '';
    (Array.isArray(albumsList) ? albumsList : (state.currentArtistData && state.currentArtistData.albums) || []).forEach(alb => {
      if (alb && alb.cover) {
        if (!fallbackAlbumCover) fallbackAlbumCover = alb.cover;
        if (alb.title) albCoverMap.set(alb.title.toLowerCase().trim(), alb.cover);
      }
    });

    const applyRowImgNow = (row, url) => {
      if (!row || !url) return;
      const wrap = row.querySelector('.track-row-thumb-wrap');
      if (!wrap) return;
      let img = wrap.querySelector('img.track-row-thumb') || wrap.querySelector('img');
      if (!img) {
        img = document.createElement('img');
        img.className = 'track-row-thumb';
        img.alt = '';
        wrap.appendChild(img);
      }
      img.decoding = 'async';
      img.loading = 'eager';
      img.referrerPolicy = 'no-referrer';
      img.removeAttribute('data-src');
      img.dataset.loaded = '1';
      img.style.display = 'block';
      if (img.src !== url) img.src = url;
    };

    const rows = Array.from(container.querySelectorAll('.track-row'));
    const missingRows = [];
    rows.forEach((row, idx) => {
      const tr = row._trackData || (Array.isArray(tracks) ? tracks[idx] : null);
      if (!tr) return;
      const img = row.querySelector('.track-row-thumb-wrap img');
      let url = (img && (img.getAttribute('src') || img.getAttribute('data-src'))) ||
        (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(tr) : '') ||
        tr.thumbnail ||
        tr.cover ||
        '';
      if (!url && tr.album) {
        const matched = albCoverMap.get(String(tr.album).toLowerCase().trim());
        if (matched) {
          url = matched;
          tr.thumbnail = matched;
          tr.cover = matched;
        }
      }
      if (!url && tr.id && /^[a-zA-Z0-9_-]{11}$/.test(String(tr.id))) {
        url = `https://i.ytimg.com/vi/${tr.id}/hqdefault.jpg`;
        tr.thumbnail = url;
        tr.cover = url;
      }
      if (url) {
        applyRowImgNow(row, url);
      } else if (fallbackAlbumCover) {
        applyRowImgNow(row, fallbackAlbumCover);
      } else if (state.serverPort && (tr.title || tr.artist) && missingRows.length < 8) {
        missingRows.push({ row, tr });
      }
    });
    if (missingRows.length > 0) {
      const tokenAtStart = state.artistLoadToken;
      const sig = state._artistAbortCtrl ? state._artistAbortCtrl.signal : undefined;
      let cursor = 0;
      const worker = async () => {
        while (cursor < missingRows.length) {
          if (state.artistLoadToken !== tokenAtStart || (sig && sig.aborted)) return;
          const item = missingRows[cursor++];
          if (!item || !item.row.isConnected) continue;
          try {
            const r = await fetch(
              `http://127.0.0.1:${state.serverPort}/api/track-cover?artist=${encodeURIComponent(item.tr.artist || cleanName || '')}&title=${encodeURIComponent(item.tr.title || '')}`,
              sig ? { signal: sig } : undefined
            );
            const d = await r.json();
            if (state.artistLoadToken !== tokenAtStart) return;
            if (d && d.cover && item.row.isConnected) {
              item.tr.thumbnail = d.cover;
              item.tr.cover = d.cover;
              applyRowImgNow(item.row, d.cover);
            }
          } catch (_) {}
        }
      };
      Promise.allSettled(Array.from({ length: Math.min(4, missingRows.length) }, worker));
    }
    if (typeof flushVisibleTrackCovers === 'function') flushVisibleTrackCovers(container);
  }

  var ARTIST_FOLLOWED_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M16.5 15C18.1499 15 18.9747 15.0001 19.4873 15.5127C19.9999 16.0253 20 16.8501 20 18.5C20 20.1499 19.9999 20.9747 19.4873 21.4873C18.9747 21.9999 18.1499 22 16.5 22C14.8501 22 14.0253 21.9999 13.5127 21.4873C13.0001 20.9747 13 20.1499 13 18.5C13 16.8501 13.0001 16.0253 13.5127 15.5127C14.0253 15.0001 14.8501 15 16.5 15ZM18.4678 16.9209C18.24 16.6933 17.8713 16.6933 17.6436 16.9209L15.7227 18.8418L15.3564 18.4766C15.1286 18.2489 14.76 18.2489 14.5322 18.4766C14.3044 18.7044 14.3044 19.074 14.5322 19.3018L15.3096 20.0791C15.5374 20.3069 15.907 20.3069 16.1348 20.0791L18.4678 17.7461C18.6956 17.5183 18.6956 17.1487 18.4678 16.9209Z" clip-rule="evenodd"/><path fill="currentColor" d="M12 13C13.24 13 14.4049 13.1846 15.415 13.5078C15.0415 13.5166 14.6918 13.5352 14.3799 13.5771C13.737 13.6636 13.0336 13.8707 12.4521 14.4521C11.8707 15.0336 11.6636 15.737 11.5771 16.3799C11.4995 16.9576 11.4999 17.6635 11.5 18.4141V18.5859C11.4999 19.3365 11.4995 20.0424 11.5771 20.6201C11.5937 20.7432 11.6154 20.8688 11.6426 20.9951C7.94288 20.8887 5 19.1406 5 17C5 14.7909 8.13401 13 12 13Z"/><path fill="currentColor" d="M12 2C14.2091 2 16 3.79086 16 6C16 8.20914 14.2091 10 12 10C9.79086 10 8 8.20914 8 6C8 3.79086 9.79086 2 12 2Z"/></svg>';
  var ARTIST_FOLLOW_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M16.5 15C18.1499 15 18.9747 15.0001 19.4873 15.5127C19.9999 16.0253 20 16.8501 20 18.5C20 20.1499 19.9999 20.9747 19.4873 21.4873C18.9747 21.9999 18.1499 22 16.5 22C14.8501 22 14.0253 21.9999 13.5127 21.4873C13.0001 20.9747 13 20.1499 13 18.5C13 16.8501 13.0001 16.0253 13.5127 15.5127C14.0253 15.0001 14.8501 15 16.5 15ZM16.5 16.3613C16.1779 16.3613 15.9171 16.6222 15.917 16.9443V17.917H14.9443C14.6222 17.9171 14.3613 18.1779 14.3613 18.5C14.3613 18.8221 14.6222 19.0829 14.9443 19.083H15.917V20.0557C15.9171 20.3778 16.1779 20.6387 16.5 20.6387C16.8221 20.6387 17.0829 20.3778 17.083 20.0557V19.083H18.0557C18.3778 19.0829 18.6387 18.8221 18.6387 18.5C18.6387 18.1779 18.3778 17.9171 18.0557 17.917H17.083V16.9443C17.0829 16.6222 16.8221 16.3613 16.5 16.3613Z" clip-rule="evenodd"/><path fill="currentColor" d="M12 13C13.24 13 14.4049 13.1846 15.415 13.5078C15.0415 13.5166 14.6918 13.5352 14.3799 13.5771C13.737 13.6636 13.0336 13.8707 12.4521 14.4521C11.8707 15.0336 11.6636 15.737 11.5771 16.3799C11.4995 16.9576 11.4999 17.6635 11.5 18.4141V18.5859C11.4999 19.3365 11.4995 20.0424 11.5771 20.6201C11.5937 20.7432 11.6154 20.8688 11.6426 20.9951C7.94288 20.8887 5 19.1406 5 17C5 14.7909 8.13401 13 12 13Z"/><path fill="currentColor" d="M12 2C14.2091 2 16 3.79086 16 6C16 8.20914 14.2091 10 12 10C9.79086 10 8 8.20914 8 6C8 3.79086 9.79086 2 12 2Z"/></svg>';
  var ARTIST_SHARE_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M17 2.25C18.7949 2.25 20.25 3.70507 20.25 5.5C20.25 7.29493 18.7949 8.75 17 8.75C16.1304 8.75 15.343 8.40587 14.7598 7.84961C13.1933 8.8679 11.6271 9.88698 10.0605 10.9053C10.1829 11.2474 10.25 11.6158 10.25 12C10.25 12.3843 10.182 12.7525 10.0596 13.0947C11.6262 14.1131 13.1931 15.1311 14.7598 16.1494C15.343 15.5934 16.1306 15.25 17 15.25C18.7949 15.25 20.25 16.7051 20.25 18.5C20.25 20.2949 18.7949 21.75 17 21.75C15.2051 21.75 13.75 20.2949 13.75 18.5C13.75 18.1158 13.8171 17.7474 13.9395 17.4053C12.3728 16.387 10.8059 15.3688 9.23926 14.3506C8.65611 14.9063 7.86912 15.25 7 15.25C5.20507 15.25 3.75 13.7949 3.75 12C3.75 10.2051 5.20507 8.75 7 8.75C7.86887 8.75 8.65616 9.09301 9.23926 9.64844C10.8059 8.63012 12.3728 7.61206 13.9395 6.59375C13.8173 6.25189 13.75 5.88385 13.75 5.5C13.75 3.70507 15.2051 2.25 17 2.25Z"/></svg>';
  var ARTIST_CHECK_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';

  async function copyTextWithFallback(text) {
    if (!text) return false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0;';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      if (ok) return true;
    } catch (_) {}
    return false;
  }

  async function performArtistShare(btnShare, artistTitle, artistData) {
    if (!btnShare) return;
    const shareText = (artistData && (artistData.url || artistData.name)) || artistTitle || state.currentArtist || '';
    const shareName = (artistData && artistData.name) || artistTitle || state.currentArtist || '';
    if (!shareText && !shareName) return;
    let handled = false;
    const copied = await copyTextWithFallback(shareText);
    if (copied) handled = true;
    if (!handled && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: shareName, text: shareText });
        handled = true;
      } catch (_) {}
    }
    if (handled) {
      btnShare.classList.add('copied');
      btnShare.innerHTML = ARTIST_CHECK_SVG;
      clearTimeout(btnShare._copyTimer);
      btnShare._copyTimer = setTimeout(() => {
        btnShare.classList.remove('copied');
        btnShare.innerHTML = ARTIST_SHARE_SVG;
      }, 1200);
    }
  }

  var artistHeroBgLayer = 'a';
  var artistHeroBgSrc = '';
  var artistHeroBgToken = 0;

  function _getArtistHeroBlurOpts(isBright) {
    const isLight = Boolean(
      document.body.classList.contains('light') ||
      document.body.classList.contains('theme-light') ||
      document.body.getAttribute('data-theme') === 'light'
    );
    if (isLight) {
      return { width: 160, blurPx: 36, refWidth: 1280, saturate: 1.12, brightness: 1, keyTag: 'art-l' };
    }
    if (isBright) {
      return { width: 160, blurPx: 36, refWidth: 1280, saturate: 1.12, brightness: 0.46, keyTag: 'art-db' };
    }
    return { width: 160, blurPx: 36, refWidth: 1280, saturate: 1.18, brightness: 0.58, keyTag: 'art-d' };
  }

  function _refreshArtistHeroPreblurForTone(backdrop, src, isBright, tok, myArtistToken) {
    if (!backdrop || !src || typeof window.getPreblurredArtworkUrl !== 'function') return;
    const activeLayer = backdrop.querySelector('.artist-hero-bg-layer.active');
    if (!activeLayer || !activeLayer.classList.contains('is-preblurred')) return;
    const blurImg = activeLayer.querySelector('.artist-hero-bg-blur');
    if (!blurImg) return;
    const opts = _getArtistHeroBlurOpts(isBright);
    if (activeLayer.dataset.preblurKey === opts.keyTag) return;
    window.getPreblurredArtworkUrl(src, opts).then((blurUrl) => {
      if (tok !== artistHeroBgToken || state.artistLoadToken !== myArtistToken) return;
      if (!blurUrl) {
        activeLayer.classList.remove('is-preblurred');
        blurImg.src = src;
        return;
      }
      activeLayer.dataset.preblurKey = opts.keyTag;
      blurImg.src = blurUrl;
    }).catch(() => {});
  }

  function applyArtistHeroAmbientTone(hero, backdrop, hexColor, luminance) {
    if (typeof window.applyTvkMutedTone === 'function') {
      if (backdrop) window.applyTvkMutedTone(backdrop, hexColor);
      if (hero) window.applyTvkMutedTone(hero, hexColor);
    }
    const isBright = Boolean(Number.isFinite(luminance) && luminance > 0.48);
    if (backdrop) backdrop.classList.toggle('is-bright-banner', isBright);
    if (hero) hero.classList.toggle('is-bright-banner', isBright);
    return isBright;
  }

  function resetArtistHeroBackdrop(hero) {
    artistHeroBgToken++;
    artistHeroBgSrc = '';
    const backdrop = document.getElementById('artist-hero-backdrop');
    if (backdrop) {
      backdrop.classList.add('is-empty');
      backdrop.classList.remove('is-bright-banner');
      backdrop.style.removeProperty('--tvk-ambient-dark');
      backdrop.style.removeProperty('--tvk-hero-rgb');
      backdrop.style.removeProperty('--tvk-hero-tone');
      backdrop.style.removeProperty('--tvk-hero-end');
      backdrop.querySelectorAll('.artist-hero-bg-layer').forEach(layer => {
        layer.classList.remove('is-preblurred');
        delete layer.dataset.preblurKey;
      });
      backdrop.querySelectorAll('.artist-hero-bg-sharp, .artist-hero-bg-blur').forEach(img => {
        img.onload = null;
        img.onerror = null;
        img.removeAttribute('src');
        img.style.display = '';
      });
    }
    if (hero) {
      hero.classList.remove('has-artist-banner', 'is-bright-banner');
      hero.style.removeProperty('--artist-banner-url');
      hero.style.removeProperty('--tvk-ambient-dark');
      hero.style.removeProperty('--tvk-hero-rgb');
      hero.style.removeProperty('--tvk-hero-tone');
      hero.style.removeProperty('--tvk-hero-end');
    }
  }

  function syncArtistHeroBackdrop(hero, primarySrc, fallbacks, myArtistToken) {
    const backdrop = document.getElementById('artist-hero-backdrop');
    if (!hero || !backdrop) return;
    const clampFn = typeof window.clampArtworkHiResUrl === 'function' ? window.clampArtworkHiResUrl : (u) => u;
    const candidates = [primarySrc, ...(Array.isArray(fallbacks) ? fallbacks : [])]
      .map(u => clampFn(String(u || '').trim(), 1280))
      .filter((u, idx, arr) => u && arr.indexOf(u) === idx);
    if (!candidates.length) {
      resetArtistHeroBackdrop(hero);
      return;
    }
    if (candidates[0] === artistHeroBgSrc && !backdrop.classList.contains('is-empty')) {
      const curIsBright = backdrop.classList.contains('is-bright-banner');
      _refreshArtistHeroPreblurForTone(backdrop, candidates[0], curIsBright, artistHeroBgToken, myArtistToken);
      return;
    }
    const tok = ++artistHeroBgToken;
    const curId = artistHeroBgLayer === 'a' ? 'artist-hero-layer-a' : 'artist-hero-layer-b';
    const nextId = artistHeroBgLayer === 'a' ? 'artist-hero-layer-b' : 'artist-hero-layer-a';
    const curLayer = document.getElementById(curId);
    const nextLayer = document.getElementById(nextId);
    if (!nextLayer) return;
    const sharpImg = nextLayer.querySelector('.artist-hero-bg-sharp');
    const blurImg = nextLayer.querySelector('.artist-hero-bg-blur');
    if (!sharpImg || !blurImg) return;

    let idx = 0;
    const loadCandidate = () => {
      if (tok !== artistHeroBgToken || state.artistLoadToken !== myArtistToken) return;
      const src = candidates[idx];
      if (!src) {
        resetArtistHeroBackdrop(hero);
        return;
      }
      artistHeroBgSrc = src;
      const initialBlurOpts = _getArtistHeroBlurOpts(backdrop.classList.contains('is-bright-banner'));
      const commitSwap = (usePreblur, preblurKey) => {
        if (tok !== artistHeroBgToken || state.artistLoadToken !== myArtistToken) return;
        nextLayer.classList.toggle('is-preblurred', Boolean(usePreblur));
        if (usePreblur && preblurKey) nextLayer.dataset.preblurKey = preblurKey;
        else delete nextLayer.dataset.preblurKey;
        const safeBanner = src.replace(/"/g, '\\"');
        hero.style.setProperty('--artist-banner-url', `url("${safeBanner}")`);
        hero.classList.add('has-artist-banner');
        backdrop.classList.remove('is-empty');
        if (!backdrop.style.getPropertyValue('--tvk-ambient-dark')) {
          backdrop.style.setProperty('--tvk-ambient-dark', '#141418');
          backdrop.style.setProperty('--tvk-hero-end', '#0d0d11');
        }
        sharpImg.style.display = 'block';
        blurImg.style.display = 'block';
        nextLayer.classList.add('active');
        if (curLayer && curLayer !== nextLayer) curLayer.classList.remove('active');
        artistHeroBgLayer = nextId === 'artist-hero-layer-a' ? 'a' : 'b';
        const analyzer = typeof analyzeCover === 'function' ? analyzeCover : (typeof window.analyzeCover === 'function' ? window.analyzeCover : null);
        if (analyzer) {
          analyzer(src).then(res => {
            if (tok !== artistHeroBgToken || state.artistLoadToken !== myArtistToken) return;
            const isBright = applyArtistHeroAmbientTone(hero, backdrop, res && (res.accent || res.primary), res && res.luminance);
            _refreshArtistHeroPreblurForTone(backdrop, src, isBright, tok, myArtistToken);
          }).catch(() => {});
        }
      };

      let sharpReady = false;
      let blurReady = false;
      let usingPreblur = false;
      let chosenKey = '';
      let swapped = false;
      const tryFinish = () => {
        if (swapped || !sharpReady || !blurReady) return;
        swapped = true;
        commitSwap(usingPreblur, chosenKey);
      };

      sharpImg.onload = () => {
        sharpReady = true;
        tryFinish();
      };
      sharpImg.onerror = () => {
        if (tok !== artistHeroBgToken || state.artistLoadToken !== myArtistToken) return;
        idx++;
        loadCandidate();
      };
      sharpImg.src = src;
      if (sharpImg.complete && sharpImg.naturalWidth > 0) sharpReady = true;

      const preblurFn = typeof window.getPreblurredArtworkUrl === 'function' ? window.getPreblurredArtworkUrl : null;
      if (!preblurFn) {
        usingPreblur = false;
        blurImg.src = src;
        blurReady = true;
        tryFinish();
        return;
      }
      preblurFn(src, initialBlurOpts).then((blurUrl) => {
        if (tok !== artistHeroBgToken || state.artistLoadToken !== myArtistToken) return;
        if (!blurUrl) {
          usingPreblur = false;
          blurImg.src = src;
          blurReady = true;
          tryFinish();
          return;
        }
        usingPreblur = true;
        chosenKey = initialBlurOpts.keyTag;
        blurImg.onload = () => {
          blurReady = true;
          tryFinish();
        };
        blurImg.onerror = () => {
          usingPreblur = false;
          chosenKey = '';
          blurImg.src = src;
          blurReady = true;
          tryFinish();
        };
        blurImg.src = blurUrl;
        if (blurImg.complete && blurImg.naturalWidth > 0) {
          blurReady = true;
          tryFinish();
        }
      }).catch(() => {
        if (tok !== artistHeroBgToken || state.artistLoadToken !== myArtistToken) return;
        usingPreblur = false;
        blurImg.src = src;
        blurReady = true;
        tryFinish();
      });
    };
    loadCandidate();
  }

  function bindArtistHeaderActions(cleanName, artistData) {
    const resolvedTitle = (artistData && artistData.name) || cleanName || state.currentArtist || '';
    const btnPlayArtist = document.getElementById('btn-play-artist');
    const btnShuffleArtist = document.getElementById('btn-shuffle-artist');
    const btnShareArtist = document.getElementById('btn-artist-share');
    const btnFollow = document.getElementById('btn-artist-follow');
    const btnBlock = document.getElementById('btn-artist-block');

    if (btnPlayArtist) {
      btnPlayArtist.onclick = (e) => {
        if (e) e.stopPropagation();
        const firstRow = document.querySelector('#artist-popular-tracks-list .track-row, #artist-all-tracks-list .track-row');
        if (firstRow) firstRow.click();
      };
    }

    if (btnShuffleArtist) {
      btnShuffleArtist.onclick = (e) => {
        if (e) e.stopPropagation();
        const sourceList = (Array.isArray(state.artistTracks) && state.artistTracks.length > 0)
          ? state.artistTracks
          : (state.currentArtistData && Array.isArray(state.currentArtistData.tracks) ? state.currentArtistData.tracks : []);
        const list = sourceList.filter(Boolean);
        if (!list.length) return;
        const shuffled = typeof window.smartShuffleList === 'function' ? window.smartShuffleList(list) : [...list];
        if (typeof window.smartShuffleList !== 'function') {
          for (let i = shuffled.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
          }
        }
        state.isRadioQueue = false;
        state.queueHistory = [];
        if (!state.isShuffle) {
          state.isShuffle = true;
          localStorage.setItem('riff_shuffle', '1');
          if (el.btnShuffle) el.btnShuffle.classList.add('active');
          const btnTvkShuffle = document.getElementById('btn-tvk-shuffle');
          if (btnTvkShuffle) btnTvkShuffle.classList.add('active');
        }
        playTrack(shuffled[0], shuffled, 0, 'artist');
      };
    }

    if (btnShareArtist) {
      btnShareArtist.classList.remove('copied');
      btnShareArtist.innerHTML = ARTIST_SHARE_SVG;
      btnShareArtist.onclick = (e) => {
        if (e) e.stopPropagation();
        const curData = state.currentArtistData || artistData;
        const targetTitle = (curData && curData.name) || resolvedTitle || state.currentArtist || cleanName;
        performArtistShare(btnShareArtist, targetTitle, curData);
      };
    }

    if (btnFollow) {
      const targetName = resolvedTitle || cleanName;
      const isFollowed = isArtistFollowed(targetName) || isArtistFollowed(cleanName);
      btnFollow.classList.toggle('active', isFollowed);
      btnFollow.classList.toggle('following', isFollowed);
      btnFollow.innerHTML = isFollowed ? ARTIST_FOLLOWED_SVG : ARTIST_FOLLOW_SVG;
      btnFollow.setAttribute('data-tooltip', isFollowed ? 'Following' : 'Follow');
      btnFollow.setAttribute('aria-label', isFollowed ? 'Following' : 'Follow');
      btnFollow.onclick = (e) => {
        if (e) e.stopPropagation();
        const curMeta = state.currentArtistData || artistData || {};
        const nameToToggle = curMeta.name || targetName || cleanName;
        const meta = {
          avatar: (curMeta && (curMeta.avatar || curMeta.banner)) || '',
          fans: (curMeta && (curMeta.fans || curMeta.nb_fan)) || 0
        };
        const nowFollowed = toggleFollowArtist(nameToToggle, meta);
        btnFollow.classList.toggle('active', nowFollowed);
        btnFollow.classList.toggle('following', nowFollowed);
        btnFollow.innerHTML = nowFollowed ? ARTIST_FOLLOWED_SVG : ARTIST_FOLLOW_SVG;
        btnFollow.setAttribute('data-tooltip', nowFollowed ? 'Following' : 'Follow');
        btnFollow.setAttribute('aria-label', nowFollowed ? 'Following' : 'Follow');
      };
    }

    if (btnBlock) {
      const targetName = resolvedTitle || cleanName;
      const isBlocked = isArtistBlocked(targetName) || isArtistBlocked(cleanName);
      btnBlock.classList.toggle('active', isBlocked);
      btnBlock.classList.toggle('blocked', isBlocked);
      btnBlock.setAttribute('data-tooltip', isBlocked ? 'Blocked' : 'Block artist');
      btnBlock.setAttribute('aria-label', isBlocked ? 'Blocked' : 'Block artist');
      btnBlock.onclick = (e) => {
        if (e) e.stopPropagation();
        const curMeta = state.currentArtistData || artistData || {};
        const nameToBlock = curMeta.name || targetName || cleanName;
        const nowBlocked = toggleBlockArtist(nameToBlock);
        btnBlock.classList.toggle('active', nowBlocked);
        btnBlock.classList.toggle('blocked', nowBlocked);
        btnBlock.setAttribute('data-tooltip', nowBlocked ? 'Blocked' : 'Block artist');
        btnBlock.setAttribute('aria-label', nowBlocked ? 'Blocked' : 'Block artist');
      };
    }
  }

  function renderArtistPopularTracks(container, tracks) {
    if (!container) return;
    container.innerHTML = '';
    if (!tracks || tracks.length === 0) return;
    const sorted = [...tracks];
    const currentCanonicalId = state.currentTrack ? getTrackCanonicalId(state.currentTrack) : '';
    const fragment = document.createDocumentFragment();
    for (let idx = 0; idx < sorted.length; idx++) {
      const row = createTrackRow(sorted[idx], idx, currentCanonicalId, 'artist', sorted, container);
      row.style.setProperty('--row-idx', String(idx));
      fragment.appendChild(row);
    }
    container.appendChild(fragment);
    hydrateArtistTrackRowsFast(container, sorted, state.currentArtistData && state.currentArtistData.albums, state.currentArtist);
    highlightPlayingRow();
    if (typeof refreshOverflowFades === 'function') refreshOverflowFades(container);
    syncArtistOverflowFades(container);
  }

  function applyArtistHeroMeta(artistData, cleanName, myArtistToken) {
    if (state.artistLoadToken !== myArtistToken || !artistData) return;

    const hero = document.getElementById('artist-hero');
    const btnBioModal = document.getElementById('btn-artist-bio-modal');
    const avatarWrap = document.getElementById('artist-avatar-wrap');
    const avatarFallback = document.getElementById('artist-avatar-fallback');

    const resolvedTitle = artistData.name || cleanName;
    if (el.artistProfileName && resolvedTitle) {
      el.artistProfileName.textContent = resolvedTitle;
    }

    bindArtistHeaderActions(cleanName, artistData);

    const bioCacheKey = cleanName.toLowerCase();
    const rawBio = (artistData && artistData.bio) ? artistData.bio : '';
    const cleanBio = rawBio.replace(/<[^>]*>/g, '').trim();
    if (cleanBio) {
      artistBioCache.set(bioCacheKey, cleanBio);
      boundMap(artistBioCache, 20);
      if (el.artistProfileBio) {
        el.artistProfileBio.textContent = cleanBio;
        el.artistProfileBio.classList.remove('hidden');
        el.artistProfileBio.onclick = () => {
          if (btnBioModal) btnBioModal.click();
        };
      }
      if (btnBioModal) btnBioModal.classList.remove('hidden');
    } else if (!el.artistProfileBio || !el.artistProfileBio.textContent) {
      artistBioCache.set(bioCacheKey, '');
      boundMap(artistBioCache, 20);
      if (el.artistProfileBio) {
        el.artistProfileBio.textContent = '';
        el.artistProfileBio.classList.add('hidden');
        el.artistProfileBio.classList.remove('fade-end');
        el.artistProfileBio.onclick = null;
      }
      if (btnBioModal) btnBioModal.classList.add('hidden');
    }

    if (el.artistVerifiedBadge && typeof artistData.isVerified === 'boolean') {
      el.artistVerifiedBadge.classList.toggle('hidden', !artistData.isVerified);
    }

    const fans = artistData.fans || artistData.nb_fan || 0;
    const directMonthly = Number(artistData.monthlyListenersCount);
    let numListeners = (Number.isFinite(directMonthly) && directMonthly > 0)
      ? Math.round(directMonthly)
      : parseListenerCount(artistData.monthlyListeners);
    if (!numListeners) numListeners = parseListenerCount(fans);
    const trackLen = Array.isArray(artistData.tracks) ? artistData.tracks.length : 0;
    if (el.artistFansLine) {
      const lang = localStorage.getItem('riff_ui_lang') || 'en';
      const metaParts = [];
      if (numListeners > 0) {
        const formattedCount = formatCount(numListeners);
        const isMonthly = Boolean(artistData.monthlyListeners || (Number.isFinite(directMonthly) && directMonthly > 0));
        const suffix = lang === 'ru'
          ? (isMonthly ? 'слушателей в месяц' : 'слушателей')
          : (isMonthly ? 'monthly listeners' : 'listeners');
        metaParts.push(`${formattedCount} ${suffix}`);
      }
      if (trackLen > 0) {
        const trkWord = lang === 'ru' ? 'треков' : 'tracks';
        metaParts.push(`${trackLen} ${trkWord}`);
      }
      if (metaParts.length > 0) {
        el.artistFansLine.textContent = metaParts.join(' · ');
        el.artistFansLine.style.display = 'block';
      } else if (!el.artistFansLine.textContent) {
        el.artistFansLine.style.display = 'none';
      }
    }

    const rawBanners = Array.isArray(artistData.banners) && artistData.banners.length > 0
      ? artistData.banners
      : [artistData.banner || artistData.avatar].filter(Boolean);
    const banners = [];
    const seenNorm = new Set();
    for (const u of rawBanners) {
      const s = String(u || '').trim();
      if (!s) continue;
      const key = s.split('?')[0].toLowerCase();
      if (seenNorm.has(key)) continue;
      seenNorm.add(key);
      banners.push(s);
    }
    const avatar = artistData.avatar || '';
    const fallbackTrackCover = (Array.isArray(artistData.tracks) && artistData.tracks[0])
      ? ((typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(artistData.tracks[0]) : '') || artistData.tracks[0].thumbnail || artistData.tracks[0].cover || '')
      : '';
    const primaryAvatar = banners[0] || artistData.banner || avatar || fallbackTrackCover || '';
    const avatarSig = primaryAvatar;

    if (!hero || hero._lastBannerSig !== avatarSig) {
      if (hero) {
        hero._lastBannerSig = avatarSig;
        syncArtistHeroBackdrop(hero, primaryAvatar, [avatar, fallbackTrackCover], myArtistToken);
      }
      const heroImgEl = el.artistHeroImg || document.getElementById('artist-hero-img');
      if (heroImgEl) {
        heroImgEl.style.objectPosition = 'center center';
        if (primaryAvatar) {
          if (avatarWrap) avatarWrap.classList.add('is-avatar-loading');
          heroImgEl.style.opacity = '0';
          heroImgEl.style.display = 'block';
          heroImgEl.onload = () => {
            if (state.artistLoadToken !== myArtistToken) return;
            heroImgEl.style.opacity = '1';
            if (avatarWrap) avatarWrap.classList.remove('is-avatar-loading');
            if (avatarFallback) avatarFallback.style.display = 'none';
          };
          heroImgEl.onerror = () => {
            if (state.artistLoadToken !== myArtistToken) return;
            const nextSrc = (avatar && heroImgEl.src !== avatar)
              ? avatar
              : ((fallbackTrackCover && heroImgEl.src !== fallbackTrackCover) ? fallbackTrackCover : '');
            if (nextSrc) {
              heroImgEl.src = nextSrc;
            } else {
              heroImgEl.style.display = 'none';
              if (avatarWrap) avatarWrap.classList.remove('is-avatar-loading');
              if (avatarFallback) avatarFallback.style.display = 'flex';
            }
          };
          heroImgEl.src = primaryAvatar;
          if (heroImgEl.complete && heroImgEl.naturalWidth > 0) {
            heroImgEl.style.opacity = '1';
            if (avatarWrap) avatarWrap.classList.remove('is-avatar-loading');
            if (avatarFallback) avatarFallback.style.display = 'none';
          }
        } else {
          heroImgEl.onload = null;
          heroImgEl.onerror = null;
          heroImgEl.removeAttribute('src');
          heroImgEl.style.opacity = '0';
          heroImgEl.style.display = 'none';
          if (avatarFallback) avatarFallback.style.display = 'flex';
          if (avatarWrap && (!hero || !hero.classList.contains('is-loading'))) {
            avatarWrap.classList.remove('is-avatar-loading');
          }
        }
      }
    }

    const lower = cleanName.toLowerCase();
    const metaCache = safeJson('riff_artist_meta_cache', {});
    metaCache[lower] = {
      avatar: artistData.avatar || artistData.banner || (metaCache[lower] && metaCache[lower].avatar) || '',
      fans: parseListenerCount(artistData.fans || artistData.nb_fan || (metaCache[lower] && metaCache[lower].fans) || 0),
      plays: (metaCache[lower] && metaCache[lower].plays) || 0
    };
    localStorage.setItem('riff_artist_meta_cache', JSON.stringify(metaCache));
  }

  function applyArtistAlbumsSection(rawAlbums, cleanName, myArtistToken) {
    if (state.artistLoadToken !== myArtistToken) return [];
    const list = (Array.isArray(rawAlbums) ? rawAlbums : []).map(alb => {
      if (alb && alb.title && typeof stripBracketTranslation === 'function') {
        alb.title = stripBracketTranslation(alb.title) || alb.title;
      }
      return alb;
    });
    const cleanLower = cleanName.toLowerCase().trim();
    const validAlbums = list
      .filter(a => a && a.title && (!a.artist || a.artist.toLowerCase().trim() === cleanLower || a.artist.toLowerCase().includes(cleanLower)))
      .filter(a => (a.trackCount === undefined || a.trackCount === 0 || a.trackCount > 1) && a.recordType !== 'single');

    const secAlbums = document.getElementById('artist-section-albums');
    const albumsShelf = document.getElementById('artist-albums-shelf');
    if (albumsShelf) {
      if (validAlbums.length === 0) {
        if (secAlbums) {
          secAlbums.classList.add('hidden');
          secAlbums.style.setProperty('display', 'none', 'important');
        }
        albumsShelf.innerHTML = '';
      } else {
        if (secAlbums) {
          secAlbums.classList.remove('hidden');
          secAlbums.style.removeProperty('display');
        }
        renderArtistAlbumCards(albumsShelf, validAlbums, cleanName);
        syncArtistOverflowFades(albumsShelf);
      }
    }
    return validAlbums;
  }

  function applyArtistTracksSection(rawTracks, validAlbumsCount, cleanName, myArtistToken) {
    if (state.artistLoadToken !== myArtistToken) return [];
    const allTracks = (Array.isArray(rawTracks) ? rawTracks : []).map(tr => {
      if (tr && tr.title && typeof stripBracketTranslation === 'function') {
        const cleanT = stripBracketTranslation(tr.title);
        if (cleanT && cleanT !== tr.title) {
          tr.title = cleanT;
          if (tr.searchQuery) tr.searchQuery = `${tr.artist || cleanName} - ${cleanT}`.trim();
        }
      }
      return tr;
    });
    state.artistTracks = allTracks;

    ensureArtistSearchSortToolbar();
    allTracks.sort((a, b) => getArtistTrackPlaysCount(b) - getArtistTrackPlaysCount(a));

    const secPopular = document.getElementById('artist-section-popular');
    const popularList = document.getElementById('artist-popular-tracks-list');
    const sortedAll = sortAndFilterArtistTracks(allTracks, artistSortMode, artistSearchQuery);
    const topTracks = sortedAll.slice(0, 5);

    if (popularList) {
      if (allTracks.length === 0 && !validAlbumsCount) {
        if (secPopular) {
          secPopular.classList.remove('hidden');
          secPopular.style.removeProperty('display');
        }
        popularList.innerHTML = `<div class="m3-search-error-box" style="margin: 12px 0;"><div class="m3-search-error-title">${escapeHtml(t('No official releases found for this artist'))}</div></div>`;
      } else if (topTracks.length === 0) {
        if (secPopular) {
          secPopular.classList.add('hidden');
          secPopular.style.setProperty('display', 'none', 'important');
        }
        popularList.innerHTML = '';
      } else {
        if (secPopular) {
          secPopular.classList.remove('hidden');
          secPopular.style.removeProperty('display');
        }
        ensureArtistTableHead(popularList);
        renderArtistPopularTracks(popularList, topTracks);
      }
    }

    if (el.artistFansLine && allTracks.length > 0 && state.currentArtistData) {
      const lang = localStorage.getItem('riff_ui_lang') || 'en';
      const fans = state.currentArtistData.fans || state.currentArtistData.nb_fan || 0;
      const directMonthly = Number(state.currentArtistData.monthlyListenersCount);
      let numListeners = (Number.isFinite(directMonthly) && directMonthly > 0)
        ? Math.round(directMonthly)
        : parseListenerCount(state.currentArtistData.monthlyListeners);
      if (!numListeners) numListeners = parseListenerCount(fans);
      const parts = [];
      if (numListeners > 0) {
        const isMonthly = Boolean(state.currentArtistData.monthlyListeners || (Number.isFinite(directMonthly) && directMonthly > 0));
        const suffix = lang === 'ru'
          ? (isMonthly ? 'слушателей в месяц' : 'слушателей')
          : (isMonthly ? 'monthly listeners' : 'listeners');
        parts.push(`${formatCount(numListeners)} ${suffix}`);
      }
      const trkWord = lang === 'ru' ? 'треков' : 'tracks';
      parts.push(`${allTracks.length} ${trkWord}`);
      el.artistFansLine.textContent = parts.join(' · ');
      el.artistFansLine.style.display = 'block';
    }
    const heroImgEl = el.artistHeroImg || document.getElementById('artist-hero-img');
    if (allTracks.length > 0 && heroImgEl && !heroImgEl.getAttribute('src') && state.currentArtistData) {
      applyArtistHeroMeta(state.currentArtistData, cleanName, myArtistToken);
    }

    const secAllTracks = document.getElementById('artist-section-all-tracks');
    const allTracksList = document.getElementById('artist-all-tracks-list');

    if (allTracksList) {
      if (allTracks.length === 0) {
        if (secAllTracks) {
          secAllTracks.classList.add('hidden');
          secAllTracks.style.setProperty('display', 'none', 'important');
        }
        allTracksList.innerHTML = '';
      } else {
        if (secAllTracks) {
          secAllTracks.classList.remove('hidden');
          secAllTracks.style.removeProperty('display');
        }
        ensureArtistTableHead(allTracksList);
        renderTracks(allTracksList, sortedAll, 'artist');
        hydrateArtistTrackRowsFast(allTracksList, sortedAll, state.currentArtistData && state.currentArtistData.albums, cleanName);
      }
    }
    syncArtistOverflowFades(document.getElementById('view-artist'));
    return allTracks;
  }

  function applyArtistSimilarSection(artists, myArtistToken) {
    if (state.artistLoadToken !== myArtistToken) return;
    const sec = document.getElementById('artist-section-similar');
    const shelf = document.getElementById('artist-similar-shelf');
    if (!sec || !shelf) return;
    const list = (Array.isArray(artists) ? artists : []).filter(a => a && a.name && !(typeof isArtistBlocked === 'function' && isArtistBlocked(a.name))).slice(0, 12);
    if (list.length === 0) {
      sec.classList.add('hidden');
      sec.style.setProperty('display', 'none', 'important');
      shelf.innerHTML = '';
      return;
    }
    sec.classList.remove('hidden');
    sec.style.removeProperty('display');
    shelf.innerHTML = '';
    const frag = document.createDocumentFragment();
    list.forEach((artistObj) => {
      const card = document.createElement('div');
      card.className = 'hd-artist-card';
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');

      const avatarWrap = document.createElement('div');
      avatarWrap.className = 'hd-artist-avatar-wrap';
      if (artistObj.avatar) {
        const img = document.createElement('img');
        img.className = 'hd-artist-avatar';
        img.alt = artistObj.name;
        img.loading = 'lazy';
        img.decoding = 'async';
        img.src = artistObj.avatar;
        img.addEventListener('error', () => {
          img.remove();
          avatarWrap.innerHTML = '<svg width="36" height="36" viewBox="0 0 24 24" fill="currentColor" style="opacity:0.4;"><path fill-rule="evenodd" d="M12 2.25a5.25 5.25 0 100 10.5 5.25 5.25 0 000-10.5zm-7.5 16.5a7.5 7.5 0 0115 0v.75a.75.75 0 01-.75.75h-13.5a.75.75 0 01-.75-.75v-.75z" clip-rule="evenodd"/></svg>';
        });
        avatarWrap.appendChild(img);
      } else {
        avatarWrap.innerHTML = '<svg width="36" height="36" viewBox="0 0 24 24" fill="currentColor" style="opacity:0.4;"><path fill-rule="evenodd" d="M12 2.25a5.25 5.25 0 100 10.5 5.25 5.25 0 000-10.5zm-7.5 16.5a7.5 7.5 0 0115 0v.75a.75.75 0 01-.75.75h-13.5a.75.75 0 01-.75-.75v-.75z" clip-rule="evenodd"/></svg>';
      }

      const nameEl = document.createElement('div');
      nameEl.className = 'hd-artist-name';
      nameEl.textContent = artistObj.name;
      nameEl.setAttribute('data-tooltip', artistObj.name);

      const subEl = document.createElement('div');
      subEl.className = 'hd-artist-sub';
      if (artistObj.fans && Number(artistObj.fans) > 0 && typeof formatCount === 'function') {
        subEl.textContent = `${formatCount(artistObj.fans)} ${typeof t === 'function' ? t('listeners') : 'listeners'}`;
      } else {
        subEl.textContent = typeof t === 'function' ? t('Artist') : 'Artist';
      }

      card.appendChild(avatarWrap);
      card.appendChild(nameEl);
      card.appendChild(subEl);

      const openAction = () => openArtistProfile(artistObj.name);
      card.addEventListener('click', openAction);
      card.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          openAction();
        }
      });
      frag.appendChild(card);
    });
    shelf.appendChild(frag);
    if (typeof bindHorizontalWheel === 'function') bindHorizontalWheel(shelf);
  }

  function applyArtistDataToUI(artistData, cleanName, myArtistToken) {
    if (state.artistLoadToken !== myArtistToken) return;
    state.currentArtistData = artistData;
    if (artistData && artistData.avatar) {
      _cacheArtistAvatar(artistData.name || cleanName, artistData.avatar);
      _cacheArtistAvatar(cleanName, artistData.avatar);
    }
    applyArtistHeroMeta(artistData, cleanName, myArtistToken);
    const validAlbums = applyArtistAlbumsSection(artistData.albums, cleanName, myArtistToken);
    applyArtistTracksSection(artistData.tracks, validAlbums.length, cleanName, myArtistToken);
    if (Array.isArray(artistData.similarArtists)) {
      applyArtistSimilarSection(artistData.similarArtists, myArtistToken);
    }
  }

  var artistProfileLru = new Map();
  var ARTIST_LRU_MAX = 30;
  var ARTIST_FRESH_MS = 15 * 60 * 1000;
  var ARTIST_STALE_MS = 6 * 3600 * 1000;

  function normalizeArtistCacheKey(cleanName) {
    return 'artist_cache_v7_' + String(cleanName || '').trim().toLowerCase().replace(/\s+/g, ' ');
  }

  function getArtistProfileCached(cleanName) {
    const key = normalizeArtistCacheKey(cleanName);
    const mem = artistProfileLru.get(key);
    if (mem && mem.data) {
      const age = Date.now() - mem.ts;
      if (age <= ARTIST_STALE_MS) {
        artistProfileLru.delete(key);
        artistProfileLru.set(key, mem);
        const hasMonthly = Boolean(mem.data.monthlyListeners || Number(mem.data.monthlyListenersCount) > 0);
        return { data: mem.data, isFresh: hasMonthly && age <= ARTIST_FRESH_MS };
      }
      artistProfileLru.delete(key);
    }
    if (window.HomeCache && window.HomeCache.store) {
      const raw = window.HomeCache.store[key];
      if (raw && raw.ts && raw.data) {
        const age = Date.now() - raw.ts;
        if (age <= ARTIST_STALE_MS) {
          artistProfileLru.set(key, { ts: raw.ts, data: raw.data });
          if (artistProfileLru.size > ARTIST_LRU_MAX) {
            const oldest = artistProfileLru.keys().next().value;
            if (oldest !== undefined) artistProfileLru.delete(oldest);
          }
          const hasMonthly = Boolean(raw.data.monthlyListeners || Number(raw.data.monthlyListenersCount) > 0);
          return { data: raw.data, isFresh: hasMonthly && age <= ARTIST_FRESH_MS };
        }
      }
    }
    return null;
  }

  function setArtistProfileCached(cleanName, data) {
    if (!cleanName || !data) return;
    if (!(data.tracks?.length || data.albums?.length || data.banners?.length || data.avatar)) return;
    const key = normalizeArtistCacheKey(cleanName);
    const snapshot = Object.assign({}, data);
    artistProfileLru.delete(key);
    artistProfileLru.set(key, { ts: Date.now(), data: snapshot });
    if (artistProfileLru.size > ARTIST_LRU_MAX) {
      const oldest = artistProfileLru.keys().next().value;
      if (oldest !== undefined) artistProfileLru.delete(oldest);
    }
    if (window.HomeCache) {
      window.HomeCache.set(key, snapshot);
    }
  }

  async function openArtistProfile(artistName, hintTrack = null, options = null) {
    if (!artistName || !artistName.trim()) return;
    const cleanName = artistName.replace(/ - Topic|VEVO|Official|Records/gi, '').trim();
    if (!(options && options.forceRefresh) && isSameAsActiveArtistView(cleanName)) {
      return;
    }
    if (typeof prefetchArtistPlayCounts === 'function') prefetchArtistPlayCounts(cleanName);

    state.artistLoadToken = (state.artistLoadToken || 0) + 1;
    const myArtistToken = state.artistLoadToken;

    artistSearchQuery = '';
    artistSortMode = 'popular';
    state.currentArtist = cleanName;
    state.currentArtistRequestedName = cleanName;
    state.previousView = state.currentView;
    if (typeof window.switchView === 'function') window.switchView('artist');
    else if (typeof switchView === 'function') switchView('artist');
    const artistMainScrollEl = el.mainContent || document.getElementById('main-content') || document.querySelector('.main-content');
    if (artistMainScrollEl) artistMainScrollEl.scrollTop = 0;
    const artistViewScrollEl = el.viewArtist || document.getElementById('view-artist');
    if (artistViewScrollEl) artistViewScrollEl.scrollTop = 0;

    closeArtistCategory();

    const searchRowEl = document.getElementById('artist-search-row');
    const searchBoxEl = document.getElementById('artist-search-box');
    const searchInputEl = document.getElementById('artist-search-input');
    const searchToggleEl = document.getElementById('btn-toggle-artist-search');
    const clearSearchEl = document.getElementById('btn-clear-artist-search');
    if (searchRowEl) searchRowEl.classList.remove('open');
    if (searchBoxEl) searchBoxEl.classList.remove('open');
    if (searchToggleEl) searchToggleEl.classList.remove('is-search-open');
    if (searchInputEl) searchInputEl.value = '';
    if (clearSearchEl) clearSearchEl.classList.add('hidden');

    const sortMenuEl = document.getElementById('artist-sort-menu');
    const sortDdEl = document.getElementById('artist-sort-dropdown');
    if (sortDdEl) sortDdEl.classList.remove('open');
    if (sortMenuEl) {
      sortMenuEl.querySelectorAll('.m3-dropdown-option').forEach(o => {
        o.classList.toggle('selected', o.dataset.value === 'popular');
      });
    }

    const hero = document.getElementById('artist-hero');
    if (hero) {
      hero.style.removeProperty('--artist-accent-color');
      document.documentElement.style.removeProperty('--artist-accent-color');
      hero.style.setProperty('--artist-fg', '#ffffff');
      hero.style.setProperty('--artist-fg-bg', '#000000');
      resetArtistHeroBackdrop(hero);
    }

    const btnBioModal = document.getElementById('btn-artist-bio-modal');
    if (btnBioModal) btnBioModal.classList.add('hidden');

    if (el.artistProfileName) el.artistProfileName.textContent = cleanName;
    if (el.artistProfileBio) {
      el.artistProfileBio.textContent = '';
      el.artistProfileBio.classList.add('hidden');
      el.artistProfileBio.classList.remove('fade-end');
      el.artistProfileBio.onclick = null;
    }
    if (el.artistTracksCount) el.artistTracksCount.textContent = 'Searching...';
    const avatarWrap = document.getElementById('artist-avatar-wrap');
    if (avatarWrap) avatarWrap.classList.add('is-avatar-loading');
    const avatarFallback = document.getElementById('artist-avatar-fallback');
    if (avatarFallback) avatarFallback.style.display = 'flex';
    if (el.artistHeroImg) {
      el.artistHeroImg.onload = null;
      el.artistHeroImg.onerror = null;
      el.artistHeroImg.removeAttribute('src');
      el.artistHeroImg.style.opacity = '0';
      el.artistHeroImg.style.display = 'none';
    }
    state.currentArtistData = { name: cleanName, _requestedName: cleanName };
    bindArtistHeaderActions(cleanName, null);
    ensureArtistSearchSortToolbar();
    syncArtistOverflowFades(document.getElementById('view-artist'));

    if (el.artistFansLine) {
      el.artistFansLine.textContent = '';
      el.artistFansLine.style.display = 'none';
    }
    if (el.artistVerifiedBadge) el.artistVerifiedBadge.classList.add('hidden');

    const hdrPopular = document.getElementById('artist-hdr-popular');
    const btnMorePopular = document.getElementById('btn-more-popular');
    const hdrAlbums = document.getElementById('artist-hdr-albums');
    const btnMoreAlbums = document.getElementById('btn-more-albums');
    const hdrAllTracks = document.getElementById('artist-hdr-all-tracks');
    const btnMoreAllTracks = document.getElementById('btn-more-all-tracks');

    const onOpenPopular = () => openArtistCategory('popular', state.currentArtistData);
    const onOpenAlbums = () => openArtistCategory('albums', state.currentArtistData);
    const onOpenAllTracks = () => openArtistCategory('all-tracks', state.currentArtistData);

    if (hdrPopular) {
      hdrPopular.onclick = (e) => {
        if (e && e.target && e.target.closest('#artist-tracks-toolbar, .artist-tracks-toolbar, .m3-dropdown, button')) return;
        onOpenPopular();
      };
    }
    if (btnMorePopular) btnMorePopular.onclick = (e) => { e.stopPropagation(); onOpenPopular(); };

    if (hdrAlbums) hdrAlbums.onclick = onOpenAlbums;
    if (btnMoreAlbums) btnMoreAlbums.onclick = (e) => { e.stopPropagation(); onOpenAlbums(); };

    if (hdrAllTracks) hdrAllTracks.onclick = onOpenAllTracks;
    if (btnMoreAllTracks) btnMoreAllTracks.onclick = (e) => { e.stopPropagation(); onOpenAllTracks(); };

    const btnBackCat = document.getElementById('btn-back-artist-cat');
    if (btnBackCat) {
      btnBackCat.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        closeArtistCategory();
      };
    }

    const popularList = document.getElementById('artist-popular-tracks-list');
    const albumsShelf = document.getElementById('artist-albums-shelf');
    const allTracksList = document.getElementById('artist-all-tracks-list');

    const normTargetArtist = cleanName.toLowerCase();
    const findArtistHintTrack = (list) => (Array.isArray(list) ? list : []).find(tr => tr && tr.title && tr.artist && tr.artist.toLowerCase().includes(normTargetArtist));
    let resolvedHint = (hintTrack && hintTrack.title) || '';
    if (!resolvedHint) {
      const matched = (state.currentTrack && state.currentTrack.artist && state.currentTrack.artist.toLowerCase().includes(normTargetArtist) ? state.currentTrack : null)
        || findArtistHintTrack(state.searchResults)
        || findArtistHintTrack(state.history)
        || findArtistHintTrack(state.favorites);
      if (matched && matched.title) resolvedHint = matched.title;
    }

     
    if (hero) {
      hero._lastBannerSig = '';
      hero.querySelectorAll('.artist-banner-carousel, .artist-banner-controls, .artist-banner-dots, .artist-banner-nav').forEach(n => n.remove());
    }
    if (state._artistAbortCtrl) {
      try { state._artistAbortCtrl.abort(); } catch (_) {}
    }
    const artistAbortCtrl = new AbortController();
    state._artistAbortCtrl = artistAbortCtrl;

    const similarShelf = document.getElementById('artist-similar-shelf');
    const secSimilar = document.getElementById('artist-section-similar');
    const forceRefresh = Boolean(options && options.forceRefresh);
    const cachedHit = !forceRefresh ? getArtistProfileCached(cleanName) : null;
    const cachedArtist = cachedHit ? cachedHit.data : null;
    const isFreshCache = Boolean(cachedHit && cachedHit.isFresh);
    let hasRenderedFromCache = false;

    if (cachedArtist && (cachedArtist.tracks?.length || cachedArtist.albums?.length)) {
      hasRenderedFromCache = true;
      if (hero) hero.classList.remove('is-loading');
      applyArtistDataToUI(cachedArtist, cleanName, myArtistToken);
      if (!Array.isArray(cachedArtist.similarArtists) || cachedArtist.similarArtists.length === 0) {
        if (secSimilar) {
          secSimilar.classList.remove('hidden');
          secSimilar.style.removeProperty('display');
        }
        if (similarShelf && typeof window.renderArtistShelfSkeleton === 'function') {
          window.renderArtistShelfSkeleton(similarShelf, 5);
        }
      }
    } else {
      if (hero) hero.classList.add('is-loading');

      const knownMetaCache = safeJson('riff_artist_meta_cache', {});
      const knownMeta = knownMetaCache[normTargetArtist] || null;
      const knownAvatar = (knownMeta && knownMeta.avatar)
        || (typeof _getCachedArtistAvatarSync === 'function' ? (_getCachedArtistAvatarSync(cleanName, hintTrack) || '') : '')
        || (hintTrack && ((typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(hintTrack) : '') || hintTrack.thumbnail || hintTrack.cover))
        || '';
      if (knownAvatar || (knownMeta && knownMeta.fans)) {
        applyArtistHeroMeta({
          name: cleanName,
          avatar: knownAvatar,
          banner: knownAvatar,
          banners: knownAvatar ? [knownAvatar] : [],
          fans: (knownMeta && knownMeta.fans) || 0,
          bio: ''
        }, cleanName, myArtistToken);
      }

      const secPop = document.getElementById('artist-section-popular');
      if (secPop) {
        secPop.classList.remove('hidden');
        secPop.style.removeProperty('display');
      }
      if (popularList && typeof window.renderTrackListSkeleton === 'function') {
        window.renderTrackListSkeleton(popularList, 5);
      } else if (popularList) {
        renderM3SearchLoader(popularList, 64);
      }

      const secAlb = document.getElementById('artist-section-albums');
      if (secAlb) {
        secAlb.classList.remove('hidden');
        secAlb.style.removeProperty('display');
      }
      if (albumsShelf && typeof window.renderAlbumShelfSkeleton === 'function') {
        window.renderAlbumShelfSkeleton(albumsShelf, 4);
      } else if (albumsShelf) {
        renderM3Loader(albumsShelf);
      }

      const secAll = document.getElementById('artist-section-all-tracks');
      if (secAll) {
        secAll.classList.remove('hidden');
        secAll.style.removeProperty('display');
      }
      if (allTracksList && typeof window.renderTrackListSkeleton === 'function') {
        window.renderTrackListSkeleton(allTracksList, 5);
      } else if (allTracksList) {
        renderM3SearchLoader(allTracksList, 64);
      }

      if (secSimilar) {
        secSimilar.classList.remove('hidden');
        secSimilar.style.removeProperty('display');
      }
      if (similarShelf && typeof window.renderArtistShelfSkeleton === 'function') {
        window.renderArtistShelfSkeleton(similarShelf, 5);
      }
    }

    const baseUrl = `http://127.0.0.1:${state.serverPort}`;
    const qName = encodeURIComponent(cleanName);
    const qHint = encodeURIComponent(resolvedHint);
    const merged = cachedArtist
      ? Object.assign({}, cachedArtist)
      : { name: cleanName, avatar: '', banner: '', banners: [], bio: '', fans: 0, tracks: [], albums: [], similarArtists: [] };
    state.currentArtistData = merged;

    let canonicalTracksSettled = false;
    let fastAlbumsRendered = hasRenderedFromCache && Array.isArray(merged.albums) && merged.albums.length > 0;

    const fetchJsonWithTimeout = (url, timeoutMs) => {
      const ctrl = new AbortController();
      const onParentAbort = () => ctrl.abort();
      artistAbortCtrl.signal.addEventListener('abort', onParentAbort, { once: true });
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      return fetch(url, { signal: ctrl.signal })
        .then(r => r.json())
        .finally(() => {
          clearTimeout(timer);
          artistAbortCtrl.signal.removeEventListener('abort', onParentAbort);
        });
    };

    if (hasRenderedFromCache && isFreshCache) {
      if (!Array.isArray(merged.similarArtists) || merged.similarArtists.length === 0) {
        fetchJsonWithTimeout(`${baseUrl}/api/artist/similar?name=${qName}`, 4500).then((data) => {
          if (state.artistLoadToken !== myArtistToken || !data || !data.success) return;
          const simList = Array.isArray(data.artists) ? data.artists : [];
          merged.similarArtists = simList;
          state.currentArtistData = merged;
          applyArtistSimilarSection(simList, myArtistToken);
          setArtistProfileCached(cleanName, merged);
        }).catch(() => {
          if (state.artistLoadToken === myArtistToken) applyArtistSimilarSection([], myArtistToken);
        });
      }
      return;
    }

    const pMeta = fetchJsonWithTimeout(`${baseUrl}/api/artist/meta?name=${qName}`, 3800).then((data) => {
      if (state.artistLoadToken !== myArtistToken || !data || !data.success || !data.meta) return null;
      const m = data.meta;
      if (!canonicalTracksSettled) {
        if (m.name) merged.name = m.name;
        if (m.avatar && !merged.avatar) merged.avatar = m.avatar;
        if (m.banner && !merged.banner) merged.banner = m.banner;
        if (Array.isArray(m.banners) && m.banners.length > 0 && (!Array.isArray(merged.banners) || merged.banners.length === 0)) {
          merged.banners = m.banners;
        }
        if (m.bio && !merged.bio) merged.bio = m.bio;
        if (m.fans && !merged.fans) {
          merged.fans = m.fans;
          merged.nb_fan = m.fans;
        }
        if (m.monthlyListeners && !merged.monthlyListeners) merged.monthlyListeners = m.monthlyListeners;
        if (Number(m.monthlyListenersCount) > 0 && !(Number(merged.monthlyListenersCount) > 0)) {
          merged.monthlyListenersCount = Math.round(Number(m.monthlyListenersCount));
        }
        if (typeof m.isVerified === 'boolean' && typeof merged.isVerified !== 'boolean') merged.isVerified = m.isVerified;
        state.currentArtistData = merged;
        applyArtistHeroMeta(merged, cleanName, myArtistToken);
      }
      return m;
    });

    const pAlbums = fetchJsonWithTimeout(`${baseUrl}/api/artist/albums?name=${qName}`, 4800).then((data) => {
      if (state.artistLoadToken !== myArtistToken || !data || !data.success) return null;
      const fastList = Array.isArray(data.albums) ? data.albums : [];
      if (!canonicalTracksSettled && fastList.length > 0) {
        merged.albums = fastList;
        state.currentArtistData = merged;
        const rendered = applyArtistAlbumsSection(fastList, cleanName, myArtistToken);
        if (rendered.length > 0) fastAlbumsRendered = true;
      }
      return fastList;
    });

    const pSimilar = fetchJsonWithTimeout(`${baseUrl}/api/artist/similar?name=${qName}`, 4800).then((data) => {
      if (state.artistLoadToken !== myArtistToken || !data || !data.success) return null;
      const simList = Array.isArray(data.artists) ? data.artists : [];
      merged.similarArtists = simList;
      state.currentArtistData = merged;
      applyArtistSimilarSection(simList, myArtistToken);
      return simList;
    });

    const pTracks = fetchJsonWithTimeout(`${baseUrl}/api/artist/tracks?name=${qName}&hintTrack=${qHint}`, 6500).then((data) => {
      if (state.artistLoadToken !== myArtistToken || !data || !data.success || !data.artist) return null;
      canonicalTracksSettled = true;
      const full = data.artist;
      merged.name = full.name || merged.name || cleanName;
      merged.avatar = full.avatar || merged.avatar || '';
      merged.banner = full.banner || merged.banner || '';
      if (Array.isArray(full.banners) && full.banners.length > 0) {
        merged.banners = full.banners;
      }
      if (full.bio) merged.bio = full.bio;
      if (full.fans || full.nb_fan) {
        merged.fans = full.fans || full.nb_fan;
        merged.nb_fan = merged.fans;
      }
      if (full.monthlyListeners) merged.monthlyListeners = full.monthlyListeners;
      if (Number(full.monthlyListenersCount) > 0) {
        merged.monthlyListenersCount = Math.round(Number(full.monthlyListenersCount));
      }
      if (typeof full.isVerified === 'boolean') merged.isVerified = full.isVerified;
      merged.tracks = Array.isArray(full.tracks) ? full.tracks : (Array.isArray(data.tracks) ? data.tracks : []);
      if (Array.isArray(full.albums) && full.albums.length > 0) {
        merged.albums = full.albums;
      }
      state.currentArtistData = merged;

      if (hero) hero.classList.remove('is-loading');
      applyArtistHeroMeta(merged, cleanName, myArtistToken);
      const validAlbums = applyArtistAlbumsSection(merged.albums, cleanName, myArtistToken);
      applyArtistTracksSection(merged.tracks, validAlbums.length, cleanName, myArtistToken);
      setArtistProfileCached(cleanName, merged);

      if (currentArtistCatType) {
        openArtistCategory(currentArtistCatType, merged);
      }
      return full;
    });

    const settled = await Promise.allSettled([pMeta, pAlbums, pSimilar, pTracks]);
    if (state.artistLoadToken !== myArtistToken) return;

    if (hero) hero.classList.remove('is-loading');

    const tracksOk = settled[3].status === 'fulfilled' && Boolean(settled[3].value);
    const albumsOk = settled[1].status === 'fulfilled' && Array.isArray(settled[1].value) && settled[1].value.length > 0;
    const similarOk = settled[2].status === 'fulfilled' && Array.isArray(settled[2].value) && settled[2].value.length > 0;

    if (!merged.banner && !merged.avatar && !(Array.isArray(merged.banners) && merged.banners.length > 0) && !(Array.isArray(merged.tracks) && merged.tracks.length > 0)) {
      if (avatarWrap) avatarWrap.classList.remove('is-avatar-loading');
    }

    if (!similarOk && (!Array.isArray(merged.similarArtists) || merged.similarArtists.length === 0)) {
      applyArtistSimilarSection([], myArtistToken);
    }

    if (!tracksOk && !albumsOk && !fastAlbumsRendered && !hasRenderedFromCache) {
      if (avatarWrap) avatarWrap.classList.remove('is-avatar-loading');
      if (el.artistHeroImg && !merged.banner && !merged.avatar) {
        el.artistHeroImg.onload = null;
        el.artistHeroImg.onerror = null;
        el.artistHeroImg.removeAttribute('src');
        el.artistHeroImg.style.opacity = '0';
        el.artistHeroImg.style.display = 'none';
      }
      if (hero && !merged.banner && !merged.avatar) {
        resetArtistHeroBackdrop(hero);
        hero.style.setProperty('--artist-accent-color', 'var(--md-sys-color-primary-container)');
      }
      if (popularList) {
        popularList.innerHTML = `<div class="m3-search-error-box" style="margin: 12px 0;"><div class="m3-search-error-title">${escapeHtml(t('No official releases found for this artist'))}</div></div>`;
      }
      const secAlb = document.getElementById('artist-section-albums');
      if (secAlb) {
        secAlb.classList.add('hidden');
        secAlb.style.setProperty('display', 'none', 'important');
      }
      if (albumsShelf) albumsShelf.innerHTML = '';
      const secAll = document.getElementById('artist-section-all-tracks');
      if (secAll) {
        secAll.classList.add('hidden');
        secAll.style.setProperty('display', 'none', 'important');
      }
      if (allTracksList) allTracksList.innerHTML = '';
      return;
    }

    if (!tracksOk && !hasRenderedFromCache) {
      if (!fastAlbumsRendered) {
        applyArtistAlbumsSection(merged.albums || [], cleanName, myArtistToken);
      }
      applyArtistTracksSection(merged.tracks || [], (merged.albums || []).length, cleanName, myArtistToken);
    }

    setArtistProfileCached(cleanName, merged);
  }

  var btnArtistBioMore = document.getElementById('btn-artist-bio-modal') || document.getElementById('btn-artist-bio-more');
  var artistBioModal = document.getElementById('artist-bio-modal');
  var btnCloseArtistBio = document.getElementById('btn-close-artist-bio');
  if (btnArtistBioMore) {
    btnArtistBioMore.addEventListener('click', () => {
      const modalTitle = document.getElementById('artist-bio-modal-title');
      const modalBody = document.getElementById('artist-bio-modal-body');
      if (modalTitle) modalTitle.textContent = state.currentArtistData?.name || el.artistProfileName?.textContent || 'Artist';
      if (modalBody) modalBody.textContent = (el.artistProfileBio ? el.artistProfileBio.textContent : '');
      if (artistBioModal) openModal(artistBioModal);
    });
  }
  if (btnCloseArtistBio) {
    btnCloseArtistBio.addEventListener('click', () => {
      if (artistBioModal) closeModal(artistBioModal);
    });
  }
  if (artistBioModal) {
    artistBioModal.addEventListener('click', (e) => {
      if (e.target === artistBioModal) closeModal(artistBioModal);
    });
  }

  if (el.btnBackArtist) {
    el.btnBackArtist.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const catDetail = document.getElementById('artist-category-detail');
      if (catDetail && !catDetail.classList.contains('hidden')) {
        closeArtistCategory();
        return;
      }
      const target = (state.previousView && state.previousView !== 'artist') ? state.previousView : 'discover';
      switchView(target);
    };
  }

  if (el.btnBackAlbum) {
    el.btnBackAlbum.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const target = (state.previousView && state.previousView !== 'album') ? state.previousView : 'discover';
      switchView(target);
    };
  }

  if (el.playbarArtist) {
    el.playbarArtist.addEventListener('click', (e) => {
      if (e.target && e.target.closest('.artist-link-part, [data-artist]')) return;
      e.stopPropagation();
      if (state.currentTrack && state.currentTrack.platform !== 'local') {
        if (isSameAsActiveArtistView(state.currentTrack.artist)) return;
        openArtistProfile(state.currentTrack.artist);
      }
    });
  }

  if (el.rightPanelArtist) {
    el.rightPanelArtist.addEventListener('click', (e) => {
      if (e.target && e.target.closest('.artist-link-part, [data-artist]')) return;
      e.stopPropagation();
      if (state.currentTrack && state.currentTrack.platform !== 'local') {
        if (isSameAsActiveArtistView(state.currentTrack.artist)) return;
        openArtistProfile(state.currentTrack.artist);
      }
    });
  }


  function ensureTopMomentIconSettingsDOM() {
    if (document.getElementById('setting-top-moment-icon')) return;
    const refItem = document.getElementById('setting-track-row-height') || document.getElementById('setting-interface-font');
    if (!refItem || !refItem.parentNode) return;

    const curIcon = localStorage.getItem('riff_top_moment_icon') || 'heart';
    const item = document.createElement('div');
    item.className = 'setting-item';
    item.id = 'setting-top-moment-icon';
    item.innerHTML = `
      <div class="setting-item-top">
        <span class="setting-name" data-i18n>Top moment icon</span>
      </div>
      <div class="theme-mode-selector" id="top-moment-icon-selector" style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap;">
        <button class="theme-mode-btn ${curIcon === 'heart' ? 'active' : ''}" data-icon="heart" type="button" style="border-radius:20px !important;">Heart</button>
        <button class="theme-mode-btn ${curIcon === 'minecraft' ? 'active' : ''}" data-icon="minecraft" type="button" style="border-radius:20px !important;">Minecraft</button>
        <button class="theme-mode-btn ${curIcon === 'honey' ? 'active' : ''}" data-icon="honey" type="button" style="border-radius:20px !important;">Honey</button>
        <button class="theme-mode-btn ${curIcon === 'star' ? 'active' : ''}" data-icon="star" type="button" style="border-radius:20px !important;">Star</button>
        <button class="theme-mode-btn ${curIcon === 'fire' ? 'active' : ''}" data-icon="fire" type="button" style="border-radius:20px !important;">Fire</button>
      </div>
    `;

    refItem.parentNode.insertBefore(item, refItem.nextSibling);

    const selector = item.querySelector('#top-moment-icon-selector');
    if (selector) {
      selector.querySelectorAll('.theme-mode-btn').forEach(btn => {
        btn.onclick = () => {
          const icon = btn.dataset.icon || 'heart';
          localStorage.setItem('riff_top_moment_icon', icon);
          selector.querySelectorAll('.theme-mode-btn').forEach(b => b.classList.toggle('active', b === btn));
          updateTopMomentPin();
          if (typeof syncAllThemeToggleIndicators === 'function') requestAnimationFrame(syncAllThemeToggleIndicators);
        };
      });
    }
  }
  ensureTopMomentIconSettingsDOM();

  var RIFF_FLAME_SVG = `<svg width="20" height="20" viewBox="0 0 578 555" fill="currentColor"><path d="M332.338 31.9017C334.813 39.2389 337.301 46.5688 339.804 53.8913C346.65 74.7 370.849 90.8234 396.492 87.0252C397.785 86.8495 399.062 86.6326 400.348 86.3669C407.957 85.0247 415.561 83.6672 423.159 82.2944C446.596 79.1556 458.061 105.307 448.77 115.743C445.608 122.77 442.461 129.801 439.329 136.837C425.596 169.679 439.612 213.232 473.471 232.344C479.933 236.517 486.403 240.676 492.88 244.821C493.981 246.285 493.745 247.328 493.407 248.135C493.042 248.937 492.491 249.732 491.79 250.256C491.097 250.786 490.251 250.806 489.832 250.206C489.368 249.625 489.511 248.678 489.049 248.256C481.978 251.246 474.914 254.251 467.857 257.27C427.262 275.506 403.732 326.149 417.443 370.677C419.338 378.109 421.248 385.536 423.174 392.958C418.802 386.635 425.155 374.669 436.447 376.689C429.244 374.079 422.036 371.485 414.823 368.906C368.003 352.219 310.867 374.802 288.051 419.957C284.394 426.685 280.751 433.42 277.123 440.163C282.498 427.757 301.968 426.996 308.336 439.757C308.336 439.757 308.336 439.757 308.336 439.757C304.83 432.951 301.309 426.153 297.775 419.362C275.052 373.492 217.164 349.9 169.104 366.585C161.85 369.032 154.599 371.495 147.354 373.973C160.424 370.504 170.82 384.361 165.902 394.368C167.959 386.988 170 379.603 172.026 372.213C186.877 325.566 162.701 271.68 119.642 251.779C112.648 248.638 105.647 245.511 98.6387 242.398C99.2388 243.192 100.509 244.921 100.85 246.556C101.243 248.208 100.902 249.457 100.357 250.256C99.8042 251.06 99.0443 251.698 98.0336 252.245C97.0607 252.787 95.7172 252.948 95.6208 252.256C102.161 248.234 108.693 244.197 115.219 240.147C152.971 219.557 169.652 171.256 154.784 133.816C151.783 126.738 148.768 119.664 145.737 112.596C139.892 109.4 143.532 93.2263 157.822 93.8212C165.379 95.3252 172.941 96.8139 180.508 98.2873C212.832 106.511 246.635 87.7132 257.002 60.1443C259.628 52.8848 262.239 45.618 264.836 38.3439C265.907 34.755 267.541 31.3478 269.8 28.2566C281.165 10.8288 315.802 7.71853 332.338 31.9017C324.701 4.06166 282.506 -11.8981 253.405 10.8113C248.12 14.7998 243.498 19.8304 239.828 25.4595C235.412 31.7968 231.011 38.1413 226.624 44.4932C218.162 55.1648 203.715 56.3531 195.686 50.8503C188.669 47.6576 181.647 44.4803 174.621 41.3182C123.684 17.2019 54.695 73.6585 73.5607 135.689C75.1959 143.204 76.8463 150.714 78.512 158.219C77.37 161.133 74.0651 161.082 73.5772 159.321C66.491 162.283 59.4122 165.259 52.3408 168.25C-14.0469 195.146 -19.7011 303.849 49.3229 338.12C55.9259 342.02 62.5362 345.905 69.1539 349.776C64.3356 348.704 60.1451 343.068 61.2695 336.775C58.6296 343.969 56.005 351.167 53.3956 358.37C23.7661 433.604 106.793 520.091 185.089 491.911C192.427 489.723 199.761 487.52 207.089 485.301C199.383 488.26 189.745 484.654 185.852 477.024C189.329 483.845 192.821 490.658 196.328 497.463C196.328 497.463 196.328 497.463 196.328 497.463C231.344 573.82 353.53 573.059 387.554 497.057C390.937 490.188 394.307 483.312 397.662 476.429C393.676 483.344 384.79 485.94 378.324 482.979C385.694 485.067 393.069 487.139 400.45 489.195C476.968 515.926 555.951 431.33 526.869 359.78C524.128 352.619 521.372 345.462 518.601 338.311C518.586 342.485 515.041 344.878 512.687 344.286C519.242 340.292 525.789 336.284 532.329 332.262C596.434 299.449 589.257 199.138 528.498 175.685C521.364 172.817 514.222 169.963 507.073 167.124C502.691 167.407 496.722 162.71 496.715 155.198C498.249 147.651 499.769 140.099 501.273 132.542C516.692 77.7514 455.527 31.2727 413.737 52.845C406.753 56.1383 399.773 59.4468 392.798 62.7706C392.128 63.1309 391.451 63.4673 390.753 63.7835C377.264 70.2884 357.02 66.2197 345.909 50.7461C341.4 44.4573 336.876 38.1758 332.338 31.9017ZM332.338 31.9017" fill="currentColor"/></svg>`;
  var DEFAULT_HOME_SVG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M4,19V10Q4,9.52 4.21,9.1Q4.43,8.67 4.8,8.4l6-4.5Q11.33,3.5 12,3.5t1.2,0.4l6,4.5q0.38,0.28 0.59,0.7Q20,9.52 20,10v9q0,0.82-0.59,1.41T18,21H15q-0.42,0-0.71-0.29Q14,20.43 14,20V15q0-0.43-0.29-0.71T13,14H11q-0.42,0-0.71,0.29T10,15v5q0,0.43-0.29,0.71T9,21H6q-0.82,0-1.41-0.59T4,19Z"/></svg>`;


  function onTrackArtUpdated(track) {
    if (!track) return;

    const currentCover = getTrackThumbUrl(track);
    if (currentCover) coverAnalysisCache.delete(currentCover);
    if (track.thumbnail) coverAnalysisCache.delete(track.thumbnail);
    const art = getTrackArt(track);
    if (art.cover) coverAnalysisCache.delete(art.cover);

    if (track.id) {
      const cleanId = String(track.id).replace(/[^a-zA-Z0-9_-]/g, '_');
      if (typeof analysisCache !== 'undefined' && analysisCache.delete) {
        analysisCache.delete(cleanId);
      }
    }

    if (state.currentTrack && isSameTrack(state.currentTrack, track)) {
      const thumb = getTrackThumbUrl(state.currentTrack);
      if (thumb) {
        if (el.playbarArtwork) {
          el.playbarArtwork.src = thumb;
          if (typeof m3cSetImage === 'function') m3cSetImage(thumb);
          el.playbarArtwork.style.display = 'block';
        }
        if (el.artworkFallback) el.artworkFallback.style.display = 'none';
        if (el.rightPanelCover) {
          el.rightPanelCover.src = thumb;
          el.rightPanelCover.style.display = 'block';
        }
        if (el.rightPanelFallback) el.rightPanelFallback.style.display = 'none';
      }
      updateRightPanelBanner(thumb);
      updateMediaSession();
      updateThemeFromState();
    }

    const canonical = getTrackCanonicalId(track);
    document.querySelectorAll('.track-row').forEach(row => {
      if (row.dataset && row.dataset.canonicalId === canonical) {
        const wrap = row.querySelector('.track-row-thumb-wrap');
        const img = row.querySelector('.track-row-thumb');
        const newThumb = getTrackThumbUrl(track);
        if (img) {
          if (newThumb) {
            img.src = newThumb;
            img.style.display = '';
          } else {
            img.style.display = 'none';
          }
        } else if (wrap && newThumb) {
          const newImg = document.createElement('img');
          newImg.className = 'track-row-thumb';
          newImg.loading = 'lazy';
          newImg.decoding = 'async';
          newImg.src = newThumb;
          newImg.alt = '';
          newImg.onerror = () => { newImg.style.display = 'none'; };
          wrap.appendChild(newImg);
        }
      }
    });
  }

  function renderTrackArtModal() {
    if (!trackArtCurrentTrack) return;
    const t = trackArtCurrentTrack;
    const titleEl = document.getElementById('track-art-modal-title');
    if (titleEl) titleEl.textContent = `Art: ${t.title || 'Untitled'}`;

    const art = getTrackArt(t);

    const coverImg = document.getElementById('track-art-cover-img');
    const coverPh = document.getElementById('track-art-cover-placeholder');
    const coverStatus = document.getElementById('track-art-cover-status');
    const activeCover = art.cover || t.thumbnail || '';
    if (activeCover) {
      if (coverImg) {
        coverImg.src = activeCover;
        coverImg.style.display = 'block';
      }
      if (coverPh) coverPh.style.display = 'none';
    } else {
      if (coverImg) coverImg.style.display = 'none';
      if (coverPh) coverPh.style.display = 'block';
    }
    if (coverStatus) coverStatus.textContent = art.cover ? 'Custom cover' : 'Default art';

    const bannerImg = document.getElementById('track-art-banner-img');
    const bannerVid = document.getElementById('track-art-banner-vid');
    const bannerPh = document.getElementById('track-art-banner-placeholder');
    const bannerStatus = document.getElementById('track-art-banner-status');
    const activeBanner = art.banner || localStorage.getItem('riff_banner_media') || activeCover;
    const isVideo = activeBanner && /\.(mp4|webm)($|\?)/i.test(activeBanner);

    if (activeBanner) {
      if (isVideo) {
        if (bannerImg) bannerImg.style.display = 'none';
        if (bannerVid) {
          bannerVid.src = activeBanner;
          bannerVid.style.display = 'block';
        }
      } else {
        if (bannerVid) bannerVid.style.display = 'none';
        if (bannerImg) {
          bannerImg.src = activeBanner;
          bannerImg.style.display = 'block';
        }
      }
      if (bannerPh) bannerPh.style.display = 'none';
    } else {
      if (bannerImg) bannerImg.style.display = 'none';
      if (bannerVid) bannerVid.style.display = 'none';
      if (bannerPh) bannerPh.style.display = 'block';
    }
    if (bannerStatus) bannerStatus.textContent = art.banner ? 'Custom banner' : (localStorage.getItem('riff_banner_media') ? 'Global banner' : 'Default art');

    const btnCustomFx = document.getElementById('btn-track-banner-custom-fx');
    const fxControls = document.getElementById('track-banner-fx-controls');
    const sliderBlur = document.getElementById('slider-track-banner-blur');
    const sliderOpacity = document.getElementById('slider-track-banner-opacity');
    const sliderFade = document.getElementById('slider-track-banner-fade');
    const valBlur = document.getElementById('val-track-banner-blur');
    const valOpacity = document.getElementById('val-track-banner-opacity');
    const valFade = document.getElementById('val-track-banner-fade');

    const isFxOn = !!(art.bannerCustomFx || (art.bannerFx && art.bannerFx.enabled));
    if (btnCustomFx) btnCustomFx.classList.toggle('active', isFxOn);
    if (fxControls) fxControls.style.display = isFxOn ? 'flex' : 'none';

    const curBlur = art.bannerBlur !== undefined ? art.bannerBlur : (art.bannerFx && art.bannerFx.blur !== undefined ? art.bannerFx.blur : 3);
    const curOpacity = art.bannerOpacity !== undefined ? art.bannerOpacity : (art.bannerFx && art.bannerFx.opacity !== undefined ? art.bannerFx.opacity : 100);
    const curFade = art.bannerFade !== undefined ? art.bannerFade : (art.bannerFx && art.bannerFx.fade !== undefined ? art.bannerFx.fade : 100);

    if (sliderBlur) {
      sliderBlur.value = curBlur;
      if (valBlur) valBlur.textContent = `${curBlur}px`;
      if (typeof updateRangeProg === 'function') updateRangeProg(sliderBlur);
    }
    if (sliderOpacity) {
      sliderOpacity.value = curOpacity;
      if (valOpacity) valOpacity.textContent = `${curOpacity}%`;
      if (typeof updateRangeProg === 'function') updateRangeProg(sliderOpacity);
    }
    if (sliderFade) {
      sliderFade.value = curFade;
      if (valFade) valFade.textContent = `${curFade}%`;
      if (typeof updateRangeProg === 'function') updateRangeProg(sliderFade);
    }

    if (btnCustomFx) {
      btnCustomFx.onclick = () => {
        const next = !btnCustomFx.classList.contains('active');
        btnCustomFx.classList.toggle('active', next);
        if (fxControls) fxControls.style.display = next ? 'flex' : 'none';
        const b = sliderBlur ? parseInt(sliderBlur.value, 10) : curBlur;
        const o = sliderOpacity ? parseInt(sliderOpacity.value, 10) : curOpacity;
        const f = sliderFade ? parseInt(sliderFade.value, 10) : curFade;
        setTrackArt(t, {
          bannerCustomFx: next,
          bannerBlur: b,
          bannerOpacity: o,
          bannerFade: f,
          bannerFx: { enabled: next, blur: b, opacity: o, fade: f }
        });
        onTrackArtUpdated(t);
      };
    }

    if (sliderBlur) {
      sliderBlur.oninput = (e) => {
        const v = parseInt(e.target.value, 10);
        if (valBlur) valBlur.textContent = `${v}px`;
        if (typeof updateRangeProg === 'function') updateRangeProg(e.target);
        const o = sliderOpacity ? parseInt(sliderOpacity.value, 10) : 100;
        const f = sliderFade ? parseInt(sliderFade.value, 10) : 100;
        const active = btnCustomFx ? btnCustomFx.classList.contains('active') : true;
        setTrackArt(t, {
          bannerCustomFx: active,
          bannerBlur: v,
          bannerOpacity: o,
          bannerFade: f,
          bannerFx: { enabled: active, blur: v, opacity: o, fade: f }
        });
        onTrackArtUpdated(t);
      };
    }

    if (sliderOpacity) {
      sliderOpacity.oninput = (e) => {
        const v = parseInt(e.target.value, 10);
        if (valOpacity) valOpacity.textContent = `${v}%`;
        if (typeof updateRangeProg === 'function') updateRangeProg(e.target);
        const b = sliderBlur ? parseInt(sliderBlur.value, 10) : 3;
        const f = sliderFade ? parseInt(sliderFade.value, 10) : 100;
        const active = btnCustomFx ? btnCustomFx.classList.contains('active') : true;
        setTrackArt(t, {
          bannerCustomFx: active,
          bannerBlur: b,
          bannerOpacity: v,
          bannerFade: f,
          bannerFx: { enabled: active, blur: b, opacity: v, fade: f }
        });
        onTrackArtUpdated(t);
      };
    }

    if (sliderFade) {
      sliderFade.oninput = (e) => {
        const v = parseInt(e.target.value, 10);
        if (valFade) valFade.textContent = `${v}%`;
        if (typeof updateRangeProg === 'function') updateRangeProg(e.target);
        const b = sliderBlur ? parseInt(sliderBlur.value, 10) : 3;
        const o = sliderOpacity ? parseInt(sliderOpacity.value, 10) : 100;
        const active = btnCustomFx ? btnCustomFx.classList.contains('active') : true;
        setTrackArt(t, {
          bannerCustomFx: active,
          bannerBlur: b,
          bannerOpacity: o,
          bannerFade: v,
          bannerFx: { enabled: active, blur: b, opacity: v, fade: v }
        });
        onTrackArtUpdated(t);
      };
    }
  }

  function openTrackArtModal(track, triggerEl = null) {
    if (!track) return;
    trackArtCurrentTrack = track;
    const modal = document.getElementById('track-art-modal');
    if (!modal) return;
    renderTrackArtModal();
    const card = modal.querySelector('.dialog-card') || modal;
    if (card) {
      card.classList.remove('liquid-surface', 'liquid-x', 'liquid-y', 'liquid-open', 'liquid-closing');
    }
    openModal(modal);
  }
  window.openTrackArtModal = openTrackArtModal;

  function closeTrackArtModal() {
    const modal = document.getElementById('track-art-modal');
    if (!modal) return;
    const card = modal.querySelector('.dialog-card') || modal;
    if (card) {
      card.classList.remove('liquid-surface', 'liquid-x', 'liquid-y', 'liquid-open', 'liquid-closing');
    }
    closeModal(modal);
  }

  var trackArtModal = document.getElementById('track-art-modal');
  var btnCloseTrackArtModal = document.getElementById('btn-close-track-art-modal');
  var btnChooseTrackCover = document.getElementById('btn-choose-track-cover');
  var btnResetTrackCover = document.getElementById('btn-reset-track-cover');
  var btnChooseTrackBanner = document.getElementById('btn-choose-track-banner');
  var btnResetTrackBanner = document.getElementById('btn-reset-track-banner');
  var btnRightPanelArt = document.getElementById('btn-right-panel-art');

  if (btnRightPanelArt) {
    btnRightPanelArt.addEventListener('click', () => {
      if (state.currentTrack) {
        openTrackArtModal(state.currentTrack, btnRightPanelArt);
      }
    });
  }

  if (btnCloseTrackArtModal) {
    btnCloseTrackArtModal.addEventListener('click', closeTrackArtModal);
  }

  if (trackArtModal) {
    trackArtModal.addEventListener('click', (e) => {
      if (e.target === trackArtModal) closeTrackArtModal();
    });
  }

  var isImageFile = (u) => /\.(png|jpe?g|webp|gif)($|\?)/i.test(u);
  var isMediaFile = (u) => /\.(png|jpe?g|webp|gif|mp4|webm)($|\?)/i.test(u);

  if (btnChooseTrackCover) {
    btnChooseTrackCover.addEventListener('click', async () => {
      if (!trackArtCurrentTrack) return;
      if (window.electronAPI && window.electronAPI.pickMedia) {
        const url = await window.electronAPI.pickMedia();
        if (url) {
          if (!isImageFile(url)) {
            showToast('Cover must be an image (PNG, JPG, WebP, GIF)');
            return;
          }
          setTrackArt(trackArtCurrentTrack, { cover: url });
          onTrackArtUpdated(trackArtCurrentTrack);
          renderTrackArtModal();
        }
      }
    });
  }

  if (btnResetTrackCover) {
    btnResetTrackCover.addEventListener('click', () => {
      if (!trackArtCurrentTrack) return;
      setTrackArt(trackArtCurrentTrack, { cover: undefined });
      onTrackArtUpdated(trackArtCurrentTrack);
      renderTrackArtModal();
    });
  }

  if (btnChooseTrackBanner) {
    btnChooseTrackBanner.addEventListener('click', async () => {
      if (!trackArtCurrentTrack) return;
      if (window.electronAPI && window.electronAPI.pickMedia) {
        const url = await window.electronAPI.pickMedia();
        if (url) {
          if (!isMediaFile(url)) {
            showToast('Banner must be image or video (PNG, JPG, WebP, GIF, MP4, WebM)');
            return;
          }
          setTrackArt(trackArtCurrentTrack, { banner: url });
          onTrackArtUpdated(trackArtCurrentTrack);
          renderTrackArtModal();
        }
      }
    });
  }

  if (btnResetTrackBanner) {
    btnResetTrackBanner.addEventListener('click', () => {
      if (!trackArtCurrentTrack) return;
      setTrackArt(trackArtCurrentTrack, { banner: undefined });
      onTrackArtUpdated(trackArtCurrentTrack);
      renderTrackArtModal();
    });
  }

  var DEFAULT_SIDEBAR_ORDER = ['discover', 'favorites', 'albums', 'local', 'history', 'queue'];

  var SIDEBAR_ITEM_DEFS = {
    discover: { name: 'Home', icon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M2.5192 7.82274C2 8.77128 2 9.91549 2 12.2039V13.725C2 17.6258 2 19.5763 3.17157 20.7881C4.34315 22 6.22876 22 10 22H14C17.7712 22 19.6569 22 20.8284 20.7881C22 19.5763 22 17.6258 22 13.725V12.2039C22 9.91549 22 8.77128 21.4808 7.82274C20.9616 6.87421 20.0131 6.28551 18.116 5.10812L16.116 3.86687C14.1106 2.62229 13.1079 2 12 2C10.8921 2 9.88939 2.62229 7.88403 3.86687L5.88403 5.10813C3.98695 6.28551 3.0384 6.87421 2.5192 7.82274ZM11.25 18C11.25 18.4142 11.5858 18.75 12 18.75C12.4142 18.75 12.75 18.4142 12.75 18V15C12.75 14.5858 12.4142 14.25 12 14.25C11.5858 14.25 11.25 14.5858 11.25 15V18Z" clip-rule="evenodd"/></svg>' },
    favorites: { name: 'Favorites', icon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M2 9.1371C2 14 6.01943 16.5914 8.96173 18.9109C10 19.7294 11 20.5 12 20.5C13 20.5 14 19.7294 15.0383 18.9109C17.9806 16.5914 22 14 22 9.1371C22 4.27416 16.4998 0.825464 12 5.50063C7.50016 0.825464 2 4.27416 2 9.1371Z"/></svg>' },
    albums: { name: 'Albums', icon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M4.92893 19.0711C8.83418 22.9763 15.1658 22.9763 19.0711 19.0711C22.9763 15.1658 22.9763 8.83418 19.0711 4.92893C15.1658 1.02369 8.83418 1.02369 4.92893 4.92893C1.02369 8.83418 1.02369 15.1658 4.92893 19.0711ZM17.1265 6.87348C16.8336 6.58058 16.3588 6.58058 16.0659 6.87348C15.773 7.16637 15.773 7.64124 16.0659 7.93414C18.3114 10.1797 18.3114 13.8203 16.0659 16.0659C15.773 16.3588 15.773 16.8336 16.0659 17.1265C16.3588 17.4194 16.8336 17.4194 17.1265 17.1265C19.9578 14.2952 19.9578 9.70478 17.1265 6.87348ZM9.34835 9.34835C10.8128 7.88388 13.1872 7.88388 14.6517 9.34835C16.1161 10.8128 16.1161 13.1872 14.6517 14.6517C13.1872 16.1161 10.8128 16.1161 9.34835 14.6517C7.88388 13.1872 7.88388 10.8128 9.34835 9.34835ZM10.409 10.409C11.2877 9.53033 12.7123 9.53033 13.591 10.409C14.4697 11.2877 14.4697 12.7123 13.591 13.591C12.7123 14.4697 11.2877 14.4697 10.409 13.591C9.53033 12.7123 9.53033 11.2877 10.409 10.409ZM7.93414 7.93414C8.22703 7.64124 8.22703 7.16637 7.93414 6.87348C7.64124 6.58058 7.16637 6.58058 6.87348 6.87348C4.04217 9.70478 4.04217 14.2952 6.87348 17.1265C7.16637 17.4194 7.64124 17.4194 7.93414 17.1265C8.22703 16.8336 8.22703 16.3588 7.93414 16.0659C5.68862 13.8203 5.68862 10.1797 7.93414 7.93414Z" clip-rule="evenodd"/></svg>' },
    local: { name: 'My files', icon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M2.06935 5.25839C2 5.62595 2 6.06722 2 6.94975V14C2 17.7712 2 19.6569 3.17157 20.8284C4.34315 22 6.22876 22 10 22H14C17.7712 22 19.6569 22 20.8284 20.8284C22 19.6569 22 17.7712 22 14V11.7979C22 9.16554 22 7.84935 21.2305 6.99383C21.1598 6.91514 21.0849 6.84024 21.0062 6.76946C20.1506 6 18.8345 6 16.2021 6H15.8284C14.6747 6 14.0979 6 13.5604 5.84678C13.2651 5.7626 12.9804 5.64471 12.7121 5.49543C12.2237 5.22367 11.8158 4.81578 11 4L10.4497 3.44975C10.1763 3.17633 10.0396 3.03961 9.89594 2.92051C9.27652 2.40704 8.51665 2.09229 7.71557 2.01738C7.52976 2 7.33642 2 6.94975 2C6.06722 2 5.62595 2 5.25839 2.06935C3.64031 2.37464 2.37464 3.64031 2.06935 5.25839ZM12.25 10C12.25 9.58579 12.5858 9.25 13 9.25H18C18.4142 9.25 18.75 9.58579 18.75 10C18.75 10.4142 18.4142 10.75 18 10.75H13C12.5858 10.75 12.25 10.4142 12.25 10Z" clip-rule="evenodd"/></svg>' },
    history: { name: 'History', icon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M5.07868 5.06897C8.87402 1.27899 15.0437 1.31929 18.8622 5.13784C22.6824 8.95803 22.7211 15.1313 18.9262 18.9263C15.1312 22.7212 8.95793 22.6825 5.13774 18.8623C2.87389 16.5984 1.93904 13.51 2.34047 10.5813C2.39672 10.1709 2.775 9.88383 3.18537 9.94008C3.59575 9.99633 3.88282 10.3746 3.82658 10.785C3.4866 13.2653 4.27782 15.8811 6.1984 17.8016C9.44288 21.0461 14.6664 21.0647 17.8655 17.8656C21.0646 14.6665 21.046 9.44298 17.8015 6.1985C14.5587 2.95568 9.33889 2.93545 6.13935 6.12963L6.88705 6.13339C7.30126 6.13547 7.63535 6.47294 7.63327 6.88715C7.63119 7.30136 7.29372 7.63545 6.87951 7.63337L4.33396 7.62058C3.92269 7.61851 3.58981 7.28562 3.58774 6.87436L3.57495 4.3288C3.57286 3.9146 3.90696 3.57713 4.32117 3.57505C4.73538 3.57296 5.07285 3.90706 5.07493 4.32127L5.07868 5.06897ZM11.9999 7.24998C12.4141 7.24998 12.7499 7.58577 12.7499 7.99998V11.6893L15.0302 13.9697C15.3231 14.2625 15.3231 14.7374 15.0302 15.0303C14.7373 15.3232 14.2624 15.3232 13.9696 15.0303L11.2499 12.3106V7.99998C11.2499 7.58577 11.5857 7.24998 11.9999 7.24998Z" clip-rule="evenodd"/></svg>' },
    queue: { name: 'Queue', icon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" fill-rule="evenodd" d="M15.75 6C15.75 6.41421 15.4142 6.75 15 6.75H3C2.58579 6.75 2.25 6.41421 2.25 6C2.25 5.58579 2.58579 5.25 3 5.25H15C15.4142 5.25 15.75 5.58579 15.75 6Z" clip-rule="evenodd"/><path fill="currentColor" fill-rule="evenodd" d="M13.75 10C13.75 10.4142 13.4142 10.75 13 10.75H3C2.58579 10.75 2.25 10.4142 2.25 10C2.25 9.58579 2.58579 9.25 3 9.25H13C13.4142 9.25 13.75 9.58579 13.75 10Z" clip-rule="evenodd"/><path fill="currentColor" fill-rule="evenodd" d="M9.75 14C9.75 14.4142 9.41421 14.75 9 14.75H3C2.58579 14.75 2.25 14.4142 2.25 14C2.25 13.5858 2.58579 13.25 3 13.25H9C9.41421 13.25 9.75 13.5858 9.75 14Z" clip-rule="evenodd"/><path fill="currentColor" fill-rule="evenodd" d="M8.75 18C8.75 18.4142 8.41421 18.75 8 18.75H3C2.58579 18.75 2.25 18.4142 2.25 18C2.25 17.5858 2.58579 17.25 3 17.25H8C8.41421 17.25 8.75 17.5858 8.75 18Z" clip-rule="evenodd"/><path fill="currentColor" d="M17 7.25C17.4142 7.25 17.75 7.58579 17.75 8C17.75 9.79493 19.2051 11.25 21 11.25C21.4142 11.25 21.75 11.5858 21.75 12C21.75 12.4142 21.4142 12.75 21 12.75C19.7428 12.75 18.5997 12.2616 17.75 11.4641V16.5C17.75 18.2949 16.2949 19.75 14.5 19.75C12.7051 19.75 11.25 18.2949 11.25 16.5C11.25 14.7051 12.7051 13.25 14.5 13.25C15.1443 13.25 15.7449 13.4375 16.25 13.7609V8C16.25 7.58579 16.5858 7.25 17 7.25Z"/></svg>' }
  };



function renderArtistView(artistName, hintTrack = null) {
  if (typeof openArtistProfile === 'function') {
    return openArtistProfile(artistName, hintTrack);
  }
}
window.renderArtistView = renderArtistView;
window.openArtistProfile = openArtistProfile;
window.toggleFollowArtist = toggleFollowArtist;
window.openAlbum = openAlbum;
window.updateRightPanelCredits = updateRightPanelCredits;
window.getTopMomentsMap = getTopMomentsMap;
window.getTopMoment = getTopMoment;
window.setTopMoment = setTopMoment;
window.renderTrackArtModal = renderTrackArtModal;
window.openTrackArtModal = openTrackArtModal;

