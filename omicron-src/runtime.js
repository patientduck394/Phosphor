/* Omicron App Builder: the runtime. RT(project, rootElement, options) draws the nodes of an app and runs their block scripts. It is self-contained on purpose
   (no outside names), because the editor's preview and the downloaded HTML file both run exactly this function. */
function RT(P, root, opt) {
  'use strict';
  opt = opt || {};
  const NODES = {}, state = {}, els = {}, vars = JSON.parse(JSON.stringify(P.vars || {})), timers = {}, stacks = [];
  const MOD = { mlist: 1, mgrid: 1, mpad: 1, maspect: 1, msize: 1, mpos: 1 }, MODS = {};
  P.nodes.forEach((n) => { NODES[n.id] = n; state[n.id] = JSON.parse(JSON.stringify(n.props || {})); if (MOD[n.type] && n.parent) (MODS[n.parent] = MODS[n.parent] || []).push({ t: n.type, p: state[n.id] }); });
  const modp = (id, t) => { const m = (MODS[id] || []).find((x) => x.t === t); return m ? m.p : null; };
  const optNum = (v) => { if (v === '' || v == null) return null; const x = parseFloat(v); return isFinite(x) ? x : null; };
  // Scale (a share of the parent) plus Offset (pixels): "50% + 20px"
  const dim = (s, o) => { s = Math.round(num(s) * 10000) / 100; o = num(o); return s ? 'calc(' + s + '% + ' + o + 'px)' : o + 'px'; };
  const dpos = (s, o, lo, hi) => { let x = dim(s, o); if (lo != null && hi != null) x = 'clamp(' + lo + 'px, ' + x + ', ' + hi + 'px)'; else if (lo != null) x = 'max(' + lo + 'px, ' + x + ')'; else if (hi != null) x = 'min(' + hi + 'px, ' + x + ')'; return x; };
  // how a container places its children: free (Scale + Offset), or flow (a row/column), or grid. A ListLayout or GridLayout inside it wins; old projects have no "free" so they flow like before.
  function arrange(id) { const p = state[id] || {}, g = modp(id, 'mgrid'), l = modp(id, 'mlist'); if (g) return { mode: 'grid', m: g }; if (l) return { mode: 'flow', dir: l.dir, gap: l.gap, align: l.align, justify: l.justify }; if (p.free === true) return { mode: 'free' }; return { mode: 'flow', dir: p.dir, gap: p.gap, align: p.align, justify: p.justify }; }
  let alive = true, sigVal = null;
  const ROOT = P.nodes.find((n) => n.type === 'screen') || P.nodes[0];
  // Values: numbers, text, true/false (1 = true, 0 = false, and back), lists, and Offset Values ({ __ofs, s: scale 0..1, o: pixels }).
  const isOfs = (v) => !!v && typeof v === 'object' && v.__ofs === true;
  const mkOfs = (s, o) => ({ __ofs: true, s: s || 0, o: o || 0 });
  const num = (v) => { if (v === true) return 1; if (v == null || v === false) return 0; if (isOfs(v)) return v.o; if (Array.isArray(v)) return v.length; if (typeof v === 'string') { const t = v.trim().toLowerCase(); if (t === 'true') return 1; if (t === 'false') return 0; } const x = parseFloat(v); return isFinite(x) ? x : 0; };
  const bool = (v) => { if (v == null) return false; if (typeof v === 'boolean') return v; if (typeof v === 'number') return v !== 0 && !isNaN(v); if (Array.isArray(v)) return v.length > 0; if (isOfs(v)) return !!(v.s || v.o); const t = String(v).trim().toLowerCase(); return !(t === '' || t === '0' || t === 'false'); };
  const txt = (v) => (v == null ? '' : Array.isArray(v) ? v.map(txt).join(', ') : isOfs(v) ? Math.round(v.s * 10000) / 100 + '% + ' + v.o + 'px' : String(v));
  const asOfs = (v) => (isOfs(v) ? { xs: v.s, xo: v.o } : { xs: 0, xo: num(v) });
  const idOf = (ref, owner) => (ref === 'this' || ref == null ? owner : ref);
  // ---------- drawing ----------
  const mk = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };
  // ---------- real HTML elements (heading, paragraph, link, list, table, image, video, audio, embed, select, textarea, radio, progress, divider, code) ----------
  const HTMLT = { heading: 1, paragraph: 1, link: 1, list: 1, table: 1, codeblock: 1, himage: 1, video: 1, audio: 1, embed: 1, htmlblock: 1, divider: 1, progress: 1, select: 1, textarea: 1, radio: 1 };
  const URL_OK = /^(https?:\/\/|mailto:|tel:|#)/i, HTTPS = /^https?:\/\//i, IMG_OK = /^(https?:\/\/|data:image\/(png|jpe?g|gif|webp|svg\+xml)[;,])/i;
  const TAGS = ' a abbr b blockquote br code dd del details div dl dt em h1 h2 h3 h4 h5 h6 hr i img ins kbd li mark ol p pre q s samp small span strong sub summary sup table tbody td tfoot th thead tr u ul ', DROP = ' script style iframe object embed noscript template svg math link meta base form input button select textarea option audio video ';
  // a safe copy of some HTML: only these tags, only these attributes, only safe web addresses (so a shared app can never run code through an HTML block)
  function cleanInto(src, into) {
    const doc = new DOMParser().parseFromString('<!doctype html><body>' + src, 'text/html');
    const walk = (from, to) => { Array.from(from.childNodes).forEach((c) => {
      if (c.nodeType === 3) { to.appendChild(document.createTextNode(c.nodeValue)); return; }
      if (c.nodeType !== 1) return; const tag = c.tagName.toLowerCase();
      if (DROP.indexOf(' ' + tag + ' ') >= 0) return;
      if (TAGS.indexOf(' ' + tag + ' ') < 0) { walk(c, to); return; }
      const ne = document.createElement(tag);
      if (tag === 'a') { const h = c.getAttribute('href') || ''; if (URL_OK.test(h.trim())) { ne.setAttribute('href', h.trim()); if (HTTPS.test(h.trim())) { ne.target = '_blank'; ne.rel = 'noopener noreferrer'; } } }
      if (tag === 'img') { const s = c.getAttribute('src') || ''; if (IMG_OK.test(s.trim())) ne.setAttribute('src', s.trim()); ne.alt = c.getAttribute('alt') || ''; ['width', 'height'].forEach((k) => { const v = parseInt(c.getAttribute(k), 10); if (v > 0 && v < 4000) ne.setAttribute(k, v); }); }
      if (tag === 'td' || tag === 'th') ['colspan', 'rowspan'].forEach((k) => { const v = parseInt(c.getAttribute(k), 10); if (v > 0 && v < 100) ne.setAttribute(k, v); });
      if (c.getAttribute('title')) ne.title = c.getAttribute('title');
      walk(c, ne); to.appendChild(ne);
    }); };
    walk(doc.body, into);
  }
  const lines = (v) => txt(v).split(/\r?\n/).filter((l) => l.trim() !== '');
  function csvRows(v) { return txt(v).split(/\r?\n/).filter((l) => l.trim() !== '').map((l) => { const out = []; let cur = '', q = false; for (let i = 0; i < l.length; i++) { const c = l[i]; if (q) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; }); }
  function buildHtml(n) {
    const t = n.type, p = state[n.id] || {}; let e;
    const ck = () => emit(n.id, 'clicked');
    if (t === 'heading') { e = mk('h' + Math.min(6, Math.max(1, Math.floor(num(p.level)) || 1)), 'rt-h'); e.addEventListener('click', ck); }
    else if (t === 'paragraph') { e = mk('p', 'rt-p'); e.addEventListener('click', ck); }
    else if (t === 'link') { e = mk('a', 'rt-a'); e.addEventListener('click', () => emit(n.id, 'clicked')); }
    else if (t === 'list') { e = mk(p.ordered ? 'ol' : 'ul', 'rt-list'); e.addEventListener('click', ck); }
    else if (t === 'table') e = mk('table', 'rt-table');
    else if (t === 'codeblock') { e = mk('pre', 'rt-code'); }
    else if (t === 'himage') { e = mk('img', 'rt-img'); e.addEventListener('click', ck); }
    else if (t === 'video') e = mk('video', 'rt-media');
    else if (t === 'audio') e = mk('audio', 'rt-media');
    else if (t === 'embed') { e = mk('iframe', 'rt-embed'); e.setAttribute('sandbox', 'allow-scripts allow-forms allow-popups allow-presentation'); e.setAttribute('referrerpolicy', 'no-referrer'); e.loading = 'lazy'; }
    else if (t === 'htmlblock') e = mk('div', 'rt-htmlblock');
    else if (t === 'divider') e = mk('hr', 'rt-hr');
    else if (t === 'progress') e = mk('progress', 'rt-progress');
    else if (t === 'select') { e = mk('select', 'rt-select'); e.addEventListener('change', () => { state[n.id].value = e.value; emit(n.id, 'changed', e.value); }); }
    else if (t === 'textarea') { e = mk('textarea', 'rt-textarea'); e.addEventListener('input', () => { state[n.id].value = e.value; emit(n.id, 'changed', e.value); }); }
    else if (t === 'radio') e = mk('div', 'rt-radio');
    return e;
  }
  function paintHtml(id, n, p, e) {
    const t = n.type, col = p.color || '';
    if (t === 'heading') { const lv = Math.min(6, Math.max(1, Math.floor(num(p.level)) || 1)); if (e.tagName.toLowerCase() !== 'h' + lv) { const ne = buildHtml(n); e.replaceWith(ne); els[id] = ne; ne.dataset.nid = id; e = ne; } e.textContent = txt(p.text); e.style.color = col; e.style.textAlign = p.align || 'left'; }
    else if (t === 'paragraph') { e.textContent = txt(p.text); e.style.fontSize = num(p.size || 16) + 'px'; e.style.color = col; e.style.textAlign = p.align || 'left'; }
    else if (t === 'link') { e.textContent = txt(p.text); const h = txt(p.href).trim(); if (URL_OK.test(h)) { e.setAttribute('href', h); if (p.newtab !== false && HTTPS.test(h)) { e.target = '_blank'; e.rel = 'noopener noreferrer'; } else { e.removeAttribute('target'); } } else e.removeAttribute('href'); e.style.fontSize = num(p.size || 16) + 'px'; e.style.color = col; }
    else if (t === 'list') { const want = p.ordered ? 'OL' : 'UL'; if (e.tagName !== want) { const ne = buildHtml(n); e.replaceWith(ne); els[id] = ne; ne.dataset.nid = id; e = ne; } e.textContent = ''; lines(p.items).forEach((l) => { const li = mk('li'); li.textContent = l; e.appendChild(li); }); e.style.fontSize = num(p.size || 16) + 'px'; e.style.color = col; }
    else if (t === 'table') { const rows = csvRows(p.data); e.textContent = ''; rows.forEach((r, i) => { const hd = p.header !== false && i === 0, tr = mk('tr'); if (p.striped !== false && !hd && i % 2 === 0) tr.className = 'alt'; r.forEach((c) => { const cell = mk(hd ? 'th' : 'td'); cell.textContent = c; tr.appendChild(cell); }); const sec = hd ? (e.tHead || e.createTHead()) : (e.tBodies[0] || e.appendChild(mk('tbody'))); sec.appendChild(tr); }); e.style.fontSize = num(p.size || 15) + 'px'; e.style.color = col; }
    else if (t === 'codeblock') { e.textContent = ''; const c = mk('code'); c.textContent = txt(p.text); e.appendChild(c); e.style.fontSize = num(p.size || 14) + 'px'; e.style.color = col; e.style.background = p.bg || ''; }
    else if (t === 'himage') { const u = txt(p.src).trim(); if (IMG_OK.test(u)) e.setAttribute('src', u); else e.removeAttribute('src'); e.alt = txt(p.alt); e.style.objectFit = p.fit || 'contain'; e.style.borderRadius = num(p.radius) + 'px'; }
    else if (t === 'video' || t === 'audio') { const u = txt(p.src).trim(); if (HTTPS.test(u)) { if (e.getAttribute('src') !== u) e.setAttribute('src', u); } else e.removeAttribute('src'); e.controls = p.controls !== false; e.loop = !!p.loop; if (t === 'video') e.muted = !!p.muted; }
    else if (t === 'embed') { const u = txt(p.src).trim(); if (HTTPS.test(u)) { if (e.getAttribute('src') !== u && !opt.design) e.setAttribute('src', u); } else e.removeAttribute('src'); e.title = txt(p.title); }
    else if (t === 'htmlblock') { e.textContent = ''; cleanInto(txt(p.html), e); e.style.fontSize = num(p.size || 16) + 'px'; e.style.color = col; }
    else if (t === 'divider') { e.style.borderColor = col; e.style.background = col; }
    else if (t === 'progress') { e.max = Math.max(1, num(p.max == null ? 100 : p.max)); e.value = Math.max(0, num(p.value)); }
    else if (t === 'select') { const is = p.istyle ? String(p.istyle).replace(/[^a-z0-9-]/g, '') : ''; e.className = 'rt-select' + (is ? ' rt-is-' + is : ''); if (is) e.style.setProperty('--ac', p.accent || '#06b6d4'); else e.style.removeProperty('--ac'); const opts = lines(p.options); e.textContent = ''; opts.forEach((o) => { const bar = o.indexOf('|'), op = mk('option'); op.textContent = bar >= 0 ? o.slice(0, bar) : o; op.value = bar >= 0 ? o.slice(bar + 1) : o; e.appendChild(op); }); e.value = txt(p.value); }
    else if (t === 'textarea') { const is = p.istyle ? String(p.istyle).replace(/[^a-z0-9-]/g, '') : ''; e.className = 'rt-textarea' + (is ? ' rt-is-' + is : ''); if (is) e.style.setProperty('--ac', p.accent || '#06b6d4'); else e.style.removeProperty('--ac'); e.placeholder = txt(p.placeholder); if (e.value !== txt(p.value)) e.value = txt(p.value); }
    else if (t === 'radio') { const opts = lines(p.options), cur = txt(p.value); e.textContent = ''; opts.forEach((o) => { const lab = mk('label'), r = mk('input'); r.type = 'radio'; r.name = 'omi-r-' + id; r.value = o; r.checked = o === cur; r.addEventListener('change', () => { state[id].value = o; emit(id, 'changed', o); }); const sp = mk('span'); sp.textContent = o; lab.append(r, sp); e.appendChild(lab); }); e.style.color = col; }
    return e;
  }
  function build(n, parentEl) {
    let e;
    const t = n.type;
    if (t === 'screen' || t === 'box' || t === 'scroll') e = mk('div', 'rt-box');
    else if (t === 'label') e = mk('div', 'rt-label');
    else if (t === 'button') { e = mk('button', 'rt-button'); e.type = 'button'; e.addEventListener('click', () => emit(n.id, 'clicked')); }
    else if (t === 'input') { e = mk('input', 'rt-input'); e.addEventListener('input', () => { state[n.id].value = e.value; emit(n.id, 'changed', e.value); }); e.addEventListener('keydown', (k) => { if (k.key === 'Enter') emit(n.id, 'submitted', e.value); }); }
    else if (t === 'checkbox') { e = mk('label', 'rt-check'); const c = mk('input'); c.type = 'checkbox'; const s = mk('span'); e.append(c, s); c.addEventListener('change', () => { state[n.id].checked = c.checked; emit(n.id, 'toggled', c.checked); }); }
    else if (t === 'slider') { e = mk('input', 'rt-slider'); e.type = 'range'; e.addEventListener('input', () => { state[n.id].value = num(e.value); emit(n.id, 'changed', num(e.value)); }); }
    else if (t === 'picture') { e = mk('div', 'rt-picture'); }
    else if (HTMLT[t]) e = buildHtml(n);
    else e = null;          // a timer or a Suave script is not drawn
    els[n.id] = e;
    if (e) { e.dataset.nid = n.id; (parentEl || root).appendChild(e); }
    return e;
  }
  function place(n, e, p) {
    const pa = n.parent && NODES[n.parent] ? arrange(n.parent) : { mode: 'flow' }, free = pa.mode === 'free', sz = p.dim, ps = p.pos || {}, an = p.anchor || { x: 0, y: 0 }, rot = num(p.rot);
    e.style.position = free ? 'absolute' : '';
    if (sz) { e.style.width = dim(sz.xs, sz.xo); e.style.height = dim(sz.ys, sz.yo); e.style.flexShrink = '0'; } else if (free) { e.style.width = 'auto'; e.style.height = 'auto'; }
    const asp = modp(n.id, 'maspect'); if (asp && num(asp.ratio) > 0) { e.style.aspectRatio = String(num(asp.ratio)); if (sz) e.style.height = 'auto'; }
    const sc = modp(n.id, 'msize'); if (sc) { e.style.minWidth = num(sc.minW) > 0 ? num(sc.minW) + 'px' : ''; e.style.minHeight = num(sc.minH) > 0 ? num(sc.minH) + 'px' : ''; e.style.maxWidth = num(sc.maxW) > 0 ? num(sc.maxW) + 'px' : ''; e.style.maxHeight = num(sc.maxH) > 0 ? num(sc.maxH) + 'px' : ''; }
    const pc = modp(n.id, 'mpos') || {};
    if (free) { e.style.left = dpos(ps.xs, ps.xo, optNum(pc.minX), optNum(pc.maxX)); e.style.top = dpos(ps.ys, ps.yo, optNum(pc.minY), optNum(pc.maxY)); } else { e.style.left = ''; e.style.top = ''; }
    const tf = []; if (free && (an.x || an.y)) tf.push('translate(' + -an.x * 100 + '%, ' + -an.y * 100 + '%)'); if (rot) tf.push('rotate(' + rot + 'deg)');
    e.style.transform = tf.join(' '); e.style.transformOrigin = free ? an.x * 100 + '% ' + an.y * 100 + '%' : '';
    e.style.opacity = p.opacity == null || p.opacity === '' ? '' : Math.max(0, Math.min(1, num(p.opacity)));
  }
  const AL = { start: 'flex-start', end: 'flex-end', stretch: 'stretch', center: 'center' };
  function paint(id) {
    const n = NODES[id], p = state[id]; let e = els[id]; if (!e) return;
    e.style.display = '';
    const t = n.type;
    if (t === 'screen' || t === 'box' || t === 'scroll') {
      const a = arrange(id), pd = modp(id, 'mpad');
      const fs = p.fstyle ? String(p.fstyle).replace(/[^a-z0-9-]/g, '') : ''; e.className = 'rt-box' + (fs ? ' rt-fs-' + fs : ''); if (fs) e.style.setProperty('--ac', p.accent || '#4c97ff'); else e.style.removeProperty('--ac');
      e.style.position = 'relative'; e.style.background = fs ? '' : p.bg || 'transparent'; e.style.borderRadius = fs && !num(p.radius) ? '' : num(p.radius) + 'px'; e.style.overflow = t === 'scroll' ? 'auto' : t === 'screen' && a.mode === 'free' ? 'hidden' : '';
      e.style.padding = pd ? num(pd.top) + 'px ' + num(pd.right) + 'px ' + num(pd.bottom) + 'px ' + num(pd.left) + 'px' : a.mode === 'free' ? '0' : num(p.padding) + 'px';
      if (a.mode === 'free') { e.style.display = 'block'; e.style.gap = ''; e.style.alignItems = ''; e.style.justifyContent = ''; }
      else if (a.mode === 'grid') { e.style.display = 'grid'; e.style.gridTemplateColumns = 'repeat(' + Math.max(1, Math.floor(num(a.m.columns)) || 1) + ', minmax(0, 1fr))'; e.style.gap = num(a.m.gap) + 'px'; e.style.alignItems = a.m.align === 'stretch' ? 'stretch' : AL[a.m.align] || 'stretch'; e.style.justifyItems = 'stretch'; e.style.alignContent = 'start'; }
      else { e.style.display = 'flex'; e.style.flexDirection = a.dir === 'row' ? 'row' : 'column'; e.style.gap = num(a.gap) + 'px'; e.style.alignItems = AL[a.align] || 'center'; e.style.justifyContent = a.justify === 'center' ? 'center' : a.justify === 'end' ? 'flex-end' : a.justify === 'between' ? 'space-between' : 'flex-start'; }
      if (t === 'screen') { e.style.width = '100%'; if (a.mode === 'free') e.style.height = '100%'; else e.style.minHeight = '100%'; }
    }
    else if (t === 'label') {
      const ls = p.lstyle ? String(p.lstyle).replace(/[^a-z0-9-]/g, '') : ''; e.className = 'rt-label' + (ls ? ' rt-ls-' + ls : ''); if (ls) e.style.setProperty('--ac', p.accent || '#4c97ff'); else e.style.removeProperty('--ac');
      e.style.alignItems = p.align === 'left' ? 'flex-start' : p.align === 'right' ? 'flex-end' : p.align === 'justify' ? 'stretch' : 'center';
      // the text sits in one inner box, so the label can place it: left / center / right / justify across, top / middle / bottom down (the label needs a height for the vertical choice to show)
      const w = mk('div', 'rt-lt'); w.textContent = txt(p.text);
      if (p.kd && window.KdLite) {   // Dark Keydown (KdLite): the engine's styles with their see-through fades made white, so chips and gels look right on any screen color
        window.KdLite.render(txt(p.text)).then((node) => { if (!alive || e.firstChild !== w) return; node.querySelectorAll('[data-kd-fix]').forEach((x) => { x.style.removeProperty('color'); x.removeAttribute('data-kd-fix'); }); w.textContent = ''; w.appendChild(node); }).catch(() => { });
      }
      e.textContent = ''; e.appendChild(w); e.style.display = 'flex'; e.style.flexDirection = 'column'; e.style.justifyContent = p.valign === 'middle' ? 'center' : p.valign === 'bottom' ? 'flex-end' : 'flex-start';
      e.style.fontSize = num(p.size) + 'px'; e.style.color = p.color || ''; e.style.fontWeight = p.bold ? 800 : 500; e.style.textAlign = p.align || 'center'; }
    else if (t === 'button') { e.textContent = txt(p.text); e.style.background = p.bg || ''; e.style.color = p.color || ''; e.style.borderRadius = num(p.radius) + 'px'; e.disabled = p.enabled === false; e.style.fontSize = num(p.size || 16) + 'px'; }
    else if (t === 'input') { const is = p.istyle ? String(p.istyle).replace(/[^a-z0-9-]/g, '') : ''; e.className = 'rt-input' + (is ? ' rt-is-' + is : ''); if (is) e.style.setProperty('--ac', p.accent || '#06b6d4'); else e.style.removeProperty('--ac'); const ty = /^(text|password|number|email|search|url)$/.test(p.type) ? p.type : 'text'; if (e.type !== ty) e.type = ty; e.placeholder = txt(p.placeholder); if (e.value !== txt(p.value)) e.value = txt(p.value); }
    else if (t === 'checkbox') { e.lastChild.textContent = txt(p.text); e.firstChild.checked = !!p.checked; }
    else if (t === 'slider') { e.min = num(p.min); e.max = num(p.max == null ? 100 : p.max); e.value = num(p.value); }
    else if (t === 'picture') { const u = txt(p.src); if (/^(https?:|data:image\/)/i.test(u)) { e.textContent = ''; e.style.backgroundImage = 'url("' + u.replace(/["\\\n\r]/g, '') + '")'; e.style.backgroundSize = 'contain'; e.style.backgroundRepeat = 'no-repeat'; e.style.backgroundPosition = 'center'; } else { e.style.backgroundImage = ''; e.textContent = txt(p.emoji); e.style.fontSize = num(p.size || 64) + 'px'; } }
    else if (HTMLT[t]) e = paintHtml(id, n, p, e);
    if (t !== 'screen') place(n, e, p);
    if (p.visible === false) e.style.display = 'none';
  }
  function needKd() { if (window.KdLite || window.__omiKd || !P.nodes.some((n) => n.type === 'label' && (n.props || {}).kd)) return; window.__omiKd = 1; window.__KeydownNoAuto = true; window.KD_ENGINE_URL = 'https://radii-office.com/Keydown.js?v=20261402d'; const sc = document.createElement('script'); sc.src = 'https://radii-office.com/docs/kd-dark.js?v=20261402c'; sc.onload = () => { P.nodes.forEach((n) => { if (n.type === 'label') paint(n.id); }); }; document.head.appendChild(sc); }
  const kids = (id) => P.nodes.filter((n) => n.parent === id && !MOD[n.type]);
  function buildTree(n, parentEl) { build(n, parentEl); paint(n.id); kids(n.id).forEach((k) => buildTree(k, els[n.id] || parentEl)); }
  // ---------- running scripts ----------
  P.nodes.forEach((n) => (n.script || []).forEach((st) => { if (st.blocks && st.blocks[0]) stacks.push({ owner: n.id, blocks: st.blocks }); }));
  const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const listOf = (name) => { if (!Array.isArray(vars[name])) vars[name] = []; return vars[name]; };
  // Sensing: keys and the mouse (a running app only; the editor's design view does not listen)
  const keys = {}, mouse = { x: 0, y: 0, down: false };
  const normKey = (k) => { k = String(k).trim().toLowerCase(); return k === 'space' || k === 'spacebar' ? ' ' : k === 'up' ? 'arrowup' : k === 'down' ? 'arrowdown' : k === 'left' ? 'arrowleft' : k === 'right' ? 'arrowright' : k === 'esc' ? 'escape' : k; };
  const unhook = [];
  function hook(target, name, fn, o) { target.addEventListener(name, fn, o); unhook.push(() => target.removeEventListener(name, fn, o)); }
  function ev(x, ctx) {
    if (x == null) return '';
    if (x.t === 'lit' || x.lit !== undefined) return x.lit !== undefined ? x.lit : x.v;
    switch (x.t) {
      case 'get': return (state[idOf(x.node, ctx.owner)] || {})[x.prop];
      case 'var': return vars[x.name];
      case 'sig': return ctx.sig;
      case 'math': { const a = num(ev(x.a, ctx)), b = num(ev(x.b, ctx)); return x.op === '+' ? a + b : x.op === '-' ? a - b : x.op === '*' ? a * b : x.op === '/' ? (b ? a / b : 0) : x.op === '%' ? (b ? a % b : 0) : Math.pow(a, b); }
      case 'join': return txt(ev(x.a, ctx)) + txt(ev(x.b, ctx));
      case 'rand': { const a = num(ev(x.a, ctx)), b = num(ev(x.b, ctx)), lo = Math.min(a, b), hi = Math.max(a, b); return Math.floor(lo + Math.random() * (hi - lo + 1)); }
      case 'round': return Math.round(num(ev(x.a, ctx)));
      case 'cmp': { const a = ev(x.a, ctx), b = ev(x.b, ctx); const bl = (v) => typeof v === 'boolean' || (typeof v === 'string' && /^(true|false)$/i.test(v.trim())); const eq = bl(a) || bl(b) ? bool(a) === bool(b) : txt(a) === txt(b) || (isFinite(parseFloat(a)) && isFinite(parseFloat(b)) && num(a) === num(b)); return x.op === '=' ? eq : x.op === '<' ? num(a) < num(b) : x.op === '>' ? num(a) > num(b) : x.op === '<=' ? num(a) <= num(b) : x.op === '>=' ? num(a) >= num(b) : !eq; }
      case 'logic': return x.op === 'and' ? bool(ev(x.a, ctx)) && bool(ev(x.b, ctx)) : bool(ev(x.a, ctx)) || bool(ev(x.b, ctx));
      case 'not': return !bool(ev(x.a, ctx));
      case 'tonum': return num(ev(x.a, ctx));
      case 'totext': return txt(ev(x.a, ctx));
      case 'contains': return txt(ev(x.a, ctx)).toLowerCase().includes(txt(ev(x.b, ctx)).toLowerCase());
      // Offset Values
      case 'ofs': return mkOfs(num(ev(x.a, ctx)) / 100, num(ev(x.b, ctx)));
      case 'px': return mkOfs(0, num(ev(x.a, ctx)));
      case 'pct': return mkOfs(num(ev(x.a, ctx)) / 100, 0);
      case 'ofsget': { const v = ev(x.a, ctx); return x.part === 'scale' ? (isOfs(v) ? Math.round(v.s * 10000) / 100 : 0) : isOfs(v) ? v.o : num(v); }
      // Sensing
      case 'keyp': return !!keys[normKey(txt(ev(x.a, ctx)))];
      case 'mdown': return mouse.down;
      case 'mousex': return Math.round(mouse.x);
      case 'mousey': return Math.round(mouse.y);
      case 'isvis': { const id = idOf(x.node, ctx.owner), e = els[id]; return (state[id] || {}).visible !== false && !!e && e.offsetParent !== null; }
      case 'dist': { const a = els[idOf(x.node, ctx.owner)], b = els[idOf(x.node2, ctx.owner)]; if (!a || !b) return 0; const p = a.getBoundingClientRect(), q = b.getBoundingClientRect(); return Math.round(Math.hypot(p.left + p.width / 2 - q.left - q.width / 2, p.top + p.height / 2 - q.top - q.height / 2)); }
      case 'touch': { const a = els[idOf(x.node, ctx.owner)], b = els[idOf(x.node2, ctx.owner)]; if (!a || !b || a === b) return false; const p = a.getBoundingClientRect(), q = b.getBoundingClientRect(); return p.left < q.right && p.right > q.left && p.top < q.bottom && p.bottom > q.top; }
      case 'scrw': return Math.round(root.clientWidth);
      case 'scrh': return Math.round(root.clientHeight);
      // Lists (a list lives in a variable)
      case 'lget': { const l = vars[x.name]; return Array.isArray(l) ? (l[Math.floor(num(ev(x.i, ctx))) - 1] == null ? '' : l[Math.floor(num(ev(x.i, ctx))) - 1]) : ''; }
      case 'llen': return Array.isArray(vars[x.name]) ? vars[x.name].length : 0;
      case 'lhas': { const l = vars[x.name], v = ev(x.v, ctx); return Array.isArray(l) && l.some((i) => txt(i) === txt(v)); }
      case 'len': return txt(ev(x.a, ctx)).length;
      // Suave (the Radii Office language) running inside the app
      case 'suaveval': return suaveEval(txt(x.code));
      case 'suavecall': { const fn = String(x.fn || '').trim(); if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(fn)) return ''; let a = ev(x.a, ctx); if (typeof a === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(a)) a = parseFloat(a); return suaveEval(fn + '(' + (typeof a === 'number' ? (isFinite(a) ? String(a) : '0') : typeof a === 'boolean' ? String(a) : JSON.stringify(txt(a))) + ')'); }
    }
    return '';
  }
  // position / size take two Offset Values (or plain numbers, which count as pixels): x and y, or width and height
  function setGeo(id, prop, a, b) { const p = state[id]; if (!p) return; const x = asOfs(a), y = asOfs(b); if (prop === 'position') p.pos = { xs: x.xs, xo: x.xo, ys: y.xs, yo: y.xo }; else p.dim = { xs: x.xs, xo: x.xo, ys: y.xs, yo: y.xo }; paint(id); }
  function setProp(id, prop, v) { const p = state[id]; if (!p) return; p[prop] = v; paint(id); if (prop === 'running' && NODES[id].type === 'timer') timerSet(id); }
  function timerSet(id) { clearInterval(timers[id]); delete timers[id]; const p = state[id]; if (p.running) timers[id] = setInterval(() => { if (!alive) return; emit(id, 'tick'); if (p.repeat === false) { p.running = false; timerSet(id); } }, Math.max(20, num(p.interval) || 1000)); }
  function beep(f) { try { const A = window.AudioContext || window.webkitAudioContext, a = new A(), o = a.createOscillator(), g = a.createGain(); o.frequency.value = num(f) || 440; g.gain.value = 0.08; o.connect(g); g.connect(a.destination); o.start(); setTimeout(() => { o.stop(); a.close(); }, 180); } catch (e) {} }
  async function run(blocks, ctx) {
    for (const b of blocks) {
      if (!alive || ctx.halt) return;
      switch (b.t) {
        case 'set': { const id = idOf(b.node, ctx.owner); if (b.prop === 'position' || b.prop === 'size') setGeo(id, b.prop, ev(b.v, ctx), ev(b.v2, ctx)); else setProp(id, b.prop, ev(b.v, ctx)); break; }
        case 'change': { const id = idOf(b.node, ctx.owner); setProp(id, b.prop, num((state[id] || {})[b.prop]) + num(ev(b.v, ctx))); break; }
        case 'show': setProp(idOf(b.node, ctx.owner), 'visible', b.on !== false); break;
        case 'call': { const id = idOf(b.node, ctx.owner), n = NODES[id]; if (!n) break; if (b.method === 'start') setProp(id, 'running', true); else if (b.method === 'stop') setProp(id, 'running', false); else if (b.method === 'clear') setProp(id, 'value', ''); else if (b.method === 'focus' && els[id]) els[id].focus(); else if (b.method === 'click') emit(id, 'clicked'); break; }
        case 'emit': emitSignal(txt(b.name), ev(b.v, ctx)); break;
        case 'setvar': vars[b.name] = ev(b.v, ctx); varChanged(); break;
        case 'chgvar': vars[b.name] = num(vars[b.name]) + num(ev(b.v, ctx)); varChanged(); break;
        case 'wait': await sleep(Math.max(0, num(ev(b.v, ctx))) * 1000); break;
        case 'repeat': { const n = Math.min(10000, Math.max(0, Math.floor(num(ev(b.v, ctx))))); for (let i = 0; i < n && alive && !ctx.halt; i++) { await run(b.body || [], ctx); await sleep(0); } break; }
        case 'forever': while (alive && !ctx.halt) { await run(b.body || [], ctx); await sleep(16); } break;
        case 'if': if (bool(ev(b.cond, ctx))) await run(b.body || [], ctx); else await run(b.els || [], ctx); break;
        case 'say': { const m = txt(ev(b.v, ctx)); if (opt.say) opt.say(m); else alert(m); break; }
        case 'beep': beep(ev(b.v, ctx)); break;
        case 'suavecode': { const r = suaveEval(txt(b.code), true); if (r && typeof r.then === 'function') await r; break; }
        case 'until': while (alive && !ctx.halt && !bool(ev(b.cond, ctx))) { await run(b.body || [], ctx); await sleep(16); } break;
        case 'waituntil': while (alive && !ctx.halt && !bool(ev(b.cond, ctx))) await sleep(30); break;
        case 'stopall': alive = false; unhook.forEach((f) => f()); Object.keys(timers).forEach((k) => clearInterval(timers[k])); if (opt.stopped) opt.stopped(); return;
        case 'stop': ctx.halt = true; return;
        case 'newlist': vars[b.name] = []; varChanged(); break;
        case 'ladd': listOf(b.name).push(ev(b.v, ctx)); varChanged(); break;
        case 'ldel': { const l = listOf(b.name), i = Math.floor(num(ev(b.i, ctx))) - 1; if (i >= 0 && i < l.length) l.splice(i, 1); varChanged(); break; }
        case 'lset': { const l = listOf(b.name), i = Math.floor(num(ev(b.i, ctx))) - 1; if (i >= 0 && i < l.length) l[i] = ev(b.v, ctx); varChanged(); break; }
      }
    }
  }
  function fire(pred, sig) { stacks.forEach((st) => { const h = st.blocks[0]; if (pred(h, st)) run(st.blocks.slice(1), { owner: st.owner, sig: sig }).catch((e) => opt.error && opt.error(e)); }); }
  function emit(id, event, val) { if (opt.design) return; fire((h, st) => h.t === 'when' && idOf(h.node, st.owner) === id && h.event === event, val); }
  function emitSignal(name, val) { fire((h) => h.t === 'recv' && txt(h.name) === name, val); }
  // variable watchers (the little boxes on the stage)
  const watchEl = {};
  function watchers() { Object.keys(P.watch || {}).forEach((k) => { if (!P.watch[k]) return; if (!watchEl[k]) { const w = mk('div', 'rt-watch'); w.style.top = 6 + Object.keys(watchEl).length * 30 + 'px'; root.appendChild(w); watchEl[k] = w; } watchEl[k].textContent = k + ': ' + txt(vars[k]); }); }
  const varChanged = () => { watchers(); if (opt.onVar) opt.onVar(vars); };
  // ---------- Suave inside the app: SuaveScript nodes run at the start, and the Suave blocks run or ask for a value. Suave code can use node_get, node_set, app_emit, app_say, var_get and var_set. ----------
  const usesSuave = !opt.design && P.nodes.some((n) => n.type === 'suave' || JSON.stringify(n.script || []).indexOf('"t":"suave') >= 0);
  let SV = null;
  const PRELUDE = 'use std.js\nlet _o = js.global("OmiApp")\nfn node_get(name, prop) { js.call(_o, "get", name, prop) }\nfn node_set(name, prop, value) { js.call(_o, "set", name, prop, value); none }\nfn app_emit(name, value = none) { js.call(_o, "emit", name, value); none }\nfn app_say(text) { js.call(_o, "say", "{text}"); none }\nfn var_get(name) { js.call(_o, "getvar", name) }\nfn var_set(name, value) { js.call(_o, "setvar", name, value); none }\n';
  function loadSuave() {
    if (window.Suave && window.Suave.Suave) return Promise.resolve(window.Suave);
    if (window.__omiSuave) return window.__omiSuave;
    return (window.__omiSuave = new Promise((ok, no) => { const s = document.createElement('script'); s.src = opt.suaveUrl || window.OMI_SUAVE_URL || 'https://radii-office.com/omicron/apps/suave.js'; s.onload = () => (window.Suave ? ok(window.Suave) : no(new Error('Suave did not start'))); s.onerror = () => no(new Error('Suave could not be loaded. Check your connection.')); document.head.appendChild(s); }));
  }
  const idByName = (k) => { const n = P.nodes.find((x) => x.id === k) || P.nodes.find((x) => x.name === k); return n ? n.id : null; };
  function startSuave() {
    return loadSuave().then((api) => {
      const S = new api.Suave(); SV = { api: api, S: S };
      window.OmiApp = {
        get: (n, p) => { const id = idByName(n); return id ? ((state[id] || {})[p] == null ? '' : state[id][p]) : ''; },
        set: (n, p, v) => { const id = idByName(n); if (!id) throw new Error('There is no node called ' + n); setProp(id, p, v); return null; },
        emit: (name, v) => { emitSignal(String(name), v); return null; }, say: (t) => { if (opt.say) opt.say(String(t)); else alert(String(t)); return null; },
        getvar: (n) => (vars[n] == null ? '' : vars[n]), setvar: (n, v) => { vars[n] = v; varChanged(); return null; }
      };
      let chain = Promise.resolve(S.run(PRELUDE, 'omicron-prelude'));
      P.nodes.filter((n) => n.type === 'suave').forEach((n) => { chain = chain.then(() => S.run(String((state[n.id] || {}).code || ''), n.name || 'SuaveScript')); });
      return chain;
    });
  }
  function suaveEval(src, wantPromise) {
    if (!SV) return '';
    try { const r = SV.S.run(src, '<block>'); if (r && typeof r.then === 'function') return wantPromise ? r : ''; if (r == null) return ''; return typeof r === 'number' || typeof r === 'string' || typeof r === 'boolean' ? r : SV.api.rt.show(r); }
    catch (e) { if (opt.error) opt.error(new Error(SV.api.formatError ? SV.api.formatError(e, src, false) : String(e && e.message || e))); return ''; }
  }
  // ---------- go ----------
  root.textContent = '';
  if (ROOT) { buildTree(ROOT, root); needKd(); watchers(); }
  if (!opt.design) {
    const rel = (e) => { const r = root.getBoundingClientRect(); mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top; };
    hook(document, 'keydown', (e) => { const k = e.key.toLowerCase(); if (!keys[k]) { keys[k] = true; fire((h) => h.t === 'whenkey' && normKey(txt(h.key)) === k, k); } });
    hook(document, 'keyup', (e) => { keys[e.key.toLowerCase()] = false; });
    hook(document, 'pointermove', rel); hook(document, 'pointerdown', (e) => { rel(e); mouse.down = true; }); hook(document, 'pointerup', () => { mouse.down = false; });
    let sw = root.clientWidth, sh = root.clientHeight; const sized = () => { if (root.clientWidth !== sw || root.clientHeight !== sh) { sw = root.clientWidth; sh = root.clientHeight; fire((h) => h.t === 'whenscreen'); } };
    hook(window, 'resize', sized); if (window.ResizeObserver) { const ro = new ResizeObserver(sized); ro.observe(root); unhook.push(() => ro.disconnect()); }
  }
  const begin = () => { if (!alive) return; P.nodes.filter((n) => n.type === 'timer').forEach((n) => { if (state[n.id].running) timerSet(n.id); }); fire((h) => h.t === 'start'); };
  if (!opt.design) { if (usesSuave) startSuave().then(begin, (e) => { if (opt.error) opt.error(e); else console.error(e); begin(); }); else begin(); }
  const runStack = (owner, blocks) => { const bl = blocks[0] && ['start', 'when', 'recv'].includes(blocks[0].t) ? blocks.slice(1) : blocks; run(bl, { owner: owner, sig: null }).catch((e) => opt.error && opt.error(e)); };
  return { runStack: runStack, stop: () => { alive = false; if (window.OmiApp && SV) delete window.OmiApp; unhook.forEach((f) => f()); Object.keys(timers).forEach((k) => clearInterval(timers[k])); }, vars: () => vars, state: () => state, els: els };
}
if (typeof window !== 'undefined') window.OmiRT = RT;
