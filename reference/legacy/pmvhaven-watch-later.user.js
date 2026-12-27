// ==UserScript==
// @name         PMVHaven - Watch Later button on thumbnails
// @namespace    pmvhaven-userscripts
// @version      0.1.1
// @description  Replaces the hover "favourite" button on video thumbnails with a Watch Later toggle (and adds it to video-page thumbnails).
// @match        https://pmvhaven.com/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  // ---- Config -------------------------------------------------------------
  const ALWAYS_SHOW_WHEN_SAVED = false; // true = purple "saved" buttons stay visible without hovering
  const API = '/api/user/watch-later';

  // ---- State --------------------------------------------------------------
  // Maps any known id (_id or oldId) -> canonical _id of videos in watch later
  let saved = new Map();
  let refreshing = null;
  let lastRefresh = 0;
  let lastHref = location.href;
  let pageLimit = 100;

  // ---- Styles -------------------------------------------------------------
  const css = `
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
    ${ALWAYS_SHOW_WHEN_SAVED ? '.pmvwl-btn.pmvwl-on{opacity:1;pointer-events:auto;}' : ''}

    .pmvwl-toast{
      position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483647;
      padding:10px 16px;border-radius:8px;background:#2A1A3A;color:#e9d5ff;
      border:1px solid rgba(168,85,247,.5);font:14px/1.3 system-ui,sans-serif;
      box-shadow:0 8px 24px rgba(0,0,0,.5);
    }
  `;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  // Lucide "clock" icon (same as the video page's watch-later button)
  const ICON =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true" fill="none" ' +
    'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<circle class="pmvwl-face" cx="12" cy="12" r="10"></circle><path d="M12 6v6l4 2"></path></svg>';

  // ---- Helpers ------------------------------------------------------------
  const ID_RE = /_([0-9a-f]{24})(?:[/?#]|$)/i;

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

  // ---- API ----------------------------------------------------------------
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

  // ---- DOM ----------------------------------------------------------------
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
    const on = isSaved(cardIds(card).all);
    if (btn.classList.contains('pmvwl-on') !== on) {
      btn.classList.toggle('pmvwl-on', on);
      btn.title = on ? 'Remove from watch later' : 'Save to watch later';
      btn.setAttribute('aria-pressed', String(on));
    }
  }

  function syncAll() {
    document.querySelectorAll('.pmvwl-btn').forEach(syncBtn);
  }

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

  let timer = null;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(scan, 80);
  };

  new MutationObserver(schedule).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['href', 'data-video-id'],
  });

  // Simulated hover (e.g. Vimium/VimiumC "LinkHints.activateHover") dispatches
  // synthetic mouse events, which never trigger CSS :hover. Mirror them with a
  // data attribute that the stylesheet treats like :hover.
  const HOVER_ATTR = 'data-pmvwl-hover';
  const CARD_SEL = 'a[href^="/video/"]';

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

  ['mouseover', 'mouseenter'].forEach((t) => document.addEventListener(t, onEnter, true));
  ['mouseout', 'mouseleave'].forEach((t) => document.addEventListener(t, onLeave, true));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') clearHover(null);
  }, true);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - lastRefresh > 10000) refreshList();
  });

  refreshList();
  scan();
})();
