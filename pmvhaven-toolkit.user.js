// ==UserScript==
// @name         PMVHaven Toolkit
// @namespace    pmvhaven-userscripts
// @version      1.6.0
// @description  Watch Later button, quick song blacklist, collapsible sidebar, timestamp-click tweaks, a sticky-player shortcut (known bug, see README), a keyboard-shortcuts popup and keyboard thumbnail navigation for pmvhaven.com, with a settings panel (gear button, bottom right).
// @author       broxmox69
// @license      MIT
// @homepageURL  https://github.com/broxmox69/pmvhaven-toolkit
// @supportURL   https://github.com/broxmox69/pmvhaven-toolkit/issues
// @updateURL    https://github.com/broxmox69/pmvhaven-toolkit/releases/latest/download/pmvhaven-toolkit.user.js
// @downloadURL  https://github.com/broxmox69/pmvhaven-toolkit/releases/latest/download/pmvhaven-toolkit.user.js
// @match        https://pmvhaven.com/*
// @match        https://www.pmvhaven.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

// Layout: 1. Core (schema, settings, helpers)  2. Modules  3. Settings UI  4. Boot
// Every module is built with Mod() and must be repeatable: enable()/disable() undo
// everything the module added, so toggling in the panel never needs a reload.

(() => {
  'use strict';
  if (window.__pmvhavenToolkit) return; // two copies must not run
  window.__pmvhavenToolkit = true;

  const VERSION = '1.6.0';
  const LOG = '[pmvhaven-toolkit]';

  // =========================================================================
  // 1. CORE
  // =========================================================================

  // ---- Schema: the single source of truth for defaults and the settings panel
  // `options` are sub-settings; `requires` greys one out while another is off;
  // type 'key' options are "press a key" buttons (`role` is used in clash messages).
  const SCHEMA = [
    { key: 'watchLater', def: true, title: 'Watch Later button',
      desc: 'Replaces the favourite button on thumbnails with a Watch Later toggle.',
      options: [
        { key: 'watchLaterAlwaysShow', def: false, label: 'Always show the button on saved videos',
          desc: 'Off: the purple button only appears while hovering a thumbnail.' },
      ] },
    { key: 'blacklist', def: true, title: 'Quick song blacklist',
      desc: 'Adds a 3-dot button to thumbnails to blacklist the video\u2019s song.',
      options: [
        { key: 'blacklistHideCard', def: true, label: 'Hide the thumbnail after blacklisting',
          desc: 'Hides only the card you clicked, without refreshing the page.' },
      ] },
    { key: 'sidebar', def: true, title: 'Collapsible sidebar',
      desc: 'Adds a button that shrinks the left menu to icons (wide windows only).', options: [] },
    { key: 'timestamps', def: true, title: 'Timestamp click tweaks',
      desc: 'Clicking a comment timestamp no longer scrolls the page up while the sticky player is on.',
      options: [
        { key: 'timestampsPause', def: true, label: 'Keep the video paused after clicking a timestamp',
          desc: 'The video jumps to the time but doesn\u2019t start playing.' },
        { key: 'timestampsPauseOnlySticky', def: false, requires: 'timestampsPause',
          label: 'Only pause when sticky mode is on',
          desc: 'In normal mode, timestamps keep playing as usual.' },
      ] },
    { key: 'stickyToggle', def: true, title: 'Sticky player shortcut',
      desc: 'On video pages, press a key to turn the sticky player on or off. Known bug: turning sticky off while scrolled down can also hide the main player at the top of the page.',
      options: [
        { type: 'key', key: 'stickyKey', def: 'i', role: 'the sticky player', label: 'Toggle key',
          desc: 'Click the button, then press the key you want. Avoid keys the site already uses.' },
      ] },
    { key: 'shortcuts', def: true, title: 'Keyboard shortcuts popup',
      desc: 'Press a key to show PMVHaven\u2019s keyboard shortcuts. Press it again, Esc, or click outside to close.',
      options: [
        { type: 'key', key: 'shortcutsKey', def: 'h', role: 'the shortcuts popup', label: 'Toggle key',
          desc: 'Click the button, then press the key you want. Avoid keys the site already uses.' },
      ] },
    { key: 'thumbNav', def: false, title: 'Thumbnail keyboard navigation',
      desc: 'Pages with a grid of thumbnails (home, search, discover, popular, trending, profiles): move between thumbnails with the keys below, playing each preview. ' +
        'The first press starts from the thumbnail already being hovered, if any. ' +
        'Left/right continue onto the next/previous row. Enter or Space opens the selected video; Shift opens it in a new background tab. ' +
        'Esc, a click, the mouse wheel or moving the mouse exits. While off, the keys scroll the page as usual.',
      options: [
        ['Up', 'ArrowUp'], ['Down', 'ArrowDown'], ['Left', 'ArrowLeft'], ['Right', 'ArrowRight'],
      ].map(([name, def]) => ({
        type: 'key', key: 'thumbNav' + name, def, label: name, role: 'navigate ' + name.toLowerCase(), resettable: true,
      })) },
  ];
  const OPTIONS = SCHEMA.flatMap((f) => f.options);
  const KEY_ROLES = OPTIONS.filter((o) => o.type === 'key');

  // ---- Settings -----------------------------------------------------------
  const Settings = (() => {
    const KEY = 'pmvhaven-toolkit-settings';
    const DEFAULTS = Object.fromEntries([...SCHEMA, ...OPTIONS].map((o) => [o.key, o.def]));
    let values = { ...DEFAULTS };
    const listeners = new Set();
    const emit = () => listeners.forEach((fn) => fn());
    const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(values)); } catch (e) { /* ignore */ } };

    function load() {
      values = { ...DEFAULTS };
      try {
        const s = JSON.parse(localStorage.getItem(KEY) || 'null');
        // Only known keys with the right type (and no empty strings) are accepted.
        if (s && typeof s === 'object') {
          for (const k in DEFAULTS) if (typeof s[k] === typeof DEFAULTS[k] && s[k] !== '') values[k] = s[k];
        }
      } catch (e) { /* storage blocked or corrupt JSON: use defaults */ }
    }

    return {
      load,
      get: (k) => values[k],
      getDefault: (k) => DEFAULTS[k],
      set(k, v) {
        if (!(k in DEFAULTS) || values[k] === v) return;
        values[k] = v;
        persist();
        emit();
      },
      reset() { values = { ...DEFAULTS }; persist(); emit(); },
      reload() { load(); emit(); }, // another tab changed the settings
      onChange: (fn) => listeners.add(fn),
      storageKey: KEY,
    };
  })();

  // ---- Helpers ------------------------------------------------------------
  // Tiny DOM builder: h('div', {class, text, onclick, ...attrs}, ...children). Null/false are skipped.
  function h(tag, props = {}, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v);
    }
    n.append(...kids.flat().filter(Boolean));
    return n;
  }

  // <head> may not exist yet at document-start, so fall back to <html>.
  function addStyle(id, css) {
    const el = h('style', { id, text: css });
    (document.head || document.documentElement).appendChild(el);
    return el;
  }

  // bind(document, 'mouseover mouseenter', fn, true) -> function that removes the listeners again.
  function bind(target, types, fn, opts) {
    const list = types.split(' ');
    list.forEach((t) => target.addEventListener(t, fn, opts));
    return () => list.forEach((t) => target.removeEventListener(t, fn, opts));
  }

  // Keys are stored normalised: single characters lower-cased, named keys as KeyboardEvent.key.
  const normKey = (k) => (k.length === 1 ? k.toLowerCase() : k);
  const KEY_NAMES = { ArrowUp: '\u2191', ArrowDown: '\u2193', ArrowLeft: '\u2190', ArrowRight: '\u2192' };
  const displayKey = (k) =>
    KEY_NAMES[k] || (k === ' ' ? 'Space' : k.length === 1 ? k.toUpperCase() : k);

  const isTyping = (e) =>
    e.target instanceof Element &&
    !!e.target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]');

  // Keeps the site's keyboard shortcuts out of our dialogs/inputs.
  function isolateKeys(el, onKeydown) {
    el.addEventListener('keydown', (e) => { e.stopPropagation(); if (onKeydown) onKeydown(e); });
    ['keyup', 'keypress'].forEach((t) => el.addEventListener(t, (e) => e.stopPropagation()));
  }

  function onReady(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn, { once: true });
    else fn();
  }

  // ---- Shared look: dark box, buttons, toast ------------------------------
  const BASE_CSS = `
    .pmv-box{box-sizing:border-box;background:#1a1a1a;border:1px solid #2a2a2a;border-radius:12px;color:#e5e5e5;
      font:13px/1.4 system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.6)}
    .pmv-box *{box-sizing:border-box}
    .pmv-btn{padding:6px 12px;border-radius:8px;border:1px solid #2a2a2a;background:transparent;color:#e5e5e5;
      font:inherit;font-weight:600;cursor:pointer}
    .pmv-btn:hover{border-color:#555}
    .pmv-btn.pmv-ok{background:#ea580c;border-color:#ea580c;color:#fff}
    .pmv-btn.pmv-ok:hover{background:#f97316;border-color:#f97316}
    .pmv-toast{position:fixed;right:16px;bottom:16px;z-index:2147483001;max-width:min(420px,90vw);display:flex;
      align-items:center;gap:12px;padding:10px 14px;color:#fff;border-left:3px solid #f97316}
    .pmv-toast.pmv-err{border-left-color:#ef4444}
    .pmv-toast.pmv-purple{left:50%;right:auto;transform:translateX(-50%);background:#2A1A3A;color:#e9d5ff;
      border:1px solid rgba(168,85,247,.5)}
    .pmv-toast .pmv-btn{padding:4px 10px;border-color:#f97316;color:#fb923c;font-weight:700}
    .pmv-toast .pmv-btn:hover{background:rgba(249,115,22,.15)}
  `;

  const Toast = (() => {
    let el = null;
    let timer = 0;
    const clear = () => { clearTimeout(timer); if (el) el.remove(); el = null; };
    return {
      clear,
      // opts: { cls, ms, undo: async fn }
      show(msg, { cls = '', ms = 8000, undo } = {}) {
        clear();
        el = h('div', { class: 'pmv-box pmv-toast ' + cls }, h('span', { text: msg }),
          undo && h('button', { type: 'button', class: 'pmv-btn', text: 'Undo',
            onclick: async (e) => { e.currentTarget.disabled = true; await undo(); } }));
        document.body.appendChild(el);
        timer = setTimeout(clear, ms);
      },
    };
  })();

  // ---- Shared thumbnail observer ------------------------------------------
  // Modules that decorate video cards share ONE MutationObserver (throttled, not
  // debounced, so it never starves). Each subscriber provides an idempotent scan().
  const Thumbs = (() => {
    const subs = new Set();
    let observer = null;
    let timer = 0;
    const run = () => {
      timer = 0;
      subs.forEach((m) => { try { m.scan(); } catch (e) { console.error(LOG, 'scan failed', e); } });
    };
    return {
      add(m) {
        subs.add(m);
        if (!observer) {
          observer = new MutationObserver(() => { if (!timer) timer = setTimeout(run, 80); });
          // Vue reuses card elements, so also re-scan when a card is pointed at another video.
          observer.observe(document.body, {
            childList: true, subtree: true, attributes: true, attributeFilter: ['href', 'data-video-id'],
          });
        }
        m.scan();
      },
      remove(m) {
        subs.delete(m);
        if (!subs.size && observer) { observer.disconnect(); observer = null; clearTimeout(timer); timer = 0; }
      },
    };
  })();

  // ---- Module scaffold ----------------------------------------------------
  // o: { dom (default true), css, listen: [[target, 'types', fn, opts], ...],
  //      scan (subscribes to the shared observer), start, stop, update }
  // Enable order: style, listeners, start(), observer. Disable is the reverse.
  function Mod(key, o) {
    const sub = o.scan ? { scan: o.scan } : null;
    let styleEl = null;
    let unbind = [];
    return {
      key,
      needsDom: o.dom !== false,
      update: o.update,
      enable() {
        if (o.css) styleEl = addStyle('pmv-' + key + '-style', o.css);
        unbind = (o.listen || []).map(([t, types, fn, opts]) => bind(t, types, fn, opts));
        if (o.start) o.start();
        if (sub) Thumbs.add(sub);
      },
      disable() {
        if (sub) Thumbs.remove(sub);
        unbind.forEach((f) => f());
        unbind = [];
        if (o.stop) o.stop();
        if (styleEl) styleEl.remove();
        styleEl = null;
      },
    };
  }

  // =========================================================================
  // 2. MODULES
  // =========================================================================

  // ---- Timestamp click tweaks (sticky scroll + pause) ---------------------
  // Clicking a comment timestamp no longer scrolls the page while the sticky player
  // is on, and can optionally leave the video paused at that timestamp.
  const Timestamps = (() => {
    const GUARD_MS = 1000; // how long after a click page scrolling is suppressed
    const VIDEO_SEL = '.hls-player-content video';
    const TIMESTAMP_SEL = '.timestamp-link';
    // The sticky button's tooltip is the only reliable "sticky is on" signal in the DOM.
    const STICKY_ON_SEL = '.hls-player-content button[title="Exit sticky mode"]';
    const SCROLL_FNS = ['scrollTo', 'scroll', 'scrollBy'];

    let live = false;
    let wrapped = false;
    let guardUntil = 0;
    let guardY = 0;
    const guarding = () => live && performance.now() < guardUntil;
    const origWinScrollTo = window.scrollTo;
    const isRoot = (el) =>
      el === document.scrollingElement || el === document.documentElement || el === document.body;

    // Wrapping patches browser prototypes, which can't be cleanly undone, so it's
    // done once, and the wrappers do nothing while guarding() is false (always the
    // case while the module is disabled). The seek itself is untouched.
    function wrap(obj, names, rootOnly) {
      names.forEach((name) => {
        const fn = obj[name];
        if (typeof fn !== 'function') return;
        obj[name] = function (...args) {
          if (guarding() && (!rootOnly || isRoot(this))) return undefined;
          return fn.apply(this == null ? obj : this, args);
        };
      });
    }

    // Fallback: undo any scroll that slipped past the wrappers (e.g. scrollTop assigned directly).
    function onScroll() {
      if (guarding() && Math.abs(window.scrollY - guardY) > 2) {
        origWinScrollTo.call(window, { top: guardY, left: window.scrollX, behavior: 'instant' });
      }
    }

    // The site seeks and then calls play(): pause on any play event shortly after the
    // click, plus a short timeout in case it was already playing and never calls play().
    function pauseAfterSeek() {
      const video = document.querySelector(VIDEO_SEL);
      if (!video) return;
      const onPlay = () => video.pause();
      video.addEventListener('play', onPlay);
      setTimeout(() => video.removeEventListener('play', onPlay), GUARD_MS);
      setTimeout(() => { if (!video.paused) video.pause(); }, 100);
    }

    function onClick(e) {
      if (!(e.target instanceof Element) || !e.target.closest(TIMESTAMP_SEL)) return;
      const sticky = !!document.querySelector(STICKY_ON_SEL);
      if (sticky) { guardY = window.scrollY; guardUntil = performance.now() + GUARD_MS; }
      // Options are read live so the settings panel applies instantly.
      if (Settings.get('timestampsPause') && (sticky || !Settings.get('timestampsPauseOnlySticky'))) pauseAfterSeek();
    }

    return Mod('timestamps', {
      dom: false, // must be installed at document-start
      listen: [
        [window, 'scroll', onScroll, true],
        // Real user input always wins: it ends the guard.
        [window, 'wheel touchstart keydown mousedown', () => { guardUntil = 0; }, { capture: true, passive: true }],
        [document, 'click', onClick, true], // capture: runs before the site's own handler
      ],
      start() {
        live = true;
        if (wrapped) return;
        wrapped = true;
        wrap(window, SCROLL_FNS, false);
        wrap(Element.prototype, ['scrollIntoView'], false);
        wrap(Element.prototype, SCROLL_FNS, true);
      },
      stop() { live = false; guardUntil = 0; },
    });
  })();

  // ---- Sticky player shortcut ---------------------------------------------
  // Press a key (default I) to click the player's own sticky mode button.
  // KNOWN BUG (incomplete, under investigation): with sticky mode already on
  // and the page scrolled down, pressing the key again hides the small sticky
  // player as expected, but the original player at the top of the page also
  // disappears. Do not treat this feature as finished until that is fixed.
  const StickyToggle = (() => {
    // The button's tooltip is its only hook: one title when off, another when on.
    const BUTTON_SEL = '.hls-player-content button[title="Enable sticky player"],' +
      '.hls-player-content button[title="Exit sticky mode"]';
    const DIALOG_SEL = '.pmvsc-overlay, #pmvs-panel:not([hidden]), .pmvbl-pop';

    function onKey(e) {
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || isTyping(e)) return;
      if (normKey(e.key) !== Settings.get('stickyKey') || document.querySelector(DIALOG_SEL)) return;
      const btn = document.querySelector(BUTTON_SEL);
      if (!btn) return; // no player on this page: leave the key alone
      e.preventDefault();
      e.stopPropagation();
      btn.click();
    }

    return Mod('stickyToggle', { listen: [[document, 'keydown', onKey, true]] });
  })();

  // ---- Watch Later button on thumbnails -----------------------------------
  // Replaces the hover "favourite" button with a Watch Later toggle (and adds it to
  // video-page thumbnails).
  const WatchLater = (() => {
    const API = '/api/user/watch-later';
    const HOVER_ATTR = 'data-pmvwl-hover';
    const CARD_SEL = 'a[href^="/video/"]';
    const ID_RE = /_([0-9a-f]{24})(?:[/?#]|$)/i;

    const CSS = `
      a[href^="/video/"] .bottom-3.left-3.z-30:not(.pmvwl-btn){display:none !important}
      .pmvwl-btn{position:absolute;left:12px;bottom:12px;z-index:30;display:inline-flex;align-items:center;
        justify-content:center;padding:12px;font-size:18px;line-height:1;color:#fff;background:rgba(0,0,0,.8);
        border:1px solid rgba(255,255,255,.1);border-radius:9999px;box-shadow:0 10px 15px -3px rgba(0,0,0,.4);
        -webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px);cursor:pointer;opacity:0;pointer-events:none;
        transition:opacity .15s,background-color .15s,border-color .15s,color .15s}
      .pmvwl-btn.pmvwl-sm{left:6px;bottom:6px;padding:6px;font-size:14px}
      .pmvwl-btn svg{display:block;width:1em;height:1em}
      a[href^="/video/"]:hover .pmvwl-btn,a[href^="/video/"][data-pmvwl-hover] .pmvwl-btn,
      .pmvwl-btn:focus-visible,.pmvwl-btn.pmvwl-busy{opacity:1;pointer-events:auto}
      .pmvwl-btn:hover{background:rgba(0,0,0,.95);border-color:rgba(255,255,255,.2);color:#c084fc}
      .pmvwl-btn.pmvwl-on{color:#c084fc;background:rgba(88,28,135,.92);border-color:rgba(168,85,247,.6)}
      .pmvwl-btn.pmvwl-on:hover{background:rgba(107,33,168,.95)}
      .pmvwl-btn.pmvwl-on .pmvwl-face{fill:currentColor;fill-opacity:.3}
      .pmvwl-btn.pmvwl-busy{opacity:.6;cursor:progress}
      html.pmvwl-always .pmvwl-btn.pmvwl-on{opacity:1;pointer-events:auto}
    `;

    // Lucide "clock" icon (same as the video page's watch-later button)
    const ICON =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true" fill="none" ' +
      'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<circle class="pmvwl-face" cx="12" cy="12" r="10"></circle><path d="M12 6v6l4 2"></path></svg>';

    // Any known id (_id or oldId) -> canonical _id of the videos in watch later.
    let saved = new Map();
    let refreshing = null;
    let lastRefresh = 0;
    let lastHref = location.href;
    let pageLimit = 100;
    let live = false;

    function cardIds(card) {
      const m = ID_RE.exec(card.getAttribute('href') || '');
      const hrefId = m ? m[1] : null;
      const dataId = card.dataset.videoId || null;
      // data-video-id is preferred: on search cards the href can carry a legacy id
      return { primary: dataId || hrefId, all: [dataId, hrefId].filter(Boolean) };
    }
    const isSaved = (ids) => ids.some((id) => saved.has(id));

    async function fetchPage(page) {
      const get = () => fetch(`${API}?page=${page}&limit=${pageLimit}&_t=${Date.now()}`,
        { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      let r = await get();
      if (!r.ok && pageLimit !== 24) { pageLimit = 24; r = await get(); } // server may cap the page size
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
          if (!live) return; // switched off while loading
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

      btn.classList.add('pmvwl-busy');
      try {
        const r = await fetch(`${API}/${wasSaved ? canonical : ids.primary}`, {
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
        Toast.show('Watch later: request failed' + (e && e.message ? ' (' + e.message + ')' : ''),
          { cls: 'pmv-purple', ms: 3500 });
      } finally {
        btn.classList.remove('pmvwl-busy');
      }
    }

    function makeBtn(card) {
      const btn = h('button', {
        type: 'button', 'aria-pressed': 'false', title: 'Save to watch later',
        class: 'pmvwl-btn' + (card.classList.contains('rounded-xl') ? '' : ' pmvwl-sm'),
        onclick: (e) => {
          e.preventDefault(); // don't follow the card link
          e.stopPropagation(); // don't trigger the card's router handler
          toggle(btn);
        },
      });
      btn.innerHTML = ICON;
      return btn;
    }

    function syncBtn(btn) {
      const card = btn.closest('a');
      if (!card) return;
      const s = isSaved(cardIds(card).all);
      btn.classList.toggle('pmvwl-on', s);
      btn.title = s ? 'Remove from watch later' : 'Save to watch later';
      btn.setAttribute('aria-pressed', String(s));
    }
    const syncAll = () => document.querySelectorAll('.pmvwl-btn').forEach(syncBtn);

    function scan() {
      document.querySelectorAll('a[href^="/video/"] > .aspect-video').forEach((preview) => {
        let btn = preview.querySelector(':scope > .pmvwl-btn');
        if (!btn) { btn = makeBtn(preview.parentElement); preview.appendChild(btn); }
        syncBtn(btn);
      });
      // SPA navigation: re-read the list so state is fresh on every page
      if (location.href !== lastHref) {
        lastHref = location.href;
        if (Date.now() - lastRefresh > 2000) refreshList();
      }
    }

    // Simulated hover (e.g. Vimium link hints) sends synthetic mouse events that never
    // trigger CSS :hover, so mirror them with a data attribute the stylesheet treats like :hover.
    const cardOf = (e) => (e.target && e.target.closest ? e.target.closest(CARD_SEL) : null);
    function clearHover(except) {
      document.querySelectorAll('[' + HOVER_ATTR + ']').forEach((el) => {
        if (el !== except) el.removeAttribute(HOVER_ATTR);
      });
    }
    function onEnter(e) {
      const card = cardOf(e);
      clearHover(card);
      if (card) card.setAttribute(HOVER_ATTR, '');
    }
    function onLeave(e) {
      const card = cardOf(e);
      // ignore moves between elements inside the same card
      if (card && !(e.relatedTarget && card.contains(e.relatedTarget))) card.removeAttribute(HOVER_ATTR);
    }

    return Mod('watchLater', {
      css: CSS,
      scan,
      listen: [
        [document, 'mouseover mouseenter', onEnter, true],
        [document, 'mouseout mouseleave', onLeave, true],
        [document, 'keydown', (e) => { if (e.key === 'Escape') clearHover(null); }, true],
        [document, 'visibilitychange', () => {
          if (!document.hidden && Date.now() - lastRefresh > 10000) refreshList();
        }],
      ],
      update() { document.documentElement.classList.toggle('pmvwl-always', Settings.get('watchLaterAlwaysShow')); },
      start() { live = true; lastHref = location.href; refreshList(); },
      stop() {
        live = false;
        clearHover(null);
        document.querySelectorAll('.pmvwl-btn').forEach((b) => b.remove());
        document.documentElement.classList.remove('pmvwl-always');
        Toast.clear();
      },
    });
  })();

  // ---- Quick song blacklist (3-dot button on thumbnails) ------------------
  const Blacklist = (() => {
    const API = '/api/user/content-filters';
    // Exactly the keys the settings page sends in its PUT request.
    const PREF_KEYS = [
      'blacklistedTags', 'blacklistedStars', 'blacklistedMusic', 'blacklistedUploaders',
      'hideRemixVideos', 'hideVoiceOverVideos', 'hideExtremeContent',
      'hidePromotionalContent', 'hideNoMusicVideos', 'hideGayContent', 'hideTransContent',
    ];
    const SONG_TITLE_PREFIX = 'Search for: ';
    const MUSIC_ICON_PATH = 'M9 18V5l12-2v13'; // the little music-note icon on the song chip
    const MAX_SONGS = 2; // videos with more songs get a greyed-out button
    // Card links carry ?from=<page>; these pages include the song(s) in the card HTML.
    const SUPPORTED_FROM = new Set(['home', 'user-profile', 'trending', 'popular', 'discover']);

    const CSS = `
      a[data-pmvbl]{position:relative}
      .pmvbl-btn{position:absolute;right:8px;bottom:8px;z-index:40;width:28px;height:28px;display:flex;
        align-items:center;justify-content:center;padding:0;border-radius:9999px;
        border:1px solid rgba(255,255,255,.1);background:rgba(0,0,0,.8);color:#fff;cursor:pointer;
        opacity:.7;transition:opacity .15s,color .15s,border-color .15s}
      a[data-pmvbl]:hover .pmvbl-btn,.pmvbl-btn:hover{opacity:1}
      .pmvbl-btn:hover{color:#fb923c;border-color:rgba(251,146,60,.5)}
      .pmvbl-btn[aria-disabled="true"],a[data-pmvbl]:hover .pmvbl-btn[aria-disabled="true"]{opacity:.3;cursor:not-allowed}
      .pmvbl-btn[aria-disabled="true"]:hover{color:#fff;border-color:rgba(255,255,255,.1)}
      .pmvbl-pop{position:fixed;z-index:2147483000;width:270px;padding:12px}
      .pmvbl-title{font-weight:700;color:#fff;margin-bottom:8px}
      .pmvbl-pop label{display:block;margin-bottom:8px}
      .pmvbl-pop small{display:block;color:#9ca3af;font-size:11px;margin:1px 0 3px}
      .pmvbl-pop input{display:block;width:100%;margin-top:3px;padding:6px 8px;background:#0f0f0f;
        border:1px solid #2a2a2a;border-radius:8px;color:#fff;font:inherit;outline:none}
      .pmvbl-pop input:focus{border-color:#f97316}
      .pmvbl-pop input[type=radio]{display:inline-block;width:auto;margin:0 8px 0 0;padding:0;
        vertical-align:middle;accent-color:#f97316}
      .pmvbl-choices{margin-bottom:8px}
      .pmvbl-choices label{display:flex;align-items:center;margin-bottom:6px;cursor:pointer;overflow-wrap:anywhere}
      .pmvbl-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:4px}
    `;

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
      const res = await fetch(API, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(PREF_KEYS.map((k) => [k, prefs[k]]))),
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
      const b = h('button', { type: 'button', class: 'pmvbl-btn' });
      b.innerHTML =
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">' +
        '<circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>';
      return b;
    }

    function hideCard(card) {
      card.dataset.pmvblHidden = card.dataset.videoId || '1';
      card.style.display = 'none';
    }
    function showCard(card) {
      delete card.dataset.pmvblHidden;
      card.style.display = '';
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
      btn.setAttribute('aria-disabled', String(!(info && info.ok)));
      btn.title = !info ? 'No song listed for this video' : info.ok ? 'Blacklist this song' : info.reason;
    }

    // ---- Blacklist / undo ----
    async function blacklist(card, artist, song) {
      const name = label(artist, song);
      try {
        const prefs = await getPrefs();
        if (prefs.blacklistedMusic.some((m) => sameEntry(m, artist, song))) {
          Toast.show(`Already blacklisted: ${name}`);
          return;
        }
        if (song && prefs.blacklistedMusic.some((m) => sameEntry(m, artist, ''))) {
          Toast.show(`Already covered: all songs by ${artist} are blacklisted`);
          return;
        }
        prefs.blacklistedMusic.push({ artist, song });
        await putPrefs(prefs);
        if (Settings.get('blacklistHideCard')) hideCard(card);
        Toast.show(`Blacklisted: ${name}`, {
          undo: async () => {
            try {
              const fresh = await getPrefs();
              fresh.blacklistedMusic = fresh.blacklistedMusic.filter((m) => !sameEntry(m, artist, song));
              await putPrefs(fresh);
              showCard(card);
              Toast.show(`Undone: ${name}`);
            } catch (err) {
              Toast.show(`Undo failed: ${err.message}`, { cls: 'pmv-err' });
            }
          },
        });
      } catch (err) {
        Toast.show(`Couldn't blacklist: ${err.message}`, { cls: 'pmv-err' });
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
      const hgt = el.offsetHeight;
      let top = r.top - hgt - 8;
      if (top < 8) top = Math.min(r.bottom + 8, window.innerHeight - hgt - 8);
      el.style.left = `${Math.min(Math.max(8, r.right - w), window.innerWidth - w - 8)}px`;
      el.style.top = `${Math.max(8, top)}px`;
    }

    function openPopup(card, anchor, songs) {
      const multi = songs.length > 1;
      const artistIn = h('input', { type: 'text', spellcheck: 'false' });
      const songIn = h('input', { type: 'text', spellcheck: 'false' });
      const fill = (s) => { artistIn.value = s.artist; songIn.value = s.song; };
      fill(songs[0]);

      const choice = (s, i) => {
        const radio = h('input', { type: 'radio', name: 'pmvbl-choice',
          onchange: () => { fill(s); songIn.focus(); } });
        radio.checked = i === 0;
        return h('label', {}, radio, s.song ? `${s.artist} - ${s.song}` : s.artist);
      };
      const submit = () => {
        const a = artistIn.value.trim();
        if (!a) { artistIn.focus(); return; }
        closePopup();
        blacklist(card, a, songIn.value.trim());
      };

      const el = h('div', { class: 'pmv-box pmvbl-pop' },
        h('div', { class: 'pmvbl-title',
          text: multi ? `This video has ${songs.length} songs. Blacklist which one?` : 'Blacklist this music?' }),
        multi && h('div', { class: 'pmvbl-choices' }, songs.map(choice)),
        h('label', {}, 'Artist', artistIn),
        h('label', {}, 'Song', h('small', { text: 'Leave empty to blacklist all songs by this artist' }), songIn),
        h('div', { class: 'pmvbl-actions' },
          h('button', { type: 'button', class: 'pmv-btn', text: 'Cancel', onclick: closePopup }),
          h('button', { type: 'button', class: 'pmv-btn pmv-ok', text: 'Blacklist', onclick: submit })));
      isolateKeys(el, (e) => {
        if (e.key === 'Enter') { e.preventDefault(); submit(); } else if (e.key === 'Escape') closePopup();
      });

      document.body.appendChild(el);
      popup = { el, card, anchor };
      placePopup();
      songIn.focus();
      songIn.select();
    }

    // ---- Events (capture phase, so they run before the site's router handles the click) ----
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
      if (!info) Toast.show('No song listed for this video');
      else if (!info.ok) Toast.show(info.reason);
      else openPopup(card, btn, info.songs);
    }

    function onMouseDown(e) {
      if (popup && !popup.el.contains(e.target) && !(e.target.closest && e.target.closest('.pmvbl-btn'))) closePopup();
    }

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

    return Mod('blacklist', {
      css: CSS,
      scan,
      listen: [
        [document, 'click', onClick, true],
        [document, 'mousedown', onMouseDown, true],
        [window, 'scroll', (e) => { if (popup && !popup.el.contains(e.target)) closePopup(); }, true],
        [window, 'resize', placePopup],
      ],
      stop() {
        closePopup();
        Toast.clear();
        // Remove our buttons and bring back any cards this module hid.
        document.querySelectorAll('a[data-pmvbl], a[data-pmvbl-hidden]').forEach((card) => {
          const btn = card.querySelector(':scope > .pmvbl-btn');
          if (btn) btn.remove();
          card.removeAttribute('data-pmvbl');
          if (card.dataset.pmvblHidden) showCard(card);
        });
      },
    });
  })();

  // ---- Collapsible sidebar ------------------------------------------------
  // Adds a toggle button that collapses the left nav bar to icons only (desktop widths).
  const Sidebar = (() => {
    // Width (px) at and above which the site shows the sidebar; below it the site shows
    // its hamburger menu and this module stays out of the way (Tailwind "lg" = 1024).
    const BREAKPOINT = 1024;
    const COLLAPSED_WIDTH = 64; // px, icon-only rail
    const STORAGE_KEY = 'pmvhaven-sidebar-collapsed'; // same key as the standalone script
    const SIDEBAR_SEL = 'aside.sidebar-container';
    const BTN_ID = 'ptg-toggle';
    const root = document.documentElement;
    const A = 'html.ptg-collapsed aside.sidebar-container';

    const CSS = `
      #${BTN_ID}{display:none}
      html.ptg-notrans *,html.ptg-notrans *::before,html.ptg-notrans *::after{transition:none !important}
      @media (min-width:${BREAKPOINT}px){
        #${BTN_ID}{display:flex;align-items:center;justify-content:center;position:fixed;top:76px;left:242px;
          z-index:60;width:28px;height:28px;padding:0;border-radius:50%;border:1px solid #2A2A2A;
          background:#1E1E1E;color:#d1d5db;cursor:pointer;transition:left .3s,background .2s,color .2s}
        #${BTN_ID}:hover{background:#ea580c;color:#fff}
        #${BTN_ID} svg{width:16px;height:16px;transition:transform .3s}
        html.ptg-collapsed #${BTN_ID}{left:${COLLAPSED_WIDTH - 14}px}
        html.ptg-collapsed #${BTN_ID} svg{transform:rotate(180deg)}

        [data-ptg-off]{transition:margin-left .3s,padding-left .3s}
        html.ptg-collapsed [data-ptg-off~="ml"]{margin-left:${COLLAPSED_WIDTH}px !important}
        html.ptg-collapsed [data-ptg-off~="pl"]{padding-left:${COLLAPSED_WIDTH}px !important}

        ${A}{width:${COLLAPSED_WIDTH}px !important;overflow-x:hidden !important}
        ${A} > div{padding:8px !important}
        ${A} span{display:none !important}
        ${A} .gradient-avatar span{display:inline !important}
        ${A} a[href="/profile"] > div + div{display:none !important}
        ${A} button[aria-controls]{display:none !important}
        ${A} [id$="-group"]{padding-left:0 !important}
        ${A} .text-xs.text-gray-500.text-center{display:none !important}
        /* top-level items have bare text nodes: zero the font size (SVG icons set their own) */
        ${A} .nav-button{font-size:0 !important;justify-content:center !important;padding-left:0 !important;
          padding-right:0 !important;gap:0 !important}
        ${A} a.flex,${A} button.flex{justify-content:center !important;gap:0 !important;
          padding-left:.5rem !important;padding-right:.5rem !important}
        ${A} svg.icon{margin:0 !important}
      }
    `;

    let live = false;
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

    const clearMarks = () =>
      document.querySelectorAll('[data-ptg-off]').forEach((el) => el.removeAttribute('data-ptg-off'));

    // The sidebar is position: fixed, so something else (a margin/padding on the content
    // area) leaves room for it: find it by a left margin/padding equal to the sidebar width.
    function markOffsetElements(aside) {
      clearMarks();
      let w = aside.getBoundingClientRect().width;
      if (w < 100) w = 256;

      const candidates = new Set();
      for (let node = aside; node && node !== root && node.parentElement; node = node.parentElement) {
        const parent = node.parentElement;
        candidates.add(parent);
        for (const sib of parent.children) {
          if (sib === node) continue;
          candidates.add(sib);
          for (const child of sib.children) candidates.add(child);
        }
      }

      let found = 0;
      candidates.forEach((el) => {
        if (el === aside || el.id === BTN_ID) return;
        const cs = getComputedStyle(el);
        const tokens = [];
        if (Math.abs(parseFloat(cs.marginLeft) - w) <= 1) tokens.push('ml');
        if (Math.abs(parseFloat(cs.paddingLeft) - w) <= 1) tokens.push('pl');
        if (tokens.length) { el.setAttribute('data-ptg-off', tokens.join(' ')); found++; }
      });
      if (!found) console.warn('[ptg] No element offsetting the content for the sidebar was found; the content will not widen when collapsed.');
    }

    // Tooltips: labels are hidden while collapsed.
    function syncTitles(aside) {
      aside.querySelectorAll('a, button').forEach((el) => {
        if (collapsed) {
          if (el.hasAttribute('title')) return;
          const t = (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim();
          if (t) { el.setAttribute('title', t); el.setAttribute('data-ptg-title', '1'); }
        } else if (el.hasAttribute('data-ptg-title')) {
          el.removeAttribute('title');
          el.removeAttribute('data-ptg-title');
        }
      });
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

    function ensureButton() {
      if (document.getElementById(BTN_ID)) return;
      const btn = h('button', { id: BTN_ID, type: 'button', onclick: () => {
        collapsed = !collapsed;
        try { localStorage.setItem(STORAGE_KEY, collapsed ? '1' : '0'); } catch (e) { /* ignore */ }
        applyState();
      } });
      btn.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
        'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';
      document.body.appendChild(btn);
    }

    // Keeps everything in place (the site is a single-page app).
    function ensureUI() {
      pending = false;
      const aside = live && document.querySelector(SIDEBAR_SEL);
      if (!aside) return;
      const hadButton = !!document.getElementById(BTN_ID);
      ensureButton();
      const needMarks = window.innerWidth >= BREAKPOINT && !document.querySelector('[data-ptg-off]') &&
        Date.now() - lastMarkTry > 300;
      if (!hadButton || needMarks) {
        noTransition(() => {
          if (needMarks) {
            lastMarkTry = Date.now();
            root.classList.remove('ptg-collapsed'); // measure in the expanded state, then restore
            markOffsetElements(aside);
          }
          applyState();
        });
      } else if (collapsed) {
        syncTitles(aside);
      }
    }

    const schedule = () => { if (!pending) { pending = true; requestAnimationFrame(ensureUI); } };

    return Mod('sidebar', {
      css: CSS,
      listen: [[window, 'resize', schedule]],
      start() {
        live = true;
        try { collapsed = localStorage.getItem(STORAGE_KEY) === '1'; } catch (e) { collapsed = false; }
        lastMarkTry = 0;
        // Its own observer: it watches for the sidebar element, not for thumbnails.
        observer = new MutationObserver(schedule);
        observer.observe(document.body, { childList: true, subtree: true });
        ensureUI();
      },
      stop() {
        live = false;
        if (observer) observer.disconnect();
        observer = null;
        // Undo everything without touching the saved collapsed state.
        collapsed = false;
        const aside = document.querySelector(SIDEBAR_SEL);
        if (aside) syncTitles(aside);
        root.classList.remove('ptg-collapsed', 'ptg-notrans');
        clearMarks();
        const btn = document.getElementById(BTN_ID);
        if (btn) btn.remove();
      },
    });
  })();

  // ---- Keyboard shortcuts popup -------------------------------------------
  // Press a key (default H) to show PMVHaven's shortcuts without digging through
  // Settings > Advanced. Static copy of the settings page list (captured Oct 2026);
  // update SECTIONS if the site changes. Each item: [keys (space separated), description].
  const Shortcuts = (() => {
    const SECTIONS = [
      ['Video Player', [
        ['Space K', 'Play / Pause'], ['F', 'Fullscreen'], ['M', 'Mute / Unmute'], ['J', 'Skip backward'],
        ['L', 'Like video'], ['O', 'Open creator'], ['\u2190 A', 'Seek back 5s'], ['\u2192 D', 'Seek forward 5s'],
        ['\u2191 W', 'Volume up'], ['\u2193 S', 'Volume down'], ['0-9', 'Seek to 0% to 90%'],
      ]],
      ['Playlist', [
        ['N', 'Next video'], ['P', 'Previous video'], ['S', 'Toggle shuffle'], ['L', 'Toggle loop'],
        ['A', 'Toggle autoplay'],
      ]],
      ['PMV-Tok', [
        ['\u2191', 'Previous video'], ['\u2193', 'Next video'], ['Space', 'Play / Pause'], ['M', 'Mute / Unmute'],
      ]],
    ];

    const CSS = `
      .pmvsc-overlay{position:fixed;inset:0;z-index:2147482500;display:flex;align-items:center;
        justify-content:center;padding:16px;background:rgba(0,0,0,.6)}
      .pmvsc-box{width:560px;max-width:100%;max-height:85vh;overflow:auto;padding:16px 18px}
      .pmvsc-title{font-weight:700;font-size:15px;color:#fff;margin-bottom:10px}
      .pmvsc-sec{margin-bottom:12px}
      .pmvsc-sec h4{margin:0 0 4px;font-size:13px;font-weight:500;color:#9ca3af}
      .pmvsc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:2px 16px}
      .pmvsc-box kbd{padding:1px 4px;background:#2a2a2a;border-radius:4px;color:#d1d5db;font:inherit}
      .pmvsc-hint{margin-top:4px;padding-top:10px;border-top:1px solid #2a2a2a;color:#6b7280;font-size:11px}
    `;

    let overlay = null;
    const matches = (e) => normKey(e.key) === Settings.get('shortcutsKey');

    function open() {
      if (overlay) return;
      const box = h('div', { class: 'pmv-box pmvsc-box' },
        h('div', { class: 'pmvsc-title', text: 'Keyboard shortcuts' }),
        SECTIONS.concat(Settings.get('stickyToggle')
          ? [['Toolkit', [[displayKey(Settings.get('stickyKey')), 'Toggle sticky player']]]]
          : []).map(([title, items]) => h('div', { class: 'pmvsc-sec' },
          h('h4', { text: title }),
          h('div', { class: 'pmvsc-grid' }, items.map(([keys, text]) => {
            const span = h('span');
            keys.split(' ').forEach((k, i) => {
              if (i) span.append(' / ');
              span.append(h('kbd', { text: k }));
            });
            span.append(': ' + text);
            return span;
          })))),
        h('div', { class: 'pmvsc-hint',
          text: 'Press ' + displayKey(Settings.get('shortcutsKey')) + ' or Esc, or click outside, to close.' }));
      overlay = h('div', { class: 'pmvsc-overlay', role: 'dialog', 'aria-modal': 'true',
        'aria-label': 'PMVHaven keyboard shortcuts',
        // a click on the dark backdrop (not the box) closes it
        onmousedown: (e) => { if (e.target === overlay) close(); } }, box);
      document.body.appendChild(overlay);
    }

    function close() {
      if (overlay) overlay.remove();
      overlay = null;
    }

    // Capture phase so the key never reaches the site's own shortcut handler.
    function onKey(e) {
      if (overlay) {
        if (e.key === 'Escape' || (matches(e) && !isTyping(e))) { e.preventDefault(); e.stopPropagation(); close(); }
        return;
      }
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || isTyping(e) || !matches(e)) return;
      e.preventDefault();
      e.stopPropagation();
      open();
    }

    return Mod('shortcuts', { css: CSS, listen: [[document, 'keydown', onKey, true]], stop: close });
  })();

  // ---- Keyboard thumbnail navigation (any page with a grid of video cards) ----
  // Arrow keys (configurable) move a selection between cards. Selecting a card fires the
  // mouse events a real hover would, so the site starts the preview, and scrolls it into
  // view. The first press starts from the already hovered card, if any (otherwise the
  // top-left card fully in view). Left/right continue onto the next/previous row at a row's
  // edge. Enter/Space opens the video in this tab; Shift+Enter/Space in a background tab.
  // Esc, a click, the wheel, moving the mouse or leaving the page ends the mode.
  const ThumbNav = (() => {
    const SEL_ATTR = 'data-pmvtn-sel';
    const CARD_SEL = 'a[href^="/video/"][data-video-id]'; // grid cards (video-page cards have no data-video-id)
    const DIRS = { up: 'thumbNavUp', down: 'thumbNavDown', left: 'thumbNavLeft', right: 'thumbNavRight' };
    const LOAD_WAIT_MS = 2500; // how long to wait for "endless scroll" to append more cards
    const MOVE_EXIT_PX = 6; // real mouse movement beyond this ends the mode
    // Pause between leaving the old card and entering the new one. A real mouse crosses the
    // gap between cards, so the site's hover teardown finishes first; sent back to back it can
    // cancel the new preview. Raise if some previews don't start; lower for snappier starts.
    const ENTER_DELAY_MS = 200;
    const IS_MAC = /Mac/i.test(navigator.platform);

    const CSS = `
      /* cards ignore the real pointer while active (a page scrolling under a still mouse
         would start a second preview); our dispatched events are unaffected */
      html.pmvtn-active a[data-video-id]{pointer-events:none !important}
      /* a script can't move the cursor, so hide it; it reappears when the mouse moves */
      html.pmvtn-active,html.pmvtn-active *{cursor:none !important}
      /* mimics the site's hover look: faint orange ring + small lift */
      a[data-pmvtn-sel]{transform:translateY(-4px);border-color:rgba(249,115,22,.6) !important;
        box-shadow:0 0 0 2px rgba(249,115,22,.3),0 10px 25px -5px rgba(249,115,22,.25)}
    `;

    let active = false;
    let selected = null;
    let selectedId = null;
    let routeKey = null;
    let pending = null; // { count } while waiting for more cards to load
    let pendingTimer = 0;
    let enterTimer = 0; // delayed hover-enter for the selected card
    let hovered = null; // card that currently has our simulated hover
    let ptrX = null; // last real pointer position
    let ptrY = null;
    let anchorX = null; // pointer position when the mode started
    let anchorY = null;
    let openingTab = false; // lets the exit events ignore our own synthetic click

    // Any page whose cards carry data-video-id; video pages are excluded (the player owns the
    // keys). With no cards, step() finds no rows and returns false so the keys scroll as usual.
    const normPath = () => location.pathname.replace(/\/+$/, '') || '/';
    const isNavRoute = () => !normPath().startsWith('/video/');
    // Only the search term matters, so endless-scroll URL tweaks (?page=2) don't end the mode.
    const currentRoute = () =>
      isNavRoute() ? normPath() + '|' + (new URLSearchParams(location.search).get('q') || '') : null;

    // ---- Layout ----
    // Rows are rebuilt from the cards' on-screen positions on every key press, so any
    // column count, page size or half-empty last row works.
    function buildRows() {
      const items = [];
      document.querySelectorAll(CARD_SEL).forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width && r.height) items.push({ el, top: r.top, cx: r.left + r.width / 2, h: r.height }); // skips hidden cards
      });
      if (!items.length) return [];
      items.sort((a, b) => a.top - b.top || a.cx - b.cx);
      const tol = items[0].h / 2; // the selected card is lifted a few px; this absorbs it
      const rows = [];
      let rowTop = null;
      for (const it of items) {
        if (rowTop === null || it.top - rowTop > tol) { rows.push([]); rowTop = it.top; }
        rows[rows.length - 1].push(it);
      }
      rows.forEach((row) => row.sort((a, b) => a.cx - b.cx));
      return rows;
    }

    // -> { el } or { el: null, atBottom }; `wrapped` = left/right landed on a different row.
    function neighbour(rows, cur, dir) {
      let ri = -1;
      let ci = -1;
      rows.forEach((row, i) => {
        const j = row.findIndex((c) => c.el === cur);
        if (j > -1) { ri = i; ci = j; }
      });
      if (ri < 0) return { el: null };
      if (dir === 'left' || dir === 'right') {
        const delta = dir === 'left' ? -1 : 1;
        const next = rows[ri][ci + delta];
        if (next) return { el: next.el };
        const other = rows[ri + delta]; // edge of the row: continue on the neighbouring row, if any
        if (!other) return { el: null };
        return { el: (dir === 'right' ? other[0] : other[other.length - 1]).el, wrapped: true };
      }
      const target = rows[ri + (dir === 'up' ? -1 : 1)];
      if (!target) return { el: null, atBottom: dir === 'down' };
      const cx = rows[ri][ci].cx;
      return { el: target.reduce((a, c) => (Math.abs(c.cx - cx) < Math.abs(a.cx - cx) ? c : a)).el };
    }

    // ---- Simulated hover (CSS :hover can't be faked, so send the mouse events) ----
    // Sent to the preview box and the card so a handler on either one fires.
    function fire(type, target, related, bubbles) {
      const r = target.getBoundingClientRect();
      target.dispatchEvent(new MouseEvent(type, {
        bubbles, cancelable: true, composed: true, view: window,
        clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, relatedTarget: related || null,
      }));
    }
    const previewOf = (card) => card.querySelector(':scope > .aspect-video') || card;

    function fireEnter(card) {
      const p = previewOf(card);
      fire('mouseover', p, null, true);
      fire('mouseenter', card, null, false);
      if (p !== card) fire('mouseenter', p, null, false);
      fire('mousemove', p, null, true);
    }

    function fireLeave(card) {
      const p = previewOf(card);
      fire('mouseout', p, null, true);
      if (p !== card) fire('mouseleave', p, null, false);
      fire('mouseleave', card, null, false);
    }

    // ---- Selection ----
    // First press lands on the top-left card fully on screen (a card cut off by the scroll
    // position is skipped); falls back to the first partly visible card, then the first card.
    function firstInView(rows) {
      const vh = window.innerHeight;
      const cards = rows.flat().map((c) => ({ el: c.el, r: c.el.getBoundingClientRect() }));
      const hit = cards.find(({ r }) => r.top >= -1 && r.bottom <= vh + 1) ||
        cards.find(({ r }) => r.bottom > 0 && r.top < vh) || cards[0];
      return hit.el;
    }

    function reveal(card, center) {
      const r = card.getBoundingClientRect();
      if (center || r.top < 0 || r.bottom > window.innerHeight) {
        card.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      }
    }

    function endHover() {
      clearTimeout(enterTimer);
      enterTimer = 0;
      if (hovered && hovered.isConnected) fireLeave(hovered);
      hovered = null;
    }

    function select(card, center) {
      if (selected && selected !== card) selected.removeAttribute(SEL_ATTR);
      endHover(); // leave the old card now, enter the new one after a short pause
      selected = card;
      selectedId = card.dataset.videoId || null;
      card.setAttribute(SEL_ATTR, '');
      reveal(card, center); // scroll first so the synthetic events carry real coordinates
      // Debounced: while an arrow key is held, only the card you stop on starts a preview.
      enterTimer = setTimeout(() => {
        enterTimer = 0;
        // (selected may have been swapped for a re-rendered copy of the same video)
        if (!active || !selected || !selected.isConnected || selected.dataset.videoId !== card.dataset.videoId) return;
        hovered = selected;
        fireEnter(selected);
      }, ENTER_DELAY_MS);
    }

    function cancelPending() {
      pending = null;
      clearTimeout(pendingTimer);
      pendingTimer = 0;
    }

    function exit() {
      if (!active) return;
      active = false;
      cancelPending();
      endHover();
      document.querySelectorAll('[' + SEL_ATTR + ']').forEach((el) => el.removeAttribute(SEL_ATTR));
      selected = null;
      selectedId = null;
      document.documentElement.classList.remove('pmvtn-active');
    }

    // Down on the last row: jump to the page bottom so the site's loader fires, then continue
    // once new cards appear. If nothing arrives (paginated results), scroll back to the selection.
    function requestMore() {
      pending = { count: document.querySelectorAll(CARD_SEL).length };
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
      pendingTimer = setTimeout(() => {
        pendingTimer = 0;
        if (!pending) return;
        pending = null;
        if (active && selected && selected.isConnected) reveal(selected, true);
      }, LOAD_WAIT_MS);
    }

    // ---- Keys ----
    const dialogOpen = () => !!document.querySelector('.pmvsc-overlay, #pmvs-panel:not([hidden]), .pmvbl-pop');
    const dirOf = (e) => Object.keys(DIRS).find((d) => Settings.get(DIRS[d]) === normKey(e.key)) || null;

    // A card that already has a hover: the real mouse is over it, or a simulated hover (Vimium) marked it.
    const hoveredCard = (rows) =>
      (rows.flat().find((c) => c.el.matches(':hover') || c.el.hasAttribute('data-pmvwl-hover')) || {}).el || null;

    // Returns true when the key was used.
    function step(dir) {
      cancelPending();
      const rows = buildRows();
      if (!rows.length) return false;
      let adopted = false;
      if (!active) {
        const cur = hoveredCard(rows); // read before activating: that disables pointer events on cards
        active = true;
        routeKey = currentRoute();
        anchorX = ptrX;
        anchorY = ptrY;
        document.documentElement.classList.add('pmvtn-active');
        if (!cur) { select(firstInView(rows), false); return true; }
        // Start from the already hovered card; mark it as ours so the move below ends its hover.
        selected = cur;
        selectedId = cur.dataset.videoId || null;
        cur.setAttribute(SEL_ATTR, '');
        hovered = cur;
        adopted = true;
      } else if (!selected || !selected.isConnected || !selected.getBoundingClientRect().width) {
        select(firstInView(rows), false);
        return true;
      }
      const res = neighbour(rows, selected, dir);
      if (res.el) select(res.el, dir === 'up' || dir === 'down' || !!res.wrapped);
      else if (res.atBottom) requestMore();
      else if (adopted) select(selected, false); // no neighbour that way: keep the preview going
      return true;
    }

    // Enter/Space. Plain: same tab via the site's router. Shift: a background tab, opened with a
    // throwaway <a target="_blank"> and a Ctrl/Cmd click; the card's own href keeps ?from=...
    function openSelected(newTab) {
      const card = selected;
      if (!card || !card.isConnected) return;
      if (!newTab) { card.click(); return; } // the window-level click listener ends nav mode
      const a = h('a', { href: card.href, target: '_blank', rel: 'noopener', style: 'display:none' });
      document.body.appendChild(a);
      openingTab = true;
      try {
        a.dispatchEvent(new MouseEvent('click', {
          bubbles: true, cancelable: true, view: window, ctrlKey: !IS_MAC, metaKey: IS_MAC,
        }));
      } finally {
        openingTab = false;
        a.remove();
      }
    }

    function onKey(e) {
      if (active && currentRoute() !== routeKey) exit();
      if (!isNavRoute() || e.ctrlKey || e.altKey || e.metaKey || isTyping(e) || dialogOpen()) return;
      if (active && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); exit(); return; }
      const dir = dirOf(e);
      if (dir) {
        if (step(dir)) { e.preventDefault(); e.stopPropagation(); } // keep the site's handlers and page scrolling out
      } else if (active && selected && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault(); // stops Space scrolling the page / Enter hitting a focused button
        e.stopPropagation();
        if (!e.repeat) openSelected(e.shiftKey); // ignore key repeat so a held key can't spawn many tabs
      }
    }

    function onMouseMove(e) {
      if (!e.isTrusted) return; // ignore our own and Vimium's synthetic moves
      if (active && (anchorX === null || Math.hypot(e.clientX - anchorX, e.clientY - anchorY) > MOVE_EXIT_PX)) exit();
      ptrX = e.clientX;
      ptrY = e.clientY;
    }

    // Shared observer: called (throttled) on every DOM change.
    function scan() {
      if (!active) return;
      if (currentRoute() !== routeKey) { exit(); return; }
      if (!selected || !selected.isConnected) {
        // Vue re-rendered the list: find the same video again, otherwise give up.
        const again = selectedId ? document.querySelector(`a[href^="/video/"][data-video-id="${selectedId}"]`) : null;
        if (!again) { exit(); return; }
        selected = again;
        again.setAttribute(SEL_ATTR, '');
      }
      if (pending && document.querySelectorAll(CARD_SEL).length > pending.count) step('down'); // more cards arrived
    }

    return Mod('thumbNav', {
      css: CSS,
      scan,
      listen: [
        [document, 'keydown', onKey, true],
        [window, 'mousemove', onMouseMove, true],
        [window, 'mousedown click wheel touchstart', () => { if (!openingTab) exit(); }, { capture: true, passive: true }],
      ],
      stop: exit,
    });
  })();

  // =========================================================================
  // 3. SETTINGS UI (generated from SCHEMA)
  // =========================================================================
  const UI = (() => {
    const CSS = `
      #pmvs-gear{position:fixed;right:16px;bottom:72px;z-index:2147482000;width:36px;height:36px;padding:0;
        display:flex;align-items:center;justify-content:center;border-radius:9999px;cursor:pointer;
        border:1px solid rgba(255,255,255,.1);background:rgba(0,0,0,.8);color:#fff;opacity:.45;
        transition:opacity .15s,color .15s,border-color .15s}
      #pmvs-gear:hover,#pmvs-gear:focus-visible,#pmvs-gear[aria-expanded="true"]{opacity:1;color:#fb923c;
        border-color:rgba(251,146,60,.5)}
      #pmvs-gear svg{width:18px;height:18px}
      #pmvs-panel{position:fixed;right:16px;bottom:120px;z-index:2147482001;width:340px;max-width:calc(100vw - 32px);
        max-height:calc(100vh - 140px);overflow:auto;padding:14px}
      #pmvs-panel[hidden]{display:none !important}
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
      .pmvs-txt small:empty{display:none}
      .pmvs-opts .pmvs-txt b{font-weight:500;color:#e5e5e5}
      .pmvs-row.pmvs-off{opacity:.4;cursor:not-allowed}
      .pmvs-keybtn{flex:none;min-width:36px;padding:3px 8px;border-radius:6px;border:1px solid #3a3a3a;
        background:#2a2a2a;color:#fff;font:inherit;font-weight:600;cursor:pointer}
      .pmvs-keybtn:hover{border-color:#555}
      .pmvs-keybtn.pmvs-capturing{border-color:#f97316;color:#fb923c}
      .pmvs-keybtn:disabled,.pmvs-keyreset:disabled{cursor:not-allowed}
      .pmvs-keyreset{flex:none;margin-left:auto;padding:2px 8px;border-radius:6px;border:1px solid #3a3a3a;
        background:transparent;color:#9ca3af;font:inherit;font-size:11px;cursor:pointer}
      .pmvs-keyreset:hover{color:#fff;border-color:#555}
      .pmvs-foot{display:flex;align-items:center;justify-content:space-between;margin-top:6px;padding-top:10px;
        border-top:1px solid #2a2a2a;color:#6b7280;font-size:11px}
    `;

    const GEAR_ICON =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" ' +
      'stroke-linejoin="round" aria-hidden="true"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/>' +
      '<circle cx="12" cy="12" r="3"/></svg>';

    let gear = null;
    let panel = null;
    let isOpen = false;
    const rows = new Map(); // setting key -> { input, row, requires, parent, sync?, aux? }

    // A row with an on/off switch (a feature or a boolean option).
    function toggleRow(o) {
      const input = h('input', { type: 'checkbox', onchange: () => Settings.set(o.key, input.checked) });
      const row = h('label', { class: 'pmvs-row', title: o.desc }, input, h('span', { class: 'pmvs-sw' }),
        h('span', { class: 'pmvs-txt' }, h('b', { text: o.title || o.label })));
      rows.set(o.key, { input, row, requires: o.requires, parent: o.parent });
      return row;
    }

    // A row whose control is a "press a key" button. A key that another entry already uses is refused.
    function keyRow(o) {
      const btn = h('button', { type: 'button', class: 'pmvs-keybtn' });
      const small = h('small'); // brief messages only
      const reset = o.resettable && h('button', { type: 'button', class: 'pmvs-keyreset', text: 'Reset',
        title: 'Reset to ' + displayKey(Settings.getDefault(o.key)) });
      const row = h('div', { class: 'pmvs-row', title: o.desc }, btn,
        h('span', { class: 'pmvs-txt' }, h('b', { text: o.label }), small), reset);

      let noteTimer = 0;
      const tryAssign = (newKey) => {
        const clash = KEY_ROLES.find((r) => r.key !== o.key && Settings.get(r.key) === newKey);
        if (clash) {
          small.textContent = displayKey(newKey) + ' is already used for ' + clash.role + '.';
          clearTimeout(noteTimer);
          noteTimer = setTimeout(() => { small.textContent = ''; }, 2500);
        } else {
          Settings.set(o.key, newKey);
        }
      };
      const show = () => {
        btn.textContent = displayKey(Settings.get(o.key));
        if (reset) reset.style.visibility = Settings.get(o.key) === Settings.getDefault(o.key) ? 'hidden' : '';
      };

      let stop = null;
      const finish = () => {
        if (stop) { stop(); stop = null; }
        btn.classList.remove('pmvs-capturing');
        btn.blur(); // so a Space/Enter keyup can't re-trigger the button
        show();
      };
      btn.addEventListener('click', () => {
        if (stop) { finish(); return; }
        btn.textContent = 'Press a key\u2026';
        btn.classList.add('pmvs-capturing');
        // Window capture runs before every document-level handler, so the pressed key is only ours.
        const unKey = bind(window, 'keydown', (e) => {
          if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key)) return;
          e.preventDefault();
          e.stopImmediatePropagation();
          if (!(e.key === 'Escape' || e.key === 'Tab' || e.ctrlKey || e.altKey || e.metaKey)) tryAssign(normKey(e.key));
          finish();
        }, true);
        const unDown = bind(window, 'mousedown', (e) => { if (e.target !== btn) finish(); }, true);
        stop = () => { unKey(); unDown(); };
      });
      if (reset) reset.addEventListener('click', () => { tryAssign(Settings.getDefault(o.key)); show(); });

      rows.set(o.key, { input: btn, row, requires: o.requires, parent: o.parent, sync: show, aux: reset });
      return row;
    }

    function build() {
      const close = () => setOpen(false);
      panel = h('div', { id: 'pmvs-panel', class: 'pmv-box', hidden: '', role: 'dialog',
        'aria-label': 'PMVHaven Toolkit settings' },
        h('div', { class: 'pmvs-head' }, h('div', { class: 'pmvs-title', text: 'PMVHaven Toolkit' }),
          h('button', { type: 'button', class: 'pmvs-x', text: '\u00d7', 'aria-label': 'Close settings', onclick: close })),
        h('p', { class: 'pmvs-note', text: 'Changes apply immediately; no reload needed.' }),
        SCHEMA.map((f) => h('div', { class: 'pmvs-feature' }, toggleRow(f),
          f.options.length && h('div', { class: 'pmvs-opts' },
            // Sub-options are greyed out while their feature (or `requires`) is off.
            f.options.map((o) => (o.type === 'key' ? keyRow : toggleRow)({ ...o, parent: f.key }))))),
        h('div', { class: 'pmvs-foot' },
          h('button', { type: 'button', class: 'pmv-btn', text: 'Reset to defaults', onclick: () => Settings.reset() }),
          h('span', { text: 'v' + VERSION })));
      isolateKeys(panel, (e) => { if (e.key === 'Escape') close(); });
      document.body.appendChild(panel);
    }

    function refresh() {
      for (const [key, r] of rows) {
        if (r.sync) r.sync();
        else r.input.checked = Settings.get(key);
        const off = !!((r.parent && !Settings.get(r.parent)) || (r.requires && !Settings.get(r.requires)));
        r.input.disabled = off;
        if (r.aux) r.aux.disabled = off;
        r.row.classList.toggle('pmvs-off', off);
      }
    }

    let unOpen = [];
    function setOpen(open) {
      isOpen = open;
      panel.hidden = !open;
      gear.setAttribute('aria-expanded', String(open));
      unOpen.forEach((f) => f());
      unOpen = [];
      if (open) {
        refresh();
        unOpen = [
          bind(document, 'mousedown', (e) => { if (!panel.contains(e.target) && !gear.contains(e.target)) setOpen(false); }, true),
          bind(document, 'keydown', (e) => { if (e.key === 'Escape') setOpen(false); }, true),
        ];
      }
    }

    return {
      mount() {
        addStyle('pmvs-style', CSS);
        gear = h('button', { id: 'pmvs-gear', type: 'button', title: 'PMVHaven Toolkit settings',
          'aria-label': 'PMVHaven Toolkit settings', 'aria-expanded': 'false', onclick: () => setOpen(!isOpen) });
        gear.innerHTML = GEAR_ICON;
        document.body.appendChild(gear);
        build();
        refresh();
      },
      refresh() { if (panel) refresh(); },
    };
  })();

  // =========================================================================
  // 4. BOOT
  // =========================================================================
  const MODULES = [Timestamps, StickyToggle, WatchLater, Blacklist, Sidebar, Shortcuts, ThumbNav];
  const running = new Set();
  let domReady = false;

  // Start/stop each module to match the settings. Safe to call repeatedly.
  function sync() {
    for (const m of MODULES) {
      const want = Settings.get(m.key) && (!m.needsDom || domReady);
      try {
        if (want && !running.has(m)) { m.enable(); running.add(m); }
        else if (!want && running.has(m)) { m.disable(); running.delete(m); }
        if (running.has(m) && m.update) m.update();
      } catch (e) {
        console.error(LOG, m.key, 'failed', e);
      }
    }
    UI.refresh();
  }

  addStyle('pmv-base-style', BASE_CSS);
  Settings.load();
  Settings.onChange(sync);
  sync(); // document-start: only the modules that don't need the DOM

  onReady(() => {
    domReady = true;
    UI.mount();
    sync();
  });

  // Keep several open tabs in step.
  window.addEventListener('storage', (e) => { if (e.key === Settings.storageKey) Settings.reload(); });
})();
