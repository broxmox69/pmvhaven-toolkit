// ==UserScript==
// @name         PMVHaven - Quick Song Blacklist
// @namespace    https://pmvhaven.com/
// @version      0.2.0
// @description  Adds a 3-dot button to video thumbnails so you can blacklist the video's song without opening the site settings.
// @match        https://pmvhaven.com/*
// @match        https://www.pmvhaven.com/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  // ---------------------------------------------------------------- config
  const API = '/api/user/content-filters';
  // Exactly the keys the settings page sends in its PUT request.
  const PREF_KEYS = [
    'blacklistedTags', 'blacklistedStars', 'blacklistedMusic', 'blacklistedUploaders',
    'hideRemixVideos', 'hideVoiceOverVideos', 'hideExtremeContent',
    'hidePromotionalContent', 'hideNoMusicVideos', 'hideGayContent', 'hideTransContent',
  ];
  const HIDE_CARD_AFTER_BLACKLIST = true; // hide only the card you clicked (no refresh needed)
  const TOAST_MS = 8000;
  const SONG_TITLE_PREFIX = 'Search for: ';
  const MUSIC_ICON_PATH = 'M9 18V5l12-2v13'; // the little music-note icon on the song chip
  const MAX_SONGS = 2; // videos with more songs get a greyed-out button
  // Card links carry ?from=<page>. These pages include the song(s) in the card HTML.
  const SUPPORTED_FROM = new Set(['home', 'user-profile', 'trending', 'popular']);

  // ---------------------------------------------------------------- styles
  const style = document.createElement('style');
  style.textContent = `
    a[data-pmvbl]{position:relative}
    .pmvbl-btn{position:absolute;right:8px;bottom:8px;z-index:40;width:28px;height:28px;display:flex;
      align-items:center;justify-content:center;padding:0;border-radius:9999px;
      border:1px solid rgba(255,255,255,.1);background:rgba(0,0,0,.8);color:#fff;cursor:pointer;
      opacity:.7;transition:opacity .15s,color .15s,border-color .15s}
    a[data-pmvbl]:hover .pmvbl-btn,.pmvbl-btn:hover{opacity:1}
    .pmvbl-btn:hover{color:#fb923c;border-color:rgba(251,146,60,.5)}
    .pmvbl-btn[aria-disabled="true"],
    a[data-pmvbl]:hover .pmvbl-btn[aria-disabled="true"]{opacity:.3;cursor:not-allowed}
    .pmvbl-btn[aria-disabled="true"]:hover{color:#fff;border-color:rgba(255,255,255,.1)}

    .pmvbl-pop{position:fixed;z-index:2147483000;width:270px;box-sizing:border-box;padding:12px;
      background:#1a1a1a;border:1px solid #2a2a2a;border-radius:12px;color:#e5e5e5;
      font:13px/1.4 system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.6)}
    .pmvbl-pop *{box-sizing:border-box}
    .pmvbl-title{font-weight:700;color:#fff;margin-bottom:8px}
    .pmvbl-pop label{display:block;margin-bottom:8px}
    .pmvbl-pop small{display:block;color:#9ca3af;font-size:11px;margin:1px 0 3px}
    .pmvbl-pop input{display:block;width:100%;margin-top:3px;padding:6px 8px;background:#0f0f0f;
      border:1px solid #2a2a2a;border-radius:8px;color:#fff;font:inherit;outline:none}
    .pmvbl-pop input:focus{border-color:#f97316}
    .pmvbl-pop input[type=radio]{display:inline-block;width:auto;margin:0 8px 0 0;padding:0;
      vertical-align:middle;accent-color:#f97316}
    .pmvbl-choices{margin-bottom:8px}
    .pmvbl-choices label{display:flex;align-items:center;margin-bottom:6px;cursor:pointer;
      overflow-wrap:anywhere}
    .pmvbl-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:4px}
    .pmvbl-actions button{padding:6px 12px;border-radius:8px;border:1px solid #2a2a2a;background:transparent;
      color:#e5e5e5;font:inherit;font-weight:600;cursor:pointer}
    .pmvbl-actions button:hover{border-color:#555}
    .pmvbl-actions .pmvbl-ok{background:#ea580c;border-color:#ea580c;color:#fff}
    .pmvbl-actions .pmvbl-ok:hover{background:#f97316;border-color:#f97316}

    .pmvbl-toast{position:fixed;right:16px;bottom:16px;z-index:2147483001;max-width:min(420px,90vw);
      display:flex;align-items:center;gap:12px;padding:10px 14px;background:#1a1a1a;color:#fff;
      border:1px solid #2a2a2a;border-left:3px solid #f97316;border-radius:10px;
      font:13px/1.4 system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.6)}
    .pmvbl-toast.pmvbl-err{border-left-color:#ef4444}
    .pmvbl-toast button{padding:4px 10px;border-radius:8px;border:1px solid #f97316;background:transparent;
      color:#fb923c;font:inherit;font-weight:700;cursor:pointer}
    .pmvbl-toast button:hover{background:rgba(249,115,22,.15)}
  `;
  document.head.appendChild(style);

  // ---------------------------------------------------------------- API
  async function getPrefs() {
    const res = await fetch(API, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Couldn't load your filters (HTTP ${res.status})`);
    const data = await res.json();
    const prefs = data && (data.preferences || data);
    // Fail safe: the PUT replaces the whole object, so never continue with an unexpected shape.
    if (!prefs || !Array.isArray(prefs.blacklistedMusic) || PREF_KEYS.some((k) => !(k in prefs))) {
      throw new Error('Unexpected filters response; nothing was changed');
    }
    return prefs;
  }

  async function putPrefs(prefs) {
    const body = {};
    for (const k of PREF_KEYS) body[k] = prefs[k];
    const res = await fetch(API, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Couldn't save your filters (HTTP ${res.status})`);
    const data = await res.json().catch(() => null);
    if (data && data.success === false) throw new Error(data.message || 'Save was rejected');
  }

  const sameEntry = (m, artist, song) => m.artist === artist && (m.song || '') === song;
  const label = (artist, song) => (song ? `${artist} - ${song}` : `${artist} (all songs)`);

  // ---------------------------------------------------------------- card helpers
  // "Artist - Song" -> {artist, song}. No " - " means artist only.
  function splitEntry(text) {
    const i = text.indexOf(' - ');
    return i === -1
      ? { artist: text.trim(), song: '' }
      : { artist: text.slice(0, i).trim(), song: text.slice(i + 3).trim() };
  }

  // "A1 - S1, A2 - S2" -> [{artist, song}, ...]. A comma that is part of a name is glued back
  // onto the neighbouring entry (best effort; the popup lets you correct the text).
  function parseSongs(text) {
    const entries = [];
    let prefix = '';
    for (const seg of text.split(', ')) {
      if (seg.includes(' - ')) {
        entries.push(splitEntry(prefix ? `${prefix}, ${seg}` : seg));
        prefix = '';
      } else if (entries.length) {
        const last = entries[entries.length - 1];
        last.song = last.song ? `${last.song}, ${seg}` : seg;
      } else {
        prefix = prefix ? `${prefix}, ${seg}` : seg;
      }
    }
    if (prefix) entries.push(splitEntry(prefix));
    return entries;
  }

  // Returns null when the card has no song chip, otherwise { songs, count, ok, reason }.
  function readSongs(card) {
    for (const btn of card.querySelectorAll(`button[title^="${SONG_TITLE_PREFIX}"]`)) {
      const text = btn.getAttribute('title').slice(SONG_TITLE_PREFIX.length).trim();
      if (!text || text.startsWith('#')) continue; // hashtag chips
      if (!btn.querySelector(`path[d="${MUSIC_ICON_PATH}"]`)) continue; // song chip has the note icon
      const songs = parseSongs(text);
      const m = /^(\d+)\s+songs?$/i.exec(btn.textContent.trim()); // chip may just say "6 songs"
      const count = m ? Number(m[1]) : songs.length;
      if (count > MAX_SONGS) {
        return { songs, count, ok: false,
          reason: `This video has ${count} songs; only videos with 1-${MAX_SONGS} songs are supported for now` };
      }
      if (!songs.length || songs.length !== count) {
        return { songs, count, ok: false, reason: "Couldn't read this video's song list" };
      }
      return { songs, count, ok: true };
    }
    return null;
  }

  function makeButton() {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pmvbl-btn';
    b.innerHTML =
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">' +
      '<circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>';
    return b;
  }

  function ensureCard(card) {
    // If Vue reused a hidden card element for another video, show it again.
    if (card.dataset.pmvblHidden && card.dataset.pmvblHidden !== card.dataset.videoId) showCard(card);

    let btn = card.querySelector(':scope > .pmvbl-btn');
    if (!btn) {
      btn = makeButton();
      card.appendChild(btn);
      card.setAttribute('data-pmvbl', '1');
    }
    const info = readSongs(card);
    const state = !info ? 'none' : info.ok ? 'ok' : `unsupported:${info.reason}`;
    if (btn.dataset.state !== state) {
      btn.dataset.state = state;
      btn.setAttribute('aria-disabled', state === 'ok' ? 'false' : 'true');
      btn.title = !info ? 'No song listed for this video' : info.ok ? 'Blacklist this song' : info.reason;
    }
  }

  function hideCard(card) {
    card.dataset.pmvblHidden = card.dataset.videoId || '1';
    card.style.display = 'none';
  }
  function showCard(card) {
    delete card.dataset.pmvblHidden;
    card.style.display = '';
  }

  // ---------------------------------------------------------------- toast
  let toastEl = null;
  let toastTimer = 0;
  function toast(message, { undo, error } = {}) {
    clearTimeout(toastTimer);
    if (toastEl) toastEl.remove();
    const el = document.createElement('div');
    el.className = 'pmvbl-toast' + (error ? ' pmvbl-err' : '');
    const span = document.createElement('span');
    span.textContent = message;
    el.appendChild(span);
    if (undo) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = 'Undo';
      b.addEventListener('click', async () => {
        b.disabled = true;
        await undo();
      });
      el.appendChild(b);
    }
    document.body.appendChild(el);
    toastEl = el;
    toastTimer = setTimeout(() => el.remove(), TOAST_MS);
  }

  // ---------------------------------------------------------------- blacklist / undo
  async function blacklist(card, artist, song) {
    const name = label(artist, song);
    try {
      const prefs = await getPrefs();
      if (prefs.blacklistedMusic.some((m) => sameEntry(m, artist, song))) {
        toast(`Already blacklisted: ${name}`);
        return;
      }
      if (song && prefs.blacklistedMusic.some((m) => sameEntry(m, artist, ''))) {
        toast(`Already covered: all songs by ${artist} are blacklisted`);
        return;
      }
      prefs.blacklistedMusic.push({ artist, song });
      await putPrefs(prefs);
      if (HIDE_CARD_AFTER_BLACKLIST) hideCard(card);
      toast(`Blacklisted: ${name}`, {
        undo: async () => {
          try {
            const fresh = await getPrefs();
            fresh.blacklistedMusic = fresh.blacklistedMusic.filter((m) => !sameEntry(m, artist, song));
            await putPrefs(fresh);
            showCard(card);
            toast(`Undone: ${name}`);
          } catch (err) {
            toast(`Undo failed: ${err.message}`, { error: true });
          }
        },
      });
    } catch (err) {
      toast(`Couldn't blacklist: ${err.message}`, { error: true });
    }
  }

  // ---------------------------------------------------------------- confirmation popup
  let popup = null; // { el, card, anchor }

  function closePopup() {
    if (popup) popup.el.remove();
    popup = null;
  }

  function placePopup() {
    if (!popup) return;
    const { el, anchor } = popup;
    const r = anchor.getBoundingClientRect();
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const left = Math.min(Math.max(8, r.right - w), window.innerWidth - w - 8);
    let top = r.top - h - 8;
    if (top < 8) top = Math.min(r.bottom + 8, window.innerHeight - h - 8);
    el.style.left = `${left}px`;
    el.style.top = `${Math.max(8, top)}px`;
  }

  function openPopup(card, anchor, songs) {
    const el = document.createElement('div');
    el.className = 'pmvbl-pop';
    const multi = songs.length > 1;
    el.innerHTML =
      `<div class="pmvbl-title">${multi ? `This video has ${songs.length} songs. Blacklist which one?` : 'Blacklist this music?'}</div>` +
      (multi ? '<div class="pmvbl-choices"></div>' : '') +
      '<label>Artist<input class="pmvbl-artist" type="text" spellcheck="false"></label>' +
      '<label>Song<small>Leave empty to blacklist all songs by this artist</small>' +
      '<input class="pmvbl-song" type="text" spellcheck="false"></label>' +
      '<div class="pmvbl-actions"><button type="button" class="pmvbl-cancel">Cancel</button>' +
      '<button type="button" class="pmvbl-ok">Blacklist</button></div>';
    const artistInput = el.querySelector('.pmvbl-artist');
    const songInput = el.querySelector('.pmvbl-song');
    const fill = (s) => { artistInput.value = s.artist; songInput.value = s.song; };
    fill(songs[0]);
    if (multi) {
      const box = el.querySelector('.pmvbl-choices');
      songs.forEach((s, i) => {
        const row = document.createElement('label');
        const radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = 'pmvbl-choice';
        radio.checked = i === 0;
        radio.addEventListener('change', () => { fill(s); songInput.focus(); });
        row.append(radio, document.createTextNode(s.song ? `${s.artist} - ${s.song}` : s.artist));
        box.appendChild(row);
      });
    }

    const submit = () => {
      const a = artistInput.value.trim();
      const s = songInput.value.trim();
      if (!a) { artistInput.focus(); return; }
      closePopup();
      blacklist(card, a, s);
    };
    el.querySelector('.pmvbl-ok').addEventListener('click', submit);
    el.querySelector('.pmvbl-cancel').addEventListener('click', closePopup);
    el.addEventListener('keydown', (e) => {
      e.stopPropagation(); // keep the site's keyboard shortcuts out of our inputs
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
      else if (e.key === 'Escape') closePopup();
    });
    el.addEventListener('keyup', (e) => e.stopPropagation());
    el.addEventListener('keypress', (e) => e.stopPropagation());

    document.body.appendChild(el);
    popup = { el, card, anchor };
    placePopup();
    songInput.focus();
    songInput.select();
  }

  // ---------------------------------------------------------------- events
  // Capture phase on document so we run before the site's router handles the card click.
  document.addEventListener('click', (e) => {
    const btn = e.target.closest && e.target.closest('.pmvbl-btn');
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();

    const card = btn.closest('a[data-video-id]');
    if (!card) return;
    if (popup && popup.card === card) { closePopup(); return; }
    closePopup();

    const info = readSongs(card);
    if (!info) { toast('No song listed for this video'); return; }
    if (!info.ok) { toast(info.reason); return; }
    openPopup(card, btn, info.songs);
  }, true);

  document.addEventListener('mousedown', (e) => {
    if (!popup) return;
    if (popup.el.contains(e.target) || (e.target.closest && e.target.closest('.pmvbl-btn'))) return;
    closePopup();
  }, true);

  window.addEventListener('scroll', (e) => {
    if (popup && !popup.el.contains(e.target)) closePopup();
  }, true);
  window.addEventListener('resize', placePopup);

  // ---------------------------------------------------------------- scan for cards (SPA + "load more")
  let queued = false;
  // A card's link carries ?from=<page>; only pages that put the song in the card HTML are supported.
  const isSupportedCard = (card) => {
    const href = card.getAttribute('href') || '';
    const q = href.indexOf('?');
    return q !== -1 && SUPPORTED_FROM.has(new URLSearchParams(href.slice(q + 1)).get('from'));
  };

  function scan() {
    queued = false;
    document.querySelectorAll('a[data-video-id]').forEach((card) => {
      if (isSupportedCard(card)) {
        ensureCard(card);
      } else {
        const stray = card.querySelector(':scope > .pmvbl-btn');
        if (stray) { stray.remove(); card.removeAttribute('data-pmvbl'); }
      }
    });
    if (popup && !popup.card.isConnected) closePopup();
  }
  new MutationObserver(() => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(scan);
    }
  }).observe(document.body, { childList: true, subtree: true });
  scan();
})();
