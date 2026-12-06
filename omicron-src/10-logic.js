let zoom = 1;   // zoom of the block canvas
const touch = () => store();
/* Omicron editor, part 3: the Logic workspace. The block editor is the old Scratch-style one, unchanged in how it works: blocks, snapping, scripts per node. */
  // ---------- blocks ----------
  const ORDER = ['Events', 'Control', 'Sensing', 'Nodes', 'Signals', 'Variables', 'Lists', 'Operators', 'Output', 'Suave'];
  const OPS = { math: ['+', '-', '*', '/', '%', '^'], cmp: ['=', '!=', '<', '>', '<=', '>='], logic: ['and', 'or'], ofspart: ['scale', 'offset'] };
  const SPEC = {
    start: { k: 'hat', cat: 'Events', parts: ['when the app starts'] },
    when: { k: 'hat', cat: 'Events', parts: ['when', { key: 'node', kind: 'node' }, { key: 'event', kind: 'event' }] },
    recv: { k: 'hat', cat: 'Signals', parts: ['when I receive', { key: 'name', kind: 'text', def: 'go' }] },
    wait: { k: 'stack', cat: 'Control', parts: ['wait', { key: 'v', kind: 'expr', def: 1 }, 'seconds'] },
    repeat: { k: 'c', cat: 'Control', parts: ['repeat', { key: 'v', kind: 'expr', def: 3 }] },
    forever: { k: 'c', cat: 'Control', cap: true, parts: ['forever'] },
    if: { k: 'c', cat: 'Control', els: true, parts: ['if', { key: 'cond', kind: 'bool' }, 'then'] },
    waituntil: { k: 'stack', cat: 'Control', parts: ['wait until', { key: 'cond', kind: 'bool' }] },
    until: { k: 'c', cat: 'Control', parts: ['repeat until', { key: 'cond', kind: 'bool' }] },
    stopall: { k: 'stack', cat: 'Control', cap: true, parts: ['stop all'] },
    set: { k: 'stack', cat: 'Nodes', parts: ['set', { key: 'prop', kind: 'prop' }, 'of', { key: 'node', kind: 'node' }, 'to', { key: 'v', kind: 'expr' }] },
    change: { k: 'stack', cat: 'Nodes', parts: ['change', { key: 'prop', kind: 'prop' }, 'of', { key: 'node', kind: 'node' }, 'by', { key: 'v', kind: 'expr', def: 1 }] },
    show: { k: 'stack', cat: 'Nodes', parts: ['show', { key: 'node', kind: 'node' }] },
    hide: { k: 'stack', cat: 'Nodes', t: 'show', extra: { on: false }, parts: ['hide', { key: 'node', kind: 'node' }] },
    call: { k: 'stack', cat: 'Nodes', parts: ['tell', { key: 'node', kind: 'node' }, 'to', { key: 'method', kind: 'method' }] },
    get: { k: 'rep', cat: 'Nodes', parts: [{ key: 'prop', kind: 'prop' }, 'of', { key: 'node', kind: 'node' }] },
    emit: { k: 'stack', cat: 'Signals', parts: ['send signal', { key: 'name', kind: 'text', def: 'go' }, 'with', { key: 'v', kind: 'expr' }] },
    sig: { k: 'rep', cat: 'Signals', parts: ['signal value'] },
    setvar: { k: 'stack', cat: 'Variables', parts: ['set', { key: 'name', kind: 'var' }, 'to', { key: 'v', kind: 'expr', def: 0 }] },
    chgvar: { k: 'stack', cat: 'Variables', parts: ['change', { key: 'name', kind: 'var' }, 'by', { key: 'v', kind: 'expr', def: 1 }] },
    var: { k: 'rep', cat: 'Variables', parts: [{ key: 'name', kind: 'var' }] },
    math: { k: 'rep', cat: 'Operators', parts: [{ key: 'a', kind: 'expr', def: 0 }, { key: 'op', kind: 'op', ops: 'math' }, { key: 'b', kind: 'expr', def: 0 }] },
    join: { k: 'rep', cat: 'Operators', parts: ['join', { key: 'a', kind: 'expr', def: 'Hello ' }, { key: 'b', kind: 'expr', def: 'world' }] },
    rand: { k: 'rep', cat: 'Operators', parts: ['pick random', { key: 'a', kind: 'expr', def: 1 }, 'to', { key: 'b', kind: 'expr', def: 10 }] },
    round: { k: 'rep', cat: 'Operators', parts: ['round', { key: 'a', kind: 'expr', def: 0 }] },
    len: { k: 'rep', cat: 'Operators', parts: ['length of', { key: 'a', kind: 'expr', def: '' }] },
    cmp: { k: 'bool', cat: 'Operators', parts: [{ key: 'a', kind: 'expr', def: 0 }, { key: 'op', kind: 'op', ops: 'cmp' }, { key: 'b', kind: 'expr', def: 0 }] },
    logic: { k: 'bool', cat: 'Operators', parts: [{ key: 'a', kind: 'bool' }, { key: 'op', kind: 'op', ops: 'logic' }, { key: 'b', kind: 'bool' }] },
    not: { k: 'bool', cat: 'Operators', parts: ['not', { key: 'a', kind: 'bool' }] },
    say: { k: 'stack', cat: 'Output', parts: ['say', { key: 'v', kind: 'expr', def: 'Hello!' }] },
    // Suave: the language of Radii Office, running inside the app. In Suave code: node_get(name, prop), node_set(name, prop, value), app_emit(signal, value), app_say(text), var_get(name), var_set(name, value)
    suavecode: { k: 'stack', cat: 'Suave', parts: ['run Suave', { key: 'code', kind: 'text', def: 'app_say("Hello from Suave!")' }] },
    suaveval: { k: 'rep', cat: 'Suave', parts: ['Suave', { key: 'code', kind: 'text', def: '2 + 3' }] },
    suavecall: { k: 'rep', cat: 'Suave', parts: ['Suave function', { key: 'fn', kind: 'text', def: 'double' }, 'of', { key: 'a', kind: 'expr', def: 21 }] },
    // Events and Control extras
    whenkey: { k: 'hat', cat: 'Events', parts: ['when key', { key: 'key', kind: 'text', def: 'space' }, 'is pressed'] },
    whenscreen: { k: 'hat', cat: 'Events', parts: ['when the screen size changes'] },
    stopthis: { k: 'stack', cat: 'Control', cap: true, t: 'stop', parts: ['stop this script'] },
    // Sensing
    keyp: { k: 'bool', cat: 'Sensing', parts: ['key', { key: 'a', kind: 'expr', def: 'space' }, 'pressed?'] },
    mdown: { k: 'bool', cat: 'Sensing', parts: ['mouse button pressed?'] },
    mousex: { k: 'rep', cat: 'Sensing', parts: ['mouse x'] },
    mousey: { k: 'rep', cat: 'Sensing', parts: ['mouse y'] },
    isvis: { k: 'bool', cat: 'Sensing', parts: [{ key: 'node', kind: 'node' }, 'is visible?'] },
    dist: { k: 'rep', cat: 'Sensing', parts: ['distance from', { key: 'node', kind: 'node' }, 'to', { key: 'node2', kind: 'node' }] },
    touch: { k: 'bool', cat: 'Sensing', parts: [{ key: 'node', kind: 'node' }, 'touching', { key: 'node2', kind: 'node' }, '?'] },
    scrw: { k: 'rep', cat: 'Sensing', parts: ['screen width'] },
    scrh: { k: 'rep', cat: 'Sensing', parts: ['screen height'] },
    // Offset Values: a Scale (a share of the parent, in percent) plus an Offset (pixels), kept together as one value
    ofs: { k: 'rep', shape: 'ofs', cat: 'Nodes', col: 'Offset', parts: ['offset', { key: 'a', kind: 'expr', def: 50 }, '% +', { key: 'b', kind: 'expr', def: 20 }, 'px'] },
    px: { k: 'rep', shape: 'ofs', cat: 'Nodes', col: 'Offset', parts: [{ key: 'a', kind: 'expr', def: 100 }, 'px'] },
    pct: { k: 'rep', shape: 'ofs', cat: 'Nodes', col: 'Offset', parts: [{ key: 'a', kind: 'expr', def: 50 }, '% of parent'] },
    ofsget: { k: 'rep', cat: 'Nodes', col: 'Offset', parts: [{ key: 'part', kind: 'op', ops: 'ofspart' }, 'of', { key: 'a', kind: 'expr', def: 0 }] },
    // Lists (kept in variables)
    newlist: { k: 'stack', cat: 'Lists', parts: ['make', { key: 'name', kind: 'var' }, 'an empty list'] },
    ladd: { k: 'stack', cat: 'Lists', parts: ['add', { key: 'v', kind: 'expr', def: 'thing' }, 'to list', { key: 'name', kind: 'var' }] },
    ldel: { k: 'stack', cat: 'Lists', parts: ['delete item', { key: 'i', kind: 'expr', def: 1 }, 'of list', { key: 'name', kind: 'var' }] },
    lset: { k: 'stack', cat: 'Lists', parts: ['replace item', { key: 'i', kind: 'expr', def: 1 }, 'of', { key: 'name', kind: 'var' }, 'with', { key: 'v', kind: 'expr', def: 'thing' }] },
    lget: { k: 'rep', cat: 'Lists', parts: ['item', { key: 'i', kind: 'expr', def: 1 }, 'of list', { key: 'name', kind: 'var' }] },
    llen: { k: 'rep', cat: 'Lists', parts: ['length of list', { key: 'name', kind: 'var' }] },
    lhas: { k: 'bool', cat: 'Lists', parts: ['list', { key: 'name', kind: 'var' }, 'contains', { key: 'v', kind: 'expr', def: 'thing' }, '?'] },
    // Operators extras
    contains: { k: 'bool', cat: 'Operators', parts: [{ key: 'a', kind: 'expr', def: 'apple pie' }, 'contains', { key: 'b', kind: 'expr', def: 'pie' }, '?'] },
    tonum: { k: 'rep', cat: 'Operators', parts: ['convert', { key: 'a', kind: 'expr', def: '12' }, 'to number'] },
    totext: { k: 'rep', cat: 'Operators', parts: ['convert', { key: 'a', kind: 'expr', def: 12 }, 'to text'] },
    beep: { k: 'stack', cat: 'Output', parts: ['play beep', { key: 'v', kind: 'expr', def: 440 }, 'Hz'] }
  };
  // "set position of Button to x [ ] y [ ]" and "set size ... width [ ] height [ ]": two inputs, each takes a number (pixels) or an Offset Value
  const isVirt = (b) => b.t === 'set' && (b.prop === 'position' || b.prop === 'size');
  function partsOf(b, sp) {
    if (!isVirt(b)) return sp.parts;
    if (!b.v2) b.v2 = { lit: 0 };
    return ['set', sp.parts[1], 'of', sp.parts[3], b.prop === 'position' ? 'x' : 'width', sp.parts[5], b.prop === 'position' ? 'y' : 'height', { key: 'v2', kind: 'expr' }];
  }
  const specId = (b) => (b.t === 'show' ? (b.on === false ? 'hide' : 'show') : b.t === 'stop' ? 'stopthis' : b.t);
  const firstVar = () => Object.keys(proj.vars || {})[0] || '';
  function newBlock(id) {
    const sp = SPEC[id], b = Object.assign({ t: sp.t || id }, sp.extra || {});
    sp.parts.forEach((p) => {
      if (typeof p === 'string') return;
      if (p.kind === 'node') b[p.key] = 'this'; else if (p.kind === 'expr') b[p.key] = { lit: p.def == null ? '' : p.def }; else if (p.kind === 'bool') b[p.key] = null;
      else if (p.kind === 'op') b[p.key] = OPS[p.ops][0]; else if (p.kind === 'text') b[p.key] = p.def || ''; else if (p.kind === 'method') b[p.key] = 'start'; else if (p.kind === 'var') b[p.key] = firstVar(); else b[p.key] = '';
    });
    if (sp.k === 'c') { b.body = []; if (sp.els) b.els = []; }
    return b;
  }
  // ---------- drawing blocks ----------
  const nodeOptions = () => [['this', 'this node']].concat(proj.nodes.filter((n) => !isMod(n)).map((n) => [n.id, n.name]));
  const typeFor = (ref, owner) => { const n = nodeOf(ref === 'this' ? owner : ref); return n ? n.type : 'label'; };
  function sel2(list, cur, onch, labelOf) { const s = el('select'); list.forEach((v) => { const o = el('option', '', esc(labelOf ? labelOf(v) : v)); o.value = Array.isArray(v) ? v[0] : v; if (Array.isArray(v)) o.textContent = v[1]; s.appendChild(o); }); s.value = cur; s.addEventListener('change', () => onch(s.value)); return s; }
  const fitIn = (i) => { i.style.width = Math.max(3, Math.min(18, String(i.value).length + 1.4)) + 'ch'; return i; };
  function renderInput(p, b, owner, redo) {
    if (p.kind === 'node') return sel2(nodeOptions(), b[p.key], (v) => { b[p.key] = v; redo(); touch(); });
    if (p.kind === 'prop') { const ty = typeFor(b.node, owner), list = (SCHEMA[ty] || []).filter((x) => x[2] !== 'arrange').map((x) => x[0]); if (b.t === 'set' && TYPES[ty] && TYPES[ty].geo) list.push('position', 'size'); if (!list.includes(b[p.key])) b[p.key] = list[0]; return sel2(list, b[p.key], (v) => { b[p.key] = v; redo(); touch(); }); }
    if (p.kind === 'event') { const list = TYPES[typeFor(b.node, owner)].events; if (!list.some((x) => x[0] === b[p.key])) b[p.key] = list[0] ? list[0][0] : ''; const s = sel2(list.length ? list : [['', '(no events)']], b[p.key], (v) => { b[p.key] = v; touch(); }); return s; }
    if (p.kind === 'method') { const list = METHODS[typeFor(b.node, owner)] || ['click']; if (!list.includes(b[p.key])) b[p.key] = list[0]; return sel2(list, b[p.key], (v) => { b[p.key] = v; touch(); }); }
    if (p.kind === 'op') return sel2(OPS[p.ops], b[p.key], (v) => { b[p.key] = v; touch(); });
    if (p.kind === 'var') { const list = Object.keys(proj.vars); if (b[p.key] && !list.includes(b[p.key])) list.push(b[p.key]); if (!list.length) list.push(''); return sel2(list, b[p.key], (v) => { b[p.key] = v; touch(); }, (v) => v || '(make a variable)'); }
    if (p.kind === 'text') { const w = el('span', 'slot'), i = el('input'); i.value = b[p.key]; fitIn(i); i.addEventListener('input', () => { b[p.key] = i.value; fitIn(i); touch(); }); w.appendChild(i); return w; }
    const w = el('span', 'slot' + (p.kind === 'bool' ? ' bool' : '')); w.__set = (v) => { b[p.key] = v; redo(); touch(); }; w.__kind = p.kind;
    const v = b[p.key];
    if (v && v.t && v.t !== 'lit') w.appendChild(renderRep(v, owner, redo, (nv) => { b[p.key] = nv; redo(); touch(); }));
    else if (p.kind === 'expr') { const i = el('input'); i.value = v && v.lit != null ? v.lit : ''; fitIn(i); i.addEventListener('input', () => { b[p.key] = { lit: i.value }; fitIn(i); touch(); }); w.appendChild(i); }
    return w;
  }
  function renderRep(x, owner, redo, setSelf) {
    const sp = SPEC[x.t]; const r = el('span', 'rep' + (sp.k === 'bool' ? ' bool' : '') + (sp.shape ? ' ' + sp.shape : '')); r.style.setProperty('--c', 'var(--c-' + (sp.col || sp.cat) + ')');
    sp.parts.forEach((p) => { if (typeof p === 'string') r.appendChild(el('span', '', esc(p))); else r.appendChild(renderInput(p, x, owner, redo)); });
    r.__rep = { x: x, set: setSelf }; return r;
  }
  function renderBlock(b, list, i, owner, redo) {
    const id = specId(b), sp = SPEC[id];
    const e = el('div', 'blk' + (sp.k === 'hat' ? ' hat' : '') + (sp.k === 'c' ? ' cblk' : '') + (sp.cap ? ' cap' : '')); e.style.setProperty('--c', 'var(--c-' + (sp.col || sp.cat) + ')'); e.__blk = { list: list, i: i, b: b };
    const head = sp.k === 'c' ? el('div', 'head') : e;
    partsOf(b, sp).forEach((p) => { if (typeof p === 'string') head.appendChild(el('span', '', esc(p))); else head.appendChild(renderInput(p, b, owner, redo)); });
    if (sp.k === 'c') { e.appendChild(head); e.appendChild(renderBody(b.body, owner, redo)); if (sp.els) { e.appendChild(el('div', 'elsehead', 'else')); e.appendChild(renderBody(b.els, owner, redo)); } e.appendChild(el('div', 'foot')); }
    return e;
  }
  function renderBody(arr, owner, redo) { const c = el('div', 'cbody' + (arr.length ? '' : ' empty')); c.__list = arr; arr.forEach((b, i) => c.appendChild(renderBlock(b, arr, i, owner, redo))); return c; }
  function drawScript() {
    const cv = $('canvas-in'); cv.textContent = ''; cv.style.zoom = zoom; const n = nodeOf(own()); $('empty').style.display = n && n.script.length ? 'none' : '';
    $('bzoomv').textContent = Math.round(zoom * 100) + '%';
    if (!n) return;
    n.script.forEach((st) => { const s = el('div', 'stack'); s.style.left = st.x + 'px'; s.style.top = st.y + 'px'; s.__stack = st; st.blocks.forEach((b, i) => s.appendChild(renderBlock(b, st.blocks, i, n.id, drawScript))); cv.appendChild(s); });
    $('who').innerHTML = '<i class="wi">' + ic(TYPES[n.type].icon) + '</i>' + esc(n.name) + ' <em>' + TYPES[n.type].name + '</em>';
  }

  // ---------- dragging and snapping ----------
  let drag = null, press = null;
  const stackOfEl = (e) => { const s = e.closest('.stack'); return s ? s.__stack : null; };
  document.addEventListener('pointerdown', (e) => {
    if (mode !== 'logic' || e.button !== 0 || /^(INPUT|SELECT|OPTION|TEXTAREA)$/.test(e.target.tagName) || !app.contains(e.target)) return;
    const inPal = e.target.closest('#tbody'), src = e.target.closest('.blk, .rep');
    if (!src || !(inPal || e.target.closest('#canvas'))) return;
    const rep = e.target.closest('.rep');
    let origin = null;
    if (inPal) { const root = src.closest('.pal-blk'); const first = root && [...root.children].find((c) => c.__pal); if (!first) return; origin = { pal: first.__pal, isRep: first.classList.contains('rep'), rect: first.getBoundingClientRect() }; }
    else if (rep && rep.__rep) origin = { rep: rep.__rep, rect: rep.getBoundingClientRect() };
    else { const blk = e.target.closest('.blk'); if (!blk || !blk.__blk) return; origin = { blk: blk.__blk, rect: blk.getBoundingClientRect(), stack: stackOfEl(blk) }; }
    press = { x: e.clientX, y: e.clientY, origin: origin, id: e.pointerId };
    e.preventDefault();
  });
  document.addEventListener('pointermove', (e) => {
    if (press && !drag && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 4) startDrag(e);
    if (drag) moveDrag(e);
  });
  document.addEventListener('pointerup', (e) => {
    if (drag) { endDrag(e); press = null; return; }
    if (press) { const o = press.origin; press = null; if (o.blk && o.stack) clickRun(o.stack); }
  });
  function startDrag(e) {
    const o = press.origin; let items, kind;
    const n = nodeOf(own());
    if (o.pal) { items = [o.pal.make()]; kind = o.isRep ? 'rep' : 'stack'; }
    else if (o.rep) { items = [o.rep.x]; kind = 'rep'; o.rep.set({ lit: '' }); }
    else { items = o.blk.list.splice(o.blk.i); kind = 'stack'; n.script = n.script.filter((s) => s.blocks.length); }
    drag = { items: items, kind: kind, ox: (press.x - o.rect.left) * (o.pal ? zoom : 1), oy: (press.y - o.rect.top) * (o.pal ? zoom : 1) };
    const g = el('div', 'ghost'); g.style.zoom = zoom;
    if (kind === 'rep') g.appendChild(renderRep(items[0], n.id, () => {}, () => {})); else { const w = el('div', 'stack'); w.style.position = 'static'; items.forEach((b, i) => w.appendChild(renderBlock(b, items, i, n.id, () => {}))); g.appendChild(w); }
    document.body.appendChild(g); drag.g = g; drag.bar = el('div', 'snapbar'); drag.bar.style.display = 'none'; document.body.appendChild(drag.bar);
    if (!o.pal) { drawScript(); }
    collect(); moveDrag(e);
  }
  function collect() {
    const t = [], cv = $('canvas-in'); drag.t = t; drag.slots = [];
    cv.querySelectorAll('.stack').forEach((s) => { const f = s.firstElementChild; if (f) { const r = f.getBoundingClientRect(); t.push({ kind: 'before', stack: s.__stack, x: r.left, y: r.top, hat: f.classList.contains('hat') }); } });
    cv.querySelectorAll('.blk').forEach((b) => { const bb = b.__blk; if (!bb) return; const sp = SPEC[specId(bb.b)]; if (sp.cap) return; const r = b.getBoundingClientRect(); t.push({ kind: 'after', list: bb.list, i: bb.i + 1, x: r.left, y: r.bottom }); });
    cv.querySelectorAll('.cbody').forEach((c) => { const r = c.getBoundingClientRect(); t.push({ kind: 'into', list: c.__list, i: 0, x: r.left, y: r.top }); });
    cv.querySelectorAll('.slot').forEach((s) => { if (s.__set) drag.slots.push(s); });
  }
  function moveDrag(e) {
    const g = drag.g; g.style.left = e.clientX - drag.ox + 'px'; g.style.top = e.clientY - drag.oy + 'px';
    document.querySelectorAll('.slot.hot').forEach((x) => x.classList.remove('hot')); drag.bar.style.display = 'none'; drag.target = null;
    const cvr = $('canvas').getBoundingClientRect(), overCanvas = e.clientX > cvr.left && e.clientX < cvr.right && e.clientY > cvr.top && e.clientY < cvr.bottom;
    // only dropping on the toolbox throws blocks away (like Scratch's palette); anywhere else they stay in the workspace
    const tr = $('toolbox').getBoundingClientRect(), overTool = e.clientX > tr.left && e.clientX < tr.right && e.clientY > tr.top && e.clientY < tr.bottom;
    $('toolbox').classList.toggle('dropdel', overTool);
    if (overTool) { drag.target = { del: true }; return; }
    if (!overCanvas) { drag.target = { free: true }; return; }
    if (drag.kind === 'rep') {
      let best = null, ba = 1e9;
      drag.slots.forEach((s) => { const r = s.getBoundingClientRect(); if (e.clientX > r.left - 8 && e.clientX < r.right + 8 && e.clientY > r.top - 8 && e.clientY < r.bottom + 8) { const a = r.width * r.height; if (a < ba) { ba = a; best = s; } } });
      if (best) { best.classList.add('hot'); drag.target = { slot: best }; }
      return;
    }
    const gr = g.getBoundingClientRect(), hatFirst = SPEC[specId(drag.items[0])].k === 'hat', capLast = !!SPEC[specId(drag.items[drag.items.length - 1])].cap;
    let best = null, bd = 34 * Math.max(1, zoom);
    drag.t.forEach((t) => {
      let d;
      if (t.kind === 'before') { if (capLast || t.hat) return; d = Math.hypot(gr.left - t.x, gr.bottom - t.y); }
      else { if (hatFirst) return; d = Math.hypot(gr.left - t.x, gr.top - t.y); }
      if (d < bd) { bd = d; best = t; }
    });
    if (best) { drag.target = best; const b = drag.bar; b.style.display = 'block'; b.style.left = best.x + 'px'; b.style.top = best.y - 3 + 'px'; }
    else drag.target = { free: true };
  }
  function endDrag(e) {
    $('toolbox').classList.remove('dropdel'); const d = drag; drag = null; const gr0 = d.g.getBoundingClientRect(); d.g.remove(); d.bar.remove();
    { const c = $('canvas').getBoundingClientRect(), w = gr0.width, h = gr0.height; var gr = { left: Math.max(c.left + 8, Math.min(gr0.left, c.right - Math.min(w, 120) - 8)), top: Math.max(c.top + 8, Math.min(gr0.top, c.bottom - Math.min(h, 60) - 8)), width: w, height: h, right: gr0.right, bottom: gr0.bottom }; } document.querySelectorAll('.slot.hot').forEach((x) => x.classList.remove('hot'));
    const n = nodeOf(own()), t = d.target;
    if (!t || t.del) { /* dropped on the palette or outside: the blocks are thrown away */ }
    else if (d.kind === 'rep') { if (t.slot) { t.slot.__set(d.items[0]); n.script = n.script.filter((s) => s.blocks.length); finish(); return; } }
    else if (t.list) t.list.splice(t.i, 0, ...d.items);
    else if (t.kind === 'before') { t.stack.blocks.unshift(...d.items); const c = cvPos(gr); t.stack.x = c.x; t.stack.y = c.y; }
    else if (t.free) { const c = cvPos(gr); n.script.push({ x: c.x, y: c.y, blocks: d.items }); }
    n.script = n.script.filter((s) => s.blocks.length); finish();
  }
  function cvPos(gr) { const r = $('canvas-in').getBoundingClientRect(); return { x: Math.max(6, Math.round((gr.left - r.left) / zoom)), y: Math.max(6, Math.round((gr.top - r.top) / zoom)) }; }
  function finish() { drawScript(); touch(); snap(); drawLogicBox(); drawMini(); }
  function clickRun(st) { const owner = own(); startMini(); setTimeout(() => { if (mini) mini.runStack(owner, st.blocks); }, 30); }
  // right click: duplicate or delete a block, clean up the canvas
  let ctx = null;
  const closeCtx = () => { if (ctx) { ctx.remove(); ctx = null; } };
  document.addEventListener('pointerdown', (e) => { if (ctx && !ctx.contains(e.target)) closeCtx(); }, true);
  $('canvas').addEventListener('contextmenu', (e) => {
    e.preventDefault(); closeCtx(); const n = nodeOf(own()), blk = e.target.closest('.blk'), m = el('div', 'ctx');
    const add = (t, f) => { const b = el('button', '', t); b.type = 'button'; b.addEventListener('click', () => { closeCtx(); f(); }); m.appendChild(b); };
    if (blk && blk.__blk) { const bb = blk.__blk, st = stackOfEl(blk);
      add('Duplicate', () => { const copy = clone(bb.list.slice(bb.i)); const r = blk.getBoundingClientRect(), c = cvPos({ left: r.left + 30, top: r.top + 30 }); n.script.push({ x: c.x, y: c.y, blocks: copy }); finish(); });
      add('Delete block', () => { bb.list.splice(bb.i, 1); n.script = n.script.filter((s) => s.blocks.length); finish(); });
      if (st && bb.list === st.blocks && bb.i === 0 && st.blocks.length > 1) add('Delete whole stack', () => { n.script = n.script.filter((s) => s !== st); finish(); });
    } else { add('Clean up blocks', () => { let y = 20; n.script.sort((a, b) => a.y - b.y).forEach((s) => { s.x = 20; s.y = y; const h = [...$('canvas-in').querySelectorAll('.stack')].find((q) => q.__stack === s); y += (h ? h.getBoundingClientRect().height / zoom : 60) + 24; }); finish(); }); add('Undo', () => goHist(-1)); add('Redo', () => goHist(1)); }
    document.body.appendChild(m); m.style.left = Math.min(e.clientX, innerWidth - 190) + 'px'; m.style.top = Math.min(e.clientY, innerHeight - 140) + 'px'; ctx = m;
  });

// ---------- Logic categories and toolbox: categories on the left, the blocks of the chosen category beside them ----------
const catSel = { design: 'UI', logic: 'Events' };
const blockText = (k) => k + ' ' + SPEC[k].parts.map((p) => (typeof p === 'string' ? p : p.key)).join(' ');
function drawLogicBox() {
  const p = $('tbody'), keep = p.scrollTop, q = $('q').value.trim().toLowerCase(); p.textContent = '';
  const cats = q ? ORDER : [catSel.logic];
  let any = false;
  cats.forEach((cat) => {
    const keys = Object.keys(SPEC).filter((k) => SPEC[k].cat === cat && (!q || blockText(k).toLowerCase().includes(q) || cat.toLowerCase().includes(q)));
    const vars = cat === 'Variables' && !q, lists = cat === 'Lists' && !q;
    if (!keys.length && !vars && !lists) return;
    any = true;
    const h = el('h3', 'bh', '<i></i>' + cat); h.style.setProperty('--cc', 'var(--c-' + cat + ')'); p.appendChild(h);
    if (vars) {
      const mk = el('button', 'mkvar', 'Make a variable'); mk.type = 'button'; mk.addEventListener('click', () => { const n = (prompt('Name of the new variable:') || '').trim().replace(/\s+/g, '_'); if (!n) return; if (!(n in proj.vars)) proj.vars[n] = 0; changed(); }); p.appendChild(mk);
      Object.keys(proj.vars).forEach((name) => { const w = el('div', 'pal-blk'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!proj.watch[name]; cb.title = 'Show in the app'; cb.addEventListener('change', () => { proj.watch[name] = cb.checked; changed(false); }); const x = { t: 'var', name: name }; const r = renderRep(x, own(), () => {}, () => {}); r.__pal = { make: () => ({ t: 'var', name: name }) }; w.append(cb, r); p.appendChild(w); });
    }
    if (lists) {
      const mk = el('button', 'mkvar', 'Make a list'); mk.type = 'button'; mk.addEventListener('click', () => { const n = (prompt('Name of the new list:') || '').trim().replace(/\s+/g, '_'); if (!n) return; if (!(n in proj.vars)) proj.vars[n] = []; changed(); }); p.appendChild(mk);
      Object.keys(proj.vars).filter((n) => Array.isArray(proj.vars[n])).forEach((name) => { const w = el('div', 'pal-blk'); const x = { t: 'var', name: name }; const r = renderRep(x, own(), () => {}, () => {}); r.__pal = { make: () => ({ t: 'var', name: name }) }; w.appendChild(r); p.appendChild(w); });
    }
    keys.forEach((k) => {
      const w = el('div', 'pal-blk'), sp = SPEC[k];
      if (sp.k === 'rep' || sp.k === 'bool') { const x = newBlock(k); x.t = k; const r = renderRep(x, own(), () => {}, () => {}); r.__pal = { make: () => Object.assign(newBlock(k), { t: k }) }; w.appendChild(r); }
      else { const b = newBlock(k), e = renderBlock(b, [b], 0, own(), () => {}); e.__pal = { make: () => newBlock(k) }; w.appendChild(e); }
      p.appendChild(w);
    });
  });
  if (!any) p.appendChild(el('p', 'note', 'No blocks match that.'));
  p.scrollTop = keep;
}
$('bzin').addEventListener('click', () => { zoom = Math.min(1.6, +(zoom + 0.15).toFixed(2)); drawScript(); });
$('bzout').addEventListener('click', () => { zoom = Math.max(0.55, +(zoom - 0.15).toFixed(2)); drawScript(); });
