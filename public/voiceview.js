// Phosphor voice channel layout: who is here, your voice controls, and a shared board of Stickies (notes, big text, big emoji) everyone in the channel sees live.
(() => {
  'use strict';
  const A = window.PHA;
  const { h, api, toast, ico, ib, avatar } = A;
  const { S } = window.PH;
  const V = window.PHVC;
  S.stickies = S.stickies || {};
  const P = (window.PHV = window.PHV || {});
  P.r_sticky = '<path d="M5 4h14v11l-5 5H5z"/><path d="M14 20v-5h5"/><path d="M8.5 9h7M8.5 12.5h4"/>';
  P.r_screen = '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/><path d="m9.5 10 2.5-2.5 2.5 2.5M12 7.5V13"/>';
  P.r_chevup = '<path d="m6 15 6-6 6 6"/>';
  P.r_picture = '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="m4.5 18 4.5-4.5 4 4 3-3 3.5 3.5"/>';
  P.r_camera = '<rect x="3" y="6" width="13" height="12" rx="2.5"/><path d="m16 10.5 5-3v9l-5-3z"/>';
  P.r_sndbd = '<rect x="3" y="3" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><path d="M13.5 19h7.5M17.2 15.5v7"/>';
  P.r_layout = '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9.5 4v16"/>';
  P.r_micon = '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>';
  const COLORS = { yellow: '#ffe97a', orange: '#ffb066', pink: '#ffb3d1', blue: '#9fd8ff', green: '#b4f0b0', purple: '#d4b8ff', white: '#f4f6f8' };
  const ORDER = Object.keys(COLORS);
  const state = { ch: null, board: null };

  // shared screens: one big picture per person who is sharing (the <video> elements live in voice.js so they do not flicker when this redraws)
  function screens() {
    const box = h('div', { class: 'vscreens' });
    for (const [uid, el] of V.vEls) {
      const who = uid === S.me.id ? S.me : ((S.voice[S.cur.channel] || []).find((x) => x.user.id === uid) || {}).user;
      const card = h('div', { class: 'vscreen' }, el, h('div', { class: 'vs-nm', text: uid === S.me.id ? 'You are sharing your screen' : (who ? who.display : 'Someone') + ' is sharing their screen' }),
        h('button', { class: 'vs-fs', title: 'Full screen', 'aria-label': 'Full screen', onclick: () => { if (el.requestFullscreen) el.requestFullscreen().catch(() => {}); } }, '⤢'));
      box.append(card);
    }
    return box;
  }
  // ---------- layouts: where the people and the shared screens sit (drag a panel to an edge to dock it there, drag the divider to resize) ----------
  const LAY_KEY = 'phosphor_vlayout_v1';
  const PRESETS = [
    { id: 'stack', name: 'Screen on top', l: { dir: 'col', first: 'screens', ratio: 0.72 } },
    { id: 'strip', name: 'People on top', l: { dir: 'col', first: 'people', ratio: 0.24 } },
    { id: 'left', name: 'People on the left', l: { dir: 'row', first: 'people', ratio: 0.24 } },
    { id: 'right', name: 'People on the right', l: { dir: 'row', first: 'screens', ratio: 0.76 } },
  ];
  const okLay = (l) => l && (l.dir === 'row' || l.dir === 'col') && (l.first === 'people' || l.first === 'screens') && l.ratio > 0.1 && l.ratio < 0.9;
  let lay = (() => { try { const l = JSON.parse(localStorage.getItem(LAY_KEY) || 'null'); if (okLay(l)) return l; } catch (e) { /* none saved */ } return { ...PRESETS[0].l }; })();
  const saveLay = () => { try { localStorage.setItem(LAY_KEY, JSON.stringify(lay)); } catch (e) { /* fine */ } };
  const defRatio = (first) => (first === 'people' ? 0.24 : 0.72);
  function pane(id, title, content) {
    const p = h('div', { class: 'vpn vpn-' + id, 'data-panel': id });
    if (S.vEdit) p.append(h('div', { class: 'vpn-head', title: 'Drag me to an edge of the layout', onpointerdown: (e) => startPanelDrag(e, id) }, h('span', { class: 'vpn-grip', text: '⋮⋮' }), h('b', { text: title })));
    p.append(h('div', { class: 'vpn-body' }, content));
    return p;
  }
  function layoutView(ch) {
    const dir = innerWidth < 760 ? 'col' : lay.dir;
    const hasScreens = V.vEls.size > 0;
    const root = h('div', { class: 'vlay ' + dir + (S.vEdit ? ' editing' : '') });
    const people = pane('people', 'People', tiles(ch));
    if (!hasScreens && !S.vEdit) { people.classList.add('solo'); root.append(people); return root; }
    const screensPane = pane('screens', 'Shared screens', hasScreens ? screens() : h('div', { class: 'muted vpn-empty', text: 'A shared screen will show up here' }));
    const [a, b] = lay.first === 'people' ? [people, screensPane] : [screensPane, people];
    a.style.flex = '0 0 calc(' + lay.ratio * 100 + '% - 4px)';
    b.style.flex = '1 1 0';
    root.append(a, splitter(root, a, dir), b);
    return root;
  }
  function splitter(root, first, dir) {
    const sp = h('div', { class: 'vsplit ' + dir, title: 'Drag to resize (double-click to reset)' });
    sp.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      sp.setPointerCapture(e.pointerId);
      const r = root.getBoundingClientRect();
      const mv = (ev) => { const pos = dir === 'row' ? (ev.clientX - r.left) / r.width : (ev.clientY - r.top) / r.height; lay.ratio = Math.max(0.12, Math.min(0.88, pos)); first.style.flex = '0 0 calc(' + lay.ratio * 100 + '% - 4px)'; };
      const up = () => { sp.removeEventListener('pointermove', mv); sp.removeEventListener('pointerup', up); saveLay(); };
      sp.addEventListener('pointermove', mv);
      sp.addEventListener('pointerup', up);
    });
    sp.addEventListener('dblclick', () => { lay.ratio = defRatio(lay.first); saveLay(); refresh(); });
    return sp;
  }
  // drag a panel by its header: a preview shows where it will dock (the nearest edge), and letting go puts it there
  function startPanelDrag(e, id) {
    const root = document.querySelector('.vlay');
    if (!root) return;
    e.preventDefault();
    const grip = e.currentTarget;
    grip.setPointerCapture(e.pointerId);
    const ov = h('div', { class: 'vdrop' });
    root.append(ov);
    let zone = null;
    const SHAPE = { left: [0, 0, 0.5, 1], right: [0.5, 0, 0.5, 1], top: [0, 0, 1, 0.5], bottom: [0, 0.5, 1, 0.5] };
    const mv = (ev) => {
      const r = root.getBoundingClientRect();
      const x = (ev.clientX - r.left) / r.width, y = (ev.clientY - r.top) / r.height;
      if (x < -0.05 || x > 1.05 || y < -0.05 || y > 1.05) { zone = null; ov.style.display = 'none'; return; }
      const d = { left: x, right: 1 - x, top: y, bottom: 1 - y };
      zone = Object.keys(d).sort((p, q) => d[p] - d[q])[0];
      const [l, t, w, hh] = SHAPE[zone];
      ov.style.cssText = 'display:block;left:' + l * 100 + '%;top:' + t * 100 + '%;width:' + w * 100 + '%;height:' + hh * 100 + '%';
    };
    const up = () => {
      grip.removeEventListener('pointermove', mv);
      grip.removeEventListener('pointerup', up);
      ov.remove();
      if (!zone) return;
      const other = id === 'people' ? 'screens' : 'people';
      const first = zone === 'left' || zone === 'top' ? id : other;
      lay = { dir: zone === 'left' || zone === 'right' ? 'row' : 'col', first, ratio: defRatio(first) };
      saveLay();
      refresh();
    };
    grip.addEventListener('pointermove', mv);
    grip.addEventListener('pointerup', up);
  }
  const diagram = (l) => h('span', { class: 'lay-dg ' + l.dir }, ...(l.first === 'people' ? ['p', 's'] : ['s', 'p']).map((k, i) => h('i', { class: k, style: 'flex:' + (i === 0 ? l.ratio : 1 - l.ratio) })));
  function layoutMenu(anchor) {
    const old = document.querySelector('.lay-pop');
    if (old) { old._off && document.removeEventListener('mousedown', old._off, true); old.remove(); return; }
    const pop = h('div', { class: 'lay-pop', role: 'dialog', 'aria-label': 'Voice layout' });
    const draw = () => {
      pop.textContent = '';
      const cur = PRESETS.find((p) => p.l.dir === lay.dir && p.l.first === lay.first);
      pop.append(h('div', { class: 'snd-head' }, h('b', { text: 'Voice layout' }), h('span', { class: 'muted', text: 'Where people and screens sit' })),
        h('div', { class: 'lay-grid' }, ...PRESETS.map((p) => h('button', { class: 'lay-card' + (cur === p ? ' on' : ''), type: 'button', onclick: () => { lay = { ...p.l }; saveLay(); refresh(); draw(); } }, diagram(p.l), h('span', { text: p.name })))),
        h('button', { class: 'btn sm' + (S.vEdit ? ' pri' : ''), type: 'button', onclick: () => { S.vEdit = !S.vEdit; refresh(); draw(); } }, S.vEdit ? 'Done arranging' : 'Arrange by dragging'),
        ...(S.vEdit ? [h('div', { class: 'muted', style: 'font-size:12px', text: 'Drag a panel by its title to the edge where you want it, and drag the divider between panels to resize.' })] : []),
        h('button', { class: 'btn sm', type: 'button', text: 'Reset layout', onclick: () => { lay = { ...PRESETS[0].l }; saveLay(); refresh(); draw(); } }));
    };
    draw();
    document.body.append(pop);
    const r = anchor.getBoundingClientRect();
    pop.style.top = r.bottom + 8 + 'px';
    pop.style.left = Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, r.right - pop.offsetWidth)) + 'px';
    pop._off = (ev) => { if (!pop.contains(ev.target) && !anchor.contains(ev.target)) { document.removeEventListener('mousedown', pop._off, true); pop.remove(); } };
    document.addEventListener('mousedown', pop._off, true);
  }
  function tiles(ch) {
    const wrap = h('div', { class: 'vstage' });
    const here = S.voice[ch.id] || [];
    if (!here.length) wrap.append(h('div', { class: 'muted vempty', text: 'Nobody is in this voice channel yet. Join and say hi!' }));
    for (const v of here) {
      const cam = V.camEls.get(v.user.id);
      if (cam) cam.classList.toggle('mine', v.user.id === S.me.id);
      wrap.append(h('div', { class: 'vtile' + (cam ? ' cam' : '') + (S.speaking.has(v.user.id) ? ' speaking' : ''), 'data-vu': v.user.id, style: '--uc:' + (v.user.color && /^#[0-9a-f]{6}$/i.test(v.user.color) ? v.user.color : '#2a6fdb') },
        cam ? h('div', { class: 'vt-cam' }, cam) : h('div', { class: 'vt-av' }, avatar(v.user, 'lg')),
        h('div', { class: 'vt-nm' }, v.user.display, v.deaf ? ico('r_volumeOff') : v.muted ? ico('r_micOff') : null),
        V.ch === ch.id && v.user.id !== S.me.id && V.state.get(v.user.id) && V.state.get(v.user.id) !== 'connected' ? h('div', { class: 'vt-st', text: V.state.get(v.user.id) === 'failed' ? 'Cannot connect' : 'Connecting...' }) : null));
    }
    return wrap;
  }
  function controls(ch) {
    const wrap = h('div', { class: 'vctl' });
    if (V.ch === ch.id) {
      wrap.append(
        h('button', { class: 'vc-btn' + (V.muted ? ' off' : ''), title: V.muted ? 'Unmute' : 'Mute', onclick: () => V.setMute() }, ico(V.muted ? 'r_micOff' : 'r_micon'), V.muted ? 'Unmute' : 'Mute'),
        h('button', { class: 'vc-btn' + (V.deaf ? ' off' : ''), title: V.deaf ? 'Undeafen' : 'Deafen', onclick: () => V.setDeaf() }, ico('r_volumeOff'), V.deaf ? 'Undeafen' : 'Deafen'),
        h('button', { class: 'vc-btn' + (V.cam ? ' on' : ''), title: V.cam ? 'Turn your camera off' : 'Turn your camera on', onclick: () => V.camera() }, ico('r_camera'), V.cam ? 'Camera off' : 'Camera'),
        h('button', { class: 'vc-btn' + (V.screen ? ' on' : ''), title: V.screen ? 'Stop sharing your screen' : 'Share your screen', onclick: () => V.share() }, ico('r_screen'), V.screen ? 'Stop sharing' : 'Share screen'),
        h('button', { class: 'vc-btn', title: 'Play a sound for everyone in the call', onclick: (e) => soundboard(e.currentTarget) }, ico('r_sndbd'), 'Soundboard'),
        h('button', { class: 'vc-btn leave', title: 'Leave voice', onclick: () => V.leave() }, ico('x'), 'Leave'));
    } else wrap.append(h('button', { class: 'btn pri', text: V.ch ? 'Switch to this voice channel' : 'Join voice', onclick: () => V.join(ch.id) }));
    return wrap;
  }

  // ---------- the board ----------
  const byId = (id) => (S.stickies[state.ch] || []).find((s) => s.id === id);
  function stickyEl(s) {
    const el = h('div', { class: 'stk stk-' + s.kind + ' stk-c-' + s.color, 'data-sid': s.id });
    paint(el, s);
    return el;
  }
  // ---------- picture stickies: a click selects the picture (corner handles resize it), another click switches to crop handles, and so on ----------
  const IMG_W = 236, MIN_W = 100, MAX_W = 1100;
  const natCache = {};
  const parseImg = (text) => { const m = /^b:(\d+)(?:;w=(\d+))?(?:;c=([\d.]+),([\d.]+),([\d.]+),([\d.]+))?$/.exec(text || ''); return m ? { id: +m[1], w: m[2] ? +m[2] : IMG_W, c: m[3] !== undefined ? [+m[3], +m[4], +m[5], +m[6]] : [0, 0, 1, 1] } : null; };
  const encImg = (st) => 'b:' + st.id + ';w=' + Math.round(st.w) + (st.c[0] === 0 && st.c[1] === 0 && st.c[2] === 1 && st.c[3] === 1 ? '' : ';c=' + st.c.map((x) => (+x).toFixed(4)).join(','));
  const fitImg = (img, c) => { const w = c[2] - c[0], hh = c[3] - c[1]; img.style.width = 100 / w + '%'; img.style.left = -c[0] / w * 100 + '%'; img.style.top = -c[1] / hh * 100 + '%'; };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const repaintId = (id) => { const e = state.board && state.board.querySelector('[data-sid="' + id + '"]'); const s = byId(id); if (e && s) paint(e, s); };
  function commitImage(el, s, st, left, top) {
    const b = state.board.getBoundingClientRect();
    s.text = encImg(st);
    s.x = clamp(Math.round((left - b.left) / b.width * 1000), 0, 1000);
    s.y = clamp(Math.round((top - b.top) / b.height * 1000), 0, 1000);
    api('PATCH', '/api/stickies/' + s.id, { text: s.text, x: s.x, y: s.y }).catch((e) => toast(e.message, true));
    paint(el, s);
  }
  function startResize(e, el, s, st, dir) {
    e.stopPropagation(); e.preventDefault();
    const b = state.board.getBoundingClientRect(), r0 = el.getBoundingClientRect();
    const sx = dir.includes('e') ? 1 : -1, sy = dir.includes('s') ? 1 : -1;
    const ratio = r0.height / r0.width, x0 = e.clientX;
    let cur = { nw: r0.width, left: r0.left, top: r0.top };
    el._drag = true;
    e.target.setPointerCapture(e.pointerId);
    const mv = (ev) => {
      const nw = clamp(r0.width + sx * (ev.clientX - x0), MIN_W, MAX_W), nh = nw * ratio;
      cur = { nw, left: sx > 0 ? r0.left : r0.right - nw, top: sy > 0 ? r0.top : r0.bottom - nh };
      el.style.width = nw + 'px';
      el.style.left = (cur.left - b.left) / b.width * 100 + '%';
      el.style.top = (cur.top - b.top) / b.height * 100 + '%';
    };
    const up = () => { e.target.removeEventListener('pointermove', mv); e.target.removeEventListener('pointerup', up); el._drag = false; st.w = cur.nw; commitImage(el, s, st, cur.left, cur.top); };
    e.target.addEventListener('pointermove', mv);
    e.target.addEventListener('pointerup', up);
  }
  function startCrop(e, el, s, st, dir) {
    e.stopPropagation(); e.preventDefault();
    const pic = el.querySelector('.stk-pic'), img = el.querySelector('.stk-img'), full = el.querySelector('.stk-full');
    const pr = pic.getBoundingClientRect(), er = el.getBoundingClientRect(), b = state.board.getBoundingClientRect();
    const c0 = st.c.slice();
    const Wf = pr.width / (c0[2] - c0[0]), Hf = pr.height / (c0[3] - c0[1]);   // how big the whole picture is on screen
    const x0 = e.clientX, y0 = e.clientY;
    let c = c0.slice(), left = er.left, top = er.top, w = er.width;
    el._drag = true;
    e.target.setPointerCapture(e.pointerId);
    const mv = (ev) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      c = c0.slice();
      if (dir.includes('w')) c[0] = clamp(c0[0] + dx / Wf, 0, c0[2] - 0.05);
      if (dir.includes('e')) c[2] = clamp(c0[2] + dx / Wf, c0[0] + 0.05, 1);
      if (dir.includes('n')) c[1] = clamp(c0[1] + dy / Hf, 0, c0[3] - 0.05);
      if (dir.includes('s')) c[3] = clamp(c0[3] + dy / Hf, c0[1] + 0.05, 1);
      left = er.left + (c[0] - c0[0]) * Wf;
      top = er.top + (c[1] - c0[1]) * Hf;
      w = er.width + ((c[2] - c[0]) - (c0[2] - c0[0])) * Wf;
      el.style.left = (left - b.left) / b.width * 100 + '%';
      el.style.top = (top - b.top) / b.height * 100 + '%';
      el.style.width = w + 'px';
      pic.style.aspectRatio = String(((c[2] - c[0]) * Wf) / ((c[3] - c[1]) * Hf));
      fitImg(img, c);
      if (full) fitImg(full, c);
    };
    const up = () => { e.target.removeEventListener('pointermove', mv); e.target.removeEventListener('pointerup', up); el._drag = false; st.c = c; st.w = w; commitImage(el, s, st, left, top); };
    e.target.addEventListener('pointermove', mv);
    e.target.addEventListener('pointerup', up);
  }
  function paintImage(el, s, bar) {
    const st = parseImg(s.text);
    if (!st) { el.append(h('div', { class: 'muted', text: '(picture)' })); return; }
    const src = A.blobUrl(st.id);
    el.style.width = st.w + 'px';
    el.style.setProperty('--rot', '0deg');
    const mode = state.sel === s.id ? state.mode : '';
    if (mode) el.classList.add('sel', 'sel-' + mode);
    bar.insertBefore(h('button', { class: 'stk-x', title: 'Open the picture big', 'aria-label': 'Open the picture big', onclick: () => window.open(src, '_blank', 'noopener') }, '⤢'), bar.lastChild);
    const pic = h('div', { class: 'stk-pic' });
    const img = h('img', { class: 'stk-img', src, alt: 'Picture on the board', draggable: 'false' });
    const full = mode === 'crop' ? h('img', { class: 'stk-full', src, alt: '', draggable: 'false' }) : null;
    const layout = () => {
      const n = natCache[st.id];
      pic.style.aspectRatio = n ? String(((st.c[2] - st.c[0]) * n.w) / ((st.c[3] - st.c[1]) * n.h)) : '4 / 3';
      fitImg(img, st.c);
      if (full) fitImg(full, st.c);
    };
    img.onload = () => { if (!natCache[st.id]) { natCache[st.id] = { w: img.naturalWidth, h: img.naturalHeight }; } layout(); };
    layout();
    if (full) pic.append(full);
    const clip = h('div', { class: 'stk-clip' }, img);
    pic.append(clip);
    el.append(pic);
    if (mode === 'resize') for (const d of ['nw', 'ne', 'sw', 'se']) el.append(h('div', { class: 'stk-h h-' + d, 'data-dir': d, onpointerdown: (e) => startResize(e, el, s, parseImg(s.text), d) }));
    if (mode === 'crop') for (const d of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) pic.append(h('div', { class: 'stk-h stk-hc h-' + d, 'data-dir': d, onpointerdown: (e) => startCrop(e, el, s, parseImg(s.text), d) }));
    // a click (not a drag) on the picture: select it, then switch between resize and crop
    el._edit = () => {
      if (state.sel === s.id) state.mode = state.mode === 'resize' ? 'crop' : 'resize';
      else { const prev = state.sel; state.sel = s.id; state.mode = 'resize'; if (prev) repaintId(prev); }
      paint(el, byId(s.id) || s);
    };
  }
  function paint(el, s) {
    el.className = 'stk stk-' + s.kind + ' stk-c-' + s.color;
    el.style.left = s.x / 10 + '%';
    el.style.top = s.y / 10 + '%';
    el.style.setProperty('--rot', s.rot + 'deg');
    if (el._drag) return;
    const editing = el.querySelector('textarea:focus');
    if (editing) return;
    el._edit = null;
    el.textContent = '';
    const bar = h('div', { class: 'stk-bar' },
      h('span', { class: 'stk-by', text: s.author.display }),
      s.kind === 'note' ? h('button', { class: 'stk-x', title: 'Change color', 'aria-label': 'Change color', onclick: () => { const i = ORDER.indexOf(s.color); api('PATCH', '/api/stickies/' + s.id, { color: ORDER[(i + 1) % ORDER.length] }).catch((e) => toast(e.message, true)); } }, '●') : null,
      h('button', { class: 'stk-x', title: 'Remove', 'aria-label': 'Remove', onclick: () => api('DELETE', '/api/stickies/' + s.id).catch((e) => toast(e.message, true)) }, ico('x')));
    el.append(bar);
    if (s.kind === 'image') {
      paintImage(el, s, bar);
    } else if (s.kind === 'emoji') {
      const ce = /^c:(\d+)$/.exec(s.text) && S.emojis.find((e) => e.id === Number(/^c:(\d+)$/.exec(s.text)[1]));
      el.append(ce ? h('div', { class: 'stk-emoji' }, h('img', { src: A.blobUrl(ce.blob_id), alt: ce.name, draggable: 'false' })) : h('div', { class: 'stk-emoji', text: s.text }));
    } else {
      // the note shows its words drawn with Keydown; a click (not a drag) opens the plain text to edit, and leaving it draws them again
      const view = h('div', { class: 'stk-view' + (s.kind === 'text' ? ' big' : ''), tabindex: 0, title: 'Click to edit' });
      const ta = h('textarea', { class: 'stk-ta hide', maxlength: 400, placeholder: s.kind === 'text' ? 'Type something big...' : 'Write a note...', rows: s.kind === 'text' ? 2 : 4, spellcheck: 'false' });
      ta.value = s.text;
      let was = s.text;
      const show = () => {
        if (!ta.value.trim()) { view.classList.add('blank'); view.textContent = s.kind === 'text' ? 'Click to type something big...' : 'Click to write a note...'; }
        else { view.classList.remove('blank'); A.renderContent(view, ta.value); }
      };
      const edit = () => { view.classList.add('hide'); ta.classList.remove('hide'); ta.focus(); };
      el._edit = edit;
      view.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); edit(); } });
      ta.addEventListener('blur', () => {
        if (ta.value !== was) { was = ta.value; s.text = ta.value; api('PATCH', '/api/stickies/' + s.id, { text: ta.value }).catch((e) => toast(e.message, true)); }
        ta.classList.add('hide'); view.classList.remove('hide'); show();
      });
      ta.addEventListener('pointerdown', (e) => e.stopPropagation());
      show();
      el.append(view, ta);
    }
  }
  function drag(el, board) {
    el.addEventListener('pointerdown', (e) => {
      if (e.target.closest('textarea, button, .stk-h')) return;
      const downOnWords = !!e.target.closest('.stk-view') || (el.classList.contains('stk-image') && !e.target.closest('.stk-bar, .stk-h'));   // (with pointer capture the release is reported on the sticky itself)
      const id = Number(el.dataset.sid);
      const b = board.getBoundingClientRect(), r = el.getBoundingClientRect();
      const dx = e.clientX - r.left, dy = e.clientY - r.top;
      el._drag = true;
      el.classList.add('dragging');
      el.setPointerCapture(e.pointerId);
      const mv = (ev) => {
        moved = Math.max(moved, Math.abs(ev.clientX - e.clientX) + Math.abs(ev.clientY - e.clientY) > 4 ? 1 : 0);
        const left = Math.max(0, Math.min(b.width - r.width, ev.clientX - b.left - dx));
        const top = Math.max(0, Math.min(b.height - r.height, ev.clientY - b.top - dy));
        el.style.left = left / b.width * 100 + '%';
        el.style.top = top / b.height * 100 + '%';
      };
      let moved = 0;
      const up = (ev) => {
        if (!moved && el._edit && downOnWords) { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el._drag = false; el.classList.remove('dragging'); el._edit(); return; }
        el.removeEventListener('pointermove', mv);
        el.removeEventListener('pointerup', up);
        el._drag = false;
        el.classList.remove('dragging');
        const left = Math.max(0, Math.min(b.width - r.width, ev.clientX - b.left - dx));
        const top = Math.max(0, Math.min(b.height - r.height, ev.clientY - b.top - dy));
        const s = byId(id);
        if (s) { s.x = Math.round(left / b.width * 1000); s.y = Math.round(top / b.height * 1000); }
        api('PATCH', '/api/stickies/' + id, { x: Math.round(left / b.width * 1000), y: Math.round(top / b.height * 1000) }).catch((er) => toast(er.message, true));
      };
      el.addEventListener('pointermove', mv);
      el.addEventListener('pointerup', up);
    });
  }
  function upsert(s) {
    const list = (S.stickies[s.channel_id] ||= []);
    const i = list.findIndex((x) => x.id === s.id);
    if (i >= 0) list[i] = s; else list.push(s);
    if (state.ch !== s.channel_id || !state.board) return;
    let el = state.board.querySelector('[data-sid="' + s.id + '"]');
    if (!el) { el = stickyEl(s); drag(el, state.board); state.board.append(el); el.classList.add('stk-in'); } else paint(el, s);
    count();
  }
  function remove(id, chId) {
    S.stickies[chId] = (S.stickies[chId] || []).filter((s) => s.id !== id);
    if (state.ch !== chId || !state.board) return;
    const el = state.board.querySelector('[data-sid="' + id + '"]');
    if (el) { el.classList.add('stk-out'); setTimeout(() => el.remove(), 180); }
    count();
  }
  function setDrawer(open) {
    S.stkOpen = open;
    if (!state.drawer) return;
    state.drawer.classList.toggle('open', open);
    const hd = state.drawer.querySelector('.vdrawer-h');
    if (hd) hd.setAttribute('aria-expanded', String(open));
  }
  function count() {
    const c = document.getElementById('stk-count');
    if (c) c.textContent = (S.stickies[state.ch] || []).length + ' on the board';
  }
  // pictures: pick a file, paste one (Ctrl+V) or drop one on the board; it is uploaded and then pinned as a polaroid-style sticky
  const MAX_PIC = 5 * 1024 * 1024;
  async function addImage(ch, file, at) {
    if (!file || !/^image\//.test(file.type)) return toast('That is not a picture!', true);
    if (file.size > MAX_PIC) return toast('Pictures can be up to 5 MB!', true);
    try {
      toast('Adding your picture...');
      const up = await api('POST', '/api/files?name=' + encodeURIComponent(file.name || 'picture'), undefined, { raw: file });
      const n = (S.stickies[ch.id] || []).length;
      const x = at ? at.x : 120 + (n * 60) % 500, y = at ? at.y : 90 + (n * 45) % 300;
      await api('POST', '/api/channels/' + ch.id + '/stickies', { kind: 'image', text: 'b:' + up.id, color: 'white', x, y });
    } catch (e) { toast(e.message, true); }
  }
  function pickImage(ch) {
    const inp = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', class: 'hide' });
    inp.onchange = () => { if (inp.files[0]) addImage(ch, inp.files[0]); inp.remove(); };
    document.body.append(inp);
    inp.click();
  }
  document.addEventListener('paste', (e) => {
    if (!state.board || !state.board.isConnected) return;
    if (e.target && e.target.closest && e.target.closest('textarea, input')) return;
    const f = [...(e.clipboardData ? e.clipboardData.files : [])].find((x) => /^image\//.test(x.type));
    const f2 = f || [...(e.clipboardData ? e.clipboardData.items : [])].map((i) => i.kind === 'file' && /^image\//.test(i.type) ? i.getAsFile() : null).find(Boolean);
    const ch = A.chanById(state.ch);
    if (f2 && ch) { e.preventDefault(); addImage(ch.ch, f2); }
  });
  function add(ch, kind, text) {
    const board = state.board;
    const n = (S.stickies[ch.id] || []).length;
    // spread new ones out so they do not stack exactly
    const x = 40 + (n % 4) * 230 + Math.round(Math.random() * 25), y = 40 + (Math.floor(n / 4) % 2) * 430 + Math.round(Math.random() * 25);
    api('POST', '/api/channels/' + ch.id + '/stickies', { kind, text: text || '', color: ORDER[n % ORDER.length], x, y }).catch((e) => toast(e.message, true));
    void board;
  }

  // ---------- the whole view ----------
  // a voice channel: who is here, your controls and any shared screen
  function render(m, ch, server) {
    if (ch.type === 'whiteboard') { renderBoard(m, ch, server); return; }
    state.ch = ch.id;
    state.board = null;
    state.drawer = null;
    const shell = document.querySelector('.shell');
    const top = h('div', { class: 'top' }, ib('back', 'Back', () => shell && shell.classList.remove('chat')), h('h2', {}, ico('r_volume'), ch.name), h('div', { class: 'sp' }));
    if (ch.topic) top.insertBefore(h('div', { class: 'topic', text: ch.topic }), top.lastChild);
    top.append(ib('r_layout', 'Voice layout: where people and shared screens sit', (e) => layoutMenu(e.currentTarget)));
    m.append(top);
    const view = h('div', { class: 'vview' });
    const head = h('div', { class: 'vhead' }, layoutView(ch), controls(ch));
    head.id = 'vhead';
    state.hadScreens = V.vEls.size > 0;
    view.append(head);
    m.append(view);
  }
  // a Whiteboard channel: the shared board of Stickies (notes, pictures, big text and emoji that everyone sees live)
  function renderBoard(m, ch, server) {
    if (window.PHWB) { window.PHWB.render(m, ch, server); return; }   // the big pannable, zoomable board lives in whiteboard.js
    state.ch = ch.id;
    state.drawer = null;
    const shell = document.querySelector('.shell');
    const top = h('div', { class: 'top' }, ib('back', 'Back', () => shell && shell.classList.remove('chat')), h('h2', {}, ico('r_sticky'), ch.name), h('div', { class: 'sp' }));
    if (ch.topic) top.insertBefore(h('div', { class: 'topic', text: ch.topic }), top.lastChild);
    m.append(top);
    const view = h('div', { class: 'vview wbview' });
    const tools = h('div', { class: 'vtools' }, h('span', { class: 'muted', id: 'stk-count', text: '' }), h('div', { class: 'sp' }),
      h('button', { class: 'btn sm', onclick: () => add(ch, 'note') }, ico('plus'), 'Note'),
      h('button', { class: 'btn sm', title: 'Add a picture (you can also paste or drop one on the board)', onclick: () => pickImage(ch) }, ico('r_picture'), 'Picture'),
      h('button', { class: 'btn sm', onclick: () => add(ch, 'text') }, ico('plus'), 'Big text'),
      h('button', { class: 'btn sm', onclick: (e) => window.PHS.picker(e.currentTarget, (em) => add(ch, 'emoji', em)) }, ico('smile'), 'Emoji'));
    const board = h('div', { class: 'vboard' });
    state.board = board;
    board.addEventListener('pointerdown', (e) => { if (e.target === board && state.sel) { const p = state.sel; state.sel = null; repaintId(p); } });
    board.addEventListener('dragover', (e) => { if ([...(e.dataTransfer ? e.dataTransfer.types : [])].includes('Files')) { e.preventDefault(); board.classList.add('drop-pic'); } });
    board.addEventListener('dragleave', () => board.classList.remove('drop-pic'));
    board.addEventListener('drop', (e) => {
      board.classList.remove('drop-pic');
      const f = e.dataTransfer && [...e.dataTransfer.files].find((x) => /^image\//.test(x.type));
      if (!f) return;
      e.preventDefault();
      const r = board.getBoundingClientRect();
      addImage(ch, f, { x: Math.max(0, Math.min(800, Math.round((e.clientX - r.left - 100) / r.width * 1000))), y: Math.max(0, Math.min(700, Math.round((e.clientY - r.top - 60) / r.height * 1000))) });
    });
    for (const s of S.stickies[ch.id] || []) { const el = stickyEl(s); drag(el, board); board.append(el); }
    if (!(S.stickies[ch.id] || []).length) board.append(h('div', { class: 'vboard-hint muted', text: 'This board is empty. Add a note, a picture, some big text or an emoji: everyone here sees it live, and anyone can move it!' }));
    view.append(tools, board);
    m.append(view);
    count();
    load(ch.id);
  }
  async function load(chId) {
    try {
      const r = await api('GET', '/api/channels/' + chId + '/stickies');
      S.stickies[chId] = r.stickies;
      if (state.ch !== chId || !state.board) return;
      state.board.textContent = '';
      for (const s of r.stickies) { const el = stickyEl(s); drag(el, state.board); state.board.append(el); }
      if (!r.stickies.length) state.board.append(h('div', { class: 'vboard-hint muted', text: 'This board is empty. Add a note, a picture, some big text or an emoji: everyone here sees it live, and anyone can move it!' }));
      count();
    } catch (e) { toast(e.message, true); }
  }
  // voice changes (someone joins, mutes, you connect...): redraw the people and your controls without touching the board
  function refresh() {
    const head = document.getElementById('vhead');
    const f = A.chanById(S.cur.channel);
    if (!head || !f || f.ch.type !== 'voice') return;
    head.textContent = '';
    head.append(layoutView(f.ch), controls(f.ch));
    // when someone starts sharing a screen the drawer goes down by itself, so the picture has the room (the handle brings it back)
    const has = V.vEls.size > 0;
    if (has && !state.hadScreens) setDrawer(false);
    state.hadScreens = has;
  }
  // ---------- the Soundboard: short sounds everyone in the call hears ----------
  S.sounds = S.sounds || {};
  const SND_MAX = 600 * 1024;
  async function loadSounds(sid) {
    const r = await api('GET', '/api/servers/' + sid + '/sounds');
    S.sounds[sid] = r.sounds;
  }
  function closeSoundboard() { const o = document.querySelector('.snd-pop'); if (o) { o._off && document.removeEventListener('mousedown', o._off, true); o.remove(); } }
  function soundboard(anchor) {
    if (document.querySelector('.snd-pop')) return closeSoundboard();
    const sid = V.server;
    const server = A.curServer();
    if (!sid || !server) return;
    const canManage = A.myPerm(server, 128);
    const pop = h('div', { class: 'snd-pop', role: 'dialog', 'aria-label': 'Soundboard' });
    const grid = h('div', { class: 'snd-grid' });
    const draw = () => {
      grid.textContent = '';
      const list = S.sounds[sid];
      if (!list) { grid.append(h('div', { class: 'muted', text: 'Loading sounds...' })); return; }
      if (!list.length) grid.append(h('div', { class: 'muted snd-none', text: canManage ? 'No sounds yet. Add the first one below!' : 'No sounds yet. Someone who manages emojis can add some.' }));
      for (const s of list) grid.append(h('button', { class: 'snd', type: 'button', title: 'Play ' + s.name + ' (added by ' + s.owner.display + ')',
        onclick: () => api('POST', '/api/sounds/' + s.id + '/play').catch((e) => toast(e.message, true)),
        oncontextmenu: (e) => { if (!(canManage || s.owner.id === S.me.id)) return; e.preventDefault(); A.menu([{ label: 'Remove sound', red: true, run: () => api('DELETE', '/api/sounds/' + s.id).catch((x) => toast(x.message, true)) }], null, { x: e.clientX, y: e.clientY }); } },
        h('span', { class: 'snd-em', text: s.emoji || '🔊' }), h('span', { class: 'snd-nm', text: s.name })));
    };
    pop.append(h('div', { class: 'snd-head' }, h('b', { text: 'Soundboard' }), h('span', { class: 'muted', text: 'Everyone in the call hears it' })), grid);
    if (canManage) {
      const nm = h('input', { type: 'text', maxlength: 32, placeholder: 'Sound name' });
      const em = h('input', { type: 'text', maxlength: 8, value: '🔊', class: 'snd-emoji', 'aria-label': 'Emoji' });
      const file = h('input', { type: 'file', accept: 'audio/*', class: 'hide' });
      const pick = h('button', { class: 'btn sm', type: 'button', onclick: () => file.click() }, ico('plus'), 'Choose a sound');
      file.onchange = () => { const f = file.files[0]; if (!f) return; if (f.size > SND_MAX) { file.value = ''; return toast('Keep it under 600 KB (a few seconds)!', true); } pick.lastChild.textContent = f.name.slice(0, 24); if (!nm.value) nm.value = f.name.replace(/\.[^.]+$/, '').slice(0, 32); };
      const add = h('button', { class: 'btn sm pri', type: 'button', text: 'Add', onclick: async () => {
        const f = file.files[0];
        if (!f) return toast('Choose a sound file first!', true);
        const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(f); });
        try { await api('POST', '/api/servers/' + sid + '/sounds', { name: nm.value, emoji: em.value, data }); nm.value = ''; file.value = ''; pick.lastChild.textContent = 'Choose a sound'; toast('Sound added!'); } catch (e) { toast(e.message, true); }
      } });
      pop.append(h('div', { class: 'snd-add' }, em, nm, pick, add, file));
    }
    document.body.append(pop);
    const r = anchor.getBoundingClientRect();
    pop.style.left = Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, r.left + r.width / 2 - pop.offsetWidth / 2)) + 'px';
    if (r.top > innerHeight / 2) { pop.style.bottom = Math.max(8, innerHeight - r.top + 8) + 'px'; pop.style.maxHeight = Math.max(160, r.top - 16) + 'px'; }
    else { pop.style.top = r.bottom + 8 + 'px'; pop.style.maxHeight = Math.max(160, innerHeight - r.bottom - 16) + 'px'; }
    pop._off = (e) => { if (!pop.contains(e.target) && !anchor.contains(e.target) && !e.target.closest('.menu')) closeSoundboard(); };
    document.addEventListener('mousedown', pop._off, true);
    pop._redraw = draw;
    draw();
    loadSounds(sid).then(draw).catch((e) => toast(e.message, true));
  }
  function onEvent(t, d) {
    if ((t === 'sticky_set' || t === 'sticky_del' || t === 'stroke_add' || t === 'stroke_del' || t === 'strokes_clear') && window.PHWB) { window.PHWB.onEvent(t, d); return; }
    if (t === 'sound_play') {
      if (V.ch !== d.channel_id) return;
      if (!V.deaf) { const a = new Audio(A.blobUrl(d.sound.blob_id)); a.volume = 0.9; a.play().catch(() => {}); }
      const tile = document.querySelector('.vtile[data-vu="' + d.user.id + '"]');
      if (tile) { const b = h('div', { class: 'vt-snd', text: (d.sound.emoji || '🔊') + ' ' + d.sound.name }); tile.append(b); setTimeout(() => b.remove(), 2600); }
      return;
    }
    if (t === 'sounds_update') {
      delete S.sounds[d.server_id];
      const pop = document.querySelector('.snd-pop');
      if (pop && V.server === d.server_id) loadSounds(d.server_id).then(() => pop._redraw && pop._redraw()).catch(() => {});
      return;
    }
    if (t === 'sticky_set') {
      const hint = state.board && state.board.querySelector('.vboard-hint');
      if (hint && state.ch === d.sticky.channel_id) hint.remove();
      upsert(d.sticky);
    } else if (t === 'sticky_del') remove(d.id, d.channel_id);
  }
  window.PHVV = { render, refresh, onEvent, load };
})();
