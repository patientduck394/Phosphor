/* Omicron editor, part 4: the Design workspace. The stage is always DW x DH design pixels (16:9). It is only scaled to fit the window, so resizing panels never changes the app being designed. */
const view = { z: 1, fit: true };
let multi = [], mq = null;   // multi: the ids selected together (marquee or Shift+click); mq: the marquee being dragged
const selIds = () => (multi.length > 1 ? multi : [sel]);
let designRt = null, Z = 1, snapOn = true, spaceDown = false, dd = null, rafId = 0;
const pick = (id) => $('screen').querySelector('[data-nid="' + id + '"]');
const parentFree = (n) => !!n && !!n.parent && arrangeOf(n.parent) === 'free';

function fitZoom() { const v = $('dview'), w = v.clientWidth - 70, h = v.clientHeight - 70; if (w <= 0 || h <= 0) return view.z; return Math.max(0.1, Math.min(2, Math.min(w / DW, h / DH))); }
function applyZoom() {
  Z = view.fit ? fitZoom() : view.z;
  const st = $('stage'), sw = $('swrap'); st.style.transform = 'scale(' + Z + ')'; st.style.setProperty('--z', Z);
  sw.style.width = Math.round(DW * Z) + 'px'; sw.style.height = Math.round(DH * Z) + 'px';
  $('zoomv').textContent = Math.round(Z * 100) + '%'; $('fitb').classList.toggle('on', view.fit); $('snapb').classList.toggle('on', snapOn);
  drawOverlay();
}
function zoomTo(z, keepFit) { view.fit = !!keepFit; view.z = Math.max(0.1, Math.min(4, z)); applyZoom(); }
function zoomStep(dir) { const steps = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4]; const cur = Z; let nz; if (dir > 0) nz = steps.find((s) => s > cur + 0.01) || 4; else nz = [...steps].reverse().find((s) => s < cur - 0.01) || 0.1; zoomTo(nz); }

function drawDesign() {
  if (!proj) return;
  if (designRt) designRt.stop();
  designRt = OmiRT(clone(proj), $('screen'), { design: true, say: () => { }, error: () => { } });
  $('screen').className = 'design'; drawOverlay();
}
function relRect(e) { const sr = $('stage').getBoundingClientRect(), r = e.getBoundingClientRect(); return { x: (r.left - sr.left) / Z, y: (r.top - sr.top) / Z, w: r.width / Z, h: r.height / Z }; }
function hit(x, y) { for (const e of document.elementsFromPoint(x, y)) { if (e.dataset && e.dataset.nid && $('screen').contains(e)) return e.dataset.nid; } return null; }

const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
function canResize(n) { return isGeo(n) && !isMod(n) && (n.props.dim || parentFree(n)) && !n.props.rot; }
function drawOverlay() {
  const ov = $('ov'); ov.textContent = ''; if (mode !== 'design' || !proj) return;
  const n = nodeOf(sel); if (!n) return;
  const tid = isMod(n) ? n.parent : n.id, e = pick(tid);
  $('dinfo').textContent = designHint(n);
  if (!e) return;
  if (multi.length > 1) {
    multi.forEach((id, i) => { const t = pick(id); if (!t) return; const q = relRect(t), m = el('div', 'selbox multi' + (id === sel ? ' prime' : '')); m.style.cssText = 'left:' + q.x + 'px;top:' + q.y + 'px;width:' + q.w + 'px;height:' + q.h + 'px'; ov.appendChild(m); });
    $('dinfo').textContent = multi.length + ' objects selected: drag one to move them together, Shift+click adds or removes';
    return;
  }
  const r = relRect(e), b = el('div', 'selbox' + (isMod(n) ? ' mod' : '')); b.style.cssText = 'left:' + r.x + 'px;top:' + r.y + 'px;width:' + r.w + 'px;height:' + r.h + 'px';
  b.appendChild(el('span', 'sellbl', esc(nodeOf(tid).name)));
  if (canResize(nodeOf(tid))) {
    const flowOnly = !parentFree(nodeOf(tid));
    HANDLES.filter((h) => !flowOnly || /^(e|s|se)$/.test(h)).forEach((h) => { const d = el('i', 'hnd h-' + h); d.dataset.h = h; d.style.left = (h.includes('w') ? 0 : h.includes('e') ? r.w : r.w / 2) + 'px'; d.style.top = (h.includes('n') ? 0 : h.includes('s') ? r.h : r.h / 2) + 'px'; b.appendChild(d); });
  }
  ov.appendChild(b);
}
function designHint(n) {
  if (!n) return '';
  if (isMod(n)) return TYPES[n.type].name + ' is a modifier: it changes ' + ((nodeOf(n.parent) || {}).name || 'its parent') + ' and is not drawn in the app';
  if (isGeo(n) && !parentFree(n)) return 'This object follows its container (' + arrangeOf(n.parent) + '). Set the container to Free to drag it around';
  return '';
}
function guides(list) { const ov = $('ov'); ov.querySelectorAll('.guide').forEach((g) => g.remove()); list.forEach((g) => { const d = el('i', 'guide ' + g.axis); if (g.axis === 'x') d.style.left = g.pos + 'px'; else d.style.top = g.pos + 'px'; ov.appendChild(d); }); }
/* dragging objects onto another container makes them its children (and dragging them out onto the Screen or a parent frees them): the container under the pointer, never the object itself or something inside it */
function dropContainer(x, y, ids) {
  const dragEls = ids.map(pick).filter(Boolean);
  for (const e of document.elementsFromPoint(x, y)) {
    if (!e.dataset || !e.dataset.nid || !$('screen').contains(e) || dragEls.some((d) => d === e || d.contains(e))) continue;
    const t = nodeOf(e.dataset.nid); if (!t || !isCont(t)) continue;
    if (ids.every((id) => canParent(nodeOf(id), t))) return t.id;
  }
  return null;
}
function dropHint(id) { $('ov').querySelectorAll('.droptgt').forEach((x) => x.remove()); const e = id && pick(id); if (!e) return; const q = relRect(e), b = el('div', 'droptgt'); b.style.cssText = 'left:' + q.x + 'px;top:' + q.y + 'px;width:' + q.w + 'px;height:' + q.h + 'px'; b.appendChild(el('span', 'sellbl', 'Drop inside ' + esc(nodeOf(id).name))); $('ov').appendChild(b); }
function reparentOnCanvas(ids, parentId) {
  ids.forEach((id) => {
    const n = nodeOf(id), e = pick(id), pe = pick(parentId); if (!n || !e || !pe) return;
    const q = relRect(e), pr = relRect(pe), an = n.props.anchor || { x: 0, y: 0 };
    n.props.dim = { xs: 0, xo: Math.round(q.w), ys: 0, yo: Math.round(q.h) };                       // sizes become plain pixels so nothing jumps in the new parent
    n.props.pos = { xs: 0, xo: Math.round(q.x - pr.x + an.x * q.w), ys: 0, yo: Math.round(q.y - pr.y + an.y * q.h) };
    n.parent = parentId; proj.nodes = proj.nodes.filter((x) => x !== n); proj.nodes.push(n);
  });
  closed.delete(parentId); sel = ids[ids.length - 1]; multi = ids.length > 1 ? ids : []; changed();
}
function redraw() { if (rafId) return; rafId = requestAnimationFrame(() => { rafId = 0; drawDesign(); if (dd && dd.guides) guides(dd.guides); if (dd && dd.kind === 'move') dropHint(dd.target); }); }

// ---------- picking, moving and resizing with the mouse ----------
$('ov').addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || spaceDown) return;
  const h = e.target.dataset && e.target.dataset.h;
  if (h) return startResize(e, h);
  const id = hit(e.clientX, e.clientY), rootId = proj.nodes[0].id;
  if (e.shiftKey && id && id !== rootId) {                      // Shift+click adds or removes one object
    const cur = multi.length > 1 ? multi.slice() : [sel].filter((x) => x && x !== rootId), i = cur.indexOf(id);
    if (i >= 0) cur.splice(i, 1); else cur.push(id);
    multi = cur.length > 1 ? cur : []; sel = cur.length ? cur[cur.length - 1] : rootId; drawPane(); drawOverlay(); return;
  }
  if (!id || id === rootId) { startMarquee(e); return; }      // empty canvas: drag a selection rectangle
  if (!(multi.length > 1 && multi.includes(id))) { multi = []; if (id !== sel) select(id, true); }
  startMove(e);
});
$('ov').addEventListener('dblclick', () => { if (sel && nodeOf(sel) && nodeOf(sel).type !== 'screen') { tab = 'props'; drawPane(); } });
$('ov').addEventListener('pointermove', (e) => {
  if (dd) return; const ov = $('ov'); ov.querySelectorAll('.hovbox').forEach((x) => x.remove());
  const id = hit(e.clientX, e.clientY); if (!id || id === sel) return; const t = pick(id); if (!t) return;
  const r = relRect(t), b = el('div', 'hovbox'); b.style.cssText = 'left:' + r.x + 'px;top:' + r.y + 'px;width:' + r.w + 'px;height:' + r.h + 'px'; ov.appendChild(b);
});
$('ov').addEventListener('pointerleave', () => { $('ov').querySelectorAll('.hovbox').forEach((x) => x.remove()); });
function startMove(e) {
  const ids = selIds().filter((id) => { const n = nodeOf(id); return n && !isMod(n) && isGeo(n) && parentFree(n); });
  const n = nodeOf(sel); if (!n || !ids.length) return;
  const targets = ids.map((id) => { const nn = nodeOf(id); nn.props.pos = nn.props.pos || { xs: 0, xo: 0, ys: 0, yo: 0 }; return { id: id, xo: nn.props.pos.xo, yo: nn.props.pos.yo }; });
  const lead = ids.includes(sel) ? sel : ids[0], t = pick(lead); if (!t) return;
  dd = { kind: 'move', lead: lead, targets: targets, multi: ids.length > 1, x: e.clientX, y: e.clientY, rect: relRect(t), prect: relRect(t.parentElement), sibs: [...t.parentElement.children].filter((c) => c !== t && c.dataset && c.dataset.nid && !ids.includes(c.dataset.nid)).map(relRect), moved: false, guides: [] };
  $('ov').querySelectorAll('.hovbox').forEach((x) => x.remove());
}
// marquee: drag a rectangle on the empty canvas; every visible object it touches is selected (a child is left out when its parent is in, so the group moves as one)
function startMarquee(e) {
  const sr = $('stage').getBoundingClientRect(); mq = { x0: (e.clientX - sr.left) / Z, y0: (e.clientY - sr.top) / Z, x: e.clientX, y: e.clientY, shift: e.shiftKey, base: e.shiftKey ? selIds().filter((x) => x !== proj.nodes[0].id) : [], moved: false };
}
function marqueeHits(r) {
  const rootId = proj.nodes[0].id, hits = [];
  $('screen').querySelectorAll('[data-nid]').forEach((e) => {
    const id = e.dataset.nid, n = nodeOf(id); if (id === rootId || !n || isMod(n) || !isGeo(n)) return;
    const c = getComputedStyle(e); if (c.display === 'none' || c.visibility === 'hidden') return;
    const q = relRect(e); if (q.w <= 0 || q.h <= 0) return;
    if (q.x < r.x + r.w && q.x + q.w > r.x && q.y < r.y + r.h && q.y + q.h > r.y) hits.push(id);
  });
  const set = new Set(hits), top = hits.filter((id) => { let p = nodeOf(id).parent; while (p) { if (set.has(p)) return false; p = (nodeOf(p) || {}).parent; } return true; });
  return top;
}
function startResize(e, h) {
  const n = nodeOf(sel); const tid = n && isMod(n) ? n.parent : sel, tn = nodeOf(tid), t = pick(tid); if (!tn || !t) return;
  const p = tn.props, r = relRect(t); if (!p.dim) p.dim = { xs: 0, xo: Math.round(r.w), ys: 0, yo: Math.round(r.h) };
  p.pos = p.pos || { xs: 0, xo: 0, ys: 0, yo: 0 };
  dd = { kind: 'size', h: h, id: tid, x: e.clientX, y: e.clientY, so: { xo: p.dim.xo, yo: p.dim.yo }, po: { xo: p.pos.xo, yo: p.pos.yo }, rect: r, moved: false, free: parentFree(tn), guides: [] };
  e.preventDefault(); e.stopPropagation();
}
window.addEventListener('pointermove', (e) => {
  if (mq) {
    if (!mq.moved && Math.hypot(e.clientX - mq.x, e.clientY - mq.y) < 4) return; mq.moved = true;
    const sr = $('stage').getBoundingClientRect(), x1 = (e.clientX - sr.left) / Z, y1 = (e.clientY - sr.top) / Z, r = { x: Math.min(mq.x0, x1), y: Math.min(mq.y0, y1), w: Math.abs(x1 - mq.x0), h: Math.abs(y1 - mq.y0) };
    const ids = Array.from(new Set(mq.base.concat(marqueeHits(r)))); multi = ids.length > 1 ? ids : []; sel = ids.length ? ids[ids.length - 1] : proj.nodes[0].id;
    drawOverlay(); const m = el('div', 'marq'); m.style.cssText = 'left:' + r.x + 'px;top:' + r.y + 'px;width:' + r.w + 'px;height:' + r.h + 'px'; $('ov').appendChild(m);
    return;
  }
  if (!dd) return;
  let dx = (e.clientX - dd.x) / Z, dy = (e.clientY - dd.y) / Z;
  if (!dd.moved && Math.hypot(dx, dy) * Z < 3) return; dd.moved = true;
  if (dd.kind === 'move') {
    dd.guides = [];
    if (snapOn && !e.altKey && !dd.multi) {
      const T = 6 / Z, r = dd.rect, pr = dd.prect;
      const xs = [pr.x, pr.x + pr.w / 2, pr.x + pr.w], ys = [pr.y, pr.y + pr.h / 2, pr.y + pr.h];
      dd.sibs.forEach((s) => { xs.push(s.x, s.x + s.w / 2, s.x + s.w); ys.push(s.y, s.y + s.h / 2, s.y + s.h); });
      const best = (lines, a, size) => { let bd = T + 1, bs = null; [a, a + size / 2, a + size].forEach((edge) => lines.forEach((l) => { const d = l - edge; if (Math.abs(d) < Math.abs(bd)) { bd = d; bs = l; } })); return bs === null || Math.abs(bd) > T ? null : { d: bd, at: bs }; };
      const bx = best(xs, r.x + dx, r.w), by = best(ys, r.y + dy, r.h);
      if (bx) { dx += bx.d; dd.guides.push({ axis: 'x', pos: bx.at }); } if (by) { dy += by.d; dd.guides.push({ axis: 'y', pos: by.at }); }
    }
    dd.targets.forEach((t) => { const pp = nodeOf(t.id).props.pos; pp.xo = Math.round(t.xo + dx); pp.yo = Math.round(t.yo + dy); });
    const tg = dropContainer(e.clientX, e.clientY, dd.targets.map((t) => t.id)); dd.target = tg && tg !== nodeOf(dd.lead).parent ? tg : null;
  } else {
    const tn = nodeOf(dd.id), p = tn.props, h = dd.h, ax = (p.anchor || {}).x || 0, ay = (p.anchor || {}).y || 0;
    let w = dd.so.xo, ht = dd.so.yo, px = dd.po.xo, py = dd.po.yo;
    if (h.includes('e')) { w += dx; px += ax * dx; } if (h.includes('w')) { w -= dx; px += (1 - ax) * dx; }
    if (h.includes('s')) { ht += dy; py += ay * dy; } if (h.includes('n')) { ht -= dy; py += (1 - ay) * dy; }
    if (dd.rect.w + (w - dd.so.xo) < 8 || dd.rect.h + (ht - dd.so.yo) < 8) return;
    p.dim.xo = Math.round(w); p.dim.yo = Math.round(ht); if (dd.free) { p.pos.xo = Math.round(px); p.pos.yo = Math.round(py); }
  }
  store(); redraw();
});
window.addEventListener('pointerup', () => {
  if (mq) { const m = mq; mq = null; $('ov').querySelectorAll('.marq').forEach((x) => x.remove()); if (!m.moved) { multi = []; select(proj.nodes[0].id, true); } else { if (!multi.length && !m.base.length) { multi = []; sel = proj.nodes[0].id; } drawPane(); drawOverlay(); } return; }
  if (!dd) return; const d = dd; dd = null; $('ov').querySelectorAll('.guide').forEach((g) => g.remove());
  $('ov').querySelectorAll('.droptgt').forEach((x) => x.remove());
  if (d.moved && d.kind === 'move' && d.target) { reparentOnCanvas(d.targets.map((t) => t.id), d.target); return; }
  if (d.moved) { snap(); if (tab === 'props') drawPane(); drawOverlay(); }
});
// pan: hold Space and drag, or drag with the middle button
let pan = null;
$('dview').addEventListener('pointerdown', (e) => { if (e.button === 1 || (spaceDown && e.button === 0)) { e.preventDefault(); e.stopPropagation(); const v = $('dview'); pan = { x: e.clientX, y: e.clientY, l: v.scrollLeft, t: v.scrollTop }; v.classList.add('panning'); } }, true);
window.addEventListener('pointermove', (e) => { if (!pan) return; const v = $('dview'); v.scrollLeft = pan.l - (e.clientX - pan.x); v.scrollTop = pan.t - (e.clientY - pan.y); });
window.addEventListener('pointerup', () => { if (pan) { pan = null; $('dview').classList.remove('panning'); } });
$('dview').addEventListener('wheel', (e) => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); zoomTo(Z * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); }, { passive: false });
document.addEventListener('keydown', (e) => {
  if (mode !== 'design' || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || !$('testmode').hidden) return;
  if (e.code === 'Space') { spaceDown = true; $('dview').classList.add('grab'); e.preventDefault(); return; }
  const n = nodeOf(sel); if (!n) return;
  if ((e.key === 'Delete' || e.key === 'Backspace') && n.type !== 'screen') { e.preventDefault(); const ids = selIds().filter((x) => x !== proj.nodes[0].id); multi = []; ids.forEach((x) => { if (nodeOf(x)) delNode(x); }); return; }
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (d) { const ids = selIds().filter((x) => { const q = nodeOf(x); return q && isGeo(q) && !isMod(q) && parentFree(q); }); if (ids.length) { e.preventDefault(); const k = e.shiftKey ? 10 : 1; ids.forEach((x) => { const q = nodeOf(x); q.props.pos = q.props.pos || { xs: 0, xo: 0, ys: 0, yo: 0 }; q.props.pos.xo += d[0] * k; q.props.pos.yo += d[1] * k; }); store(); snapSoon(); drawDesign(); if (tab === 'props') drawPane(); } }
});
document.addEventListener('keyup', (e) => { if (e.code === 'Space') { spaceDown = false; $('dview').classList.remove('grab'); } });
$('zin').addEventListener('click', () => zoomStep(1)); $('zout').addEventListener('click', () => zoomStep(-1));
$('fitb').addEventListener('click', () => { view.fit = true; applyZoom(); });
$('zoomv').addEventListener('click', () => zoomTo(1));
$('snapb').addEventListener('click', () => { snapOn = !snapOn; applyZoom(); say(snapOn ? 'Snapping to guides is on' : 'Snapping is off'); });
if (window.ResizeObserver) new ResizeObserver(() => { if (mode === 'design') { if (view.fit) applyZoom(); } }).observe($('dview'));

// ---------- picking things from the toolbox: click adds, dragging drops where you let go ----------
function targetFor(type, id) {
  const T = TYPES[type]; let n = nodeOf(id);
  while (n) {
    if (T.kind === 'modifier') { if (!isMod(n) && (T.attach === 'container' ? isCont(n) : isGeo(n))) return n.id; }
    else if (isCont(n)) return n.id;
    n = nodeOf(n.parent);
  }
  return T.kind === 'modifier' ? null : proj.nodes[0].id;
}
function addFromCard(type, dropId, at) {
  const T = TYPES[type], par = targetFor(type, dropId || sel);
  if (!par) { say(T.name + ' goes inside a ' + (T.attach === 'container' ? 'Frame or Screen' : 'component') + ': pick one first'); return; }
  if (T.kind === 'modifier') { const have = kidsOf(par).find((k) => k.type === type); if (have) { sel = have.id; say(nodeOf(par).name + ' already has a ' + T.name); renderAll(); return; } }
  let pos = null;
  if (at && T.geo) { const pe = pick(par); if (pe) { const pr = relRect(pe), sr = $('stage').getBoundingClientRect(); pos = { x: (at.x - sr.left) / Z - pr.x, y: (at.y - sr.top) / Z - pr.y }; } }
  addNode(type, par, pos); closed.delete(par); changed();
}
let cardDrag = null;
document.addEventListener('pointerdown', (e) => {
  const c = e.target.closest && e.target.closest('.ctype[data-type]'); if (!c || e.button !== 0 || mode !== 'design') return;
  cardDrag = { type: c.dataset.type, x: e.clientX, y: e.clientY, ghost: null, c: c };
});
window.addEventListener('pointermove', (e) => {
  if (!cardDrag) return;
  if (!cardDrag.ghost && Math.hypot(e.clientX - cardDrag.x, e.clientY - cardDrag.y) > 5) { const g = el('div', 'dragghost', ic(TYPES[cardDrag.type].icon) + esc(TYPES[cardDrag.type].name)); document.body.appendChild(g); app.appendChild(g); cardDrag.ghost = g; }
  if (cardDrag.ghost) { cardDrag.ghost.style.left = e.clientX + 12 + 'px'; cardDrag.ghost.style.top = e.clientY + 12 + 'px'; const r = $('dview').getBoundingClientRect(); $('dview').classList.toggle('dropon', e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom); }
});
window.addEventListener('pointerup', (e) => {
  if (!cardDrag) return; const d = cardDrag; cardDrag = null; $('dview').classList.remove('dropon');
  if (!d.ghost) { addFromCard(d.type, null, null); return; }
  d.ghost.remove(); const r = $('dview').getBoundingClientRect();
  if (e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom) { const sr = $('stage').getBoundingClientRect(); const inStage = e.clientX > sr.left && e.clientX < sr.right && e.clientY > sr.top && e.clientY < sr.bottom; const id = inStage ? hit(e.clientX, e.clientY) : null; addFromCard(d.type, id, inStage ? { x: e.clientX, y: e.clientY } : null); }
});
