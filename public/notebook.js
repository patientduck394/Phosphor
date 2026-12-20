// Phosphor Message Notebook: little Keydown notes that belong to you, not to a channel. Open it from the notebook button in the top bar (it shows up in every top bar).
// The notes live on the server, so they follow you between devices and update live when you change one somewhere else.
(() => {
  'use strict';
  const A = window.PHA;
  const { h, api, toast, ico, ib } = A;
  const CID = Math.random().toString(36).slice(2, 12);   // tells the server which device changed a note, so it does not redraw under your own cursor
  const COLORS = ['', 'yellow', 'orange', 'pink', 'purple', 'blue', 'teal', 'green'];
  const N = { notes: [], loaded: false, open: false, editing: null, max: 120, limit: 20000, panel: null, list: null, count: null, timers: new Map(), reloadT: 0 };
  try { N.open = localStorage.getItem('ph_nb_open') === '1'; } catch (e) { /* private mode */ }
  const remember = () => { try { localStorage.setItem('ph_nb_open', N.open ? '1' : '0'); } catch (e) { /* private mode */ } };
  const byId = (id) => N.notes.find((n) => n.id === id);
  const sortNotes = () => N.notes.sort((a, b) => (b.pinned - a.pinned) || (b.updated - a.updated) || (b.id - a.id));

  // ---------- talking to the server ----------
  async function load() {
    try { const r = await api('GET', '/api/notebook'); N.notes = r.notes || []; N.max = r.max || N.max; N.limit = r.limit || N.limit; N.loaded = true; }
    catch (e) { N.loaded = true; }
    draw();
  }
  const push = (id, patch) => api('PATCH', '/api/notebook/' + id, Object.assign({ from: CID }, patch)).then((r) => { const n = byId(id); if (n && r.note) { if (patch.body === undefined) Object.assign(n, { pinned: r.note.pinned, color: r.note.color }); n.updated = r.note.updated; } }).catch((e) => toast(e.message || 'Could not save the note!'));
  function saveSoon(id, body) {
    const n = byId(id); if (!n) return; n.body = body; n.updated = Date.now();
    clearTimeout(N.timers.get(id)); N.timers.set(id, setTimeout(() => { N.timers.delete(id); push(id, { body }); }, 500));
  }
  async function flush() { for (const [id, t] of [...N.timers]) { clearTimeout(t); N.timers.delete(id); const n = byId(id); if (n) await push(id, { body: n.body }); } }
  async function add(body, color) {
    if (N.notes.length >= N.max) { toast('Your notebook holds ' + N.max + ' notes! Delete one first.'); return null; }
    try { const r = await api('POST', '/api/notebook', { from: CID, body: body || '', color: color || '' }); N.notes.unshift(r.note); sortNotes(); return r.note; }
    catch (e) { toast(e.message || 'Could not add the note!'); return null; }
  }
  async function remove(id) {
    const n = byId(id); if (!n) return;
    N.notes = N.notes.filter((x) => x.id !== id); if (N.editing === id) N.editing = null; clearTimeout(N.timers.get(id)); N.timers.delete(id); draw();
    try { await api('DELETE', '/api/notebook/' + id, { from: CID }); } catch (e) { N.notes.push(n); sortNotes(); draw(); toast('Could not delete the note!'); }
  }
  // another device changed something: fetch again, but keep the note you are typing in
  function sync(d) {
    if (d && d.from === CID) return;
    clearTimeout(N.reloadT);
    N.reloadT = setTimeout(async () => {
      try {
        const r = await api('GET', '/api/notebook'); const mine = N.editing != null ? byId(N.editing) : null;
        N.notes = (r.notes || []).map((n) => (mine && n.id === mine.id ? Object.assign(n, { body: mine.body }) : n));
        sortNotes(); draw();
      } catch (e) { /* offline: the next change fetches again */ }
    }, 250);
  }

  // ---------- drawing ----------
  const ago = (t) => { const s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? 'just now' : s < 3600 ? Math.floor(s / 60) + ' min ago' : s < 86400 ? Math.floor(s / 3600) + ' h ago' : new Date(t).toLocaleDateString(); };
  function card(n) {
    const view = h('div', { class: 'nbk-view' });
    const c = h('div', { class: 'nbk-note' + (n.color ? ' nbk-c-' + n.color : '') + (n.pinned ? ' pinned' : '') + (N.editing === n.id ? ' editing' : ''), 'data-id': n.id });
    const tools = h('div', { class: 'nbk-tools' },
      ib('pin', n.pinned ? 'Unpin' : 'Pin to the top', () => { n.pinned = !n.pinned; sortNotes(); draw(); push(n.id, { pinned: n.pinned }); }),
      ib('palette', 'Change the color', () => { n.color = COLORS[(COLORS.indexOf(n.color) + 1) % COLORS.length]; draw(); push(n.id, { color: n.color }); }),
      ib('copy', 'Copy the Keydown', () => { try { navigator.clipboard.writeText(n.body); toast('Copied the note!'); } catch (e) { toast('Could not copy!'); } }),
      ib('trash', 'Delete', () => remove(n.id)));
    if (N.editing === n.id) {
      const ta = h('textarea', { class: 'nbk-ta', spellcheck: 'false', placeholder: 'Write Keydown here, like **bold** or #C#a chip#…', maxlength: N.limit });
      ta.value = n.body;
      const fit = () => { ta.style.height = 'auto'; ta.style.height = Math.min(360, ta.scrollHeight + 2) + 'px'; };
      ta.addEventListener('input', () => { fit(); saveSoon(n.id, ta.value); });
      ta.addEventListener('keydown', (e) => { if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter')) { e.preventDefault(); done(); } e.stopPropagation(); });
      const done = () => { N.editing = null; flush().then(draw); };
      c.append(ta, h('div', { class: 'nbk-foot' }, h('span', { class: 'dim', text: 'Saves as you type · Esc to finish' }), h('button', { class: 'btn sm', onclick: done, text: 'Done' })));
      setTimeout(() => { fit(); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }, 0);
    } else {
      if (n.body.trim()) A.renderContent(view, n.body); else view.append(h('span', { class: 'dim', text: 'Empty note, click to write' }));
      view.addEventListener('click', (e) => { if (e.target.closest('a')) return; N.editing = n.id; draw(); });
      c.append(view, h('div', { class: 'nbk-foot' }, h('span', { class: 'dim', text: ago(n.updated) }), tools));
    }
    return c;
  }
  function draw() {
    if (!N.panel) return;
    N.panel.classList.toggle('open', N.open);
    if (!N.open) return;
    N.count.textContent = N.notes.length + ' note' + (N.notes.length === 1 ? '' : 's');
    N.list.textContent = '';
    if (!N.loaded) { N.list.append(h('p', { class: 'dim nbk-empty', text: 'Loading your notes…' })); return; }
    if (!N.notes.length) N.list.append(h('div', { class: 'nbk-empty' }, ico('notebook'), h('p', { text: 'Nothing here yet!' }), h('p', { class: 'dim', text: 'Jot down little notes in Keydown. They stay with you in every chat and on every device.' })));
    for (const n of N.notes) N.list.append(card(n));
  }
  function build() {
    if (N.panel) return;
    const quick = h('textarea', { class: 'nbk-quick', rows: 2, placeholder: 'Jot something down… (Ctrl+Enter adds it)', maxlength: N.limit });
    const addQuick = async () => { const t = quick.value; if (!t.trim()) return; const n = await add(t); if (n) { quick.value = ''; draw(); } };
    quick.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); addQuick(); } e.stopPropagation(); });
    N.count = h('span', { class: 'dim nbk-count' }); N.list = h('div', { class: 'nbk-list' });
    N.panel = h('aside', { class: 'nbk', 'aria-label': 'Message Notebook' },
      h('div', { class: 'nbk-head' }, ico('notebook'), h('h3', { text: 'Notebook' }), N.count, h('span', { class: 'sp' }),
        h('button', { class: 'btn sm', title: 'A new empty note', onclick: async () => { const n = await add(''); if (n) { N.editing = n.id; draw(); } } }, ico('plus'), 'New'),
        ib('x', 'Close', () => toggle(false))),
      h('div', { class: 'nbk-add' }, quick, h('button', { class: 'btn sm pri', onclick: addQuick, text: 'Add' })), N.list);
    document.body.append(N.panel);
  }
  function toggle(on) {
    build(); N.open = on === undefined ? !N.open : on; remember();
    if (N.open && !N.loaded) load(); else draw();
    document.querySelectorAll('.nbk-btn').forEach((b) => b.classList.toggle('on', N.open));
  }

  // ---------- the button: it goes into every top bar ----------
  function stamp() {
    for (const top of document.querySelectorAll('.top')) {
      if (top.querySelector(':scope > .nbk-btn')) continue;
      const b = ib('notebook', 'Notebook (little Keydown notes)', () => toggle());
      b.classList.add('nbk-btn'); if (N.open) b.classList.add('on');
      const kids = [...top.children].filter((k) => k.classList.contains('ib'));
      const users = kids.length > 1 ? kids[kids.length - 1] : null;   // sits just before the members button when there is one
      if (users) top.insertBefore(b, users); else top.append(b);
    }
  }
  let mo = null, pend = 0;
  const watch = () => { if (mo) return; mo = new MutationObserver(() => { if (pend) return; pend = requestAnimationFrame(() => { pend = 0; stamp(); }); }); mo.observe(document.body, { childList: true, subtree: true }); stamp(); };
  const start = () => { build(); watch(); if (N.open) { N.loaded ? draw() : load(); } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  const ensure = () => (N.loaded ? Promise.resolve() : load());
  window.PHN = { toggle, sync, load, add, ensure, notes: () => N.notes };
})();
