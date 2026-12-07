// Phosphor Whiteboard channel: a big fixed-size board you pan and zoom around (so every screen sees the same layout), with notes, big text, pictures and emoji.
// Every item has tools that only show when you hover it (pin, color, crop, delete) and a corner handle to resize it. One Add menu makes new items.
(() => {
  'use strict';
  const A = window.PHA;
  const { h, api, toast, ico, ib } = A;
  const { S } = window.PH;
  S.stickies = S.stickies || {};
  const P = (window.PHV = window.PHV || {});
  P.r_pin = '<path d="M9 3h6l-1 6 3 3v2H7v-2l3-3z"/><path d="M12 14v7"/>';
  P.r_brush = '<path d="M20 4 9.5 14.5"/><path d="M9.5 14.5c-2 0-3.5 1.2-3.5 3.2 0 1.4-.8 2.3-2 2.8 3.6.8 8 0 8-4.2z"/>';
  P.r_zin = '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5M11 8v6M8 11h6"/>';
  P.r_zout = '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5M8 11h6"/>';
  P.r_fit = '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>';
  P.r_crop = P.r_crop || '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>';
  const WORLD = { small: [2400, 1500], medium: [4000, 2500], large: [6400, 4000] };
  const COLORS = { yellow: '#ffe97a', orange: '#ffb066', pink: '#ffb3d1', blue: '#9fd8ff', green: '#b4f0b0', purple: '#d4b8ff', white: '#f4f6f8' };
  const SIZE = { note: [120, 90, 520, 520], text: [140, 60, 900, 500], image: [80, 60, 1400, 1400], drawing: [40, 30, 2400, 1800], emoji: [40, 40, 360, 360] };   // [min w, min h, max w, max h]
  const DEF = { note: [210, 150], text: [360, 120], image: [280, 0], drawing: [320, 0], emoji: [96, 96] };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const MAX_PIC = 5 * 1024 * 1024;
  const natCache = {};
  const parseImg = (text) => { const m = /^b:(\d+)(?:;w=(\d+))?(?:;c=([\d.]+),([\d.]+),([\d.]+),([\d.]+))?$/.exec(text || ''); return m ? { id: +m[1], c: m[3] !== undefined ? [+m[3], +m[4], +m[5], +m[6]] : [0, 0, 1, 1] } : null; };
  let st = null;   // the board that is open

  // every change is applied on this screen as soon as the server answers, so it never waits for the live event
  const patch = (s, body) => api('PATCH', '/api/stickies/' + s.id, body).then((r) => { if (r && r.sticky) upsert(r.sticky); return r; }).catch((e) => toast(e.message, true));
  const del = (s) => api('DELETE', '/api/stickies/' + s.id).then(() => remove(s.id, s.channel_id)).catch((e) => toast(e.message, true));
  const sizeOf = (s) => { const d = DEF[s.kind] || DEF.note; return [s.w || d[0], s.h || d[1]]; };
  const canPin = (s) => s.author.id === S.me.id || A.myPerm(st.server, 16);

  // ---------- lots of ink: strokes that are off the screen are switched off, so the board stays smooth ----------
  let cullQ = 0;
  function cullSoon() { if (!cullQ) cullQ = requestAnimationFrame(cull); }
  function cull() {
    cullQ = 0;
    if (!st || !st.strokes || st.strokes.size < 60) { if (st && st.hidden) { for (const rec of st.strokes.values()) if (rec.el) rec.el.style.display = ''; st.hidden = false; } return; }
    const fw = st.frame.clientWidth, fh = st.frame.clientHeight, x0 = -st.tx / st.z, y0 = -st.ty / st.z, x1 = x0 + fw / st.z, y1 = y0 + fh / st.z;
    for (const rec of st.strokes.values()) {
      if (!rec.el) continue;
      if (!rec.box) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const q of rec.pts) { if (q[0] < a) a = q[0]; if (q[0] > c) c = q[0]; if (q[1] < b) b = q[1]; if (q[1] > d) d = q[1]; } const pad = (rec.w || 8) * 1.5 + 12; rec.box = [a - pad, b - pad, c + pad, d + pad]; }
      const out = rec.box[2] < x0 || rec.box[0] > x1 || rec.box[3] < y0 || rec.box[1] > y1;
      if (out !== !!rec.off) { rec.off = out; rec.el.style.display = out ? 'none' : ''; }
    }
    st.hidden = true;
  }

  // ---------- the view: where the board is and how big ----------
  const viewKey = () => 'ph_wb_view_' + st.ch;
  function applyView() {
    const { frame, world } = st;
    const fw = frame.clientWidth, fh = frame.clientHeight, ww = st.W * st.z, wh = st.H * st.z;
    st.tx = ww <= fw ? (fw - ww) / 2 : clamp(st.tx, fw - ww - 80, 80);
    st.ty = wh <= fh ? (fh - wh) / 2 : clamp(st.ty, fh - wh - 80, 80);
    world.style.transform = 'translate(' + st.tx + 'px,' + st.ty + 'px) scale(' + st.z + ')';
    world.style.setProperty('--iz', String(clamp(1 / st.z, 1, 3.2)));
    frame.style.backgroundPosition = st.tx + 'px ' + st.ty + 'px';
    frame.style.backgroundSize = 48 * st.z + 'px ' + 48 * st.z + 'px';
    if (st.zlabel) st.zlabel.textContent = Math.round(st.z * 100) + '%';
    try { localStorage.setItem(viewKey(), JSON.stringify({ z: st.z, tx: st.tx, ty: st.ty })); } catch (e) { /* fine */ }
    cullSoon();
  }
  const minZoom = () => Math.max(0.08, Math.min(st.frame.clientWidth / st.W, st.frame.clientHeight / st.H));
  function zoomAt(nz, mx, my) {
    nz = clamp(nz, minZoom(), 2.5);
    st.tx = mx - (mx - st.tx) * (nz / st.z);
    st.ty = my - (my - st.ty) * (nz / st.z);
    st.z = nz;
    applyView();
  }
  const viewCenter = () => ({ x: (st.frame.clientWidth / 2 - st.tx) / st.z, y: (st.frame.clientHeight / 2 - st.ty) / st.z });
  // show everything that is on the board (or the middle of the board when it is empty)
  function fitAll() {
    const fw = st.frame.clientWidth, fh = st.frame.clientHeight;
    const list = [...st.items.values()];
    if (!list.length) { st.z = clamp(Math.min(1, fw / 900), minZoom(), 1); st.tx = fw / 2 - (st.W / 2) * st.z; st.ty = fh / 2 - (st.H / 2) * st.z; return applyView(); }
    let x0 = 1e9, y0 = 1e9, x1 = 0, y1 = 0;
    for (const s of list) { const [w, hh] = sizeOf(s); x0 = Math.min(x0, s.x); y0 = Math.min(y0, s.y); x1 = Math.max(x1, s.x + w); y1 = Math.max(y1, s.y + (hh || w * 0.75)); }
    const pad = 80;
    st.z = clamp(Math.min(fw / (x1 - x0 + pad * 2), fh / (y1 - y0 + pad * 2), 1), minZoom(), 1);
    st.tx = fw / 2 - ((x0 + x1) / 2) * st.z;
    st.ty = fh / 2 - ((y0 + y1) / 2) * st.z;
    applyView();
  }

  // ---------- panning and zooming with the mouse, the wheel, a trackpad and two fingers ----------
  function wireFrame(frame) {
    const pts = new Map();
    let pan = null, pinch = null;
    frame.addEventListener('pointerdown', (e) => {
      if (e.target !== frame && e.target !== st.world) return;
      clearSel();
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      frame.setPointerCapture(e.pointerId);
      if (pts.size === 1) { pan = { x: e.clientX, y: e.clientY, tx: st.tx, ty: st.ty }; frame.classList.add('panning'); }
      else if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: st.z }; pan = null; }
    });
    frame.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size >= 2) {
        const [a, b] = [...pts.values()];
        const r = frame.getBoundingClientRect();
        zoomAt(pinch.z * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.d), (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
      } else if (pan) { st.tx = pan.tx + (e.clientX - pan.x); st.ty = pan.ty + (e.clientY - pan.y); applyView(); }
    });
    const end = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) { pan = null; frame.classList.remove('panning'); } else if (pts.size === 1) { const [p] = [...pts.values()]; pan = { x: p.x, y: p.y, tx: st.tx, ty: st.ty }; } };
    frame.addEventListener('pointerup', end);
    frame.addEventListener('pointercancel', end);
    frame.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = frame.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoomAt(st.z * Math.exp(-e.deltaY * 0.012), e.clientX - r.left, e.clientY - r.top);   // pinch on a trackpad, or Ctrl + wheel
      else { st.tx -= e.shiftKey ? e.deltaY : e.deltaX; st.ty -= e.shiftKey ? 0 : e.deltaY; applyView(); }
    }, { passive: false });
    // drop a picture on the board where you let go
    frame.addEventListener('dragover', (e) => { if ([...(e.dataTransfer ? e.dataTransfer.types : [])].includes('Files')) { e.preventDefault(); frame.classList.add('drop-pic'); } });
    frame.addEventListener('dragleave', () => frame.classList.remove('drop-pic'));
    frame.addEventListener('drop', (e) => {
      frame.classList.remove('drop-pic');
      const f = e.dataTransfer && [...e.dataTransfer.files].find((x) => /^image\//.test(x.type));
      if (!f) return;
      e.preventDefault();
      const r = frame.getBoundingClientRect();
      addImage(f, { x: (e.clientX - r.left - st.tx) / st.z - 120, y: (e.clientY - r.top - st.ty) / st.z - 80 });
    });
  }
  const clearSel = () => { document.querySelectorAll('.wbi.sel').forEach((x) => x.classList.remove('sel')); closePalette(); };

  // ---------- the items ----------
  const FONT = (hh) => Math.round(clamp(hh * 0.34, 16, 110));
  function place(el, s) {
    const [w, hh] = sizeOf(s);
    el.style.left = s.x + 'px';
    el.style.top = s.y + 'px';
    el.style.width = w + 'px';
    if (s.kind === 'image' || s.kind === 'drawing') el.style.height = 'auto'; else el.style.height = hh + 'px';
    el.style.setProperty('--rot', s.pinned || s.kind === 'image' || s.kind === 'emoji' ? '0deg' : (s.rot || 0) + 'deg');
    if (s.kind === 'text') el.style.setProperty('--fs', FONT(hh) + 'px');
    if (s.kind === 'emoji') el.style.setProperty('--fs', Math.round(w * 0.78) + 'px');
  }
  function itemEl(s) {
    const el = h('div', { class: 'wbi', 'data-sid': s.id });
    paint(el, s);
    wireItem(el);
    return el;
  }
  function paint(el, s) {
    el._s = s;
    // while you drag or resize an item its size and place belong to your hand: a repaint from the server (an echo of an earlier change, or someone else's edit) must not put the old size back
    if (el._drag || el._resize) return;
    el.className = 'wbi wbi-' + s.kind + ' wc-' + s.color + (s.pinned ? ' pinned' : '') + (el.classList.contains('sel') ? ' sel' : '');
    place(el, s);
    if (el.querySelector('textarea:focus')) return;
    el._edit = null;
    el.textContent = '';
    // ---- the tools (only on hover, or after a tap on a touch screen) ----
    const tools = h('div', { class: 'wbi-tools' });
    const btn = (icon, title, fn, cls) => h('button', { type: 'button', class: 'wbi-b' + (cls ? ' ' + cls : ''), title, 'aria-label': title, onpointerdown: (e) => e.stopPropagation(), onclick: (e) => { e.stopPropagation(); fn(e); } }, typeof icon === 'string' && icon.length < 3 ? icon : ico(icon));
    const mine = canPin(s);
    if (mine) tools.append(btn('r_pin', s.pinned ? 'Unpin (others can change it again)' : 'Pin (nobody can edit or delete it)', () => patch(s, { pinned: !s.pinned }), s.pinned ? 'on' : ''));
    if (!s.pinned) {
      if (s.kind === 'note' || s.kind === 'text') tools.append(btn('r_brush', 'Change color', (e) => palette(e.currentTarget, s)));
      if (s.kind === 'drawing') tools.append(btn('⤢', 'Open the drawing big', () => { const p = parseImg(s.text); if (p) window.open(A.blobUrl(p.id), '_blank', 'noopener'); }));
      if (s.kind === 'image') { tools.append(btn('r_crop', 'Crop the picture', () => cropImage(s))); tools.append(btn('⤢', 'Open the picture big', () => { const p = parseImg(s.text); if (p) window.open(A.blobUrl(p.id), '_blank', 'noopener'); })); }
      if (s.author.id === S.me.id || A.myPerm(st.server, 16)) tools.append(btn('x', 'Delete', () => del(s), 'del'));
    }
    el.append(h('div', { class: 'wbi-head' }, h('span', { class: 'wbi-by', text: s.author.display }), tools));
    if (s.pinned) el.append(h('i', { class: 'wbi-pinmark', title: 'Pinned' }, ico('r_pin')));
    // ---- the content ----
    if (s.kind === 'image' || s.kind === 'drawing') {
      const p = parseImg(s.text);
      const wrap = h('div', { class: 'wbi-pic' });
      if (p) {
        const img = h('img', { src: A.blobUrl(p.id), alt: 'Picture on the board', draggable: 'false' });
        const fit = () => { const n = natCache[p.id]; const [c0, c1, c2, c3] = p.c; wrap.style.aspectRatio = n ? String(((c2 - c0) * n.w) / ((c3 - c1) * n.h)) : '4 / 3'; img.style.width = 100 / (c2 - c0) + '%'; img.style.left = -c0 / (c2 - c0) * 100 + '%'; img.style.top = -c1 / (c3 - c1) * 100 + '%'; };
        img.onload = () => { if (!natCache[p.id]) natCache[p.id] = { w: img.naturalWidth, h: img.naturalHeight }; fit(); };
        fit();
        wrap.append(img);
      }
      el.append(wrap);
    } else if (s.kind === 'emoji') {
      const ce = /^c:(\d+)$/.exec(s.text) && S.emojis.find((e) => e.id === Number(/^c:(\d+)$/.exec(s.text)[1]));
      el.append(ce ? h('div', { class: 'wbi-emo' }, h('img', { src: A.blobUrl(ce.blob_id), alt: ce.name, draggable: 'false' })) : h('div', { class: 'wbi-emo', text: s.text }));
    } else {
      // the words are drawn with Keydown; a click (not a drag) opens the plain text to edit, and leaving it draws them again
      const view = h('div', { class: 'wbi-view', tabindex: 0 });
      const ta = h('textarea', { class: 'wbi-ta hide', maxlength: 400, placeholder: s.kind === 'text' ? 'Type something big...' : 'Write a note...', spellcheck: 'false' });
      ta.value = s.text;
      let was = s.text;
      const show = () => {
        if (!ta.value.trim()) { view.classList.add('blank'); view.textContent = s.kind === 'text' ? 'Click to type something big...' : 'Click to write a note...'; }
        else { view.classList.remove('blank'); A.renderContent(view, ta.value); }
      };
      if (!s.pinned) {
        const edit = () => { view.classList.add('hide'); ta.classList.remove('hide'); ta.focus(); };
        el._edit = edit;
        view.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); edit(); } });
        ta.addEventListener('blur', () => {
          if (ta.value !== was) { was = ta.value; s.text = ta.value; patch(s, { text: ta.value }); }
          ta.classList.add('hide'); view.classList.remove('hide'); show();
        });
        ta.addEventListener('pointerdown', (e) => e.stopPropagation());
      }
      show();
      el.append(view, ta);
    }
    if (!s.pinned) el.append(h('i', { class: 'wbi-rz', title: 'Resize', onpointerdown: (e) => startResize(e, el) }));
  }
  function wireItem(el) {
    el.addEventListener('pointerdown', (e) => {
      const s = el._s;
      if (!s || s.pinned || e.target.closest('textarea, button, .wbi-rz')) return;
      e.stopPropagation();
      const touch = e.pointerType === 'touch';
      const downOnWords = !!e.target.closest('.wbi-view');
      const x0 = e.clientX, y0 = e.clientY, sx = s.x, sy = s.y;
      const [w, hh] = [el.offsetWidth, el.offsetHeight];
      let moved = false;
      el.setPointerCapture(e.pointerId);
      el.style.zIndex = ++st.top;
      const mv = (ev) => {
        if (!moved && Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 5) return;
        if (!moved) { moved = true; el._drag = true; el.classList.add('dragging'); }
        el.style.left = clamp(sx + (ev.clientX - x0) / st.z, 0, st.W - w) + 'px';
        el.style.top = clamp(sy + (ev.clientY - y0) / st.z, 0, st.H - hh) + 'px';
      };
      const up = () => {
        el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
        el.classList.remove('dragging');
        if (moved) {
          el._drag = false;
          s.x = Math.round(parseFloat(el.style.left)); s.y = Math.round(parseFloat(el.style.top));
          patch(s, { x: s.x, y: s.y });
          return;
        }
        // a tap or click that did not move: a touch screen selects first (showing the tools), then edits; a mouse edits straight away
        if (touch && !el.classList.contains('sel')) { clearSel(); el.classList.add('sel'); return; }
        if (downOnWords && el._edit) el._edit();
        else if (!touch) { /* nothing */ }
      };
      el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    });
  }
  // the corner handle: pictures and emoji keep their shape, notes and big text change both ways, always inside their smallest and largest size
  function startResize(e, el) {
    e.stopPropagation(); e.preventDefault();
    const s = el._s;
    const lim = SIZE[s.kind] || SIZE.note;
    const [w0, h0] = [el.offsetWidth, el.offsetHeight];
    const x0 = e.clientX, y0 = e.clientY;
    const keep = s.kind === 'image' || s.kind === 'drawing' || s.kind === 'emoji';
    el._resize = true;
    el.classList.add('resizing');
    e.target.setPointerCapture(e.pointerId);
    let nw = w0, nh = h0;
    const mv = (ev) => {
      nw = clamp(w0 + (ev.clientX - x0) / st.z, lim[0], Math.min(lim[2], st.W - s.x));
      nh = keep ? (s.kind === 'emoji' ? nw : h0 * (nw / w0)) : clamp(h0 + (ev.clientY - y0) / st.z, lim[1], Math.min(lim[3], st.H - s.y));
      el.style.width = nw + 'px';
      if (s.kind !== 'image' && s.kind !== 'drawing') el.style.height = nh + 'px';
      if (s.kind === 'text') el.style.setProperty('--fs', FONT(nh) + 'px');
      if (s.kind === 'emoji') el.style.setProperty('--fs', Math.round(nw * 0.78) + 'px');
    };
    const up = () => {
      e.target.removeEventListener('pointermove', mv); e.target.removeEventListener('pointerup', up);
      el._resize = false; el.classList.remove('resizing');
      s.w = Math.round(nw); if (s.kind !== 'image' && s.kind !== 'drawing') s.h = Math.round(s.kind === 'emoji' ? nw : nh);
      if (el._s && el._s !== s) { el._s.w = s.w; if (s.h) el._s.h = s.h; }   // a repaint that happened mid-resize holds a newer copy of the item: give it the new size too
      const body = { w: s.w }; if (s.kind !== 'image' && s.kind !== 'drawing') body.h = s.h;
      patch(s, body);
    };
    e.target.addEventListener('pointermove', mv); e.target.addEventListener('pointerup', up);
  }

  // ---------- the color palette ----------
  let pal = null;
  function closePalette() { if (pal) { pal.remove(); pal = null; } }
  function palette(anchor, s) {
    closePalette();
    pal = h('div', { class: 'wb-pal', role: 'listbox', 'aria-label': 'Colors' }, ...Object.entries(COLORS).map(([k, c]) => h('button', { type: 'button', class: 'wb-dot' + (s.color === k ? ' on' : ''), style: 'background:' + c, title: k, 'aria-label': k, onclick: () => { closePalette(); patch(s, { color: k }); } })));
    document.body.append(pal);
    const r = anchor.getBoundingClientRect();
    pal.style.left = clamp(r.left + r.width / 2 - pal.offsetWidth / 2, 8, innerWidth - pal.offsetWidth - 8) + 'px';
    pal.style.top = r.bottom + 8 + 'px';
    setTimeout(() => document.addEventListener('pointerdown', function off(e) { if (pal && !pal.contains(e.target)) closePalette(); document.removeEventListener('pointerdown', off, true); }, true), 0);
  }

  // ---------- adding things ----------
  async function add(kind, text, extra) {
    const d = DEF[kind];
    const c = viewCenter();
    const jit = (st.items.size % 6) * 18;
    const body = Object.assign({ kind, text: text || '', color: kind === 'text' ? 'white' : 'yellow', x: Math.round(clamp(c.x - d[0] / 2 + jit, 0, st.W - d[0] - 20)), y: Math.round(clamp(c.y - (d[1] || 160) / 2 + jit, 0, st.H - (d[1] || 160) - 20)) }, extra || {});
    try { await api('POST', '/api/channels/' + st.ch + '/stickies', body); } catch (e) { toast(e.message, true); }
  }
  async function addImage(file, at) {
    if (!file || !/^image\//.test(file.type)) return toast('That is not a picture!', true);
    if (file.size > MAX_PIC) return toast('Pictures can be up to 5 MB!', true);
    try {
      toast('Adding your picture...');
      const up = await api('POST', '/api/files?name=' + encodeURIComponent(file.name || 'picture'), undefined, { raw: file });
      await add('image', 'b:' + up.id, at ? { x: Math.round(clamp(at.x, 0, st.W - 300)), y: Math.round(clamp(at.y, 0, st.H - 240)) } : {});
    } catch (e) { toast(e.message, true); }
  }
  function pickImage() {
    const inp = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', class: 'hide' });
    inp.onchange = () => { if (inp.files[0]) addImage(inp.files[0]); inp.remove(); };
    document.body.append(inp);
    inp.click();
  }
  // crop a picture that is already on the board: the crop window opens, and the cropped picture takes the place of the old one
  async function cropImage(s) {
    const p = parseImg(s.text);
    if (!p || !window.PHE) return;
    try {
      const r = await fetch(A.blobUrl(p.id));
      const blob = await r.blob();
      const f = new File([blob], 'picture.' + ((blob.type || 'image/png').split('/')[1] || 'png').replace('jpeg', 'jpg'), { type: blob.type || 'image/png' });
      const nf = await window.PHE.edit(f);
      if (!nf || nf === f) return;
      toast('Saving the crop...');
      const up = await api('POST', '/api/files?name=' + encodeURIComponent(nf.name), undefined, { raw: nf });
      await patch(s, { text: 'b:' + up.id });
    } catch (e) { toast(e.message || 'Could not crop that picture!', true); }
  }

  // ---------- drawing: Bitbook's own inks (45 of them in 13 colors) on a see-through sheet, placed on the board as a picture ----------
  // The ink engine (window.AnnotateInk) comes with Keydown.js, so it is the very same code Writeout and Bitbook draw with.
  // custom colors: a rainbow button that opens the browser's color picker, plus the last colors you made (kept in this browser)
  const RECENT_KEY = 'ph_wb_recent_colors';
  const recentColors = () => { try { return (JSON.parse(localStorage.getItem(RECENT_KEY) || '[]') || []).filter((c) => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 8); } catch (e) { return []; } };
  const markOn = (t) => document.querySelectorAll('.wb-ink').forEach((x) => x.classList.toggle('on', x.title === t));
  function customColors(setColor, start) {
    const input = h('input', { type: 'color', class: 'wb-cc-in', value: /^#[0-9a-f]{6}$/i.test(start) ? start : '#ff3d8b', 'aria-label': 'Pick any color' });
    const btn = h('label', { class: 'wb-ink wb-cc', title: 'Any color' }, input);
    const rec = h('span', { class: 'wb-cc-rec' });
    const pick = (c) => { setColor(c); markOn(c); };
    const saveRecent = (list) => { try { localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 8))); } catch (e) { /* no storage */ } };
    const drawRec = () => { rec.textContent = ''; recentColors().forEach((c) => rec.append(h('span', { class: 'wb-rc' }, h('button', { type: 'button', class: 'wb-ink', style: 'background:' + c, title: c, 'aria-label': 'Color ' + c, onclick: () => pick(c) }), h('button', { type: 'button', class: 'wb-rc-x', title: 'Remove this color', 'aria-label': 'Remove the color ' + c, onclick: (e) => { e.stopPropagation(); saveRecent(recentColors().filter((x) => x !== c)); drawRec(); } }, '×')))); };
    // moving around in the picker only previews the color; it is kept in the list when you press Done (or click away), never when you press Esc
    input.addEventListener('input', () => { const c = input.value.toLowerCase(); setColor(c); markOn(c); btn.style.setProperty('--cc', c); });
    input.addEventListener('ph-color-done', () => { const c = input.value.toLowerCase(); saveRecent([c].concat(recentColors().filter((x) => x !== c))); drawRec(); markOn(c); });
    drawRec();
    return [btn, rec];
  }
  // thickness: a slider (0.3x to 12x of the ink's own width) with a box for the exact width in pixels (up to 120)
  function sizeControl(getInk, AI, getMul, setMul) {
    const range = h('input', { type: 'range', class: 'wb-size-r', min: 0.3, max: 12, step: 0.1, value: getMul(), 'aria-label': 'Thickness' });
    const num = h('input', { type: 'number', class: 'wb-size-n', min: 0.5, max: 120, step: 0.5, 'aria-label': 'Width in pixels' });
    const px = () => Math.round(AI.BASE[getInk()] * getMul() * 10) / 10;
    const sync = () => { range.value = getMul(); num.value = px(); };
    range.addEventListener('input', () => { setMul(Number(range.value)); num.value = px(); });
    num.addEventListener('change', () => { const v = Math.max(0.5, Math.min(120, Number(num.value) || 1)); setMul(Math.max(0.1, Math.min(30, v / (AI.BASE[getInk()] || 1)))); sync(); });
    const box = h('div', { class: 'wb-size', title: 'How thick the line is' }, h('span', { class: 'wb-size-l', text: 'Size' }), range, num, h('span', { class: 'wb-size-u', text: 'px' }));
    box.addEventListener('pointerenter', sync); sync();
    box.sync = sync;
    return box;
  }
  async function inkEngine() {
    if (!window.AnnotateInk && window.KdLite) { try { await window.KdLite.render(' '); } catch (e) { /* tried */ } }
    return window.AnnotateInk || null;
  }
  async function openDraw() {
    const AI = await inkEngine();
    if (!AI) return toast('The inks could not be loaded! Check your connection and try again!', true);
    const NS = 'http://www.w3.org/2000/svg';
    const W = Math.min(900, innerWidth - 80), H = Math.min(520, Math.max(300, innerHeight - 360)), K = 2;
    const BASIC = AI.INKS.map(([id, name]) => [id, name]);
    const GROUPS = [['basic', 'Basic', BASIC]].concat(AI.PACKS.map((pk) => [pk[0], pk[1], pk[2]]));
    const NAME = {};
    GROUPS.forEach(([, , list]) => list.forEach(([id, name]) => { NAME[id] = name; }));
    let ink = 'gel', color = 'cyan', mul = 1, erasing = false, group = 'basic';
    let strokes = [], undoSt = [], redoSt = [], cur = null;
    const sizeMul = () => mul;
    const stroke = (t, c, w, d) => ({ t, c, w, d });
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.setAttribute('width', W); svg.setAttribute('height', H); svg.setAttribute('class', 'wb-cv');
    svg.innerHTML = AI.DEFS;
    const layer = document.createElementNS(NS, 'g'), live = document.createElementNS(NS, 'g');
    svg.append(layer, live);
    const redraw = () => { layer.innerHTML = strokes.map((x) => '<g>' + AI.strokeSvg(x.s) + '</g>').join(''); };
    const at = (e) => { const r = svg.getBoundingClientRect(); return [(e.clientX - r.left) * (W / r.width), (e.clientY - r.top) * (H / r.height)]; };
    const snap = () => { undoSt.push(strokes.slice()); if (undoSt.length > 60) undoSt.shift(); redoSt = []; };
    const eraseAt = (p) => { const keep = strokes.filter((x) => !x.pts.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 10 + x.s.w / 2)); if (keep.length !== strokes.length) { if (!cur.snapped) { snap(); cur.snapped = true; } strokes = keep; redraw(); sync(); } };
    svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault(); svg.setPointerCapture(e.pointerId);
      const p = at(e);
      if (erasing) { cur = { erase: true }; eraseAt(p); return; }
      cur = { pts: [p], last: p, s: stroke(ink, color, AI.BASE[ink] * sizeMul(), AI.pathOf([p])) };
      live.innerHTML = AI.strokeSvg(cur.s);
    });
    svg.addEventListener('pointermove', (e) => {
      if (!cur) return;
      const raw = at(e);
      if (cur.erase) { eraseAt(raw); return; }
      const k = 0.45, p = [cur.last[0] + (raw[0] - cur.last[0]) * k, cur.last[1] + (raw[1] - cur.last[1]) * k];   // smoothing: each point moves part of the way to the pointer
      if (Math.hypot(p[0] - cur.last[0], p[1] - cur.last[1]) < 1.2) return;
      cur.pts.push(p); cur.last = p; cur.s.d = AI.pathOf(cur.pts);
      live.innerHTML = AI.strokeSvg(cur.s);
    });
    const end = (e) => {
      if (!cur) return;
      if (!cur.erase) {
        if (cur.pts.length > 1) { cur.pts.push(at(e)); cur.s.d = AI.pathOf(cur.pts); }
        snap(); strokes.push({ s: cur.s, pts: cur.pts }); live.innerHTML = ''; redraw();
      }
      cur = null; sync();
    };
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
    // ---- the bar ----
    const sample = (id, c) => { const el = document.createElementNS(NS, 'svg'); el.setAttribute('viewBox', '0 0 120 34'); el.setAttribute('class', 'wb-ink-sample'); el.innerHTML = '<g>' + AI.strokeSvg(stroke(id, c, Math.min(14, AI.BASE[id] || 8), 'M10 24Q35 4 60 20T110 12')) + '</g>'; return el; };
    const inkBtn = h('button', { type: 'button', class: 'btn sm wb-inkbtn', title: 'Choose an ink' });
    const panel = h('div', { class: 'wb-inks hide' });
    const paintInkBtn = () => { inkBtn.textContent = ''; inkBtn.append(sample(ink, color), h('span', { text: NAME[ink] || ink }), h('span', { class: 'wb-car' }, ico('arrow-down'))); };
    const paintPanel = () => {
      panel.textContent = '';
      const tabs = h('div', { class: 'wb-ink-tabs' }, ...GROUPS.map(([id, name]) => h('button', { type: 'button', class: 'wb-ink-tab' + (id === group ? ' on' : ''), text: name, onclick: () => { group = id; paintPanel(); } })));
      const grid = h('div', { class: 'wb-ink-grid' });
      for (const [id, name] of (GROUPS.find((x) => x[0] === group) || GROUPS[0])[2]) {
        const t = h('button', { type: 'button', class: 'wb-ink-tile' + (id === ink && !erasing ? ' on' : ''), title: name, onclick: () => { ink = id; erasing = false; panel.classList.add('hide'); paintInkBtn(); sync(); } }, sample(id, color), h('span', { text: name }));
        grid.append(t);
      }
      panel.append(tabs, grid);
    };
    inkBtn.onclick = () => { panel.classList.toggle('hide'); if (!panel.classList.contains('hide')) paintPanel(); };
    const swatches = AI.COLORS.map((c) => h('button', { type: 'button', class: 'wb-ink' + (c[0] === color ? ' on' : ''), style: 'background:' + c[1], title: c[0], 'aria-label': 'Color ' + c[0], onclick: () => { color = c[0]; erasing = false; markOn(c[0]); paintInkBtn(); if (!panel.classList.contains('hide')) paintPanel(); sync(); } }));
    const sizeBox = sizeControl(() => ink, AI, () => mul, (v) => { mul = v; });
    const eraseB = h('button', { type: 'button', class: 'btn sm wb-tool', title: 'Erase whole strokes by touching them', onclick: () => { erasing = !erasing; sync(); } }, 'Eraser');
    const undo = h('button', { type: 'button', class: 'btn sm', text: 'Undo', title: 'Undo', onclick: () => { if (!undoSt.length) return; redoSt.push(strokes); strokes = undoSt.pop(); redraw(); sync(); } });
    const redoB = h('button', { type: 'button', class: 'btn sm', text: 'Redo', title: 'Redo', onclick: () => { if (!redoSt.length) return; undoSt.push(strokes); strokes = redoSt.pop(); redraw(); sync(); } });
    const clear = h('button', { type: 'button', class: 'btn sm', text: 'Clear', title: 'Clear everything', onclick: () => { if (!strokes.length) return; snap(); strokes = []; redraw(); sync(); } });
    const add = h('button', { type: 'button', class: 'btn pri', disabled: true, text: 'Add to the board' });
    const sync = () => { undo.disabled = !undoSt.length; redoB.disabled = !redoSt.length; add.disabled = !strokes.length; eraseB.classList.toggle('on', erasing); svg.style.cursor = erasing ? 'cell' : 'crosshair'; };
    paintInkBtn(); sync();
    const bar = h('div', { class: 'wb-draw-bar' }, h('div', { class: 'wb-draw-tools' }, inkBtn, eraseB), h('div', { class: 'wb-draw-inks' }, ...swatches, ...customColors((c) => { color = c; erasing = false; paintInkBtn(); if (!panel.classList.contains('hide')) paintPanel(); sync(); }, color)), h('div', { class: 'wb-draw-size' }, sizeBox), h('div', { class: 'wb-draw-acts' }, undo, redoB, clear));
    const body = h('div', { 'data-nodirty': '', class: 'wb-draw' }, bar, panel, h('div', { class: 'wb-draw-pad' }, svg));
    const cancel = h('button', { type: 'button', class: 'btn', text: 'Cancel' });
    const m = window.PHS.modal('Draw on the board', body, h('div', { style: 'display:flex;gap:8px;justify-content:flex-end;width:100%' }, cancel, add), 'wide wb-draw-modal');
    cancel.onclick = () => { if (m.close) m.close(); };
    // the sheet is cut down to what you drew (with room for glows), turned into a see-through picture and placed in the middle of what you are looking at
    add.onclick = async () => {
      if (!strokes.length) return;
      add.disabled = true;
      try {
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, mw = 0;
        for (const { s, pts } of strokes) { mw = Math.max(mw, s.w); for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } }
        const pad = mw * 3 + 10;
        x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(W, x1 + pad); y1 = Math.min(H, y1 + pad);
        const bw = Math.max(8, x1 - x0), bh = Math.max(8, y1 - y0);
        const markup = '<svg xmlns="' + NS + '" viewBox="' + x0 + ' ' + y0 + ' ' + bw + ' ' + bh + '" width="' + Math.round(bw * K) + '" height="' + Math.round(bh * K) + '">' + AI.DEFS + strokes.map((x) => '<g>' + AI.strokeSvg(x.s) + '</g>').join('') + '</svg>';
        const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('The drawing could not be saved!')); i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup); });
        const cv = document.createElement('canvas'); cv.width = Math.round(bw * K); cv.height = Math.round(bh * K);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
        if (!blob || blob.size > MAX_PIC) { toast('That drawing is too big!', true); add.disabled = false; return; }
        const up = await api('POST', '/api/files?name=drawing.png', undefined, { raw: new File([blob], 'drawing.png', { type: 'image/png' }) });
        const w = Math.max(40, Math.min(1200, Math.round(bw)));
        const c = viewCenter();
        await api('POST', '/api/channels/' + st.ch + '/stickies', { kind: 'drawing', text: 'b:' + up.id, color: 'white', w, x: Math.round(clamp(c.x - w / 2, 0, st.W - w - 20)), y: Math.round(clamp(c.y - bh / 2, 0, st.H - bh - 20)) });
        if (m.close) m.close();
      } catch (e) { toast(e.message, true); add.disabled = false; }
    };
  }


  // ---------- ink on the board itself ----------
  // The board has one ink layer that everybody shares. Press Draw, pick an ink, and draw anywhere: every stroke is saved the moment the pen lifts and shows up for
  // everyone at once (no pictures, no waiting). Erase strokes by touching them with the Eraser; you can erase your own ink, and moderators can erase anyone's.
  const NSV = 'http://www.w3.org/2000/svg';
  const ptsOf = (d) => { const n = String(d).match(/-?\d*\.?\d+/g) || []; const out = []; for (let i = 0; i + 1 < n.length; i += 2) out.push([+n[i], +n[i + 1]]); return out; };
  const drawStroke = (rec) => {
    if (!st || !st.AI || !st.inkG || rec.el) return;
    const g = document.createElementNS(NSV, 'g');
    g.dataset.stk = rec.id;   // not data-sid: strokes and items count their ids separately, so a stroke could be mistaken for an item with the same number
    g.innerHTML = st.AI.strokeSvg({ t: rec.t, c: rec.c, w: rec.w, d: rec.d });
    st.inkG.append(g); rec.el = g;
  };
  function addStrokeRec(o) {
    if (!st || !o || o.channel_id !== st.ch || st.strokes.has(o.id)) return;
    const rec = { id: o.id, channel_id: o.channel_id, author: o.author, t: o.t, c: o.c, w: o.w, d: o.d, pts: ptsOf(o.d), el: null };
    st.strokes.set(o.id, rec);
    drawStroke(rec);
  }
  function removeStrokeRec(id) { const rec = st && st.strokes.get(id); if (!rec) return; if (rec.el) rec.el.remove(); st.strokes.delete(id); }
  // the ink layer is built once the ink engine (which comes with Keydown) has loaded
  async function startInk(mine) {
    const AI = await inkEngine();
    if (!AI || st !== mine || mine.inkG) return;   // built only once, or the ink already drawn would be wiped
    mine.AI = AI;
    mine.ink.innerHTML = AI.DEFS;
    mine.inkG = document.createElementNS(NSV, 'g'); mine.liveG = document.createElementNS(NSV, 'g');
    mine.ink.append(mine.inkG, mine.liveG);
    for (const rec of mine.strokes.values()) drawStroke(rec);
  }
  async function drawMode(on) {
    if (!st) return;
    const mine = st;
    if (!on) {
      if (!mine.draw) return;
      mine.draw.bar.remove(); mine.draw.ov.remove(); mine.frame.classList.remove('drawing'); mine.drawBtn.classList.remove('on');
      document.removeEventListener('keydown', mine.draw.esc, true);
      mine.draw = null;
      return;
    }
    if (mine.draw) return;
    await startInk(mine);
    const AI = mine.AI;
    if (!AI) return toast('The inks could not be loaded! Check your connection and try again!', true);
    if (st !== mine || mine.draw) return;
    const GROUPS = [['basic', 'Basic', AI.INKS.map(([id, name]) => [id, name])]].concat(AI.PACKS.map((pk) => [pk[0], pk[1], pk[2]]));
    const NAME = {}; GROUPS.forEach(([, , list]) => list.forEach(([id, name]) => { NAME[id] = name; }));
    const D = { ink: 'gel', color: 'cyan', mul: 1, group: 'basic', erase: false, mine: [], cur: null };
    mine.draw = D;
    const ov = document.createElementNS(NSV, 'svg');
    ov.setAttribute('class', 'wb-ov'); ov.setAttribute('width', mine.W); ov.setAttribute('height', mine.H);
    mine.world.append(ov); D.ov = ov;
    const sample = (id, c) => { const el = document.createElementNS(NSV, 'svg'); el.setAttribute('viewBox', '0 0 120 34'); el.setAttribute('class', 'wb-ink-sample'); el.innerHTML = '<g>' + AI.strokeSvg({ t: id, c, w: Math.min(14, AI.BASE[id] || 8), d: 'M10 24Q35 4 60 20T110 12' }) + '</g>'; return el; };
    const inkBtn = h('button', { type: 'button', class: 'btn sm wb-inkbtn', title: 'Choose an ink' });
    const panel = h('div', { class: 'wb-inks wb-inks-float hide' });
    const paintBtn = () => { inkBtn.textContent = ''; inkBtn.append(sample(D.ink, D.color), h('span', { text: NAME[D.ink] || D.ink }), h('span', { class: 'wb-car' }, ico('arrow-down'))); };
    const setErase = (v) => { D.erase = v; eraseB.classList.toggle('on', v); ov.style.cursor = v ? 'cell' : 'crosshair'; };
    const paintPanel = () => {
      panel.textContent = '';
      panel.append(h('div', { class: 'wb-ink-tabs' }, ...GROUPS.map(([id, name]) => h('button', { type: 'button', class: 'wb-ink-tab' + (id === D.group ? ' on' : ''), text: name, onclick: () => { D.group = id; paintPanel(); } }))));
      const grid = h('div', { class: 'wb-ink-grid' });
      for (const [id, name] of (GROUPS.find((x) => x[0] === D.group) || GROUPS[0])[2]) grid.append(h('button', { type: 'button', class: 'wb-ink-tile' + (id === D.ink ? ' on' : ''), title: name, onclick: () => { D.ink = id; setErase(false); panel.classList.add('hide'); paintBtn(); } }, sample(id, D.color), h('span', { text: name })));
      panel.append(grid);
    };
    inkBtn.onclick = () => { panel.classList.toggle('hide'); if (!panel.classList.contains('hide')) paintPanel(); };
    const swatches = AI.COLORS.map((c) => h('button', { type: 'button', class: 'wb-ink' + (c[0] === D.color ? ' on' : ''), style: 'background:' + c[1], title: c[0], 'aria-label': 'Color ' + c[0], onclick: () => { D.color = c[0]; setErase(false); markOn(c[0]); paintBtn(); if (!panel.classList.contains('hide')) paintPanel(); } }));
    const sizeBox = sizeControl(() => D.ink, AI, () => D.mul, (v) => { D.mul = v; });
    const eraseB = h('button', { type: 'button', class: 'btn sm wb-tool', text: 'Eraser', title: 'Erase strokes by touching them (your own; moderators can erase anyone\'s)', onclick: () => setErase(!D.erase) });
    const undo = h('button', { type: 'button', class: 'btn sm', text: 'Undo', title: 'Erase your last stroke', onclick: () => { const id = D.mine.pop(); if (id) eraseStroke(id); } });
    const manage = A.myPerm(mine.server, 16);
    const clear = manage ? h('button', { type: 'button', class: 'btn sm dng', text: 'Clear all', title: 'Erase all the ink on this board', onclick: () => { if (confirm('Erase ALL the ink on this board for everyone?')) api('DELETE', '/api/channels/' + mine.ch + '/strokes').catch((e) => toast(e.message, true)); } }) : null;
    const done = h('button', { type: 'button', class: 'btn pri sm', text: 'Done', title: 'Stop drawing (Esc)', onclick: () => drawMode(false) });
    paintBtn();
    D.bar = h('div', { class: 'wb-drawbar' }, h('div', { class: 'wb-drawbar-row' }, inkBtn, h('div', { class: 'wb-draw-inks' }, ...swatches, ...customColors((c) => { D.color = c; setErase(false); paintBtn(); if (!panel.classList.contains('hide')) paintPanel(); }, D.color)), h('div', { class: 'wb-draw-size' }, sizeBox), eraseB, undo, clear, done), panel);
    mine.frame.parentElement.append(D.bar);
    mine.frame.classList.add('drawing'); mine.drawBtn.classList.add('on');
    D.esc = (e) => { if (e.key === 'Escape' && mine.draw === D && !document.querySelector('.cp')) { e.stopPropagation(); if (!panel.classList.contains('hide')) panel.classList.add('hide'); else drawMode(false); } };
    document.addEventListener('keydown', D.esc, true);
    clearSel();
    const toWorld = (e) => { const r = mine.frame.getBoundingClientRect(); return [clamp((e.clientX - r.left - mine.tx) / mine.z, 0, mine.W), clamp((e.clientY - r.top - mine.ty) / mine.z, 0, mine.H)]; };   // ink never leaves the board
    const canErase = (rec) => rec.author === S.me.id || manage;
    function eraseStroke(id) {
      const rec = mine.strokes.get(id);
      if (!rec) return;
      removeStrokeRec(id);
      api('DELETE', '/api/strokes/' + id).catch((e) => { toast(e.message, true); addStrokeRec(rec); });
    }
    const eraseAt = (p) => { const r = 10 / mine.z; for (const rec of [...mine.strokes.values()]) if (canErase(rec) && rec.pts.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < rec.w / 2 + r)) eraseStroke(rec.id); };
    ov.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || (D.cur && D.cur.id !== e.pointerId)) return;
      e.preventDefault(); ov.setPointerCapture(e.pointerId); panel.classList.add('hide');
      const p = toWorld(e);
      if (D.erase) { D.cur = { id: e.pointerId, erase: true }; eraseAt(p); return; }
      const g = document.createElementNS(NSV, 'g'); mine.liveG.append(g);
      D.cur = { id: e.pointerId, pts: [p], last: p, g, s: { t: D.ink, c: D.color, w: Math.max(0.5, Math.min(200, AI.BASE[D.ink] * D.mul)), d: AI.pathOf([p]) } };
      g.innerHTML = AI.strokeSvg(D.cur.s);
    });
    ov.addEventListener('pointermove', (e) => {
      const c = D.cur; if (!c || c.id !== e.pointerId) return;
      const raw = toWorld(e);
      if (c.erase) { eraseAt(raw); return; }
      const k = 0.45, p = [c.last[0] + (raw[0] - c.last[0]) * k, c.last[1] + (raw[1] - c.last[1]) * k];   // smoothing: each point moves part of the way to the pointer
      if (Math.hypot(p[0] - c.last[0], p[1] - c.last[1]) < 1.8 / mine.z) return;
      c.pts.push(p); c.last = p; c.dirty = true;
      if (!D.rq) D.rq = requestAnimationFrame(() => { D.rq = 0; const cc = D.cur; if (cc && cc.dirty && !cc.erase) { cc.dirty = false; cc.s.d = AI.pathOf(cc.pts); cc.g.innerHTML = AI.strokeSvg(cc.s); } });
    });
    const end = async (e) => {
      const c = D.cur; if (!c || c.id !== e.pointerId) return;
      D.cur = null;
      if (c.erase) return;
      if (c.pts.length > 1) { c.pts.push(toWorld(e)); c.s.d = AI.pathOf(c.pts); c.g.innerHTML = AI.strokeSvg(c.s); }
      // saved the moment the pen lifts: everybody gets it at once (the drawn line stays until the saved one replaces it, so nothing flickers)
      try {
        const r = await api('POST', '/api/channels/' + mine.ch + '/strokes', { t: c.s.t, c: c.s.c, w: c.s.w, d: c.s.d });
        if (st === mine && r && r.stroke) { addStrokeRec(r.stroke); D.mine.push(r.stroke.id); }
      } catch (er) { toast(er.message, true); }
      c.g.remove();
    };
    ov.addEventListener('pointerup', end); ov.addEventListener('pointercancel', end);
  }

  function addMenu(anchor) {
    A.menu([
      { icon: 'r_sticky', label: 'Note', run: () => add('note') },
      { icon: 'edit', label: 'Big text', run: () => add('text') },
      { icon: 'r_picture', label: 'Picture', run: pickImage },
      { icon: 'pen', label: 'Drawing', run: openDraw },
      { icon: 'smile', label: 'Emoji', run: () => A.picker(anchor, (em) => add('emoji', em)) },
    ], anchor);
  }

  // ---------- keeping the board in step ----------
  const count = () => { if (st && st.count) st.count.textContent = st.items.size + (st.items.size === 1 ? ' item' : ' items') + ' · ' + ({ small: 'Small', medium: 'Medium', large: 'Large' }[st.size] || 'Medium') + ' board'; };
  // the one place that puts an item on the board: an item is only ever drawn once, whatever redraws or events come in
  function showItem(s) {
    const found = st.world.querySelectorAll('.wbi[data-sid="' + s.id + '"]');
    for (let i = 1; i < found.length; i++) found[i].remove();
    if (found.length) { paint(found[0], s); return found[0]; }
    const el = itemEl(s);
    st.world.append(el);
    return el;
  }
  function upsert(s) {
    if (!st || s.channel_id !== st.ch) return;
    st.items.set(s.id, s);
    S.stickies[s.channel_id] = [...st.items.values()];
    showItem(s);
    count();
  }
  function remove(id, chId) {
    if (!st || chId !== st.ch) return;
    st.items.delete(id);
    S.stickies[chId] = [...st.items.values()];
    const el = st.world.querySelector('.wbi[data-sid="' + id + '"]');
    if (el) el.remove();
    count();
  }
  function onEvent(t, d) {
    if (!st || !st.world || !st.world.isConnected) return;
    if (t === 'sticky_set') upsert(d.sticky);
    else if (t === 'sticky_del') remove(d.id, d.channel_id);
    else if (t === 'stroke_add') addStrokeRec(d.stroke);
    else if (t === 'stroke_del') { if (d.channel_id === st.ch) removeStrokeRec(d.id); }
    else if (t === 'strokes_clear') { if (d.channel_id === st.ch) for (const id of [...st.strokes.keys()]) removeStrokeRec(id); }
  }

  // ---------- the page ----------
  function render(m, ch, server) {
    const size = ch.board_size || 'medium';
    const [W, H] = WORLD[size] || WORLD.medium;
    if (st && st.draw) { try { st.draw.bar.remove(); document.removeEventListener('keydown', st.draw.esc, true); } catch (e) { /* gone */ } }
    const mine = (st = { ch: ch.id, server, size, W, H, items: new Map(), z: 1, tx: 0, ty: 0, top: 10 });
    const shell = document.querySelector('.shell');
    const top = h('div', { class: 'top' }, ib('back', 'Back', () => shell && shell.classList.remove('chat')), h('h2', {}, ico('r_sticky'), ch.name), h('div', { class: 'sp' }));
    if (ch.topic) top.insertBefore(h('div', { class: 'topic', text: ch.topic }), top.lastChild);
    m.append(top);
    const addBtn = h('button', { class: 'btn pri sm', type: 'button', onclick: (e) => addMenu(e.currentTarget) }, ico('plus'), 'Add');
    st.drawBtn = h('button', { class: 'btn sm wb-drawbtn', type: 'button', title: 'Draw right on the board with Bitbook\'s inks', onclick: () => drawMode(!st.draw) }, ico('pen'), 'Draw');
    st.count = h('span', { class: 'muted wb-count' });
    st.zlabel = h('span', { class: 'wb-zl', text: '100%' });
    const zbtn = (icon, title, fn) => h('button', { class: 'btn sm wb-zb', type: 'button', title, 'aria-label': title, onclick: fn }, ico(icon));
    const tools = h('div', { class: 'wb-tools' }, addBtn, st.drawBtn, st.count, h('div', { class: 'sp' }),
      zbtn('r_zout', 'Zoom out', () => zoomAt(st.z / 1.25, st.frame.clientWidth / 2, st.frame.clientHeight / 2)), st.zlabel, zbtn('r_zin', 'Zoom in', () => zoomAt(st.z * 1.25, st.frame.clientWidth / 2, st.frame.clientHeight / 2)), zbtn('r_fit', 'Show everything', fitAll));
    st.world = h('div', { class: 'wb-world', style: 'width:' + W + 'px;height:' + H + 'px' });
    st.strokes = new Map();
    st.ink = document.createElementNS(NSV, 'svg'); st.ink.setAttribute('class', 'wb-ink-layer'); st.ink.setAttribute('width', W); st.ink.setAttribute('height', H);
    st.world.append(st.ink);
    st.frame = h('div', { class: 'wb-frame', tabindex: 0 }, st.world);
    wireFrame(st.frame);
    m.append(h('div', { class: 'vview wbview' }, tools, st.frame));
    count();
    // where you were last time, or everything that is on the board
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(viewKey()) || 'null'); } catch (e) { /* none */ }
    requestAnimationFrame(async () => {
      if (st !== mine) return;
      if (saved && saved.z) { st.z = clamp(saved.z, minZoom(), 2.5); st.tx = saved.tx; st.ty = saved.ty; applyView(); } else applyView();
      // what this device already knows is drawn at once (no empty board, no flash), then the server's list brings it up to date
      const known = (S.stickies[ch.id] || []).slice();
      for (const s of known) { st.items.set(s.id, s); showItem(s); }
      count();
      if (known.length && !saved) fitAll();
      try {
        const r = await api('GET', '/api/channels/' + ch.id + '/stickies');
        if (st !== mine) return;
        const ids = new Set(r.stickies.map((x) => x.id));
        for (const el of [...st.world.querySelectorAll('.wbi')]) if (!ids.has(Number(el.dataset.sid))) { st.items.delete(Number(el.dataset.sid)); el.remove(); }
        for (const s of r.stickies) { st.items.set(s.id, s); showItem(s); }
        S.stickies[ch.id] = r.stickies;
        for (const o of r.strokes || []) addStrokeRec(o);
        startInk(mine);
        count();
        if (!saved) fitAll();
      } catch (e) { toast(e.message, true); }
    });
  }
  // paste a picture (Ctrl+V) while the board is open
  document.addEventListener('paste', (e) => {
    if (!st || !st.world || !st.world.isConnected) return;
    if (e.target && e.target.closest && e.target.closest('textarea, input')) return;
    const f = [...(e.clipboardData ? e.clipboardData.files : [])].find((x) => /^image\//.test(x.type));
    if (f) { e.preventDefault(); addImage(f); }
  });
  window.addEventListener('resize', () => { if (st && st.world && st.world.isConnected) applyView(); });
  window.PHWB = { render, onEvent };
})();
