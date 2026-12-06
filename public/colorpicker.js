// Phosphor's own color picker. It takes over every <input type="color"> in the app: clicking one opens this picker instead of the browser's,
// and the input keeps working as before (its value is a #rrggbb text, and it fires "input" and "change" events when the color changes).
(() => {
  'use strict';
  const RECENT_KEY = 'ph-recent-colors';
  const PALETTE = ['#ff9b3d', '#ffb066', '#f4511e', '#ff6b6b', '#ff5fa8', '#d946ef', '#a78bfa', '#6366f1', '#3b82f6', '#0ea5e9', '#22d3ee', '#14b8a6', '#34d399', '#84cc16', '#facc15', '#fbbf24',
    '#ffffff', '#e5e7eb', '#9ca3af', '#6b7280', '#374151', '#1f2937', '#111827', '#000000'];

  // ---------- color math ----------
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const hex2rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const rgb2hex = (r, g, b) => '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
  function rgb2hsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0;
    if (d) h = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, mx ? d / mx : 0, mx];
  }
  function hsv2rgb(h, s, v) {
    const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
    return [f(5) * 255, f(3) * 255, f(1) * 255];
  }
  const isHex = (t) => /^#[0-9a-fA-F]{6}$/.test(t);
  const expand = (t) => { t = String(t).trim(); if (/^#?[0-9a-fA-F]{3}$/.test(t)) { t = t.replace('#', ''); return '#' + [...t].map((c) => c + c).join('').toLowerCase(); } if (/^[0-9a-fA-F]{6}$/.test(t)) return '#' + t.toLowerCase(); return isHex(t) ? t.toLowerCase() : null; };
  const recents = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').filter(isHex).slice(0, 10); } catch (e) { return []; } };
  const remember = (hex) => { try { localStorage.setItem(RECENT_KEY, JSON.stringify([hex, ...recents().filter((c) => c !== hex)].slice(0, 10))); } catch (e) { /* no storage: fine */ } };

  const el = (tag, cls, attrs) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const [k, v] of Object.entries(attrs || {})) { if (k === 'text') e.textContent = v; else e.setAttribute(k, v); } return e; };

  let open = null; // { input, root, close }

  function openPicker(input) {
    if (open) open.close();
    const start = isHex(input.value) ? input.value.toLowerCase() : '#ff9b3d';
    let [r, g, b] = hex2rgb(start);
    let [hh, ss, vv] = rgb2hsv(r, g, b);

    const root = el('div', 'cp', { role: 'dialog', 'aria-label': 'Color picker' });
    const sv = el('div', 'cp-sv', { tabindex: '0', 'aria-label': 'Saturation and brightness (arrow keys move it)' });
    const svDot = el('i', 'cp-dot');
    sv.append(svDot);
    const hue = el('div', 'cp-hue', { tabindex: '0', 'aria-label': 'Hue (arrow keys move it)' });
    const hueDot = el('i', 'cp-hdot');
    hue.append(hueDot);
    const swatch = el('div', 'cp-now');
    const was = el('button', 'cp-was', { type: 'button', title: 'Go back to the first color', 'aria-label': 'Go back to the first color' });
    was.style.background = start;
    const hexIn = el('input', 'cp-hex', { type: 'text', maxlength: '7', spellcheck: 'false', 'aria-label': 'Hex color' });
    const rgbIn = ['R', 'G', 'B'].map((l) => { const i = el('input', 'cp-num', { type: 'number', min: '0', max: '255', 'aria-label': l }); return i; });
    const eye = el('button', 'cp-eye', { type: 'button', title: 'Pick a color from the screen', 'aria-label': 'Pick a color from the screen' });
    eye.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m2 22 1-1h3l9-9"/><path d="M3 21v-3l9-9"/><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z"/></svg>';
    if (!window.EyeDropper) eye.hidden = true;
    const done = el('button', 'btn pri sm cp-done', { type: 'button', text: 'Done' });
    const swRow = el('div', 'cp-sw');
    const recentRow = el('div', 'cp-sw');
    const recentLbl = el('div', 'cp-lbl', { text: 'Recent' });

    const hex = () => rgb2hex(r, g, b);
    const emit = (final) => {
      const h = hex();
      if (input.value.toLowerCase() !== h) {
        input.value = h;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (final) input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    function paint(skipText) {
      const pure = rgb2hex(...hsv2rgb(hh, 1, 1));
      sv.style.background = 'linear-gradient(to top,#000,rgba(0,0,0,0)),linear-gradient(to right,#fff,rgba(255,255,255,0)),' + pure;
      svDot.style.left = ss * 100 + '%';
      svDot.style.top = (1 - vv) * 100 + '%';
      svDot.style.background = hex();
      hueDot.style.left = (hh / 360) * 100 + '%';
      hueDot.style.background = pure;
      swatch.style.background = hex();
      if (!skipText) { hexIn.value = hex(); rgbIn.forEach((i, k) => (i.value = String(Math.round([r, g, b][k])))); }
      for (const s of root.querySelectorAll('.cp-s')) s.classList.toggle('on', s.dataset.c === hex());
    }
    const fromHsv = (skipText) => { [r, g, b] = hsv2rgb(hh, ss, vv); paint(skipText); emit(false); };
    const fromHex = (h) => { [r, g, b] = hex2rgb(h); [hh, ss, vv] = rgb2hsv(r, g, b); if (ss === 0 || vv === 0) hh = hh || 0; paint(); emit(false); };

    // dragging in the square and along the hue bar
    const drag = (area, move) => {
      area.addEventListener('pointerdown', (e) => {
        area.setPointerCapture(e.pointerId);
        const go = (ev) => { const rc = area.getBoundingClientRect(); move(clamp((ev.clientX - rc.left) / rc.width, 0, 1), clamp((ev.clientY - rc.top) / rc.height, 0, 1)); };
        go(e);
        const mv = (ev) => go(ev);
        const up = () => { area.removeEventListener('pointermove', mv); area.removeEventListener('pointerup', up); area.removeEventListener('pointercancel', up); emit(true); };
        area.addEventListener('pointermove', mv);
        area.addEventListener('pointerup', up);
        area.addEventListener('pointercancel', up);
        e.preventDefault();
      });
    };
    drag(sv, (x, y) => { ss = x; vv = 1 - y; fromHsv(); });
    drag(hue, (x) => { hh = x * 360 - 0.0001 < 0 ? 0 : Math.min(359.99, x * 360); fromHsv(); });
    // arrow keys for people who do not use a mouse
    const keys = (area, fn) => area.addEventListener('keydown', (e) => {
      const st = e.shiftKey ? 0.1 : 0.02;
      const d = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[e.key];
      if (!d) return;
      e.preventDefault();
      fn(d[0], d[1]);
    });
    keys(sv, (dx, dy) => { ss = clamp(ss + dx, 0, 1); vv = clamp(vv - dy, 0, 1); fromHsv(); });
    keys(hue, (dx) => { hh = clamp(hh + dx * 360, 0, 359.99); fromHsv(); });

    hexIn.addEventListener('input', () => { const h = expand(hexIn.value); if (h) { [r, g, b] = hex2rgb(h); [hh, ss, vv] = rgb2hsv(r, g, b); paint(true); emit(false); } });
    hexIn.addEventListener('blur', () => { hexIn.value = hex(); });
    hexIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); close(true); } });
    rgbIn.forEach((i, k) => i.addEventListener('input', () => { const v = clamp(Number(i.value) || 0, 0, 255); const a = [r, g, b]; a[k] = v; [r, g, b] = a; [hh, ss, vv] = rgb2hsv(r, g, b); paint(true); hexIn.value = hex(); emit(false); }));
    was.addEventListener('click', () => fromHex(start));
    eye.addEventListener('click', async () => { try { const res = await new window.EyeDropper().open(); fromHex(res.sRGBHex.toLowerCase()); emit(true); } catch (e) { /* closed without picking */ } });
    const chip = (c) => { const b2 = el('button', 'cp-s', { type: 'button', title: c, 'aria-label': c }); b2.dataset.c = c; b2.style.background = c; b2.addEventListener('click', () => { fromHex(c); emit(true); }); return b2; };
    PALETTE.forEach((c) => swRow.append(chip(c)));
    const rc = recents();
    rc.forEach((c) => recentRow.append(chip(c)));

    root.append(sv, el('div', 'cp-mid'), hue);
    root.querySelector('.cp-mid').append(swatch, was, eye);
    const fields = el('div', 'cp-fields');
    fields.append(hexIn, ...rgbIn);
    root.append(fields, el('div', 'cp-lbl', { text: 'Colors' }), swRow);
    if (rc.length) root.append(recentLbl, recentRow);
    root.append(done);

    function close(commit) {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', esc, true);
      window.removeEventListener('resize', reposition);
      if (commit !== false) { remember(hex()); emit(true); input.dispatchEvent(new CustomEvent('ph-color-done', { bubbles: true })); }   // lets a page keep the color only when you were done with it
      else if (input.value.toLowerCase() !== start) { input.value = start; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); }
      root.classList.add('out');
      setTimeout(() => root.remove(), 120);
      if (open && open.root === root) open = null;
      try { input.focus({ preventScroll: true }); } catch (e) { /* gone */ }
    }
    const outside = (e) => { if (!root.contains(e.target) && e.target !== input) close(true); };
    const esc = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(false); } };
    function reposition() {
      const a = input.getBoundingClientRect();
      const w = root.offsetWidth, hgt = root.offsetHeight;
      let x = a.left, y = a.bottom + 8;
      if (x + w > innerWidth - 8) x = innerWidth - w - 8;
      if (x < 8) x = 8;
      if (y + hgt > innerHeight - 8) y = Math.max(8, a.top - hgt - 8);
      root.style.left = x + 'px';
      root.style.top = y + 'px';
    }
    done.addEventListener('click', () => close(true));
    document.body.append(root);
    paint();
    reposition();
    // wait a moment so the click that opened the picker does not close it at once
    setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', esc, true); window.addEventListener('resize', reposition); }, 0);
    open = { input, root, close };
    sv.focus({ preventScroll: true });
  }

  // every color box in the app opens this picker (the browser's own picker never shows)
  document.addEventListener('click', (e) => {
    const i = e.target.closest && e.target.closest('input[type=color]');
    if (!i || i.disabled) return;
    e.preventDefault();
    if (open && open.input === i) return open.close(true);
    openPicker(i);
  }, true);
  document.addEventListener('keydown', (e) => {
    const i = e.target;
    if (i && i.matches && i.matches('input[type=color]') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openPicker(i); }
  }, true);
  window.PHCP = { open: openPicker };
  // the box shows the TRUE color: the browser's own swatch is hidden (it renders duller, and differently in each browser) and the input itself is painted with its value
  const paintAll = () => {
    for (const i of document.querySelectorAll('input[type=color]')) if (i.style.getPropertyValue('--cv') !== i.value) i.style.setProperty('--cv', i.value);
  };
  document.addEventListener('input', paintAll, true);
  document.addEventListener('change', paintAll, true);
  setInterval(paintAll, 150);
  paintAll();
})();
