// Profile badges: glossy Keydown-style chips next to names (Verified, Site Admin and more). The site admins give them out and take them back.
// window.PHBG: map of userId -> badge ids (from sign-in and live updates), chips(id) for next to a name, row(id) for a profile card, manage(user) for admins.
(() => {
  'use strict';
  // Each badge is just a symbol: its own shape is filled with the Reflection Shine look (a flat white shine over the top part, the plain color, a bright tint
  // rising from the bottom, and a dark outline of the color), like the Glossy role style. Poolside colors only: cyan, blue and orange.
  // The 193 badges (id, name, meaning, color, group and the drawn shapes) come from badge-set.js, made in the Phosphor-Badges project (Unlicense / CC0).
  // shapes: f = a filled shape, s = a stroked line shape, r = a thin Radiivam line icon, k = a mark cut into the symbol (dark)
  const SET = window.PHBG_SET || { order: [], groups: [], defs: {} };
  const defs = {};
  // the important badges (the Team group) keep their color; the rest are drawn gray and live in the "..." menu of a profile
  const GRAY = '#98a2b8';
  for (const k of SET.order) { const d = SET.defs[k]; defs[k] = { name: d.name, desc: d.desc, m: d.i ? d.m : GRAY, m0: d.m, g: d.g, imp: !!d.i, shapes: d.shapes }; }
  // the team badges always show first, in this order, then the rest as they are listed
  const FIRST = ['admin', 'staff', 'verified', 'developer', 'supporter', 'early'];
  const ORDER = FIRST.filter((k) => defs[k]).concat(SET.order.filter((k) => !FIRST.includes(k) && defs[k].imp), SET.order.filter((k) => !defs[k].imp));
  const NS = 'http://www.w3.org/2000/svg';
  // color helpers
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const hex = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  const mix = (a, b, t) => hex(rgb(a).map((v, i) => v * (1 - t) + rgb(b)[i] * t));   // t = how much of b
  let uid = 0;
  const svg = (d) => {
    const base = d.m, bk = mix(base, '#000000', 0.72), bx = mix(base, '#ffffff', 0.9);
    const shine = mix(base, '#ffffff', 0.6), glow = mix(base, bx, 0.88), id = 'bdg' + (++uid);
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    s.style.overflow = 'visible';
    const grad = document.createElementNS(NS, 'linearGradient');
    grad.id = id;
    grad.setAttribute('gradientUnits', 'userSpaceOnUse'); grad.setAttribute('x1', '0'); grad.setAttribute('y1', '2'); grad.setAttribute('x2', '0'); grad.setAttribute('y2', '22');
    [[0, shine], [0.45, shine], [0.455, base], [1, glow]].forEach(([o, c]) => { const st = document.createElementNS(NS, 'stop'); st.setAttribute('offset', String(o)); st.setAttribute('stop-color', c); grad.append(st); });
    const defsEl = document.createElementNS(NS, 'defs'); defsEl.append(grad); s.append(defsEl);
    const path = (dd, attrs) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', dd); for (const k in attrs) p.setAttribute(k, attrs[k]); s.append(p); };
    for (const [kind, dd] of d.shapes) {
      if (kind === 'f') path(dd, { fill: 'url(#' + id + ')', stroke: bk, 'stroke-width': '1.6', 'stroke-linejoin': 'round', 'paint-order': 'stroke fill' });
      else if (kind === 's') { path(dd, { fill: 'none', stroke: bk, 'stroke-width': '5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }); path(dd, { fill: 'none', stroke: 'url(#' + id + ')', 'stroke-width': '2.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }); }
      else if (kind === 'r') { path(dd, { fill: 'none', stroke: bk, 'stroke-width': '3.9', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }); path(dd, { fill: 'none', stroke: 'url(#' + id + ')', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }); }
      else if (kind === 'k') path(dd, { fill: 'none', stroke: bk, 'stroke-width': '2.2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
      else path(dd, { fill: mix(base, '#000000', 0.62), stroke: 'none' });
    }
    return s;
  };
  const B = { map: {}, defs };
  const list = (id) => ORDER.filter((k) => (B.map[id] || []).includes(k));
  B.list = list;

  // ---------- the tooltip that pops up instantly ----------
  let tip = null;
  const hideTip = () => { if (tip) { tip.remove(); tip = null; } };
  function showTip(el, key) {
    hideTip();
    const d = defs[key];
    tip = document.createElement('div');
    tip.className = 'bdg-tip';
    const icon = document.createElement('span');
    icon.className = 'bdg lg';
    icon.style.setProperty('--m', d.m);
    icon.append(svg(d));
    const text = document.createElement('div');
    const b = document.createElement('b'); b.textContent = d.name;
    const p = document.createElement('p'); p.textContent = d.desc;
    text.append(b, p);
    tip.append(icon, text);
    document.body.append(tip);
    const r = el.getBoundingClientRect();
    const w = tip.offsetWidth;
    tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
    const below = r.top < tip.offsetHeight + 16;
    tip.style.top = (below ? r.bottom + 8 : r.top - tip.offsetHeight - 8) + 'px';
    tip.classList.toggle('below', below);
  }

  // a rounded icon filled with the Reflection Shine look (a flat white shine over the top half, a bright glow rising from the bottom), see style.css
  function chip(key, large) {
    const d = defs[key];
    const el = document.createElement('span');
    el.className = 'bdg b-' + key + (large ? ' lg' : '');
    el.style.setProperty('--m', d.m);
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', d.name + ': ' + d.desc);
    el.append(svg(d));
    el.addEventListener('mouseenter', () => showTip(el, key));
    el.addEventListener('mouseleave', hideTip);
    el.addEventListener('click', (e) => { e.stopPropagation(); if (tip) hideTip(); else showTip(el, key); });
    return el;
  }
  // the little icons that sit beside a name
  B.chips = (id) => {
    const ks = list(id).filter((k) => defs[k].imp);
    if (!ks.length) return null;
    const w = document.createElement('span');
    w.className = 'bdgs';
    for (const k of ks) w.append(chip(k, false));
    return w;
  };
  // the popup menu with the less important (gray) badges of one person
  let more = null;
  const hideMore = () => { if (more) { document.removeEventListener('mousedown', more._out, true); document.removeEventListener('keydown', more._esc, true); more.remove(); more = null; } };
  function showMore(anchor, keys, who) {
    hideMore(); hideTip();
    const m = document.createElement('div');
    m.className = 'bdg-more'; more = m;
    const head = document.createElement('div'); head.className = 'bdg-more-h'; head.textContent = (who ? who + ' also has ' : 'Also ') + keys.length + ' more badge' + (keys.length === 1 ? '' : 's');
    m.append(head);
    for (const k of keys) {
      const d = defs[k], r = document.createElement('div'); r.className = 'bdg-more-i'; r.title = d.desc;
      const ic = document.createElement('span'); ic.className = 'bdg lg gray'; ic.style.setProperty('--m', d.m); ic.append(svg(d));
      const t = document.createElement('div'); const bn = document.createElement('b'); bn.textContent = d.name; const p = document.createElement('p'); p.textContent = d.desc; t.append(bn, p);
      r.append(ic, t); m.append(r);
    }
    document.body.append(m);
    const rc = anchor.getBoundingClientRect(), w = m.offsetWidth, hgt = m.offsetHeight;
    m.style.left = Math.max(8, Math.min(innerWidth - w - 8, rc.left)) + 'px';
    m.style.top = (rc.bottom + hgt + 12 > innerHeight ? Math.max(8, rc.top - hgt - 8) : rc.bottom + 8) + 'px';
    m._out = (e) => { if (!m.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) hideMore(); };
    m._esc = (e) => { if (e.key === 'Escape') hideMore(); };
    document.addEventListener('mousedown', m._out, true); document.addEventListener('keydown', m._esc, true);
  }
  // a row of full chips (icon and name) for a profile card: the important badges in color, and a "..." button for the gray ones
  B.row = (id, who) => {
    const ks = list(id);
    if (!ks.length) return null;
    const w = document.createElement('div');
    w.className = 'bdg-row';
    for (const k of ks.filter((x) => defs[x].imp)) w.append(chip(k, true));
    const rest = ks.filter((x) => !defs[x].imp);
    if (rest.length) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'bdg-dots'; b.title = rest.length + ' more badge' + (rest.length === 1 ? '' : 's');
      b.innerHTML = '<span></span><span></span><span></span><em>' + rest.length + '</em>';
      b.addEventListener('click', (e) => { e.stopPropagation(); if (more) hideMore(); else showMore(b, rest, who); });
      w.append(b);
    }
    return w;
  };

  // ---------- site admins: give and take badges ----------
  B.manage = (user, after) => {
    const { h, api, toast } = window.PHA;
    const auto = (user.admin === true);
    const search = h('input', { type: 'search', class: 'bdg-find', placeholder: 'Search ' + ORDER.length + ' badges...', autocomplete: 'off', spellcheck: 'false' });
    const count = h('span', { class: 'muted bdg-count' });
    const body = h('div', { class: 'bdg-groups' });
    const has = (k) => (B.map[user.id] || []).includes(k);
    const flip = async (k, opt) => {
      if (opt.classList.contains('busy') || (k === 'admin' && auto)) return;
      opt.classList.add('busy');
      try {
        const r = await api('POST', '/api/admin/users/' + user.id + '/badges', { badge: k, on: !has(k) });
        B.map[user.id] = r.badges;
        opt.classList.toggle('on', has(k));
        count.textContent = (B.map[user.id] || []).length + ' worn';
        if (after) after();
        window.PHA.render();
      } catch (e) { toast(e.message, true); }
      opt.classList.remove('busy');
    };
    const draw = () => {
      const t = search.value.trim().toLowerCase();
      body.textContent = '';
      for (const g of ['Worn'].concat(SET.groups)) {
        const keys = g === 'Worn' ? ORDER.filter(has) : ORDER.filter((k) => defs[k].g === g);
        const shown = keys.filter((k) => !t || (defs[k].name + ' ' + k + ' ' + defs[k].desc + ' ' + defs[k].g).toLowerCase().includes(t));
        if (!shown.length || (g === 'Worn' && t)) continue;
        const grid = h('div', { class: 'bdg-grid' });
        for (const k of shown) {
          const locked = k === 'admin' && auto;
          const opt = h('button', { type: 'button', class: 'bdg-opt' + (has(k) ? ' on' : '') + (locked ? ' lock' : ''), title: defs[k].desc + (locked ? ' (always on for the accounts in the admin list)' : ''), onclick: () => flip(k, opt) }, chip(k, true), h('span', { text: defs[k].name }));
          grid.append(opt);
        }
        body.append(h('div', { class: 'bdg-gh', text: g + ' (' + shown.length + ')' }), grid);
      }
      if (!body.children.length) body.append(h('p', { class: 'muted', text: 'No badge matches that!' }));
    };
    search.addEventListener('input', draw);
    count.textContent = (B.map[user.id] || []).length + ' worn';
    draw();
    window.PHS.modal('Badges for ' + (user.display || user.username), h('div', { class: 'bdg-manage' }, h('div', { class: 'bdg-top' }, search, count), body), null);
  };

  B.onEvent = (d) => {
    if (d.badges && d.badges.length) B.map[d.user_id] = d.badges; else delete B.map[d.user_id];
    if (window.PHA && window.PHA.render) window.PHA.render();
  };
  window.PHBG = B;
})();
