// Recall Keydown (Ctrl+J): a search box for every Keydown style and its syntax. Type a bit of syntax (#R#, ++, @neon...) or a name (rim chip, wavy,
// jelly) and the matching styles show up drawn as they will look. Enter (or a click) puts the style into the message box, Copy keeps just the syntax.
(() => {
  'use strict';
  const RECENT = 'phosphor_recall_recent_v1';
  const GROUPS = ['All', 'Core syntax', 'Styles', 'Chips', 'Aero chips', 'Rim chips', 'Gel styles', 'Mark chips', 'Highlights', 'Wobble and jelly', 'Dark chips', 'Effects', 'Style packs', 'Poolside', 'Unique', 'Tags'];
  // the category tabs look at the style's category name; the others look at where the entry comes from
  const CATS = { 'Chips': /chip/i, 'Aero chips': /aero/i, 'Rim chips': /^rim/i, 'Gel styles': /^gel|\bgel\b/i, 'Mark chips': /mark/i, 'Highlights': /highlight|marker|select|underline|strike|^gel box|bracket|accent|halo|spotlight/i, 'Wobble and jelly': /wobble|jelly/i, 'Dark chips': /^dark|^midnight/i, 'Effects': /effect|neon|glow/i, 'Style packs': /pack/i };
  const PAGE = 30;
  let index = null, loadingData = null, open = null;
  const lower = (s) => String(s).toLowerCase();
  const el = (tag, props, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v !== false && v != null) e.setAttribute(k, v);
    }
    kids.flat().forEach((c) => c != null && e.append(c));
    return e;
  };
  function loadData() {
    if (window.PHRECALL) return Promise.resolve(window.PHRECALL);
    if (loadingData) return loadingData;
    loadingData = new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = '/recall-data.js?v=2';
      s.onload = () => (window.PHRECALL ? ok(window.PHRECALL) : no(new Error('no data')));
      s.onerror = () => { loadingData = null; no(new Error('Could not load the style list!')); };
      document.head.append(s);
    });
    return loadingData;
  }
  function build(d) {
    if (index) return index;
    const out = [];
    const add = (src, name, cat, syn, extra) => out.push(Object.assign({ src, name, cat, syn, hay: lower(name + ' ' + cat + ' ' + syn) }, extra));
    d.st.forEach(([n, c, o, cl]) => add('Styles', n, d.cats[c], o + 'text' + cl, { open: o, close: cl }));
    d.sy.forEach(([n, syn, sample, ph]) => add('Core syntax', n, 'Core syntax', syn, { sample, ph }));
    if (!d.sy.some((x) => x[1] === '- [ ] text')) { add('Core syntax', 'Checkbox (to do)', 'Core syntax', '- [ ] text', { sample: '- [ ] Buy milk' }); add('Core syntax', 'Checkbox (done)', 'Core syntax', '- [x] text', { sample: '- [x] Buy milk' }); }
    d.ps.forEach(([n, c, syn]) => add('Poolside', n, d.cats[c], syn, {}));
    d.us.forEach(([n, c, syn]) => add('Unique', n, d.cats[c], syn, {}));
    d.dc.forEach(([n, c, syn, o, cl, ph, sample]) => add('Tags', n, d.cats[c], syn, { open: o, close: cl, ph, sample }));
    index = out;
    return out;
  }
  const score = (e, q, ql, tokens) => {
    const syn = lower(e.syn), name = lower(e.name);
    let s = 0;
    if (e.open && e.open.startsWith(q)) s = 100 - Math.min(40, Math.abs(e.open.length - q.length) * 3);
    else if (e.syn.startsWith(q)) s = 95;
    else if (syn.startsWith(ql)) s = 85;
    if (name === ql) s = Math.max(s, 98);
    else if (name.startsWith(ql)) s = Math.max(s, 80);
    if (!s && tokens.every((t) => e.hay.indexOf(t) >= 0)) s = 40 + (name.indexOf(tokens[0]) === 0 ? 20 : 0) - (e.src === 'Poolside' || e.src === 'Unique' ? 5 : 0);
    return s;
  };
  const recent = () => { try { const a = JSON.parse(localStorage.getItem(RECENT) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } };
  const remember = (syn) => { try { localStorage.setItem(RECENT, JSON.stringify([syn].concat(recent().filter((x) => x !== syn)).slice(0, 12))); } catch (e) {} };
  // what goes around the placeholder word: { pre, inner, post }; inner is null when the entry has no placeholder
  function parts(e, chosen) {
    if (e.ph && e.syn.indexOf(e.ph) >= 0) { const q = e.syn.indexOf(e.ph); return { pre: e.syn.slice(0, q), inner: chosen || e.ph, post: e.syn.slice(q + e.ph.length) }; }
    if (e.open != null && e.close != null) return { pre: e.open, inner: chosen || 'Text', post: e.close };
    const i = e.syn.indexOf('Text') >= 0 ? e.syn.indexOf('Text') : e.syn.indexOf('text');
    return i >= 0 ? { pre: e.syn.slice(0, i), inner: chosen || e.syn.substr(i, 4), post: e.syn.slice(i + 4) } : { pre: e.syn, inner: null, post: '' };
  }
  function insert(e, target) {
    const ta = target && target.isConnected ? target : document.getElementById('cin');
    if (!ta) return false;
    const start = ta.selectionStart, end = ta.selectionEnd;
    const p = parts(e, ta.value.slice(start, end));
    const text = p.pre + (p.inner || '') + p.post;
    ta.focus();
    ta.setSelectionRange(start, end);
    let ok = false;
    try { ok = document.execCommand('insertText', false, text); } catch (x) { ok = false; }
    if (!ok) { ta.setRangeText(text, start, end, 'end'); ta.dispatchEvent(new Event('input', { bubbles: true })); }
    const a = start + p.pre.length;
    if (p.inner) ta.setSelectionRange(a, a + p.inner.length); else ta.setSelectionRange(start + text.length, start + text.length);
    return true;
  }
  const sampleOf = (e) => (e.sample != null ? e.sample : e.open != null && e.close != null ? e.open + 'Sample' + e.close : e.syn.replace(/Text|text/, 'Sample'));
  async function preview(box, e) {
    try {
      if (!window.KdLite) throw new Error('no engine');
      const out = await window.KdLite.render(sampleOf(e));
      if (!box.isConnected) return;
      box.textContent = '';
      box.append(out);
    } catch (x) { box.textContent = sampleOf(e); }
  }

  async function openRecall() {
    if (open) { open.input.focus(); open.input.select(); return; }
    const active = document.activeElement;
    const target = active && active.matches && active.matches('textarea, input[type=text]') ? active : document.getElementById('cin');
    const input = el('input', { type: 'text', placeholder: 'Search a style or its syntax: #R#, ++, @neon, wavy, jelly...', 'aria-label': 'Search Keydown styles', spellcheck: 'false', autocomplete: 'off' });
    const list = el('div', { class: 'rcl-list' }, el('div', { class: 'rcl-empty', text: 'Loading styles...' }));
    const tabs = el('div', { class: 'rcl-tabs' });
    const box = el('div', { class: 'rcl-box', role: 'dialog', 'aria-label': 'Recall Keydown' },
      el('div', { class: 'rcl-top' }, input, el('span', { class: 'rcl-esc', text: 'Esc' })), tabs, list,
      el('div', { class: 'rcl-foot', text: 'Enter adds it to your message, ↑ ↓ to move, Esc to close' }));
    const bg = el('div', { class: 'rcl modal-bg' }, box);
    document.body.append(bg);
    let group = 'All', shown = PAGE, sel = 0, results = [];
    const close = () => { bg.remove(); document.removeEventListener('keydown', onKey, true); open = null; if (target && target.isConnected) target.focus(); };
    open = { input };
    const pick = (e, copyOnly) => {
      remember(e.syn);
      if (copyOnly) { navigator.clipboard.writeText(e.syn).then(() => window.PH && window.PH.toast ? 0 : 0).catch(() => {}); const b = bg.querySelector('.rcl-item.sel .rcl-copy'); if (b) b.textContent = 'Copied!'; return; }
      close();
      insert(e, target);
    };
    function draw() {
      const all = index || [];
      const q = input.value.trim(), ql = lower(q), tokens = ql.split(/\s+/).filter(Boolean);
      const inGroup = (e) => group === 'All' || (CATS[group] ? CATS[group].test(e.cat || '') : e.src === group);
      if (!q) {
        const rec = recent();
        const byRec = rec.map((s) => all.find((e) => e.syn === s)).filter(Boolean).filter(inGroup);
        const core = all.filter((e) => e.src === 'Core syntax' && inGroup(e) && !byRec.includes(e));
        results = group === 'All' || group === 'Core syntax' ? byRec.concat(core) : all.filter(inGroup).slice(0, 400);
      } else {
        results = all.filter(inGroup).map((e) => [e, score(e, q, ql, tokens)]).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]).map((x) => x[0]);
      }
      if (sel >= results.length) sel = 0;
      list.textContent = '';
      if (!results.length) { list.append(el('div', { class: 'rcl-empty', text: q ? 'Nothing matches that. Try a color or a style name!' : 'Nothing here yet!' })); return; }
      if (!q) list.append(el('div', { class: 'rcl-head', text: group === 'All' && recent().length ? 'Recent and core syntax' : 'Core syntax' }));
      results.slice(0, shown).forEach((e, i) => {
        const pv = el('div', { class: 'rcl-prev' });
        const row = el('div', { class: 'rcl-item' + (i === sel ? ' sel' : ''), onclick: () => pick(e) },
          pv,
          el('div', { class: 'rcl-info' }, el('div', { class: 'rcl-name', text: e.name }), el('div', { class: 'rcl-cat', text: e.cat }), el('code', { class: 'rcl-syn', text: e.syn })),
          el('div', { class: 'rcl-acts' },
            el('button', { class: 'btn sm primary rcl-add', type: 'button', text: 'Add', onclick: (ev) => { ev.stopPropagation(); pick(e); } }),
            el('button', { class: 'btn sm rcl-copy', type: 'button', text: 'Copy', onclick: (ev) => { ev.stopPropagation(); sel = i; navigator.clipboard.writeText(e.syn).catch(() => {}); remember(e.syn); ev.currentTarget.textContent = 'Copied!'; } })));
        list.append(row);
        preview(pv, e);
      });
      if (results.length > shown) list.append(el('div', { class: 'rcl-more' }, el('button', { class: 'btn sm', type: 'button', text: 'Show ' + Math.min(PAGE, results.length - shown) + ' more (' + (results.length - shown) + ' left)', onclick: () => { shown += PAGE; draw(); } })));
    }
    function drawTabs() {
      tabs.textContent = '';
      GROUPS.forEach((g) => tabs.append(el('button', { class: 'rcl-tab' + (g === group ? ' on' : ''), type: 'button', text: g, onclick: () => { group = g; shown = PAGE; sel = 0; drawTabs(); draw(); input.focus(); } })));
    }
    function move(d) {
      const rows = [...list.querySelectorAll('.rcl-item')];
      if (!rows.length) return;
      sel = Math.max(0, Math.min(rows.length - 1, sel + d));
      rows.forEach((r, i) => r.classList.toggle('sel', i === sel));
      rows[sel].scrollIntoView({ block: 'nearest' });
    }
    function onKey(ev) {
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); }
      else if (ev.key === 'ArrowDown') { ev.preventDefault(); move(1); }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); move(-1); }
      else if (ev.key === 'Enter' && ev.target === input) { ev.preventDefault(); const e = results[sel]; if (e) pick(e); }
    }
    document.addEventListener('keydown', onKey, true);
    bg.addEventListener('mousedown', (ev) => { if (ev.target === bg) close(); });
    input.addEventListener('input', () => { shown = PAGE; sel = 0; draw(); });
    drawTabs();
    input.focus();
    try { build(await loadData()); } catch (e) { list.textContent = ''; list.append(el('div', { class: 'rcl-empty', text: e.message })); return; }
    if (open) draw();
  }

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && lower(e.key) === 'j') {
      if (!window.PH || !window.PH.S || !window.PH.S.me) return;   // only once you are signed in
      e.preventDefault();
      openRecall();
    }
  }, true);
  window.PHRC = { open: openRecall };
})();
