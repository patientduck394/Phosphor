/* Phosphor tabs and the movable layout (Unlicense / CC0).
   TABS: a little tab bar. Every tab remembers one place (Home, a DM or group chat, a server channel, Discover or Favorites). Click around inside a tab and the tab follows you,
   click another tab and you are taken to its place. "+" opens a new tab, the x closes one, and tabs can be dragged into a new order. They are remembered on this device.
   LAYOUT: "Arrange" lets you drag the main parts of the app (the server bar, the channel / message panel, the chat, the people panel and the tab bar itself) into any order,
   with springy slide, lift, tilt and settle animations. The layout is remembered on this device. */
(function () {
  'use strict';
  const A = window.PHA;
  if (!A || !A.S) return;
  const { h, ico } = A, S = A.S;
  const MAX_TABS = 12, ORDER0 = ['rail', 'side', 'main', 'mem'];
  const LABELS = { rail: 'Servers', side: 'Channels and messages', main: 'Chat', mem: 'People' };
  const WIDTH = { rail: '72px', side: '240px', main: 'minmax(0, 1fr)', mem: 'auto' };
  const SPRING = 'cubic-bezier(.2, 1.35, .35, 1)', SOFT = 'cubic-bezier(.2, .9, .3, 1)';
  const reduce = () => document.documentElement.dataset.motion === 'none' || matchMedia('(prefers-reduced-motion: reduce)').matches;

  const COLS0 = () => ORDER0.map((k) => [k]);
  let uid = 0, loaded = false, layout = { cols: COLS0(), tabs: 'top', railRow: '', w: {}, split: 0.5 }, tabs = { list: [], active: null };
  let app = null, shell = null, suppress = false, arranging = false, ro = null;
  const rid = () => Math.random().toString(36).slice(2, 9);
  const lk = () => 'ph_layout_' + uid, tk = () => 'ph_tabs_' + uid;
  const wide = () => matchMedia('(min-width: 861px)').matches;

  // ---------- remembering ----------
  function load() {
    if (!S.me) return;
    if (loaded && uid === S.me.id) return;
    uid = S.me.id; loaded = true;
    try {
      const l = JSON.parse(localStorage.getItem(lk()) || 'null');
      const okCols = (c) => Array.isArray(c) && c.every((x) => Array.isArray(x) && x.length) && c.flat().length === 4 && ORDER0.every((k) => c.flat().includes(k));
      const tabsPos = l && ['top', 'bottom', 'left', 'right'].includes(l.tabs) ? l.tabs : 'top';
      if (l && okCols(l.cols)) layout = { cols: l.cols.map((c) => c.slice()), tabs: tabsPos, railRow: ['top', 'bottom'].includes(l.railRow) ? l.railRow : '', w: cleanW(l.w), split: l.split >= 0.2 && l.split <= 0.8 ? l.split : 0.5 };
      else if (l && Array.isArray(l.order) && l.order.length === 4 && ORDER0.every((k) => l.order.includes(k))) layout = { cols: l.order.map((k) => [k]), tabs: tabsPos, railRow: '', w: {}, split: 0.5 };
      else layout = { cols: COLS0(), tabs: 'top', railRow: '', w: {}, split: 0.5 };
    } catch (e) { layout = { cols: COLS0(), tabs: 'top', railRow: '', w: {}, split: 0.5 }; }
    try {
      const t = JSON.parse(localStorage.getItem(tk()) || 'null');
      if (t && Array.isArray(t.list)) tabs = { list: t.list.filter((x) => x && x.id && x.loc && typeof x.loc.k === 'string').slice(0, MAX_TABS), active: t.active };
      else tabs = { list: [], active: null };
    } catch (e) { tabs = { list: [], active: null }; }
  }
  const flat = () => layout.cols.flat();
  const cleanW = (w) => { const o = {}; if (w && typeof w === 'object') for (const k of ORDER0) if (Number.isFinite(w[k]) && w[k] >= 56 && w[k] <= 700) o[k] = Math.round(w[k]); return o; };
  const saveLayout = () => { try { localStorage.setItem(lk(), JSON.stringify({ cols: layout.cols, order: flat(), tabs: layout.tabs, railRow: layout.railRow, w: layout.w, split: layout.split })); } catch (e) { /* private mode */ } };
  const saveTabs = () => { try { localStorage.setItem(tk(), JSON.stringify(tabs)); } catch (e) { /* private mode */ } };

  // ---------- tab places ----------
  const here = () => ({ k: S.cur.kind || 'home', s: S.cur.server || null, c: S.cur.channel || null });
  const same = (a, b) => a.k === b.k && a.s === b.s && a.c === b.c;
  function describe(l) {
    const srv = l.s && A.srv(l.s), f = l.c && A.chanById(l.c);
    if (l.k === 'server' && srv) return { t: f ? f.ch.name : srv.name, sub: f ? srv.name : '', icon: f ? A.chIco(f.ch) : ico('server'), ch: f && f.ch };
    if (l.k === 'dm' && f) {
      const others = (f.ch.members || []).filter((m) => m.id !== S.me.id);
      const t = f.ch.type === 'group' ? f.ch.name || others.map((o) => o.display).join(', ') : (others[0] || { display: 'Just you' }).display;
      return { t: t || 'Messages', sub: '', icon: ico(f.ch.type === 'group' ? 'users' : 'user'), ch: f.ch };
    }
    if (l.k === 'discover') return { t: 'Discover', sub: '', icon: ico('compass') };
    if (l.k === 'favs') return { t: f ? f.ch.name : 'Favorites', sub: f ? 'Favorites' : '', icon: ico('star'), ch: f && f.ch };
    return { t: 'Home', sub: '', icon: ico('house') };
  }
  async function go(l) {
    try {
      if (l.k === 'server' && A.srv(l.s)) await A.openServer(l.s, l.c);
      else if (l.k === 'dm' && l.c && A.chanById(l.c)) await A.openChannel(l.c);
      else if (l.k === 'discover' && window.PHD) window.PHD.go();
      else if (l.k === 'favs' && window.PHF) { window.PHF.go(); if (l.c && A.chanById(l.c)) await A.openChannel(l.c, { fav: true }); }
      else { A.showMain(true); A.goHome(); }
    } catch (e) { /* the place is gone: the tab follows to wherever the app ended up */ }
  }
  const activeTab = () => tabs.list.find((t) => t.id === tabs.active) || null;
  // called on every draw of the app: the open tab follows wherever you went
  function track() {
    if (suppress || !S.me) return;
    load();
    if (!tabs.list.length) { const t = { id: rid(), loc: here() }; tabs.list.push(t); tabs.active = t.id; saveTabs(); return; }
    let t = activeTab();
    if (!t) { t = tabs.list[0]; tabs.active = t.id; }
    const l = here();
    if (!same(t.loc, l)) { t.loc = l; saveTabs(); }
  }
  async function activate(id) {
    const t = tabs.list.find((x) => x.id === id); if (!t || tabs.active === id) return;
    tabs.active = id; saveTabs(); drawTabs(id);
    suppress = true;
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));   // let the pop animation start on screen before the page work below runs
    try { await go(t.loc); } finally { suppress = false; track(); drawTabs(); }
  }
  async function addTab() {
    if (tabs.list.length >= MAX_TABS) return A.toast('That is plenty of tabs! Close one first.', true);
    const t = { id: rid(), loc: { k: 'home', s: null, c: null } };
    tabs.list.push(t); tabs.active = t.id; saveTabs(); drawTabs(t.id, true);
    suppress = true;
    try { await go(t.loc); } finally { suppress = false; track(); drawTabs(); }
  }
  async function closeTab(id) {
    if (tabs.list.length < 2) return;
    const i = tabs.list.findIndex((x) => x.id === id); if (i < 0) return;
    const wasActive = tabs.active === id;
    const el = strip && strip.querySelector('[data-id="' + id + '"]');
    const next = wasActive ? (tabs.list[i + 1] || tabs.list[i - 1]) : null;
    tabs.list.splice(i, 1);
    if (wasActive) tabs.active = next.id;
    saveTabs();
    // the closing tab shrinks away while its neighbours slide over (FLIP)
    const others = strip ? [...strip.children].filter((c) => c !== el) : [];
    const first = new Map(others.map((c) => [c, c.getBoundingClientRect()]));
    if (el) { el.style.pointerEvents = 'none'; el.remove(); }
    if (el && !reduce()) {
      const ghost = el.cloneNode(true); ghost.classList.add('leaving'); ghost.style.cssText = 'position:fixed;left:' + el._r.left + 'px;top:' + el._r.top + 'px;width:' + el._r.width + 'px;margin:0;z-index:90;pointer-events:none';
      document.body.append(ghost); ghost.addEventListener('animationend', () => ghost.remove()); setTimeout(() => ghost.remove(), 700);
    }
    drawTabs(wasActive ? next.id : null);
    for (const c of others) { const a = first.get(c), b = c.getBoundingClientRect(); if (Math.abs(a.left - b.left) > .5 && !reduce()) c.animate([{ transform: 'translateX(' + (a.left - b.left) + 'px)' }, { transform: 'none' }], { duration: 480, easing: SPRING }); }
    if (wasActive) { suppress = true; try { await go(next.loc); } finally { suppress = false; track(); drawTabs(); } }
  }

  // ---------- the tab bar ----------
  let bar = null, strip = null, addBtn = null, arrBtns = null;
  function makeBar() {
    strip = h('div', { class: 'tb-strip' });
    addBtn = h('button', { class: 'tb-add', type: 'button', title: 'New tab', 'aria-label': 'New tab', onclick: addTab }, ico('plus'));
    const arr = h('button', { class: 'tb-btn tb-arr', type: 'button', title: 'Wobble mode: drag panels around. (You can also just drag the little bar on a panel edge any time.)', onclick: () => setArranging(true) }, ico('move'), h('span', { text: 'Arrange' }));
    const done = h('button', { class: 'tb-btn tb-done', type: 'button', onclick: () => setArranging(false) }, ico('check'), h('span', { text: 'Done' }));
    const reset = h('button', { class: 'tb-btn tb-reset', type: 'button', title: 'Put everything back where it started', onclick: resetLayout }, ico('undo'), h('span', { text: 'Reset' }));
    arrBtns = { arr, done, reset };
    bar = h('div', { class: 'tabbar', id: 'tabbar', 'data-label': 'Tab bar' }, strip, addBtn, h('span', { class: 'tb-sp', title: 'Drag here to move the tab bar' }), h('span', { class: 'tb-hint', text: 'Drag any panel to move it!' }), reset, done, arr);
    bar.addEventListener('pointerdown', (e) => { if (e.button !== 0 || !wide()) return; if (arranging ? !e.target.closest('button') : (e.target === bar || e.target.classList.contains('tb-sp'))) startBarDrag(e); });
  }
  function tabEl(t) {
    let el = strip.querySelector('[data-id="' + t.id + '"]');
    const fresh = !el;
    if (!el) {
      el = h('div', { class: 'ptab', 'data-id': t.id, role: 'tab', tabindex: '0' });
      el.addEventListener('pointerdown', (e) => tabPointer(e, el, t.id));
      el.addEventListener('auxclick', (e) => { if (e.button === 1) { e.preventDefault(); closeTab(t.id); } });
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(t.id); } });
    }
    return { el, fresh };
  }
  // draws the tabs: new ones pop in, the open one lights up, the others show a dot when something new waits there
  function drawTabs(pop, instant) {
    if (!bar) return;
    const want = tabs.list.map((t) => t.id);
    for (const c of [...strip.children]) if (!want.includes(c.dataset.id)) c.remove();
    tabs.list.forEach((t, i) => {
      const { el, fresh } = tabEl(t);
      const d = describe(t.loc), on = t.id === tabs.active;
      el.classList.toggle('on', on); el.setAttribute('aria-selected', on ? 'true' : 'false');
      const un = !on && d.ch && A.unread(d.ch) && !A.isMuted('channel', d.ch.id);
      const sig = d.t + '|' + d.sub + '|' + (un ? 1 : 0) + '|' + (tabs.list.length > 1) + '|' + t.loc.k;
      if (el._sig !== sig) {
        el._sig = sig; el.textContent = '';
        el.append(...[h('span', { class: 'pt-ic' }, d.icon), h('span', { class: 'pt-tt' }, d.t, d.sub ? h('small', { text: d.sub }) : null), un ? h('i', { class: 'pt-dot' }) : null,
          tabs.list.length > 1 ? h('button', { class: 'pt-x', type: 'button', 'aria-label': 'Close tab', title: 'Close tab', onclick: (e) => { e.stopPropagation(); closeTab(t.id); }, onpointerdown: (e) => e.stopPropagation() }, ico('x')) : null].filter(Boolean));
      }
      if (strip.children[i] !== el) strip.insertBefore(el, strip.children[i] || null);
      if (fresh && !reduce()) { el.classList.add('enter'); setTimeout(() => el.classList.remove('enter'), 600); }
      if (pop === t.id && !fresh && on && !reduce() && !instant) { el.classList.remove('tpop'); void el.offsetWidth; el.classList.add('tpop'); setTimeout(() => el.classList.remove('tpop'), 340); }
      el._r = el.getBoundingClientRect();
      if (on) { const sr = strip.getBoundingClientRect(), r = el.getBoundingClientRect(); if (r.left < sr.left || r.right > sr.right) el.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: reduce() ? 'auto' : 'smooth' }); }
    });
    addBtn.hidden = tabs.list.length >= MAX_TABS;
  }
  // a click on a tab opens it; dragging a tab sideways moves it among the others
  function tabPointer(e, el, id) {
    if (arranging || e.button !== 0 || e.target.closest('.pt-x')) return;
    activate(id);   // the tab lights up and plays its pop animation the moment you press it, not when you let go (dragging it still works from here)
    const sx = e.clientX, sy = e.clientY; let drag = false, vis = null, lastX = sx, rot = 0, left0 = 0, w0 = 0;
    const startDrag = () => {
      drag = true; left0 = el.offsetLeft; w0 = el.offsetWidth; el.classList.add('lift'); strip.classList.add('sorting'); try { el.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
    };
    const move = (ev) => {
      if (ev.buttons === 0) { up(); return; }
      const dx = ev.clientX - sx;
      if (!drag) { if (Math.abs(dx) < 6 && Math.abs(ev.clientY - sy) < 6) return; startDrag(); }
      const vx = ev.clientX - lastX; lastX = ev.clientX; rot = rot * 0.7 + Math.max(-8, Math.min(8, vx * 0.8)) * 0.3;
      const center = left0 + dx + w0 / 2, others = [...strip.children].filter((c) => c !== el);
      let idx = 0; for (const c of others) if (c.offsetLeft + c.offsetWidth / 2 < center) idx++;
      const cur = [...strip.children].indexOf(el);
      if (idx !== cur) {
        const first = new Map(others.map((c) => [c, c.getBoundingClientRect()]));
        strip.insertBefore(el, others[idx] || null);
        for (const c of others) { const a = first.get(c), b = c.getBoundingClientRect(); if (Math.abs(a.left - b.left) > .5 && !reduce()) c.animate([{ transform: 'translateX(' + (a.left - b.left) + 'px)' }, { transform: 'none' }], { duration: 380, easing: SPRING }); }
      }
      el.style.transform = 'translate(' + (left0 + dx - el.offsetLeft) + 'px, -3px) rotate(' + rot + 'deg) scale(1.06)';
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      if (!drag) return;
      const from = el.style.transform || 'none'; el.style.transform = '';
      if (!reduce()) el.animate([{ transform: from }, { transform: 'none' }], { duration: 520, easing: SPRING });
      el.classList.remove('lift'); strip.classList.remove('sorting');
      tabs.list = [...strip.children].map((c) => tabs.list.find((t) => t.id === c.dataset.id)).filter(Boolean); saveTabs();
      el.dataset.dragged = '1'; setTimeout(() => delete el.dataset.dragged, 50);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);   // on the window: moving the dragged element in the page drops pointer capture, so a fast drag used to stop
  }

  // ---------- placing the main parts ----------
  const part = (sh, k) => sh.querySelector('#' + k);
  // LIVE rearranging: a little grip sits on the edge of every panel (and the empty part of the tab bar is a handle too), so you can drag things around while you use the app
  let grips = {};
  function buildGrips() {
    grips = {};
    for (const k of ORDER0) {
      const g = h('div', { class: 'pgrip', 'data-b': k, title: 'Drag to move ' + LABELS[k].toLowerCase(), 'aria-label': 'Move ' + LABELS[k] });
      g.addEventListener('pointerdown', (e) => { if (e.button !== 0 || arranging) return; const el = part(shell, k); if (el && wide()) startBlockDrag(e, shell, el); });
      app.append(g); grips[k] = g;
    }
    placeGrips();
  }
  function placeGrips() {
    if (!app || !shell) return;
    const ar = app.getBoundingClientRect();
    for (const k of ORDER0) {
      const g = grips[k], el = part(shell, k); if (!g) continue;
      const r = el ? el.getBoundingClientRect() : null;
      if (!r || !r.width || !wide()) { g.style.display = 'none'; continue; }
      const w = Math.min(70, Math.max(30, r.width - 16));
      g.style.display = ''; g.style.width = w + 'px'; g.style.left = (r.left - ar.left + r.width / 2 - w / 2) + 'px';
      g.style.top = (k === 'rail' ? r.bottom - ar.top - 17 : r.top - ar.top + 3) + 'px';
    }
  }
  let gripT = 0; const gripsLater = () => { clearTimeout(gripT); gripT = setTimeout(() => { placeGrips(); buildResizers(); }, 700); };
  // the parts sit in COLUMNS (left to right), and a column can hold several parts stacked top to bottom: drag a part sideways to reorder the columns, or up and down to stack it
  const effCols = () => (wide() && layout.railRow ? layout.cols.map((c) => c.filter((k) => k !== 'rail')).filter((c) => c.length) : layout.cols);
  // thin handles on the edges of the panels: drag one to make that panel wider or narrower, or (between two stacked panels) taller or shorter
  let rzs = [];
  function buildResizers() {
    rzs.forEach((r) => r.remove()); rzs = [];
    if (!app || !shell || !wide()) return;
    const cols = effCols(), mi = cols.findIndex((c) => c.includes('main'));
    cols.forEach((c, ci) => {
      if (c.includes('main')) return;
      const key = keyOfCol(c), el = part(shell, key); if (!el || !el.offsetWidth) return;
      const r = h('div', { class: 'prz prz-v', title: 'Drag to change the width', 'aria-label': 'Change the width of ' + LABELS[key].toLowerCase(), role: 'separator', 'aria-orientation': 'vertical', tabindex: 0 });
      r._side = ci < mi ? 1 : -1; r._key = key; r._el = el;
      r.addEventListener('pointerdown', (e) => startResize(e, r));
      r.addEventListener('keydown', (e) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); const dir = (e.key === 'ArrowRight' ? 1 : -1) * r._side; layout.w[key] = Math.max(56, Math.min(700, Math.round(el.offsetWidth + dir * 24))); placeParts(shell); saveLayout(); placeResizers(); placeGrips(); });
      app.append(r); rzs.push(r);
    });
    const two = cols.find((c) => c.length === 2);
    if (two && Math.max(...cols.map((c) => c.length)) === 2) {
      const r = h('div', { class: 'prz prz-h', title: 'Drag to change the height', 'aria-label': 'Change the height of the stacked panels', role: 'separator', 'aria-orientation': 'horizontal' });
      r._split = two;
      r.addEventListener('pointerdown', (e) => startResize(e, r));
      app.append(r); rzs.push(r);
    }
    placeResizers();
  }
  function placeResizers() {
    if (!app) return;
    const ar = app.getBoundingClientRect();
    for (const r of rzs) {
      if (r._split) {
        const a = part(shell, r._split[0]), b = part(shell, r._split[1]); if (!a || !b) { r.style.display = 'none'; continue; }
        const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
        r.style.display = ''; r.style.left = (ra.left - ar.left) + 'px'; r.style.width = ra.width + 'px'; r.style.top = ((ra.bottom + rb.top) / 2 - ar.top - 5) + 'px';
      } else {
        const rc = r._el.getBoundingClientRect(); if (!rc.width) { r.style.display = 'none'; continue; }
        r.style.display = ''; r.style.top = (rc.top - ar.top) + 'px'; r.style.height = rc.height + 'px';
        r.style.left = ((r._side === 1 ? rc.right : rc.left) - ar.left - 5) + 'px';
      }
    }
  }
  function startResize(e, r) {
    if (e.button !== 0) return; e.preventDefault();
    const x0 = e.clientX, y0 = e.clientY, w0 = r._el ? r._el.offsetWidth : 0, sp0 = layout.split;
    const colsH = shell.getBoundingClientRect().height;
    r.classList.add('on'); app.classList.add('dragging');
    const move = (ev) => {
      if (ev.buttons === 0) { up(); return; }
      if (r._split) layout.split = Math.max(0.2, Math.min(0.8, sp0 + (ev.clientY - y0) / Math.max(1, colsH)));
      else layout.w[r._key] = Math.max(56, Math.min(700, Math.round(w0 + (ev.clientX - x0) * r._side)));
      placeParts(shell); placeResizers(); placeGrips();
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); r.classList.remove('on'); app.classList.remove('dragging'); saveLayout(); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  }
  const keyOfCol = (c) => c.find((k) => k !== 'rail') || c[0];
  const colWidth = (c) => { const w = layout.w[keyOfCol(c)]; if (c.includes('main')) return 'minmax(0, 1fr)'; if (w) return w + 'px'; return c.includes('mem') ? 'auto' : Math.max(...c.map((k) => parseInt(WIDTH[k], 10) || 0)) + 'px'; };
  function placeParts(sh) {
    // the server bar can also be a row across the whole top or bottom of the screen (layout.railRow); then it leaves the columns
    const rr = wide() ? layout.railRow : '';
    const cols = rr ? layout.cols.map((c) => c.filter((k) => k !== 'rail')).filter((c) => c.length) : layout.cols;
    const mi = cols.findIndex((c) => c.includes('main')), R = Math.max(1, ...cols.map((c) => c.length)), off = rr === 'top' ? 1 : 0;
    if (!wide()) {
      sh.style.gridTemplateColumns = ''; sh.style.gridTemplateRows = '';
      for (const k of ORDER0) { const e = part(sh, k); if (e) { e.style.gridColumn = ''; e.style.gridRow = ''; e.classList.remove('after-main', 'before-main', 'stacked'); } }
    } else {
      sh.style.gridTemplateColumns = cols.map(colWidth).join(' ');
      const body = R === 2 ? layout.split + 'fr ' + (1 - layout.split) + 'fr' : 'repeat(' + R + ', minmax(0, 1fr))';
      sh.style.gridTemplateRows = (rr === 'top' ? 'auto ' : '') + body + (rr === 'bottom' ? ' auto' : '');
      cols.forEach((c, i) => c.forEach((k, j) => {
        const e = part(sh, k); if (!e) return;
        e.style.gridColumn = String(i + 1);
        e.style.gridRow = (j + 1 + off) + (j === c.length - 1 && R - c.length > 0 ? ' / span ' + (R - j) : '');   // the last one of a short column takes the rows that are left
        e.classList.toggle('after-main', i > mi); e.classList.toggle('before-main', i < mi); e.classList.toggle('stacked', j > 0);
      }));
      const rl = part(sh, 'rail'); if (rl && rr) { rl.style.gridColumn = '1 / -1'; rl.style.gridRow = rr === 'top' ? '1' : String(R + 1); rl.classList.remove('after-main', 'before-main', 'stacked'); }
    }
    for (const k of ORDER0) { const e = part(sh, k); if (e) { e.classList.add('blk'); e.dataset.b = k; e.dataset.label = LABELS[k]; } }
    // the server bar lays its icons out in a ROW as soon as it shares a column with another panel or sits across the top or bottom
    const rail = part(sh, 'rail'), rc = layout.cols.find((c) => c.includes('rail'));
    if (app) app.classList.toggle('moved', JSON.stringify(layout.cols) !== JSON.stringify(COLS0()) || !!layout.railRow || layout.tabs !== 'top' || Object.keys(layout.w).length > 0 || layout.split !== 0.5);
    if (rail) { rail.dataset.h = wide() && rr ? '1' : ''; if (rr) rail.dataset.bar = rr; else rail.removeAttribute('data-bar'); }
  }
  function placeBar() {
    if (!app || !bar) return;
    // the tab bar can sit on any edge: along the top or bottom, or as a column down the left or right
    const pos = layout.tabs, last = pos === 'bottom' || pos === 'right';
    if (last) { if (app.lastElementChild !== bar) app.append(bar); } else if (app.firstElementChild !== bar) app.prepend(bar);
    bar.dataset.pos = pos; app.dataset.tabpos = pos;
  }
  // moves things to new places and slides everything that changed position (FLIP) with a springy ease
  function flip(els, change, dur) {
    const first = new Map(els.map((e) => [e, e.getBoundingClientRect()]));
    change();
    if (reduce()) return;
    for (const e of els) { const a = first.get(e), b = e.getBoundingClientRect(), dx = a.left - b.left, dy = a.top - b.top; if (Math.abs(dx) > .5 || Math.abs(dy) > .5) e.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }], { duration: dur || 560, easing: SPRING }); }
  }
  function ripple(el) {
    if (reduce()) return;
    const r = el.getBoundingClientRect(), d = document.createElement('div'); d.className = 'arr-ripple';
    d.style.cssText = 'left:' + (r.left + r.width / 2) + 'px;top:' + (r.top + r.height / 2) + 'px;--s:' + Math.max(r.width, r.height) + 'px';
    document.body.append(d); setTimeout(() => d.remove(), 900);
  }

  // dragging one of the main parts sideways
  function startBlockDrag(e, sh, el) {
    e.preventDefault();
    const k = el.dataset.b, d = { sx: e.clientX, sy: e.clientY, left0: el.offsetLeft, top0: el.offsetTop, lastX: e.clientX, rot: 0 };
    try { el.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
    el.getAnimations().forEach((a) => a.cancel());
    sh.classList.add('dragging'); app.classList.add('dragging'); el.classList.add('lift');
    const shown = (x) => { const b = part(sh, x); return b && b.offsetWidth > 0 && b.offsetHeight > 0 ? b : null; };
    // where would the part land if you let go here? (judged against the OTHER parts, so it does not jump around while it moves)
    const target = (px, py) => {
      const cols = layout.cols.map((c) => c.filter((x) => x !== k)), info = [];
      cols.forEach((c, ci) => { const els = c.map((x) => ({ x, b: shown(x) })).filter((o) => o.b); if (!els.length) return; const rs = els.map((o) => o.b.getBoundingClientRect()); info.push({ ci, els, rs, left: Math.min(...rs.map((r) => r.left)), right: Math.max(...rs.map((r) => r.right)) }); });
      let next = cols.map((c) => c.slice());
      if (!info.length) return layout.cols;
      let col = info.find((c) => px >= c.left && px <= c.right);
      if (!col) col = px < info[0].left ? info[0] : info[info.length - 1];
      const rel = (px - col.left) / Math.max(1, col.right - col.left);
      if (px < info[0].left) next.splice(info[0].ci, 0, [k]);
      else if (px > info[info.length - 1].right) next.splice(info[info.length - 1].ci + 1, 0, [k]);
      else if (rel < 0.2 && col.els.length >= 1 && info.length < 4) next.splice(col.ci, 0, [k]);
      else if (rel > 0.8 && info.length < 4) next.splice(col.ci + 1, 0, [k]);
      else { let idx = 0; col.rs.forEach((r) => { if (r.top + r.height / 2 < py) idx++; }); const inCol = col.els.map((o) => o.x); const at = inCol[idx] ? next[col.ci].indexOf(inCol[idx]) : next[col.ci].length; next[col.ci].splice(at, 0, k); }
      return next.filter((c) => c.length);
    };
    const move = (ev) => {
      if (ev.buttons === 0) { up(); return; }   // the button was let go outside the page: finish instead of staying stuck
      const dx = ev.clientX - d.sx, dy = ev.clientY - d.sy, vx = ev.clientX - d.lastX; d.lastX = ev.clientX;
      d.rot = d.rot * 0.72 + Math.max(-9, Math.min(9, vx * 0.9)) * 0.28;
      const sr = sh.getBoundingClientRect(), fy = (ev.clientY - sr.top) / Math.max(1, sr.height);
      if (k === 'rail') {   // the server bar dropped near the top or bottom edge becomes a bar across the whole screen
        const rr = fy < 0.1 ? 'top' : fy > 0.9 ? 'bottom' : '';
        if (rr !== layout.railRow) { flip(ORDER0.filter((x) => x !== k).map((x) => part(sh, x)).filter(Boolean), () => { layout.railRow = rr; placeParts(sh); }, 520); navigator.vibrate && navigator.vibrate(8); }
        if (rr) { el.style.transform = 'translate(' + (d.left0 + dx - el.offsetLeft) + 'px, ' + (d.top0 + dy - el.offsetTop) + 'px) rotate(' + d.rot + 'deg) scale(1.01)'; return; }
      }
      const want = target(ev.clientX, ev.clientY);
      if (JSON.stringify(want) !== JSON.stringify(layout.cols)) {
        flip(ORDER0.filter((x) => x !== k).map((x) => part(sh, x)).filter(Boolean), () => { layout.cols = want; placeParts(sh); }, 520);
        navigator.vibrate && navigator.vibrate(8);
      }
      el.style.transform = 'translate(' + (d.left0 + dx - el.offsetLeft) + 'px, ' + (d.top0 + dy - el.offsetTop) + 'px) rotate(' + d.rot + 'deg) scale(1.03)';
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      const from = el.style.transform || 'none'; el.style.transform = '';
      if (!reduce()) el.animate([{ transform: from }, { transform: 'translate(0,0) rotate(0deg) scale(.972)', offset: .55 }, { transform: 'none' }], { duration: 640, easing: SOFT });
      el.classList.remove('lift'); sh.classList.remove('dragging'); app.classList.remove('dragging'); ripple(el); saveLayout(); buildResizers(); placeGrips(); gripsLater();
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);   // on the window: moving the dragged element in the page drops pointer capture, so a fast drag used to stop
  }
  // dragging the tab bar up or down: it can sit above or below everything
  function startBarDrag(e) {
    e.preventDefault();
    const d = { sx: e.clientX, sy: e.clientY, top0: bar.offsetTop, left0: bar.offsetLeft, lastY: e.clientY, rot: 0 };
    try { bar.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
    bar.getAnimations().forEach((a) => a.cancel()); bar.classList.add('lift'); app.classList.add('dragging');
    const move = (ev) => {
      if (ev.buttons === 0) { up(); return; }
      const dx = ev.clientX - d.sx, dy = ev.clientY - d.sy, vy = ev.clientY - d.lastY; d.lastY = ev.clientY; d.rot = d.rot * 0.72 + Math.max(-3, Math.min(3, vy * 0.3)) * 0.28;
      // which edge is the pointer closest to? the sides win near the left and right, otherwise the top half or the bottom half
      const ar = app.getBoundingClientRect(), px = (ev.clientX - ar.left) / Math.max(1, ar.width), py = (ev.clientY - ar.top) / Math.max(1, ar.height);
      const want = wide() ? (px < 0.16 ? 'left' : px > 0.84 ? 'right' : py < 0.5 ? 'top' : 'bottom') : (py < 0.5 ? 'top' : 'bottom');
      if (want !== layout.tabs) { flip([shell], () => { layout.tabs = want; placeBar(); }, 560); navigator.vibrate && navigator.vibrate(8); }
      bar.style.transform = 'translate(' + (d.left0 + dx - bar.offsetLeft) + 'px, ' + (d.top0 + dy - bar.offsetTop) + 'px) rotate(' + d.rot + 'deg) scale(1.012)';
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      const from = bar.style.transform || 'none'; bar.style.transform = '';
      if (!reduce()) bar.animate([{ transform: from }, { transform: 'translate(0,0) scale(.99)', offset: .55 }, { transform: 'none' }], { duration: 640, easing: SOFT });
      bar.classList.remove('lift'); app.classList.remove('dragging'); ripple(bar); saveLayout(); placeGrips(); gripsLater();
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);   // on the window: moving the dragged element in the page drops pointer capture, so a fast drag used to stop
  }

  function setArranging(on) {
    if (on && !wide()) return A.toast('Rearranging works on a bigger screen!', true);
    arranging = !!on;
    if (!app) return;
    app.classList.toggle('arranging', arranging);
    if (arranging) { app.classList.add('arr-in'); setTimeout(() => app.classList.remove('arr-in'), 900); A.toast('Drag the panels and the tab bar anywhere, then press Done!'); } else if (!reduce()) { app.classList.add('arr-out'); setTimeout(() => app.classList.remove('arr-out'), 700); }
  }
  function resetLayout() {
    const parts = ORDER0.map((k) => part(shell, k)).filter(Boolean).concat([bar, shell]);
    flip(parts, () => { layout = { cols: COLS0(), tabs: 'top', railRow: '', w: {}, split: 0.5 }; placeParts(shell); placeBar(); placeGrips(); buildResizers(); }, 640);
    saveLayout();
  }

  // ---------- called by app.js every time it draws the app ----------
  function mount(appEl, sh) {
    app = appEl; shell = sh; load(); track();
    if (!bar) makeBar();
    app.classList.add('tabbed'); app.classList.toggle('arranging', arranging && wide());
    placeBar(); placeParts(sh); drawTabs(); buildGrips(); buildResizers(); gripsLater();
    if (typeof ResizeObserver === 'function') { if (ro) ro.disconnect(); ro = new ResizeObserver(() => placeGrips()); ro.observe(sh); }
    try { if (wide() && !localStorage.getItem('ph_tip_move')) { localStorage.setItem('ph_tip_move', '1'); setTimeout(() => A.toast('Tip: drag the little bar on the edge of any panel, or the empty part of the tab bar, to move it!'), 1800); } } catch (e) { /* private mode */ }
    sh.addEventListener('pointerdown', (e) => {
      if (!arranging || e.button !== 0) return;
      const el = e.target.closest && e.target.closest('.blk'); if (el && el.parentNode === sh) startBlockDrag(e, sh, el);
    });
  }
  function unmount() { if (app) app.classList.remove('tabbed', 'arranging'); }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && arranging && !document.querySelector('.modal-bg, .pop')) setArranging(false); });
  addEventListener('resize', () => { if (shell && shell.isConnected) { placeParts(shell); buildResizers(); placeGrips(); if (!wide() && arranging) setArranging(false); } });
  window.PHT = { mount, unmount, track, drawTabs: () => drawTabs(), addTab, activate, closeTab, setArranging, get layout() { return layout; }, get tabs() { return tabs; } };
})();
