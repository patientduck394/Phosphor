/* Omicron editor, part 5: the panels. Category bar and toolbox (they follow the workspace), and the right panel with Explorer and Properties. Everything is built from the registry in part 1, so an extension that registers a type shows up here. */
function select(id, fromCanvas) {
  if (!nodeOf(id)) return; sel = id; multi = [];
  let p = nodeOf(id); while (p && p.parent) { p = nodeOf(p.parent); if (p) closed.delete(p.id); }
  drawPane(); drawOverlay(); if (mode === 'logic') { drawScript(); drawLogicBox(); drawMini(); }
  if (fromCanvas) { const r = document.querySelector('.xrow.on'); if (r && r.scrollIntoView) r.scrollIntoView({ block: 'nearest' }); }
}

// ---------- category bar ----------
function drawCats() {
  const box = $('cats'); box.textContent = '';
  const list = mode === 'design' ? designCats().map((c) => ({ id: c.id, name: c.name, icon: c.icon, neutral: c.neutral })) : ORDER.map((c) => ({ id: c, name: c, icon: c, color: 'var(--c-' + c + ')' }));
  if (!list.some((c) => c.id === catSel[mode])) catSel[mode] = list[0].id;
  list.forEach((c) => {
    const b = el('button', 'cat' + (c.id === catSel[mode] ? ' on' : '') + (c.neutral ? ' neutral' : ''), '<span class="ci">' + ic(c.icon) + '</span><span>' + esc(c.name) + '</span>'); b.type = 'button';
    if (c.color) b.style.setProperty('--cc', c.color); b.title = c.name;
    b.addEventListener('click', () => { catSel[mode] = c.id; $('q').value = ''; drawCats(); drawToolbox(); });
    box.appendChild(b);
  });
}

// ---------- toolbox ----------
const foldedSecs = new Set();
function drawToolbox() {
  $('tbtitle').textContent = mode === 'design' ? 'Components' : 'Blocks'; $('q').placeholder = mode === 'design' ? 'Search components...' : 'Search blocks...';
  if (mode === 'logic') return drawLogicBox();
  const body = $('tbody'), keep = body.scrollTop, q = $('q').value.trim().toLowerCase(); body.textContent = '';
  const all = Object.keys(TYPES).filter((k) => !TYPES[k].hidden);
  const cards = (keys, into) => { const g = el('div', 'cards'); keys.forEach((k) => { const T = TYPES[k], c = el('button', 'card ctype' + (T.kind === 'modifier' ? ' mod' : ''), '<span class="ci">' + ic(T.icon) + '</span><span class="cn">' + esc(T.name) + '</span>'); c.type = 'button'; c.dataset.type = k; c.title = T.name + ': ' + (T.tip || '') + (T.kind === 'modifier' ? ' (a modifier, not drawn in the app)' : ''); g.appendChild(c); }); into.appendChild(g); };
  if (q) {
    let any = false;
    designCats().forEach((c) => { const keys = all.filter((k) => TYPES[k].cat === c.id && (TYPES[k].name + ' ' + (TYPES[k].tip || '')).toLowerCase().includes(q)); if (!keys.length) return; any = true; body.appendChild(el('h3', 'sec static', esc(c.name))); cards(keys, body); });
    if (!any) body.appendChild(el('p', 'note', 'No components match that.'));
  } else {
    const cat = designCats().find((c) => c.id === catSel.design); if (!cat) return;
    if (cat.neutral) body.appendChild(el('p', 'note modnote', 'Modifiers are not drawn in your app. Each one changes the object it is inside, and shows up in the Explorer.'));
    const keys = all.filter((k) => TYPES[k].cat === cat.id), groups = [];
    keys.forEach((k) => { const g = TYPES[k].group || 'Basic'; if (!groups.includes(g)) groups.push(g); });
    groups.forEach((g) => {
      const id = cat.id + '/' + g, folded = foldedSecs.has(id), h = el('button', 'sec' + (folded ? ' fold' : ''), ic('chevD') + esc(g)); h.type = 'button';
      h.addEventListener('click', () => { if (folded) foldedSecs.delete(id); else foldedSecs.add(id); drawToolbox(); }); body.appendChild(h);
      if (!folded) cards(keys.filter((k) => (TYPES[k].group || 'Basic') === g), body);
    });
  }
  body.scrollTop = keep;
}
$('q').addEventListener('input', () => drawToolbox());

// ---------- right panel ----------
function drawPane() {
  const box = $('pane'), keep = box.scrollTop; box.textContent = ''; [...$('tabs').children].forEach((b) => b.classList.toggle('on', b.dataset.t === tab));
  if (tab === 'explorer') drawExplorer(box); else drawProps(box);
  box.scrollTop = keep;
}
$('tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { tab = b.dataset.t; drawPane(); } });

function drawExplorer(box) {
  const row = (n, depth) => {
    const kids = kidsOf(n.id), T = TYPES[n.type] || { name: n.type, icon: 'frame' }, shut = closed.has(n.id);
    const r = el('div', 'xrow' + (n.id === sel || multi.includes(n.id) ? ' on' : '') + (isMod(n) ? ' mod' : '')); r.style.paddingLeft = 6 + depth * 16 + 'px'; r.dataset.id = n.id;
    const tg = el('button', 'tg' + (kids.length ? '' : ' none'), kids.length ? ic(shut ? 'chevR' : 'chevD') : ''); tg.type = 'button'; tg.tabIndex = -1; tg.addEventListener('click', (e) => { e.stopPropagation(); if (shut) closed.delete(n.id); else closed.add(n.id); drawPane(); });
    r.appendChild(tg); r.appendChild(el('span', 'xi', ic(T.icon))); r.appendChild(el('span', 'xn', esc(n.name))); r.appendChild(el('span', 'xt', isMod(n) ? 'Modifier' : esc(T.name)));
    if (n.type !== 'screen') {
      const acts = el('span', 'xa'); [['chevU', 'Move up', () => moveNode(n.id, -1)], ['chevD', 'Move down', () => moveNode(n.id, 1)], ['trash', 'Delete', () => delNode(n.id)]].forEach(([i, t, f]) => { const b = el('button', '', ic(i)); b.type = 'button'; b.title = t; b.addEventListener('click', (e) => { e.stopPropagation(); f(); }); acts.appendChild(b); });
      r.appendChild(acts);
    }
    r.addEventListener('click', () => { if (xdnd && xdnd.moved) return; select(n.id); }); r.addEventListener('pointerdown', (e) => startXDrag(e, n)); box.appendChild(r);
    if (!shut) kids.forEach((k) => row(k, depth + 1));
  };
  row(proj.nodes[0], 0);
}

// ---------- properties ----------
const secFolded = new Set();
const liveUpdate = () => { store(); snapSoon(); if (mode === 'design') drawDesign(); drawMini(); };
function fieldRow(label, inp, cls) { const f = el('div', 'fld' + (cls ? ' ' + cls : '')); f.appendChild(el('label', '', esc(label))); f.appendChild(inp); return f; }
function numIn(get, set, o) { const i = el('input'); i.type = 'number'; if (o && o.step) i.step = o.step; if (o && o.min != null) i.min = o.min; if (o && o.max != null) i.max = o.max; i.value = get(); i.addEventListener('input', () => { const v = parseFloat(i.value); set(isFinite(v) ? v : 0); }); return i; }
function drawProps(box) {
  const n = nodeOf(sel); if (!n) return; const T = TYPES[n.type];
  const head = el('div', 'phead'); head.appendChild(el('span', 'pi' + (isMod(n) ? ' mod' : ''), ic(T.icon)));
  const ni = el('input', 'pname2'); ni.value = n.name; ni.setAttribute('aria-label', 'Name'); ni.addEventListener('change', () => { const v = ni.value.trim().replace(/\s+/g, '_') || n.name; n.name = proj.nodes.some((x) => x !== n && x.name === v) ? uniqueName(v) : v; changed(); }); head.appendChild(ni);
  if (n.type !== 'screen') { const dup = el('button', 'tb mini', ic('copy')); dup.type = 'button'; dup.title = 'Duplicate'; dup.addEventListener('click', () => duplicate(n.id)); head.appendChild(dup); }
  box.appendChild(head);
  box.appendChild(el('div', 'ptype' + (isMod(n) ? ' mod' : ''), isMod(n) ? 'Modifier on ' + esc((nodeOf(n.parent) || {}).name) + ': ' + esc(T.tip || '') : esc(T.name) + ' · Component'));
  const sections = {}; const order = ['Appearance', 'Layout', 'Behavior'];
  SCHEMA[n.type].forEach((d) => { const o = d[4] || {}; if (o.show && !o.show(n.props, n)) return; (sections[d[3] || 'Behavior'] = sections[d[3] || 'Behavior'] || []).push(d); });
  if (isGeo(n) && !isMod(n)) (sections.Layout = sections.Layout || []).unshift(['__geo']);
  order.concat(Object.keys(sections).filter((k) => !order.includes(k))).forEach((sec) => {
    const rows = sections[sec]; if (!rows || !rows.length) return;
    const folded = secFolded.has(sec), h = el('button', 'psec' + (folded ? ' fold' : ''), ic('chevD') + sec); h.type = 'button'; h.addEventListener('click', () => { if (folded) secFolded.delete(sec); else secFolded.add(sec); drawPane(); }); box.appendChild(h);
    if (folded) return;
    const wrap = el('div', 'pbody'); box.appendChild(wrap);
    rows.forEach((d) => { if (d[0] === '__geo') geoEditor(wrap, n); else wrap.appendChild(propField(n, d)); });
  });
  const ev = T.events || [];
  if (ev.length || !isMod(n)) box.appendChild(el('p', 'note', (ev.length ? 'This object can start scripts when it <b>' + ev.map((e) => e[1]).join('</b> or <b>') + '</b>. ' : '') + (isMod(n) ? '' : 'Open <b>Logic</b> to give it scripts.') + (n.type === 'label' ? ' Turn on <b>Keydown</b> to write the text in Keydown (<code>**bold**</code>, <code>#C#chips#</code>).' : '')));
}
function propField(n, d) {
  const [key, label, kind, , o0] = d, o = o0 || {}, p = n.props, redraw = () => liveUpdate(); let inp;
  const val = () => (p[key] == null ? (o.def != null ? o.def : '') : p[key]);
  if (Array.isArray(kind)) { inp = el('select'); kind.forEach((x) => { const op = el('option', '', x); op.value = x; if (p[key] === x) op.selected = true; inp.appendChild(op); }); inp.addEventListener('change', () => { p[key] = inp.value; redraw(); }); }
  else if (kind === 'bool') { const w = el('label', 'switch'); inp = el('input'); inp.type = 'checkbox'; inp.checked = key === 'visible' || key === 'enabled' ? p[key] !== false : !!p[key]; inp.addEventListener('change', () => { p[key] = inp.checked; redraw(); }); w.append(inp, el('i')); return fieldRow(label, w, 'row-sw'); }
  else if (kind === 'color') { const w = el('div', 'colorbox'); inp = el('input'); inp.type = 'color'; const hex = /^#[0-9a-f]{6}$/i.test(p[key] || '') ? p[key] : '#ffffff'; inp.value = hex; const t = el('input', 'hex'); t.value = (p[key] || '').toUpperCase(); t.placeholder = 'none'; t.spellcheck = false;
    inp.addEventListener('input', () => { p[key] = inp.value; t.value = inp.value.toUpperCase(); redraw(); }); t.addEventListener('change', () => { const v = t.value.trim(); if (v === '' || /^#[0-9a-f]{6}$/i.test(v)) { p[key] = v; if (v) inp.value = v; redraw(); } else t.value = (p[key] || '').toUpperCase(); }); w.append(inp, t); return fieldRow(label, w); }
  else if (kind === 'num') { inp = numIn(val, (v) => { p[key] = v; redraw(); }, o); }
  else if (kind === 'opt') { inp = el('input'); inp.type = 'number'; inp.placeholder = 'none'; inp.value = p[key] == null ? '' : p[key]; inp.addEventListener('input', () => { p[key] = inp.value === '' ? '' : parseFloat(inp.value); redraw(); }); }
  else if (kind === 'area') { inp = el('textarea'); inp.value = p[key] == null ? '' : p[key]; inp.addEventListener('input', () => { p[key] = inp.value; redraw(); }); }
  else if (kind === 'stylepick') {
    const list = o.styles === 'label' ? LABEL_STYLES : o.styles === 'input' ? INPUT_STYLES : FRAME_STYLES, key2 = key, g = el('div', 'stylepick');
    list.forEach((st) => {
      const t = el('button', 'sp-tile' + ((p[key2] || '') === st[0] ? ' on' : '') + (st[2] ? ' dk' : ''), '<span class="sp-pv"></span><em>' + esc(st[1]) + '</em>'); t.type = 'button'; t.title = st[1];
      const pv = t.firstChild, ac = p.accent || '#4c97ff';
      if (o.styles === 'label') { const d = el('div', 'rt-label' + (st[0] ? ' rt-ls-' + st[0] : ''), '<div class="rt-lt">Aa Text</div>'); d.style.setProperty('--ac', ac); pv.appendChild(d); }
      else if (o.styles === 'input') { const d = el('div', 'rt-input' + (st[0] ? ' rt-is-' + st[0] : ''), 'Type here'); d.style.setProperty('--ac', ac); pv.appendChild(d); }
      else { const d = el('div', 'rt-box' + (st[0] ? ' rt-fs-' + st[0] : '')); d.style.setProperty('--ac', ac); pv.appendChild(d); }
      t.addEventListener('click', () => { p[key2] = st[0]; if (st[0] && !p.accent) p.accent = '#4c97ff'; changed(); });
      g.appendChild(t);
    });
    return fieldRow(label, g, 'fld-wide');
  }
  else if (kind === 'arrange') {
    const a = arrangeOf(n.id); if (a === 'list' || a === 'grid') { inp = el('div', 'static', 'Set by its ' + (a === 'list' ? 'ListLayout' : 'GridLayout')); return fieldRow(label, inp); }
    inp = el('select'); [['true', 'Free (scale + offset)'], ['false', 'Stack (row or column)']].forEach(([v, t]) => { const op = el('option', '', t); op.value = v; op.selected = (p.free === true) === (v === 'true'); inp.appendChild(op); }); inp.addEventListener('change', () => { p.free = inp.value === 'true'; changed(); });
  }
  else { inp = el('input'); inp.value = p[key] == null ? '' : p[key]; inp.addEventListener('input', () => { p[key] = inp.value; redraw(); }); }
  return fieldRow(label, inp);
}
/* Position and Size: Scale is a share of the parent (50 = half), Offset is pixels. The result is scale% of the parent + offset px, for each direction. */
function geoEditor(wrap, n) {
  const p = n.props, free = parentFree(n), hasSize = !!p.dim;
  const udim = (title, key, ax, hint) => {
    const g = el('div', 'udim'); g.appendChild(el('div', 'ut', title + (hint ? '<small>' + hint + '</small>' : '')));
    ax.forEach(([lab, sk, ok]) => {
      const r = el('div', 'ur'), o = () => p[key] || (p[key] = key === 'dim' ? ensureSize(n) : { xs: 0, xo: 0, ys: 0, yo: 0 });
      r.appendChild(el('b', '', lab));
      const si = el('input'); si.type = 'number'; si.step = 5; si.title = lab + ' scale: a share of the parent, in percent'; si.value = p[key] ? Math.round(p[key][sk] * 10000) / 100 : ''; si.placeholder = key === 'dim' ? 'auto' : '0'; si.addEventListener('input', () => { o()[sk] = (parseFloat(si.value) || 0) / 100; liveUpdate(); drawOverlay(); });
      const oi = el('input'); oi.type = 'number'; oi.title = lab + ' offset: pixels'; oi.value = p[key] ? p[key][ok] : ''; oi.placeholder = key === 'dim' ? 'auto' : '0'; oi.addEventListener('input', () => { o()[ok] = parseFloat(oi.value) || 0; liveUpdate(); drawOverlay(); });
      r.append(si, el('span', 'u', '%'), oi, el('span', 'u', 'px')); g.appendChild(r);
    });
    return g;
  };
  if (free) wrap.appendChild(udim('Position', 'pos', [['X', 'xs', 'xo'], ['Y', 'ys', 'yo']], 'scale % of the parent + offset px'));
  else wrap.appendChild(el('p', 'note slim', 'Position comes from the container (' + arrangeOf(n.parent) + ').'));
  wrap.appendChild(udim('Size', 'dim', [['W', 'xs', 'xo'], ['H', 'ys', 'yo']], hasSize ? '' : 'automatic until you type'));
  if (hasSize) { const b = el('button', 'linkbtn', 'Back to automatic size'); b.type = 'button'; b.addEventListener('click', () => { delete p.dim; changed(); }); wrap.appendChild(b); }
  if (free) {
    const an = p.anchor || { x: 0, y: 0 }, a = el('div', 'anchor'); a.appendChild(el('span', 'al', 'Anchor'));
    const grid = el('div', 'agrid');
    [0, 0.5, 1].forEach((y) => [0, 0.5, 1].forEach((x) => { const b = el('button', (an.x === x && an.y === y) ? 'on' : ''); b.type = 'button'; b.title = 'Anchor point ' + x + ', ' + y; b.addEventListener('click', () => { p.anchor = { x: x, y: y }; changed(); }); grid.appendChild(b); }));
    a.appendChild(grid); a.appendChild(el('span', 'ah', 'The point of the object that sits on its position')); wrap.appendChild(a);
  }
  const ri = numIn(() => p.rot || 0, (v) => { p.rot = v; liveUpdate(); drawOverlay(); }, { step: 5 }); wrap.appendChild(fieldRow('Rotation (°)', ri));
}
function ensureSize(n) { const e = pick(n.id), r = e ? relRect(e) : { w: 100, h: 40 }; return { xs: 0, xo: Math.round(r.w), ys: 0, yo: Math.round(r.h) }; }
function duplicate(id) {
  const map = {}, add = (n, parent) => { const c = clone(n); c.id = 'n' + (uidN++); c.name = uniqueName(n.name.replace(/\d+$/, '') || n.name); c.parent = parent; if (c.props.pos && parent === n.parent) { c.props.pos.xo += 20; c.props.pos.yo += 20; } map[n.id] = c.id; proj.nodes.push(c); kidsOf(n.id).forEach((k) => add(k, c.id)); return c; };
  const n = nodeOf(id); if (!n || n.type === 'screen') return; const c = add(n, n.parent); sel = c.id; changed();
}

// ---------- Explorer drag and drop: drop ON a row to make the object its child, between rows to reorder, anywhere out of a container to move it up a level ----------
let xdnd = null;
/* may `src` live inside `parent`? (components go inside containers; a modifier only inside the kind of object it works on, once each; nothing inside itself) */
function canParent(src, parent) {
  if (!parent || src.id === parent.id) return false;
  for (let p = parent; p; p = nodeOf(p.parent)) if (p.id === src.id) return false;           // not inside its own descendants
  const T = TYPES[src.type];
  if (isMod(parent)) return false;
  if (T.kind === 'modifier') { if (!(T.attach === 'container' ? isCont(parent) : isGeo(parent))) return false; return !kidsOf(parent.id).some((k) => k.type === src.type && k.id !== src.id); }
  return isCont(parent);
}
function dropPlan(src, row, y) {
  const t = nodeOf(row.dataset.id); if (!t) return null; const r = row.getBoundingClientRect(), f = (y - r.top) / r.height;
  const rootId = proj.nodes[0].id;
  if (t.id === src.id) return null;
  const into = () => (canParent(src, t) ? { kind: 'into', parent: t, row: row } : null);
  if (t.id === rootId) return into();                                  // the Screen has no siblings: only "into"
  if (f < 0.27 || f > 0.73) {
    const par = nodeOf(t.parent); if (!canParent(src, par)) return null;
    return { kind: f < 0.27 ? 'before' : 'after', parent: par, ref: t, row: row };
  }
  return into();
}
function startXDrag(e, n) {
  if (e.button !== 0 || e.target.closest('button') || n.type === 'screen') return;
  xdnd = { id: n.id, x: e.clientY, moved: false, ghost: null, plan: null, sx: e.clientX };
  const mv = (ev) => {
    if (!xdnd.moved && Math.hypot(ev.clientX - xdnd.sx, ev.clientY - xdnd.x) < 6) return;
    if (!xdnd.moved) { xdnd.moved = true; const g = el('div', 'dragghost', ic(TYPES[n.type].icon) + esc(n.name)); app.appendChild(g); xdnd.ghost = g; document.body.classList.add('xdragging'); }
    xdnd.ghost.style.left = ev.clientX + 12 + 'px'; xdnd.ghost.style.top = ev.clientY + 10 + 'px';
    $('pane').querySelectorAll('.xdrop-into, .xdrop-bad').forEach((x) => x.classList.remove('xdrop-into', 'xdrop-bad')); $('pane').querySelectorAll('.xline').forEach((x) => x.remove());
    xdnd.plan = null;
    const under = document.elementFromPoint(ev.clientX, ev.clientY), row = under && under.closest('.xrow');
    if (row && $('pane').contains(row)) {
      const plan = dropPlan(n, row, ev.clientY); xdnd.plan = plan;
      if (!plan) row.classList.add('xdrop-bad');
      else if (plan.kind === 'into') row.classList.add('xdrop-into');
      else { const l = el('i', 'xline'); l.style.top = (plan.kind === 'before' ? row.offsetTop : row.offsetTop + row.offsetHeight) - 1 + 'px'; l.style.left = row.style.paddingLeft; $('pane').style.position = 'relative'; $('pane').appendChild(l); }
    }
  };
  const up = () => {
    window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); document.body.classList.remove('xdragging');
    const d = xdnd; if (d.ghost) d.ghost.remove();
    $('pane').querySelectorAll('.xdrop-into, .xdrop-bad').forEach((x) => x.classList.remove('xdrop-into', 'xdrop-bad')); $('pane').querySelectorAll('.xline').forEach((x) => x.remove());
    if (d.moved && d.plan) { const pl = d.plan; moveInTree(d.id, pl.parent.id, pl.kind === 'into' ? null : pl.ref.id, pl.kind); }
    setTimeout(() => { xdnd = null; }, 0);
  };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
}
/* the real project changes: the node gets a new parent and a new place among its siblings (siblings are ordered by their place in proj.nodes) */
function moveInTree(id, parentId, refId, where) {
  const n = nodeOf(id); if (!n) return;
  const oldPar = n.parent; n.parent = parentId; proj.nodes = proj.nodes.filter((x) => x !== n);
  if (refId) { const i = proj.nodes.indexOf(nodeOf(refId)); proj.nodes.splice(where === 'after' ? i + 1 : i, 0, n); } else proj.nodes.push(n);
  if (n.parent !== oldPar && isGeo(n) && !n.props.dim && TYPES[n.type].geo.always) n.props.dim = { xs: 0, xo: TYPES[n.type].geo.w, ys: 0, yo: TYPES[n.type].geo.h };
  closed.delete(parentId); sel = id; multi = []; changed();
}
