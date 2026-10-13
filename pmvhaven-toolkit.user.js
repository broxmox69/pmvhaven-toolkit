// ==UserScript==
// @name         PMVHaven Toolkit
// @namespace    pmvhaven-userscripts
// @version      1.0.0
// @description  Watch Later button, quick song blacklist, collapsible sidebar and timestamp-click tweaks for pmvhaven.com, with a settings panel (gear button, bottom right).
// @author       broxmox
// @license      MIT
// @homepageURL  https://github.com/broxmox69/pmvhaven-toolkit
// @supportURL   https://github.com/broxmox69/pmvhaven-toolkit/issues
// @updateURL    https://github.com/broxmox69/pmvhaven-toolkit/raw/main/pmvhaven-toolkit.user.js
// @downloadURL  https://github.com/broxmox69/pmvhaven-toolkit/raw/main/pmvhaven-toolkit.user.js
// @match        https://pmvhaven.com/*
// @match        https://www.pmvhaven.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

// Layout of this file:
//   1. Core        settings store, small helpers, shared thumbnail observer
//   2. Modules     Timestamps, WatchLater, Blacklist, Sidebar (one IIFE each)
//   3. Settings UI gear button + panel
//   4. Boot        starts modules according to the saved settings
//
// Every module exposes { key, needsDom, enable(), disable(), update?() }.
// enable()/disable() must be repeatable and disable() must undo everything
// the module added to the page, so toggling in the panel never needs a reload.

(() => {
  'use strict';

  // Guard against two copies running (e.g. the old single-feature scripts are
  // fine, but installing this file twice is not).
  if (window.__pmvhavenToolkit) return;
  window.__pmvhavenToolkit = true;

  const VERSION = '1.0.0';
  const LOG = '[pmvhaven-toolkit]';

  // =========================================================================
  // 1. CORE
  // =========================================================================

  // ---- Settings -----------------------------------------------------------
  const Settings = (() => {
    const KEY = 'pmvhaven-toolkit-settings';
    const DEFAULTS = {
      watchLater: true,
      watchLaterAlwaysShow: false, // purple "saved" buttons stay visible without hovering
      blacklist: true,
      blacklistHideCard: true, // hide only the card you clicked (no refresh needed)
      sidebar: true,
      timestamps: true,
      timestampsPause: true, // seek to the timestamp but leave the video paused
      timestampsPauseOnlySticky: false, // ...only when sticky mode is on
    };
    let values = { ...DEFAULTS };
    const listeners = new Set();

    function load() {
      values = { ...DEFAULTS };
      try {
        const stored = JSON.parse(localStorage.getItem(KEY) || 'null');
        if (stored && typeof stored === 'object') {
          // Only accept known keys with the right type; anything else keeps its default.
          for (const k of Object.keys(DEFAULTS)) {
            if (typeof stored[k] === 'boolean') values[k] = stored[k];
          }
        }
      } catch (e) { /* storage blocked or corrupt JSON: use defaults */ }
    }

    function persist() {
      try { localStorage.setItem(KEY, JSON.stringify(values)); } catch (e) { /* ignore */ }
    }

    const emit = () => listeners.forEach((fn) => fn());

    return {
      load,
      get: (k) => values[k],
      set(k, v) {
        if (!(k in DEFAULTS) || values[k] === v) return;
        values[k] = v;
        persist();
        emit();
      },
      reset() {
        values = { ...DEFAULTS };
        persist();
        emit();
      },
      reload() { // another tab changed the settings
        load();
        emit();
      },
      onChange: (fn) => listeners.add(fn),
      storageKey: KEY,
    };
  })();

  // ---- Helpers ------------------------------------------------------------
  // <head> may not exist yet at document-start, so fall back to <html>.
  function addStyle(id, css) {
    const el = document.createElement('style');
    el.id = id;
    el.textContent = css;
    (document.head || document.documentElement).appendChild(el);
    return el;
  }

  function onReady(fn) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', fn, { once: true });
    } else {
      fn();
    }
  }

  // ---- Shared thumbnail observer ------------------------------------------
  // Watch Later and Blacklist both decorate video cards, so they share ONE
  // MutationObserver. Each subscriber provides scan(), which must be idempotent.
  // The observer only runs while at least one subscriber is enabled.
  const Thumbs = (() => {
    const subs = new Set();
    let observer = null;
    let timer = 0;

    const run = () => {
      timer = 0;
      subs.forEach((m) => {
        try { m.scan(); } catch (e) { console.error(LOG, 'scan failed', e); }
      });
    };
    // Throttle (not debounce): scan at most once per 80ms, but never starve
    // while the page keeps mutating.
    const schedule = () => { if (!timer) timer = setTimeout(run, 80); };

    return {
      add(m) {
        subs.add(m);
        if (!observer) {
          observer = new MutationObserver(schedule);
          observer.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            // Vue reuses card elements; re-scan when a card is pointed at another video.
            attributeFilter: ['href', 'data-video-id'],
          });
        }
        m.scan();
      },
      remove(m) {
        subs.delete(m);
        if (!subs.size && observer) {
          observer.disconnect();
          observer = null;
          clearTimeout(timer);
          timer = 0;
        }
      },
    };
  })();

  // =========================================================================
  // 2. MODULES
  // =========================================================================

  // ---- Module: timestamp click tweaks (sticky scroll + pause) -------------
  // Clicking a comment timestamp no longer scrolls the page up while the sticky
  // player is on, and can optionally leave the video paused at that timestamp.
  const Timestamps = (() => {
    const GUARD_MS = 1000; // how long after a timestamp click page scrolling is suppressed
    const VIDEO_SEL = '.hls-player-content video';
    const TIMESTAMP_SEL = '.timestamp-link';
    // The sticky button's tooltip is the only reliable "sticky is on" signal in the DOM.
    const STICKY_ON_SEL = '.hls-player-content button[title="Exit sticky mode"]';

    let on = false;
    let wrapped = false;
    let guardUntil = 0;
    let guardY = 0;
    const guarding = () => on && performance.now() < guardUntil;

    const origWinScrollTo = window.scrollTo;

    // Runs in the page context (@grant none), so we can wrap the scroll APIs the
    // site's timestamp handler uses. The seek itself is untouched.
    const isRoot = (el) =>
      el === document.scrollingElement || el === document.documentElement || el === document.body;

    function wrap(obj, name, rootOnly) {
      const fn = obj[name];
      if (typeof fn !== 'function') return;
      obj[name] = function (...args) {
        if (guarding() && (!rootOnly || isRoot(this))) return undefined;
        return fn.apply(this == null ? obj : this, args);
      };
    }

    // Wrapping patches browser prototypes, which can't be cleanly undone if
    // other code wraps them afterwards. So it's done once, only if the feature
    // is ever enabled, and the wrappers do nothing while guarding() is false
    // (always the case when the module is disabled).
    function installWrappers() {
      if (wrapped) return;
      wrapped = true;
      ['scrollTo', 'scroll', 'scrollBy'].forEach((n) => wrap(window, n, false));
      wrap(Element.prototype, 'scrollIntoView', false);
      ['scrollTo', 'scroll', 'scrollBy'].forEach((n) => wrap(Element.prototype, n, true));
    }

    // Fallback: undo any scroll that slipped past the wrappers
    // (e.g. the site assigning scrollTop directly).
    function onScroll() {
      if (guarding() && Math.abs(window.scrollY - guardY) > 2) {
        origWinScrollTo.call(window, { top: guardY, left: window.scrollX, behavior: 'instant' });
      }
    }

    // Real user scrolling always wins: end the guard on any manual input.
    const endGuard = () => { guardUntil = 0; };
    const INPUT_EVENTS = ['wheel', 'touchstart', 'keydown', 'mousedown'];

    // The site seeks and then calls play(). Pause on any play event shortly after
    // the click, plus a short timeout in case the video was already playing and
    // the site never calls play().
    function pauseAfterSeek() {
      const video = document.querySelector(VIDEO_SEL);
      if (!video) return;
      const onPlay = () => video.pause();
      video.addEventListener('play', onPlay);
      setTimeout(() => video.removeEventListener('play', onPlay), GUARD_MS);
      setTimeout(() => { if (!video.paused) video.pause(); }, 100);
    }

    // Capture phase so we run before the site's own handler.
    function onClick(e) {
      const t = e.target;
      if (!(t instanceof Element) || !t.closest(TIMESTAMP_SEL)) return;
      const sticky = !!document.querySelector(STICKY_ON_SEL);
      if (sticky) {
        guardY = window.scrollY;
        guardUntil = performance.now() + GUARD_MS;
      }
      // Options are read live so the settings panel applies instantly.
      if (Settings.get('timestampsPause') && (sticky || !Settings.get('timestampsPauseOnlySticky'))) {
        pauseAfterSeek();
      }
    }

    return {
      key: 'timestamps',
      needsDom: false, // must be installed at document-start
      enable() {
        on = true;
        installWrappers();
        window.addEventListener('scroll', onScroll, true);
        INPUT_EVENTS.forEach((t) =>
          window.addEventListener(t, endGuard, { capture: true, passive: true }));
        document.addEventListener('click', onClick, true);
      },
      disable() {
        on = false;
        guardUntil = 0;
        window.removeEventListener('scroll', onScroll, true);
        INPUT_EVENTS.forEach((t) => window.removeEventListener(t, endGuard, true));
        document.removeEventListener('click', onClick, true);
      },
    };
  })();

  // ---- Module: Watch Later button on thumbnails ---------------------------
  // Replaces the hover "favourite" button on video thumbnails with a Watch Later
  // toggle (and adds it to video-page thumbnails).
  const WatchLater = (() => {
    const API = '/api/user/watch-later';
    const HOVER_ATTR = 'data-pmvwl-hover';
    const CARD_SEL = 'a[href^="/video/"]';
    const ID_RE = /_([0-9a-f]{24})(?:[/?#]|$)/i;

    const CSS = `
      /* hide the native favourite button (kept in the DOM so Vue isn't disturbed) */
      a[href^="/video/"] .bottom-3.left-3.z-30:not(.pmvwl-btn){display:none !important;}

      .pmvwl-btn{
        position:absolute;left:12px;bottom:12px;z-index:30;
        display:inline-flex;align-items:center;justify-content:center;
        padding:12px;font-size:18px;line-height:1;color:#fff;
        background:rgba(0,0,0,.8);border:1px solid rgba(255,255,255,.1);
        border-radius:9999px;box-shadow:0 10px 15px -3px rgba(0,0,0,.4);
        -webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px);
        cursor:pointer;opacity:0;pointer-events:none;
        transition:opacity .15s,background-color .15s,border-color .15s,color .15s;
      }
      .pmvwl-btn.pmvwl-sm{left:6px;bottom:6px;padding:6px;font-size:14px;}
      .pmvwl-btn svg{display:block;width:1em;height:1em;}
      a[href^="/video/"]:hover .pmvwl-btn,
      a[href^="/video/"][data-pmvwl-hover] .pmvwl-btn,
      .pmvwl-btn:focus-visible,
      .pmvwl-btn.pmvwl-busy{opacity:1;pointer-events:auto;}
      .pmvwl-btn:hover{background:rgba(0,0,0,.95);border-color:rgba(255,255,255,.2);color:#c084fc;}
      .pmvwl-btn.pmvwl-on{color:#c084fc;background:rgba(88,28,135,.92);border-color:rgba(168,85,247,.6);}
      .pmvwl-btn.pmvwl-on:hover{background:rgba(107,33,168,.95);}
      .pmvwl-btn.pmvwl-on .pmvwl-face{fill:currentColor;fill-opacity:.3;}
      .pmvwl-btn.pmvwl-busy{opacity:.6;cursor:progress;}
      /* "always show when saved" option: toggled with a class on <html> so it applies live */
      html.pmvwl-always .pmvwl-btn.pmvwl-on{opacity:1;pointer-events:auto;}

      .pmvwl-toast{
        position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483647;
        padding:10px 16px;border-radius:8px;background:#2A1A3A;color:#e9d5ff;
        border:1px solid rgba(168,85,247,.5);font:14px/1.3 system-ui,sans-serif;
        box-shadow:0 8px 24px rgba(0,0,0,.5);
      }
    `;

    // Lucide "clock" icon (same as the video page's watch-later button)
    const ICON =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true" fill="none" ' +
      'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<circle class="pmvwl-face" cx="12" cy="12" r="10"></circle><path d="M12 6v6l4 2"></path></svg>';

    // ---- State ----
    // Maps any known id (_id or oldId) -> canonical _id of videos in watch later.
    // (Page data, not per-card state: cards look their status up on every scan.)
    let saved = new Map();
    let refreshing = null;
    let lastRefresh = 0;
    let lastHref = location.href;
    let pageLimit = 100;
    let on = false;
    let styleEl = null;

    // ---- Helpers ----
    function cardIds(card) {
      const m = ID_RE.exec(card.getAttribute('href') || '');
      const hrefId = m ? m[1] : null;
      const dataId = card.dataset.videoId || null;
      // data-video-id is preferred: on search cards the href can carry a legacy id
      return { primary: dataId || hrefId, all: [dataId, hrefId].filter(Boolean) };
    }

    const isSaved = (ids) => ids.some((id) => saved.has(id));

    function toast(msg) {
      const old = document.querySelector('.pmvwl-toast');
      if (old) old.remove();
      const t = document.createElement('div');
      t.className = 'pmvwl-toast';
      t.textContent = msg;
      document.body.appendChild(t);
      setTimeout(() => t.remove(), 3500);
    }

    // ---- API ----
    async function fetchPage(page) {
      const url = `${API}?page=${page}&limit=${pageLimit}&_t=${Date.now()}`;
      let r = await fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (!r.ok && pageLimit !== 24) {
        pageLimit = 24; // server may cap the page size
        r = await fetch(`${API}?page=${page}&limit=${pageLimit}&_t=${Date.now()}`, {
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
        });
      }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }

    function refreshList() {
      if (refreshing) return refreshing;
      refreshing = (async () => {
        try {
          const next = new Map();
          let page = 1;
          let totalPages = 1;
          do {
            const j = await fetchPage(page);
            for (const v of j.videos || []) {
              if (!v._id) continue;
              next.set(v._id, v._id);
              if (v.oldId) next.set(v.oldId, v._id);
            }
            totalPages = (j.pagination && j.pagination.totalPages) || 1;
            page++;
          } while (page <= totalPages && page <= 50);
          if (!on) return; // switched off while loading
          saved = next;
          syncAll();
        } catch (e) {
          console.warn('[pmvwl] could not load watch-later list', e);
        } finally {
          refreshing = null;
          lastRefresh = Date.now();
        }
      })();
      return refreshing;
    }

    async function toggle(btn) {
      const card = btn.closest('a');
      if (!card || btn.classList.contains('pmvwl-busy')) return;
      const ids = cardIds(card);
      if (!ids.primary) return;

      const wasSaved = isSaved(ids.all);
      const canonical = ids.all.map((id) => saved.get(id)).find(Boolean) || ids.primary;
      const targetId = wasSaved ? canonical : ids.primary;

      btn.classList.add('pmvwl-busy');
      try {
        const r = await fetch(`${API}/${targetId}`, {
          method: wasSaved ? 'DELETE' : 'POST',
          credentials: 'same-origin',
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || j.success === false) throw new Error(j.message || 'HTTP ' + r.status);

        if (wasSaved) {
          for (const [k, v] of [...saved]) if (v === canonical) saved.delete(k);
          ids.all.forEach((id) => saved.delete(id));
        } else {
          ids.all.forEach((id) => saved.set(id, ids.primary));
          saved.set(ids.primary, ids.primary);
        }
        syncAll();
      } catch (e) {
        console.warn('[pmvwl] toggle failed', e);
        toast('Watch later: request failed' + (e && e.message ? ' (' + e.message + ')' : ''));
      } finally {
        btn.classList.remove('pmvwl-busy');
      }
    }

    // ---- DOM ----
    function makeBtn(card) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pmvwl-btn' + (card.classList.contains('rounded-xl') ? '' : ' pmvwl-sm');
      btn.innerHTML = ICON;
      btn.title = 'Save to watch later';
      btn.setAttribute('aria-pressed', 'false');
      btn.addEventListener('click', (e) => {
        e.preventDefault(); // don't follow the card link
        e.stopPropagation(); // don't trigger the card's router handler
        toggle(btn);
      });
      return btn;
    }

    function syncBtn(btn) {
      const card = btn.closest('a');
      if (!card) return;
      const isOn = isSaved(cardIds(card).all);
      if (btn.classList.contains('pmvwl-on') !== isOn) {
        btn.classList.toggle('pmvwl-on', isOn);
        btn.title = isOn ? 'Remove from watch later' : 'Save to watch later';
        btn.setAttribute('aria-pressed', String(isOn));
      }
    }

    function syncAll() {
      document.querySelectorAll('.pmvwl-btn').forEach(syncBtn);
    }

    // Called by the shared thumbnail observer.
    function scan() {
      document.querySelectorAll('a[href^="/video/"] > .aspect-video').forEach((preview) => {
        let btn = preview.querySelector(':scope > .pmvwl-btn');
        if (!btn) {
          btn = makeBtn(preview.parentElement);
          preview.appendChild(btn);
        }
        syncBtn(btn);
      });
      // SPA navigation: re-read the list so state is fresh on every page
      if (location.href !== lastHref) {
        lastHref = location.href;
        if (Date.now() - lastRefresh > 2000) refreshList();
      }
    }

    // ---- Simulated hover ----
    // Simulated hover (e.g. Vimium/VimiumC "LinkHints.activateHover") dispatches
    // synthetic mouse events, which never trigger CSS :hover. Mirror them with a
    // data attribute that the stylesheet treats like :hover.
    function clearHover(except) {
      document.querySelectorAll('[' + HOVER_ATTR + ']').forEach((el) => {
        if (el !== except) el.removeAttribute(HOVER_ATTR);
      });
    }

    function onEnter(e) {
      const card = e.target && e.target.closest ? e.target.closest(CARD_SEL) : null;
      clearHover(card);
      if (card) card.setAttribute(HOVER_ATTR, '');
    }

    function onLeave(e) {
      const card = e.target && e.target.closest ? e.target.closest(CARD_SEL) : null;
      if (!card) return;
      // ignore moves between elements inside the same card
      if (e.relatedTarget && card.contains(e.relatedTarget)) return;
      card.removeAttribute(HOVER_ATTR);
    }

    function onKey(e) {
      if (e.key === 'Escape') clearHover(null);
    }

    function onVisibility() {
      if (!document.hidden && Date.now() - lastRefresh > 10000) refreshList();
    }

    const SUB = { scan }; // same object for add/remove on the shared observer
    const ENTER_EVENTS = ['mouseover', 'mouseenter'];
    const LEAVE_EVENTS = ['mouseout', 'mouseleave'];

    return {
      key: 'watchLater',
      needsDom: true,
      enable() {
        on = true;
        styleEl = addStyle('pmvwl-style', CSS);
        ENTER_EVENTS.forEach((t) => document.addEventListener(t, onEnter, true));
        LEAVE_EVENTS.forEach((t) => document.addEventListener(t, onLeave, true));
        document.addEventListener('keydown', onKey, true);
        document.addEventListener('visibilitychange', onVisibility);
        lastHref = location.href;
        this.update();
        refreshList();
        Thumbs.add(SUB);
      },
      update() {
        document.documentElement.classList.toggle('pmvwl-always', Settings.get('watchLaterAlwaysShow'));
      },
      disable() {
        on = false;
        Thumbs.remove(SUB);
        ENTER_EVENTS.forEach((t) => document.removeEventListener(t, onEnter, true));
        LEAVE_EVENTS.forEach((t) => document.removeEventListener(t, onLeave, true));
        document.removeEventListener('keydown', onKey, true);
        document.removeEventListener('visibilitychange', onVisibility);
        clearHover(null);
        document.querySelectorAll('.pmvwl-btn').forEach((b) => b.remove());
        document.querySelectorAll('.pmvwl-toast').forEach((t) => t.remove());
        document.documentElement.classList.remove('pmvwl-always');
        if (styleEl) styleEl.remove(); // un-hides the native favourite button
        styleEl = null;
      },
    };
  })();

  // ---- Module: quick song blacklist (3-dot button on thumbnails) ----------
  // Adds a 3-dot button to video thumbnails so you can blacklist the video's
  // song without opening the site settings.
  const Blacklist = (() => {
    const API = '/api/user/content-filters';
    // Exactly the keys the settings page sends in its PUT request.
    const PREF_KEYS = [
      'blacklistedTags', 'blacklistedStars', 'blacklistedMusic', 'blacklistedUploaders',
      'hideRemixVideos', 'hideVoiceOverVideos', 'hideExtremeContent',
      'hidePromotionalContent', 'hideNoMusicVideos', 'hideGayContent', 'hideTransContent',
    ];
    const TOAST_MS = 8000;
    const SONG_TITLE_PREFIX = 'Search for: ';
    const MUSIC_ICON_PATH = 'M9 18V5l12-2v13'; // the little music-note icon on the song chip
    const MAX_SONGS = 2; // videos with more songs get a greyed-out button
    // Card links carry ?from=<page>. These pages include the song(s) in the card HTML.
    const SUPPORTED_FROM = new Set(['home', 'user-profile', 'trending', 'popular']);

    const CSS = `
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

    let on = false;
    let styleEl = null;

    // ---- API ----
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

    // ---- Card helpers ----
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

    // ---- Toast ----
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

    // ---- Blacklist / undo ----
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
        if (Settings.get('blacklistHideCard')) hideCard(card);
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

    // ---- Confirmation popup ----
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

    // ---- Events ----
    // Capture phase on document so we run before the site's router handles the card click.
    function onClick(e) {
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
    }

    function onMouseDown(e) {
      if (!popup) return;
      if (popup.el.contains(e.target) || (e.target.closest && e.target.closest('.pmvbl-btn'))) return;
      closePopup();
    }

    function onScroll(e) {
      if (popup && !popup.el.contains(e.target)) closePopup();
    }

    // ---- Scan (called by the shared thumbnail observer) ----
    // A card's link carries ?from=<page>; only pages that put the song in the card HTML are supported.
    const isSupportedCard = (card) => {
      const href = card.getAttribute('href') || '';
      const q = href.indexOf('?');
      return q !== -1 && SUPPORTED_FROM.has(new URLSearchParams(href.slice(q + 1)).get('from'));
    };

    function scan() {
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

    const SUB = { scan }; // same object for add/remove on the shared observer

    return {
      key: 'blacklist',
      needsDom: true,
      enable() {
        on = true;
        styleEl = addStyle('pmvbl-style', CSS);
        document.addEventListener('click', onClick, true);
        document.addEventListener('mousedown', onMouseDown, true);
        window.addEventListener('scroll', onScroll, true);
        window.addEventListener('resize', placePopup);
        Thumbs.add(SUB);
      },
      disable() {
        on = false;
        Thumbs.remove(SUB);
        document.removeEventListener('click', onClick, true);
        document.removeEventListener('mousedown', onMouseDown, true);
        window.removeEventListener('scroll', onScroll, true);
        window.removeEventListener('resize', placePopup);
        closePopup();
        clearTimeout(toastTimer);
        if (toastEl) toastEl.remove();
        toastEl = null;
        // Remove our buttons and bring back any cards this module hid.
        document.querySelectorAll('a[data-pmvbl], a[data-pmvbl-hidden]').forEach((card) => {
          const btn = card.querySelector(':scope > .pmvbl-btn');
          if (btn) btn.remove();
          card.removeAttribute('data-pmvbl');
          if (card.dataset.pmvblHidden) showCard(card);
        });
        if (styleEl) styleEl.remove();
        styleEl = null;
      },
    };
  })();

  // ---- Module: collapsible sidebar ----------------------------------------
  // Adds a toggle button that collapses the left nav bar to icons only
  // (desktop widths).
  const Sidebar = (() => {
    // Width (px) at and above which the site shows the sidebar. Below this the
    // site hides it and shows its hamburger menu, so this module stays out of the
    // way. 1024 is Tailwind's "lg" breakpoint; change it if your hamburger
    // appears at a different window width.
    const BREAKPOINT = 1024;
    const COLLAPSED_WIDTH = 64; // px, icon-only rail
    const STORAGE_KEY = 'pmvhaven-sidebar-collapsed'; // same key as the standalone script

    const SIDEBAR_SEL = 'aside.sidebar-container';
    const BTN_ID = 'ptg-toggle';
    const root = document.documentElement;
    const A = 'html.ptg-collapsed aside.sidebar-container';

    const CSS = `
      #${BTN_ID} { display: none; }
      html.ptg-notrans *, html.ptg-notrans *::before, html.ptg-notrans *::after {
        transition: none !important;
      }

      @media (min-width: ${BREAKPOINT}px) {
        /* Toggle button: straddles the sidebar's right edge, below the top bar */
        #${BTN_ID} {
          display: flex; align-items: center; justify-content: center;
          position: fixed; top: 76px; left: 242px; z-index: 60;
          width: 28px; height: 28px; padding: 0; border-radius: 50%;
          border: 1px solid #2A2A2A; background: #1E1E1E; color: #d1d5db;
          cursor: pointer; transition: left .3s, background .2s, color .2s;
        }
        #${BTN_ID}:hover { background: #ea580c; color: #fff; }
        #${BTN_ID} svg { width: 16px; height: 16px; transition: transform .3s; }
        html.ptg-collapsed #${BTN_ID} { left: ${COLLAPSED_WIDTH - 14}px; }
        html.ptg-collapsed #${BTN_ID} svg { transform: rotate(180deg); }

        /* Main content: shrink whatever element reserves room for the sidebar */
        [data-ptg-off] { transition: margin-left .3s, padding-left .3s; }
        html.ptg-collapsed [data-ptg-off~="ml"] { margin-left: ${COLLAPSED_WIDTH}px !important; }
        html.ptg-collapsed [data-ptg-off~="pl"] { padding-left: ${COLLAPSED_WIDTH}px !important; }

        /* Sidebar: icon-only rail */
        ${A} { width: ${COLLAPSED_WIDTH}px !important; overflow-x: hidden !important; }
        ${A} > div { padding: 8px !important; }
        ${A} span { display: none !important; }
        ${A} .gradient-avatar span { display: inline !important; }   /* avatar initial */
        ${A} a[href="/profile"] > div + div { display: none !important; }
        ${A} button[aria-controls] { display: none !important; }      /* submenu chevrons */
        ${A} [id$="-group"] { padding-left: 0 !important; }
        ${A} .text-xs.text-gray-500.text-center { display: none !important; } /* copyright */

        /* Top-level items (Explore/Community) have bare text nodes, so zero the
           font size; the SVG icons carry their own inline font-size and stay put. */
        ${A} .nav-button {
          font-size: 0 !important; justify-content: center !important;
          padding-left: 0 !important; padding-right: 0 !important; gap: 0 !important;
        }
        ${A} a.flex, ${A} button.flex {
          justify-content: center !important; gap: 0 !important;
          padding-left: .5rem !important; padding-right: .5rem !important;
        }
        ${A} svg.icon { margin: 0 !important; }
      }
    `;

    // ---- State ----
    let on = false;
    let styleEl = null;
    let observer = null;
    let collapsed = false;
    let lastMarkTry = 0;
    let pending = false;

    function noTransition(fn) {
      root.classList.add('ptg-notrans');
      fn();
      void root.offsetWidth; // flush styles while transitions are off
      requestAnimationFrame(() => root.classList.remove('ptg-notrans'));
    }

    // ---- Find the element(s) that reserve space for the fixed sidebar ----
    // The sidebar is position: fixed, so something else (a margin or padding on
    // the content area) must be leaving room for it. Find it by looking for a
    // left margin/padding equal to the sidebar's expanded width.
    function clearMarks() {
      document.querySelectorAll('[data-ptg-off]').forEach((el) => el.removeAttribute('data-ptg-off'));
    }

    function markOffsetElements(aside) {
      clearMarks();

      let w = aside.getBoundingClientRect().width;
      if (w < 100) w = 256;

      const candidates = new Set();
      let node = aside;
      while (node && node !== document.documentElement) {
        const parent = node.parentElement;
        if (!parent) break;
        candidates.add(parent);
        for (const sib of parent.children) {
          if (sib === node) continue;
          candidates.add(sib);
          for (const child of sib.children) candidates.add(child);
        }
        node = parent;
      }

      let found = 0;
      candidates.forEach((el) => {
        if (el === aside || el.id === BTN_ID) return;
        const cs = getComputedStyle(el);
        const tokens = [];
        if (Math.abs(parseFloat(cs.marginLeft) - w) <= 1) tokens.push('ml');
        if (Math.abs(parseFloat(cs.paddingLeft) - w) <= 1) tokens.push('pl');
        if (tokens.length) {
          el.setAttribute('data-ptg-off', tokens.join(' '));
          found++;
        }
      });

      if (!found) {
        console.warn('[ptg] No element offsetting the content for the sidebar was found; ' +
          'the content will not widen when collapsed.');
      }
      return found;
    }

    // ---- Tooltips (labels are hidden when collapsed) ----
    function syncTitles(aside) {
      aside.querySelectorAll('a, button').forEach((el) => {
        if (collapsed) {
          if (!el.hasAttribute('title')) {
            const t = (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim();
            if (t) { el.setAttribute('title', t); el.setAttribute('data-ptg-title', '1'); }
          }
        } else if (el.hasAttribute('data-ptg-title')) {
          el.removeAttribute('title');
          el.removeAttribute('data-ptg-title');
        }
      });
    }

    // ---- Button ----
    function ensureButton() {
      let btn = document.getElementById(BTN_ID);
      if (btn) return btn;
      btn = document.createElement('button');
      btn.id = BTN_ID;
      btn.type = 'button';
      btn.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
        'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';
      btn.addEventListener('click', () => {
        collapsed = !collapsed;
        try { localStorage.setItem(STORAGE_KEY, collapsed ? '1' : '0'); } catch (e) { /* ignore */ }
        applyState();
      });
      document.body.appendChild(btn);
      return btn;
    }

    function applyState() {
      const aside = document.querySelector(SIDEBAR_SEL);
      root.classList.toggle('ptg-collapsed', collapsed);
      const btn = document.getElementById(BTN_ID);
      if (btn) {
        btn.title = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
        btn.setAttribute('aria-label', btn.title);
        btn.setAttribute('aria-expanded', String(!collapsed));
      }
      if (aside) syncTitles(aside);
    }

    // ---- Keep everything in place (the site is a single-page app) ----
    function ensureUI() {
      if (!on) return;
      const aside = document.querySelector(SIDEBAR_SEL);
      if (!aside) return;

      const hadButton = !!document.getElementById(BTN_ID);
      ensureButton();

      const needMarks = window.innerWidth >= BREAKPOINT &&
        !document.querySelector('[data-ptg-off]') &&
        Date.now() - lastMarkTry > 300;

      if (!hadButton || needMarks) {
        noTransition(() => {
          if (needMarks) {
            lastMarkTry = Date.now();
            // Measure in the expanded state, then restore.
            root.classList.remove('ptg-collapsed');
            markOffsetElements(aside);
          }
          applyState();
        });
      } else if (collapsed) {
        syncTitles(aside);
      }
    }

    function schedule() {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => { pending = false; ensureUI(); });
    }

    return {
      key: 'sidebar',
      needsDom: true,
      enable() {
        on = true;
        styleEl = addStyle('ptg-style', CSS);
        collapsed = false;
        try { collapsed = localStorage.getItem(STORAGE_KEY) === '1'; } catch (e) { /* ignore */ }
        lastMarkTry = 0;
        // Its own observer: it watches for the sidebar element, not for thumbnails.
        observer = new MutationObserver(schedule);
        observer.observe(document.body, { childList: true, subtree: true });
        window.addEventListener('resize', schedule);
        ensureUI();
      },
      disable() {
        on = false;
        if (observer) observer.disconnect();
        observer = null;
        window.removeEventListener('resize', schedule);
        // Undo everything without touching the saved collapsed state.
        collapsed = false;
        const aside = document.querySelector(SIDEBAR_SEL);
        if (aside) syncTitles(aside); // removes the tooltips we added
        root.classList.remove('ptg-collapsed', 'ptg-notrans');
        clearMarks();
        const btn = document.getElementById(BTN_ID);
        if (btn) btn.remove();
        if (styleEl) styleEl.remove();
        styleEl = null;
      },
    };
  })();

  // =========================================================================
  // 3. SETTINGS UI
  // =========================================================================
  const UI = (() => {
    // One entry per feature; `options` are sub-settings. An option with
    // `requires` is greyed out while that other setting is off.
    const SCHEMA = [
      {
        key: 'watchLater',
        title: 'Watch Later button',
        desc: 'Replaces the favourite button on thumbnails with a Watch Later toggle.',
        options: [
          { key: 'watchLaterAlwaysShow', label: 'Always show the button on saved videos',
            desc: 'Off: the purple button only appears while hovering a thumbnail.' },
        ],
      },
      {
        key: 'blacklist',
        title: 'Quick song blacklist',
        desc: 'Adds a 3-dot button to thumbnails to blacklist the video\u2019s song.',
        options: [
          { key: 'blacklistHideCard', label: 'Hide the thumbnail after blacklisting',
            desc: 'Hides only the card you clicked, without refreshing the page.' },
        ],
      },
      {
        key: 'sidebar',
        title: 'Collapsible sidebar',
        desc: 'Adds a button that shrinks the left menu to icons (wide windows only).',
        options: [],
      },
      {
        key: 'timestamps',
        title: 'Timestamp click tweaks',
        desc: 'Clicking a comment timestamp no longer scrolls the page up while the sticky player is on.',
        options: [
          { key: 'timestampsPause', label: 'Keep the video paused after clicking a timestamp',
            desc: 'The video jumps to the time but doesn\u2019t start playing.' },
          { key: 'timestampsPauseOnlySticky', label: 'Only pause when sticky mode is on',
            desc: 'In normal mode, timestamps keep playing as usual.',
            requires: 'timestampsPause' },
        ],
      },
    ];

    const CSS = `
      #pmvs-gear{position:fixed;right:16px;bottom:72px;z-index:2147482000;width:36px;height:36px;padding:0;
        display:flex;align-items:center;justify-content:center;border-radius:9999px;cursor:pointer;
        border:1px solid rgba(255,255,255,.1);background:rgba(0,0,0,.8);color:#fff;opacity:.45;
        transition:opacity .15s,color .15s,border-color .15s}
      #pmvs-gear:hover,#pmvs-gear:focus-visible,#pmvs-gear[aria-expanded="true"]{opacity:1;color:#fb923c;
        border-color:rgba(251,146,60,.5)}
      #pmvs-gear svg{width:18px;height:18px}

      #pmvs-panel{position:fixed;right:16px;bottom:120px;z-index:2147482001;width:340px;max-width:calc(100vw - 32px);
        max-height:calc(100vh - 140px);overflow:auto;box-sizing:border-box;padding:14px;
        background:#1a1a1a;border:1px solid #2a2a2a;border-radius:12px;color:#e5e5e5;
        font:13px/1.4 system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.6)}
      #pmvs-panel[hidden]{display:none !important}
      #pmvs-panel *{box-sizing:border-box}
      .pmvs-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:4px}
      .pmvs-title{font-weight:700;font-size:15px;color:#fff}
      .pmvs-x{padding:2px 8px;border:0;background:transparent;color:#9ca3af;font:inherit;font-size:20px;
        line-height:1;cursor:pointer;border-radius:6px}
      .pmvs-x:hover{color:#fff;background:#2a2a2a}
      .pmvs-note{color:#9ca3af;font-size:11px;margin:0 0 10px}
      .pmvs-feature{padding:10px 0;border-top:1px solid #2a2a2a}
      .pmvs-opts{margin:8px 0 0 46px}
      .pmvs-opts .pmvs-row{margin-top:8px}
      .pmvs-row{position:relative;display:flex;align-items:flex-start;gap:10px;cursor:pointer}
      .pmvs-row input{position:absolute;opacity:0;width:0;height:0}
      .pmvs-sw{flex:none;position:relative;width:36px;height:20px;margin-top:1px;border-radius:9999px;
        background:#3a3a3a;transition:background .15s}
      .pmvs-sw::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;
        background:#fff;transition:transform .15s}
      .pmvs-row input:checked + .pmvs-sw{background:#ea580c}
      .pmvs-row input:checked + .pmvs-sw::after{transform:translateX(16px)}
      .pmvs-row input:focus-visible + .pmvs-sw{outline:2px solid #f97316;outline-offset:2px}
      .pmvs-txt b{display:block;color:#fff;font-weight:600}
      .pmvs-txt small{display:block;color:#9ca3af;font-size:11px}
      .pmvs-opts .pmvs-txt b{font-weight:500;color:#e5e5e5}
      .pmvs-row.pmvs-off{opacity:.4;cursor:not-allowed}
      .pmvs-foot{display:flex;align-items:center;justify-content:space-between;margin-top:6px;padding-top:10px;
        border-top:1px solid #2a2a2a;color:#6b7280;font-size:11px}
      .pmvs-reset{padding:5px 10px;border-radius:8px;border:1px solid #2a2a2a;background:transparent;
        color:#e5e5e5;font:inherit;font-weight:600;cursor:pointer}
      .pmvs-reset:hover{border-color:#555}
    `;

    const GEAR_ICON =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" ' +
      'stroke-linejoin="round" aria-hidden="true"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/>' +
      '<circle cx="12" cy="12" r="3"/></svg>';

    let gear = null;
    let panel = null;
    let isOpen = false;
    const rows = new Map(); // setting key -> { input, row, requires }

    function makeRow(opt) {
      const row = document.createElement('label');
      row.className = 'pmvs-row';
      const input = document.createElement('input');
      input.type = 'checkbox';
      const sw = document.createElement('span');
      sw.className = 'pmvs-sw';
      const txt = document.createElement('span');
      txt.className = 'pmvs-txt';
      const b = document.createElement('b');
      b.textContent = opt.title || opt.label;
      const small = document.createElement('small');
      small.textContent = opt.desc;
      txt.append(b, small);
      row.append(input, sw, txt);
      input.addEventListener('change', () => Settings.set(opt.key, input.checked));
      rows.set(opt.key, { input, row, requires: opt.requires || null, parent: opt.parent || null });
      return row;
    }

    function build() {
      panel = document.createElement('div');
      panel.id = 'pmvs-panel';
      panel.hidden = true;
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-label', 'PMVHaven Toolkit settings');

      const head = document.createElement('div');
      head.className = 'pmvs-head';
      const title = document.createElement('div');
      title.className = 'pmvs-title';
      title.textContent = 'PMVHaven Toolkit';
      const x = document.createElement('button');
      x.type = 'button';
      x.className = 'pmvs-x';
      x.textContent = '\u00d7';
      x.setAttribute('aria-label', 'Close settings');
      x.addEventListener('click', () => setOpen(false));
      head.append(title, x);

      const note = document.createElement('p');
      note.className = 'pmvs-note';
      note.textContent = 'Changes apply immediately; no reload needed.';
      panel.append(head, note);

      for (const f of SCHEMA) {
        const box = document.createElement('div');
        box.className = 'pmvs-feature';
        box.appendChild(makeRow(f));
        if (f.options.length) {
          const opts = document.createElement('div');
          opts.className = 'pmvs-opts';
          // Sub-options are greyed out while their feature (or `requires`) is off.
          f.options.forEach((o) => opts.appendChild(makeRow({ ...o, parent: f.key })));
          box.appendChild(opts);
        }
        panel.appendChild(box);
      }

      const foot = document.createElement('div');
      foot.className = 'pmvs-foot';
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.className = 'pmvs-reset';
      reset.textContent = 'Reset to defaults';
      reset.addEventListener('click', () => Settings.reset());
      const ver = document.createElement('span');
      ver.textContent = 'v' + VERSION;
      foot.append(reset, ver);
      panel.appendChild(foot);

      // Keep the site's keyboard shortcuts out of the panel (same trick as the blacklist popup).
      panel.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Escape') setOpen(false);
      });
      panel.addEventListener('keyup', (e) => e.stopPropagation());
      panel.addEventListener('keypress', (e) => e.stopPropagation());

      document.body.appendChild(panel);
    }

    function refresh() {
      for (const [key, r] of rows) {
        r.input.checked = Settings.get(key);
        const off = (r.parent && !Settings.get(r.parent)) || (r.requires && !Settings.get(r.requires));
        r.input.disabled = !!off;
        r.row.classList.toggle('pmvs-off', !!off);
      }
    }

    function onOutsideMouseDown(e) {
      if (panel.contains(e.target) || gear.contains(e.target)) return;
      setOpen(false);
    }

    function onDocKey(e) {
      if (e.key === 'Escape') setOpen(false);
    }

    function setOpen(open) {
      isOpen = open;
      panel.hidden = !open;
      gear.setAttribute('aria-expanded', String(open));
      if (open) {
        refresh();
        document.addEventListener('mousedown', onOutsideMouseDown, true);
        document.addEventListener('keydown', onDocKey, true);
      } else {
        document.removeEventListener('mousedown', onOutsideMouseDown, true);
        document.removeEventListener('keydown', onDocKey, true);
      }
    }

    return {
      mount() {
        addStyle('pmvs-style', CSS);
        gear = document.createElement('button');
        gear.id = 'pmvs-gear';
        gear.type = 'button';
        gear.title = 'PMVHaven Toolkit settings';
        gear.setAttribute('aria-label', gear.title);
        gear.setAttribute('aria-expanded', 'false');
        gear.innerHTML = GEAR_ICON;
        gear.addEventListener('click', () => setOpen(!isOpen));
        document.body.appendChild(gear);
        build();
        refresh();
      },
      refresh() {
        if (panel) refresh();
      },
    };
  })();

  // =========================================================================
  // 4. BOOT
  // =========================================================================
  const MODULES = [Timestamps, WatchLater, Blacklist, Sidebar];
  const active = new Set();
  let domReady = false;

  // Start/stop each module to match the settings. Safe to call repeatedly.
  function sync() {
    for (const m of MODULES) {
      const want = Settings.get(m.key) && (!m.needsDom || domReady);
      try {
        if (want && !active.has(m)) {
          m.enable();
          active.add(m);
        } else if (!want && active.has(m)) {
          m.disable();
          active.delete(m);
        }
        if (active.has(m) && m.update) m.update();
      } catch (e) {
        console.error(LOG, m.key, 'failed', e);
      }
    }
    UI.refresh();
  }

  Settings.load();
  Settings.onChange(sync);
  sync(); // document-start: only the modules that don't need the DOM

  onReady(() => {
    domReady = true;
    UI.mount();
    sync();
  });

  // Keep several open tabs in step.
  window.addEventListener('storage', (e) => {
    if (e.key === Settings.storageKey) Settings.reload();
  });
})();
