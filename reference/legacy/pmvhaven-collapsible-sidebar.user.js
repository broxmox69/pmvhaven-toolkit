// ==UserScript==
// @name         PMVHaven - collapsible sidebar
// @namespace    local.pmvhaven.collapsible-sidebar
// @version      1.0
// @description  Adds a toggle button that collapses the left nav bar to icons only (desktop widths).
// @match        https://pmvhaven.com/*
// @match        https://www.pmvhaven.com/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  // ---- Settings ------------------------------------------------------------
  // Width (px) at and above which the site shows the sidebar. Below this the
  // site hides it and shows its hamburger menu, so this script stays out of the
  // way. 1024 is Tailwind's "lg" breakpoint; change it if your hamburger
  // appears at a different window width.
  const BREAKPOINT = 1024;
  const COLLAPSED_WIDTH = 64; // px, icon-only rail
  const STORAGE_KEY = 'pmvhaven-sidebar-collapsed';
  // --------------------------------------------------------------------------

  const SIDEBAR_SEL = 'aside.sidebar-container';
  const BTN_ID = 'ptg-toggle';
  const root = document.documentElement;
  const A = 'html.ptg-collapsed aside.sidebar-container';

  const css = `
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

  const style = document.createElement('style');
  style.id = 'ptg-style';
  style.textContent = css;
  document.head.appendChild(style);

  // ---- State ---------------------------------------------------------------
  let collapsed = false;
  try { collapsed = localStorage.getItem(STORAGE_KEY) === '1'; } catch (e) { /* ignore */ }

  function noTransition(fn) {
    root.classList.add('ptg-notrans');
    fn();
    void root.offsetWidth; // flush styles while transitions are off
    requestAnimationFrame(() => root.classList.remove('ptg-notrans'));
  }

  // ---- Find the element(s) that reserve space for the fixed sidebar --------
  // The sidebar is position: fixed, so something else (a margin or padding on
  // the content area) must be leaving room for it. Find it by looking for a
  // left margin/padding equal to the sidebar's expanded width.
  function markOffsetElements(aside) {
    document.querySelectorAll('[data-ptg-off]').forEach(el => el.removeAttribute('data-ptg-off'));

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
    candidates.forEach(el => {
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

  // ---- Tooltips (labels are hidden when collapsed) -------------------------
  function syncTitles(aside) {
    aside.querySelectorAll('a, button').forEach(el => {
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

  // ---- Button --------------------------------------------------------------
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

  // ---- Keep everything in place (the site is a single-page app) ------------
  let lastMarkTry = 0;
  function ensureUI() {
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

  let pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; ensureUI(); });
  }

  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('resize', schedule);
  ensureUI();
})();
