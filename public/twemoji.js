// Twemoji: every Unicode emoji on the page is drawn with the Twemoji pictures (served from /twemoji/, so no outside request).
// Twemoji graphics: Copyright 2019 Twitter, Inc and other contributors, CC-BY 4.0 (credit is in Settings > About).
// Text boxes keep the real characters; everything else gets a picture whose alt text is the emoji, so copying still works.
(() => {
  'use strict';
  const RE = /[\u{1F1E6}-\u{1F1FF}]{2}|[0-9#*]️?⃣|\p{Extended_Pictographic}(?:️|[\u{1F3FB}-\u{1F3FF}])?(?:‍\p{Extended_Pictographic}(?:️|[\u{1F3FB}-\u{1F3FF}])?)*/gu;
  const SKIP = 'textarea, input, select, script, style, noscript, svg, [contenteditable=""], [contenteditable="true"], .cin-hl, .no-twemoji';
  const fileFor = (s) => {
    const raw = s.indexOf('‍') < 0 ? s.replace(/️/g, '') : s;
    return [...raw].map((c) => c.codePointAt(0).toString(16)).join('-');
  };
  let have = null;   // the names of the pictures that exist (list.txt); until it arrives every emoji is tried
  const known = (em) => !have || have.has(fileFor(em));
  function img(em) {
    if (!known(em)) return document.createTextNode(em);
    const i = document.createElement('img');
    i.className = 'twemoji';
    i.alt = em;
    i.draggable = false;
    i.decoding = 'async';
    i.loading = 'lazy';   // the picker has about 1900 of them, so only the ones in view are fetched
    i.src = '/twemoji/' + fileFor(em) + '.svg';
    i.onerror = () => { i.replaceWith(document.createTextNode(em)); };   // no picture for it: show the plain character
    return i;
  }
  function fix(text) {
    const node = text;
    const s = node.nodeValue;
    if (!s || s.length > 20000) return;
    RE.lastIndex = 0;
    let m, last = 0, frag = null;
    while ((m = RE.exec(s))) {
      const em = m[0];
      const cp = em.codePointAt(0);
      // plain symbols like (c) (tm) and arrows are only emoji when they carry the emoji marker
      if ([...em].length === 1 && cp < 0x2300 && !/^[\u{1F000}-\u{1FFFF}]/u.test(em) && cp !== 0x203C && cp !== 0x2049) continue;
      if (!frag) frag = document.createDocumentFragment();
      if (m.index > last) frag.append(s.slice(last, m.index));
      frag.append(img(em));
      last = m.index + em.length;
    }
    if (!frag) return;
    if (last < s.length) frag.append(s.slice(last));
    node.replaceWith(frag);
  }
  function scan(root) {
    if (root.nodeType === 3) { if (!(root.parentElement && root.parentElement.closest(SKIP))) fix(root); return; }
    if (root.nodeType !== 1 || root.closest(SKIP)) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement && n.parentElement.closest(SKIP) ? NodeFilter.FILTER_REJECT : /[^\u0000-¨]/.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
    const list = [];
    while (w.nextNode()) list.push(w.currentNode);
    for (const n of list) fix(n);
  }
  let queue = new Set(), timer = 0;
  const run = () => { timer = 0; const q = queue; queue = new Set(); for (const n of q) if (n.isConnected) scan(n); };
  const later = (n) => { queue.add(n); if (!timer) timer = requestAnimationFrame(run); };
  new MutationObserver((list) => {
    for (const r of list) {
      if (r.type === 'characterData') later(r.target);
      else for (const n of r.addedNodes) if (n.nodeType === 1 || n.nodeType === 3) later(n);
    }
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  // Twemoji can draw every emoji, so the picker no longer hides the newest ones
  window.PH_EMOJI_CAN = (em) => known(em);
  const start = () => scan(document.body);
  const go = () => { if (document.body) start(); else document.addEventListener('DOMContentLoaded', start); };
  fetch('/twemoji/list.txt').then((r) => r.text()).then((t) => { have = new Set(t.trim().split(/\s+/)); }).catch(() => {}).then(go);
  window.PHTW = { scan };
})();
