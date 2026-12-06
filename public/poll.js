// Polls, in the look of the media players: a dark rounded card with the question, a 3 dots button that opens the Summary page, and three kinds of poll:
//   choice (the usual poll), yesno (thumbs up or down, then two bars that scale with the percentages) and stars (rate from 1 to 5 or more, then the average).
// window.PHPoll.card(message, redraw) draws a poll; the Summary page shows the result at the top (it stays put) and a scrollable grid of everybody who voted.
(() => {
  'use strict';
  const A = () => window.PHA;
  const svg = (d, extra) => '<svg viewBox="0 0 24 24" aria-hidden="true"' + (extra || '') + '><path fill="currentColor" d="' + d + '"/></svg>';
  const UP = svg('M2 10h4v11H2zM8 21V10l4-7c1.3 0 2.200 1 2 2.300L13.400 9H20a2 2 0 0 1 2 2.300l-1.400 8A2 2 0 0 1 18.600 21z');
  const DOWN = svg('M2 14h4V3H2zM8 3v11l4 7c1.300 0 2.200-1 2-2.300L13.400 15H20a2 2 0 0 0 2-2.300l-1.400-8A2 2 0 0 0 18.600 3z');
  const STAR = svg('M12 2.500l2.900 6 6.600.9-4.800 4.600 1.200 6.500L12 17.400 6.100 20.500l1.200-6.500L2.500 9.400l6.600-.9z');
  const DOTS = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5.500" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="18.500" cy="12" r="2" fill="currentColor"/></svg>';
  const CLOSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2.600" stroke-linecap="round"/></svg>';
  const BACK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const pct = (n, t) => (t ? Math.round((n / t) * 100) : 0);
  const html = (tag, cls, inner) => { const e = document.createElement(tag); if (cls) e.className = cls; if (inner != null) e.innerHTML = inner; return e; };
  const txt = (tag, cls, t) => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = t; return e; };

  // a row of stars; value can be a fraction (4.3 fills four stars and a bit of the fifth)
  function stars(n, value, pick) {
    const row = html('span', 'pl-stars' + (pick ? ' pick' : ''));
    row.style.setProperty('--ss', Math.max(22, Math.min(44, Math.floor((330 - 6 * (n - 1)) / n))) + 'px');
    for (let i = 1; i <= n; i++) {
      const f = Math.max(0, Math.min(1, value - (i - 1)));
      const s = html('i', 'pl-star', '<b>' + STAR + '</b><u style="clip-path:inset(0 ' + (1 - f) * 100 + '% 0 0)">' + STAR + '</u>');
      if (pick) { s.addEventListener('mouseenter', () => paint(i)); s.addEventListener('click', () => pick(i)); }
      row.append(s);
    }
    function paint(v) { [...row.children].forEach((c, k) => { c.lastChild.style.clipPath = 'inset(0 ' + (k < v ? 0 : 100) + '% 0 0)'; }); }
    if (pick) { row.addEventListener('mouseleave', () => paint(pick.cur || 0)); row.paint = paint; }
    return row;
  }
  // yes or no: two bars that share the width by the percentages
  function yesNoBars(p) {
    const y = p.options[0] ? p.options[0].count : 0, n = p.options[1] ? p.options[1].count : 0, t = y + n;
    const py = pct(y, t), pn = t ? 100 - py : 0;
    const w = html('div', 'pl-bars');
    const a = txt('div', 'pl-bar yes', py + '%'), b = txt('div', 'pl-bar no', pn + '%');
    a.style.flexGrow = String(Math.max(py, 14)); b.style.flexGrow = String(Math.max(pn, 14));
    if (!t) { a.style.flexGrow = b.style.flexGrow = '1'; a.textContent = '0%'; b.textContent = '0%'; }
    a.title = y + ' said yes'; b.title = n + ' said no';
    w.append(a, b);
    return w;
  }
  function average(p) {
    const w = html('div', 'pl-avg'), v = p.avg || 0;
    w.append(txt('div', 'pl-avg-n', p.total ? (Math.round(v * 10) / 10).toFixed(1) : '-'), stars(p.stars, v), txt('div', 'pl-avg-s', p.total + (p.total === 1 ? ' rating' : ' ratings')));
    return w;
  }
  function winners(p) {
    const w = html('div', 'pl-win');
    const ranked = p.options.filter((o) => o.count > 0).sort((x, y) => y.count - x.count || x.idx - y.idx).slice(0, 3);
    if (!ranked.length) { w.append(txt('div', 'pl-none', 'No votes yet!')); return w; }
    w.append(txt('div', 'pl-win-h', ranked.length === 1 ? 'Top answer' : 'Top ' + ranked.length));
    ranked.forEach((o, i) => { const r = html('div', 'pl-win-i'); r.append(html('i', 'pl-win-bar', ''), txt('span', 'pl-win-rank', String(i + 1)), txt('span', 'pl-win-l', o.label), txt('span', 'pl-win-n', o.count + ' \u00B7 ' + pct(o.count, p.total) + '%')); r.firstChild.style.width = pct(o.count, p.total) + '%'; w.append(r); });
    return w;
  }
  const voted = (p) => (p.kind === 'stars' ? !!p.mine : p.options.some((o) => o.me));
  const cvoted = (p) => p.options.some((o) => o.me);
  const ended = (p) => !!(p.ends && p.ends < Date.now());

  function card(m, redraw) {
    const { api, guard, dateStr } = A(), p = m.poll, kind = p.kind || 'choice', done = ended(p);
    const root = html('div', 'pl pl-k-' + kind);
    const top = html('div', 'pl-top');
    top.append(txt('h3', 'pl-q', p.question));
    const dots = html('button', 'pl-dots', DOTS); dots.type = 'button'; dots.title = 'Summary'; dots.setAttribute('aria-label', 'Open the summary'); dots.addEventListener('click', () => summary(m)); top.append(dots);
    root.append(top);
    const sub = kind === 'yesno' ? 'Yes or no' : kind === 'stars' ? 'Rate it from 1 to ' + p.stars : p.multi ? 'Select one or more' : 'Select one';
    root.append(txt('div', 'pl-sub', sub + (done ? ' · Poll ended' : p.ends ? ' · Ends ' + dateStr(p.ends) : '')));
    const body = html('div', 'pl-body'), foot = html('div', 'pl-foot');
    const send = (payload) => guard(() => api('PUT', '/api/polls/' + m.id + '/vote', payload).then((r) => { m.poll = r.message.poll; m._pl = {}; redraw(); }));
    const change = () => { const b = txt('button', 'pl-link', 'Change my vote'); b.type = 'button'; b.addEventListener('click', send({ clear: true })); return b; };
    const st = (m._pl = m._pl || {});
    if (kind === 'choice' && (cvoted(p) || done)) {
      for (const o of p.options) {
        const pc = pct(o.count, p.total), b = html('div', 'pl-opt res' + (o.me ? ' me' : ''));
        b.append(html('i', 'pl-fill', ''), txt('span', 'pl-ol', o.label), txt('span', 'pl-on', o.count + ' \u00B7 ' + pc + '%')); b.firstChild.style.width = pc + '%'; body.append(b);
      }
      foot.append(txt('span', 'pl-count', p.total + ' vote' + (p.total === 1 ? '' : 's')));
      if (!done) foot.append(change());
    } else if (kind === 'choice') {
      const sel = (st.sel = Array.isArray(st.sel) ? st.sel : []);
      let go;
      for (const o of p.options) {
        const b = html('button', 'pl-opt pick' + (sel.includes(o.idx) ? ' me' : '')); b.type = 'button';
        b.append(html('i', 'pl-tick', ''), txt('span', 'pl-ol', o.label));
        b.addEventListener('click', () => { const at = sel.indexOf(o.idx); if (p.multi) { if (at >= 0) sel.splice(at, 1); else sel.push(o.idx); } else { sel.length = 0; sel.push(o.idx); } [...body.children].forEach((c, i) => c.classList.toggle('me', sel.includes(p.options[i].idx))); go.disabled = !sel.length; });
        body.append(b);
      }
      foot.append(txt('span', 'pl-count', p.total + ' vote' + (p.total === 1 ? '' : 's')));
      go = txt('button', 'pl-submit', 'Submit'); go.type = 'button'; go.disabled = !sel.length;
      go.addEventListener('click', async () => { if (!sel.length) return; go.disabled = true; try { for (const i of sel.slice()) await api('PUT', '/api/polls/' + m.id + '/vote', { idx: i }).then((r) => { m.poll = r.message.poll; }); } catch (e) { go.disabled = false; return guard(() => { throw e; }); } m._pl = {}; redraw(); });
      foot.append(go);
    } else if (voted(p) || done) {
      body.classList.add('res');
      body.append(kind === 'yesno' ? yesNoBars(p) : average(p));
      foot.append(txt('span', 'pl-count', p.total + (kind === 'stars' ? (p.total === 1 ? ' rating' : ' ratings') : p.total === 1 ? ' vote' : ' votes') + (kind === 'stars' && p.mine ? ' · you gave ' + p.mine : '')));
      if (!done) foot.append(change());
    } else {
      body.classList.add('pick');
      let go;
      if (kind === 'yesno') {
        const mk = (idx, icon, cls, label) => { const b = html('button', 'pl-yn ' + cls + (st.sel === idx ? ' on' : ''), icon); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.addEventListener('click', () => { st.sel = idx; [...body.children].forEach((c) => c.classList.toggle('on', c === b)); go.disabled = false; }); return b; };
        body.append(mk(0, UP, 'up', 'Yes'), mk(1, DOWN, 'down', 'No'));
      } else {
        const pick = (v) => { st.sel = v; pick.cur = v; row.paint(v); go.disabled = false; };
        pick.cur = st.sel || 0;
        const row = stars(p.stars, st.sel || 0, pick); body.append(row);
      }
      go = txt('button', 'pl-submit', 'Submit'); go.type = 'button'; go.disabled = kind === 'stars' ? !st.sel : st.sel == null;
      go.addEventListener('click', () => { if (st.sel == null) return; send({ idx: kind === 'stars' ? st.sel : st.sel })(); });
      foot.append(go);
    }
    root.append(body, foot);
    return root;
  }

  // ---------- the Summary page ----------
  function summary(m) {
    const { h, api, avatar, nameOf } = A(), p = m.poll, kind = p.kind || 'choice';
    const back = html('div', 'pl-back'), sum = html('div', 'pl-sum'); back.append(sum);
    const close = () => { back.classList.add('out'); setTimeout(() => back.remove(), 160); document.removeEventListener('keydown', esc, true); };
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); if (view.detail) show(); else close(); } };
    document.addEventListener('keydown', esc, true);
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
    const head = html('div', 'pl-sum-h'); head.append(txt('h2', '', 'Summary'));
    const x = html('button', 'pl-x', CLOSE); x.type = 'button'; x.title = 'Close'; x.addEventListener('click', close); head.append(x);
    const topBox = html('div', 'pl-sum-top');
    topBox.append(txt('div', 'pl-sum-q', p.question), kind === 'yesno' ? yesNoBars(p) : kind === 'stars' ? average(p) : winners(p));
    const listBox = html('div', 'pl-sum-list'), view = {};
    sum.append(head, topBox, html('div', 'pl-sep'), listBox);
    let voters = null;
    const labelOf = (idx) => { const o = p.options.find((q) => q.idx === idx); return o ? o.label : String(idx); };
    function show() {
      view.detail = false; listBox.textContent = '';
      const h2 = html('div', 'pl-list-h'); h2.append(txt('b', '', 'Response List'), txt('span', 'pl-people', voters ? voters.length + (voters.length === 1 ? ' person' : ' people') : 'Loading...'));
      const grid = html('div', 'pl-grid'); listBox.append(h2, grid);
      if (!voters) return;
      if (!voters.length) grid.append(txt('div', 'pl-none wide', 'Nobody has voted yet!'));
      for (const v of voters) {
        const t = html('button', 'pl-vt'); t.type = 'button'; t.title = v.user.display; t.append(avatar(v.user, 'pl-av'), txt('span', 'pl-vn', v.user.display));
        t.addEventListener('click', () => detail(v)); grid.append(t);
      }
    }
    function detail(v) {
      view.detail = true; listBox.textContent = '';
      const bar = html('div', 'pl-det-h'); const bk = html('button', 'pl-back-b', BACK); bk.type = 'button'; bk.title = 'Back to the list'; bk.addEventListener('click', show);
      bar.append(bk, avatar(v.user, 'pl-av sm'), txt('b', '', v.user.display)); listBox.append(bar);
      const r = html('div', 'pl-resp');
      if (kind === 'yesno') { const yes = v.idx[0] === 0; r.append(html('div', 'pl-yn big ' + (yes ? 'up on' : 'down on'), yes ? UP : DOWN), txt('div', 'pl-resp-t', yes ? 'Yes' : 'No')); }
      else if (kind === 'stars') { r.append(stars(p.stars, v.idx[0] || 0), txt('div', 'pl-resp-t', (v.idx[0] || 0) + ' of ' + p.stars + ' stars')); }
      else { r.append(txt('div', 'pl-resp-s', 'Chose')); const g = html('div', 'pl-chips'); for (const i of v.idx) g.append(txt('div', 'pl-chip', labelOf(i))); r.append(g); }
      listBox.append(r);
    }
    show(); document.body.append(back);
    api('GET', '/api/polls/' + m.id + '/votes').then((r) => { voters = r.voters; if (!view.detail) show(); }).catch((e) => { listBox.textContent = ''; listBox.append(txt('div', 'pl-none', e.message || 'Could not load the votes!')); });
  }
  window.PHPoll = { card, summary };
})();
