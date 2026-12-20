// Phosphor Discover (the compass): find servers, themes, custom emojis, stickers and GIFs that people share, and share your own.
// Custom emojis need a license so everyone knows how they may be used. Stickers and GIFs are sent in chat as [sticker:ID] / [gif:ID].
(() => {
  'use strict';
  const A = window.PHA;
  const { h, api, toast, ico, ib, blobUrl, avatar, myPerm } = A;
  const { S, P } = window.PH;
  const V = (window.PHV = window.PHV || {});
  V.r_compass = '<circle cx="12" cy="12" r="9"/><path d="M15.8 8.2 13.6 13.6 8.2 15.8l2.2-5.4z"/>';
  V.r_palette = '<path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-1 1.6-2.1-.5-1.3.3-2.4 1.6-2.4H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7.5" r="1"/><circle cx="14.5" cy="7.5" r="1"/>';
  V.r_sticker = '<path d="M5 4h14v11l-5 5H5z"/><path d="M14 20v-5h5"/><circle cx="9.5" cy="10" r="1"/><circle cx="14.5" cy="10" r="1"/><path d="M9 13.2c1.7 1.4 4.3 1.4 6 0"/>';
  V.r_gif = '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M9.5 10.5H8a1.5 1.5 0 0 0 0 3h1.5v-1.2H8.3M12.5 9.8v4.4M15 14.2V9.8h2.4M15 12h2"/>';

  const LICENSES = ['CC0', 'CC BY', 'CC BY-SA', 'CC BY-NC', 'Original: free to use with credit', 'Original: free to use'];
  const LICENSE_HINT = { 'CC0': 'Public domain: anyone can use it for anything', 'CC BY': 'Free to use if you credit the creator', 'CC BY-SA': 'Credit the creator and share edits under the same license', 'CC BY-NC': 'Credit the creator, no commercial use', 'Original: free to use with credit': 'Made by the sharer: use it, but credit them', 'Original: free to use': 'Made by the sharer: use it freely' };
  const TABS = [['servers', 'Servers', 'users', 'servers'], ['themes', 'Themes', 'r_palette', 'theme'], ['emojis', 'Emojis', 'smile', 'emoji'], ['stickers', 'Stickers', 'r_sticker', 'sticker'], ['gifs', 'GIFs', 'r_gif', 'gif']];
  const kindOf = (tab) => (TABS.find((t) => t[0] === tab) || [])[3];
  const LIMIT = { emoji: 256 * 1024, sticker: 512 * 1024, gif: 3 * 1024 * 1024 };
  const readFile = (file, max) => new Promise((res, rej) => {
    if (!file) return rej(new Error('Pick a picture first!'));
    if (!/^image\//.test(file.type)) return rej(new Error('That is not a picture!'));
    if (file.size > max) return rej(new Error('That picture is too big (limit ' + Math.round(max / 1024) + ' KB)!'));
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(new Error('Could not read that file!'));
    r.readAsDataURL(file);
  });
  const field = (label, input, hint) => h('div', { class: 'dfield' }, h('label', { class: 'f', text: label }), input, hint ? h('div', { class: 'muted', style: 'font-size:12px', text: hint }) : null);
  const sendable = () => { const f = S.cur.channel && A.chanById(S.cur.channel); return f && f.ch.type !== 'voice' ? f.ch : null; };
  const sendToken = async (kind, blob) => {
    const ch = sendable();
    if (!ch) return toast('Open a chat first, then send it there!', true);
    await api('POST', '/api/channels/' + ch.id + '/messages', { content: '[' + kind + ':' + blob + ']' });
  };

  // ---------- cards ----------
  function serverCard(s, refresh) {
    const mine = !!A.srv(s.id) || s.mine;
    const tags = (s.tags || '').split(',').map((t) => t.trim()).filter(Boolean);
    return h('div', { class: 'dcard dserver' },
      h('div', { class: 'dbanner', style: s.banner ? 'background:url("' + blobUrl(s.banner) + '") center/cover' : 'background:linear-gradient(135deg,' + (s.color || '#ff9b3d') + ',rgba(0,0,0,.35))' }),
      h('div', { class: 'dsi' }, s.icon ? h('img', { src: blobUrl(s.icon), alt: '' }) : h('span', { text: s.name.slice(0, 2).toUpperCase() })),
      h('div', { class: 'dbody' }, h('b', { text: s.name }), h('div', { class: 'muted dclamp', text: s.description || 'No description yet.' }),
        tags.length ? h('div', { class: 'dtags' }, ...tags.slice(0, 4).map((t) => h('span', { text: '#' + t }))) : null,
        h('div', { class: 'dfoot' }, h('span', { class: 'muted', text: s.members + ' member' + (s.members === 1 ? '' : 's') }),
          mine ? h('button', { class: 'btn pri sm', text: 'Open', onclick: () => A.openServer(s.id) })
            : h('button', { class: 'btn pri sm', text: 'Join', onclick: A.guard(async () => { await api('POST', '/api/discover/servers/' + s.id + '/join'); A.applyBoot(await api('GET', '/api/bootstrap')); A.renderRail(); toast('Joined ' + s.name + '!'); refresh(); }) }))));
  }
  function themeCard(it, refresh) {
    let t = {};
    try { t = JSON.parse(it.data); } catch (e) { /* skip */ }
    const c = t.c || ['#111', '#222', '#eee', '#f90', '#09f'];
    return h('div', { class: 'dcard dtheme' },
      h('div', { class: 'dprev', style: 'background:' + c[0] },
        h('div', { class: 'dp-panel', style: 'background:' + c[1] + ';color:' + c[2] }, h('i', { style: 'background:' + c[3] }), h('span', { style: 'background:' + c[2] + ';opacity:.8' }), h('span', { style: 'background:' + c[2] + ';opacity:.45;width:60%' })),
        h('div', { class: 'dp-chip', style: 'background:' + c[3] })),
      h('div', { class: 'dbody' }, h('b', { text: it.name }), h('div', { class: 'muted', text: 'by ' + (it.owner ? it.owner.display : 'someone') + ' · ' + it.uses + ' added' }), h('div', { class: 'dlic', title: LICENSE_HINT.CC0, text: 'CC0' }), h('div', { class: 'dusing', title: 'People wearing this theme right now', text: (it.using || 0) + (it.using === 1 ? ' user' : ' users') + ' using' }),
        h('div', { class: 'dfoot' }, h('div', { class: 'dswatch' }, ...c.map((x) => h('i', { style: 'background:' + x }))),
          h('div', { style: 'display:flex;gap:6px' }, !it.mine ? ib('r_flag', 'Report', () => window.PHM && window.PHM.report('item', it.id, { label: it.name })) : null, it.mine ? h('button', { class: 'btn sm dng', text: 'Remove', onclick: A.guard(async () => { await api('DELETE', '/api/discover/' + it.id); refresh(); }) }) : null,
            h('button', { class: 'btn pri sm', text: 'Add', onclick: () => { if (window.PHS.addTheme({ n: it.name, c, m: t.m, k: t.k, g: t.g, tr: t.tr, a: 'none', s: 1, src: it.id })) { api('PUT', '/api/library/' + it.id).catch(() => {}); toast('Theme added and switched on!'); } } })))));
  }
  function emojiCard(it, refresh) {
    const manage = S.servers.filter((s) => myPerm(s, P.MANAGE_EMOJIS));
    return h('div', { class: 'dcard demoji' },
      h('div', { class: 'de-img' }, h('img', { src: blobUrl(it.blob_id), alt: it.name })),
      h('div', { class: 'dbody' }, h('b', { text: ':' + it.name + ':' }), h('div', { class: 'dlic', title: LICENSE_HINT[it.license] || '', text: it.license }),
        h('div', { class: 'muted dclamp', text: 'by ' + (it.owner ? it.owner.display : 'someone') + (it.credit ? ' · credit: ' + it.credit : '') }),
        h('div', { class: 'dfoot' }, it.mine ? h('button', { class: 'btn sm dng', text: 'Remove', onclick: A.guard(async () => { await api('DELETE', '/api/discover/' + it.id); refresh(); }) }) : ib('r_flag', 'Report', () => window.PHM && window.PHM.report('item', it.id, { label: it.name })),
          h('button', { class: 'btn pri sm', text: 'Add to a server', onclick: (e) => {
            if (!manage.length) return toast('You need the Manage emojis power in a server to add emojis to it!', true);
            A.menu(manage.map((s) => ({ label: s.name, run: A.guard(async () => {
              const r = await api('POST', '/api/discover/' + it.id + '/use', { server_id: s.id });
              toast('Added :' + r.emoji.name + ': to ' + s.name + '! License: ' + (r.license || 'none') + (it.credit ? ', credit ' + it.credit : '') + '.');
            }) })), e.currentTarget);
          } }))));
  }
  function mediaCard(it, refresh) {
    const kind = it.kind;
    const saved = { v: it.saved || it.mine };
    const save = h('button', { class: 'btn sm' + (saved.v ? '' : ' pri'), 'aria-pressed': String(!!saved.v), text: saved.v ? 'Saved ✓' : 'Save' });
    save.onclick = A.guard(async () => {
      if (saved.v && !it.mine) { await api('DELETE', '/api/library/' + it.id); saved.v = false; } else if (!saved.v) { await api('PUT', '/api/library/' + it.id); saved.v = true; }
      save.textContent = saved.v ? 'Saved ✓' : 'Save';
      save.classList.toggle('pri', !saved.v);
      save.setAttribute('aria-pressed', String(!!saved.v));
    });
    return h('div', { class: 'dcard dmedia dm-' + kind },
      h('div', { class: 'dm-img' }, h('img', { src: blobUrl(it.blob_id), alt: it.name, loading: 'lazy' })),
      h('div', { class: 'dbody' }, h('b', { text: it.name }), h('div', { class: 'muted dclamp', text: 'by ' + (it.owner ? it.owner.display : 'someone') + (it.license ? ' · ' + it.license : '') + (it.public ? '' : ' · private') }),
        h('div', { class: 'dfoot' }, it.mine ? h('button', { class: 'btn sm dng', text: 'Remove', onclick: A.guard(async () => { await api('DELETE', '/api/discover/' + it.id); refresh(); }) }) : save,
          !it.mine ? ib('r_flag', 'Report', () => window.PHM && window.PHM.report('item', it.id, { label: it.name })) : null,
          sendable() ? h('button', { class: 'btn pri sm', text: 'Send here', onclick: A.guard(async () => { await sendToken(kind, it.blob_id); api('PUT', '/api/library/' + it.id).catch(() => {}); toast('Sent!'); }) }) : null)));
  }

  // ---------- the Discover page: categories in the sidebar (like Friends), the content where the messages go ----------
  const ST = { q: '', sort: 'popular' };
  const BLURB = { servers: 'Communities that chose to be found. Join with one click!', themes: 'Looks for Phosphor made by people, all CC0 (public domain). Add one and it switches on right away!', emojis: 'Custom emojis, each with a license. Add them to a server you manage, and follow the license (credit the creator when it says so)!', stickers: 'Big pictures to send in chat. Save the ones you love, then find them under + > Stickers!', gifs: 'Moving pictures made and shared here. Save them, then send from + > GIFs!' };
  function go(tab) {
    S.cur = { kind: 'discover', server: null, channel: null, dtab: tab || (S.cur.kind === 'discover' && S.cur.dtab) || 'servers' };
    if (tab) { ST.q = ''; ST.sort = 'popular'; }
    S.panel = null;
    const shell = document.querySelector('.shell');
    A.showMain(!!tab);   // on a phone the category list comes first, the content after you pick one
    A.render();
  }
  // the sidebar: where the Friends row lives, the categories go
  function side(el, list) {
    el.append(h('div', { class: 'sb-head' }, h('span', { class: 'sb-title' }, ico('r_compass'), 'Discover')));
    for (const [id, label, icon] of TABS) list.append(h('button', { class: 'ch' + (S.cur.dtab === id ? ' on' : ''), onclick: () => go(id) }, h('span', { class: 'hash' }, ico(icon)), h('span', { class: 'nm', text: label })));
    list.append(h('div', { class: 'cat' }, 'Share'));
    list.append(h('button', { class: 'ch', onclick: () => shareDialog(S.cur.dtab, () => A.render()) }, h('span', { class: 'hash' }, ico('plus')), h('span', { class: 'nm', text: S.cur.dtab === 'servers' ? 'List my server' : 'Share yours' })));
  }
  // the page itself, drawn into the main area
  function page(m) {
    const tab = S.cur.dtab || 'servers';
    const label = (TABS.find((t) => t[0] === tab) || [])[1];
    const shell = document.querySelector('.shell');
    m.append(h('div', { class: 'top' }, ib('back', 'Back', () => A.showMain(false)), h('h2', {}, ico((TABS.find((t) => t[0] === tab) || [])[2]), label), h('div', { class: 'sp' })));
    const grid = h('div', { class: 'dgrid' });
    const search = h('input', { type: 'search', placeholder: 'Search ' + label.toLowerCase() + '...', 'aria-label': 'Search Discover', value: ST.q });
    const sort = h('select', { 'aria-label': 'Sort', onchange: () => { ST.sort = sort.value; load(); } }, h('option', { value: 'popular', text: 'Most popular' }), h('option', { value: 'new', text: 'Newest' }));
    sort.value = ST.sort;
    if (tab === 'servers') sort.style.display = 'none';
    const share = h('button', { class: 'btn pri sm', text: tab === 'servers' ? 'List my server' : 'Share yours', onclick: () => shareDialog(tab, load) });
    let timer = null;
    search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { ST.q = search.value.trim(); load(); }, 250); });
    async function load() {
      grid.textContent = '';
      grid.append(h('div', { class: 'muted', style: 'padding:20px', text: 'Looking around...' }));
      try {
        const kind = kindOf(tab);
        const r = tab === 'servers' ? await api('GET', '/api/discover/servers?q=' + encodeURIComponent(ST.q)) : await api('GET', '/api/discover?kind=' + kind + '&sort=' + (ST.sort === 'new' ? 'new' : 'popular') + '&q=' + encodeURIComponent(ST.q));
        if (S.cur.kind !== 'discover' || S.cur.dtab !== tab) return;
        grid.textContent = '';
        const list = tab === 'servers' ? r.servers : r.items;
        if (!Array.isArray(list)) throw new Error('Discover could not load this list. Please try again.');
        if (!list.length) grid.append(h('div', { class: 'dempty' }, h('b', { text: ST.q ? 'Nothing matches "' + ST.q + '"' : 'Nothing here yet' }), h('div', { class: 'muted', text: tab === 'servers' ? 'Be the first: list your server!' : 'Be the first to share one!' })));
        for (const it of list) grid.append(tab === 'servers' ? serverCard(it, load) : tab === 'themes' ? themeCard(it, load) : tab === 'emojis' ? emojiCard(it, load) : mediaCard(it, load));
      } catch (e) { grid.textContent = ''; grid.append(h('div', { class: 'muted', style: 'padding:20px', text: e.message })); }
    }
    m.append(h('div', { class: 'dpage' }, h('div', { class: 'dbar' }, search, sort, share), h('div', { class: 'muted dblurb', text: BLURB[tab] }), grid));
    load();
  }

  // ---------- sharing ----------
  function shareDialog(tab, done) {
    const kind = kindOf(tab);
    let body, go, title;
    if (tab === 'servers') {
      const mine = S.servers.filter((s) => myPerm(s, P.MANAGE_SERVER));
      if (!mine.length) return toast('You need to manage a server to list it. Create one with the + button!', true);
      const pick = h('select', {}, ...mine.map((s) => h('option', { value: s.id, text: s.name + (s.discoverable ? ' (listed)' : '') })));
      const tags = h('input', { type: 'text', maxlength: 80, placeholder: 'gaming, art, friends' });
      const on = h('input', { type: 'checkbox', checked: true, style: 'width:auto' });
      const sync = () => { const s = A.srv(Number(pick.value)); on.checked = s ? !s.discoverable || !!s.discoverable : true; tags.value = (s && s.tags) || ''; };
      pick.onchange = sync; sync();
      title = 'List a server in Discover';
      body = h('div', {}, field('Server', pick), field('Tags (comma separated)', tags, 'People can search these. Letters, numbers and dashes only.'), h('label', { class: 'perm', style: 'display:flex;gap:8px;align-items:center;margin-top:6px' }, on, 'Show this server in Discover'), h('div', { class: 'muted', style: 'font-size:12px;margin-top:8px', text: 'Its name, picture and description become public to every Phosphor user, and anyone can join. Change them in Server settings.' }));
      go = async () => { const s = A.srv(Number(pick.value)); const r = await api('PATCH', '/api/servers/' + s.id, { discoverable: on.checked, tags: tags.value }); if (r && r.server) Object.assign(s, r.server); else { s.discoverable = on.checked; s.tags = tags.value; } toast(on.checked ? 'Your server is in Discover!' : 'Your server is hidden from Discover.'); };
    } else if (tab === 'themes') {
      const mine = A.getThemes();
      if (!mine.length) return toast('Make a theme first in Settings > Appearance > Make a theme!', true);
      const pick = h('select', {}, ...mine.map((t) => h('option', { value: t.id, text: t.n })));
      const tags = h('input', { type: 'text', maxlength: 60, placeholder: 'dark, calm, neon' });
      title = 'Share a theme';
      body = h('div', {}, field('Theme', pick), field('Tags', tags), h('div', { class: 'muted', style: 'font-size:12px;margin-top:8px', text: 'Every theme is CC0 (public domain). By sharing it you give it to everybody, with no credit needed, and anybody may use, change and share it. Themes belong to all of us!' }));
      go = async () => { const t = mine.find((x) => x.id === pick.value); await api('POST', '/api/discover', { kind: 'theme', name: t.n, tags: tags.value, data: { c: t.c, m: t.m, k: t.k, g: t.g ? 1 : 0, tr: t.tr } }); toast('Theme shared!'); };
    } else {
      const file = h('input', { type: 'file', accept: 'image/*' });
      const name = h('input', { type: 'text', maxlength: 40, placeholder: kind === 'emoji' ? 'party_cat' : 'happy dance' });
      const tags = h('input', { type: 'text', maxlength: 60, placeholder: 'cat, happy, dance' });
      const lic = h('select', {}, kind === 'emoji' ? h('option', { value: '', text: 'Choose a license...' }) : h('option', { value: '', text: 'No license (just for fun)' }), ...LICENSES.map((l) => h('option', { value: l, text: l })));
      const hint = h('div', { class: 'muted', style: 'font-size:12px', text: '' });
      lic.onchange = () => { hint.textContent = LICENSE_HINT[lic.value] || ''; };
      const credit = h('input', { type: 'text', maxlength: 80, placeholder: 'Original creator (if it is not you)' });
      const pub = h('input', { type: 'checkbox', checked: true, style: 'width:auto' });
      const own = h('input', { type: 'checkbox', style: 'width:auto' });
      title = 'Share ' + (kind === 'emoji' ? 'an emoji' : kind === 'sticker' ? 'a sticker' : 'a GIF');
      body = h('div', {}, field('Picture', file, 'Up to ' + Math.round(LIMIT[kind] / 1024) + ' KB.'), field('Name', name), field('Tags', tags),
        field('License' + (kind === 'emoji' ? ' (required)' : ''), lic), hint, field('Credit', credit),
        kind === 'emoji' ? h('label', { class: 'perm', style: 'display:flex;gap:8px;align-items:flex-start;margin-top:8px' }, own, 'I made this, or I have the right to share it under this license.') : h('label', { class: 'perm', style: 'display:flex;gap:8px;align-items:center;margin-top:8px' }, pub, 'Show in Discover (untick to keep it in my library only)'));
      go = async () => {
        if (kind === 'emoji') {
          if (!lic.value) throw new Error('Pick a license! It tells people how they may use your emoji.');
          if (!own.checked) throw new Error('Tick the box to confirm you may share it!');
        }
        const image = await readFile(file.files[0], LIMIT[kind]);
        await api('POST', '/api/discover', { kind, name: name.value, tags: tags.value, license: lic.value, credit: credit.value, public: kind === 'emoji' ? true : pub.checked, image });
        toast('Shared!');
      };
    }
    const btn = h('button', { class: 'btn pri', text: 'Share' });
    const m = window.PHS.modal(title, body, btn);
    btn.onclick = async () => { btn.disabled = true; try { await go(); m.close(); if (done) done(); } catch (e) { toast(e.message, true); btn.disabled = false; } };
  }

  // ---------- the sticker / GIF picker next to the message box ----------
  function picker(anchor, ch, kind) {
    A.closePop();
    let tab = kind || 'sticker';
    const q = h('input', { type: 'search', placeholder: 'Search...', 'aria-label': 'Search' });
    const grid = h('div', { class: 'spk-grid' });
    const tabs = h('div', { class: 'dtabs small' });
    const pop = h('div', { class: 'pop spk' }, tabs, q, grid);
    const paintTabs = () => { tabs.textContent = ''; for (const [k, l, i] of [['sticker', 'Stickers', 'r_sticker'], ['gif', 'GIFs', 'r_gif']]) tabs.append(h('button', { class: 'dtab' + (tab === k ? ' on' : ''), onclick: () => { tab = k; paintTabs(); load(); q.focus(); } }, ico(i), l)); tabs.append(h('button', { class: 'dtab', title: 'Share your own', onclick: () => { A.closePop(); shareDialog(tab === 'gif' ? 'gifs' : 'stickers'); } }, ico('plus'), 'Add yours')); };
    const tile = (it) => h('button', { class: 'spk-tile', title: it.name, onclick: async () => { A.closePop(); try { await api('POST', '/api/channels/' + ch.id + '/messages', { content: '[' + it.kind + ':' + it.blob_id + ']' }); api('PUT', '/api/library/' + it.id).catch(() => {}); } catch (e) { toast(e.message, true); } } }, h('img', { src: blobUrl(it.blob_id), alt: it.name, loading: 'lazy' }));
    let seq = 0;
    async function load() {
      const my = ++seq;
      grid.textContent = '';
      grid.append(h('div', { class: 'muted', style: 'padding:12px', text: 'Loading...' }));
      try {
        const term = q.value.trim();
        const [lib, disc] = await Promise.all([api('GET', '/api/library?kind=' + tab), api('GET', '/api/discover?kind=' + tab + '&q=' + encodeURIComponent(term))]);
        if (my !== seq) return;
        grid.textContent = '';
        const mine = lib.items.filter((i) => !term || (i.name + ' ' + i.tags).toLowerCase().includes(term.toLowerCase()));
        const seen = new Set(mine.map((i) => i.id));
        const more = disc.items.filter((i) => !seen.has(i.id)).slice(0, 40);
        if (mine.length) { grid.append(h('h6', { text: 'My library' })); grid.append(h('div', { class: 'spk-row' }, ...mine.map(tile))); }
        if (more.length) { grid.append(h('h6', { text: 'From Discover' })); grid.append(h('div', { class: 'spk-row' }, ...more.map(tile))); }
        if (!mine.length && !more.length) grid.append(h('div', { class: 'muted', style: 'padding:14px', text: term ? 'Nothing matches.' : 'Nothing here yet. Use "Add yours" to share the first one!' }));
      } catch (e) { if (my === seq) { grid.textContent = ''; grid.append(h('div', { class: 'muted', style: 'padding:12px', text: e.message })); } }
    }
    let timer = null;
    q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(load, 220); });
    paintTabs();
    A.place(pop, anchor);
    q.focus();
    load();
  }

  window.PHD = { go, open: go, side, page, picker, shareDialog };
})();
