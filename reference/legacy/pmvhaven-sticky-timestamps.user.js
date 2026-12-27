// ==UserScript==
// @name         PMVHaven - timestamp click tweaks (sticky scroll + pause)
// @namespace    pmvhaven-userscripts
// @version      0.2.0
// @description  Clicking a comment timestamp no longer scrolls the page up while the sticky player is on, and can optionally leave the video paused at that timestamp.
// @match        https://pmvhaven.com/*
// @match        https://www.pmvhaven.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  // ---- Config -------------------------------------------------------------
  const GUARD_MS = 1000; // how long after a timestamp click page scrolling is suppressed
  const PAUSE_ON_TIMESTAMP = true;      // true = video seeks to the timestamp but stays paused
  const PAUSE_ONLY_WHEN_STICKY = false; // true = only pause when sticky mode is on
  const VIDEO_SEL = '.hls-player-content video';
  const TIMESTAMP_SEL = '.timestamp-link';
  // The sticky button's tooltip is the only reliable "sticky is on" signal in the DOM.
  const STICKY_ON_SEL = '.hls-player-content button[title="Exit sticky mode"]';

  // ---- State --------------------------------------------------------------
  let guardUntil = 0;
  let guardY = 0;
  const guarding = () => performance.now() < guardUntil;

  const origWinScrollTo = window.scrollTo;

  // ---- Block programmatic page scrolling during the guard window ----------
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

  ['scrollTo', 'scroll', 'scrollBy'].forEach((n) => wrap(window, n, false));
  wrap(Element.prototype, 'scrollIntoView', false);
  ['scrollTo', 'scroll', 'scrollBy'].forEach((n) => wrap(Element.prototype, n, true));

  // ---- Fallback: undo any scroll that slipped past the wrappers -----------
  // (e.g. the site assigning scrollTop directly)
  window.addEventListener('scroll', () => {
    if (guarding() && Math.abs(window.scrollY - guardY) > 2) {
      origWinScrollTo.call(window, { top: guardY, left: window.scrollX, behavior: 'instant' });
    }
  }, true);

  // Real user scrolling always wins: end the guard on any manual input.
  ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach((t) =>
    window.addEventListener(t, () => { guardUntil = 0; }, { capture: true, passive: true })
  );

  // ---- Pause after seek ---------------------------------------------------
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

  // ---- Timestamp clicks ---------------------------------------------------
  // Capture phase so we run before the site's own handler.
  document.addEventListener('click', (e) => {
    const t = e.target;
    if (!(t instanceof Element) || !t.closest(TIMESTAMP_SEL)) return;
    const sticky = !!document.querySelector(STICKY_ON_SEL);
    if (sticky) {
      guardY = window.scrollY;
      guardUntil = performance.now() + GUARD_MS;
    }
    if (PAUSE_ON_TIMESTAMP && (sticky || !PAUSE_ONLY_WHEN_STICKY)) pauseAfterSeek();
  }, true);
})();
