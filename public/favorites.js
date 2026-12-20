// Phosphor Favorites (the star in the rail): your own categories that hold people, channels, threads and single messages.
// Open it from the star at the top of the server list. Add things with "Add to Favorites" on a message, a channel, a thread or a person's profile, or with the + buttons here.
(() => {
  'use strict';
  const A = window.PHA;
  const { h, api, toast, ico, ib, avatar } = A;
  const { S } = window.PH;
  const F = { cats: [], loaded: false, open: {} };
  try { F.open = JSON.parse(localStorage.getItem('ph_fav_open') || '{}') || {}; } catch (e) { /* private mode */ }
  const keepOpen = () => { try { localStorage.setItem('ph_fav_open', JSON.stringify(F.open)); } catch (e) { /* private mode */ } };
  const clip = (t, n) => { t = String(t || '').replace(/[*_~`|]{1,3}/g, '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

  // ---------- loading and asking ----------
  const category = (c) => ({ ...c, items: Array.isArray(c.items) ? c.items : [] });
  async function load() {
    try {
      const r = await api('GET', '/api/favorites');
      if (!Array.isArray(r.cats)) throw new Error('Favorites could not be loaded.');
      F.cats = r.cats.map(category);
    } catch (e) { toast(e.message || 'Favorites could not be loaded.', true); }
    F.loaded = true;
    if (S.cur.kind === 'favs') { A.renderSide(); A.renderMain(); }
    return F.cats;
  }
  const kindOfChannel = (id) => { const f = A.chanById(id); return f && f.ch.type === 'thread' ? 'thread' : 'channel'; };
  const find = (kind, id) => { for (const c of F.cats) { const it = c.items.find((i) => i.kind === kind && i.target_id === id); if (it) return { cat: c, it }; } return null; };
  const has = (kind, id) => !!find(kind, id);

  // ---------- small dialogs ----------
  function dialog(title, body, foot) {
    const bg = h('div', { class: 'modal-bg', onmousedown: (e) => e.target === bg && close() });
    const close = () => { bg.remove(); document.removeEventListener('keydown', esc); };
    const esc = (e) => { if (e.key === 'Escape' && [...document.querySelectorAll('.modal-bg')].pop() === bg) close(); };
    document.addEventListener('keydown', esc);
    const m = h('div', { class: 'modal fv-modal', role: 'dialog', 'aria-label': title }, h('div', { class: 'mh' }, h('h3', { text: title }), ib('x', 'Close', close)), h('div', { class: 'mb2' }, body));
    if (foot) m.append(h('div', { class: 'mf' }, foot));
    bg.append(m);
    document.body.append(bg);
    return { close, el: m };
  }
  function newCat(then, startName) {
    const inp = h('input', { type: 'text', maxlength: 32, placeholder: 'Category name, like People or Work', value: startName || '', 'aria-label': 'Category name' });
    const go = A.guard(async () => {
      const name = inp.value.trim();
      if (!name) { inp.focus(); return; }
      const c = await api('POST', '/api/favorites/cats', { name });
      if (!c || c.id == null) throw new Error('Category could not be confirmed. Refresh Favorites before trying again.');
      const cat = category(c);
      F.cats.push(cat);
      d.close();
      if (S.cur.kind === 'favs') { A.renderSide(); A.renderMain(); }
      if (then) await then(cat);
    });
    const d = dialog('New category', h('div', {}, inp), [h('button', { class: 'btn', type: 'button', text: 'Cancel', onclick: () => d.close() }), h('button', { class: 'btn pri', type: 'button', text: 'Create', onclick: go })]);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go({ currentTarget: null }); });
    setTimeout(() => inp.focus(), 30);
  }
  function renameCat(c) {
    const inp = h('input', { type: 'text', maxlength: 32, value: c.name, 'aria-label': 'Category name' });
    const go = A.guard(async () => {
      const name = inp.value.trim();
      if (!name) return;
      await api('PATCH', '/api/favorites/cats/' + c.id, { name, position: c.position });
      c.name = name;
      d.close();
      A.renderSide(); A.renderMain();
    });
    const d = dialog('Rename category', h('div', {}, inp), [h('button', { class: 'btn', type: 'button', text: 'Cancel', onclick: () => d.close() }), h('button', { class: 'btn pri', type: 'button', text: 'Save', onclick: go })]);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go({ currentTarget: null }); });
    setTimeout(() => { inp.focus(); inp.select(); }, 30);
  }
  const delCat = A.guard(async (c) => {
    if (c.items.length && !confirm('Delete the category ' + c.name + ' and the ' + c.items.length + ' thing' + (c.items.length === 1 ? '' : 's') + ' in it? The people, channels and messages themselves are not touched.')) return;
    await api('DELETE', '/api/favorites/cats/' + c.id);
    F.cats = F.cats.filter((x) => x.id !== c.id);
    A.renderSide(); A.renderMain();
    toast('Category deleted!');
  });

  // ---------- adding and removing ----------
  async function add(cat, kind, id) {
    try {
      const r = await api('POST', '/api/favorites/items', { cat_id: cat.id, kind, target_id: id });
      if (!r || !r.ok) throw new Error('Could not confirm the favorite was added.');
      await load();
      const current = F.cats.find((c) => c.id === cat.id);
      if (!current || !current.items.some((i) => i.kind === kind && i.target_id === id)) {
        toast('Could not confirm the favorite. Reopen Favorites to check.', true);
        return false;
      }
      if (!r.already) toast('Added to ' + cat.name + '!');
      return true;
    } catch (e) { toast(e.message, true); return false; }
  }
  async function remove(it) {
    try {
      await api('DELETE', '/api/favorites/items/' + it.id);
      for (const c of F.cats) c.items = c.items.filter((i) => i.id !== it.id);
      toast('Removed from Favorites!');
      A.renderSide(); A.renderMain();
      refreshStars();
    } catch (e) { toast(e.message, true); }
  }
  async function move(it, cat) {
    try { await api('PATCH', '/api/favorites/items/' + it.id, { cat_id: cat.id }); await load(); toast('Moved to ' + cat.name + '!'); } catch (e) { toast(e.message, true); }
  }
  // the little menu you get from "Add to Favorites": tick the categories this thing is in, or make a new one
  function pick(e, kind, id) {
    const anchor = e && (e.currentTarget || e.target);
    const items = F.cats.map((c) => { const it = c.items.find((i) => i.kind === kind && i.target_id === id); return { label: (it ? '✓  ' : '') + c.name, run: () => (it ? remove(it) : add(c, kind, id)) }; });
    if (items.length) items.push('-');
    items.push({ label: 'New category…', icon: 'plus', run: () => newCat((c) => add(c, kind, id)) });
    let at = null;
    if (anchor && anchor.getBoundingClientRect && !(e && e.clientX != null && !e.currentTarget)) { const r = anchor.getBoundingClientRect(); at = { x: r.left, y: r.bottom + 4 }; }   // measured now: a profile card closes when the menu opens
    else if (e && e.clientX != null) at = { x: e.clientX, y: e.clientY };
    A.menu(items, anchor, at);
  }
  const refreshStars = () => document.dispatchEvent(new CustomEvent('ph-favs'));

  // ---------- opening a favorite ----------
  function open(it) {
    if (it.gone) return toast('That is not available any more. You can remove it from your list!', true);
    if (it.kind === 'user') return A.messageUser(it.target_id, true);   // the chat opens right here, beside your Favorites
    if (it.kind === 'message') {
      const m = it.message;
      return A.openChannel(m.channel_id, { fav: true }).then(() => { let n = 0; const t = setInterval(() => { if (document.querySelector('[data-mid="' + m.id + '"]') || ++n > 14) { clearInterval(t); if (n <= 14) A.jumpTo(m.id); else toast('That message is further back. Scroll up to find it!'); } }, 150); });
    }
    return A.openChannel(it.channel.id, { fav: true });
  }
  function itemMenu(e, it, c) {
    e.preventDefault();
    const others = F.cats.filter((x) => x.id !== c.id);
    A.menu([
      { label: 'Open', run: () => open(it) },
      ...others.map((o) => ({ label: 'Move to ' + o.name, run: () => move(it, o) })),
      '-',
      { label: 'Remove from Favorites', red: true, run: () => remove(it) },
    ], null, { x: e.clientX, y: e.clientY });
  }
  function catMenu(e, c) {
    e.preventDefault();
    e.stopPropagation();
    A.menu([
      { label: 'Add something…', run: () => addDialog(c) },
      { label: 'Rename', run: () => renameCat(c) },
      '-',
      { label: 'Delete category', red: true, run: () => delCat(c) },
    ], e.currentTarget && e.currentTarget.getBoundingClientRect ? e.currentTarget : null, e.currentTarget && e.currentTarget.tagName === 'BUTTON' ? null : { x: e.clientX, y: e.clientY });
  }

  // ---------- how one favorite looks ----------
  function look(it, big) {
    const bits = {};
    if (it.kind === 'user' && it.user) { bits.icon = avatar(it.user, big ? '' : 'sm', S.status[it.user.id]); bits.uid = it.user.id; bits.title = it.user.display; bits.sub = '@' + it.user.username; }
    else if (it.kind === 'message' && it.message) { const m = it.message; bits.icon = avatar(m.author, big ? '' : 'sm'); bits.title = m.author.display; bits.sub = (m.server_name ? m.server_name + ' · #' : '#') + m.channel_name; bits.text = clip(m.content, big ? 180 : 70) || '(a file or picture)'; }
    else if (it.channel && it.channel.dm_user) { const u = it.channel.dm_user; bits.icon = avatar(u, big ? '' : 'sm', S.status[u.id]); bits.title = u.display; bits.sub = '@' + u.username; }
    else if (it.channel) { const c = it.channel; bits.icon = h('span', { class: 'hash fv-ico' }, ico(it.kind === 'thread' ? 'forum' : c.dm ? 'user' : c.type === 'voice' ? 'r_volume' : 'hash')); bits.title = c.name; bits.sub = it.kind === 'thread' ? (c.server_name ? c.server_name + ' · ' : '') + (c.parent_name ? '#' + c.parent_name : 'Thread') : c.dm ? 'Direct message' : c.server_name; }
    else { bits.icon = h('span', { class: 'hash fv-ico' }, ico('x')); bits.title = 'Not available'; bits.sub = 'You can remove it from the list'; }
    return bits;
  }
  const isOpen = (it) => {
    const cid = S.cur.channel; if (S.cur.kind !== 'favs' || !cid || it.gone) return false;
    if (it.kind === 'channel' || it.kind === 'thread') return it.channel && it.channel.id === cid;
    if (it.kind === 'message') return it.message && it.message.channel_id === cid;
    const dm = S.dms.find((x) => x.type !== 'group' && x.members.some((m) => m.id === it.target_id)); return !!dm && dm.id === cid;
  };
  function sideRow(it, c) {
    const b = look(it, false);
    const row = h('button', { class: 'ch fv-item' + (it.gone ? ' gone' : '') + (isOpen(it) ? ' on' : ''), title: b.text || b.title, onclick: () => open(it), oncontextmenu: (e) => itemMenu(e, it, c) }, b.icon, h('span', { class: 'nm' }, h('span', { text: b.title }), it.kind === 'message' ? h('small', { class: 'fv-snip', text: b.text }) : null));
    return row;
  }
  function card(it, c) {
    const b = look(it, true);
    const uid = b.uid || (it.channel && it.channel.dm_user && it.channel.dm_user.id); if (uid && b.icon) { b.icon.style.cursor = 'pointer'; b.icon.title = 'See their profile'; b.icon.addEventListener('click', (e) => { e.stopPropagation(); window.PHS.profile(uid, b.icon); }); }
    return h('div', { class: 'fv-card' + (it.gone ? ' gone' : '') + ' fv-' + it.kind, tabindex: 0, role: 'button', onclick: () => open(it), onkeydown: (e) => { if (e.key === 'Enter') open(it); }, oncontextmenu: (e) => itemMenu(e, it, c) },
      h('div', { class: 'fv-top' }, b.icon, h('div', { class: 'fv-tt' }, h('b', { text: b.title }), h('span', { class: 'muted', text: b.sub })), ib('x', 'Remove from Favorites', (e) => { e.stopPropagation(); remove(it); })),
      b.text ? h('div', { class: 'fv-text', text: b.text }) : null);
  }

  // ---------- the sidebar and the page ----------
  function go() {
    S.cur = { kind: 'favs', server: null, channel: null };
    S.panel = null;
    A.showMain(true);
    A.render();
    load();
  }
  function side(el, list) {
    el.append(h('div', { class: 'sb-head' }, h('span', { class: 'sb-title' }, ico('star'), 'Favorites'), ib('plus', 'Add a category', (e) => { e.stopPropagation(); newCat(); })));
    if (!F.cats.length) {
      list.append(h('div', { class: 'muted fv-hint', text: F.loaded ? 'Nothing here yet. Make a category, then put people, channels, threads and messages in it!' : 'Loading…' }));
      if (F.loaded) list.append(h('button', { class: 'btn pri sm fv-first', text: 'New category', onclick: () => newCat() }));
    }
    for (const c of F.cats) {
      const openCat = F.open[c.id] !== false;
      list.append(h('div', { class: 'cat fv-cat', oncontextmenu: (e) => catMenu(e, c), onclick: () => { F.open[c.id] = !openCat; keepOpen(); A.renderSide(); } },
        h('span', { class: 'fv-cn' }, h('span', { class: 'fv-chev' + (openCat ? ' o' : '') }, ico('down')), h('span', { text: c.name })),
        h('button', { title: 'Add to ' + c.name, 'aria-label': 'Add to ' + c.name, onclick: (e) => { e.stopPropagation(); addDialog(c); } }, '+')));
      if (openCat) {
        for (const it of c.items) list.append(sideRow(it, c));
        if (!c.items.length) list.append(h('div', { class: 'muted fv-hint sm', text: 'Empty. Press + to add something.' }));
      }
    }
  }
  function page(m) {
    m.append(h('div', { class: 'top' }, ib('back', 'Back', () => A.showMain(false)), h('h2', {}, ico('star'), 'Favorites'), h('div', { class: 'sp' }), h('button', { class: 'btn pri sm', text: 'New category', onclick: () => newCat() })));
    const body = h('div', { class: 'fv-page' });
    m.append(body);
    if (!F.loaded) { body.append(h('div', { class: 'muted', style: 'padding:16px', text: 'Loading…' })); return; }
    if (!F.cats.length) {
      body.append(h('div', { class: 'fv-empty' }, h('div', { class: 'fv-bigstar' }, ico('star')), h('h3', { text: 'Your favorites live here' }), h('p', { class: 'muted', text: 'Make categories like People, Work or Games, and keep the people, channels, threads and messages you come back to in them.' }), h('button', { class: 'btn pri', text: 'Make your first category', onclick: () => newCat() })));
      return;
    }
    for (const c of F.cats) {
      body.append(h('section', { class: 'fv-sec' },
        h('div', { class: 'fv-sh' }, h('h4', { text: c.name }), h('span', { class: 'muted', text: c.items.length + (c.items.length === 1 ? ' thing' : ' things') }), h('div', { class: 'sp' }), h('button', { class: 'btn sm', text: 'Add', onclick: () => addDialog(c) }), ib('more', 'Category options', (e) => catMenu(e, c))),
        c.items.length ? h('div', { class: 'fv-grid' }, ...c.items.map((it) => card(it, c))) : h('div', { class: 'muted fv-hint', text: 'Empty. Press Add, or use "Add to Favorites" on a message, a channel or a profile.' })));
    }
  }

  // ---------- the "Add something" window: pick people, channels and threads from lists ----------
  function addDialog(cat) {
    let tab = 'people', q = '';
    const list = h('div', { class: 'fv-pick' });
    const search = h('input', { type: 'search', placeholder: 'Search…', 'aria-label': 'Search' });
    const tabs = h('div', { class: 'fv-tabs' });
    const people = () => {
      const seen = new Map();
      const put = (u) => { if (u && u.id && u.id !== S.me.id && !seen.has(u.id)) seen.set(u.id, u); };
      S.friends.filter((f) => f.state === 'friends').forEach((f) => put(f.user));
      S.dms.forEach((c) => c.members.forEach(put));
      Object.values(S.members || {}).forEach((l) => (l || []).forEach(put));
      return [...seen.values()].sort((a, b) => String(a.display).localeCompare(String(b.display))).map((u) => ({ kind: 'user', id: u.id, node: () => [avatar(u, 'sm'), h('span', { class: 'nm', text: u.display }), h('span', { class: 'muted', text: '@' + u.username })], key: (u.display + ' ' + u.username).toLowerCase() }));
    };
    const chans = (threads) => {
      const out = [];
      for (const s of S.servers) for (const c of s.channels) {
        if ((c.type === 'thread') !== threads) continue;
        out.push({ kind: threads ? 'thread' : 'channel', id: c.id, node: () => [h('span', { class: 'hash' }, ico(threads ? 'forum' : c.type === 'voice' ? 'r_volume' : 'hash')), h('span', { class: 'nm', text: c.name }), h('span', { class: 'muted', text: s.name })], key: (c.name + ' ' + s.name).toLowerCase() });
      }
      if (!threads) for (const c of S.dms) { const others = c.members.filter((m) => m.id !== S.me.id); const t = c.type === 'group' ? c.name || others.map((o) => o.display).join(', ') : (others[0] || { display: 'Just you' }).display; out.push({ kind: 'channel', id: c.id, node: () => [h('span', { class: 'hash' }, ico('user')), h('span', { class: 'nm', text: t }), h('span', { class: 'muted', text: 'Direct message' })], key: t.toLowerCase() }); }
      return out;
    };
    const paint = () => {
      tabs.textContent = '';
      for (const [k, l] of [['people', 'People'], ['channels', 'Channels'], ['threads', 'Threads'], ['messages', 'Messages']]) tabs.append(h('button', { class: 'btn sm' + (tab === k ? ' pri' : ''), type: 'button', text: l, onclick: () => { tab = k; paint(); } }));
      list.textContent = '';
      search.style.display = tab === 'messages' ? 'none' : '';
      if (tab === 'messages') { list.append(h('div', { class: 'muted fv-hint', text: 'Hover over any message and press its menu, then choose "Add to Favorites". A message can sit in more than one category!' })); return; }
      const src = tab === 'people' ? people() : chans(tab === 'threads');
      const rows = src.filter((r) => !q || r.key.includes(q));
      if (!rows.length) list.append(h('div', { class: 'muted fv-hint', text: tab === 'people' ? 'Nobody matches. Open someone\'s profile and press "Add to Favorites" to add anyone!' : tab === 'threads' ? 'No threads to show.' : 'No channels match.' }));
      for (const r of rows.slice(0, 120)) {
        const current = F.cats.find((c) => c.id === cat.id) || cat;
        const inCat = current.items.some((i) => i.kind === r.kind && i.target_id === r.id);
        const b = h('button', { class: 'ch fv-row', type: 'button', onclick: async () => { if (inCat) return; await add(cat, r.kind, r.id); paint(); } }, ...r.node(), h('span', { class: 'fv-state', text: inCat ? 'Added ✓' : 'Add' }));
        if (inCat) b.classList.add('on');
        list.append(b);
      }
    };
    search.addEventListener('input', () => { q = search.value.trim().toLowerCase(); paint(); });
    S.servers.forEach((sv) => { if (!S.members[sv.id]) A.loadMembers(sv.id).then(() => { if (tab === 'people') paint(); }).catch(() => {}); });   // so everyone you share a server with can be picked
    const d = dialog('Add to ' + cat.name, h('div', {}, tabs, search, list), [h('button', { class: 'btn pri', type: 'button', text: 'Done', onclick: () => d.close() })]);
    paint();
  }

  window.PHF = { go, side, page, load, has, find, pick, add, remove, kindOfChannel, newCat, cats: () => F.cats };
})();
